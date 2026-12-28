// @vitest-environment jsdom
// Issues e PRs: os cinco contadores grandes com os números certos, o clique que filtra (e o de novo que tira o filtro),
// o filtro por repositório e a linha com o tipo, o repositório e o estado. O CI e a revisão dos PRs saem do detalhe dos
// assuntos do quadro (o mesmo status do cartão). DOM simulado e API de mentira.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, ItemGh, PainelIssues, Quadro, RepoIssues, StatusPr } from '../../compartilhado/tipos.ts';
import { Issues } from './issues/Issues.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const it = (repo: string, tipo: 'issue' | 'pr', numero: number, dias: number, mais: Partial<ItemGh> = {}): ItemGh => ({
  tipo,
  numero,
  titulo: `${tipo === 'pr' ? 'PR' : 'Issue'} ${numero}`,
  url: `https://github.com/${repo}/${tipo === 'pr' ? 'pull' : 'issues'}/${numero}`,
  criadoEm: '2026-11-01T00:00:00Z',
  dias,
  rascunho: false,
  ...mais,
});
const repo = (nomeCompleto: string, itens: ItemGh[]): RepoIssues => ({
  nome: nomeCompleto.split('/')[1]!,
  nomeCompleto,
  dono: 'acme',
  pessoal: false,
  issues: itens.filter((i) => i.tipo === 'issue').length,
  prs: itens.filter((i) => i.tipo === 'pr').length,
  faixasIssues: [1, 0, 0, 0],
  faixasPrs: [1, 0, 0, 0],
  issueMaisAntiga: 40,
  prMaisAntigo: 20,
  itens,
  temCheckout: true,
});
const PAINEL: PainelIssues = {
  geradoEm: new Date().toISOString(),
  totais: { issues: 4, prs: 5, issues30: 1, prs30: 0, issueMaisAntiga: null, prMaisAntigo: null },
  repos: [
    repo('acme/web', [it('acme/web', 'issue', 1, 40), it('acme/web', 'pr', 10, 20), it('acme/web', 'issue', 2, 10, { rotulos: ['duvida'] }), it('acme/web', 'pr', 11, 9), it('acme/web', 'issue', 3, 5), it('acme/web', 'pr', 12, 3, { rascunho: true })]),
    repo('acme/app', [it('acme/app', 'pr', 20, 7), it('acme/app', 'pr', 21, 2), it('acme/app', 'issue', 4, 1)]),
  ],
  erro: null,
};
const status = (r: string, numero: number, situacao: StatusPr['situacao'], checks: StatusPr['checks']): StatusPr => ({ numero, repo: r, url: `https://github.com/${r}/pull/${numero}`, titulo: null, situacao, checks, rotulo: '', tom: 'neutro', branch: null, deFork: false, ponta: null, sessoes: [] });
const assunto = (id: string, mais: Partial<Assunto> = {}): Assunto =>
  ({ id, pai: null, prs: { total: 1, mergeados: 0 }, ultimaData: '2026-12-01T00:00:00Z', repo: { chave: 'acme/web', nome: 'web', dono: 'acme', raiz: '/r/web' }, ...mais }) as Assunto;
const QUADRO = { assuntos: [assunto('s1'), assunto('s2'), assunto('sem-pr', { prs: { total: 1, mergeados: 1 } }), assunto('filha', { pai: 's1' })], tarefas: [] } as unknown as Quadro;
const DETALHES: Record<string, StatusPr[]> = {
  s1: [status('acme/web', 10, 'aberto', 'falhando'), status('acme/web', 11, 'aprovado', 'passando'), status('acme/web', 9, 'mergeado', 'passando')],
  s2: [status('acme/app', 20, 'aberto', 'rodando'), status('acme/app', 21, 'aberto', 'passando')],
};

let chamadas: string[];
beforeEach(() => {
  chamadas = [];
  vi.stubGlobal('fetch', async (url: string) => {
    chamadas.push(url);
    const id = url.match(/^\/api\/assuntos\/([^/?]+)$/)?.[1];
    const corpo = url.startsWith('/api/issues') ? PAINEL : id && DETALHES[id] ? { prs: DETALHES[id] } : null;
    return new Response(JSON.stringify(corpo ?? { erro: 'não' }), { status: corpo ? 200 : 404, headers: { 'content-type': 'application/json' } });
  });
});
const montadas: (() => void)[] = [];
afterEach(() => {
  for (const d of montadas.splice(0)) act(d);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});
