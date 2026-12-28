// O terminal de comandos do assunto ("Rodar no terminal"): uma gaveta embaixo do fio, com um shell da pessoa na pasta
// do assunto. O servidor escreve na linha dele o comando de um bloco de código de uma mensagem do Claude, **sem
// Enter**: quem confere e aperta Enter é a pessoa, aqui. Não é o terminal do cartão (o `claude` que conduz a conversa):
// o campo de mensagem continua valendo. Fechar o painel não encerra o shell (reabrir reconecta); "Encerrar" encerra o
// shell e o que estiver rodando nele.

import { useEffect, useRef, useState } from 'react';
import type { ResultadoAcao, TerminalDoCartao } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { criarCanalDeEntrada, lerSaida, type TelaDoTerminal } from './terminal.ts';
import { carregarXterm } from './xterm.ts';

/** Um clique em "Rodar no terminal": o comando, se veio do teclado e quem espera saber se foi escrito. */
export type PedidoDeComando = { n: number; comando: string; teclado: boolean; responder: (ok: boolean) => void };

type Props = {
  id: string;
  /** O número deste terminal no assunto (até 4, em abas); o primeiro é o 1. */
  n?: number;
  /** O que o servidor diz deste terminal de comandos (null: não há um aberto). */
  noServidor: TerminalDoCartao | null;
  /** O último clique em "Rodar no terminal": cada `n` do pedido é escrito uma vez. */
  pedido: PedidoDeComando | null;
  /** O último pedido que já foi escrito em algum terminal do assunto: trocar de aba não o escreve de novo. */
  jaFeito?: number;
  /** Este terminal pegou o pedido `n` para escrever. */
  aoTomar?: (n: number) => void;
  avisarAcao: (r: ResultadoAcao) => void;
  recarregar: () => void;
  /** O terminal sai da tela (nem chegou a abrir). */
  aoFechar: () => void;
  /** "Fechar": quem tem as abas fecha este terminal (com a confirmação, se há programa rodando). */
  aoPedirFechar?: () => void;
};

type Fase = 'abrindo' | 'vivo' | 'acabou';

