// @vitest-environment jsdom
// A leitura dos eventos pelo corpo do `fetch`: o corte em qualquer lugar, a reconexão com o último id, o que fecha de vez e o
// fechamento ao sair da tela. O servidor é um `fetch` de mentira com o corpo que o teste escreve.

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { manterFonte } from '../reconectar.ts';
import { abrirFluxo, leitorDeEventos } from './fluxo.ts';
import { guardarSegredo } from './pedirApi.ts';

const SEGREDO = 's'.repeat(43);
type Ligacao = { url: string; cabecalhos: Record<string, string>; sinal: AbortSignal; mandar(t: string | Uint8Array): Promise<void>; acabar(): Promise<void>; quebrar(): Promise<void> };
let ligacoes: Ligacao[];
/** Como o servidor responde à próxima ligação; padrão: um fluxo. */
let resposta: (() => Response | Promise<Response>) | null;

const andar = () => vi.advanceTimersByTimeAsync(0);
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  guardarSegredo(SEGREDO);
  ligacoes = [];
  resposta = null;
  vi.stubGlobal('fetch', async (url: string, o: { headers: Record<string, string>; signal: AbortSignal }) => {
    let controle!: ReadableStreamDefaultController<Uint8Array>;
    const corpo = new ReadableStream<Uint8Array>({ start: (c) => void (controle = c) });
    o.signal.addEventListener('abort', () => {
      try {
        controle.error(new DOMException('cortado', 'AbortError'));
      } catch {
        // já tinha acabado
      }
    });
    ligacoes.push({
      url,
      cabecalhos: o.headers,
      sinal: o.signal,
      mandar: async (t) => (controle.enqueue(typeof t === 'string' ? new TextEncoder().encode(t) : t), void (await andar())),
      acabar: async () => (controle.close(), void (await andar())),
      quebrar: async () => (controle.error(new TypeError('network error')), void (await andar())),
    });
    if (resposta) return resposta();
    return new Response(corpo, { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function abrir(tipos = ['saida']) {
  const visto: string[] = [];
  const f = abrirFluxo('/api/eventos');
  f.onopen = () => visto.push('abriu');
  f.onerror = () => visto.push(`erro:${f.readyState}`);
  for (const t of tipos) f.addEventListener(t, (e) => visto.push(`${t}[${e.lastEventId}]=${e.data}`));
  await andar();
  return { f, visto };
}

test('cortado em qualquer byte, também no meio de um caractere ou entre o \\r e o \\n, o fluxo dá os mesmos eventos', () => {
  const texto = ': pulso\r\nretry: 700\n\nid: a:1\nevent: saida\ndata: ação 🚀\ndata:segunda\r\n\r\nevent: só tipo\n\rdata: {"a": "b: c"}\r\rid\ndata\n\nid: x\0y\ndata:  dois espaços\n\nevent: pela metade\ndata: não sai';
  const bytes = new TextEncoder().encode(texto);
  const ler = (cortes: number[]) => {
    const visto: unknown[] = [];
    const leitor = leitorDeEventos({ aoEvento: (tipo, e) => visto.push([tipo, e.data, e.lastEventId]), aoEsperar: (ms) => visto.push(ms) });
    const decodificador = new TextDecoder();
    let de = 0;
    for (const ate of [...cortes, bytes.length]) {
      leitor.receber(decodificador.decode(bytes.subarray(de, ate), { stream: true }));
      de = ate;
    }
    return visto;
  };
  const inteiro = ler([]);
  expect(inteiro).toEqual([700, ['saida', 'ação 🚀\nsegunda', 'a:1'], ['message', '{"a": "b: c"}', 'a:1'], ['message', '', ''], ['message', ' dois espaços', '']]);
  for (let i = 0; i <= bytes.length; i += 1) for (const passo of [0, 1, 2, 3, 7]) expect([i, passo, ler([i, Math.min(bytes.length, i + passo)])]).toEqual([i, passo, inteiro]);
  expect(ler(Array.from({ length: bytes.length - 1 }, (_, i) => i + 1))).toEqual(inteiro);
});

test('o pedido leva o segredo da sessão e os eventos chegam a quem os ouve; o erro de quem ouve não derruba a ligação', async () => {
  const calado = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { f, visto } = await abrir();
  expect(ligacoes.map((l) => [l.url, l.cabecalhos['X-Quadro-Segredo'], l.cabecalhos['Last-Event-ID']])).toEqual([['/api/eventos', SEGREDO, undefined]]);
  expect([f.readyState, visto]).toEqual([1, ['abriu']]);
  f.addEventListener('ruim', () => {
    throw new Error('tela com defeito');
  });
  await ligacoes[0]!.mandar('event: ruim\ndata: 1\n\nevent: outro\ndata: 2\n\nid: 1\nevent: saida\ndata: a\n\n');
  expect(visto).toEqual(['abriu', 'saida[1]=a']);
  expect([f.readyState, calado.mock.calls.length]).toEqual([1, 1]);
  calado.mockRestore();
  // O corte da rede cai no meio de um caractere.
  const bytes = new TextEncoder().encode('id: 2\nevent: saida\ndata: ação 🚀\n\n');
  for (const b of bytes) await ligacoes[0]!.mandar(Uint8Array.of(b));
  expect(visto.at(-1)).toBe('saida[2]=ação 🚀');
  f.close();
});

test('a ligação que cai volta sozinha, depois da espera do servidor, dizendo o último id; o evento pela metade não sai', async () => {
  const { f, visto } = await abrir();
  await ligacoes[0]!.mandar('retry: 1000\n\nid: m:7\nevent: saida\ndata: a\n\nid: m:8\nevent: saida\ndata: b');
  await ligacoes[0]!.acabar();
  expect([f.readyState, visto]).toEqual([0, ['abriu', 'saida[m:7]=a', 'erro:0']]);
  await vi.advanceTimersByTimeAsync(999);
  expect(ligacoes).toHaveLength(1);
  // O servidor está reiniciando: a rede recusa, e a fonte insiste.
  resposta = () => Promise.reject(new TypeError('Failed to fetch'));
  await vi.advanceTimersByTimeAsync(1);
  expect([ligacoes.length, f.readyState]).toEqual([2, 0]);
  resposta = null;
  await vi.advanceTimersByTimeAsync(1000);
  expect(ligacoes.map((l) => l.cabecalhos['Last-Event-ID'])).toEqual([undefined, 'm:7', 'm:7']);
  await ligacoes[2]!.mandar('id: m:8\nevent: saida\ndata: b\n\n');
  await ligacoes[2]!.quebrar();
  expect(visto).toEqual(['abriu', 'saida[m:7]=a', 'erro:0', 'erro:0', 'abriu', 'saida[m:8]=b', 'erro:0']);
  f.close();
});

test('a espera que o servidor pede tem piso: um `retry: 0` da outra máquina não vira pedido sem parar', async () => {
  const { f } = await abrir();
  await ligacoes[0]!.mandar('retry: 0\n\n');
  await ligacoes[0]!.acabar();
  await vi.advanceTimersByTimeAsync(499);
  expect(ligacoes).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(ligacoes).toHaveLength(2);
  f.close();
});

test('resposta que não é fluxo (401, 502, JSON, página) fecha de vez, sem tentar de novo', async () => {
  for (const r of [
    () => new Response('{"entrar":true}', { status: 401, headers: { 'content-type': 'application/json' } }),
    () => new Response('data: x\n\n', { status: 502, headers: { 'content-type': 'text/event-stream' } }),
    () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }),
    () => new Response('data: x\n\n', { status: 200, headers: { 'content-type': 'text/event-streamx' } }),
  ]) {
    ligacoes = [];
    resposta = r;
    const { f, visto } = await abrir(['message']);
    expect([f.readyState, visto]).toEqual([2, ['erro:2']]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(ligacoes).toHaveLength(1);
  }
});

test('fechar ao sair da tela corta o pedido no ar, a leitura e a espera, e nada mais chega', async () => {
  // Com o pedido ainda sem resposta.
  let responder!: (r: Response) => void;
  resposta = () => new Promise((ok) => (responder = ok));
  const semResposta = await abrir();
  semResposta.f.close();
  expect(ligacoes[0]!.sinal.aborted).toBe(true);
  responder(new Response('event: saida\ndata: x\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } }));
  await vi.advanceTimersByTimeAsync(60_000);
  expect([semResposta.visto, ligacoes.length]).toEqual([[], 1]);
  // No meio da leitura: o segundo evento do mesmo pedaço não chega a quem fechou no primeiro.
  resposta = null;
  const lendo = await abrir();
  lendo.f.addEventListener('saida', () => lendo.f.close());
  await ligacoes[1]!.mandar('event: saida\ndata: 1\n\nevent: saida\ndata: 2\n\n');
  expect([lendo.visto, lendo.f.readyState, ligacoes[1]!.sinal.aborted]).toEqual([['abriu', 'saida[]=1'], 2, true]);
  // Durante a espera da reconexão.
  const esperando = await abrir();
  await ligacoes[2]!.acabar();
  esperando.f.close();
  await vi.advanceTimersByTimeAsync(60_000);
  expect([esperando.visto, ligacoes.length]).toEqual([['abriu', 'erro:0'], 3]);
});

test('com o manterFonte: o 502 é recriado com espera que cresce, a queda da rede fica com a própria fonte, e a volta avisa uma vez', async () => {
  let voltas = 0;
  resposta = () => new Response('{}', { status: 502, headers: { 'content-type': 'application/json' } });
  const mantida = manterFonte({ criar: () => abrirFluxo('/api/m/servidor/eventos'), aoReabrir: () => void (voltas += 1) });
  await andar();
  await vi.advanceTimersByTimeAsync(2000);
  await vi.advanceTimersByTimeAsync(4000);
  expect([ligacoes.length, voltas]).toEqual([3, 0]);
  resposta = null;
  await vi.advanceTimersByTimeAsync(8000);
  expect([ligacoes.length, voltas]).toEqual([4, 1]);
  await ligacoes[3]!.acabar();
  await vi.advanceTimersByTimeAsync(3000);
  expect([ligacoes.length, voltas]).toEqual([5, 2]);
  mantida.fechar();
  await vi.advanceTimersByTimeAsync(60_000);
  expect([ligacoes.length, ligacoes[4]!.sinal.aborted]).toEqual([5, true]);
});
