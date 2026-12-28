import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { RefPr } from '../compartilhado/tipos.ts';
import { pastaTemp } from '../testes/apoio.ts';
import type { Rodar } from './exec.ts';
import { criarGh } from './gh.ts';
import { mapearStatusPr, Prs, resumirChecks } from './prs.ts';

const ref = (numero: number, repo = 'acme/loja'): RefPr => ({ numero, repo, url: `https://github.com/${repo}/pull/${numero}` });

type OpcoesGhFalso = { view?: (numero: number, repo: string) => object | null; list?: object[] | null; atrasoMs?: number };

/**
 * gh de mentira: responde a consulta em lote (`api graphql`) e o `pr list` com o que o teste definir
 * e anota as chamadas. `view` devolve o PR no formato do GraphQL (null: o PR não existe); `list: null`
 * faz o `pr list` falhar.
 */
function ghFalso(o: OpcoesGhFalso = {}) {
  const chamadas: string[][] = [];
  let ativos = 0;
  let pico = 0;
  const rodar: Rodar = async (cmd, args) => {
    chamadas.push([cmd, ...args]);
    ativos += 1;
    pico = Math.max(pico, ativos);
    if (o.atrasoMs) await new Promise((ok) => setTimeout(ok, o.atrasoMs));
    ativos -= 1;
    if (args[0] === 'api' && args[1] === 'graphql') {
      const campo = (nome: string) => args.find((a) => a.startsWith(`${nome}=`))!.slice(nome.length + 1);
      const repo = `${campo('dono')}/${campo('nome')}`;
      const nos: Record<string, object | null> = {};
      for (const m of campo('query').matchAll(/p(\d+):pullRequest\(number:(\d+)\)/g)) nos[`p${m[1]}`] = (o.view ?? (() => ({ state: 'OPEN' })))(Number(m[2]), repo);
      // Como o gh de verdade: PR que não existe vem null, com um erro, e o comando sai com código 1.
      const faltou = Object.values(nos).some((v) => v === null);
      const corpo = { data: { repository: nos }, ...(faltou ? { errors: [{ type: 'NOT_FOUND' }] } : {}) };
      return { codigo: faltou ? 1 : 0, saida: JSON.stringify(corpo), erro: faltou ? 'gh: Could not resolve to a PullRequest' : '' };
    }
    if (args[0] === 'pr' && args[1] === 'list') return o.list === null ? { codigo: 1, saida: '', erro: 'sem rede' } : { codigo: 0, saida: JSON.stringify(o.list ?? []), erro: '' };
    return { codigo: 1, saida: '', erro: 'comando inesperado' };
  };
  return { rodar, chamadas, pico: () => pico };
}

/** Os PRs pedidos numa chamada em lote, pelos apelidos da consulta. */
const pedidos = (chamada: string[]) => [...chamada.join(' ').matchAll(/p(\d+):pullRequest/g)].map((m) => Number(m[1]));

