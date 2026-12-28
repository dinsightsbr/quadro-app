// O lote de PRs lê também a contagem dos checks do commit da ponta, a decisão de revisão e as datas.
import { expect, test } from 'vitest';
import type { RefPr } from '../compartilhado/tipos.ts';
import type { Rodar } from './exec.ts';
import { criarGh } from './gh.ts';
import { Prs, revisaoDoPr } from './prs.ts';

const ref = (numero: number, repo = 'acme/loja'): RefPr => ({ numero, repo, url: `https://github.com/${repo}/pull/${numero}` });

/** gh de mentira: responde a consulta em lote com o PR que o teste definir, e anota as chamadas. */
function ghFalso(view: () => object) {
  const chamadas: string[][] = [];
  const rodar: Rodar = async (cmd, args) => {
    chamadas.push([cmd, ...args]);
    if (args[0] !== 'api' || args[1] !== 'graphql') return { codigo: 1, saida: '', erro: 'comando inesperado' };
    const query = args.find((a) => a.startsWith('query='))!;
    const nos: Record<string, object> = {};
    for (const m of query.matchAll(/p(\d+):pullRequest\(number:(\d+)\)/g)) nos[`p${m[1]}`] = view();
    return { codigo: 0, saida: JSON.stringify({ data: { repository: nos } }), erro: '' };
  };
  return { rodar, chamadas };
}

const rollup = (state: string, nodes?: object[], totalCount?: number) => ({ commits: { nodes: [{ commit: { statusCheckRollup: { state, ...(nodes ? { contexts: { totalCount: totalCount ?? nodes.length, nodes } } : {}) } } }] } });

test('revisaoDoPr: aprovada, mudanças pedidas, pedida; sem decisão é null', () => {
  expect(revisaoDoPr({ reviewDecision: 'APPROVED' })).toBe('aprovada');
  expect(revisaoDoPr({ reviewDecision: 'CHANGES_REQUESTED' })).toBe('mudancas');
  expect(revisaoDoPr({ reviewDecision: 'REVIEW_REQUIRED' })).toBe('pedida');
  expect(revisaoDoPr({ reviewDecision: null })).toBeNull();
  expect(revisaoDoPr({})).toBeNull();
});

test('o lote pede os checks do commit da ponta sem o nome deles, e guarda a contagem, a revisão e as datas', async () => {
  const agora = Date.parse('2026-12-11T15:00:00.000Z');
  const gh = ghFalso(() => ({
    state: 'OPEN',
    title: 'Frete',
    createdAt: '2026-12-11T14:00:00Z',
    reviewDecision: 'REVIEW_REQUIRED',
    headRefOid: 'a'.repeat(40),
    ...rollup('PENDING', [
      { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: '2026-12-11T14:50:00Z', completedAt: '2026-12-11T14:53:00Z' },
      { __typename: 'CheckRun', status: 'IN_PROGRESS', startedAt: '2026-12-11T14:52:00Z' },
      { __typename: 'CheckRun', status: 'QUEUED' },
    ]),
  }));
  const prs = new Prs({ gh: criarGh(gh.rodar), agora: () => agora });
  await prs.garantir([ref(12)]);
  const consulta = gh.chamadas[0]!.join(' ');
  expect(consulta).toContain('contexts(first:50){totalCount nodes{__typename ... on CheckRun{status conclusion startedAt completedAt} ... on StatusContext{state createdAt}}}');
  // Do check só saem o estado e as datas: o nome, o endereço e o texto dele não são pedidos.
  const checks = consulta.slice(consulta.indexOf('statusCheckRollup{'), consulta.indexOf('closingIssuesReferences'));
  expect(checks).not.toMatch(/\bname\b|detailsUrl|description|targetUrl|\bcontext\b/);
  const s = prs.status(ref(12))!;
  expect(s.checks).toBe('rodando');
  expect(s.ci).toEqual({ contagem: { passaram: 1, rodando: 1, falharam: 0, esperam: 1 }, desde: '2026-12-11T14:50:00.000Z', ate: null });
  expect(s.revisao).toBe('pedida');
  // Na primeira vez que o Quadro vê o PR, a revisão está pedida desde a abertura dele.
  expect(s.revisaoDesde).toBe('2026-12-11T14:00:00.000Z');
});

