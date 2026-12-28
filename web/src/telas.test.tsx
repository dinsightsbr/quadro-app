// @vitest-environment jsdom
// Testes de tela: montam os componentes de verdade num DOM simulado, com a API de mentira.
// Não substituem olhar a tela num navegador (o jsdom não calcula layout), mas pegam erro de
// renderização, texto errado e chamada errada à API.

import { ReactFlow, useReactFlow, type NodeProps, type ReactFlowInstance } from '@xyflow/react';
import { act, createRef, Profiler, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, AssuntoDetalhe, ContaComUso, Fio as DadosFio, PainelIssues, PlanoFechamento, Quadro as DadosQuadro, ResultadoAcao } from '../../compartilhado/tipos.ts';
import { App } from './App.tsx';
import { Issues } from './issues/Issues.tsx';
import { Painel } from './painel/Painel.tsx';
import { FiltrosDoQuadro } from './quadro/Filtros.tsx';
import { CartaoAssunto, NoRegiao, type NoCartao } from './quadro/nos.tsx';
import { ModoDeLonge, Quadro } from './quadro/Quadro.tsx';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const conta = (id: string, nome: string, cor: string, h5: number | null, semana: number | null): ContaComUso => ({
  id,
  nome,
  sigla: nome.slice(0, 2),
  cor,
  pasta: `/contas/${id}`,
  app: id === 'app',
  uso: h5 === null || semana === null ? null : { contaId: id, lidoEm: null, h5, semana, h5ZeraEm: null, semanaZeraEm: null, outras: [] },
});
const CONTAS = [conta('app', 'App do Claude', 'app', null, null), conta('A1', 'Trabalho', 'azul', 41, 64), conta('B2', 'Pessoal', 'pessoal', 88, 30)];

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
    cwd: '/r/loja/.claude/worktrees/login',
    branch: 'feat/login',
    maquina: 'Notebook',
    pai: null,
    filhas: [],
    pos: null,
    agora: 'Abri o PR #12.',
    primeiraData: '2026-11-20T10:00:00.000Z',
    ultimaData: '2026-11-25T10:00:00.000Z',
    mensagens: 7,
    origem: 'interativa',
    prs: { total: 2, mergeados: 1 },
    artefatos: 1,
    antiga: false,
    quadro: false,
    aprovacoes: 0,
    cor: null,
    ...extra,
  };
}
const PAI = assunto('pai', { titulo: 'Arrumar o login', objetivo: 'Login sem erro 500', objetivoEm: '2026-11-20T10:05:00.000Z', filhas: ['filha'] });
const FILHA = assunto('filha', { titulo: 'Testes do login', pai: 'pai', estado: 'trabalhando', contaId: 'A1', prs: { total: 0, mergeados: 0 } });
const QUADRO: DadosQuadro = {
  geradoEm: '2026-11-25T12:00:00.000Z',
  simular: true,
  maquina: 'Notebook',
  contas: CONTAS,
  assuntos: [PAI, FILHA, assunto('outro', { repo: { chave: 'acme/api', nome: 'api', dono: 'acme', raiz: '/r/api' } })],
  ocultos: { headless: 4, antigas: 9, arquivadas: 3 },
  fechados: 0,
  dias: 14,
  varredura: { total: 10, lidos: 10, concluida: true },
};
const DETALHE: AssuntoDetalhe = {
  assunto: PAI,
  raiz: PAI,
  familia: [PAI, FILHA],
  conta: CONTAS[0]!,
  outrasContas: [CONTAS[1]!, CONTAS[2]!],
  prs: [{ numero: 12, repo: 'acme/loja', url: 'https://github.com/acme/loja/pull/12', titulo: 'Arruma o login', situacao: 'mergeado', checks: 'passando', rotulo: 'mergeado', tom: 'feito', branch: 'feat/login', deFork: false, ponta: null, sessoes: ['pai'] }],
  prsCarregando: false,
  progresso: {
    etapas: [
      { id: 'objetivo', rotulo: 'Objetivo fixado', feito: true, detalhe: 'fixado' },
      { id: 'conversas', rotulo: 'Conversas paradas', feito: true, detalhe: 'nenhuma trabalhando' },
      { id: 'prs', rotulo: 'PRs resolvidos', feito: true, detalhe: '1 mergeado' },
      { id: 'worktrees', rotulo: 'Worktrees limpos', feito: true, detalhe: '1 limpo' },
    ],
    feitas: 4,
    total: 4,
    prontoParaFechar: true,
    pendencias: [],
  },
  worktrees: [{ caminho: '/r/loja/.claude/worktrees/login', alteracoes: 0, principal: false }],
  artefatos: [{ titulo: 'Relatório do login', url: 'https://claude.ai/artifact/x', em: null, sessionId: 'pai' }],
  capitulos: [{ indice: 0, titulo: 'Arrume o login', inicioEm: '2026-11-20T10:00:00.000Z', mensagens: 3, compactado: false, manual: false }],
  trocas: [],
  sessao: null,
  podeBifurcar: true,
  acoes: { abrirNoApp: true, emUso: false, motivoEmUso: null, podeRetomar: true, motivoRetomar: null },
};
const FIO: DadosFio = {
  capitulo: 0,
  haAnteriores: true,
  proximoAntes: 100,
  vivo: false,
  eventos: [
    { id: '100:0', pos: 100, em: '2026-11-20T10:00:00.000Z', k: 'u', txt: 'Arrume o login, por favor', origem: 'humano', cortado: false },
    { id: '200:0', pos: 200, em: null, k: 't', txt: 'Bash: Roda os testes', ferramenta: 'Bash' },
    { id: '300:0', pos: 300, em: null, k: 't', txt: 'Read: src/login.ts', ferramenta: 'Read' },
    { id: 'x:1', pos: 400, em: '2026-11-21T10:00:00.000Z', k: 'x', txt: 'Continuou na conta Trabalho', de: 'app', para: 'A1' },
    { id: '400:0', pos: 400, em: '2026-11-21T10:01:00.000Z', k: 'a', txt: 'Abri o PR #12.', cortado: false },
  ],
};
const PLANO: PlanoFechamento = {
  assuntoId: 'pai',
  assinatura: 'abc',
  simular: true,
  avisos: [],
  itens: [
    { tipo: 'worktree', alvo: '/r/loja/.claude/worktrees/login', repo: 'acme/loja', acao: 'remover', motivo: 'worktree limpo, sem processo dentro', comando: 'git -C /r/loja worktree remove /r/loja/.claude/worktrees/login' },
    { tipo: 'branch-local', alvo: 'feat/login', repo: 'acme/loja', acao: 'manter', motivo: 'não integrada em main: o git branch -d recusaria', comando: null },
  ],
};
const item = (tipo: 'issue' | 'pr', numero: number, dias: number) => ({ tipo, numero, titulo: `${tipo} ${numero}`, url: `https://github.com/x/${tipo}/${numero}`, criadoEm: '2026-08-01T00:00:00.000Z', dias, rascunho: false });
const ISSUES: PainelIssues = {
  geradoEm: '2026-11-25T11:58:00.000Z',
  erro: null,
  totais: { issues: 3, prs: 1, issues30: 1, prs30: 1, issueMaisAntiga: { ...item('issue', 1, 100), repo: 'acme/loja' }, prMaisAntigo: { ...item('pr', 10, 40), repo: 'acme/loja' } },
  repos: [
    { nome: 'loja', nomeCompleto: 'acme/loja', dono: 'acme', pessoal: false, issues: 2, prs: 1, faixasIssues: [1, 0, 0, 1], faixasPrs: [0, 0, 1, 0], issueMaisAntiga: 100, prMaisAntigo: 40, itens: [item('issue', 1, 100), item('pr', 10, 40), item('issue', 2, 3)], temCheckout: true },
    { nome: 'notas', nomeCompleto: 'dono/notas', dono: 'dono', pessoal: true, issues: 1, prs: 0, faixasIssues: [0, 1, 0, 0], faixasPrs: [0, 0, 0, 0], issueMaisAntiga: 8, prMaisAntigo: null, itens: [item('issue', 5, 8)], temCheckout: false },
  ],
};
const ACAO: ResultadoAcao = { ok: true, simulado: true, mensagem: 'Simulação: nada foi feito.', passos: ['passo 1'], comando: "cd '/r' && claude --resume x" };

/** O detalhe que a API de mentira devolve; cada teste pode trocar. */
let detalheAtual: AssuntoDetalhe = DETALHE;
let chamadas: { metodo: string; url: string; corpo: unknown; versao?: string | null }[] = [];
let erros: unknown[][] = [];
let fontes: { ouvintes: Map<string, (e: { data: string }) => void> }[] = [];