export function TerminalDeComandos({ id, n: numero = 1, noServidor, pedido, jaFeito = 0, aoTomar, avisarAcao, recarregar, aoFechar, aoPedirFechar }: Props) {
  const caixa = useRef<HTMLDivElement>(null);
  const tela = useRef<TelaDoTerminal | null>(null);
  /** O que escreve um pedido no terminal, depois de a tela (o xterm) estar pronta. */
  const escrever = useRef<((p: PedidoDeComando) => void) | null>(null);
  /** O último pedido já mandado ao servidor. */
  const feitos = useRef(jaFeito);
  const tomar = useRef(aoTomar);
  tomar.current = aoTomar;
  const pedidoAtual = useRef(pedido);
  pedidoAtual.current = pedido;
  const existe = useRef(noServidor !== null);
  existe.current = noServidor !== null;
  const [fase, setFase] = useState<Fase>('abrindo');
  const [fim, setFim] = useState<number | null>(null);
  const [simulado, setSimulado] = useState(noServidor?.simulado ?? false);
  /** O comando que o Quadro escreveu por último, inteiro: é o que o Enter da pessoa roda. */
  const [escrito, setEscrito] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let vale = true;
    let desligar = () => {};
    void (async () => {
      const criarTela = await carregarXterm();
      if (!vale || !caixa.current) return;
      const t = criarTela(caixa.current);
      tela.current = t;
      desligar = () => t.destruir();
      let tamanho = t.ajustar();
      let vivo = false;
      /** Só depois de a tela reescrever o que o servidor guardava: as respostas do xterm às consultas antigas não são teclas. */
      let aceitando = false;
      let reserva: ReturnType<typeof setTimeout> | null = null;
      let leitor: { fechar(): void } | null = null;
      const canal = criarCanalDeEntrada({ enviar: (dados) => api.entradaComandos(id, dados, numero), aoFalhar: (e) => setMensagem(`O que você digitou não chegou ao terminal: ${e.message}`) });
      t.aoDigitar((dados) => vivo && aceitando && canal.digitar(dados));
      const mandarTamanho = () => {
        const novo = t.ajustar();
        const mudou = novo.cols !== tamanho.cols || novo.rows !== tamanho.rows;
        tamanho = novo;
        return mudou;
      };
      /** Liga a tela à saída do terminal do servidor (de novo, quando ele abriu outro shell). */
      const ligar = () => {
        leitor?.fechar();
        const meu = lerSaida({
          criarFonte: (desde) => api.saidaDosComandos(id, desde, numero),
          escrever: (dados) => t.escrever(dados),
          reiniciar: () => t.reiniciar(),
          aoPronto: () => {
            const liberar = () => {
              aceitando = true;
            };
            t.escrever(new Uint8Array(0), liberar);
            reserva = setTimeout(liberar, 1500);
          },
          aoInicio: (i) => {
            vivo = i.vivo;
            aceitando = false;
            if (reserva) clearTimeout(reserva);
            setSimulado(i.simulado);
            setFase(i.vivo ? 'vivo' : 'acabou');
            setFim(i.vivo ? null : (i.codigo ?? null));
            mandarTamanho();
            if (i.vivo && (i.cols !== tamanho.cols || i.rows !== tamanho.rows)) void api.tamanhoComandos(id, tamanho.cols, tamanho.rows, numero).catch(() => {});
          },
          aoFim: (codigo) => {
            vivo = false;
            setFase('acabou');
            setFim(codigo);
            recarregar();
          },
          aoFechar: () => {
            if (leitor !== meu) return;
            leitor = null;
            vivo = false;
            setFase('acabou');
          },
        });
        leitor = meu;
      };
      const mandar = async (p: PedidoDeComando) => {
        setMensagem(null);
        let r: ResultadoAcao;
        try {
          r = await api.escreverComando(id, p.comando, tamanho.cols, tamanho.rows, numero);
        } catch (e) {
          r = { ok: false, simulado: false, mensagem: `Não consegui escrever o comando no terminal: ${e instanceof Error ? e.message : String(e)}`, passos: [] };
        }
        p.responder(r.ok);
        if (!vale) return;
        recarregar();
        if (!r.ok) {
          // Sem terminal nenhum (a pasta saiu, o servidor está cheio): não há o que mostrar na gaveta.
          if (!leitor && !existe.current) {
            avisarAcao(r);
            aoFechar();
          } else setMensagem(r.mensagem);
          return;
        }
        setEscrito(p.comando);
        // O servidor abriu outro shell (o de antes tinha acabado, ou não havia): a tela passa a ler a saída dele.
        if (!leitor || !vivo) ligar();
        // Clique do ponteiro: o foco vai para o terminal, e o Enter já é o da pessoa. Pelo teclado o foco fica no
        // botão: a tecla que acionou o botão (ou a repetição dela) não pode chegar ao terminal como Enter.
        if (!p.teclado) t.focar();
      };
      escrever.current = (p) => void mandar(p);
      let agendado: ReturnType<typeof setTimeout> | null = null;
      const observador =
        typeof ResizeObserver === 'undefined'
          ? null
          : new ResizeObserver(() => {
              if (agendado) clearTimeout(agendado);
              agendado = setTimeout(() => {
                if (mandarTamanho() && vivo) void api.tamanhoComandos(id, tamanho.cols, tamanho.rows, numero).catch(() => {});
              }, 120);
            });
      observador?.observe(caixa.current);
      desligar = () => {
        if (agendado) clearTimeout(agendado);
        if (reserva) clearTimeout(reserva);
        observador?.disconnect();
        leitor?.fechar();
        canal.fechar();
        t.destruir();
      };
      // O painel reabriu com um terminal de comandos já aberto (ou com a última tela de um que acabou): reconecta.
      if (existe.current) ligar();
      const p = pedidoAtual.current;
      if (p && p.n > feitos.current) {
        feitos.current = p.n;
        tomar.current?.(p.n);
        void mandar(p);
      } else if (!existe.current) setFase('acabou');
    })().catch((e: Error) => {
      if (!vale) return;
      pedidoAtual.current?.responder(false);
      avisarAcao({ ok: false, simulado: false, mensagem: `Não consegui abrir o terminal de comandos: ${e.message}`, passos: [] });
      aoFechar();
    });
    return () => {
      vale = false;
      tela.current = null;
      escrever.current = null;
      desligar();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, numero]);

  // Outro clique em "Rodar no terminal" com a gaveta já montada.
  const n = pedido?.n ?? 0;
  useEffect(() => {
    const p = pedidoAtual.current;
    if (!p || p.n <= feitos.current || !escrever.current) return;
    feitos.current = p.n;
    tomar.current?.(p.n);
    escrever.current(p);
  }, [n]);

  /** Encerra o shell no servidor (e o que estiver rodando nele) e fecha a gaveta. */
  const encerrar = () => {
    if (aoPedirFechar) return aoPedirFechar();
    setOcupado(true);
    api
      .encerrarComandos(id, numero, true)
      .then((r) => {
        if (!r.ok) return setMensagem(r.mensagem);
        aoFechar();
      })
      .catch((e: Error) => setMensagem(e.message))
      .finally(() => {
        setOcupado(false);
        recarregar();
      });
  };

  const rotulo =
    fase === 'abrindo'
      ? 'Abrindo o terminal de comandos…'
      : fase === 'vivo'
        ? escrito
          ? 'Comando escrito, sem Enter: confira e aperte Enter no terminal'
          : 'Terminal de comandos aberto na pasta do assunto'
        : `O terminal de comandos acabou${fim === null ? '' : ` (código ${fim})`}.`;
  return (
    <section className="cmdt" aria-label={numero === 1 ? 'Terminal de comandos do assunto' : `Terminal de comandos ${numero} do assunto`} data-fase={fase} data-terminal={numero}>
      {simulado && (
        <div className="termsim" role="note">
          Simulado: este terminal só repete o que você digita. Nada roda.
        </div>
      )}
      <div className="termbar">
        <span className={fase === 'vivo' ? 'st run' : 'st'} role="status">
          <i />
          {rotulo}
        </span>
        <span className="sp" />
        <button className="btn sm" disabled={ocupado} title={fase === 'vivo' ? 'Encerra o shell (e o que estiver rodando nele) e fecha esta gaveta' : 'Fecha esta gaveta'} onClick={encerrar}>
          {fase === 'vivo' ? 'Encerrar' : 'Fechar'}
        </button>
      </div>
      {/* O comando inteiro, como foi escrito: é o que o Enter da pessoa roda. */}
      {escrito && fase === 'vivo' && (
        <pre className="cmdt-cmd" role="group" aria-label="Comando escrito no terminal, sem Enter">
          <code>{escrito}</code>
        </pre>
      )}
      {mensagem && (
        <p className="cmdt-msg" role="alert">
          {mensagem}
        </p>
      )}
      {/* O Esc, o Enter e as outras teclas são do shell: não sobem para os atalhos do quadro. */}
      <div className="termtela" ref={caixa} onKeyDown={(e) => e.stopPropagation()} onClick={() => tela.current?.focar()} />
    </section>
  );
}