test('só o resumo dos checks (sem a lista): a contagem é null, e o "desde" é quando o Quadro viu o commit rodando', async () => {
  let agora = Date.parse('2026-12-11T15:00:00.000Z');
  let ponta = 'a'.repeat(40);
  let estado = 'PENDING';
  const gh = ghFalso(() => ({ state: 'OPEN', headRefOid: ponta, ...rollup(estado) }));
  const prs = new Prs({ gh: criarGh(gh.rodar), agora: () => agora, ttlMs: 1000 });
  await prs.garantir([ref(5)]);
  expect(prs.status(ref(5))!.ci).toEqual({ contagem: null, desde: '2026-12-11T15:00:00.000Z', ate: null });
  // A mesma ponta, ainda rodando, três minutos depois: o "desde" não anda.
  agora += 180_000;
  expect(await prs.garantir([ref(5)])).toBe(false);
  expect(prs.status(ref(5))!.ci!.desde).toBe('2026-12-11T15:00:00.000Z');
  // Commit novo: a espera é outra, e o "desde" é o de agora.
  ponta = 'b'.repeat(40);
  agora += 180_000;
  expect(await prs.garantir([ref(5)])).toBe(true);
  expect(prs.status(ref(5))!.ci!.desde).toBe('2026-12-11T15:06:00.000Z');
  // Terminou: não há mais "desde" inventado.
  estado = 'SUCCESS';
  agora += 180_000;
  await prs.garantir([ref(5)]);
  const fim = prs.status(ref(5))!;
  expect(fim.checks).toBe('passando');
  expect(fim.ci).toBeUndefined();
  expect(fim.revisao).toBeUndefined();
  expect(fim.revisaoDesde).toBeUndefined();
});

test('a contagem que muda e a revisão que chega avisam a tela; a revisão que fica pendente depois conta de quando foi vista', async () => {
  let agora = Date.parse('2026-12-11T15:00:00.000Z');
  let pr: object = { state: 'OPEN', createdAt: '2026-12-10T10:00:00Z', reviewDecision: 'CHANGES_REQUESTED', ...rollup('PENDING', [{ status: 'IN_PROGRESS', startedAt: '2026-12-11T14:59:00Z' }, { status: 'QUEUED' }]) };
  const gh = ghFalso(() => pr);
  const prs = new Prs({ gh: criarGh(gh.rodar), agora: () => agora, ttlMs: 1000 });
  await prs.garantir([ref(8)]);
  expect(prs.status(ref(8))!.revisao).toBe('mudancas');
  expect(prs.status(ref(8))!.revisaoDesde).toBeUndefined();
  // O mesmo rótulo ("mudanças pedidas"), mas o check que esperava começou: mudou.
  pr = { ...pr, ...rollup('PENDING', [{ status: 'IN_PROGRESS', startedAt: '2026-12-11T14:59:00Z' }, { status: 'IN_PROGRESS', startedAt: '2026-12-11T15:01:00Z' }]) };
  agora += 120_000;
  expect(await prs.garantir([ref(8)])).toBe(true);
  expect(prs.status(ref(8))!.ci!.contagem).toEqual({ passaram: 0, rodando: 2, falharam: 0, esperam: 0 });
  // A revisão foi pedida de novo: desde agora, não desde a abertura do PR.
  pr = { ...pr, reviewDecision: 'REVIEW_REQUIRED' };
  agora += 120_000;
  expect(await prs.garantir([ref(8)])).toBe(true);
  expect(prs.status(ref(8))!).toMatchObject({ revisao: 'pedida', revisaoDesde: '2026-12-11T15:04:00.000Z' });
  agora += 120_000;
  expect(await prs.garantir([ref(8)])).toBe(false);
  expect(prs.status(ref(8))!.revisaoDesde).toBe('2026-12-11T15:04:00.000Z');
});

test('mais checks do que o lote lê: a contagem sai marcada como cortada', async () => {
  const gh = ghFalso(() => ({ state: 'OPEN', ...rollup('PENDING', [{ status: 'IN_PROGRESS' }], 73) }));
  const prs = new Prs({ gh: criarGh(gh.rodar) });
  await prs.garantir([ref(2)]);
  expect(prs.status(ref(2))!.ci).toMatchObject({ contagem: { passaram: 0, rodando: 1, falharam: 0, esperam: 0 }, cortada: true });
});
