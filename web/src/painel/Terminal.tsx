// O terminal do cartão: o `claude` interativo desta conversa, rodando no servidor da máquina do assunto, no
// lugar do fio. A saída chega por SSE e as teclas vão por POST; o xterm só é carregado quando o terminal abre.
// Fechar o painel não encerra o terminal (reabrir reconecta); "Encerrar terminal" e "Voltar ao fio" encerram.

import { useEffect, useRef, useState } from 'react';
import type { ResultadoAcao, SessaoQuadro } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { Ic } from '../comum/icones.tsx';
import { criarCanalDeEntrada, lerSaida, type TelaDoTerminal } from './terminal.ts';
import { carregarXterm } from './xterm.ts';

type Props = {
  id: string;
  sessao: SessaoQuadro;
  simular: boolean;
  avisar: (texto: string, erro?: boolean) => void;
  avisarAcao: (r: ResultadoAcao) => void;
  recarregar: () => void;
  /** Mostra o fio de novo (a vista; quem encerra o terminal é o botão). */
  aoVoltar: () => void;
  /** O painel está largo, para o terminal ter mais colunas. */
  largo: boolean;
  aoAlargar: (largo: boolean) => void;
  /**
   * A conversa num terminal de fora do Quadro (a janela do Terminal desta máquina, por ssh quando o assunto é de outra,
   * ou o comando para copiar onde não há Terminal).
   */
  fora?: { semTerminal: boolean; desligado: boolean; dica: string; abrir: () => void };
};

type Fase = 'abrindo' | 'vivo' | 'acabou';

