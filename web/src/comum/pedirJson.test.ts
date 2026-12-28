import { afterEach, expect, test, vi } from 'vitest';
import { ErroDaLeitura, pedirJson, semResposta } from './pedirJson.ts';

afterEach(() => vi.unstubAllGlobals());

test('sem corpo é GET sem cache; com corpo, POST em JSON', async () => {
  const pedidos: [string, RequestInit | undefined][] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    pedidos.push([url, init]);
    return new Response('{"a":1}', { status: 200 });
  });
  expect(await pedirJson('/api/custos')).toEqual({ a: 1 });
  await pedirJson('/api/custos/exportar', {});
  expect(pedidos[0]).toEqual(['/api/custos', { cache: 'no-store' }]);
  expect(pedidos[1]![1]).toMatchObject({ method: 'POST', body: '{}' });
});

test('a recusa leva a frase e o status do servidor; a queda da rede e o repasse sem a máquina são "sem resposta"', async () => {
  vi.stubGlobal('fetch', async () => new Response('{"erro":"não achei"}', { status: 404 }));
  const recusa = await pedirJson('/api/ci').catch((e: unknown) => e);
  expect(recusa).toBeInstanceOf(ErroDaLeitura);
  expect(recusa).toMatchObject({ message: 'não achei', status: 404 });
  expect(semResposta(recusa)).toBe(false);
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('sem rede');
  });
  const queda = await pedirJson('/api/ci').catch((e: unknown) => e);
  expect(queda).toMatchObject({ message: 'sem rede', status: 0 });
  expect(semResposta(queda)).toBe(true);
  expect(semResposta(new ErroDaLeitura('fora do ar', 502))).toBe(true);
});
