// A lista dos assuntos abertos por último nesta janela (a do Tab, que vai para o outro assunto mais recente): quem vai
// para a frente, o que fica guardado e para onde o Tab leva, com e sem anterior. Ids sintéticos.

import { expect, test } from 'vitest';
import { CHAVE_RECENTES, comRecente, lerRecentes, MAXIMO_DE_RECENTES, outroRecente, registrarRecente } from './recentes.ts';

/** Um armazém de mentira (o `sessionStorage` desta janela). */
function armazem(inicial: Record<string, string> = {}) {
  const dados = new Map(Object.entries(inicial));
  return { dados, getItem: (k: string) => dados.get(k) ?? null, setItem: (k: string, v: string) => void dados.set(k, v) };
}
const a = (id: string, ultimaData: string | null = null) => ({ id, ultimaData });

test('o assunto aberto vai para a frente da lista, sem repetir e sem passar do máximo', () => {
  expect(comRecente([], 'a')).toEqual(['a']);
  expect(comRecente(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b']);
  expect(comRecente(['a', 'b'], 'a')).toEqual(['a', 'b']);
  const cheia = Array.from({ length: MAXIMO_DE_RECENTES }, (_, i) => `s${i}`);
  const nova = comRecente(cheia, 'novo');
  expect(nova).toHaveLength(MAXIMO_DE_RECENTES);
  expect(nova[0]).toBe('novo');
  expect(nova).not.toContain(`s${MAXIMO_DE_RECENTES - 1}`);
});

test('a lista fica guardada (só os ids) e o que está guardado errado vira lista vazia', () => {
  const onde = armazem();
  expect(lerRecentes(onde)).toEqual([]);
  expect(registrarRecente('login', onde)).toEqual(['login']);
  expect(registrarRecente('servidor:pagar', onde)).toEqual(['servidor:pagar', 'login']);
  expect(registrarRecente('login', onde)).toEqual(['login', 'servidor:pagar']);
  expect(onde.dados.get(CHAVE_RECENTES)).toBe('["login","servidor:pagar"]');
  expect(lerRecentes(onde)).toEqual(['login', 'servidor:pagar']);
  // Guardado por outra versão, cortado ou mexido à mão: nada quebra.
  expect(lerRecentes(armazem({ [CHAVE_RECENTES]: '{"a":1}' }))).toEqual([]);
  expect(lerRecentes(armazem({ [CHAVE_RECENTES]: '["a", 3, null, "", "b"]' }))).toEqual(['a', 'b']);
  expect(lerRecentes(armazem({ [CHAVE_RECENTES]: '["a"' }))).toEqual([]);
  // Sem armazenamento (bloqueado), a lista só não fica guardada.
  expect(lerRecentes(null)).toEqual([]);
  expect(registrarRecente('x', null)).toEqual(['x']);
  const cheio = { getItem: () => null, setItem: () => { throw new Error('sem espaço'); } };
  expect(registrarRecente('x', cheio)).toEqual(['x']);
});

test('o Tab vai para o assunto aberto antes do atual, e apertar de novo volta (como o Alt+Tab)', () => {
  const assuntos = [a('a'), a('b'), a('c')];
  // A pessoa abriu "a", depois "b" (o atual): o Tab vai para "a".
  let recentes = comRecente(comRecente([], 'a'), 'b');
  expect(outroRecente(recentes, 'b', assuntos)).toBe('a');
  // Chegou em "a" (que foi para a frente): o Tab de novo volta para "b".
  recentes = comRecente(recentes, 'a');
  expect(outroRecente(recentes, 'a', assuntos)).toBe('b');
  // Com o painel fechado, o Tab reabre o último que esteve aberto.
  expect(outroRecente(recentes, null, assuntos)).toBe('a');
  // De um id que não é de assunto (e não entra na lista), vai para o último assunto.
  expect(outroRecente(recentes, 'tarefa:t1', assuntos)).toBe('a');
});

test('o anterior que saiu do quadro (fechado, ou escondido pelos filtros) é pulado', () => {
  expect(outroRecente(['atual', 'sumiu', 'antigo'], 'atual', [a('atual'), a('antigo')])).toBe('antigo');
});

test('sem anterior nesta janela, o Tab vai para o assunto com a atividade mais recente que não seja o atual', () => {
  const assuntos = [a('velho', '2026-12-01T10:00:00.000Z'), a('atual', '2026-12-09T10:00:00.000Z'), a('novo', '2026-12-08T10:00:00.000Z'), a('sem-data')];
  expect(outroRecente([], 'atual', assuntos)).toBe('novo');
  expect(outroRecente(['atual'], 'atual', assuntos)).toBe('novo');
  // Nada aberto e nada na lista: o de atividade mais recente.
  expect(outroRecente([], null, assuntos)).toBe('atual');
  // Não há outro assunto: o Tab não tem para onde ir.
  expect(outroRecente([], 'atual', [a('atual')])).toBeNull();
  expect(outroRecente(['atual'], null, [])).toBeNull();
});
