// Os runs de cada repositório: uma forma exata do gh, de fundo, com cache, e "não sei" quando falha.
import { expect, test } from 'vitest';
import type { Rodar } from '../exec.ts';
import { criarGh } from '../gh.ts';
import { argsDoRunList, criarCi, LIMITE_DE_RUNS, MAX_REPOS_DE_CI, MAX_RUNS_NA_TELA, repoValido } from './runs.ts';

const T0 = Date.parse('2026-12-11T15:00:00.000Z');
const ha = (min: number) => new Date(T0 - min * 60_000).toISOString();

function montar(o: { repos: string[]; runs?: (repo: string) => object[] | null }) {
  const chamadas: string[][] = [];
  let agora = T0;
  const rodar: Rodar = async (cmd, args) => {
    chamadas.push([cmd, ...args]);
    const repo = args[args.indexOf('--repo') + 1]!;
    const runs = (o.runs ?? (() => []))(repo);
    return runs === null ? { codigo: 1, saida: '', erro: 'HTTP 502: sem rede\nsegunda linha' } : { codigo: 0, saida: JSON.stringify(runs), erro: '' };
  };
  const repos = [...o.repos];
  const ci = criarCi({ gh: criarGh(rodar), agora: () => agora, maquina: 'Notebook', repos: () => repos });
  return { ci, chamadas, repos, andar: (ms: number) => (agora += ms) };
}

test('a forma exata do gh: run list do repositório, com limite e só os campos de estado, nome e data', () => {
  expect(argsDoRunList('acme/loja')).toEqual(['run', 'list', '--repo', 'acme/loja', '--limit', '40', '--json', 'databaseId,status,workflowName,headBranch,createdAt,startedAt']);
  for (const ruim of ['local:/r/loja', 'pasta:/tmp', 'acme', 'acme/loja/x', '--repo/x', 'acme/lo ja', 'acme/..', '../loja', '']) expect(argsDoRunList(ruim)).toBeNull();
  expect(repoValido('uma-org-comprida/app-ios')).toBe(true);
});

test('lê os runs em fila e em andamento de cada repositório com assunto vivo; só leitura', async () => {
  const m = montar({
    repos: ['acme/loja', 'acme/site', 'local:/r/x', 'acme/loja'],
    runs: (repo) =>
      repo === 'acme/loja'
        ? [
            { databaseId: 3, status: 'in_progress', workflowName: 'CI', headBranch: 'fix/12-frete', createdAt: ha(9), startedAt: ha(8) },
            { databaseId: 4, status: 'queued', workflowName: 'CI', headBranch: 'main', createdAt: ha(2) },
            { databaseId: 2, status: 'completed', workflowName: 'CI', headBranch: 'main', createdAt: ha(60) },
          ]
        : [],
  });
  const r = await m.ci.ler();
  expect(r.maquina).toBe('Notebook');
  // O repositório sem remoto no GitHub fica de fora, e o repetido entra uma vez.
  expect(r.repos.map((x) => x.repo)).toEqual(['acme/loja', 'acme/site']);
  expect(r.repos[0]).toMatchObject({ fila: 1, rodando: 1, erro: null, lidoEm: new Date(T0).toISOString() });
  expect(r.repos[0]!.runs.map((x) => [x.id, x.estado, x.workflow, x.ramo])).toEqual([[3, 'rodando', 'CI', 'fix/12-frete'], [4, 'fila', 'CI', 'main']]);
  expect(r.repos[1]).toMatchObject({ fila: 0, rodando: 0, runs: [], erro: null });
  expect(m.chamadas.map((c) => c.slice(1, 5).join(' '))).toEqual(['run list --repo acme/loja', 'run list --repo acme/site']);
  // Nenhuma escrita nem outra leitura do gh.
  expect(m.chamadas.every((c) => c[1] === 'run' && c[2] === 'list')).toBe(true);
});

