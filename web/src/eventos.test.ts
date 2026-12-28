// @vitest-environment jsdom
// Os eventos do servidor até a tela, pelo caminho de verdade (api.ts e comum/fluxo.ts), com um `fetch` de mentira.

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { observarMaquina, ouvirEventos } from './api.ts';
import { guardarSegredo } from './comum/pedirApi.ts';
import { ouvirSaida } from './entrada/sessao.ts';

const SEGREDO = 's'.repeat(43);
let abertos: { url: string; segredo: string | undefined; sinal: AbortSignal | undefined; mandar: (t: string) => void }[];
let dentro: boolean;
beforeEach(() => {
  localStorage.clear();
  guardarSegredo(SEGREDO);
  abertos = [];
  dentro = true;
  vi.stubGlobal('fetch', async (url: string, o?: { headers?: Record<string, string>; signal?: AbortSignal }) => {
    let mandar = (_: string) => {};
    const corpo = new ReadableStream<Uint8Array>({ start: (c) => void (mandar = (t) => c.enqueue(new TextEncoder().encode(t))) });
    abertos.push({ url, segredo: o?.headers?.['X-Quadro-Segredo'], sinal: o?.signal, mandar });
    if (!dentro) return new Response('{"erro":"Você não entrou","entrar":true}', { status: 401, headers: { 'content-type': 'application/json' } });
    return new Response(corpo, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
});
afterEach(() => vi.unstubAllGlobals());
const andar = () => new Promise((ok) => setTimeout(ok, 10));

test('os eventos daqui e os da máquina do assunto aberto chegam ao mesmo ouvinte, e as duas ligações fecham ao sair', async () => {
  const visto: unknown[] = [];
  const parar = ouvirEventos((evento, dados) => visto.push([evento, dados]));
  observarMaquina('servidor');
  await andar();
  expect(abertos.map((a) => [a.url, a.segredo])).toEqual([['/api/eventos', SEGREDO], ['/api/m/servidor/eventos', SEGREDO]]);
  abertos[0]!.mandar('event: quadro\ndata: {}\n\nevent: desconhecido\ndata: {}\n\n');
  abertos[1]!.mandar('event: fio\ndata: {"id":"a1"}\n\nevent: quadro\ndata: {}\n\n');
  await andar();
  expect(visto).toEqual([['quadro', {}], ['fio', { id: 'servidor:a1' }]]);
  observarMaquina(null);
  parar();
  expect(abertos.map((a) => a.sinal?.aborted)).toEqual([true, true]);
});

test('o fluxo recusado porque a sessão acabou leva à tela de entrada, com uma pergunta só', async () => {
  dentro = false;
  const saiu = vi.fn();
  const largar = ouvirSaida(saiu);
  const parar = ouvirEventos(() => {});
  await andar();
  expect([abertos.map((a) => a.url), saiu.mock.calls.length]).toEqual([['/api/eventos', '/api/saude'], 1]);
  parar();
  largar();
});
