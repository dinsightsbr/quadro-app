// Os eventos do servidor (SSE) lidos do corpo de um `fetch`: o `EventSource` do navegador não manda cabeçalho, e o segredo
// da sessão vai num. Faz o que ele faz, com a mesma cara (`readyState`, `onopen`, `onerror`, `addEventListener`, `close`):
//
// - a ligação que cai volta sozinha, dizendo o último id recebido (`Last-Event-ID`), depois da espera que o servidor pediu
//   (`retry`). Nesse meio, `readyState` é 0;
// - a resposta que não é um fluxo (401, 502, JSON) fecha de vez: `readyState` 2 e `onerror`. Quem recria, com espera que
//   cresce, é o `manterFonte` (reconectar.ts);
// - `close()` corta o pedido no ar e a espera.

import type { FonteReconectavel } from '../reconectar.ts';
import { pedirApi } from './pedirApi.ts';

export type EventoDoFluxo = { data: string; lastEventId: string };
export type FonteDeEventos = FonteReconectavel & { addEventListener(tipo: string, fn: (e: EventoDoFluxo) => void): void };

const ESPERA_PADRAO_MS = 3000;
/** A espera que o servidor pede fica entre estas duas: a máquina de lá não põe a tela a pedir sem parar. */
const ESPERA_MINIMA_MS = 500;
const ESPERA_MAXIMA_MS = 60_000;
/** Um evento maior do que isto não é do Quadro: a ligação cai, em vez de encher a memória. */
const MAX_DO_EVENTO = 32 * 1024 * 1024;

/**
 * Monta os eventos do texto que chega em pedaços quaisquer (o corte pode cair no meio de um campo ou entre o `\r` e o `\n`).
 * O evento só sai na linha em branco: o que ficou pela metade quando a ligação caiu é descartado, e volta pelo id.
 */
export function leitorDeEventos(d: { aoEvento: (tipo: string, e: EventoDoFluxo) => void; aoEsperar?: (ms: number) => void; ultimoId?: string }) {
  let resto = '';
  let acabouEmCr = false;
  let tipo = '';
  let dados: string[] = [];
  let tamanho = 0;
  let id = d.ultimoId ?? '';
  /** O id do último evento inteiro: o do que ficou pela metade não conta, ou ele se perderia na volta. */
  let confirmado = id;

  function linha(l: string): void {
    if (l === '') {
      const [t, partes] = [tipo, dados];
      tipo = '';
      dados = [];
      tamanho = 0;
      confirmado = id;
      if (partes.length) d.aoEvento(t || 'message', { data: partes.join('\n'), lastEventId: id });
      return;
    }
    const i = l.indexOf(':');
    if (i === 0) return; // comentário: o pulso que mantém a ligação viva
    const campo = i < 0 ? l : l.slice(0, i);
    const valor = i < 0 ? '' : l.slice(l[i + 1] === ' ' ? i + 2 : i + 1);
    if (campo === 'data') {
      dados.push(valor);
      tamanho += valor.length;
    } else if (campo === 'event') tipo = valor;
    else if (campo === 'id') {
      if (!valor.includes('\0')) id = valor;
    } else if (campo === 'retry' && /^\d{1,9}$/.test(valor)) d.aoEsperar?.(Number(valor));
  }

  return {
    receber(texto: string): void {
      if (texto === '') return;
      let de = acabouEmCr && texto[0] === '\n' ? 1 : 0;
      acabouEmCr = false;
      const quebra = /\r\n|\n|\r/g;
      quebra.lastIndex = de;
      for (let m = quebra.exec(texto); m; m = quebra.exec(texto)) {
        const l = resto + texto.slice(de, m.index);
        resto = '';
        de = m.index + m[0].length;
        acabouEmCr = m[0] === '\r' && de === texto.length;
        linha(l);
      }
      resto += texto.slice(de);
      if (resto.length + tamanho > MAX_DO_EVENTO) throw new Error('evento grande demais');
    },
    ultimoId: () => confirmado,
  };
}

export function abrirFluxo(url: string): FonteDeEventos {
  const ouvintes = new Map<string, ((e: EventoDoFluxo) => void)[]>();
  let controle = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let espera = ESPERA_PADRAO_MS;
  let ultimoId = '';
  const fechado = () => fonte.readyState === 2;

  const fonte: FonteDeEventos = {
    readyState: 0,
    onopen: null,
    onerror: null,
    addEventListener: (tipo, fn) => void ouvintes.set(tipo, [...(ouvintes.get(tipo) ?? []), fn]),
    close() {
      fonte.readyState = 2;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      controle.abort();
    },
  };

  /** A resposta não é um fluxo: nada de tentar de novo daqui. */
  function desistir(): void {
    if (fechado()) return;
    fonte.close();
    fonte.onerror?.();
  }
  function caiu(): void {
    if (fechado()) return;
    controle.abort();
    fonte.readyState = 0;
    timer = setTimeout(() => void ligar(), espera);
    fonte.onerror?.();
  }

  async function ligar(): Promise<void> {
    timer = null;
    controle = new AbortController();
    const { signal } = controle;
    let r: Response;
    try {
      r = await pedirApi(url, { cache: 'no-store', signal, headers: { Accept: 'text/event-stream', ...(ultimoId ? { 'Last-Event-ID': ultimoId } : {}) } });
    } catch {
      return signal.aborted ? undefined : caiu();
    }
    if (signal.aborted) return;
    if (r.status !== 200 || !r.body || !/^text\/event-stream(?:;|$)/i.test(r.headers.get('content-type') ?? '')) return desistir();
    fonte.readyState = 1;
    fonte.onopen?.();
    const leitor = leitorDeEventos({
      ultimoId,
      aoEsperar: (ms) => (espera = Math.min(ESPERA_MAXIMA_MS, Math.max(ESPERA_MINIMA_MS, ms))),
      aoEvento: (tipo, e) => {
        for (const fn of ouvintes.get(tipo) ?? []) {
          if (signal.aborted) return;
          // O erro de quem ouve é dele: não derruba a ligação nem os outros.
          try {
            fn(e);
          } catch (erro) {
            console.error(erro);
          }
        }
      },
    });
    // O `stream` guarda o caractere partido entre dois pedaços.
    const texto = new TextDecoder();
    const corpo = r.body.getReader();
    try {
      for (;;) {
        const { done, value } = await corpo.read();
        if (signal.aborted) return;
        if (done) break;
        leitor.receber(texto.decode(value, { stream: true }));
        if (signal.aborted) return;
      }
    } catch {
      if (signal.aborted) return;
    }
    ultimoId = leitor.ultimoId();
    caiu();
  }
  void ligar();
  return fonte;
}
