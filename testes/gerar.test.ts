// O gerador dos testes de propriedade: a mesma semente repete o mesmo caso, e a falha diz a semente e como repetir.

import { afterEach, expect, test } from 'vitest';
import { FalhaDePropriedade, Gerador, listasMenores, misturar, propriedade, SEMENTE_PADRAO } from './gerar.ts';

afterEach(() => {
  delete process.env.QUADRO_CASO;
  delete process.env.QUADRO_SEMENTE;
  delete process.env.QUADRO_CASOS;
});

test('a mesma semente dá a mesma sequência; outra semente, outra', () => {
  const seq = (s: number) => {
    const g = new Gerador(s);
    return [g.inteiro(0, 1000), g.real(0, 1), g.um(['a', 'b', 'c']), g.embaralhar([1, 2, 3, 4, 5]).join(''), g.branch(), g.nome()];
  };
  expect(seq(42)).toEqual(seq(42));
  expect(seq(42)).not.toEqual(seq(43));
  expect(misturar(SEMENTE_PADRAO, 7)).toBe(misturar(SEMENTE_PADRAO, 7));
  expect(misturar(SEMENTE_PADRAO, 7)).not.toBe(misturar(SEMENTE_PADRAO, 8));
});

test('inteiro, alguns e embaralhar ficam dentro do que foi pedido', () => {
  const g = new Gerador(1);
  const vistos = new Set<number>();
  for (let i = 0; i < 2000; i += 1) {
    const n = g.inteiro(-3, 3);
    expect(n).toBeGreaterThanOrEqual(-3);
    expect(n).toBeLessThanOrEqual(3);
    vistos.add(n);
    const parte = g.alguns([1, 2, 3, 4], 1, 2);
    expect(parte.length).toBeGreaterThanOrEqual(1);
    expect(parte.length).toBeLessThanOrEqual(2);
    expect([...g.embaralhar([1, 2, 3])].sort()).toEqual([1, 2, 3]);
  }
  expect(vistos.size).toBe(7);
});

test('a falha traz a semente do caso, e QUADRO_CASO repete só ele, igual', async () => {
  let erro: unknown;
  await propriedade('número pequeno', (g) => g.inteiro(0, 100), (n) => expect(n).toBeLessThan(90), { casos: 500 }).catch((e: unknown) => (erro = e));
  expect(erro).toBeInstanceOf(FalhaDePropriedade);
  const texto = (erro as Error).message;
  expect(texto).toMatch(/semente da rodada 20261202/);
  const semente = /QUADRO_CASO=(\d+)/.exec(texto)?.[1];
  expect(semente).toBeDefined();
  const caso = Number(/Caso: (\d+)/.exec(texto)?.[1]);
  expect(caso).toBeGreaterThanOrEqual(90);
  // Repetido pela semente do caso: o mesmo número, uma rodada só.
  process.env.QUADRO_CASO = semente;
  const vistos: number[] = [];
  await propriedade('número pequeno', (g) => g.inteiro(0, 100), (n) => void vistos.push(n)).catch(() => {});
  expect(vistos).toEqual([caso]);
});

test('o encolher acha o caso mínimo que ainda falha', async () => {
  let erro: unknown;
  await propriedade(
    'sem 7 na lista',
    (g) => g.lista(5, 20, () => g.inteiro(0, 9)),
    (l) => expect(l).not.toContain(7),
    { casos: 200, encolher: listasMenores },
  ).catch((e: unknown) => (erro = e));
  expect((erro as Error).message).toContain('Caso encolhido');
  expect((erro as Error).message).toMatch(/Caso encolhido em \d+ passos: \[\n? ?7\n?\]/);
});

test('roda os casos pedidos, em lote quando assíncrono, e QUADRO_CASOS multiplica', async () => {
  let n = 0;
  expect(await propriedade('conta', (g) => g.inteiro(0, 1), async () => void (n += 1), { casos: 300, lote: 16 })).toBe(300);
  expect(n).toBe(300);
  process.env.QUADRO_CASOS = '3';
  expect(await propriedade('conta', (g) => g.inteiro(0, 1), () => {}, { casos: 10 })).toBe(30);
});