test.each([
  [{ state: 'MERGED' }, 'mergeado', 'mergeado', 'feito'],
  [{ state: 'OPEN', mergedAt: '2026-11-20T10:00:00Z' }, 'mergeado', 'mergeado', 'feito'],
  [{ state: 'CLOSED' }, 'fechado', 'fechado', 'neutro'],
  [{ state: 'OPEN', isDraft: true }, 'rascunho', 'rascunho', 'neutro'],
  [{ state: 'OPEN', isDraft: true, statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'FAILURE' }] }, 'rascunho', 'rascunho · checks falhando', 'ruim'],
  [{ state: 'OPEN', statusCheckRollup: [{ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE' }] }, 'aberto', 'checks falhando', 'ruim'],
  [{ state: 'OPEN', reviewDecision: 'APPROVED', statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }] }, 'aprovado', 'aprovado', 'ok'],
  [{ state: 'OPEN', reviewDecision: 'APPROVED', statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'TIMED_OUT' }] }, 'aprovado', 'aprovado · checks falhando', 'ruim'],
  [{ state: 'OPEN', reviewDecision: 'CHANGES_REQUESTED' }, 'aberto', 'mudanças pedidas', 'aviso'],
  [{ state: 'OPEN', statusCheckRollup: [{ status: 'IN_PROGRESS' }, { status: 'COMPLETED', conclusion: 'SUCCESS' }] }, 'aberto', 'checks rodando', 'aviso'],
  [{ state: 'OPEN', statusCheckRollup: [{ __typename: 'StatusContext', state: 'SUCCESS' }] }, 'aberto', 'checks passando', 'ok'],
  [{ state: 'OPEN', statusCheckRollup: [{ __typename: 'StatusContext', state: 'ERROR' }] }, 'aberto', 'checks falhando', 'ruim'],
  [{ state: 'OPEN', statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SKIPPED' }, { status: 'COMPLETED', conclusion: 'NEUTRAL' }] }, 'aberto', 'checks passando', 'ok'],
  [{ state: 'OPEN', statusCheckRollup: [] }, 'aberto', 'aberto', 'neutro'],
  [{ state: 'OPEN', statusCheckRollup: null }, 'aberto', 'aberto', 'neutro'],
  [{}, 'desconhecido', 'status desconhecido', 'neutro'],
])('mapearStatusPr %#', (v, situacao, rotulo, tom) => {
  expect(mapearStatusPr(v)).toMatchObject({ situacao, rotulo, tom });
});

test('resumirChecks', () => {
  expect(resumirChecks(undefined)).toBe('sem');
  expect(resumirChecks([{ status: 'QUEUED' }])).toBe('rodando');
  expect(resumirChecks([{ state: 'PENDING' }])).toBe('rodando');
  expect(resumirChecks([{ status: 'COMPLETED', conclusion: 'SUCCESS' }, { status: 'COMPLETED', conclusion: 'CANCELLED' }, { status: 'IN_PROGRESS' }])).toBe('falhando');
});

test('o PR diz as issues que fecha (campo do GitHub) e as que cita com Closes/Refs, sem guardar o corpo', async () => {
  const g = ghFalso({
    view: () => ({
      state: 'OPEN',
      title: 'Arruma o boleto',
      body: 'Detalhes.\n\nRefs #4 e outro/api#9',
      closingIssuesReferences: { nodes: [{ number: 12, repository: { nameWithOwner: 'acme/loja' } }, { number: 4, repository: { nameWithOwner: 'acme/loja' } }] },
    }),
  });
  const prs = new Prs({ gh: criarGh(g.rodar) });
  await prs.garantir([ref(12)]);
  const consulta = g.chamadas[0]!.find((a) => a.startsWith('query='))!;
  expect(consulta).toContain('closingIssuesReferences');
  expect(consulta).toContain('body');
  const s = prs.status(ref(12))!;
  expect(s.issues).toEqual([
    { repo: 'acme/loja', numero: 12 },
    { repo: 'acme/loja', numero: 4 },
    { repo: 'outro/api', numero: 9 },
  ]);
  expect(JSON.stringify(s)).not.toContain('Detalhes');
});

test('consulta pelo GraphQL e devolve título, branch, ponta, fork e o resumo dos checks', async () => {
  const g = ghFalso({
    view: () => ({ state: 'OPEN', title: 'Corrige o login', headRefName: 'fix/login', headRefOid: 'abc123', isCrossRepository: false, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] } }),
  });
  const prs = new Prs({ gh: criarGh(g.rodar) });
  expect(await prs.garantir([ref(12)])).toBe(true);
  expect(g.chamadas).toHaveLength(1);
  const [cmd, ...args] = g.chamadas[0]!;
  expect([cmd, args[0], args[1]]).toEqual(['gh', 'api', 'graphql']);
  // O dono e o nome do repositório vão como variáveis, fora do texto da consulta.
  expect(args).toContain('dono=acme');
  expect(args).toContain('nome=loja');
  expect(args.find((a) => a.startsWith('query='))).not.toContain('acme');
  expect(pedidos(g.chamadas[0]!)).toEqual([12]);
  expect(prs.status(ref(12))).toEqual({
    numero: 12,
    repo: 'acme/loja',
    url: 'https://github.com/acme/loja/pull/12',
    titulo: 'Corrige o login',
    situacao: 'aberto',
    checks: 'falhando',
    rotulo: 'checks falhando',
    tom: 'ruim',
    branch: 'fix/login',
    deFork: false,
    ponta: 'abc123',
    sessoes: [],
  });
});