beforeEach(() => {
  detalheAtual = DETALHE;
  chamadas = [];
  erros = [];
  fontes = [];
  localStorage.clear();
  // Os detalhes do assunto nascem recolhidos; estes testes conferem o que ficou neles.
  localStorage.setItem('quadro.painel.detalhes', '1');
  // Os testes do App começam no Mapa (Agora › Assuntos).
  history.replaceState(null, '', '/#/agora/assuntos?v=mapa');
  vi.spyOn(console, 'error').mockImplementation((...args) => void erros.push(args));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
  fingirFluxo(class {
    ouvintes = new Map<string, (e: { data: string }) => void>();
    constructor() {
      fontes.push(this);
    }
    addEventListener(tipo: string, fn: (e: { data: string }) => void) {
      this.ouvintes.set(tipo, fn);
    }
    close() {}
  });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? 'GET';
    const versao = (init?.headers as Record<string, string> | undefined)?.['If-None-Match'] ?? null;
    chamadas.push({ metodo, url, corpo: init?.body ? JSON.parse(String(init.body)) : null, versao });
    // O quadro vem com a versão (ETag) dos filtros; quem manda a mesma versão recebe 304, sem corpo.
    if (url.startsWith('/api/quadro')) {
      const etag = `"v-${new URL(url, 'http://x').searchParams.get('headless')}"`;
      if (versao === etag) return new Response(null, { status: 304, headers: { ETag: etag } });
      return new Response(JSON.stringify(QUADRO), { status: 200, headers: { 'content-type': 'application/json', ETag: etag } });
    }
    const dados = url.startsWith('/api/quadro')
      ? QUADRO
      : url.endsWith('/fio?') || url.includes('/fio?')
        ? url.includes('antes=') ? { ...FIO, haAnteriores: false, proximoAntes: null, eventos: [{ id: '50:0', pos: 50, em: null, k: 'u', txt: 'Pedido mais antigo', origem: 'humano', cortado: false }] } : FIO
        : url.endsWith('/fechar/simular')
          ? PLANO
          : url.endsWith('/fechar/confirmar')
            ? { simulado: true, executado: true, arquivado: false, itens: PLANO.itens.map((i) => ({ ...i, resultado: i.acao === 'remover' ? 'simulado' : 'mantido' })) }
            : url.startsWith('/api/issues') && metodo === 'GET'
              ? ISSUES
              : metodo === 'POST'
                ? ACAO
                : detalheAtual;
    return new Response(JSON.stringify(dados), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});

const montadas: (() => void)[] = [];
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const esperar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function montar(el: ReactElement): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  await esperar();
  return div;
}
async function clicar(el: Element | null | undefined): Promise<void> {
  expect(el, 'elemento para clicar').toBeTruthy();
  await act(async () => void el!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await esperar();
}
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
const textos = (raiz: Element, seletor: string) => [...raiz.querySelectorAll(seletor)].map((e) => e.textContent?.trim());
const posts = () => chamadas.filter((c) => c.metodo === 'POST').map((c) => [c.url, c.corpo]);

test('App: topo, barra lateral sem os medidores das contas, a faixa de Assuntos com a busca e os filtros, e o aviso do servidor relê o quadro', async () => {
  const div = await montar(<App />);
  expect(div.querySelector('.mark')?.textContent).toContain('Quadro de assuntos');
  expect(div.querySelector('.selo')?.textContent).toBe('simulação');
  // Na barra lateral, só os números que existem: os 3 assuntos.
  expect(textos(div, '.nv-lado .nv-cnt')).toEqual(['3']);
  expect(textos(div, '.nv-vistas .count')).toEqual(['3']);
  // Os medidores das contas (5 h e semana) não ficam na barra: o caminho é o item "Contas e custos".
  expect(div.querySelector('.nv-lado .acc, .nv-contas')).toBeNull();
  expect(div.querySelector('.nv-lado [data-tela="contas"]')?.getAttribute('href')).toBe('#/maquinas/contas');
  // A busca do quadro está na faixa do topo (fechada: só a lupa), e nada mais flutua sobre o mapa.
  expect(div.querySelector('.nv-barra .tb input[type=search]')).toBeTruthy();
  expect(div.querySelector('.stage .tb')).toBeNull();
  // O número é o das sessões headless escondidas, não o das carregadas, e a dica diz isso.
  expect(botao(div, 'Headless')?.textContent).toBe('Headless · 4');
  expect(botao(div, 'Headless')?.title).toContain('4 sessões headless (-p e SDK) estão escondidas');
  expect(div.querySelector('.react-flow')).toBeTruthy();
  expect(chamadas.map((c) => c.url)).toContain('/api/quadro?headless=0&dias=14&arquivadas=0');
  // As conversas arquivadas no app do Claude ficam escondidas: o botão diz quantas são e a dica, o que são.
  const arquivadas = botao(div, 'Arquivadas')!;
  expect(arquivadas.textContent).toBe('Arquivadas · 3');
  expect(arquivadas.getAttribute('aria-pressed')).toBe('false');
  expect(arquivadas.title).toBe('3 conversas arquivadas no app do Claude estão escondidas. Clique para mostrar.');
  expect(arquivadas.previousElementSibling?.textContent).toBe('Headless · 4');

  // O aviso do servidor relê o quadro mandando a versão que a tela tem: sem mudança, o servidor responde 304.
  const leituras = () => chamadas.filter((c) => c.url.startsWith('/api/quadro'));
  const antes = leituras().length;
  act(() => fontes.at(-1)!.ouvintes.get('quadro')!({ data: '{}' }));
  await esperar(320);
  expect(leituras().length).toBe(antes + 1);
  expect(leituras().at(-1)!.versao).toBe('"v-0"');
  expect(botao(div, 'Headless')?.textContent).toBe('Headless · 4');

  // Com a página escondida, o aviso espera: a leitura sai uma vez só, quando a página volta.
  const escondida = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  act(() => fontes.at(-1)!.ouvintes.get('quadro')!({ data: '{}' }));
  act(() => fontes.at(-1)!.ouvintes.get('quadro')!({ data: '{}' }));
  await esperar(320);
  expect(leituras().length).toBe(antes + 1);
  escondida.mockReturnValue(false);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  await esperar(20);
  expect(leituras().length).toBe(antes + 2);
  escondida.mockRestore();

  await clicar(botao(div, 'Arquivadas'));
  expect(chamadas.at(-1)!.url).toBe('/api/quadro?headless=0&dias=14&arquivadas=1');
  expect(botao(div, 'Arquivadas')?.getAttribute('aria-pressed')).toBe('true');
  expect(botao(div, 'Arquivadas')?.title).toBe('Mostrando as conversas arquivadas no app do Claude. Clique para esconder.');
  expect(JSON.parse(localStorage.getItem('quadro-filtros')!)).toEqual({ headless: false, dias: 14, arquivadas: true });
  // Ligado, o botão não mostra número; a outra lista vem inteira (versão de outros filtros não vale).
  await clicar(botao(div, 'Headless'));
  expect(chamadas.at(-1)!.url).toBe('/api/quadro?headless=1&dias=14&arquivadas=1');
  expect(chamadas.at(-1)!.versao).toBeNull();
  expect(botao(div, 'Headless')?.textContent).toBe('Headless');
  await clicar(div.querySelector('.nv-lado [data-tela="issues"]'));
  // Espera você fica sempre montada (escondida): o título é o da tela à mostra.
  expect(div.querySelector('.nv-tela:not([hidden]) .nv-cab h1')?.textContent).toBe('Issues e PRs');
  expect(textos(div, '.nv-lado .nv-cnt')).toEqual(['3', '4']);
  expect(erros).toEqual([]);
});

test('App: cada item da barra lateral tem o nome da tela em data-tela, e cada vista de Assuntos o dela em data-aba', async () => {
  const div = await montar(<App />);
  const itens = [...div.querySelectorAll<HTMLElement>('.nv-lado [data-tela]')];
  expect(itens.map((b) => b.dataset.tela)).toEqual(['espera', 'assuntos', 'issues', 'maquinas', 'contas']);
  expect([...div.querySelectorAll<HTMLElement>('.nv-vistas [data-aba]')].map((b) => b.dataset.aba)).toEqual(['quadro', 'lista']);
  await clicar(div.querySelector('.nv-lado [data-tela="issues"]'));
  expect(div.querySelector('.nv-lado [data-tela="issues"]')!.getAttribute('aria-current')).toBe('page');
  // O título vem do cabeçalho da casca; a tela Issues e PRs não repete o dela (semCabecalho).
  expect(div.querySelector('.view:not([hidden]) .nv-cab-t h1')?.textContent).toBe('Issues e PRs');
  expect(div.querySelector('.view:not([hidden]) .iv h1')).toBeNull();
});

test('App: releitura que chega fora de ordem não deixa a tela com um quadro velho', async () => {
  // O servidor de mentira monta a resposta na hora do pedido (200, ou 304 se a tela mandou a versão de agora) e só a
  // entrega quando o teste solta: é a demora de um quadro grande. A versão muda com o número de ocultas.
  const anterior = globalThis.fetch;
  const servidor = { versao: '"v1"', ocultas: 4 };
  const presas: (() => void)[] = [];
  let prender = false;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.startsWith('/api/quadro')) return anterior(url, init);
    const versao = (init?.headers as Record<string, string> | undefined)?.['If-None-Match'] ?? null;
    chamadas.push({ metodo: 'GET', url, corpo: null, versao });
    const resposta =
      versao === servidor.versao
        ? new Response(null, { status: 304, headers: { ETag: servidor.versao } })
        : new Response(JSON.stringify({ ...QUADRO, ocultos: { headless: servidor.ocultas, antigas: 9 } }), { status: 200, headers: { 'content-type': 'application/json', ETag: servidor.versao } });
    if (!prender) return resposta;
    return new Promise<Response>((ok) => void presas.push(() => ok(resposta)));
  });
  const div = await montar(<App />);
  const ocultas = () => botao(div, 'Headless')?.textContent;
  const mudar = (versao: string, n: number) => Object.assign(servidor, { versao, ocultas: n });
  const aviso = async () => {
    act(() => fontes.at(-1)!.ouvintes.get('quadro')!({ data: '{}' }));
    await esperar(320);
  };
  const soltar = async (qual: 'primeira' | 'última') => {
    await act(async () => void (qual === 'primeira' ? presas.shift() : presas.pop())!());
    await esperar();
  };
  expect(ocultas()).toBe('Headless · 4');

  // R1 sai levando v1 com o servidor já em v2 (200, demorado). O servidor volta a v1 (a cor foi tirada) e R2 sai
  // ainda levando v1: 304. R1 chega antes e a tela vai a v2; o 304 de R2 é sobre v1, que já não está na tela: relê.
  prender = true;
  mudar('"v2"', 5);
  await aviso();
  mudar('"v1"', 4);
  await aviso();
  expect(presas).toHaveLength(2);
  prender = false;
  await soltar('primeira');
  expect(ocultas()).toBe('Headless · 5');
  await soltar('primeira');
  expect(ocultas()).toBe('Headless · 4');
  expect(chamadas.filter((c) => c.url.startsWith('/api/quadro')).at(-1)!.versao).toBe('"v2"');

  // Na outra ordem (o 304 de R2 antes do 200 de R1), a resposta mais velha não passa por cima da mais nova.
  prender = true;
  mudar('"v3"', 6);
  await aviso();
  mudar('"v1"', 4);
  await aviso();
  expect(presas).toHaveLength(2);
  prender = false;
  await soltar('última');
  await soltar('última');
  expect(ocultas()).toBe('Headless · 4');
  expect(erros).toEqual([]);
});

