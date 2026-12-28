// Testes da lógica pura da interface: formatos, layout do quadro, busca, fio e ordenação das issues.

import { expect, test } from 'vitest';
import type { Assunto, EventoFio, RepoIssues, StatusPr } from '../../compartilhado/tipos.ts';
import { caminhoCurto, corDaConta, dataCurta, haQuanto, plural } from './comum/formatos.ts';
import { ordenarRepos } from './issues/ordenar.ts';
import { agruparAcoes } from './painel/fio.ts';
import { resumirPrs } from './painel/prs.ts';
import { casa } from './quadro/busca.ts';
import { esmaecido, familiaDe } from './quadro/destaque.ts';
import { ALTURA, calcularLayout, descendentes, LARGURA } from './quadro/layout.ts';
import { envolver, vistaDeTudo, vistaDoCartao, vistaInicial } from './quadro/vista.ts';

const AGORA = Date.parse('2026-11-25T12:00:00.000Z');

function assunto(id: string, extra: Partial<Assunto> = {}): Assunto {
  return {
    id,
    sessionId: id,
    titulo: `Assunto ${id}`,
    tituloEditado: false,
    objetivo: null,
    objetivoEm: null,
    estado: 'parada',
    processo: false,
    contaId: 'app',
    contas: ['app'],
    repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' },
    cwd: '/r/loja',
    branch: 'main',
    maquina: 'Notebook',
    pai: null,
    filhas: [],
    pos: null, cor: null,
    agora: '',
    primeiraData: `2026-11-20T10:00:0${id.length}.000Z`,
    ultimaData: null,
    mensagens: 0,
    origem: 'interativa',
    prs: { total: 0, mergeados: 0 },
    artefatos: 0,
    antiga: false,
    quadro: false,
    aprovacoes: 0,
    ...extra,
  };
}
const API = { chave: 'acme/api', nome: 'api', dono: 'acme', raiz: '/r/api' };

test('plural, haQuanto, dataCurta, corDaConta e caminhoCurto', () => {
  expect(plural(1, 'filha', 'filhas')).toBe('1 filha');
  expect(plural(3, 'filha', 'filhas')).toBe('3 filhas');
  const ha = (min: number) => new Date(AGORA - min * 60_000).toISOString();
  expect([0, 5, 59, 60, 180, 1440, 2880].map((m) => haQuanto(ha(m), AGORA))).toEqual(['agora', 'há 5 min', 'há 59 min', 'há 1 h', 'há 3 h', 'há 1 d', 'há 2 d']);
  expect(haQuanto(null, AGORA)).toBe('');
  expect(dataCurta(null, AGORA)).toBe('');
  expect(dataCurta(ha(1), AGORA)).toMatch(/^\d\d:\d\d$/);
  expect(dataCurta(ha(5 * 1440), AGORA)).toMatch(/^\d\d\/11 \d\d:\d\d$/);
  expect(corDaConta({ cor: 'azul' })).toBe('var(--a-azul)');
  expect(corDaConta({ cor: 'x); color: red' })).toBe('var(--ink-3)');
  expect(corDaConta(undefined)).toBe('var(--ink-3)');
  expect(caminhoCurto('/Users/x/quadro/.claude/worktrees/fase-1')).toBe('…/.claude/worktrees/fase-1');
  expect(caminhoCurto('/tmp/x')).toBe('/tmp/x');
});

const sobrepoe = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('uma região por repositório, da maior para a menor, sem sobreposição entre regiões', () => {
  const assuntos = [assunto('a'), assunto('bb'), assunto('ccc', { repo: API }), ...Array.from({ length: 9 }, (_, i) => assunto(`z${i}`, { repo: { ...API, chave: 'x/zeta', nome: 'zeta' } }))];
  const { regioes, posicoes } = calcularLayout(assuntos);
  expect(regioes.map((r) => [r.nome, r.assuntos, r.filhas])).toEqual([['zeta', 9, 0], ['loja', 2, 0], ['api', 1, 0]]);
  for (let i = 0; i < regioes.length; i += 1) for (let j = i + 1; j < regioes.length; j += 1) expect(sobrepoe(regioes[i]!, regioes[j]!)).toBe(false);
  expect(posicoes.size).toBe(assuntos.length);
  // 9 assuntos não cabem numa linha só: a região quebra em linhas.
  expect(new Set([...posicoes].filter(([id]) => id.startsWith('z')).map(([, p]) => p.y)).size).toBeGreaterThan(1);
});

