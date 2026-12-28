import { expect, test } from 'vitest';
import type { UsoConta } from './tipos.ts';
import {
  dicaDosModelos,
  ehNomeDeModelo,
  lerModelosDaConta,
  lerModelosDoSdk,
  MAX_LINHAS_DO_SDK,
  MAX_MODELOS,
  MODELOS_DE_RESERVA,
  modelosVistos,
  nomeParaMostrar,
  opcoesDeModelo,
} from './modelos.ts';
import { LISTA_REAL } from '../testes/modelosDoSdk.ts';

const uso = (outras: UsoConta['outras'], o: Partial<UsoConta> = {}): UsoConta => ({ contaId: 'x', lidoEm: '2026-12-03T17:00:00Z', h5: 10, semana: 20, h5ZeraEm: null, semanaZeraEm: null, outras, ...o });

test('a reserva é uma lista fixa, com o mais novo de cada família', () => {
  expect(MODELOS_DE_RESERVA.map((m) => [m.id, m.nome])).toEqual([
    ['claude-fable-5-2', 'Fable 5.2'],
    ['claude-opus-5-6', 'Opus 5.6'],
    ['claude-sonnet-5-6', 'Sonnet 5.6'],
    ['claude-haiku-5-5', 'Haiku 5.5'],
  ]);
});

test('a lista real do Claude Code vira as opções: o id exato, sem a linha default, na ordem, os anteriores marcados', () => {
  const lida = lerModelosDoSdk(LISTA_REAL)!;
  expect(lida.padrao).toEqual({ id: 'claude-opus-5-5', nome: 'Opus 5.5' });
  expect(lida.modelos).toEqual([
    { id: 'claude-opus-5-5', nome: 'Opus 5.5' },
    { id: 'claude-fable-5-2', nome: 'Fable 5.2' },
    { id: 'claude-sonnet-5-5', nome: 'Sonnet 5.5' },
    { id: 'claude-haiku-5-5', nome: 'Haiku 5.5' },
    { id: 'claude-fable-5-1', nome: 'Fable 5.1', anterior: true },
    { id: 'claude-haiku-4-5-20251001', nome: 'Haiku 4.5', anterior: true },
    { id: 'claude-sonnet-5', nome: 'Sonnet 5', anterior: true },
    { id: 'claude-opus-5', nome: 'Opus 5', anterior: true },
  ]);
  // Nenhum apelido nem `default` vira id: o que o Quadro grava e manda é o id exato.
  expect(lida.modelos.every((m) => m.id.startsWith('claude-'))).toBe(true);
});

test('um modelo novo aparece sem mudar código, e o que veio pelo id mas é mais novo que o apelido não é "anterior"', () => {
  const lida = lerModelosDoSdk([
    ...LISTA_REAL,
    { value: 'claude-opus-5-6', resolvedModel: 'claude-opus-5-6', displayName: 'Opus 5.6', description: 'x' },
    { value: 'aurora', resolvedModel: 'claude-aurora-1', displayName: `  Aurora${String.fromCharCode(0x202e)} 1\n(novo) `, description: 'x' },
  ])!;
  expect(lida.modelos.find((m) => m.id === 'claude-opus-5-6')).toEqual({ id: 'claude-opus-5-6', nome: 'Opus 5.6' });
  // Família que o Quadro não conhece: vale o displayName, como texto de uma linha (sem controle nem marca de direção).
  expect(lida.modelos.find((m) => m.id === 'claude-aurora-1')).toEqual({ id: 'claude-aurora-1', nome: 'Aurora 1 (novo)' });
});

