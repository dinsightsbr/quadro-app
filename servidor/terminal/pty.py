# Ajudante de pseudoterminal do Quadro. Só a biblioteca padrão, e funciona no Python 3.9 (o do Xcode, no macOS) e no
# 3.12 (Ubuntu): nada para instalar nem compilar. Quem o lança é o servidor (servidor/terminal/pty.ts):
#
#   python3 -I pty.py <colunas> <linhas> <prazo em segundos> -- <programa> [argumentos...]
#
#   descritor 0 (entrada)  -> o que chega vai para o pty (as teclas da pessoa)
#   descritor 1 (saída)    <- o que o programa escreve no pty
#   descritor 3 (controle) -> linhas JSON {"cols": 100, "rows": 30}: o tamanho da janela (TIOCSWINSZ);
#                             {"frente": n}: pergunta se o programa está na frente do terminal
#   descritor 4 (estado)   <- {"pid": ..., "ajudante": ...} no começo, {"saiu": código} no fim e, a cada pergunta,
#                             {"frente": true, false ou null, "n": n}
#
# "Na frente": o grupo de processos que recebe as teclas do terminal é o do programa que o ajudante lançou. Num shell,
# quer dizer que ele está parado no prompt (um comando que ele rodou teria o grupo dele na frente). É só uma leitura
# (tcgetpgrp no mestre): o ajudante não muda quem está na frente. null: o sistema não disse.
#
# O programa roda numa sessão nova (setsid e TIOCSCTTY: o pty é o terminal de controle dele). O
# ajudante sai quando o programa sai e devolve o código dele (128 + sinal, se foi um sinal). Com SIGTERM,
# SIGHUP ou SIGINT, ou quando a entrada fecha (o servidor morreu), ele manda SIGHUP e SIGTERM ao grupo do
# programa e, se o programa não sair no prazo, SIGKILL. Nada sobra: no fim, o que restou do grupo leva SIGKILL.
#
# Nada do que passa por aqui é gravado em arquivo nem em log: é a conversa da pessoa.
#
# O arquivo se chama pty.py e por isso não importa o módulo `pty` da biblioteca padrão (importaria a si mesmo
# quando rodado sem -I): usa os.openpty e os.fork direto.

import fcntl
import json
import os
import select
import signal
import struct
import sys
import termios
import time

CONTROLE = 3
ESTADO = 4
PEDACO = 65536
# Entrada que o pty ainda não aceitou: acima disto o ajudante para de ler a entrada até o programa consumir.
MAX_PENDENTE = 4 * 1024 * 1024


def tamanho_valido(cols, rows):
    return isinstance(cols, int) and isinstance(rows, int) and 1 <= cols <= 1000 and 1 <= rows <= 1000


def definir_tamanho(fd, cols, rows):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))


def avisar(dados):
    try:
        os.write(ESTADO, (json.dumps(dados) + '\n').encode('utf-8'))
    except OSError:
        pass


def programa_na_frente(mestre, pid):
    # O programa é líder da sessão dele (setsid): o grupo dele tem o número do pid.
    try:
        return os.tcgetpgrp(mestre) == pid
    except OSError:
        return None


