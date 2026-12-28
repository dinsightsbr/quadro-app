// Os terminais de comandos do assunto, em abas: a pessoa abre ("Terminal" no rodapé do painel, ou o "+" das abas) e
// fecha (o "×" de cada aba) terminais pela conversa. No painel largo e na tela cheia eles ficam numa coluna ao lado do
// fio, com a alça de largura (lembrada no navegador); no painel lateral, na gaveta embaixo do fio.
//
// Cada terminal é um shell da pessoa na pasta do assunto (`TerminalDeComandos.tsx`): não conduz a conversa, e o campo
// de mensagem continua valendo. "Rodar no terminal" escreve o comando no terminal da aba em foco, sem Enter, como
// antes. Fechar uma aba encerra o shell; com um programa rodando na frente dele, só depois da confirmação. Esconder os
// terminais (o botão "Terminal" de novo) não encerra nada: os shells continuam abertos, e reabrir reconecta.

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as TeclaReact, type PointerEvent as PonteiroReact } from 'react';
import type { ResultadoAcao, TerminalDoCartao } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { Ic } from '../comum/icones.tsx';
import { cssVar } from '../quadro/nos.tsx';
import { TerminalDeComandos, type PedidoDeComando } from './TerminalDeComandos.tsx';

/** Quantos terminais de comandos um assunto pode ter (o servidor confere; `servidor/terminal/comandos.ts`). */
export const MAX_TERMINAIS_DO_ASSUNTO = 4;

type Numerado = TerminalDoCartao & { n: number };

type Props = {
  id: string;
  /** Os terminais de comandos que o servidor diz que o assunto tem. */
  noServidor: Numerado[];
  /** O último clique em "Rodar no terminal": vai para o terminal da aba em foco. */
  pedido: PedidoDeComando | null;
  /**
   * Maior que zero: a pessoa pediu um terminal (o botão "Terminal" sem nenhum aberto). Vale uma vez (`aoTomarAbrir`).
   */
  abrir: number;
  /** O pedido de abrir foi atendido: quem pediu o zera. */
  aoTomarAbrir: () => void;
  /** Ao lado do fio (painel largo e tela cheia), com a alça de largura; senão, a gaveta embaixo do fio. */
  aoLado: boolean;
  avisarAcao: (r: ResultadoAcao) => void;
  recarregar: () => void;
  /** Não sobrou terminal (o último foi fechado, ou nenhum chegou a abrir): a área sai da tela. */
  aoFechar: () => void;
};

// ---------- a largura da coluna, lembrada no navegador ----------

const CHAVE_DA_LARGURA = 'quadro.painel.terminais.largura';
export const LARGURA_PADRAO_DOS_TERMINAIS = 460;
export const limitarLarguraDosTerminais = (px: number): number => Math.round(Math.min(Math.max(px, 280), 900));
export function lerLarguraDosTerminais(): number {
  try {
    const v = Number(localStorage.getItem(CHAVE_DA_LARGURA));
    return Number.isFinite(v) && v > 0 ? limitarLarguraDosTerminais(v) : LARGURA_PADRAO_DOS_TERMINAIS;
  } catch {
    return LARGURA_PADRAO_DOS_TERMINAIS;
  }
}
function guardarLarguraDosTerminais(px: number): void {
  try {
    localStorage.setItem(CHAVE_DA_LARGURA, String(px));
  } catch {
    // sem armazém: a largura vale só até a página recarregar
  }
}

/** As abas à vista: o que o servidor tem e o que a pessoa acabou de abrir, sem o que ela acabou de fechar. */
export function abasDosTerminais(noServidor: number[], locais: number[], fechados: number[]): number[] {
  return [...new Set([...noServidor, ...locais])].filter((n) => !fechados.includes(n)).sort((a, b) => a - b);
}