test('sem repetição: o apelido e o id exato do mesmo modelo viram uma opção só', () => {
  const lida = lerModelosDoSdk([
    { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5' },
    { value: 'claude-opus-5-5', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5 de novo' },
    { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus' },
  ])!;
  expect(lida.modelos).toEqual([{ id: 'claude-opus-5-5', nome: 'Opus 5.5' }]);
});

test('a variante [1m] fica como opção à parte, com a marca no id e no nome', () => {
  const lida = lerModelosDoSdk([
    { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5' },
    { value: 'opus[1m]', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5 (1M context)' },
    { value: 'sonnet[1m]', resolvedModel: 'claude-sonnet-5-5[1m]', displayName: 'Sonnet' },
  ])!;
  expect(lida.modelos).toEqual([
    { id: 'claude-opus-5-5', nome: 'Opus 5.5' },
    { id: 'claude-opus-5-5[1m]', nome: 'Opus 5.5 (1M)' },
    { id: 'claude-sonnet-5-5[1m]', nome: 'Sonnet 5.5 (1M)' },
  ]);
});

test('sem resolvedModel (Claude Code antigo), vale o value', () => {
  expect(lerModelosDoSdk([{ value: 'opus', displayName: 'Opus' }])!.modelos).toEqual([{ id: 'opus', nome: 'Opus' }]);
});

test('forma ruim não entra: campo que não é texto, id estranho, linha que não é objeto', () => {
  const lida = lerModelosDoSdk([
    { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5' },
    { value: 7, displayName: 'Número' },
    { value: 'sonnet', resolvedModel: { id: 'x' }, displayName: 'Sonnet' },
    { value: 'haiku', resolvedModel: 'claude-haiku-5-5', displayName: ['Haiku'] },
    { value: 'haiku', resolvedModel: 'claude-haiku-5-5', displayName: ' \n ' },
    { value: 'fable --dangerously-skip-permissions', displayName: 'Injeção' },
    { value: 'fable', resolvedModel: '$(rm -rf ~)', displayName: 'Shell' },
    { value: 'a'.repeat(81), displayName: 'Comprido' },
    null,
    'claude-opus-5-5',
  ])!;
  expect(lida.modelos).toEqual([{ id: 'claude-opus-5-5', nome: 'Opus 5.5' }]);
  expect(ehNomeDeModelo('claude-opus-5-5[1m]')).toBe(true);
  expect(ehNomeDeModelo('opus; rm')).toBe(false);
});

test('o que não é lista, a lista vazia, a enorme e a sem nenhuma linha boa não viram nada', () => {
  const enorme = Array.from({ length: MAX_LINHAS_DO_SDK + 1 }, (_, i) => ({ value: `claude-opus-9-${i}`, displayName: `Opus ${i}` }));
  for (const ruim of [null, undefined, 'opus', {}, [], enorme, [{ value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default' }], [{ value: 1 }]]) expect(lerModelosDoSdk(ruim)).toBeNull();
  // Dentro do teto de linhas, ficam no máximo MAX_MODELOS opções.
  const muitas = Array.from({ length: MAX_LINHAS_DO_SDK }, (_, i) => ({ value: `claude-opus-9-${i}`, displayName: `Opus ${i}` }));
  expect(lerModelosDoSdk(muitas)!.modelos).toHaveLength(MAX_MODELOS);
});

test('as opções: a lista da conta com os grupos, e a reserva sem lista', () => {
  const lida = lerModelosDoSdk(LISTA_REAL)!;
  const ops = opcoesDeModelo(null, lida.modelos, [{ id: 'claude-opus-5-6', nome: 'Opus 5.6' }]);
  expect(ops.filter((o) => o.grupo === 'atuais').map((o) => o.nome)).toEqual(['Opus 5.5', 'Fable 5.2', 'Sonnet 5.5', 'Haiku 5.5']);
  expect(ops.filter((o) => o.grupo === 'anteriores').map((o) => o.nome)).toEqual(['Fable 5.1', 'Haiku 4.5', 'Sonnet 5', 'Opus 5']);
  expect(ops.filter((o) => o.grupo === 'vistos').map((o) => o.id)).toEqual(['claude-opus-5-6']);
  for (const sem of [undefined, null, []]) expect(opcoesDeModelo(null, sem).map((o) => o.id)).toEqual(MODELOS_DE_RESERVA.map((m) => m.id));
});

test('com a semana do Fable na leitura de uso, o Fable fica liberado', () => {
  const fable = opcoesDeModelo(uso([{ rotulo: 'Semanal · Fable', uso: 40 }])).find((o) => o.id === 'claude-fable-5-2')!;
  expect(fable).toMatchObject({ nome: 'Fable 5.2', pode: true, motivo: null, rotulo: 'Fable 5.2' });
});

test('a conta sem a semana do Fable mostra o Fable desligado, com o motivo, também na lista lida do Claude Code', () => {
  for (const lista of [undefined, lerModelosDoSdk(LISTA_REAL)!.modelos]) {
    const ops = opcoesDeModelo(uso([{ rotulo: '7d_opus', uso: 3 }]), lista);
    const fable = ops.find((o) => o.id === 'claude-fable-5-2')!;
    expect(fable.pode).toBe(false);
    expect(fable.motivo).toMatch(/não tem a semana do Fable/);
    expect(fable.rotulo).toBe(`Fable 5.2 (${fable.motivo})`);
    expect(ops.filter((o) => !/fable/.test(o.id)).every((o) => o.pode)).toBe(true);
    // O Fable anterior também é Fable: sem a semana, não parte.
    if (lista) expect(ops.find((o) => o.id === 'claude-fable-5-1')!.pode).toBe(false);
  }
});

test('a semana do Fable cheia também desliga, com o motivo', () => {
  const fable = opcoesDeModelo(uso([{ rotulo: '7d_fable', uso: 100 }])).find((o) => o.id === 'claude-fable-5-2')!;
  expect(fable).toMatchObject({ pode: false, motivo: 'semana do Fable cheia nesta conta (100%)' });
});

test('sem leitura de uso (sem uso, sem dados ou sem as janelas) não se sabe: nada fica desligado', () => {
  for (const u of [null, uso([], { semDados: true }), uso([], { h5: null, semana: null, lidoEm: null })]) {
    expect(opcoesDeModelo(u).every((o) => o.pode && o.motivo === null), JSON.stringify(u)).toBe(true);
  }
});

test('a lista de uma conta lida de volta (arquivo, outra máquina) passa pela mesma conferência', () => {
  const boa = { ...lerModelosDoSdk(LISTA_REAL)!, lidoEm: '2026-12-23T13:42:00.000Z', versao: '2.1.117' };
  expect(lerModelosDaConta(JSON.parse(JSON.stringify(boa)))).toEqual(boa);
  expect(lerModelosDaConta({ ...boa, deOutraConta: true, sobra: 1 })).toEqual({ ...boa, deOutraConta: true });
  expect(lerModelosDaConta({ ...boa, versao: '<b>2</b>' })!.versao).toBeNull();
  for (const ruim of [null, 'x', {}, { ...boa, modelos: [] }, { ...boa, modelos: [{ id: 'a b', nome: 'x' }] }, { ...boa, modelos: [{ id: 'opus', nome: 'x\ny' }] }, { ...boa, modelos: [{ id: 'opus', nome: 7 }] }, { ...boa, lidoEm: 'ontem' }, { ...boa, padrao: { id: '$(x)', nome: 'x' } }, { ...boa, modelos: Array.from({ length: MAX_MODELOS + 1 }, (_, i) => ({ id: `m${i}`, nome: `M ${i}` })) }]) {
    expect(lerModelosDaConta(ruim), JSON.stringify(ruim)).toBeNull();
  }
});

test('o nome para mostrar: o da lista, o da reserva, o que nomeDoModelo reconhece, ou o id', () => {
  expect(nomeParaMostrar('claude-aurora-1', [{ id: 'claude-aurora-1', nome: 'Aurora 1' }])).toBe('Aurora 1');
  expect(nomeParaMostrar('claude-opus-5-5')).toBe('Opus 5.5');
  expect(nomeParaMostrar('opus')).toBe('Opus');
  expect(nomeParaMostrar('outro-modelo')).toBe('outro-modelo');
});

test('vistos em uso: só id com forma de id de modelo do Claude que a lista não tem, sem repetir nome', () => {
  const lista = lerModelosDoSdk(LISTA_REAL)!.modelos;
  expect(modelosVistos(['claude-opus-5-6', 'claude-opus-5-5-20261001', 'opus', 'gpt-9', 'Claude-Opus-5-6', 'claude-opus-5-6[1m]', '<synthetic>', 'claude-sonnet-6; rm -rf'], lista)).toEqual([
    { id: 'claude-opus-5-6', nome: 'Opus 5.6' },
    { id: 'claude-opus-5-6[1m]', nome: 'Opus 5.6 (1M)' },
  ]);
  expect(modelosVistos(Array.from({ length: 30 }, (_, i) => `claude-opus-7-${i}`), lista).length).toBeLessThanOrEqual(6);
});

test('a dica do seletor diz de quando é a lista e de que Claude Code veio', () => {
  expect(dicaDosModelos(null)).toMatch(/Lista fixa do Quadro/);
  const m = { ...lerModelosDoSdk(LISTA_REAL)!, lidoEm: '2026-12-23T13:42:00.000Z', versao: '2.1.117' };
  expect(dicaDosModelos(m)).toMatch(/^Lista de modelos do Claude Code 2\.1\.117, lida em \d\d\/\d\d às \d\d:\d\d\. /);
  expect(dicaDosModelos({ ...m, versao: null, deOutraConta: true })).toMatch(/do Claude Code, lida em .* em outra conta desta máquina/);
});