def principal(argumentos):
    if '--' not in argumentos:
        sys.stderr.write('uso: pty.py <colunas> <linhas> [prazo em segundos] -- <programa> [argumentos...]\n')
        return 2
    corte = argumentos.index('--')
    antes, comando = argumentos[:corte], argumentos[corte + 1:]
    try:
        cols, rows = int(antes[0]), int(antes[1])
        prazo = float(antes[2]) if len(antes) > 2 else 4.0
    except (IndexError, ValueError):
        cols, rows, prazo = 0, 0, 0.0
    if not comando or not tamanho_valido(cols, rows) or not 0 < prazo <= 600:
        sys.stderr.write('pty.py: tamanho, prazo ou programa inválido\n')
        return 2

    # O motivo de um exec que falhou volta por este cano, e não pelo pty: no macOS, o que o filho escreve no pty e
    # logo sai se perde quando o ajudante ainda não leu o mestre (com a máquina carregada, quase sempre). O os.pipe()
    # do Python já sai sem herança (close-on-exec): o exec que dá certo o fecha, e o ajudante lê o fim, vazio.
    leitura_exec, escrita_exec = os.pipe()
    # O ajudante fica com uma ponta do escravo até colher o programa: no macOS, quando o último descritor do escravo
    # fecha, o kernel joga fora o que ainda está na fila do pty, e o programa que deixa o terminal não bloqueante (como
    # o Bun do `claude`) sai sem esperar a fila esvaziar. Com o escravo aberto aqui, a saída do líder da sessão espera a
    # fila ser lida, e a última mensagem chega. Por isso openpty e fork à mão (o os.forkpty fecha o escravo no pai); os
    # dois descritores do os.openpty já saem sem herança.
    mestre, escravo = os.openpty()
    pid = os.fork()
    if pid == 0:
        # No programa: sessão nova, com o pty como terminal de controle em 0, 1 e 2 (o que o forkpty faz). Nenhum outro
        # descritor do ajudante passa adiante.
        try:
            os.setsid()
            fcntl.ioctl(escravo, termios.TIOCSCTTY, 0)
            for fd in (0, 1, 2):
                os.dup2(escravo, fd)
            definir_tamanho(0, cols, rows)
            os.closerange(3, escrita_exec)
            os.closerange(escrita_exec + 1, 256)
            # O Python ignora estes sinais, e sinal ignorado atravessa o exec: o programa os recebe como num terminal.
            for nome in ('SIGPIPE', 'SIGXFSZ', 'SIGXFZ'):
                if hasattr(signal, nome):
                    signal.signal(getattr(signal, nome), signal.SIG_DFL)
            os.execvp(comando[0], comando)
        except BaseException as erro:  # noqa: B902 - aqui só resta dizer o motivo e sair
            try:
                os.write(escrita_exec, ('quadro: não consegui executar %s: %s\r\n' % (comando[0], erro)).encode('utf-8', 'replace'))
            finally:
                os._exit(127)

    os.close(escrita_exec)
    avisar({'pid': pid, 'ajudante': os.getpid()})
    # Espera o exec (é rápido): vazio, o programa está rodando; com texto, o exec falhou e o ajudante diz o motivo.
    motivo = b''
    while True:
        try:
            pedaco = os.read(leitura_exec, 4096)
        except OSError:
            break
        if not pedaco:
            break
        motivo += pedaco
    os.close(leitura_exec)
    if motivo:
        try:
            os.write(1, motivo)
        except OSError:
            pass

    # Os sinais acordam o laço por um cano: o tratador não faz mais nada.
    leitura_sinal, escrita_sinal = os.pipe()
    os.set_blocking(leitura_sinal, False)
    os.set_blocking(escrita_sinal, False)
    signal.set_wakeup_fd(escrita_sinal, warn_on_full_buffer=False)
    for sinal in (signal.SIGCHLD, signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
        signal.signal(sinal, lambda *_: None)
    # O programa que saiu antes de o tratador existir (o exec que falhou, no Linux, sai na hora) não avisa mais: a primeira
    # volta do laço confere por conta própria, em vez de esperar um sinal que já passou.
    os.write(escrita_sinal, bytes([signal.SIGCHLD]))
    os.set_blocking(mestre, False)

    estado = {'limite': None, 'status': None, 'escravo': escravo}

    def fechar_escravo():
        if estado['escravo'] is not None:
            os.close(estado['escravo'])
            estado['escravo'] = None

    def sinalizar_grupo(sinal):
        try:
            os.killpg(pid, sinal)
        except (ProcessLookupError, PermissionError):
            pass

    def pedir_fim():
        if estado['limite'] is None and estado['status'] is None:
            estado['limite'] = time.monotonic() + prazo
            for sinal in (signal.SIGHUP, signal.SIGTERM, signal.SIGCONT):
                sinalizar_grupo(sinal)

    mestre_aberto = True
    entrada_aberta = True
    controle_aberto = True
    saida_aberta = True
    pendente = bytearray()
    resto_controle = b''
    fim_da_leitura = None

    while True:
        ler = [leitura_sinal]
        if mestre_aberto:
            ler.append(mestre)
        if entrada_aberta and len(pendente) < MAX_PENDENTE:
            ler.append(0)
        if controle_aberto:
            ler.append(CONTROLE)
        escrever = [mestre] if pendente and mestre_aberto else []
        prazos = [p for p in (estado['limite'], fim_da_leitura) if p is not None]
        espera = max(0.0, min(prazos) - time.monotonic()) if prazos else None
        try:
            prontos, _, _ = select.select(ler, escrever, [], espera)
        except (InterruptedError, OSError):
            prontos = []

        if leitura_sinal in prontos:
            try:
                recebidos = os.read(leitura_sinal, 512)
            except OSError:
                recebidos = b''
            if any(numero != signal.SIGCHLD for numero in recebidos):
                pedir_fim()

        if estado['status'] is None:
            try:
                quem, status = os.waitpid(pid, os.WNOHANG)
            except ChildProcessError:
                quem, status = pid, 0
            if quem == pid:
                estado['status'] = status
                # O que o líder escreveu já foi lido (a saída dele esperou a fila). Sem a ponta do ajudante, o mestre vê o
                # fim quando o resto do grupo também largar o terminal.
                fechar_escravo()
                # O líder da sessão saiu: o que ficou no grupo dele perde o terminal. Um instante para ler o resto da saída.
                sinalizar_grupo(signal.SIGHUP)
                fim_da_leitura = time.monotonic() + 0.3

        if mestre in prontos:
            try:
                dados = os.read(mestre, PEDACO)
            except BlockingIOError:
                dados = None
            except OSError:
                dados = b''  # EIO: o outro lado do pty fechou
            if dados == b'':
                mestre_aberto = False
            elif dados and saida_aberta:
                try:
                    visao = memoryview(dados)
                    while visao:
                        visao = visao[os.write(1, visao):]
                except OSError:
                    # Ninguém lê mais a saída: o servidor se foi.
                    saida_aberta = False
                    pedir_fim()

        if 0 in prontos:
            try:
                dados = os.read(0, PEDACO)
            except OSError:
                dados = b''
            if dados:
                pendente += dados
            else:
                entrada_aberta = False
                pedir_fim()

        if CONTROLE in prontos:
            try:
                dados = os.read(CONTROLE, 4096)
            except OSError:
                dados = b''
            if not dados:
                # O servidor nunca fecha este canal em vida: fechado, ele morreu (mesmo com a entrada represada).
                controle_aberto = False
                pedir_fim()
            else:
                linhas = (resto_controle + dados).split(b'\n')
                resto_controle = linhas.pop()[-4096:]
                for linha in linhas:
                    try:
                        pedido = json.loads(linha.decode('utf-8'))
                        if not isinstance(pedido, dict):
                            continue
                        if 'frente' in pedido:
                            frente = programa_na_frente(mestre, pid) if mestre_aberto and estado['status'] is None else None
                            avisar({'frente': frente, 'n': pedido['frente']})
                        c, r = pedido.get('cols'), pedido.get('rows')
                        if mestre_aberto and tamanho_valido(c, r):
                            definir_tamanho(mestre, c, r)
                    except (ValueError, AttributeError, OSError):
                        pass

        if pendente and mestre_aberto:
            try:
                del pendente[:os.write(mestre, pendente[:PEDACO])]
            except BlockingIOError:
                pass
            except OSError:
                pendente.clear()

        agora = time.monotonic()
        if estado['status'] is None and estado['limite'] is not None and agora >= estado['limite']:
            sinalizar_grupo(signal.SIGKILL)
            estado['limite'] = agora + 0.5
        if estado['status'] is not None and (not mestre_aberto or agora >= fim_da_leitura):
            break

    sinalizar_grupo(signal.SIGKILL)
    fechar_escravo()
    status = estado['status']
    codigo = os.WEXITSTATUS(status) if os.WIFEXITED(status) else 128 + os.WTERMSIG(status) if os.WIFSIGNALED(status) else 1
    avisar({'saiu': codigo})
    return codigo


if __name__ == '__main__':
    sys.exit(principal(sys.argv[1:]))