test('filhas ficam à direita do pai e não se sobrepõem', () => {
  const assuntos = [
    assunto('p', { filhas: ['f1', 'f2', 'f3'] }),
    assunto('f1', { pai: 'p', filhas: ['n1'] }),
    assunto('f2', { pai: 'p' }),
    assunto('f3', { pai: 'p' }),
    assunto('n1', { pai: 'f1' }),
    assunto('q'),
  ];
  const { posicoes, regioes } = calcularLayout(assuntos);
  const caixa = (id: string) => ({ ...posicoes.get(id)!, w: id === 'p' || id === 'q' ? LARGURA.assunto : LARGURA.filha, h: id === 'p' || id === 'q' ? ALTURA.assunto : ALTURA.filha });
  for (const f of ['f1', 'f2', 'f3']) expect(caixa(f).x).toBeGreaterThanOrEqual(caixa('p').x + LARGURA.assunto);
  expect(caixa('n1').x).toBeGreaterThanOrEqual(caixa('f1').x + LARGURA.filha);
  const ids = assuntos.map((a) => a.id);
  for (let i = 0; i < ids.length; i += 1) for (let j = i + 1; j < ids.length; j += 1) expect([ids[i], ids[j], sobrepoe(caixa(ids[i]!), caixa(ids[j]!))]).toEqual([ids[i], ids[j], false]);
  // O pai fica centrado na coluna das filhas.
  expect(caixa('p').y + ALTURA.assunto / 2).toBeCloseTo(caixa('f2').y + ALTURA.filha / 2, 0);
  expect(regioes[0]).toMatchObject({ assuntos: 2, filhas: 4 });
  expect(descendentes(new Map(assuntos.map((a) => [a.id, a])), 'p').sort()).toEqual(['f1', 'f2', 'f3', 'n1']);
});

test('posição salva vale sobre a automática, e as filhas sem posição acompanham o pai', () => {
  const base = [assunto('p', { filhas: ['f'] }), assunto('f', { pai: 'p' }), assunto('q')];
  const auto = calcularLayout(base).posicoes;
  const movido = calcularLayout([assunto('p', { filhas: ['f'], pos: { x: 5000, y: 3000 } }), assunto('f', { pai: 'p' }), assunto('q')]).posicoes;
  expect(movido.get('p')).toEqual({ x: 5000, y: 3000 });
  expect(movido.get('f')!.x - 5000).toBe(auto.get('f')!.x - auto.get('p')!.x);
  expect(movido.get('f')!.y - 3000).toBe(auto.get('f')!.y - auto.get('p')!.y);
  expect(movido.get('q')).toEqual(auto.get('q')); // mover um não desloca os outros
  const filhaSolta = calcularLayout([assunto('p', { filhas: ['f'] }), assunto('f', { pai: 'p', pos: { x: -400, y: -200 } }), assunto('q')]).posicoes;
  expect(filhaSolta.get('f')).toEqual({ x: -400, y: -200 });
});

test('a região envolve todos os cartões do repositório', () => {
  const assuntos = [assunto('p', { filhas: ['f'], pos: { x: 900, y: -700 } }), assunto('f', { pai: 'p', repo: API }), assunto('q'), assunto('r')];
  const { posicoes, regioes } = calcularLayout(assuntos);
  expect(regioes).toHaveLength(1); // a filha fica na região do pai, mesmo sendo de outro repositório
  const r = regioes[0]!;
  for (const a of assuntos) {
    const p = posicoes.get(a.id)!;
    const t = a.pai ? { w: LARGURA.filha, h: ALTURA.filha } : { w: LARGURA.assunto, h: ALTURA.assunto };
    expect(p.x).toBeGreaterThanOrEqual(r.x + 30);
    expect(p.y).toBeGreaterThanOrEqual(r.y + 58);
    expect(p.x + t.w).toBeLessThanOrEqual(r.x + r.w - 30);
    expect(p.y + t.h).toBeLessThanOrEqual(r.y + r.h - 30);
  }
});

