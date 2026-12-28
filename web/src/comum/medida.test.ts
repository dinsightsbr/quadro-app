import { expect, test } from 'vitest';
import { dinheiro, duracao, linhaDaMedida, milhares, ROTULO_FONTE } from './medida.ts';

test('duração curta e legível', () => {
  expect(duracao(0)).toBe('0 s');
  expect(duracao(42_000)).toBe('42 s');
  expect(duracao(90_000)).toBe('2 min');
  expect(duracao(45 * 60_000)).toBe('45 min');
  expect(duracao(80 * 60_000)).toBe('1 h 20 min');
  expect(duracao(3 * 3_600_000)).toBe('3 h');
});

test('dinheiro em dólares, com vírgula', () => {
  expect(dinheiro(0.42)).toBe('US$ 0,42');
  expect(dinheiro(12.3)).toBe('US$ 12,30');
  expect(dinheiro(0.004)).toBe('< US$ 0,01');
  expect(dinheiro(0)).toBe('US$ 0,00');
});

test('tokens em milhares e milhões', () => {
  expect(milhares(950)).toBe('950');
  expect(milhares(12_345)).toBe('12,3 mil');
  expect(milhares(2_500_000)).toBe('2,5 mi');
});

test('a medida do cartão', () => {
  const m = { turnos: 3, ativoMs: 80 * 60_000, esperandoMs: 5 * 60_000, custoUsd: 0.42, semCusto: 0, tokens: { entrada: 1, saida: 1, cacheLida: 0, cacheCriada: 0 } };
  expect(linhaDaMedida(m)).toBe('1 h 20 min · US$ 0,42');
  expect(linhaDaMedida({ ...m, custoUsd: null })).toBe('1 h 20 min · sem custo');
  expect(ROTULO_FONTE.branch).toMatch(/branch/);
});