test('77 PRs do mesmo repositório viram 2 consultas, e não 77; outro repositório vai numa consulta à parte', async () => {
  const g = ghFalso({ view: (n) => ({ state: n % 2 ? 'MERGED' : 'OPEN', title: `PR ${n}` }) });
  const prs = new Prs({ gh: criarGh(g.rodar) });
  const refs = [...Array.from({ length: 77 }, (_, i) => ref(i + 1)), ref(5, 'acme/api')];
  expect(await prs.garantir(refs)).toBe(true);
  expect(g.chamadas).toHaveLength(3);
  expect(g.chamadas.map((c) => pedidos(c).length).sort((a, b) => a - b)).toEqual([1, 27, 50]);
  expect(refs.every((r) => prs.status(r)?.titulo === `PR ${r.numero}`)).toBe(true);
  expect(prs.status(ref(2))!.situacao).toBe('aberto');
  expect(prs.status(ref(5, 'acme/api'))!.situacao).toBe('mergeado');
});

test('dentro de 3 minutos não consulta de novo; depois consulta', async () => {
  const g = ghFalso();
  let agora = 0;
  const prs = new Prs({ gh: criarGh(g.rodar), agora: () => agora });
  await prs.garantir([ref(1)]);
  agora = 179_000;
  expect(await prs.garantir([ref(1)])).toBe(false);
  expect(g.chamadas).toHaveLength(1);
  agora = 181_000;
  await prs.garantir([ref(1)]);
  expect(g.chamadas).toHaveLength(2);
});

test('só o PR mergeado é definitivo: o fechado volta a ser consultado e pode reabrir', async () => {
  let reaberto = false;
  const g = ghFalso({ view: (n) => ({ state: n === 1 ? 'MERGED' : reaberto ? 'OPEN' : 'CLOSED' }) });
  let agora = 0;
  const prs = new Prs({ gh: criarGh(g.rodar), agora: () => agora });
  await prs.garantir([ref(1), ref(2)]);
  expect(prs.status(ref(2))!.situacao).toBe('fechado');
  reaberto = true;
  agora = 10 * 3_600_000;
  expect(prs.pendentes([ref(1), ref(2)])).toEqual([ref(2)]);
  expect(await prs.garantir([ref(1), ref(2)])).toBe(true);
  expect(g.chamadas).toHaveLength(2);
  expect(pedidos(g.chamadas[1]!)).toEqual([2]);
  expect(prs.status(ref(1))!.situacao).toBe('mergeado');
  expect(prs.status(ref(2))!.situacao).toBe('aberto');
});

test('com forcar, o que não está mergeado é consultado de novo mesmo dentro do prazo', async () => {
  const g = ghFalso({ view: (n) => ({ state: n === 1 ? 'MERGED' : 'CLOSED' }) });
  const prs = new Prs({ gh: criarGh(g.rodar), agora: () => 0 });
  await prs.garantir([ref(1), ref(2)]);
  await prs.garantir([ref(1), ref(2)]);
  expect(g.chamadas).toHaveLength(1);
  await prs.garantir([ref(1), ref(2)], { forcar: true });
  expect(g.chamadas).toHaveLength(2);
  expect(pedidos(g.chamadas[1]!)).toEqual([2]);
});

test('no máximo 4 chamadas do gh ao mesmo tempo', async () => {
  const g = ghFalso({ atrasoMs: 15 });
  const prs = new Prs({ gh: criarGh(g.rodar) });
  await prs.garantir(Array.from({ length: 10 }, (_, i) => ref(1, `acme/repo${i}`)));
  expect(g.chamadas).toHaveLength(10);
  expect(g.pico()).toBe(4);
});