test('o mesmo conjunto dá o mesmo layout, seja qual for a ordem em que os assuntos chegam', () => {
  const base = [assunto('a'), assunto('bb'), assunto('ccc', { repo: API })];
  const um = calcularLayout(base);
  const dois = calcularLayout([...base].reverse());
  expect([...dois.posicoes].sort()).toEqual([...um.posicoes].sort());
  expect(dois.regioes).toEqual(um.regioes);
});

/** Os ids na ordem de leitura do quadro: de cima para baixo e da esquerda para a direita. */
const ordemNaTela = (posicoes: Map<string, { x: number; y: number }>) => [...posicoes].sort(([, a], [, b]) => a.y - b.y || a.x - b.x).map(([id]) => id);

test('na área, o assunto com atividade mais recente vem primeiro; no mesmo dia a ordem não muda a cada mensagem', () => {
  const dias = [
    assunto('velho', { ultimaData: '2026-11-10T12:00:00.000Z' }),
    assunto('hoje', { ultimaData: '2026-11-25T12:00:00.000Z' }),
    assunto('ontem', { ultimaData: '2026-11-24T12:00:00.000Z' }),
  ];
  expect(ordemNaTela(calcularLayout(dias).posicoes)).toEqual(['hoje', 'ontem', 'velho']);
  // Duas conversas ativas no mesmo dia: a que acabou de gravar não passa na frente da outra.
  const duas = (ultimaDeX1: string) => [
    assunto('x1', { primeiraData: '2026-11-25T09:00:00.000Z', ultimaData: ultimaDeX1 }),
    assunto('x2', { primeiraData: '2026-11-25T10:00:00.000Z', ultimaData: '2026-11-25T12:05:00.000Z' }),
  ];
  const antes = calcularLayout(duas('2026-11-25T12:00:00.000Z')).posicoes;
  expect(ordemNaTela(antes)).toEqual(['x2', 'x1']); // no mesmo dia, o assunto mais novo antes
  expect(calcularLayout(duas('2026-11-25T12:30:00.000Z')).posicoes).toEqual(antes);
});

/** Uma distribuição desigual: uma área com 48 dos 63 cartões e seis pequenas. */
function quadroGrande(): Assunto[] {
  return [48, 8, 3, 1, 1, 1, 1].flatMap((n, r) =>
    Array.from({ length: n }, (_, i) =>
      assunto(`r${r}-${i}`, {
        repo: { chave: `acme/r${r}`, nome: `r${r}`, dono: 'acme', raiz: `/r/r${r}` },
        primeiraData: '2026-11-01T10:00:00.000Z',
        ultimaData: new Date(AGORA - (r * 50 + i) * 3_600_000).toISOString(),
      }),
    ),
  );
}

test('área grande ganha mais colunas e as áreas se arrumam lado a lado, em linhas de tela larga', () => {
  const assuntos = quadroGrande();
  const { regioes, posicoes } = calcularLayout(assuntos);
  for (let i = 0; i < regioes.length; i += 1) for (let j = i + 1; j < regioes.length; j += 1) expect([regioes[i]!.nome, regioes[j]!.nome, sobrepoe(regioes[i]!, regioes[j]!)]).toEqual([regioes[i]!.nome, regioes[j]!.nome, false]);
  expect([regioes[0]!.nome, regioes[0]!.x, regioes[0]!.y]).toEqual(['r0', 0, 0]); // a maior primeiro, no canto
  const colunas = new Set(assuntos.filter((a) => a.repo.nome === 'r0').map((a) => posicoes.get(a.id)!.x)).size;
  expect(colunas).toBeGreaterThanOrEqual(6); // e não 4, numa coluna alta
  const tudo = envolver(regioes)!;
  expect(tudo.w / tudo.h).toBeGreaterThan(1.3);
  expect(tudo.w / tudo.h).toBeLessThan(2.4);
  // "Ver tudo" numa tela de 1440 × 900: numa coluna alta ficaria em 0,23; em linhas, dá 0,35.
  expect(Math.min(1392 / tudo.w, 808 / tudo.h)).toBeGreaterThan(0.3);
});