export function TerminalDoCartao({ id, sessao, simular, avisar, avisarAcao, recarregar, aoVoltar, largo, aoAlargar, fora }: Props) {
  const noServidor = sessao.terminal ?? null;
  const caixa = useRef<HTMLDivElement>(null);
  const tela = useRef<TelaDoTerminal | null>(null);
  /** A pessoa pediu para abrir: vale até o servidor responder (o pedido é o mesmo se o efeito rodar duas vezes). */
  const abrir = useRef(false);
  const existe = useRef(noServidor !== null);
  /** Foi a pessoa que pediu para encerrar: o fim que chega não é o programa saindo sozinho. */
  const encerrando = useRef(false);
  existe.current = noServidor !== null;
  const [pedido, setPedido] = useState(false);
  const [rodada, setRodada] = useState(0);
  const [fase, setFase] = useState<Fase>('abrindo');
  const [fim, setFim] = useState<{ codigo: number | null; motivo?: string } | null>(null);
  const [simulado, setSimulado] = useState(noServidor?.simulado ?? simular);
  const [ocupado, setOcupado] = useState(false);
  const montado = pedido || noServidor !== null;
  const falha = (e: Error) => avisar(e.message, true);

  useEffect(() => {
    if (!montado) return;
    let vale = true;
    let desligar = () => {};
    // Depois de montado, o terminal fica à vista (com a última tela) mesmo quando o servidor já o esqueceu.
    setPedido(true);
    setFase('abrindo');
    setFim(null);
    void (async () => {
      const criarTela = await carregarXterm();
      if (!vale || !caixa.current) return;
      const t = criarTela(caixa.current);
      tela.current = t;
      desligar = () => t.destruir();
      let tamanho = t.ajustar();
      if (abrir.current || !existe.current) {
        const r = await api.abrirTerminal(id, tamanho.cols, tamanho.rows);
        if (!vale) return;
        abrir.current = false;
        recarregar();
        if (!r.ok) {
          avisarAcao(r);
          // Sem terminal nenhum no servidor, volta a oferecer o botão. Com o que acabou ainda guardado ("Abrir de
          // novo" recusado), segue e mostra de novo a última tela dele.
          if (!existe.current) {
            setPedido(false);
            return;
          }
        }
      }
      let vivo = false;
      /**
       * Só depois de a tela reescrever o que o servidor guardava: ao reescrever, o xterm responde de novo às consultas
       * antigas do programa (cursor, cores, tipo de terminal), e essas respostas não podem ir para o programa como teclas.
       */
      let aceitando = false;
      let reserva: ReturnType<typeof setTimeout> | null = null;
      const mandarTamanho = () => {
        const novo = t.ajustar();
        const mudou = novo.cols !== tamanho.cols || novo.rows !== tamanho.rows;
        tamanho = novo;
        return mudou;
      };
      const canal = criarCanalDeEntrada({ enviar: (dados) => api.entradaTerminal(id, dados), aoFalhar: (e) => avisar(`O que você digitou não chegou ao terminal: ${e.message}`, true) });
      t.aoDigitar((dados) => vivo && aceitando && canal.digitar(dados));
      const leitor = lerSaida({
        criarFonte: (desde) => api.saidaDoTerminal(id, desde),
        escrever: (dados) => t.escrever(dados),
        reiniciar: () => t.reiniciar(),
        aoPronto: () => {
          const liberar = () => {
            aceitando = true;
          };
          // Libera quando a tela terminar de reescrever o que veio; o prazo é só uma reserva.
          t.escrever(new Uint8Array(0), liberar);
          reserva = setTimeout(liberar, 1500);
        },
        aoInicio: (i) => {
          vivo = i.vivo;
          aceitando = false;
          if (reserva) clearTimeout(reserva);
          setSimulado(i.simulado);
          setFase(i.vivo ? 'vivo' : 'acabou');
          if (!i.vivo) setFim({ codigo: i.codigo ?? null, ...(i.erro ? { motivo: i.erro } : {}) });
          // O painel pode ter outro tamanho do que o terminal tinha quando abriu (ou quando outro painel o ajustou).
          mandarTamanho();
          if (i.vivo && (i.cols !== tamanho.cols || i.rows !== tamanho.rows)) void api.tamanhoTerminal(id, tamanho.cols, tamanho.rows).catch(() => {});
        },
        aoFim: (codigo) => {
          vivo = false;
          setFase('acabou');
          setFim((f) => f ?? (encerrando.current ? { codigo, motivo: 'Terminal encerrado.' } : { codigo }));
          recarregar();
        },
        aoFechar: () => {
          vivo = false;
          setFase('acabou');
          setFim((f) => f ?? { codigo: null, motivo: 'O terminal não está mais aberto neste servidor.' });
        },
      });
      let agendado: ReturnType<typeof setTimeout> | null = null;
      const observador =
        typeof ResizeObserver === 'undefined'
          ? null
          : new ResizeObserver(() => {
              if (agendado) clearTimeout(agendado);
              agendado = setTimeout(() => {
                if (mandarTamanho() && vivo) void api.tamanhoTerminal(id, tamanho.cols, tamanho.rows).catch(() => {});
              }, 120);
            });
      observador?.observe(caixa.current);
      t.focar();
      desligar = () => {
        if (agendado) clearTimeout(agendado);
        if (reserva) clearTimeout(reserva);
        observador?.disconnect();
        leitor.fechar();
        canal.fechar();
        t.destruir();
      };
      if (!vale) desligar();
    })().catch((e: Error) => {
      if (!vale) return;
      avisar(`Não consegui abrir o terminal: ${e.message}`, true);
      setPedido(false);
    });
    return () => {
      vale = false;
      tela.current = null;
      desligar();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, montado, rodada]);

  const pedirAbertura = () => {
    encerrando.current = false;
    abrir.current = true;
    setPedido(true);
    setRodada((n) => n + 1);
  };
  /** Encerra o programa no servidor (pedido, SIGTERM, SIGKILL). `voltar`: mostra o fio em seguida. */
  const encerrar = (voltar: boolean) => {
    encerrando.current = true;
    setOcupado(true);
    api
      .encerrarTerminal(id)
      .then((r) => {
        if (!r.ok) {
          encerrando.current = false;
          return avisarAcao(r);
        }
        if (voltar) {
          setPedido(false);
          aoVoltar();
        } else setFim((f) => f ?? { codigo: null, motivo: 'Terminal encerrado.' });
      })
      .catch(falha)
      .finally(() => {
        setOcupado(false);
        recarregar();
      });
  };

  if (!montado) {
    return (
      <div className="termvazio">
        <p>
          O terminal roda o <code>claude</code> interativo desta conversa (<code>claude --resume</code>), na mesma conta, na mesma pasta e no mesmo modelo, no servidor da máquina do assunto.
        </p>
        <p>Um condutor de cada vez: ao abrir, a sessão que o fio conduz é encerrada. Enquanto o terminal estiver aberto, mande as mensagens por ele. Fechar o painel não o encerra.</p>
        {simular && <p className="termsim">Modo simular: o claude não é aberto. O terminal roda um programa que só repete o que você digita.</p>}
        <div className="cr">
          <button className="btn sm pri" onClick={pedirAbertura}>
            <Ic n="terminal" t={13} />
            Abrir terminal
          </button>
          {fora && (
            <button className="btn sm" disabled={fora.desligado} title={fora.dica} onClick={fora.abrir}>
              {fora.semTerminal ? 'Ver o comando para outro terminal' : 'Abrir numa janela do Terminal'}
            </button>
          )}
          <button className="btn sm" onClick={aoVoltar}>
            Voltar ao fio
          </button>
        </div>
      </div>
    );
  }
  const rotulo =
    fase === 'abrindo'
      ? 'Abrindo o terminal…'
      : fase === 'vivo'
        ? 'Terminal aberto: é ele quem conduz a conversa'
        : (fim?.motivo ?? `O terminal acabou${fim?.codigo === null || fim?.codigo === undefined ? '' : ` (código ${fim.codigo})`}.`);
  return (
    <div className="term" role="group" aria-label="Terminal do assunto">
      {simulado && (
        <div className="termsim" role="note">
          Simulado: este terminal só repete o que você digita. O claude não foi aberto.
        </div>
      )}
      <div className="termbar">
        <span className={fase === 'vivo' ? 'st run' : 'st'}>
          <i />
          {rotulo}
        </span>
        <span className="sp" />
        <button className="btn sm" title={largo ? 'Deixa o painel na largura do fio (menos colunas no terminal)' : 'Alarga o painel para o terminal ter mais colunas'} onClick={() => aoAlargar(!largo)}>
          {largo ? 'Estreitar' : 'Alargar'}
        </button>
        {fase === 'vivo' && (
          <button className="btn sm" disabled={ocupado} title="Encerra o claude do terminal e deixa a última tela à vista" onClick={() => encerrar(false)}>
            Encerrar terminal
          </button>
        )}
        {fase === 'acabou' && (
          <button className="btn sm" disabled={ocupado} onClick={pedirAbertura}>
            Abrir de novo
          </button>
        )}
        <button className="btn sm pri" disabled={ocupado} title="Encerra o terminal, se estiver aberto; a próxima mensagem do fio retoma a conversa" onClick={() => encerrar(true)}>
          Voltar ao fio
        </button>
      </div>
      {/* O Esc e as outras teclas são do programa do terminal: não sobem para os atalhos do quadro. */}
      <div className="termtela" ref={caixa} onKeyDown={(e) => e.stopPropagation()} onClick={() => tela.current?.focar()} />
    </div>
  );
}
