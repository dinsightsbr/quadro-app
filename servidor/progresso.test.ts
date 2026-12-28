import { expect, test } from 'vitest';
import { calcularProgresso } from './progresso.ts';

type Entrada = Parameters<typeof calcularProgresso>[0];

const base = (o: Partial<Entrada> = {}): Entrada => ({
  objetivoFixado: true,
  conversas: ['parada', 'parada'],
  prs: ['mergeado', 'fechado'],
  worktrees: [{ caminho: '/r/.claude/worktrees/x', alteracoes: 0 }],
  aprovacoesPendentes: 0,
  ...o,
});

test('tudo resolvido: pronto para fechar', () => {
  const p = calcularProgresso(base());
  expect(p.prontoParaFechar).toBe(true);
  expect(p.pendencias).toEqual([]);
  expect(p.feitas).toBe(4);
  expect(p.total).toBe(4);
  expect(p.etapas.map((e) => [e.id, e.feito])).toEqual([
    ['objetivo', true],
    ['conversas', true],
    ['prs', true],
    ['worktrees', true],
  ]);
  expect(p.etapas[2]!.detalhe).toBe('1 mergeado, 1 fechado');
});

test('consulta ao GitHub que falhou e pasta que não deu para conferir são pendências, não "tudo certo"', () => {
  const semGh = calcularProgresso(base({ prs: [], consultasFalhas: 1 }));
  expect(semGh.prontoParaFechar).toBe(false);
  expect(semGh.etapas[2]).toMatchObject({ id: 'prs', feito: false, detalhe: 'não consegui consultar o GitHub' });
  expect(semGh.pendencias).toEqual(['não consegui consultar no GitHub os PRs de 1 branch']);
  expect(calcularProgresso(base({ consultasFalhas: 2 })).etapas[2]!.detalhe).toBe('1 mergeado, 1 fechado · não consegui consultar o GitHub');

  const semGit = calcularProgresso(base({ worktrees: [{ caminho: '/r/.claude/worktrees/x', alteracoes: null }, { caminho: '/r/.claude/worktrees/y', alteracoes: 2 }] }));
  expect(semGit.prontoParaFechar).toBe(false);
  expect(semGit.etapas[3]).toMatchObject({ id: 'worktrees', feito: false, detalhe: '2 alterações não commitadas, 1 pasta não conferida' });
  expect(semGit.pendencias).toEqual(['2 alterações não commitadas em y', 'não consegui conferir a pasta x (o git status falhou ou demorou demais)']);
});

test('PR aberto, rascunho ou aprovado impede', () => {
  for (const s of ['aberto', 'rascunho', 'aprovado'] as const) {
    const p = calcularProgresso(base({ prs: ['mergeado', s] }));
    expect(p.prontoParaFechar).toBe(false);
    expect(p.pendencias).toContain('1 PR ainda aberto');
    expect(p.etapas.find((e) => e.id === 'prs')!.feito).toBe(false);
  }
  expect(calcularProgresso(base({ prs: ['aberto', 'rascunho', 'mergeado'] })).pendencias).toContain('2 PRs ainda abertos');
});

test('PR com status desconhecido impede', () => {
  const p = calcularProgresso(base({ prs: ['mergeado', 'desconhecido'] }));
  expect(p.prontoParaFechar).toBe(false);
  expect(p.pendencias).toContain('1 PR com status desconhecido');
});

test('conversa principal ou filha trabalhando impede', () => {
  const p = calcularProgresso(base({ conversas: ['parada', 'trabalhando', 'esperando'] }));
  expect(p.prontoParaFechar).toBe(false);
  expect(p.pendencias).toContain('1 conversa ainda trabalhando');
  expect(p.etapas.find((e) => e.id === 'conversas')).toMatchObject({ feito: false, detalhe: '1 trabalhando, 1 esperando você, 1 parada' });
});

test('conversa esperando a pessoa não impede', () => {
  expect(calcularProgresso(base({ conversas: ['esperando'] })).prontoParaFechar).toBe(true);
});

test('worktree com alterações impede e diz quantas', () => {
  const p = calcularProgresso(base({ worktrees: [{ caminho: '/r/.claude/worktrees/x', alteracoes: 3 }, { caminho: '/r', alteracoes: 0 }] }));
  expect(p.prontoParaFechar).toBe(false);
  expect(p.pendencias[0]).toMatch(/3 alterações não commitadas em x/);
});

test('aprovação pendente impede', () => {
  const p = calcularProgresso(base({ aprovacoesPendentes: 2 }));
  expect(p.prontoParaFechar).toBe(false);
  expect(p.pendencias).toContain('2 aprovações pendentes');
});

test('sem objetivo: progresso menor, mas pode fechar', () => {
  const p = calcularProgresso(base({ objetivoFixado: false }));
  expect(p.feitas).toBe(3);
  expect(p.etapas[0]).toMatchObject({ id: 'objetivo', feito: false, detalhe: 'ainda não fixado' });
  expect(p.prontoParaFechar).toBe(true);
});

test('sem PR e sem worktree: etapas contam como feitas, com o detalhe dizendo que não há', () => {
  const p = calcularProgresso(base({ prs: [], worktrees: [] }));
  expect(p.etapas.find((e) => e.id === 'prs')).toMatchObject({ feito: true, detalhe: 'nenhum PR' });
  expect(p.etapas.find((e) => e.id === 'worktrees')).toMatchObject({ feito: true, detalhe: 'nenhuma pasta para conferir' });
  expect(p.prontoParaFechar).toBe(true);
});