test('vistaDoCartao: aproxima até 85% e deixa o cartão no meio da parte do quadro que o painel não cobre', () => {
  const palco = { w: 1440, h: 850 };
  const cartao = { x: 3000, y: 2000, w: 304, h: 252 };
  const v = vistaDoCartao(cartao, palco, 0.2);
  expect(v.zoom).toBe(0.85);
  const visivel = 1440 - 516; // o painel ocupa 492 e mais 24 de margem
  expect((cartao.x + cartao.w / 2) * v.zoom + v.x).toBeCloseTo(visivel / 2, 5);
  expect((cartao.y + cartao.h / 2) * v.zoom + v.y).toBeCloseTo(425, 5);
  expect((cartao.x + cartao.w) * v.zoom + v.x).toBeLessThan(visivel); // o cartão inteiro fica à esquerda do painel
  expect(vistaDoCartao(cartao, palco, 0.9).zoom).toBe(0.9); // já estava perto: mantém
  expect(vistaDoCartao(cartao, palco, 1.4).zoom).toBe(1); // mais perto que 100% não fica
  // Em tela estreita o painel cobre tudo: o cartão vai para o centro.
  const estreita = vistaDoCartao(cartao, { w: 700, h: 800 }, 0.2);
  expect((cartao.x + cartao.w / 2) * estreita.zoom + estreita.x).toBeCloseTo(350, 5);
});

test('vistaInicial: com muitos cartões abre nos mais recentes, a um zoom legível, sem sair do quadro', () => {
  const assuntos = quadroGrande();
  const { regioes, posicoes } = calcularLayout(assuntos);
  const tudo = envolver(regioes)!;
  const recentes = [...assuntos]
    .sort((a, b) => (b.ultimaData ?? '').localeCompare(a.ultimaData ?? ''))
    .slice(0, 8)
    .map((a) => ({ ...posicoes.get(a.id)!, w: LARGURA.assunto, h: ALTURA.assunto }));
  const palco = { w: 1440, h: 850 };
  const v = vistaInicial(tudo, recentes, palco);
  expect(v.zoom).toBeGreaterThanOrEqual(0.5);
  expect(v.zoom).toBeLessThanOrEqual(0.6);
  // O assunto mais recente está inteiro na tela, com a folga do alto.
  const r = recentes[0]!;
  expect(r.x * v.zoom + v.x).toBeGreaterThanOrEqual(0);
  expect(r.y * v.zoom + v.y).toBeGreaterThanOrEqual(24);
  expect((r.x + r.w) * v.zoom + v.x).toBeLessThanOrEqual(palco.w);
  expect((r.y + r.h) * v.zoom + v.y).toBeLessThanOrEqual(palco.h);
  // A tela não mostra o vazio além do quadro: o canto de cima do quadro não passa da margem.
  expect(tudo.x * v.zoom + v.x).toBeLessThanOrEqual(24);
  expect(tudo.y * v.zoom + v.y).toBeLessThanOrEqual(24);
});

test('vistaInicial: com poucos cartões mostra tudo, centrado, sem passar de 100%', () => {
  const tudo = envolver(calcularLayout([assunto('a'), assunto('bb'), assunto('ccc', { repo: API })]).regioes)!;
  const v = vistaInicial(tudo, [], { w: 1440, h: 850 });
  expect(v.zoom).toBe(1);
  expect(tudo.x * v.zoom + v.x).toBeGreaterThan(24);
  expect((tudo.x + tudo.w) * v.zoom + v.x).toBeLessThan(1440 - 24);
  expect(envolver([])).toBeNull();
});