export function TerminaisDeComandos({ id, noServidor, pedido, abrir, aoTomarAbrir, aoLado, avisarAcao, recarregar, aoFechar }: Props) {
  /** Abertos por aqui e que a leitura do assunto ainda não trouxe. */
  const [locais, setLocais] = useState<number[]>(() => (noServidor.length === 0 && pedido ? [1] : []));
  /** Fechados por aqui: a leitura do assunto que ainda os lista é velha. */
  const [fechados, setFechados] = useState<number[]>([]);
  const [ativo, setAtivo] = useState<number>(() => noServidor.find((t) => t.vivo)?.n ?? noServidor[0]?.n ?? 1);
  const [ocupado, setOcupado] = useState(false);
  const [confirmando, setConfirmando] = useState<{ n: number; mensagem: string } | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [largura, setLargura] = useState(lerLarguraDosTerminais);
  const raiz = useRef<HTMLElement>(null);
  /** O último pedido de "Rodar no terminal" que alguma aba já escreveu. */
  const entregue = useRef(0);
  const doServidor = noServidor.map((t) => t.n);
  const abas = abasDosTerminais(doServidor, locais, fechados);
  const chaveDoServidor = doServidor.join(',');
  // O servidor confirmou o que a pessoa abriu ou fechou: as anotações locais saem.
  useEffect(() => {
    setLocais((l) => (l.some((n) => doServidor.includes(n)) ? l.filter((n) => !doServidor.includes(n)) : l));
    setFechados((f) => (f.some((n) => !doServidor.includes(n)) ? f.filter((n) => doServidor.includes(n)) : f));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveDoServidor]);
  // A aba em foco é sempre uma que existe.
  const emFoco = abas.includes(ativo) ? ativo : (abas[0] ?? ativo);

  /** Um terminal está sendo aberto agora (vale antes de a tela ser refeita). */
  const abrindo = useRef(false);
  const novo = useCallback(() => {
    abrindo.current = true;
    setOcupado(true);
    setMensagem(null);
    // O tamanho de verdade chega logo depois, quando a tela do terminal mede a área dela.
    api
      .abrirComandos(id, 80, 24)
      .then((r) => {
        if (!r.ok || !r.terminal) {
          if (r.ok) return;
          avisarAcao(r);
          setMensagem(r.mensagem);
          return;
        }
        const n = r.terminal;
        setFechados((f) => f.filter((x) => x !== n));
        setLocais((l) => (l.includes(n) ? l : [...l, n]));
        setAtivo(n);
      })
      .catch((e: Error) => setMensagem(`Não consegui abrir o terminal: ${e.message}`))
      .finally(() => {
        abrindo.current = false;
        setOcupado(false);
        recarregar();
      });
  }, [id, avisarAcao, recarregar]);

  // O botão "Terminal" do painel, sem nenhum terminal aberto: abre o primeiro. O pedido vale uma vez: quem pediu o zera
  // (`aoTomarAbrir`), para a área remontada (o painel mudou de tamanho) não abrir outro terminal sozinha.
  const tomarAbrir = useRef(aoTomarAbrir);
  tomarAbrir.current = aoTomarAbrir;
  useEffect(() => {
    if (abrir <= 0) return;
    tomarAbrir.current();
    if (!abrindo.current) novo();
  }, [abrir, novo]);

  // Sem aba nenhuma (o último terminal foi fechado, ou o que foi pedido não abriu) a área sai da tela.
  const vazia = abas.length === 0 && !ocupado && !(pedido && pedido.n > entregue.current);
  const sair = useRef(aoFechar);
  sair.current = aoFechar;
  useEffect(() => {
    if (vazia && !abrindo.current && !mensagem) sair.current();
  }, [vazia, mensagem]);

  /** Fecha o terminal `n`: encerra o shell. Com um programa rodando na frente, o servidor pede a confirmação antes. */
  const fechar = (n: number, forcar = false) => {
    setOcupado(true);
    setMensagem(null);
    api
      .encerrarComandos(id, n, forcar)
      .then((r) => {
        if (r.confirmar) return setConfirmando({ n, mensagem: r.mensagem });
        setConfirmando(null);
        if (!r.ok) return setMensagem(r.mensagem);
        setFechados((f) => (f.includes(n) ? f : [...f, n]));
        setLocais((l) => l.filter((x) => x !== n));
      })
      .catch((e: Error) => setMensagem(`Não consegui fechar o terminal: ${e.message}`))
      .finally(() => {
        setOcupado(false);
        recarregar();
      });
  };

  // A alça da borda esquerda da coluna: arrastar muda a largura; as setas também (Shift anda mais).
  const mudarLargura = (px: number, guardar: boolean) => {
    const valor = limitarLarguraDosTerminais(px);
    setLargura(valor);
    if (guardar) guardarLarguraDosTerminais(valor);
  };
  const arrastar = (e: PonteiroReact<HTMLDivElement>) => {
    if (e.button !== 0 || !raiz.current) return;
    e.preventDefault();
    const direita = raiz.current.getBoundingClientRect().right;
    let ultima: number | null = null;
    const mover = (m: PointerEvent) => {
      ultima = direita - m.clientX;
      mudarLargura(ultima, false);
    };
    const soltar = () => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
      window.removeEventListener('pointercancel', soltar);
      document.body.classList.remove('arrastando-alca');
      if (ultima !== null) mudarLargura(ultima, true);
    };
    document.body.classList.add('arrastando-alca');
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
    window.addEventListener('pointercancel', soltar);
  };
  const teclarAlca = (e: TeclaReact<HTMLDivElement>) => {
    const passo = e.shiftKey ? 96 : 24;
    if (e.key === 'ArrowLeft') mudarLargura(largura + passo, true);
    else if (e.key === 'ArrowRight') mudarLargura(largura - passo, true);
    else return;
    e.preventDefault();
  };

  const situacao = (n: number): TerminalDoCartao | null => {
    const s = noServidor.find((t) => t.n === n);
    if (s) return s;
    // Aberto agora por aqui (a leitura do assunto ainda não o trouxe): a tela já pode ligar na saída dele.
    return locais.includes(n) && !(pedido && pedido.n > entregue.current) ? { vivo: true, simulado: false, desde: '' } : null;
  };
  return (
    <section ref={raiz} className={aoLado ? 'cmdts de-lado' : 'cmdts'} aria-label="Terminais de comandos do assunto" style={aoLado ? cssVar({ '--term-larg': `${largura}px` }) : undefined}>
      {aoLado && (
        <div
          className="alca-term"
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="Largura dos terminais"
          aria-valuenow={largura}
          aria-valuemin={280}
          aria-valuemax={900}
          title="Arraste para mudar a largura dos terminais (ou use as setas)"
          onPointerDown={arrastar}
          onKeyDown={teclarAlca}
        />
      )}
      <div className="cmdts-abas">
        <div role="tablist" aria-label="Terminais de comandos">
          {abas.map((n) => (
            <span key={n} className={n === emFoco ? 'cmdts-aba on' : 'cmdts-aba'}>
              <button type="button" role="tab" aria-selected={n === emFoco} title={`Terminal ${n}: um shell seu na pasta do assunto`} onClick={() => setAtivo(n)}>
                <Ic n="terminal" t={12} />
                Terminal {n}
              </button>
              <button type="button" className="cmdts-x" disabled={ocupado} aria-label={`Fechar o terminal ${n}`} title="Fecha este terminal: encerra o shell (pede confirmação se há um programa rodando nele)" onClick={() => fechar(n)}>
                <Ic n="x" t={11} />
              </button>
            </span>
          ))}
        </div>
        <button type="button" className="cmdts-mais" disabled={ocupado || abas.length >= MAX_TERMINAIS_DO_ASSUNTO} aria-label="Novo terminal" title={abas.length >= MAX_TERMINAIS_DO_ASSUNTO ? `No máximo ${MAX_TERMINAIS_DO_ASSUNTO} terminais por assunto` : 'Novo terminal: outro shell seu na pasta do assunto'} onClick={novo}>
          <Ic n="mais" t={12} />
        </button>
      </div>
      {confirmando && (
        <div className="cmdts-conf" role="alertdialog" aria-label="Fechar o terminal">
          <span>
            Terminal {confirmando.n}: {confirmando.mensagem}
          </span>
          <button type="button" className="btn sm pri" disabled={ocupado} onClick={() => fechar(confirmando.n, true)}>
            Fechar mesmo assim
          </button>
          <button type="button" className="btn sm" disabled={ocupado} onClick={() => setConfirmando(null)}>
            Cancelar
          </button>
        </div>
      )}
      {mensagem && (
        <p className="cmdt-msg" role="alert">
          {mensagem}
        </p>
      )}
      {abas.includes(emFoco) && (
        <TerminalDeComandos
          key={`comandos:${id}:${emFoco}`}
          id={id}
          n={emFoco}
          noServidor={situacao(emFoco)}
          pedido={pedido}
          jaFeito={entregue.current}
          aoTomar={(n) => {
            entregue.current = Math.max(entregue.current, n);
          }}
          avisarAcao={avisarAcao}
          recarregar={recarregar}
          aoFechar={() => {
            // O terminal nem chegou a abrir: a aba some.
            setLocais((l) => l.filter((x) => x !== emFoco));
            setFechados((f) => (doServidor.includes(emFoco) && !f.includes(emFoco) ? [...f, emFoco] : f));
          }}
          aoPedirFechar={() => fechar(emFoco)}
        />
      )}
    </section>
  );
}
