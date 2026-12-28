// @vitest-environment jsdom
// O carregamento visível nas telas do App: enquanto a primeira resposta não chega, o esqueleto (aria-busy) no lugar do
// conteúdo, nunca o estado vazio; quando chega, o conteúdo no mesmo lugar; a recarga não volta ao esqueleto. A versão da
// máquina e o App inteiro com o /api/quadro preso. DOM simulado e API de mentira, dados sintéticos.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, MaquinaInfo, Quadro as DadosQuadro, VersaoDoQuadro } from '../../compartilhado/tipos.ts';
import { App } from './App.tsx';
import { limparPedidos } from './paleta/pedidos.ts';
import { VersaoDaMaquina } from './saber/Versao.tsx';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });

/** O fetch de mentira: cada caminho tem uma resposta; `prender` segura as respostas até `soltar()`. */
let respostas: Record<string, () => unknown>;
let preso: Promise<void> | null;
let soltar: () => void;
const prender = () => {
  preso = new Promise<void>((r) => (soltar = r));
};
const montadas: (() => void)[] = [];
let largura = 1440;

beforeEach(() => {
  localStorage.clear();
  limparPedidos();
  history.replaceState(null, '', '/');
  preso = null;
  respostas = {};
  largura = 1440;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
  fingirFluxo();
  vi.stubGlobal('matchMedia', (q: string) => {
    const m = /max-width:\s*(\d+)px/.exec(q);
    return { matches: m ? largura <= Number(m[1]) : false, media: q, addEventListener() {}, removeEventListener() {} };
  });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (preso) await preso;
    if ((init?.method ?? 'GET') === 'POST') return json({ ok: true, simulado: true, mensagem: 'Simulação: nada foi feito.' });
    const r = respostas[url.split('?')[0]!];
    return r ? json(r()) : json({ erro: 'não há' }, 404);
  });
});

afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const esperar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function montar(el: ReactElement, ms = 30): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  await esperar(ms);
  return div;
}
async function irAoEndereco(hash: string): Promise<void> {
  await act(async () => {
    location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await esperar();
}

// ---------- A versão da máquina ----------

test('Versão: lendo, um esqueleto de uma linha (aria-busy); com a versão, a linha de verdade; a falha diz a falha', async () => {
  const v = { checkout: 'abcdef1234', data: null, branch: 'main', atras: 0, simular: true, reinicio: 'manual' } as unknown as VersaoDoQuadro;
  const props = { nome: 'Notebook', ligada: true, aoAtualizar: async () => {} };
  const lendo = await montar(<VersaoDaMaquina {...props} leitura={undefined} />);
  expect(lendo.querySelector('[aria-busy="true"]')?.textContent).toBe('Quadro: lendo a versão…');
  expect(lendo.querySelector('[aria-busy="true"] .esq-linha')).toBeTruthy();
  const lida = await montar(<VersaoDaMaquina {...props} leitura={{ v, erro: null, lendo: true }} />);
  expect(lida.querySelector('[aria-busy="true"]')).toBeNull();
  expect(lida.textContent).toContain('abcdef1');
  const falhou = await montar(<VersaoDaMaquina {...props} leitura={{ v: null, erro: 'caiu', lendo: false }} />);
  expect(falhou.querySelector('[aria-busy="true"]')).toBeNull();
  expect(falhou.textContent).toContain('sem resposta (caiu)');
});

// ---------- O App inteiro com o /api/quadro preso ----------

const MAQS: MaquinaInfo[] = [{ id: 'local', nome: 'Notebook', local: true, estado: 'ligada', vistoEm: null, host: null, motivo: null }];
const ASSUNTO = { id: 'a1', sessionId: 'a1', titulo: 'Arrumar o login', tituloEditado: false, objetivo: null, objetivoEm: null, estado: 'parada', processo: false, contaId: 'pessoal', contas: ['pessoal'], repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' }, cwd: '/r/loja', branch: 'feat/x', ehWorktree: true, maquina: 'Notebook', pai: null, filhas: [], pos: null, agora: '', primeiraData: '2026-12-01T10:00:00.000Z', ultimaData: '2026-12-02T10:00:00.000Z', mensagens: 3, entrypoint: null, origem: 'interativa', prs: { total: 0, mergeados: 0 }, artefatos: 0, antiga: false, quadro: false, aprovacoes: 0, cor: null } as unknown as Assunto;
const quadro = (mais: Partial<DadosQuadro> = {}): DadosQuadro =>
  ({
    geradoEm: '2026-12-04T12:00:00.000Z',
    simular: true,
    maquina: 'Notebook',
    contas: [],
    assuntos: [ASSUNTO],
    ocultos: { headless: 0, antigas: 0, arquivadas: 0 },
    fechados: 0,
    dias: 14,
    varredura: { total: 1, lidos: 1, concluida: true },
    maquinas: MAQS,
    ...mais,
  }) as unknown as DadosQuadro;

/** As telas que esperam o quadro para saber as máquinas: cada uma mostra o próprio esqueleto. */
const TELAS_QUE_ESPERAM = ['espera', 'maquinas', 'contas'];

test('o App, com o /api/quadro preso: o Mapa e cada tela com o esqueleto (aria-busy); quando chega, o conteúdo', async () => {
  respostas['/api/quadro'] = () => quadro();
  prender();
  const div = await montar(<App />, 80);
  // O Mapa só se refaz à vista (SoQuandoVisivel): vai até ele.
  await irAoEndereco('#/agora/assuntos?v=mapa');
  const mapa = div.querySelector('#vista-quadro [aria-busy="true"]');
  expect(mapa?.textContent).toContain('Abrindo o quadro…');
  expect(mapa?.querySelectorAll('.esq-cartao').length).toBeGreaterThanOrEqual(4);
  for (const t of TELAS_QUE_ESPERAM) expect(div.querySelector(`[data-tela-vista="${t}"] [aria-busy="true"]`), `o esqueleto de ${t}`).toBeTruthy();
  soltar();
  await esperar(120);
  expect(div.querySelector('#vista-quadro [aria-busy="true"], #vista-quadro .carga')).toBeNull();
  expect(div.querySelector('#vista-quadro')?.textContent).toContain('Arrumar o login');
  expect(div.querySelector('[data-tela-vista="maquinas"] [data-esq-tela]')).toBeNull();
  expect(div.querySelector('[data-tela-vista="contas"] [data-esq-tela]')).toBeNull();
});

test('o App, com o /api/quadro preso: a lista Por estado também', async () => {
  respostas['/api/quadro'] = () => quadro();
  prender();
  const div = await montar(<App />, 80);
  await irAoEndereco('#/agora/assuntos?v=lista');
  expect(div.querySelector('#vista-lista [aria-busy="true"] .esq-item')).toBeTruthy();
  soltar();
  await esperar(120);
  expect(div.querySelector('#vista-lista [aria-busy="true"]')).toBeNull();
});

test('o App, o servidor que não respondeu: a mensagem de erro, sem esqueleto que fica para sempre', async () => {
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('Failed to fetch');
  });
  const div = await montar(<App />, 120);
  await irAoEndereco('#/agora/assuntos?v=mapa');
  expect(div.querySelector('#vista-quadro .carga')?.textContent).toContain('O servidor do Quadro não respondeu');
  expect(div.querySelector('#vista-quadro [aria-busy="true"]')).toBeNull();
  for (const t of TELAS_QUE_ESPERAM) expect(div.querySelector(`[data-tela-vista="${t}"] [aria-busy="true"]`), `sem esqueleto em ${t}`).toBeNull();
});

test('o Mapa na primeira varredura, sem cartão ainda: esqueleto dos cartões; varredura pronta e tudo escondido pelos filtros: o vazio; sem assunto nenhum: o que fazer', async () => {
  respostas['/api/quadro'] = () => quadro({ assuntos: [], varredura: { total: 40, lidos: 3, concluida: false } });
  history.replaceState(null, '', '/#/agora/assuntos?v=mapa');
  const div = await montar(<App />, 80);
  expect(div.querySelector('.lendo')?.textContent).toContain('Lendo as sessões: 3 de 40');
  const esq = div.querySelector('#vista-quadro [aria-busy="true"]');
  expect(esq?.textContent).toContain('Lendo as sessões do Claude Code pela primeira vez');
  expect(esq?.querySelectorAll('.esq-cartao').length).toBeGreaterThanOrEqual(4);
  expect(div.querySelector('#vista-quadro .vazio')).toBeNull();

  respostas['/api/quadro'] = () => quadro({ assuntos: [], ocultos: { headless: 0, antigas: 3, arquivadas: 0 } });
  const outra = await montar(<App />, 80);
  expect(outra.querySelector('#vista-quadro [aria-busy="true"]')).toBeNull();
  expect(outra.querySelector('#vista-quadro .vazio')?.textContent).toContain('Nenhum assunto neste período');

  respostas['/api/quadro'] = () => quadro({ assuntos: [] });
  const primeira = await montar(<App />, 80);
  expect(primeira.querySelector('#vista-quadro [data-primeira-vez]')?.textContent).toContain('Comece por um assunto');
});