test('vistaDeTudo: o quadro inteiro com a mesma folga nas quatro bordas e, com o painel aberto, à esquerda dele', () => {
  const tudo = { x: 0, y: 0, w: 4480, h: 2176 };
  const palco = { w: 1440, h: 850 };
  const v = vistaDeTudo(tudo, palco);
  expect(tudo.y * v.zoom + v.y).toBeGreaterThanOrEqual(24); // nada flutua sobre o alto do mapa: a busca está na faixa do topo
  expect(tudo.x * v.zoom + v.x).toBeGreaterThanOrEqual(24);
  expect((tudo.x + tudo.w) * v.zoom + v.x).toBeLessThanOrEqual(1440 - 24 + 0.001);
  expect((tudo.y + tudo.h) * v.zoom + v.y).toBeLessThanOrEqual(850 - 24 + 0.001);
  const comPainel = vistaDeTudo(tudo, palco, true);
  expect((tudo.x + tudo.w) * comPainel.zoom + comPainel.x).toBeLessThanOrEqual(1440 - 516 - 24 + 0.001);
  expect(comPainel.zoom).toBeLessThan(v.zoom);
  expect(vistaDeTudo({ x: 0, y: 0, w: 300, h: 200 }, palco).zoom).toBe(1); // quadro pequeno não passa de 100%
});

test('com um assunto aberto, só a família dele fica em destaque; a busca também esmaece', () => {
  const lista = [assunto('p', { filhas: ['f'] }), assunto('f', { pai: 'p', filhas: ['n'] }), assunto('n', { pai: 'f' }), assunto('q')];
  const porId = new Map(lista.map((a) => [a.id, a]));
  expect([...familiaDe(porId, 'n')].sort()).toEqual(['f', 'n', 'p']); // abrir a neta destaca a família inteira
  expect(familiaDe(porId, null).size).toBe(0);
  expect(familiaDe(porId, 'sumiu').size).toBe(0);
  const todos = new Set(lista.map((a) => a.id));
  expect(lista.map((a) => esmaecido(a.id, todos, familiaDe(porId, 'f')))).toEqual([false, false, false, true]);
  expect(lista.map((a) => esmaecido(a.id, todos, new Set()))).toEqual([false, false, false, false]); // nada aberto: nada esmaecido
  expect(esmaecido('p', new Set(['q']), new Set())).toBe(true); // fora da busca
});

const statusPr = (numero: number, situacao: StatusPr['situacao']): StatusPr => ({
  numero,
  repo: 'acme/loja',
  url: `https://github.com/acme/loja/pull/${numero}`,
  titulo: `PR ${numero}`,
  situacao,
  checks: 'sem',
  rotulo: situacao,
  tom: 'neutro',
  branch: null,
  deFork: false,
  ponta: null,
  sessoes: [],
});

test('resumirPrs: com muitos PRs, conta por status e separa os abertos ou pendentes', () => {
  const prs = [...Array.from({ length: 74 }, (_, i) => statusPr(i + 1, 'mergeado')), statusPr(80, 'aberto'), statusPr(81, 'rascunho'), statusPr(82, 'fechado'), statusPr(83, 'desconhecido')];
  const r = resumirPrs(prs);
  expect(r.resumido).toBe(true);
  expect(r.grupos.map((g) => g.texto)).toEqual(['1 aberto', '1 rascunho', '1 sem status', '74 mergeados', '1 fechado']);
  expect(r.pendentes.map((p) => p.numero)).toEqual([80, 81, 83]);
  // Enquanto o GitHub ainda está sendo consultado, o que não tem status não enche a lista.
  expect(resumirPrs(prs, true).pendentes.map((p) => p.numero)).toEqual([80, 81]);
  const poucos = resumirPrs(prs.slice(0, 3));
  expect(poucos.resumido).toBe(false);
  expect(poucos.grupos.map((g) => g.texto)).toEqual(['3 mergeados']);
  expect(resumirPrs([])).toEqual({ resumido: false, grupos: [], pendentes: [] });
});