test('cartão de assunto, cartão de filha e área do repositório', async () => {
  const dados = (a: Assunto, filha: boolean) => ({ assunto: a, cor: 'var(--a-azul)', sigla: 'Tr', conta: 'Trabalho', filha, selecionado: !filha, apagado: false, alvo: false });
  const div = await montar(
    <div style={{ width: 900, height: 700 }}>
      <ReactFlow
        nodeTypes={{ assunto: CartaoAssunto, regiao: NoRegiao }}
        nodes={[
          { id: 'r', type: 'regiao', position: { x: 0, y: 0 }, width: 700, height: 400, data: { regiao: { chave: 'acme/loja', nome: 'loja', x: 0, y: 0, w: 700, h: 400, assuntos: 1, filhas: 1 } } },
          { id: 'pai', type: 'assunto', position: { x: 30, y: 58 }, width: 304, height: 252, data: dados(PAI, false) },
          { id: 'filha', type: 'assunto', position: { x: 400, y: 58 }, width: 252, height: 118, data: dados(FILHA, true) },
        ]}
      />
    </div>,
  );
  const pai = div.querySelector('.node.topic')!;
  expect(pai.className).toContain('sel');
  expect(pai.querySelector('.ntitle')?.textContent).toBe('Arrumar o login');
  expect(pai.querySelector('.ngoal p')?.textContent).toBe('Login sem erro 500');
  expect(pai.querySelector('.st')?.textContent).toBe('Parada');
  expect(pai.querySelector('.st')?.getAttribute('title')).toBe('Parada: a próxima mensagem retoma');
  expect(pai.querySelector('.nfoot')?.textContent).toContain('feat/login');
  expect(pai.querySelector('.nfoot')?.textContent).toContain('1 filha');
  expect(pai.querySelector('.nfoot')?.textContent).toContain('1/2');
  const filha = div.querySelector('.node.child')!;
  expect(filha.querySelector('.st.run')?.textContent).toBe('Trabalhando');
  expect(filha.querySelector('.ngoal')).toBeNull();
  expect(div.querySelector('.region .rl')?.textContent).toBe('loja1 assunto · 1 filha');
  expect(erros).toEqual([]);
});