test('as consultas de status são de fundo: uma busca pedida depois passa na frente das que esperam', async () => {
  const g = ghFalso({ atrasoMs: 10 });
  const gh = criarGh(g.rodar, 'gh', 1);
  const prs = new Prs({ gh });
  const fundo = prs.garantir([ref(1, 'acme/a'), ref(1, 'acme/b'), ref(1, 'acme/c')]);
  const pedida = gh.json(['search', 'issues']);
  await Promise.all([fundo, pedida]);
  expect(g.chamadas.map((c) => (c[1] === 'search' ? 'busca' : c.find((a) => a.startsWith('nome='))))).toEqual(['nome=a', 'busca', 'nome=b', 'nome=c']);
});

test('o mesmo PR pedido duas vezes ao mesmo tempo gera uma chamada só', async () => {
  const g = ghFalso({ atrasoMs: 10 });
  const prs = new Prs({ gh: criarGh(g.rodar) });
  await Promise.all([prs.garantir([ref(7)]), prs.garantir([ref(7), ref(7)])]);
  expect(g.chamadas).toHaveLength(1);
});

test('gh falhando vira status desconhecido, sem exceção, e tenta de novo logo', async () => {
  let falhar = true;
  const g = ghFalso({ view: () => (falhar ? null : { state: 'MERGED' }) });
  let agora = 0;
  const prs = new Prs({ gh: criarGh(g.rodar), agora: () => agora });
  await prs.garantir([ref(3)]);
  expect(prs.status(ref(3))).toMatchObject({ situacao: 'desconhecido', rotulo: 'status desconhecido', titulo: null });
  falhar = false;
  agora = 61_000;
  await prs.garantir([ref(3)]);
  expect(prs.status(ref(3))!.situacao).toBe('mergeado');
});

test('PR que não existe não derruba os outros do lote; sem resposta nenhuma, todos ficam desconhecidos', async () => {
  const g = ghFalso({ view: (n) => (n === 2 ? null : { state: 'MERGED' }) });
  const prs = new Prs({ gh: criarGh(g.rodar) });
  await prs.garantir([ref(1), ref(2), ref(3)]);
  expect([1, 2, 3].map((n) => prs.status(ref(n))!.situacao)).toEqual(['mergeado', 'desconhecido', 'mergeado']);

  const semRede = new Prs({ gh: criarGh(async () => ({ codigo: 1, saida: '', erro: 'error connecting to api.github.com' })) });
  expect(await semRede.garantir([ref(1), ref(2)])).toBe(true);
  expect([1, 2].map((n) => semRede.status(ref(n))!.situacao)).toEqual(['desconhecido', 'desconhecido']);
});

test('se a atualização falha, o status que já se conhecia é mantido', async () => {
  let falhar = false;
  const g = ghFalso({ view: () => (falhar ? null : { state: 'OPEN', title: 'Antes' }) });
  let agora = 0;
  const prs = new Prs({ gh: criarGh(g.rodar), agora: () => agora });
  await prs.garantir([ref(4)]);
  falhar = true;
  agora = 200_000;
  expect(await prs.garantir([ref(4)])).toBe(false);
  expect(prs.status(ref(4))).toMatchObject({ situacao: 'aberto', titulo: 'Antes' });
});