test('filha cujo pai não está à vista vira raiz; ciclo no estado não trava o layout', () => {
  const orfa = calcularLayout([assunto('f', { pai: 'sumiu' })]);
  expect(orfa.regioes[0]).toMatchObject({ assuntos: 1, filhas: 0 });
  const ciclo = calcularLayout([assunto('a', { pai: 'b', filhas: ['b'] }), assunto('b', { pai: 'a', filhas: ['a'] }), assunto('c')]);
  expect(ciclo.posicoes.has('c')).toBe(true);
});

test('casa: acentos, maiúsculas, campos e termo vazio', () => {
  const a = assunto('a', { titulo: 'Migração do Login', objetivo: 'Zerar os erros 500', branch: 'feat/sessao-nova' });
  expect(casa(a, '')).toBe(true);
  expect(casa(a, '   ')).toBe(true);
  expect(casa(a, 'migracao')).toBe(true);
  expect(casa(a, 'MIGRAÇÃO login')).toBe(true);
  expect(casa(a, 'erros 500')).toBe(true);
  expect(casa(a, 'acme/loja')).toBe(true);
  expect(casa(a, 'sessao')).toBe(true);
  expect(casa(a, 'login pagamento')).toBe(false);
  expect(casa(assunto('b'), 'qualquer')).toBe(false);
});

const ev = (k: EventoFio['k'], n: number, ferramenta = 'Bash'): EventoFio => {
  const base = { id: `${n}:0`, pos: n, em: null };
  if (k === 't') return { ...base, k, txt: `${ferramenta}: ação ${n}`, ferramenta };
  if (k === 'u') return { ...base, k, txt: `pedido ${n}`, origem: 'humano', cortado: false };
  if (k === 'a') return { ...base, k, txt: `resposta ${n}`, cortado: false };
  return { ...base, k: 'n', txt: 'nota' };
};

test('agruparAcoes: ações seguidas viram um grupo; mensagem no meio separa; uma ação sozinha fica como está', () => {
  const itens = agruparAcoes([ev('u', 1), ev('t', 2), ev('t', 3, 'Read'), ev('t', 4), ev('t', 5, 'Read'), ev('t', 6), ev('t', 7, 'Edit'), ev('a', 8), ev('t', 9), ev('a', 10), ev('t', 11), ev('t', 12)]);
  expect(itens.map((i) => i.k)).toEqual(['u', 'grupo', 'a', 't', 'a', 'grupo']);
  const grupo = itens[1]!;
  expect(grupo.k === 'grupo' && grupo.resumo).toBe('6 ações: Bash ×3, Read ×2, Edit');
  expect(grupo.k === 'grupo' && grupo.acoes.map((a) => a.pos)).toEqual([2, 3, 4, 5, 6, 7]);
  expect(itens[3]).toMatchObject({ k: 't', pos: 9 });
  expect(agruparAcoes([])).toEqual([]);
});

const repo = (nome: string, issues: number, prs: number, issueMaisAntiga: number | null, prMaisAntigo: number | null): RepoIssues => ({
  nome,
  nomeCompleto: `acme/${nome}`,
  dono: 'acme',
  pessoal: false,
  issues,
  prs,
  faixasIssues: [issues, 0, 0, 0],
  faixasPrs: [prs, 0, 0, 0],
  issueMaisAntiga,
  prMaisAntigo,
  itens: [],
  temCheckout: false,
});

test('ordenarRepos: os quatro modos, sem alterar a lista recebida', () => {
  const repos = [repo('a', 2, 9, 10, 400), repo('b', 8, 1, 90, 5), repo('c', 5, 5, 300, null), repo('d', 0, 0, null, null)];
  const nomes = (modo: 't' | 'i' | 'p' | 'a') => ordenarRepos(repos, modo).map((r) => r.nome);
  expect(nomes('t')).toEqual(['a', 'c', 'b', 'd']);
  expect(nomes('i')).toEqual(['b', 'c', 'a', 'd']);
  expect(nomes('p')).toEqual(['a', 'c', 'b', 'd']);
  expect(nomes('a')).toEqual(['a', 'c', 'b', 'd']);
  expect(repos.map((r) => r.nome)).toEqual(['a', 'b', 'c', 'd']);
});