test('o cartão da sessão esperando tarefa em segundo plano mostra a espera, não "Parada"', async () => {
  vi.useFakeTimers({ now: Date.parse('2026-12-03T22:40:00.000Z'), toFake: ['Date'] });
  try {
    const a = assunto('sp', {
      titulo: 'Avisos de estoque baixo',
      estado: 'trabalhando',
      quadro: true,
      agora: 'Esperando 1 tarefa em segundo plano: Vigia dos testes',
      segundoPlano: { n: 1, descricao: 'Vigia dos testes', desde: '2026-12-03T22:00:00.000Z' },
    });
    const div = await montar(
      <div style={{ width: 900, height: 700 }}>
        <ReactFlow nodeTypes={{ assunto: CartaoAssunto }} nodes={[{ id: 'sp', type: 'assunto', position: { x: 30, y: 58 }, width: 304, height: 252, data: { assunto: a, cor: 'var(--a-azul)', sigla: 'Tr', conta: 'Trabalho', filha: false, selecionado: false, apagado: false, alvo: false } }]} />
      </div>,
    );
    const cartao = div.querySelector('.node.topic')!;
    expect(cartao.querySelector('.st.fundo')?.textContent).toBe('Em segundo plano');
    expect(cartao.querySelector('.st.fundo')?.getAttribute('title')).toBe('Esperando 1 tarefa em segundo plano');
    expect(cartao.querySelector('.nnow')?.textContent).toBe('Vigia dos testes · há 40 min');
    expect(erros).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

test('App: o filtro das arquivadas é guardado como os outros, e o filtro salvo antes dele continua valendo', async () => {
  localStorage.setItem('quadro-filtros', JSON.stringify({ headless: true, dias: 30 }));
  const antigo = await montar(<App />);
  expect(chamadas.map((c) => c.url)).toContain('/api/quadro?headless=1&dias=30&arquivadas=0');
  expect(botao(antigo, 'Arquivadas')?.getAttribute('aria-pressed')).toBe('false');
  chamadas = [];
  localStorage.setItem('quadro-filtros', JSON.stringify({ headless: false, dias: 'todas', arquivadas: true }));
  const novo = await montar(<App />);
  expect(chamadas.map((c) => c.url)).toContain('/api/quadro?headless=0&dias=todas&arquivadas=1');
  expect(botao(novo, 'Arquivadas')?.getAttribute('aria-pressed')).toBe('true');
  expect(erros).toEqual([]);
});

test('sem conversa arquivada escondida, o botão não mostra contagem', async () => {
  const div = await montar(<FiltrosDoQuadro ocultos={{ ...QUADRO.ocultos, arquivadas: 0 }} filtros={{ headless: false, dias: 14, arquivadas: false }} aoFiltrar={() => {}} />);
  expect(botao(div, 'Arquivadas')?.textContent).toBe('Arquivadas');
  expect(botao(div, 'Arquivadas')?.title).toBe('Mostrar as conversas arquivadas no app do Claude');
  expect(erros).toEqual([]);
});

test('os filtros da faixa: rótulos curtos, a dica inteira, e cada um pede o quadro com o filtro trocado', async () => {
  const pedidos: unknown[] = [];
  const div = await montar(<FiltrosDoQuadro ocultos={{ headless: 1234, antigas: 9, arquivadas: 1 }} filtros={{ headless: false, dias: 14, arquivadas: false }} aoFiltrar={(f) => pedidos.push(f)} />);
  // O rótulo é curto (o número, sem "ocultas"); a dica continua dizendo o que é o número.
  expect(textos(div, 'button')).toEqual(['Headless · 1.234', 'Arquivadas · 1']);
  expect(botao(div, 'Headless')?.title).toBe('1.234 sessões headless (-p e SDK) estão escondidas e não são carregadas no quadro. Clique para mostrá-las.');
  expect(botao(div, 'Arquivadas')?.title).toBe('1 conversa arquivada no app do Claude está escondida. Clique para mostrar.');
  const periodo = div.querySelector<HTMLSelectElement>('select')!;
  expect(textos(periodo, 'option')).toEqual(['7 dias', '14 dias', '30 dias', '90 dias', 'Tudo']);
  expect(periodo.value).toBe('14');
  expect(periodo.getAttribute('aria-label')).toBe('Período: esconder assuntos sem atividade há mais tempo');
  expect(periodo.title).toBe('Período: últimos 14 dias. 9 assuntos antigos escondidos');
  await clicar(botao(div, 'Headless'));
  await clicar(botao(div, 'Arquivadas'));
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(periodo, 'todas');
    periodo.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(pedidos).toEqual([
    { headless: true, dias: 14, arquivadas: false },
    { headless: false, dias: 14, arquivadas: true },
    { headless: false, dias: 'todas', arquivadas: false },
  ]);
  expect(erros).toEqual([]);
});

test('cartão de conversa arquivada no app leva a marca "Arquivada"; os outros, não', async () => {
  const dados = (a: Assunto, filha: boolean) => ({ assunto: a, cor: 'var(--a-azul)', sigla: 'Tr', conta: 'Trabalho', filha, selecionado: false, apagado: false, alvo: false });
  const div = await montar(
    <div style={{ width: 1200, height: 700 }}>
      <ReactFlow
        nodeTypes={{ assunto: CartaoAssunto }}
        nodes={[
          { id: 'aberta', type: 'assunto', position: { x: 0, y: 0 }, width: 304, height: 252, data: dados({ ...PAI, id: 'aberta' }, false) },
          { id: 'arquivada', type: 'assunto', position: { x: 340, y: 0 }, width: 304, height: 252, data: dados({ ...PAI, id: 'arquivada', arquivada: true }, false) },
          { id: 'filha-arquivada', type: 'assunto', position: { x: 680, y: 0 }, width: 252, height: 118, data: dados({ ...FILHA, id: 'filha-arquivada', arquivada: true }, true) },
        ]}
      />
    </div>,
  );
  const [aberta, arquivada] = [...div.querySelectorAll('.node.topic')];
  expect(aberta!.querySelector('.narq')).toBeNull();
  expect(arquivada!.querySelector('.nh .narq')?.textContent).toBe('Arquivada');
  expect(arquivada!.querySelector('.narq')?.getAttribute('title')).toBe('Conversa arquivada no app do Claude');
  expect(div.querySelector('.node.child .nh .narq')?.textContent).toBe('Arquivada');
  expect(erros).toEqual([]);
});

test('o limite da conta no cartão: o chip com quando zera, só para ler (não sugere outra conta nem abre nada)', async () => {
  const limite = { rotulo: 'Conta 92%', texto: 'A Trabalho está em 92% da janela de 5 h, que zera às 17:00.' };
  const dados = (a: Assunto, aviso: typeof limite | null) => ({ assunto: a, cor: 'var(--a-azul)', sigla: 'Tr', conta: 'Trabalho', filha: false, selecionado: false, apagado: false, alvo: false, limite: aviso });
  const div = await montar(
    <div style={{ width: 900, height: 700 }}>
      <ReactFlow
        nodeTypes={{ assunto: CartaoAssunto }}
        nodes={[
          { id: 'sem', type: 'assunto', position: { x: 0, y: 0 }, width: 304, height: 252, data: dados({ ...PAI, id: 'sem' }, null) },
          { id: 'com', type: 'assunto', position: { x: 340, y: 0 }, width: 304, height: 252, data: dados({ ...PAI, id: 'com' }, limite) },
        ]}
      />
    </div>,
  );
  const [sem, com] = [...div.querySelectorAll('.node.topic')];
  expect(sem!.querySelector('.nteto')).toBeNull();
  const chip = com!.querySelector('.nh .nteto')!;
  expect([chip.tagName, chip.textContent, chip.getAttribute('title')]).toEqual(['SPAN', 'Conta 92%', limite.texto]);
  expect(erros).toEqual([]);
});

test('cartão da filha: a que só lê oferece "Promover a escrever"; a que escreve mostra a branch própria', async () => {
  const pedidos: string[] = [];
  const selecionados: string[] = [];
  const dados = (a: Assunto) => ({ assunto: a, cor: 'var(--a-azul)', sigla: 'Tr', conta: 'Trabalho', filha: true, selecionado: false, apagado: false, alvo: false, aoPromover: (id: string) => pedidos.push(id) });
  const div = await montar(
    <div style={{ width: 900, height: 700 }}>
      <ReactFlow
        nodeTypes={{ assunto: CartaoAssunto }}
        onNodeClick={(_e, n) => selecionados.push(n.id)}
        nodes={[
          { id: 'le', type: 'assunto', position: { x: 0, y: 0 }, width: 252, height: 132, data: dados({ ...FILHA, id: 'le', quadro: true, leitura: true }) },
          { id: 'escreve', type: 'assunto', position: { x: 300, y: 0 }, width: 252, height: 132, data: dados({ ...FILHA, id: 'escreve', quadro: true, branch: 'assunto/testes-do-login-1111' }) },
        ]}
      />
    </div>,
  );
  const [le, escreve] = [...div.querySelectorAll('.node.child')];
  expect(le!.querySelector('.nfoot')?.textContent).toContain('Só lê');
  // A filha de leitura está na branch do pai: o cartão não a mostra como se fosse dela.
  expect(le!.querySelector('.nfoot .nbr')).toBeNull();
  await clicar(botao(le!, 'Promover a escrever'));
  expect(pedidos).toEqual(['le']);
  expect(selecionados).toEqual([]);
  expect(escreve!.querySelector('.nfoot .nbr')?.textContent).toBe('assunto/testes-do-login-1111');
  expect(botao(escreve!, 'Promover')).toBeUndefined();
  expect(erros).toEqual([]);
});

test('cor do assunto no cartão: fundo na raiz, detalhe na filha e paleta que não abre o cartão', async () => {
  const aoColorir = vi.fn();
  const aoAbrir = vi.fn();
  const dados = (a: Assunto, filha: boolean) => ({ assunto: a, cor: 'var(--a-azul)', sigla: 'Tr', conta: 'Trabalho', filha, selecionado: false, apagado: false, alvo: false, aoColorir });
  const div = await montar(
    <div style={{ width: 900, height: 700 }}>
      <ReactFlow
        nodeTypes={{ assunto: CartaoAssunto, regiao: NoRegiao }}
        onNodeClick={aoAbrir}
        nodes={[
          { id: 'pai', type: 'assunto', position: { x: 30, y: 58 }, width: 304, height: 252, data: dados({ ...PAI, cor: 'verde' }, false) },
          { id: 'filha', type: 'assunto', position: { x: 400, y: 58 }, width: 252, height: 118, data: dados({ ...FILHA, cor: 'verde' }, true) },
          { id: 'outro', type: 'assunto', position: { x: 30, y: 400 }, width: 304, height: 252, data: dados(assunto('outro'), false) },
        ]}
      />
    </div>,
  );
  const [pai, outro] = [...div.querySelectorAll<HTMLElement>('.node.topic')] as [HTMLElement, HTMLElement];
  expect([pai.classList.contains('cor'), pai.style.getPropertyValue('--qbg')]).toEqual([true, 'var(--q-verde-bg)']);
  expect([outro.classList.contains('cor'), outro.style.getPropertyValue('--qbg')]).toEqual([false, '']);
  const filha = div.querySelector<HTMLElement>('.node.child')!;
  expect([filha.classList.contains('cor'), filha.style.getPropertyValue('--q')]).toEqual([true, 'var(--q-verde)']);
  expect(filha.querySelector('[aria-label="Cor do assunto"]')).toBeNull(); // a cor é escolhida na raiz

  await clicar(pai.querySelector('.ntitle'));
  expect(aoAbrir).toHaveBeenCalledTimes(1); // clique comum abre o cartão

  // O controle abre a paleta dentro do cartão; nem ele nem a paleta abrem ou arrastam o cartão.
  const controle = pai.querySelector<HTMLElement>('button[aria-label="Cor do assunto"]')!;
  expect(controle.className).toContain('nodrag');
  expect(pai.querySelector('[role=radiogroup]')).toBeNull();
  await clicar(controle);
  const opcoes = [...pai.querySelectorAll<HTMLElement>('[role=radiogroup] [role=radio]')];
  expect(opcoes.map((o) => o.getAttribute('aria-label'))).toEqual(['Sem cor', 'Vermelho', 'Laranja', 'Amarelo', 'Verde', 'Turquesa', 'Azul', 'Roxo', 'Rosa']);
  expect(opcoes.filter((o) => o.getAttribute('aria-checked') === 'true').map((o) => o.getAttribute('aria-label'))).toEqual(['Verde']);
  expect(pai.querySelector('[role=radiogroup]')!.closest('.nodrag')).toBeTruthy();
  await clicar(opcoes[6]);
  expect(aoColorir.mock.calls).toEqual([['pai', 'azul']]);
  expect(pai.querySelector('[role=radiogroup]')).toBeNull(); // escolher fecha a paleta

  await clicar(controle);
  await clicar(pai.querySelector('[role=radio][aria-label="Sem cor"]'));
  expect(aoColorir.mock.calls.at(-1)).toEqual(['pai', null]);

  // Esc e clique fora fecham a paleta sem escolher nada.
  await clicar(controle);
  await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(pai.querySelector('[role=radiogroup]')).toBeNull();
  await clicar(controle);
  await act(async () => void document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
  expect(pai.querySelector('[role=radiogroup]')).toBeNull();
  expect(aoColorir).toHaveBeenCalledTimes(2);
  expect(aoAbrir).toHaveBeenCalledTimes(1);
  expect(erros).toEqual([]);
});

test('paleta do cartão: fecha quando o quadro vai para longe, não segura o Esc e não reaparece de perto', async () => {
  let quadro!: ReactFlowInstance;
  const Pegar = () => {
    quadro = useReactFlow();
    return null;
  };
  // Pinça ou Ctrl + roda: o zoom muda sem nenhum clique, então o "clique fora" não fecha a paleta.
  const irPara = async (zoom: number) => {
    await act(async () => void (await quadro.setViewport({ x: 0, y: 0, zoom })));
    await esperar();
  };
  const div = await montar(
    <div style={{ width: 900, height: 700 }}>
      <ReactFlow
        nodeTypes={{ assunto: CartaoAssunto, regiao: NoRegiao }}
        minZoom={0.05}
        nodes={[{ id: 'pai', type: 'assunto', position: { x: 30, y: 58 }, width: 304, height: 252, data: { assunto: PAI, cor: 'var(--a-azul)', sigla: 'Tr', conta: 'Trabalho', filha: false, selecionado: false, apagado: false, alvo: false, aoColorir: vi.fn() } }]}
      >
        <Pegar />
      </ReactFlow>
    </div>,
  );
  const pai = div.querySelector<HTMLElement>('.node.topic')!;
  const controle = pai.querySelector<HTMLElement>('button[aria-label="Cor do assunto"]')!;
  await clicar(controle);
  expect(pai.querySelector('[role=radiogroup]')).toBeTruthy();

  const perto = pai.querySelectorAll('*').length;
  // Abaixo de 45% o cartão é o leve: só o estado e o título, sem o controle nem a paleta. Ela fecha junto, em vez
  // de ficar aberta sem ser vista.
  await irPara(0.3);
  expect(pai.querySelector('[role=radiogroup]')).toBeNull();
  expect(pai.querySelector('button[aria-label="Cor do assunto"]')).toBeNull();
  expect(pai.querySelector('.st')?.textContent).toBeTruthy();
  expect(pai.querySelector('.ntitle')?.textContent).toBe(PAI.titulo);
  expect(pai.querySelectorAll('.ngoal, .nnow, .nfoot, .av')).toHaveLength(0);
  // É o que deixa leve o quadro de longe com centenas de cartões: poucos elementos por cartão.
  expect(pai.querySelectorAll('*').length).toBeLessThanOrEqual(12);
  expect(perto).toBeGreaterThan(25);
  // Sem paleta aberta, o Esc chega a quem fecha o painel (um ouvinte comum na janela, como o do App).
  const teclas: string[] = [];
  const ouvir = (e: KeyboardEvent) => void teclas.push(e.key);
  window.addEventListener('keydown', ouvir);
  await act(async () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  window.removeEventListener('keydown', ouvir);
  expect(teclas).toEqual(['Escape']);

  await irPara(1);
  expect(pai.querySelector('[role=radiogroup]')).toBeNull();
  // De perto o cartão volta inteiro, com o controle fechado.
  expect(pai.querySelector('button[aria-label="Cor do assunto"]')?.getAttribute('aria-expanded')).toBe('false');
  expect(pai.querySelector('.ngoal')).toBeTruthy();
  expect(controle.isConnected).toBe(false);
  expect(erros).toEqual([]);
});

test('muito de longe: abaixo de 20% o palco ganha a classe, nos limites exatos e sem refazer os cartões', async () => {
  let quadro!: ReactFlowInstance;
  const Pegar = () => {
    quadro = useReactFlow();
    return null;
  };
  const irPara = async (zoom: number) => {
    await act(async () => void (await quadro.setViewport({ x: 0, y: 0, zoom })));
    await esperar();
  };
  // Conta as vezes em que o React refez um cartão de assunto (o Profiler só avisa quando algo dentro dele rodou).
  let refeitos = 0;
  const Contado = (p: NodeProps<NoCartao>) => (
    <Profiler id="cartao" onRender={() => void (refeitos += 1)}>
      <CartaoAssunto {...p} />
    </Profiler>
  );
  const palco = createRef<HTMLDivElement>();
  const dados = (a: Assunto, filha: boolean) => ({ assunto: a, cor: 'var(--a-azul)', sigla: 'Tr', conta: 'Trabalho', filha, selecionado: false, apagado: false, alvo: false });
  const div = await montar(
    <div className="stage" ref={palco} style={{ width: 900, height: 700 }}>
      <ReactFlow
        nodeTypes={{ assunto: Contado }}
        minZoom={0.05}
        nodes={[
          { id: 'pai', type: 'assunto', position: { x: 30, y: 58 }, width: 304, height: 252, data: dados(PAI, false) },
          { id: 'filha', type: 'assunto', position: { x: 400, y: 58 }, width: 252, height: 132, data: dados(FILHA, true) },
        ]}
      >
        <ModoDeLonge palco={palco} />
        <Pegar />
      </ReactFlow>
    </div>,
  );
  const classes = () => [palco.current!.classList.contains('longe'), palco.current!.classList.contains('muito-longe')];
  const dicas = () => [...div.querySelectorAll('.node')].map((n) => n.getAttribute('title'));
  expect(classes()).toEqual([false, false]);
  expect(dicas()).toEqual([null, null]); // de perto a dica é a do título, não a do cartão inteiro

  await irPara(0.3);
  expect(classes()).toEqual([true, false]);
  // De muito longe o título não é pintado: ele fica na dica do cartão inteiro.
  expect(dicas()).toEqual([PAI.titulo, FILHA.titulo]);
  const noLeve = refeitos; // cruzar os 45% refaz os cartões (o desenho leve); cruzar os 20% não refaz nada

  await irPara(0.19);
  expect(classes()).toEqual([true, true]);
  await irPara(0.05);
  expect(classes()).toEqual([true, true]);
  await irPara(0.2); // a 20% o título ainda aparece: o limite é abaixo disso
  expect(classes()).toEqual([true, false]);
  await irPara(0.1);
  expect(classes()).toEqual([true, true]);
  await irPara(0.44);
  expect(classes()).toEqual([true, false]);
  expect(refeitos).toBe(noLeve);

  // De volta para perto, o esmaecido troca a mistura de cores pela opacidade de uma vez: o palco fica sem transição
  // até a pintura seguinte. Sem isso, cruzar os 45% começava o fade de opacidade de todos os esmaecidos à vista.
  const semTransicao = () => palco.current!.classList.contains('sem-transicao');
  expect(semTransicao()).toBe(false);
  await act(async () => void (await quadro.setViewport({ x: 0, y: 0, zoom: 0.45 })));
  expect(classes()).toEqual([false, false]);
  expect(semTransicao()).toBe(true);
  await esperar(120);
  expect(semTransicao()).toBe(false);
  expect(refeitos).toBeGreaterThan(noLeve);
  expect(dicas()).toEqual([null, null]);
  // Ir para longe não precisa disso: lá o cartão não tem transição nenhuma.
  await act(async () => void (await quadro.setViewport({ x: 0, y: 0, zoom: 0.3 })));
  expect([classes(), semTransicao()]).toEqual([[true, false], false]);
  expect(erros).toEqual([]);
});

test('Quadro: a camada de andar (movendo) só entra de perto; de longe o quadro anda sem ela', async () => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(4000);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(3000);
  const div = await montar(<Quadro quadro={QUADRO} selecionado={null} aoSelecionar={() => {}} foco={null} avisar={() => {}} recarregar={() => {}} />);
  const palco = div.querySelector<HTMLElement>('.stage')!;
  const roda = (o: WheelEventInit) => act(async () => void div.querySelector('.react-flow__pane')!.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ...o })));
  // Rolar anda pelo quadro. O gesto termina 150 ms depois do último evento.
  const andar = async () => {
    await roda({ deltaY: 40 });
    await roda({ deltaY: 40 });
  };
  const zoom = () => Number(div.querySelector('.zl')!.textContent!.replace('%', '')) / 100;
  const movendo = () => palco.classList.contains('movendo');

  expect(zoom()).toBe(1);
  await andar();
  expect(movendo()).toBe(true);
  await esperar(250);
  expect(movendo()).toBe(false);

  // Ctrl + roda é a pinça: o quadro vai para longe (abaixo de 45%), onde a camada do quadro inteiro só atrapalha.
  for (let i = 0; i < 40 && zoom() >= 0.45; i += 1) await roda({ deltaY: 100, ctrlKey: true });
  await esperar(250);
  expect(zoom()).toBeLessThan(0.45);
  expect(palco.classList.contains('longe')).toBe(true);
  await andar();
  expect(movendo()).toBe(false);
  await esperar(250);

  // De volta para perto, a camada volta a valer.
  for (let i = 0; i < 40 && zoom() < 0.45; i += 1) await roda({ deltaY: -100, ctrlKey: true });
  await esperar(250);
  expect(palco.classList.contains('longe')).toBe(false);
  await andar();
  expect(movendo()).toBe(true);
  await esperar(250);
  expect(movendo()).toBe(false);
  expect(erros).toEqual([]);
});

/** Um grupo (a área de um repositório) como o quadro o monta: sem arraste, sem seleção e sem receber ponteiro. */
const noGrupo = (chave: string, nome: string, x: number, cor: Assunto['cor'], aoColorir: (chave: string, cor: Assunto['cor']) => void) => ({
  id: `regiao:${chave}`,
  type: 'regiao' as const,
  position: { x, y: 0 },
  width: 400,
  height: 300,
  draggable: false,
  selectable: false,
  style: { pointerEvents: 'none' as const },
  data: { regiao: { chave, nome, x, y: 0, w: 400, h: 300, assuntos: 1, filhas: 0 }, cor, aoColorir },
});
const ROTULOS_DA_PALETA = ['Sem cor', 'Vermelho', 'Laranja', 'Amarelo', 'Verde', 'Turquesa', 'Azul', 'Roxo', 'Rosa'];

test('cor do grupo: controle no cabeçalho, a mesma paleta do assunto, tom no fundo e o grupo sem receber ponteiro', async () => {
  const aoColorir = vi.fn();
  const aoAbrir = vi.fn();
  const div = await montar(
    <div style={{ width: 1000, height: 700 }}>
      <ReactFlow nodeTypes={{ assunto: CartaoAssunto, regiao: NoRegiao }} onNodeClick={aoAbrir} nodes={[noGrupo('acme/loja', 'loja', 0, 'verde', aoColorir), noGrupo('acme/api', 'api', 500, null, aoColorir)]} />
    </div>,
  );
  const [loja, api] = [...div.querySelectorAll<HTMLElement>('.region')] as [HTMLElement, HTMLElement];
  // O tom vai no grupo com cor, e só nele; o cabeçalho continua dizendo o nome e a contagem.
  expect([loja.classList.contains('cor'), loja.style.getPropertyValue('--q')]).toEqual([true, 'var(--q-verde)']);
  expect([api.classList.contains('cor'), api.style.getPropertyValue('--q')]).toEqual([false, '']);
  expect(textos(div, '.region .rl')).toEqual(['loja1 assunto', 'api1 assunto']);

  // O grupo não recebe ponteiro (o fundo continua arrastando o quadro); só o controle e a paleta recebem.
  expect(api.closest<HTMLElement>('.react-flow__node')!.style.pointerEvents).toBe('none');
  const controle = api.querySelector<HTMLElement>('.rl button[aria-label="Cor do grupo"]')!;
  expect(controle.className.split(' ')).toEqual(expect.arrayContaining(['corbtn', 'nodrag', 'nopan']));
  expect(div.querySelector('[role=radiogroup]')).toBeNull();
  await clicar(controle);
  expect(controle.getAttribute('aria-expanded')).toBe('true');
  expect(loja.querySelector('[role=radiogroup]')).toBeNull(); // só a do grupo clicado
  const paleta = api.querySelector<HTMLElement>('[role=radiogroup][aria-label="Cor do grupo"]')!;
  expect(paleta.closest('.rl')).toBeNull(); // fora do rótulo, que corta o que passa dele
  expect(paleta.closest('.gpal')!.className.split(' ')).toEqual(expect.arrayContaining(['nodrag', 'nopan']));
  const opcoes = [...paleta.querySelectorAll<HTMLElement>('[role=radio]')];
  expect(opcoes.map((o) => o.getAttribute('aria-label'))).toEqual(ROTULOS_DA_PALETA);
  expect(opcoes.filter((o) => o.getAttribute('aria-checked') === 'true').map((o) => o.getAttribute('aria-label'))).toEqual(['Sem cor']);
  await clicar(opcoes[6]);
  expect(aoColorir.mock.calls).toEqual([['acme/api', 'azul']]);
  expect(div.querySelector('[role=radiogroup]')).toBeNull(); // escolher fecha a paleta

  // No grupo com cor a paleta marca a cor dele; "Sem cor" tira, e escolher a mesma não pede nada.
  const daLoja = loja.querySelector<HTMLElement>('button[aria-label="Cor do grupo"]')!;
  await clicar(daLoja);
  expect([...loja.querySelectorAll('[role=radio][aria-checked="true"]')].map((o) => o.getAttribute('aria-label'))).toEqual(['Verde']);
  await clicar(loja.querySelector('[role=radio][aria-label="Verde"]'));
  expect(aoColorir).toHaveBeenCalledTimes(1);
  await clicar(daLoja);
  await clicar(loja.querySelector('[role=radio][aria-label="Sem cor"]'));
  expect(aoColorir.mock.calls.at(-1)).toEqual(['acme/loja', null]);

  // Esc e clique fora fecham a paleta sem escolher nada; o segundo clique no controle também.
  await clicar(daLoja);
  await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(div.querySelector('[role=radiogroup]')).toBeNull();
  await clicar(daLoja);
  await act(async () => void document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
  expect(div.querySelector('[role=radiogroup]')).toBeNull();
  await clicar(daLoja);
  await clicar(daLoja);
  expect(div.querySelector('[role=radiogroup]')).toBeNull();
  expect(aoColorir).toHaveBeenCalledTimes(2);
  expect(aoAbrir).not.toHaveBeenCalled(); // nada disso é clique num cartão
  expect(erros).toEqual([]);
});

test('paleta do grupo: fecha quando o quadro vai para longe, onde o controle some, e não reaparece de perto', async () => {
  let quadro!: ReactFlowInstance;
  const Pegar = () => {
    quadro = useReactFlow();
    return null;
  };
  const irPara = async (zoom: number) => {
    await act(async () => void (await quadro.setViewport({ x: 0, y: 0, zoom })));
    await esperar();
  };
  const div = await montar(
    <div style={{ width: 900, height: 700 }}>
      <ReactFlow nodeTypes={{ assunto: CartaoAssunto, regiao: NoRegiao }} minZoom={0.05} nodes={[noGrupo('acme/loja', 'loja', 0, 'verde', vi.fn())]}>
        <Pegar />
      </ReactFlow>
    </div>,
  );
  const grupo = div.querySelector<HTMLElement>('.region')!;
  const controle = grupo.querySelector<HTMLElement>('button[aria-label="Cor do grupo"]')!;
  await clicar(controle);
  expect(grupo.querySelector('[role=radiogroup]')).toBeTruthy();
  await irPara(0.3);
  expect(grupo.querySelector('[role=radiogroup]')).toBeNull();
  expect(controle.getAttribute('aria-expanded')).toBe('false');
  expect(grupo.classList.contains('cor')).toBe(true); // de longe o tom continua
  // Sem paleta aberta, o Esc chega a quem fecha o painel.
  const teclas: string[] = [];
  const ouvir = (e: KeyboardEvent) => void teclas.push(e.key);
  window.addEventListener('keydown', ouvir);
  await act(async () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  window.removeEventListener('keydown', ouvir);
  expect(teclas).toEqual(['Escape']);
  await irPara(1);
  expect(grupo.querySelector('[role=radiogroup]')).toBeNull();
  expect(erros).toEqual([]);
});

test('Quadro: a cor do grupo vem do servidor, vai no minimapa e a escolha é gravada pela chave do repositório', async () => {
  // O jsdom não mede nada: sem tamanho, o React Flow não monta os nós (só os que estão à vista).
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(4000);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(3000);
  const recarregar = vi.fn();
  const quadro: DadosQuadro = { ...QUADRO, coresDosGrupos: { 'acme/loja': 'rosa', 'acme/nao-esta-no-quadro': 'azul' } };
  const div = await montar(<Quadro quadro={quadro} selecionado={null} aoSelecionar={() => {}} foco={null} avisar={() => {}} recarregar={recarregar} />);
  const grupo = (chave: string) => div.querySelector<HTMLElement>(`.react-flow__node[data-id="regiao:${chave}"]`)!;
  expect([grupo('acme/loja').querySelector('.region')!.className, grupo('acme/loja').querySelector<HTMLElement>('.region')!.style.getPropertyValue('--q')]).toEqual(['region cor', 'var(--q-rosa)']);
  expect(grupo('acme/api').querySelector('.region')!.className).toBe('region');
  // O grupo continua sem receber ponteiro: arrastar o fundo dele anda o quadro, e dois cliques criam assunto.
  for (const chave of ['acme/loja', 'acme/api']) expect([chave, grupo(chave).style.pointerEvents]).toEqual([chave, 'none']);
  // Minimapa: o retângulo do grupo com cor leva o tom; o do grupo sem cor continua como era.
  const noMapa = [...div.querySelectorAll<SVGElement>('.react-flow__minimap-node.mr')].map((r) => [r.getAttribute('class')!.includes(' cor'), r.style.fill]);
  expect(noMapa.sort()).toEqual([[false, 'transparent'], [true, 'var(--q-rosa)']]);

  await clicar(grupo('acme/api').querySelector('button[aria-label="Cor do grupo"]'));
  await clicar(grupo('acme/api').querySelector('[role=radio][aria-label="Turquesa"]'));
  await clicar(grupo('acme/loja').querySelector('button[aria-label="Cor do grupo"]'));
  await clicar(grupo('acme/loja').querySelector('[role=radio][aria-label="Sem cor"]'));
  expect(posts()).toEqual([
    ['/api/regioes/cor', { chave: 'acme/api', cor: 'turquesa' }],
    ['/api/regioes/cor', { chave: 'acme/loja', cor: null }],
  ]);
  expect(recarregar).toHaveBeenCalledTimes(2);
  expect(erros).toEqual([]);
});

test('Painel: a cor é escolhida na paleta e vale para o assunto raiz', async () => {
  detalheAtual = { ...DETALHE, assunto: { ...FILHA, cor: 'rosa' }, raiz: { ...PAI, cor: 'rosa' } };
  const recarregar = vi.fn();
  const div = await montar(<Painel id="filha" versao={1} simular aoSelecionar={vi.fn()} avisar={vi.fn()} avisarAcao={vi.fn()} recarregar={recarregar} />);
  // A paleta abre pela bolinha "Cor no quadro" e fecha ao escolher.
  const paleta = async () => {
    await clicar(div.querySelector('.goalbox button[aria-label="Cor no quadro"]'));
    return div.querySelector('.goalbox [role=radiogroup][aria-label="Cor do assunto"]')!;
  };
  const grupo = await paleta();
  expect(div.querySelector('.goalbox button[aria-label="Cor no quadro"]')?.getAttribute('title')).toContain('(do assunto raiz)');
  expect([...grupo.querySelectorAll('[aria-checked="true"]')].map((o) => o.getAttribute('aria-label'))).toEqual(['Rosa']);
  await clicar(grupo.querySelector('[aria-label="Amarelo"]'));
  await clicar((await paleta()).querySelector('[aria-label="Sem cor"]'));
  expect(posts().filter(([url]) => String(url).endsWith('/cor'))).toEqual([
    ['/api/assuntos/pai/cor', { cor: 'amarelo' }],
    ['/api/assuntos/pai/cor', { cor: null }],
  ]);
  expect(recarregar).toHaveBeenCalledTimes(2);
  expect(erros).toEqual([]);
});

test('Painel: objetivo, conta e uso, família, PRs e progresso, artefatos, fio e ações', async () => {
  const aoSelecionar = vi.fn();
  const avisarAcao = vi.fn();
  const div = await montar(<Painel id="pai" versao={1} simular aoSelecionar={aoSelecionar} avisar={vi.fn()} avisarAcao={avisarAcao} recarregar={vi.fn()} />);
  expect(div.querySelector('.crumb')?.textContent).toBe('lojaArrumar o login');
  expect(div.querySelector('.gtxt')?.textContent).toBe('Login sem erro 500');
  expect(div.querySelector('.goalbox .gl')?.textContent).toContain('fixado em 20/11');
  expect(div.querySelector('.accx b')?.textContent).toBe('App do Claude');
  expect(textos(div, '.fam .fc')).toEqual(['Principal', 'Testes do login']);
  expect(div.querySelector('.bloco .bh')?.textContent).toContain('1 PR · 1 mergeado');
  expect(div.querySelector('.pronto')?.textContent).toBe('Pronto para fechar');
  // As etapas e as pastas ficam recolhidas: o que sobra de altura é do fio da conversa.
  expect(div.querySelector('.etapas')).toBeNull();
  await clicar(div.querySelector('.bloco .bh'));
  expect(textos(div, '.etapa.feita span')).toHaveLength(4);
  expect(div.querySelector('.wts')?.textContent).toContain('worktree, limpo');
  expect(div.querySelector('.pr a')?.getAttribute('href')).toBe('https://github.com/acme/loja/pull/12');
  expect(div.querySelector('.pr .pill.feito')?.textContent).toBe('mergeado');
  expect(div.querySelector('.art')?.textContent).toBe('Relatório do login');

  // Fio: pedido, ações agrupadas, troca de conta e resposta; as anteriores estão recolhidas.
  expect(textos(div, '.thread .ev').length).toBe(5);
  expect(div.querySelector('.ev.k-u .bub')?.textContent).toBe('Arrume o login, por favor');
  expect(div.querySelector('.grupo')?.textContent).toBe('2 ações: Bash, Read');
  expect(div.querySelector('.swap')?.textContent).toContain('Continuou na conta Trabalho');
  await clicar(div.querySelector('.grupo'));
  expect(textos(div, '.acoesg .tool')).toEqual(['Bash: Roda os testes', 'Read: src/login.ts']);
  await clicar(botao(div, 'Mostrar anteriores'));
  expect(div.querySelector('.ev.k-u .bub')?.textContent).toBe('Pedido mais antigo');
  expect(botao(div, 'Mostrar anteriores')).toBeUndefined();

  // Continuar em outra conta: a lista das outras, sem sugerir nenhuma, com confirmação.
  await clicar(botao(div, 'Continuar em outra conta'));
  expect(textos(div, '.accopt b')).toEqual(['Trabalho', 'Pessoal']);
  expect(textos(div, '.accopt em')).toEqual([]);
  await clicar(div.querySelector('.accopt'));
  expect(div.querySelector('.accconf')?.textContent).toContain('Copiar a conversa para Trabalho');
  await clicar(botao(div.querySelector('.accconf')!, 'Continuar'));
  expect(posts()).toEqual([['/api/assuntos/pai/continuar', { contaId: 'A1' }]]);
  expect(avisarAcao).toHaveBeenCalledWith(ACAO);

  // O rodapé não tem "Abrir no terminal": a conversa aberta por fora (sem a aba Terminal) continua pelo cabeçalho, com
  // os botões e as rotas de sempre.
  const continuar = div.querySelector('.ph.cab [role="group"][aria-label="Continuar a conversa"]')!;
  expect(textos(continuar, 'button')).toEqual(['Abrir no terminal', 'Abrir no app do Claude']);
  expect(botao(div.querySelector('.acoes')!, 'Abrir no terminal')).toBeUndefined();
  expect(div.querySelector('.ph.cab [role="tablist"]')).toBeNull();
  await clicar(botao(continuar, 'Abrir no terminal'));
  await clicar(botao(continuar, 'Abrir no app do Claude'));
  expect(posts().slice(1).map((p) => p[0])).toEqual(['/api/assuntos/pai/abrir-terminal', '/api/assuntos/pai/abrir-app']);
  await clicar(botao(div, 'Testes do login'));
  expect(aoSelecionar).toHaveBeenCalledWith('filha');

  // Fechar assunto: primeiro a simulação, item a item; só age depois de confirmar.
  // O rodapé numa linha: o botão diz "Fechar", com o nome inteiro na dica e para o leitor de tela.
  const acoes = div.querySelector('.acoes')!;
  expect(textos(acoes, '[role="group"][aria-label="A partir deste assunto"] button')).toEqual(['Nova filha', 'Terminal']);
  const fechar = acoes.querySelector<HTMLButtonElement>('button[aria-label="Fechar assunto"]')!;
  expect(fechar.textContent).toBe('Fechar');
  expect(fechar.title).toContain('Fechar assunto');
  expect(fechar.className).toContain('ok');
  await clicar(fechar);
  expect(div.querySelector('.fechar h3')?.textContent).toContain('Fechar assunto');
  expect(textos(div, '.pitem .pill')).toEqual(['sai', 'fica']);
  expect(div.querySelector('.pitem.sai code')?.textContent).toContain('worktree remove');
  expect(posts().some((p) => p[0] === '/api/assuntos/pai/fechar/confirmar')).toBe(false);
  await clicar(botao(div, 'Confirmar: remover 1 item e fechar'));
  expect(posts().at(-1)).toEqual(['/api/assuntos/pai/fechar/confirmar', { assinatura: 'abc' }]);
  expect(textos(div, '.pitem .pill')).toEqual(['sairia (simulação)', 'ficou']);
  expect(div.querySelector('.fechar')?.textContent).toContain('O assunto continua no quadro.');
  expect(erros).toEqual([]);
});

test('Painel de assunto de outra máquina: "Abrir no terminal" e "Continuar em outra conta" pedem a janela a este servidor (por ssh), e "Abrir no app do Claude" fica escondido', async () => {
  // O detalhe vem da outra máquina, com os ids de lá. Mesmo que ela ofereça o app (um Quadro antigo), aqui não aparece.
  detalheAtual = { ...DETALHE, assunto: { ...PAI, maquina: 'Servidor' }, raiz: { ...PAI, maquina: 'Servidor' }, acoes: { ...DETALHE.acoes, abrirNoApp: true } };
  const avisarAcao = vi.fn();
  const div = await montar(<Painel id="servidor:pai" versao={1} simular={false} aoSelecionar={vi.fn()} avisar={vi.fn()} avisarAcao={avisarAcao} recarregar={vi.fn()} />);
  expect(chamadas.map((c) => c.url)).toContain('/api/m/servidor/assuntos/pai');
  expect(botao(div, 'Abrir no app do Claude')).toBeUndefined();
  const terminal = botao(div, 'Abrir no terminal')!;
  expect(terminal.disabled).toBe(false);
  expect(terminal.title).toMatch(/desta máquina[\s\S]*ssh[\s\S]*Servidor/);
  await clicar(terminal);
  // Quem abre a janela é esta máquina: o pedido vai para a rota local, e não pelo repasse para a outra.
  expect(posts()).toEqual([['/api/maquinas/servidor/assuntos/pai/abrir-terminal', {}]]);
  expect(avisarAcao).toHaveBeenCalledWith(ACAO);

  await clicar(botao(div, 'Continuar em outra conta'));
  await clicar(div.querySelector('.accopt'));
  expect(div.querySelector('.accconf')?.textContent).toMatch(/Copiar a conversa para Trabalho, na máquina Servidor, e abrir o Terminal daqui nela, por ssh/);
  await clicar(botao(div.querySelector('.accconf')!, 'Continuar'));
  expect(posts().at(-1)).toEqual(['/api/maquinas/servidor/assuntos/pai/continuar', { contaId: 'A1' }]);
  expect(div.querySelector('.acoes small')?.textContent).toMatch(/por ssh na máquina Servidor/);
  expect(erros).toEqual([]);
});

test('Painel: o "Mais" do rodapé abre e fecha o grupo "A partir deste assunto" (é o que aparece numa janela estreita)', async () => {
  const div = await montar(<Painel id="pai" versao={1} simular={false} aoSelecionar={vi.fn()} avisar={vi.fn()} avisarAcao={vi.fn()} recarregar={vi.fn()} />);
  const acoes = div.querySelector('.acoes')!;
  const mais = botao(acoes, 'Mais')!;
  const grupo = acoes.querySelector('[role="group"][aria-label="A partir deste assunto"]')!;
  // O botão vem antes do grupo que ele abre, e fora dele.
  expect(mais.closest('[role="group"]')).toBeNull();
  expect(mais.nextElementSibling).toBe(grupo);
  expect(mais.getAttribute('aria-controls')).toBe(grupo.id);
  expect(mais.getAttribute('aria-expanded')).toBe('false');
  expect(acoes.classList.contains('mais-aberto')).toBe(false);
  await clicar(mais);
  expect(mais.getAttribute('aria-expanded')).toBe('true');
  expect(acoes.classList.contains('mais-aberto')).toBe(true);
  await clicar(mais);
  expect(mais.getAttribute('aria-expanded')).toBe('false');
  expect(acoes.classList.contains('mais-aberto')).toBe(false);
  // Esc num botão do menu fecha o "Mais" (só ele: não chega à janela, que fecharia o painel) e devolve o foco.
  await clicar(mais);
  const naJanela = vi.fn();
  window.addEventListener('keydown', naJanela);
  const nova = botao(grupo, 'Nova filha')!;
  nova.focus();
  await act(async () => {
    nova.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  window.removeEventListener('keydown', naJanela);
  expect(mais.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(mais);
  expect(naJanela).not.toHaveBeenCalled();
  // Escolher uma ação do menu fecha o menu.
  await clicar(mais);
  await clicar(botao(grupo, 'Nova filha'));
  expect(mais.getAttribute('aria-expanded')).toBe('false');
  // Sem CSS (o jsdom), os botões do grupo continuam no DOM: no desenho largo eles ficam sempre à vista.
  expect(botao(grupo, 'Nova filha')).toBeDefined();
  expect(erros).toEqual([]);
});

test('Painel numa máquina sem Terminal (Linux): os textos dizem que o comando aparece para copiar, e as rotas são as de sempre', async () => {
  const div = await montar(<Painel id="pai" versao={1} simular={false} semTerminal aoSelecionar={vi.fn()} avisar={vi.fn()} avisarAcao={vi.fn()} recarregar={vi.fn()} />);
  expect(botao(div, 'Abrir no terminal')!.title).toMatch(/mostra o comando/i);
  await clicar(botao(div, 'Continuar em outra conta'));
  await clicar(div.querySelector('.accopt'));
  const confirmacao = div.querySelector('.accconf')!.textContent!;
  expect(confirmacao).toMatch(/Copiar a conversa para Trabalho e mostrar o comando para retomar lá/);
  expect(confirmacao).not.toMatch(/abrir o Terminal/);
  await clicar(botao(div.querySelector('.accconf')!, 'Continuar'));
  await clicar(botao(div, 'Abrir no terminal'));
  expect(posts()).toEqual([['/api/assuntos/pai/continuar', { contaId: 'A1' }], ['/api/assuntos/pai/abrir-terminal', {}]]);
  expect(div.querySelector('.acoes small')?.textContent).toMatch(/comando para copiar/);
  expect(erros).toEqual([]);
});

test('Painel: fixar o objetivo e editar o título', async () => {
  const div = await montar(<Painel id="pai" versao={1} simular={false} aoSelecionar={vi.fn()} avisar={vi.fn()} avisarAcao={vi.fn()} recarregar={vi.fn()} />);
  await clicar(div.querySelector('[aria-label="Editar o objetivo"]'));
  const area = div.querySelector('textarea')!;
  expect(area.value).toBe('Login sem erro 500');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, 'Login e logout sem erro');
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await clicar(botao(div, 'Fixar objetivo'));
  expect(posts()).toEqual([['/api/assuntos/pai/objetivo', { objetivo: 'Login e logout sem erro' }]]);
  await clicar(div.querySelector('[aria-label="Editar o título"]'));
  expect(div.querySelector('input.tin')).toBeTruthy();
  expect(erros).toEqual([]);
});

test('Painel sem objetivo: uma linha só, e o campo abre ao pedir', async () => {
  const semObjetivo = { ...PAI, objetivo: null, objetivoEm: null };
  detalheAtual = { ...DETALHE, assunto: semObjetivo, raiz: semObjetivo };
  const div = await montar(<Painel id="pai" versao={1} simular={false} aoSelecionar={vi.fn()} avisar={vi.fn()} avisarAcao={vi.fn()} recarregar={vi.fn()} />);
  expect(div.querySelector('.goalbox textarea')).toBeNull(); // sem objetivo, o topo do painel não gasta a altura de um campo de texto
  expect(div.querySelector('.goalbox .gvazio')?.textContent).toContain('Sem objetivo fixado');
  await clicar(botao(div, 'Fixar um objetivo'));
  const area = div.querySelector<HTMLTextAreaElement>('.goalbox textarea')!;
  expect(area).toBeTruthy();
  await clicar(botao(div.querySelector('.goalbox')!, 'Cancelar'));
  expect(div.querySelector('.goalbox textarea')).toBeNull();
  await clicar(botao(div, 'Fixar um objetivo'));
  const campo = div.querySelector<HTMLTextAreaElement>('.goalbox textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(campo, 'Login sem erro 500');
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await clicar(botao(div, 'Fixar objetivo'));
  expect(posts()).toEqual([['/api/assuntos/pai/objetivo', { objetivo: 'Login sem erro 500' }]]);
  expect(erros).toEqual([]);
});

test('Painel com muitos PRs: resumo por status, só os abertos ou pendentes e "ver todos"', async () => {
  const pr = (numero: number, situacao: 'mergeado' | 'aberto' | 'fechado') => ({
    ...DETALHE.prs[0]!,
    numero,
    url: `https://github.com/acme/loja/pull/${numero}`,
    titulo: `PR ${numero}`,
    situacao,
    rotulo: situacao,
    tom: situacao === 'mergeado' ? ('feito' as const) : ('neutro' as const),
  });
  detalheAtual = { ...DETALHE, prs: [...Array.from({ length: 74 }, (_, i) => pr(i + 1, 'mergeado')), pr(75, 'aberto'), pr(76, 'aberto'), pr(77, 'fechado')] };
  const div = await montar(<Painel id="pai" versao={1} simular aoSelecionar={vi.fn()} avisar={vi.fn()} avisarAcao={vi.fn()} recarregar={vi.fn()} />);
  expect(div.querySelector('.bloco .bh')?.textContent).toContain('77 PRs · 74 mergeados');
  expect(textos(div, '.prsum .pill')).toEqual(['2 abertos', '74 mergeados', '1 fechado']);
  expect(textos(div, '.pr .mono')).toEqual(['#75', '#76']);
  // O "ver todos" fica na linha do resumo, sem gastar outra linha do painel.
  expect(div.querySelector('.prsum .vertodos')?.textContent).toBe('Ver todos os 77 PRs');
  expect(div.querySelector('.bloco .sub')).toBeNull();
  await clicar(botao(div, 'Ver todos os 77 PRs'));
  expect(div.querySelectorAll('.pr')).toHaveLength(77);
  await clicar(botao(div, 'Ver só os abertos ou pendentes'));
  expect(div.querySelectorAll('.pr')).toHaveLength(2);
  expect(erros).toEqual([]);
});

test('Issues: contadores, linha por repositório, itens, atalho para o quadro e abrir assunto', async () => {
  const aoVerRepo = vi.fn();
  const aoContar = vi.fn();
  const aoAbrirAssunto = vi.fn();
  const div = await montar(<Issues quadro={QUADRO} aoVerRepo={aoVerRepo} aoAbrirAssunto={aoAbrirAssunto} aoContar={aoContar} />);
  // Os cinco contadores no topo (issues, PRs, esperando revisão, CI vermelho, esperando você).
  expect(textos(div, '.iss-kpi .iss-kn').slice(0, 2)).toEqual(['3', '1']);
  expect(aoContar).toHaveBeenCalledWith(4);
  // A idade de antes fica na seção "Por repositório e idade": mais de 30 dias e os mais antigos.
  expect(div.querySelector('[data-por-repo] summary')!.textContent).toContain('100 d · loja #1');
  expect(div.querySelector('[data-por-repo] summary')!.textContent).toContain('40 d · loja #10');
  expect(textos(div, '.legend span')).toEqual(['até 7 dias', '8 a 30', '31 a 90', 'mais de 90']);
  expect(textos(div, '.tr:not(.hd) .rnb')).toEqual(['loja', 'notas']);
  expect(textos(div, '.tr:not(.hd) .num')).toEqual(['2', '1', '1']);

  await clicar(botao(div, '2 cartões'));
  expect(aoVerRepo).toHaveBeenCalledWith('acme/loja');

  // Clicar no repositório filtra a lista (que já mostra os itens, do mais antigo para o mais novo).
  await clicar(div.querySelector('[data-linha-repo="acme/loja"] .rnb'));
  expect(textos(div, '.iss-linha .iss-tt a')).toEqual(['issue 1', 'pr 10', 'issue 2']);
  expect(textos(div, '.iss-linha [data-repo-da-linha]')).toEqual(['loja#1', 'loja#10', 'loja#2']);
  await clicar(botao(div, 'Abrir assunto'));
  // Nada é criado daqui: o repositório e a issue vão para o "Novo assunto", onde a pessoa escolhe a conta.
  expect(aoAbrirAssunto).toHaveBeenCalledWith({ repo: 'acme/loja', numero: 1, titulo: 'issue 1' });
  expect(posts()).toEqual([]);

  // Sem checkout local, "Abrir assunto" fica desligado.
  await clicar(div.querySelector('[data-linha-repo="dono/notas"] .rnb'));
  const semCheckout = [...[...div.querySelectorAll('.iss-linha')].at(-1)!.querySelectorAll('button')].find((b) => b.textContent === 'Abrir assunto')!;
  expect(semCheckout.disabled).toBe(true);

  await clicar(div.querySelector('#ordem') && botao(div, 'Atualizar'));
  expect(chamadas.filter((c) => c.url.startsWith('/api/issues')).at(-1)!.url).toBe('/api/issues?atualizar=1');
  expect(erros).toEqual([]);
});

test('o "+" do cartão: o botão direito abre o menu de contexto e não cria filha; o principal, puxado e solto, cria', async () => {
  const aoPedirFilha = vi.fn();
  const div = await montar(
    <div style={{ width: 900, height: 700 }}>
      <ReactFlow
        nodeTypes={{ assunto: CartaoAssunto, regiao: NoRegiao }}
        nodes={[{ id: 'pai', type: 'assunto', position: { x: 30, y: 58 }, width: 304, height: 252, data: { assunto: PAI, cor: 'var(--a-azul)', sigla: 'Tr', conta: 'Trabalho', filha: false, selecionado: true, apagado: false, alvo: false, aoPedirFilha } }]}
      />
    </div>,
  );
  const mais = div.querySelector('.plus')!;
  const ponteiro = (alvo: Element, tipo: string, button: number, buttons: number) => act(async () => void alvo.dispatchEvent(new MouseEvent(tipo, { bubbles: true, button, buttons })));
  await ponteiro(mais, 'pointerdown', 2, 2);
  await ponteiro(document.body, 'pointermove', -1, 0); // o menu fechou e o ponteiro andou sem botão
  expect(aoPedirFilha).not.toHaveBeenCalled();
  await ponteiro(mais, 'pointerdown', 0, 1);
  await ponteiro(document.body, 'pointerup', 0, 0);
  expect(aoPedirFilha.mock.calls).toEqual([['pai']]);
  expect(erros).toEqual([]);
});

// ---------- acessibilidade ----------

test('App: cada vista de Assuntos aponta para o painel dela (aria-controls), que é um tabpanel nomeado pela vista; as regiões vivas do aviso já existem', async () => {
  const div = await montar(<App />);
  const abas = [...div.querySelectorAll<HTMLElement>('[aria-label="Vistas de Assuntos"] [role="tab"]')];
  expect(abas).toHaveLength(2);
  for (const aba of abas) {
    const painel = document.getElementById(aba.getAttribute('aria-controls') ?? '');
    expect(painel?.getAttribute('role'), aba.dataset.aba).toBe('tabpanel');
    expect(painel?.getAttribute('aria-labelledby')).toBe(aba.id);
  }
  // Cada tela é nomeada pelo título dela.
  for (const tela of div.querySelectorAll<HTMLElement>('section.nv-tela')) expect(document.getElementById(tela.getAttribute('aria-labelledby') ?? '')?.tagName, tela.id).toBe('H1');
  expect(div.querySelector('[data-anuncio][role="status"]')?.getAttribute('aria-live')).toBe('polite');
  expect(div.querySelector('[data-anuncio][role="alert"]')).toBeTruthy();
  // A seta anda entre as abas sem trocar a aba (Enter troca).
  abas[0]!.focus();
  act(() => void abas[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })));
  expect(document.activeElement).toBe(abas[1]);
  expect(abas[0]!.getAttribute('aria-selected')).toBe('true');
  expect(erros).toEqual([]);
});

test('Painel: ao abrir, o foco entra no painel (quem abriu pelo teclado segue no assunto)', async () => {
  const fora = document.createElement('button');
  document.body.append(fora);
  fora.focus();
  const div = await montar(<Painel id="pai" versao={1} simular aoSelecionar={vi.fn()} avisar={vi.fn()} avisarAcao={vi.fn()} recarregar={vi.fn()} />);
  const painel = div.querySelector<HTMLElement>('aside.panel')!;
  expect(painel.getAttribute('aria-label')).toBe('Assunto: Arrumar o login');
  expect(document.activeElement).toBe(painel);
  expect(painel.tabIndex).toBe(-1);
});
