// @vitest-environment jsdom
// Os esqueletos das telas de lista: Issues e PRs e Custos. Enquanto a primeira resposta não chega, a tela mostra o
// esqueleto com a forma do conteúdo (aria-busy), nunca o estado vazio nem um texto solto; quando chega, o esqueleto sai e
// o conteúdo entra no mesmo lugar. A recarga (o "Atualizar" ou a leitura de cada tantos segundos) não volta ao
// esqueleto. DOM simulado, API de mentira e dados sintéticos.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ItemGh, LivroDeCustos, PainelIssues, RepoIssues, SomaDeCusto } from '../../compartilhado/tipos.ts';
import { Custos } from './custos/Custos.tsx';
import { Issues } from './issues/Issues.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AGORA = Date.parse('2026-12-02T18:00:00.000Z');
const ISO = (ms: number) => new Date(ms).toISOString();

// ---- A API de mentira, com um portão: fechado, toda resposta espera o teste abrir.

type Rota = () => { status?: number; dados: unknown };
let rotas: Record<string, Rota>;
let portao: { p: Promise<void>; abrir: () => void } | null = null;
function fecharPortao(): void {
  let abrir!: () => void;
  const p = new Promise<void>((r) => (abrir = r));
  portao = { p, abrir };
}
async function abrirPortao(): Promise<void> {
  const g = portao;
  portao = null;
  g?.abrir();
  await esperar(60);
}

beforeEach(() => {
  rotas = {};
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const g = portao?.p;
    if (g) await g;
    const rota = rotas[`${init?.method ?? 'GET'} ${url.split('?')[0]!}`];
    if (!rota) return new Response(JSON.stringify({ erro: 'rota desconhecida' }), { status: 404, headers: { 'content-type': 'application/json' } });
    const r = rota();
    return new Response(JSON.stringify(r.dados), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  });
});