const esperar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const q = (s: string) => document.querySelector<HTMLElement>(s);
const todos = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const abertos: unknown[] = [];
async function montar(quadro: Quadro | null = QUADRO, mais: { semCabecalho?: boolean } = {}) {
  abertos.length = 0;
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(<Issues quadro={quadro} aoVerRepo={() => {}} aoAbrirAssunto={(i) => abertos.push(i)} aoContar={() => {}} semCabecalho={mais.semCabecalho} />));
  await esperar(60);
}
async function clicar(el: Element | null | undefined) {
  expect(el).toBeTruthy();
  await act(async () => void el!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await esperar();
}
const contador = (id: string) => q(`[data-contador="${id}"]`)!;
const numero = (id: string) => contador(id).querySelector('.iss-kn')!.textContent;
const naLista = () => todos('[data-lista] [data-item]').map((l) => l.dataset.item);

test('o nome e os cinco contadores no topo, com os números certos (o CI e a revisão pelo status dos PRs dos assuntos)', async () => {
  await montar();
  expect(q('h1')!.textContent).toBe('Issues e PRs');
  expect(todos('[data-contador]').map((c) => c.querySelector('.iss-kt')!.textContent)).toEqual(['Issues abertas', 'PRs abertos', 'Esperando revisão', 'CI vermelho', 'Esperando você']);
  expect(['issues', 'prs', 'revisao', 'ci', 'voce'].map(numero)).toEqual(['4', '5', '1', '1', '1']);
  // Só os assuntos raiz com PR aberto têm o detalhe lido (nem a filha, nem o que já mergeou tudo).
  expect(chamadas.filter((c) => c.startsWith('/api/assuntos/')).sort()).toEqual(['/api/assuntos/s1', '/api/assuntos/s2']);
  expect(q('[data-status-prs]')!.textContent).toContain('4 PRs conhecidos');
  // Sem filtro: a lista tem tudo, do mais antigo para o mais novo.
  expect(naLista()).toEqual(['acme/web#1', 'acme/web#10', 'acme/web#2', 'acme/web#11', 'acme/app#20', 'acme/web#3', 'acme/web#12', 'acme/app#21', 'acme/app#4']);
  expect(todos('[data-contador]').every((c) => c.getAttribute('aria-pressed') === 'false')).toBe(true);
});

test('clicar num contador filtra a lista; clicar de novo tira o filtro', async () => {
  await montar();
  await clicar(contador('ci'));
  expect(contador('ci').getAttribute('aria-pressed')).toBe('true');
  expect(naLista()).toEqual(['acme/web#10']);
  expect(q('.iss-barra b')!.textContent).toBe('CI vermelho');
  await clicar(contador('voce'));
  expect(contador('ci').getAttribute('aria-pressed')).toBe('false');
  expect(naLista()).toEqual(['acme/web#11']);
  await clicar(contador('revisao'));
  expect(naLista()).toEqual(['acme/app#21']);
  await clicar(contador('revisao'));
  expect(contador('revisao').getAttribute('aria-pressed')).toBe('false');
  expect(naLista()).toHaveLength(9);
  expect(q('.iss-barra b')!.textContent).toBe('Tudo aberto');
});

test('o filtro por repositório continua, junto com o do contador, com quantos de cada um', async () => {
  await montar();
  await clicar(contador('prs'));
  expect(todos('[aria-label="Filtrar por repositório"] button').map((b) => b.textContent)).toEqual(['todos', 'web 3', 'app 2']);
  await clicar(q('[aria-label="Filtrar por repositório"] [data-repo="acme/app"]'));
  expect(naLista()).toEqual(['acme/app#20', 'acme/app#21']);
  await clicar(contador('prs'));
  expect(naLista()).toEqual(['acme/app#20', 'acme/app#21', 'acme/app#4']);
  await clicar(todos('[aria-label="Filtrar por repositório"] button').find((b) => b.textContent === 'todos'));
  expect(naLista()).toHaveLength(9);
});

test('cada linha diz se é issue ou PR (ícone e rótulo), o repositório e o estado', async () => {
  await montar();
  const linha = (id: string) => q(`[data-lista] [data-item="${id}"]`)!;
  expect(linha('acme/web#1').querySelector('.iss-tipo')!.textContent).toBe('Issue');
  expect(linha('acme/web#1').querySelector('.iss-tipo svg')).toBeTruthy();
  expect(linha('acme/web#1').querySelector('[data-repo-da-linha]')!.textContent).toBe('web#1');
  expect(linha('acme/web#1').querySelector('[data-estado]')!.textContent).toBe('Aberta');
  expect(linha('acme/web#10').querySelector('.iss-tipo')!.textContent).toBe('PR');
  expect(linha('acme/web#10').querySelector('[data-estado]')!.textContent).toBe('CI vermelho');
  expect(linha('acme/web#11').querySelector('[data-estado]')!.textContent).toBe('Aprovado: falta o merge');
  expect(linha('acme/app#20').querySelector('[data-estado]')!.textContent).toBe('CI rodando');
  expect(linha('acme/app#21').querySelector('[data-estado]')!.textContent).toBe('CI verde · esperando revisão');
  expect(linha('acme/web#12').querySelector('.iss-tipo')!.textContent).toBe('PR rascunho');
  expect(linha('acme/web#12').querySelector('[data-estado]')!.textContent).toBe('Rascunho');
  // A ação de cada linha: abrir assunto (o repositório e a issue vão para o "Novo assunto") ou ver o PR no GitHub.
  expect(linha('acme/web#1').textContent).toContain('Abrir assunto');
  expect(linha('acme/web#10').textContent).toContain('Ver');
  const abrir = [...linha('acme/web#1').querySelectorAll('button')].find((b) => b.textContent?.includes('Abrir assunto'));
  await clicar(abrir);
  expect(abertos).toEqual([{ repo: 'acme/web', numero: 1, titulo: expect.any(String) }]);
  expect(chamadas.filter((c) => c.includes('abrir-assunto'))).toEqual([]);
});

test('sem assuntos com PR no quadro: o CI fica "não sei" e o PR fora de rascunho conta como esperando revisão', async () => {
  await montar(null);
  expect(['issues', 'prs', 'revisao', 'ci', 'voce'].map(numero)).toEqual(['4', '5', '4', '0', '0']);
  expect(q('[data-status-prs]')).toBeNull();
  expect(q('[data-lista] [data-item="acme/web#10"] [data-estado]')!.textContent).toBe('Esperando revisão');
});

test('a tabela por repositório e idade continua, recolhida embaixo; o nome do repositório filtra a lista', async () => {
  await montar(QUADRO, { semCabecalho: true });
  expect(q('h1')).toBeNull();
  expect(todos('[data-por-repo] .tr:not(.hd) .rnb').map((b) => b.textContent)).toEqual(['web', 'app']);
  await clicar(q('[data-por-repo] [data-linha-repo="acme/app"] .rnb'));
  expect(naLista()).toEqual(['acme/app#20', 'acme/app#21', 'acme/app#4']);
});