test('cache de 2 min e meio por repositório: pedir de novo não chama o gh; depois do prazo, chama', async () => {
  const m = montar({ repos: ['acme/loja'] });
  await m.ci.ler();
  await m.ci.ler();
  m.andar(149_000);
  await m.ci.ler();
  expect(m.chamadas).toHaveLength(1);
  m.andar(2_000);
  await m.ci.ler();
  expect(m.chamadas).toHaveLength(2);
});

test('dois pedidos ao mesmo tempo geram uma chamada só por repositório', async () => {
  const m = montar({ repos: ['acme/loja', 'acme/site'] });
  await Promise.all([m.ci.ler(), m.ci.ler(), m.ci.ler()]);
  expect(m.chamadas).toHaveLength(2);
});

test('a leitura que falha é "não sei": fica o que já se sabia, com a primeira linha do erro, e tenta de novo em 1 min', async () => {
  let falha = true;
  const m = montar({ repos: ['acme/loja'], runs: () => (falha ? null : [{ databaseId: 7, status: 'queued', workflowName: 'CI', headBranch: 'main', createdAt: ha(1) }]) });
  const a = await m.ci.ler();
  expect(a.repos[0]).toMatchObject({ lidoEm: null, erro: 'HTTP 502: sem rede', runs: [], fila: 0 });
  // Dentro do minuto, não insiste.
  m.andar(30_000);
  await m.ci.ler();
  expect(m.chamadas).toHaveLength(1);
  falha = false;
  m.andar(31_000);
  const b = await m.ci.ler();
  expect(b.repos[0]).toMatchObject({ fila: 1, erro: null });
  // Falha depois de uma leitura boa: os runs de antes continuam, com o erro à vista.
  falha = true;
  m.andar(151_000);
  const c = await m.ci.ler();
  expect(c.repos[0]).toMatchObject({ fila: 1, erro: 'HTTP 502: sem rede', lidoEm: b.repos[0]!.lidoEm });
  expect(c.repos[0]!.runs).toHaveLength(1);
});

test('a lista cheia avisa que pode haver mais, e a tela recebe só os primeiros runs', async () => {
  const cheios = Array.from({ length: LIMITE_DE_RUNS }, (_, i) => ({ databaseId: i + 1, status: 'queued', workflowName: 'CI', headBranch: 'main', createdAt: ha(i) }));
  const m = montar({ repos: ['acme/loja'], runs: () => cheios });
  const r = (await m.ci.ler()).repos[0]!;
  expect(r).toMatchObject({ fila: LIMITE_DE_RUNS, cortada: true });
  expect(r.runs).toHaveLength(MAX_RUNS_NA_TELA);
});

test('no máximo 12 repositórios por leitura, e o que deixou de ter assunto vivo sai do cache', async () => {
  const muitos = Array.from({ length: 20 }, (_, i) => `acme/r${i}`);
  const m = montar({ repos: muitos });
  expect((await m.ci.ler()).repos).toHaveLength(MAX_REPOS_DE_CI);
  expect(m.chamadas).toHaveLength(MAX_REPOS_DE_CI);
  m.repos.splice(0, m.repos.length, 'acme/r0');
  const r = await m.ci.ler();
  expect(r.repos.map((x) => x.repo)).toEqual(['acme/r0']);
  // Volta: é lido de novo (não ficou guardado enquanto esteve fora).
  m.repos.push('acme/r1');
  await m.ci.ler();
  expect(m.chamadas).toHaveLength(MAX_REPOS_DE_CI + 1);
});

test('a resposta que não é uma lista não vira "nenhum run"', async () => {
  const m = montar({ repos: ['acme/loja'], runs: () => ({ message: 'Not Found' }) as unknown as object[] });
  expect((await m.ci.ler()).repos[0]).toMatchObject({ lidoEm: null, erro: 'a resposta do gh não é uma lista de runs' });
});
