// A conta API: o que o servidor e a tela dizem igual. Tudo puro.

import { expect, test } from 'vitest';
import { comApi, emDolares, etiquetaDoGasto, ID_DE_CONTA_API, lerNomeDaConta, lerTeto, recusaDaChave, situacaoDoGasto, tetoDoTexto, textoDoGasto } from './contaApi.ts';

const CHAVE = 'sk-ant-api03-CHAVE-DE-TESTE-nao-e-de-verdade-0123456789';
const base = { nome: 'API pessoal', mes: '2026-12', semCusto: 0, tetoUsd: 50, chave: true, falha: null };

test('o teto: de 1 a 10.000 dólares, com dois decimais; o resto é inválido', () => {
  expect(lerTeto(50)).toBe(50);
  expect(lerTeto(12.345)).toBe(12.35);
  for (const v of [0, 0.5, -3, 10_001, Number.NaN, Number.POSITIVE_INFINITY, '50', null, undefined]) expect(lerTeto(v)).toBeNull();
});

test('o teto digitado pela pessoa', () => {
  expect(tetoDoTexto('50')).toBe(50);
  expect(tetoDoTexto(' 50,5 ')).toBe(50.5);
  expect(tetoDoTexto('US$ 1.000,00')).toBe(1000);
  expect(tetoDoTexto('1.000')).toBe(1000);
  expect(tetoDoTexto('12.50')).toBe(12.5);
  for (const v of ['', 'abc', '0', '-5', '5e3', '1,2,3', '99999']) expect(tetoDoTexto(v)).toBeNull();
});

test('o nome: uma linha, até 40 caracteres, sem caractere de controle nem marca de direção', () => {
  expect(lerNomeDaConta('  API   pessoal ')).toBe('API pessoal');
  for (const v of ['', '   ', 'a'.repeat(41), 'duas\nlinhas', 'com‮direção', 7, null]) expect(lerNomeDaConta(v)).toBeNull();
});

test('o id da conta API tem sempre o prefixo', () => {
  expect(ID_DE_CONTA_API.test('api-1a2b3c4d')).toBe(true);
  for (const v of ['A1', 'api-', 'api-../x', 'API-1a2b', 'api-1a2b.chave', 'conta-api-1']) expect(ID_DE_CONTA_API.test(v)).toBe(false);
});

test('a forma da chave: a recusa nunca repete o valor', () => {
  expect(recusaDaChave(CHAVE)).toBeNull();
  const ruins = ['', 'sk-ant-api03 com espaco no meio 0123456789', 'chave-de-outro-lugar-0123456789', 'sk-ant-oat01-token-de-assinatura-0123456789', 'sk-ant-x', `sk-ant-${'a'.repeat(600)}`, `${CHAVE}\n${CHAVE}`];
  for (const v of ruins) {
    const motivo = recusaDaChave(v);
    expect(motivo).toBeTruthy();
    if (v.length >= 8) expect(motivo).not.toContain(v.slice(0, 12));
  }
  for (const v of [null, undefined, 42, { chave: CHAVE }]) expect(recusaDaChave(v)).toBeTruthy();
});

test('a situação do gasto: ok, aviso a 80%, teto, sem chave e não sei', () => {
  expect(situacaoDoGasto({ ...base, gastoUsd: 10 })).toMatchObject({ estado: 'ok', pct: 20, motivo: null, gastoUsd: 10 });
  expect(situacaoDoGasto({ ...base, gastoUsd: 39.99 }).estado).toBe('ok');
  expect(situacaoDoGasto({ ...base, gastoUsd: 40 })).toMatchObject({ estado: 'aviso', pct: 80, motivo: null });
  const teto = situacaoDoGasto({ ...base, gastoUsd: 50 });
  expect(teto.estado).toBe('teto');
  expect(teto.motivo).toContain('chegou ao teto de dezembro');
  expect(teto.motivo).toContain('US$ 50,00');
  expect(situacaoDoGasto({ ...base, gastoUsd: 73.2 }).estado).toBe('teto');
  const semChave = situacaoDoGasto({ ...base, gastoUsd: 0, chave: false, motivoDaChave: 'o arquivo da chave é um link; precisa ser um arquivo comum' });
  expect(semChave).toMatchObject({ estado: 'sem-chave', chave: false });
  expect(semChave.motivo).toContain('sem chave (o arquivo da chave é um link');
});

test('"não sei" o gasto conta como não poder gastar, e nunca vira zero', () => {
  const g = situacaoDoGasto({ ...base, gastoUsd: 0, falha: 'as medidas não se leram' });
  expect(g).toMatchObject({ estado: 'nao-sei', gastoUsd: null, pct: null });
  expect(g.motivo).toContain('Não consegui ler o gasto');
  expect(textoDoGasto(g)).toBe('gasto de dezembro não lido (teto US$ 50,00)');
  expect(etiquetaDoGasto(g)).toBe('gasto não lido');
});

test('os textos do gasto', () => {
  expect(emDolares(1234.5)).toBe('US$ 1.234,50');
  expect(textoDoGasto(situacaoDoGasto({ ...base, gastoUsd: 12.34 }))).toBe('US$ 12,34 de US$ 50,00 em dezembro');
  expect(etiquetaDoGasto(situacaoDoGasto({ ...base, gastoUsd: 12.34 }))).toBeNull();
  expect(etiquetaDoGasto(situacaoDoGasto({ ...base, gastoUsd: 42 }))).toBe('84% do teto');
  expect(etiquetaDoGasto(situacaoDoGasto({ ...base, gastoUsd: 50 }))).toBe('no teto');
  expect(etiquetaDoGasto(situacaoDoGasto({ ...base, gastoUsd: 0, chave: false }))).toBe('sem chave');
});

test('"conta API <nome>" não repete o API quando o nome já começa com ele', () => {
  expect(comApi('pessoal')).toBe('API pessoal');
  expect(comApi('API pessoal')).toBe('API pessoal');
  expect(comApi('api-time')).toBe('api-time');
  expect(comApi('Apiário')).toBe('API Apiário');
  expect(situacaoDoGasto({ ...base, gastoUsd: 50 }).motivo).toContain('A conta API pessoal chegou ao teto');
});
