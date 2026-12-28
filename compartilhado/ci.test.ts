import { expect, test } from 'vitest';
import { ciQueFalhou, ciValido, contarChecks, haTanto, juntarRuns, linhasDeCi, resumoDoCi, runsDoGh, tempoDoCi, textoDaContagem, textoDeFora, textoDosRuns, type CiDoPr, type RunsDoRepo } from './ci.ts';

const AGORA = Date.parse('2026-12-11T15:00:00.000Z');
const ha = (min: number) => new Date(AGORA - min * 60_000).toISOString();

const pr = (numero: number, o: Partial<CiDoPr> = {}): CiDoPr => ({
  repo: 'acme/loja',
  numero,
  url: `https://github.com/acme/loja/pull/${numero}`,
  checks: 'rodando',
  contagem: null,
  desde: null,
  ate: null,
  commit: 'a'.repeat(40),
  rascunho: false,
  revisao: null,
  revisaoDesde: null,
  ...o,
});

test('contarChecks: passaram, rodam, falharam e esperam, com o começo do primeiro e o fim só quando tudo terminou', () => {
  const nos = [
    { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: ha(20), completedAt: ha(12) },
    { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SKIPPED', startedAt: ha(19), completedAt: ha(19) },
    { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE', startedAt: ha(18), completedAt: ha(10) },
    { __typename: 'CheckRun', status: 'IN_PROGRESS', startedAt: ha(8) },
    { __typename: 'CheckRun', status: 'QUEUED' },
    { __typename: 'CheckRun', status: 'WAITING' },
    { __typename: 'StatusContext', state: 'PENDING', createdAt: ha(17) },
    { __typename: 'StatusContext', state: 'SUCCESS', createdAt: ha(16) },
    { __typename: 'StatusContext', state: 'ERROR', createdAt: ha(15) },
    { __typename: 'StatusContext', state: 'EXPECTED' },
    null,
  ];
  const c = contarChecks(nos, 10)!;
  expect(c.contagem).toEqual({ passaram: 3, rodando: 2, falharam: 2, esperam: 3 });
  expect(c.desde).toBe(ha(20));
  // Ainda há check rodando e esperando: não terminou.
  expect(c.ate).toBeNull();
  expect(c.cortada).toBeUndefined();

  const fim = contarChecks(nos.slice(0, 3), 3)!;
  expect(fim.contagem).toEqual({ passaram: 2, rodando: 0, falharam: 1, esperam: 0 });
  expect(fim.ate).toBe(ha(10));
});

test('contarChecks: sem a lista é "só o resumo" (null), e a lista cortada pelo limite avisa', () => {
  expect(contarChecks(undefined)).toBeNull();
  expect(contarChecks(null)).toBeNull();
  expect(contarChecks([], 0)).toEqual({ contagem: { passaram: 0, rodando: 0, falharam: 0, esperam: 0 }, desde: null, ate: null });
  expect(contarChecks([{ status: 'IN_PROGRESS' }], 63)!.cortada).toBe(true);
});

test('o texto da contagem só mostra o que não é zero; sem a contagem, vale o resumo do PR', () => {
  expect(textoDaContagem(pr(1, { contagem: { passaram: 3, rodando: 1, falharam: 1, esperam: 2 } }))).toBe('1 falhou · 1 rodando · 2 esperam · 3 passaram');
  expect(textoDaContagem(pr(1, { contagem: { passaram: 1, rodando: 0, falharam: 2, esperam: 1 }, cortada: true }))).toBe('2 falharam · 1 espera · 1 passou (ou mais)');
  expect(textoDaContagem(pr(1, { checks: 'rodando' }))).toBe('checks rodando');
  expect(textoDaContagem(pr(1, { checks: 'falhando' }))).toBe('checks falhando');
  expect(textoDaContagem(pr(1, { checks: 'sem', contagem: { passaram: 0, rodando: 0, falharam: 0, esperam: 0 } }))).toBe('sem checks');
});

test('há quanto tempo: minutos, horas com minutos e dias; o CI que terminou diz "terminou há"', () => {
  expect(haTanto(ha(0), AGORA)).toBe('há menos de 1 min');
  expect(haTanto(ha(8), AGORA)).toBe('há 8 min');
  expect(haTanto(ha(130), AGORA)).toBe('há 2 h 10 min');
  expect(haTanto(ha(120), AGORA)).toBe('há 2 h');
  expect(haTanto(ha(60 * 50), AGORA)).toBe('há 2 d');
  expect(haTanto(null, AGORA)).toBe('');
  expect(haTanto('ontem', AGORA)).toBe('');
  expect(tempoDoCi(pr(1, { checks: 'rodando', desde: ha(8) }), AGORA)).toBe('há 8 min');
  expect(tempoDoCi(pr(1, { checks: 'falhando', desde: ha(30), ate: ha(3) }), AGORA)).toBe('terminou há 3 min');
  expect(tempoDoCi(pr(1, { checks: 'passando' }), AGORA)).toBe('');
});

test('CI vermelho: "CI falhou no PR #12", com os outros contados; nada quando nenhum falhou', () => {
  expect(ciQueFalhou(undefined)).toBeNull();
  expect(ciQueFalhou([pr(3)])).toBeNull();
  expect(ciQueFalhou([pr(3), pr(12, { checks: 'falhando' })])).toMatchObject({ texto: 'CI falhou no PR #12', curto: 'CI falhou #12' });
  expect(ciQueFalhou([pr(12, { checks: 'falhando' }), pr(14, { checks: 'falhando' })])).toMatchObject({ texto: 'CI falhou no PR #12 e em mais 1', curto: 'CI falhou #12 +1' });
});

test('o bloco de CI: uma linha por PR (o mesmo PR em dois assuntos entra uma vez), os que falharam na frente', () => {
  const linhas = linhasDeCi([
    { id: 'a', titulo: 'Frete', ci: [pr(7, { checks: 'passando' }), pr(9, { checks: 'rodando', desde: ha(4) })] },
    { id: 'b', titulo: 'Cupom', ci: [pr(9, { checks: 'rodando', desde: ha(4) }), pr(12, { checks: 'falhando' })], maquinaId: 'servidor' },
    { id: 'c', titulo: 'Sem PR' },
    { id: 'd', titulo: 'Outro', ci: [pr(3, { checks: 'rodando', desde: ha(40) }), pr(2, { checks: 'sem' })] },
  ]);
  expect(linhas.map((l) => l.pr.numero)).toEqual([12, 3, 9, 7, 2]);
  expect(linhas.find((l) => l.pr.numero === 9)!.assuntos).toEqual([{ id: 'a', titulo: 'Frete' }, { id: 'b', titulo: 'Cupom', maquinaId: 'servidor' }]);
  expect(resumoDoCi(linhas)).toBe('1 com falha · 2 rodando · 1 passando · 1 sem checks');
  expect(resumoDoCi([])).toBe('');
});

test('runsDoGh: só os runs que não terminaram, os que rodam primeiro e o mais antigo na frente; o link é montado aqui', () => {
  const runs = runsDoGh(
    [
      { databaseId: 5, status: 'completed', workflowName: 'CI', headBranch: 'main', createdAt: ha(90) },
      { databaseId: 4, status: 'queued', workflowName: 'CI', headBranch: 'fix/12-frete', createdAt: ha(6) },
      { databaseId: 3, status: 'in_progress', workflowName: 'Deploy da loja', headBranch: 'main', createdAt: ha(12), startedAt: ha(11) },
      { databaseId: 2, status: 'IN_PROGRESS', workflowName: 'CI‮\n  malicioso', headBranch: null, createdAt: ha(30), startedAt: ha(29) },
      { databaseId: 1, status: 'waiting', workflowName: '', headBranch: 'x'.repeat(200), createdAt: ha(50) },
      { databaseId: 'seis', status: 'queued' },
      { databaseId: -3, status: 'queued' },
      null,
    ],
    'acme/loja',
  )!;
  expect(runs.map((r) => [r.id, r.estado])).toEqual([[2, 'rodando'], [3, 'rodando'], [1, 'fila'], [4, 'fila']]);
  expect(runs[0]).toMatchObject({ workflow: 'CI malicioso', ramo: null, desde: ha(29), url: 'https://github.com/acme/loja/actions/runs/2' });
  expect(runs[2]!.workflow).toBe('workflow');
  expect(runs[2]!.ramo).toHaveLength(80);
  expect(runsDoGh({ erro: 'x' }, 'acme/loja')).toBeNull();
  // Repositório fora do formato: os runs vêm, sem link.
  expect(runsDoGh([{ databaseId: 9, status: 'queued', createdAt: ha(1) }], 'acme/loja/../x')![0]!.url).toBeNull();
});

test('o texto de fora perde os caracteres de controle e as marcas de direção, e é cortado', () => {
  expect(textoDeFora('  CI \u0007‏ de\tprod  ')).toBe('CI de prod');
  expect(textoDeFora(42)).toBe('');
  expect(textoDeFora('a'.repeat(100), 10)).toBe(`${'a'.repeat(9)}…`);
});

const runsDo = (repo: string, o: Partial<RunsDoRepo> = {}): RunsDoRepo => ({ repo, fila: 0, rodando: 0, runs: [], lidoEm: ha(1), erro: null, ...o });

test('o texto dos runs: contagem, nenhum, "ou mais", e "não sei" quando nunca se leu', () => {
  expect(textoDosRuns(runsDo('a/b', { fila: 3, rodando: 2 }))).toBe('2 rodando · 3 na fila');
  expect(textoDosRuns(runsDo('a/b'))).toBe('nenhum run em andamento');
  expect(textoDosRuns(runsDo('a/b', { fila: 1, cortada: true }))).toBe('1 na fila (ou mais)');
  expect(textoDosRuns(runsDo('a/b', { rodando: 1, erro: 'sem rede' }))).toBe('1 rodando (a última leitura falhou)');
  expect(textoDosRuns(runsDo('a/b', { lidoEm: null, erro: 'sem rede' }))).toBe('não sei (o gh não respondeu)');
  expect(textoDosRuns(runsDo('a/b', { lidoEm: null }))).toBe('lendo…');
});

test('juntarRuns: de cada repositório, a leitura boa mais recente entre as máquinas; os mais movimentados primeiro', () => {
  const notebook = { maquina: 'Notebook', lidoEm: ha(0), repos: [runsDo('acme/loja', { rodando: 1, lidoEm: ha(5) }), runsDo('acme/site', { lidoEm: null, erro: 'sem rede' })] };
  const servidor = { maquina: 'Servidor', lidoEm: ha(0), repos: [runsDo('Acme/Loja', { rodando: 2, fila: 1, lidoEm: ha(1) }), runsDo('acme/site', { fila: 1, lidoEm: ha(2) }), runsDo('acme/api')] };
  const juntos = juntarRuns([notebook, null, servidor]);
  expect(juntos.map((r) => [r.repo, r.rodando, r.fila])).toEqual([['Acme/Loja', 2, 1], ['acme/site', 0, 1], ['acme/api', 0, 0]]);
  // A leitura que falhou não ganha de uma boa, mesmo mais nova.
  expect(juntarRuns([servidor, { maquina: 'Reserva', lidoEm: ha(0), repos: [runsDo('acme/loja', { lidoEm: ha(0), erro: 'limite' })] }])[0]!.rodando).toBe(2);
});

test('ciValido: a resposta de um Quadro de versão anterior não passa', () => {
  expect(ciValido({ maquina: 'Notebook', lidoEm: ha(0), repos: [] })).toBe(true);
  expect(ciValido({ erro: 'não achei' })).toBe(false);
  expect(ciValido(null)).toBe(false);
});