const montadas: (() => void)[] = [];
afterEach(() => {
  portao?.abrir();
  portao = null;
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const esperar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function montar(el: React.ReactElement): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  await esperar();
  return div;
}
const ocupado = (div: Element) => [...div.querySelectorAll<HTMLElement>('[aria-busy="true"]')];
const clicar = (el: Element | null | undefined) => act(async () => void (el as HTMLElement).click());

// ---- Issues e PRs

const item = (repo: string, tipo: 'issue' | 'pr', numero: number, dias: number): ItemGh => ({ tipo, numero, titulo: `${tipo} ${numero}`, url: `https://github.com/${repo}/${tipo === 'pr' ? 'pull' : 'issues'}/${numero}`, criadoEm: '2026-11-01T00:00:00Z', dias, rascunho: false });
const repoIssues = (nomeCompleto: string, itens: ItemGh[]): RepoIssues => ({ nome: nomeCompleto.split('/')[1]!, nomeCompleto, dono: 'acme', pessoal: false, issues: itens.filter((i) => i.tipo === 'issue').length, prs: itens.filter((i) => i.tipo === 'pr').length, faixasIssues: [1, 0, 0, 0], faixasPrs: [1, 0, 0, 0], issueMaisAntiga: 40, prMaisAntigo: 20, itens, temCheckout: true });
const PAINEL: PainelIssues = {
  geradoEm: new Date().toISOString(),
  totais: { issues: 2, prs: 1, issues30: 1, prs30: 0, issueMaisAntiga: null, prMaisAntigo: null },
  repos: [repoIssues('acme/web', [item('acme/web', 'issue', 1, 40), item('acme/web', 'pr', 10, 20), item('acme/web', 'issue', 2, 3)])],
  erro: null,
};
const montarIssues = () => montar(<Issues quadro={null} aoVerRepo={() => {}} aoAbrirAssunto={() => {}} aoContar={() => {}} />);

test('Issues lendo: os cinco contadores com um bloco no lugar do número e a lista em linhas, sem o "Nada aberto"', async () => {
  rotas['GET /api/issues'] = () => ({ dados: PAINEL });
  fecharPortao();
  const div = await montarIssues();
  const [esq, ...outros] = ocupado(div);
  expect(outros).toEqual([]);
  expect(esq!.classList.contains('esq')).toBe(true);
  expect(esq!.textContent).toContain('Buscando no GitHub pelo gh…');
  const kpis = esq!.querySelectorAll('.iss-kpi');
  expect(kpis).toHaveLength(5);
  for (const k of kpis) expect(k.querySelector('.esq-linha')).toBeTruthy();
  expect(esq!.querySelectorAll('.iss-lista .esq-item').length).toBeGreaterThanOrEqual(3);
  // Nenhum contador clicável nem número zero, e nenhum estado vazio.
  expect(div.querySelector('[data-contador]')).toBeNull();
  expect(div.querySelector('.iss-vazio')).toBeNull();
  expect(div.textContent).not.toContain('Nada aberto');

  await abrirPortao();
  expect(ocupado(div)).toEqual([]);
  expect(div.querySelectorAll('[data-contador]')).toHaveLength(5);
  expect(div.querySelector('[data-contador="issues"] .iss-kn')?.textContent).toBe('2');
  expect(div.querySelectorAll('[data-lista] [data-item]')).toHaveLength(3);
});

test('Issues: o "Atualizar" com a lista à vista não volta ao esqueleto; e a falha da primeira leitura mostra o erro, sem esqueleto', async () => {
  rotas['GET /api/issues'] = () => ({ dados: PAINEL });
  const div = await montarIssues();
  expect(div.querySelectorAll('[data-contador]')).toHaveLength(5);
  fecharPortao();
  await clicar([...div.querySelectorAll('button')].find((b) => b.textContent === 'Atualizar'));
  expect([...div.querySelectorAll('button')].some((b) => b.textContent === 'Atualizando…')).toBe(true);
  expect(ocupado(div)).toEqual([]);
  expect(div.querySelectorAll('[data-contador]')).toHaveLength(5);
  await abrirPortao();

  rotas['GET /api/issues'] = () => ({ status: 500, dados: { erro: 'gh fora do ar' } });
  const outra = await montarIssues();
  await esperar(60);
  expect(ocupado(outra)).toEqual([]);
  expect(outra.querySelector('.caixa.ruim')?.textContent).toContain('O gh não respondeu');
});

// ---- Custos

const T0 = { entrada: 0, saida: 0, cacheLida: 0, cacheCriada: 0 };
const soma = (chave: string, rotulo: string, custoUsd: number | null, execucoes = 1): SomaDeCusto => ({ chave, rotulo, link: null, execucoes, custoUsd, semCusto: 0, tokens: T0, tempoMs: 60_000 });
const LIVRO: LivroDeCustos = {
  versao: 1,
  maquina: 'Notebook',
  geradoEm: ISO(AGORA),
  fuso: 'America/Sao_Paulo',
  fontes: [{ fonte: 'sessao', estado: 'lida', linhas: 1, origem: '/d/medidas' }],
  total: soma('total', 'Total', 2, 1),
  semana: { inicio: '2026-11-30', inicioAnterior: '2026-11-23', atual: soma('2026-11-30', 'Esta semana', 2), anterior: soma('2026-11-23', 'Semana anterior', 1), anteriorAteAgora: soma('2026-11-23', 'até', 1) },
  porIssue: [],
  porConta: [],
  porModelo: [],
  porPapelEModelo: [],
  porDia: [],
  porSemana: [],
  maisCaros: [],
  linhas: [],
  totalDeLinhas: 0,
};

test('Custos lendo: a faixa da semana com quatro blocos e as tabelas, sem o "Nenhuma execução"; a releitura não volta a ele', async () => {
  rotas['GET /api/custos'] = () => ({ dados: LIVRO });
  fecharPortao();
  const div = await montar(<Custos maquinas={[{ id: 'local', nome: 'Notebook' }]} visivel intervaloMs={60} />);
  const [esq, ...outros] = ocupado(div);
  expect(outros).toEqual([]);
  expect(esq!.textContent).toBe('Lendo os custos do Notebook…');
  const semana = esq!.querySelector('.cst-semana');
  expect(semana?.children).toHaveLength(4);
  for (const b of semana!.children) expect(b.querySelector('.esq-linha')).toBeTruthy();
  expect(esq!.querySelectorAll('.esq-tabela').length).toBeGreaterThanOrEqual(2);
  expect(div.textContent).not.toContain('Nenhuma execução');
  expect(div.querySelector('[data-semana]')).toBeNull();

  await abrirPortao();
  expect(ocupado(div)).toEqual([]);
  expect(div.querySelector('[data-semana]')).toBeTruthy();
  fecharPortao();
  await esperar(150);
  expect(ocupado(div)).toEqual([]);
  expect(div.querySelector('[data-semana]')).toBeTruthy();
});
