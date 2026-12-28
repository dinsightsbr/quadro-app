import { expect, test } from 'vitest';
import type { Quadro } from '../compartilhado/tipos.ts';
import { mesmoValor, versaoDoQuadro } from './versao.ts';

test('mesmoValor compara como o JSON: estrutura e valores, não identidade', () => {
  const a = { id: 'x', filhas: ['y'], prs: { total: 1, mergeados: 0 }, pai: null };
  expect(mesmoValor(a, structuredClone(a))).toBe(true);
  expect(mesmoValor(a, { ...a, filhas: ['y', 'z'] })).toBe(false);
  expect(mesmoValor(a, { ...a, prs: { total: 1, mergeados: 1 } })).toBe(false);
  expect(mesmoValor(a, { ...a, pai: 'w' })).toBe(false);
  expect(mesmoValor(a, { ...a, extra: 1 })).toBe(false);
  expect(mesmoValor({ a: 1, b: 2 }, { b: 2, c: 1 })).toBe(false);
  expect(mesmoValor([1, 2], { 0: 1, 1: 2 })).toBe(false);
  expect(mesmoValor(null, {})).toBe(false);
  expect(mesmoValor('1', 1)).toBe(false);
});

test('a versão do quadro não muda com a hora da leitura nem com o "visto em" das outras máquinas', () => {
  const q = (geradoEm: string, vistoEm: string, titulo = 'A') =>
    ({ geradoEm, assuntos: [{ id: 'a', titulo }], maquinas: [{ id: 'servidor', vistoEm, quadro: { geradoEm, assuntos: [] } }] }) as unknown as Quadro;
  const v = versaoDoQuadro(q('10:00', 't1'));
  expect(versaoDoQuadro(q('10:05', 't2'))).toBe(v);
  expect(versaoDoQuadro(q('10:05', 't2', 'B'))).not.toBe(v);
});