test('porBranch usa gh pr list --head, guarda por 5 minutos e não consulta main', async () => {
  const g = ghFalso({ list: [{ number: 21, url: 'https://github.com/acme/loja/pull/21' }] });
  let agora = 0;
  const prs = new Prs({ gh: criarGh(g.rodar), agora: () => agora });
  expect(prs.porBranchEmCache('acme/loja', 'feat/x')).toBeUndefined();
  expect(await prs.porBranch('acme/loja', 'feat/x')).toEqual({ refs: [ref(21)], falhou: false });
  expect(g.chamadas).toEqual([['gh', 'pr', 'list', '--head', 'feat/x', '--repo', 'acme/loja', '--state', 'all', '--json', 'number,url']]);
  expect(prs.porBranchEmCache('acme/loja', 'feat/x')).toEqual({ refs: [ref(21)], falhou: false, vencido: false });
  agora = 299_000;
  await prs.porBranch('acme/loja', 'feat/x');
  expect(g.chamadas).toHaveLength(1);
  agora = 301_000;
  expect(prs.porBranchEmCache('acme/loja', 'feat/x')).toEqual({ refs: [ref(21)], falhou: false, vencido: true }); // venceu, mas o que se sabia continua à mão
  await prs.porBranch('acme/loja', 'feat/x');
  expect(g.chamadas).toHaveLength(2);
  await prs.porBranch('acme/loja', 'feat/x', { forcar: true });
  expect(g.chamadas).toHaveLength(3);
  for (const b of ['main', 'master', 'HEAD', '']) expect(await prs.porBranch('acme/loja', b)).toEqual({ refs: [], falhou: false });
  expect(g.chamadas).toHaveLength(3);
});

test('porBranch que falha não vira "nenhum PR": fica marcado como falha e mantém o que já se sabia', async () => {
  let agora = 0;
  const semRede = new Prs({ gh: criarGh(ghFalso({ list: null }).rodar), agora: () => agora });
  expect(await semRede.porBranch('acme/loja', 'feat/x')).toEqual({ refs: [], falhou: true });
  expect(semRede.porBranchEmCache('acme/loja', 'feat/x')).toEqual({ refs: [], falhou: true, vencido: false });
  agora = 61_000; // a falha vale um minuto
  expect(semRede.porBranchEmCache('acme/loja', 'feat/x')).toEqual({ refs: [], falhou: true, vencido: true });

  const o: OpcoesGhFalso = { list: [{ number: 21, url: 'https://github.com/acme/loja/pull/21' }] };
  const prs = new Prs({ gh: criarGh(ghFalso(o).rodar), agora: () => agora });
  await prs.porBranch('acme/loja', 'feat/x');
  o.list = null;
  expect(await prs.porBranch('acme/loja', 'feat/x', { forcar: true })).toEqual({ refs: [ref(21)], falhou: true });
});

test('o cache em disco traz os status de volta e só não reconsulta os mergeados', async () => {
  const arquivoCache = path.join(await pastaTemp(), 'cache', 'prs.json');
  const g = ghFalso({ view: (n) => ({ state: n === 1 ? 'MERGED' : n === 2 ? 'OPEN' : 'CLOSED', title: `PR ${n}` }) });
  const a = new Prs({ gh: criarGh(g.rodar), arquivoCache });
  await a.garantir([ref(1), ref(2), ref(3)]);
  await a.salvar();
  expect((await fs.stat(arquivoCache)).mode & 0o777).toBe(0o600);

  const g2 = ghFalso({ view: () => ({ state: 'OPEN', title: 'atualizado' }) });
  const b = new Prs({ gh: criarGh(g2.rodar), arquivoCache });
  await b.carregar();
  expect(b.status(ref(1))!.rotulo).toBe('mergeado');
  expect(b.status(ref(2))!.titulo).toBe('PR 2'); // aparece na hora, mesmo vencido
  await b.garantir([ref(1), ref(2), ref(3)]);
  expect(g2.chamadas).toHaveLength(1);
  expect(pedidos(g2.chamadas[0]!)).toEqual([2, 3]); // o aberto e o fechado são conferidos de novo
});

test('pendentes diz quais ainda precisam de consulta', async () => {
  const g = ghFalso({ view: () => ({ state: 'MERGED' }) });
  const prs = new Prs({ gh: criarGh(g.rodar) });
  expect(prs.pendentes([ref(1), ref(2)])).toHaveLength(2);
  await prs.garantir([ref(1)]);
  expect(prs.pendentes([ref(1), ref(2)])).toEqual([ref(2)]);
});
