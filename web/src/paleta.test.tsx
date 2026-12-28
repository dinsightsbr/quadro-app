// @vitest-environment jsdom
// A paleta de comandos (Ctrl+K no jsdom, que não é Mac), os atalhos globais (G e a letra, ?) e o modo denso, no App
// inteiro, num DOM simulado com a API de mentira: duas máquinas (Notebook e Servidor) e dois assuntos, tudo sintético.
// As ações que pedem confirmação só chegam até ela: nada é parado, atualizado nem criado.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, AssuntoDetalhe, ContaComUso, MaquinaInfo, Quadro as DadosQuadro, VersaoDoQuadro } from '../../compartilhado/tipos.ts';
import { App } from './App.tsx';
import { limparPedidos } from './paleta/pedidos.ts';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const conta = (id: string, nome: string): ContaComUso => ({ id, nome, sigla: nome.slice(0, 2), cor: id, pasta: `/contas/${id}`, app: false, uso: { contaId: id, lidoEm: null, h5: 20, semana: 30, h5ZeraEm: null, semanaZeraEm: null, outras: [] } });
const CONTAS = [conta('pessoal', 'Pessoal'), conta('estudos', 'Estudos')];

const assunto = (id: string, mais: Partial<Assunto> = {}): Assunto => ({
  id,
  sessionId: id,
  titulo: `Assunto ${id}`,
  tituloEditado: false,
  objetivo: null,
  objetivoEm: null,
  estado: 'parada',
  processo: false,
  contaId: 'pessoal',
  contas: ['pessoal'],
  repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' },
  cwd: '/r/loja',
  branch: 'feat/x',
  maquina: 'Notebook',
  pai: null,
  filhas: [],
  pos: null,
  agora: '',
  primeiraData: '2026-12-01T10:00:00.000Z',
  ultimaData: '2026-12-02T10:00:00.000Z',
  mensagens: 3,
  origem: 'interativa',
  prs: { total: 0, mergeados: 0 },
  artefatos: 0,
  antiga: false,
  quadro: false,
  aprovacoes: 0,
  cor: null,
  ...mais,
});
const LOGIN = assunto('login', { titulo: 'Arrumar o login', quadro: true, issue: { repo: 'acme/loja', numero: 7 } as Assunto['issue'] });
const PAGAR = assunto('pagar', { titulo: 'Pagamento por Pix', maquina: 'Servidor', maquinaId: 'servidor', contaId: 'estudos', contas: ['estudos'], estado: 'esperando' });

const MAQUINAS: MaquinaInfo[] = [
  { id: 'local', nome: 'Notebook', local: true, estado: 'ligada', vistoEm: null, host: null, motivo: null },
  { id: 'servidor', nome: 'Servidor', local: false, estado: 'ligada', vistoEm: null, host: 'servidor', motivo: null },
];
const QUADRO_LOCAL: DadosQuadro = {
  geradoEm: '2026-12-02T12:00:00.000Z',
  simular: true,
  maquina: 'Notebook',
  contas: CONTAS,
  assuntos: [LOGIN],
  ocultos: { headless: 0, antigas: 0, arquivadas: 0 },
  fechados: 0,
  dias: 14,
  varredura: { total: 1, lidos: 1, concluida: true },
};
const QUADRO_DO_SERVIDOR: DadosQuadro = { ...QUADRO_LOCAL, maquina: 'Servidor', assuntos: [PAGAR] };
const VERSAO: VersaoDoQuadro = { maquina: 'Servidor', simular: true, commit: 'a'.repeat(40), checkout: 'a'.repeat(40), data: '2026-12-01T10:00:00.000Z', branch: 'main', atras: 2, alteracoes: 0, erroBusca: null, reinicio: 'systemd', impedimento: null, atualizando: false, ultima: null };
const DETALHE: AssuntoDetalhe = {
  assunto: LOGIN,
  raiz: LOGIN,
  familia: [LOGIN],
  conta: CONTAS[0]!,
  outrasContas: [CONTAS[1]!],
  prs: [],
  prsCarregando: false,
  progresso: { etapas: [], feitas: 0, total: 0, prontoParaFechar: false, pendencias: [] },
  worktrees: [],
  artefatos: [],
  capitulos: [],
  trocas: [],
  sessao: { viva: false, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: null, modo: 'default', leitura: false },
  podeBifurcar: true,
  acoes: { abrirNoApp: false, emUso: false, motivoEmUso: null, podeRetomar: true, motivoRetomar: null },
};

let chamadas: { metodo: string; url: string; corpo: unknown }[] = [];
const montadas: (() => void)[] = [];

beforeEach(() => {
  chamadas = [];
  localStorage.clear();
  limparPedidos();
  delete document.documentElement.dataset.denso;
  history.replaceState(null, '', '/');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
  fingirFluxo();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? 'GET';
    chamadas.push({ metodo, url, corpo: init?.body ? JSON.parse(String(init.body)) : null });
    const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
    const caminho = url.split('?')[0]!;
    if (metodo === 'POST') return json({ ok: true, simulado: true, mensagem: 'Simulação: nada foi feito.' });
    if (caminho === '/api/quadro') return json({ ...QUADRO_LOCAL, maquinas: [MAQUINAS[0], { ...MAQUINAS[1], quadro: QUADRO_DO_SERVIDOR }] });
    if (caminho === '/api/maquinas') return json(MAQUINAS);
    if (caminho === '/api/versao') return json({ ...VERSAO, maquina: 'Notebook', atras: 0 });
    if (caminho === '/api/m/servidor/versao') return json(VERSAO);
    if (caminho === '/api/assuntos/login') return json(DETALHE);
    if (caminho === '/api/assuntos/login/fio') return json({ capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: false, eventos: [] });
    if (caminho === '/api/novo-assunto') return json({ repos: [{ chave: 'acme/loja', nome: 'loja', raiz: '/r/loja' }], contas: CONTAS, modos: ['default', 'acceptEdits', 'plan'] });
    return json({ erro: 'não há' }, 404);
  });
});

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
  await esperar(60);
  return div;
}
async function teclar(key: string, mais: KeyboardEventInit = {}, alvo: EventTarget = document.activeElement ?? document.body) {
  await act(async () => void alvo.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mais })));
  await esperar();
}
async function digitar(campo: HTMLInputElement, texto: string) {
  const definir = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    definir.call(campo, texto);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await esperar();
}
const paleta = () => document.querySelector<HTMLElement>('[data-paleta]');
const campoDaPaleta = () => paleta()!.querySelector<HTMLInputElement>('input')!;
const opcoes = () => [...(paleta()?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
/** Onde a pessoa está: o caminho do topo, "Agora › Assuntos › Mapa". */
const abaAtiva = (div: HTMLElement) => [...div.querySelectorAll('.nv-cam .nv-passo')].map((p) => p.textContent?.trim()).join(' › ');
const MAPA = 'Agora › Assuntos › Mapa';
const LISTA = 'Agora › Assuntos › Por estado';
async function abrirEBuscar(texto: string) {
  if (!paleta()) await teclar('k', { ctrlKey: true }, document.body);
  expect(paleta(), 'a paleta abriu').toBeTruthy();
  await digitar(campoDaPaleta(), texto);
  await esperar(30);
}
/** Busca e aperta Enter na primeira linha (que tem de ser `chave`). */
async function escolher(texto: string, chave: string) {
  await abrirEBuscar(texto);
  expect(opcoes()[0]?.dataset.chave).toBe(chave);
  await teclar('Enter', {}, campoDaPaleta());
  await esperar(120);
}

test('Ctrl+K abre a paleta, que acha cada tipo: assunto, tela, máquina e ação; Esc fecha', async () => {
  await montar(<App />);
  await teclar('k', { ctrlKey: true }, document.body);
  expect(paleta()).toBeTruthy();
  expect(document.activeElement).toBe(campoDaPaleta());
  // Sem consulta: "Novo assunto", quem espera você (o Pix, no Servidor) e as abas.
  expect(opcoes()[0]?.dataset.chave).toBe('acao:novo');
  expect(opcoes().some((o) => o.dataset.chave === 'assunto:servidor:pagar')).toBe(true);
  expect(opcoes().filter((o) => o.dataset.chave?.startsWith('aba:'))).toHaveLength(7);

  await digitar(campoDaPaleta(), 'pix');
  expect(opcoes()[0]?.dataset.chave).toBe('assunto:servidor:pagar');
  expect(opcoes()[0]?.textContent).toContain('Servidor');
  // O assunto pela issue e pela conta.
  await digitar(campoDaPaleta(), 'loja#7 pessoal');
  expect(opcoes()[0]?.dataset.chave).toBe('assunto:login');
  await digitar(campoDaPaleta(), 'contas e custos');
  expect(opcoes()[0]?.dataset.chave).toBe('aba:contas');
  await digitar(campoDaPaleta(), 'servidor');
  expect(opcoes().some((o) => o.dataset.chave === 'maquina:servidor')).toBe(true);
  await digitar(campoDaPaleta(), 'atualizar quadro servidor');
  expect(opcoes()[0]?.dataset.chave).toBe('acao:atualizar:servidor');
  // Setas andam; Esc fecha sem fazer nada.
  await digitar(campoDaPaleta(), '');
  await teclar('ArrowDown', {}, campoDaPaleta());
  expect(opcoes()[1]?.getAttribute('aria-selected')).toBe('true');
  await teclar('Escape', {}, campoDaPaleta());
  expect(paleta()).toBeNull();
});

test('Enter vai: tela, assunto (abre o painel) e máquina (o filtro)', async () => {
  const div = await montar(<App />);
  await escolher('issues e prs', 'aba:issues');
  expect(paleta()).toBeNull();
  expect(abaAtiva(div)).toBe('Código › Issues e PRs');

  await escolher('arrumar login', 'assunto:login');
  expect(abaAtiva(div)).toBe(MAPA);
  await esperar(150);
  expect(chamadas.some((c) => c.url === '/api/assuntos/login')).toBe(true);

  await escolher('maquina servidor', 'maquina:servidor');
  expect(abaAtiva(div)).toBe(MAPA);
  expect(div.querySelector<HTMLSelectElement>('select[aria-label="Filtrar por máquina"]')?.value).toBe('servidor');
});

test('Enter executa as ações: Novo assunto, Passar, Continuar em outra conta, Modo Planejar; sem assunto aberto, elas dizem por quê', async () => {
  const div = await montar(<App />);
  // Sem assunto aberto: a linha aparece apagada, com o motivo, e o Enter nela não faz nada.
  await abrirEBuscar('passar o assunto atual');
  expect(opcoes()[0]?.dataset.chave).toBe('acao:passar');
  expect(opcoes()[0]?.getAttribute('aria-disabled')).toBe('true');
  expect(opcoes()[0]?.textContent).toContain('Abra um assunto antes');
  await teclar('Enter', {}, campoDaPaleta());
  expect(paleta()).toBeTruthy();
  await teclar('Escape', {}, campoDaPaleta());

  await escolher('novo assunto', 'acao:novo');
  expect(div.querySelector('[role="dialog"][aria-label="Novo assunto"]')).toBeTruthy();
  await act(async () => void [...div.querySelectorAll('button')].find((b) => b.textContent === 'Cancelar')?.click());
  await esperar();

  await escolher('arrumar login', 'assunto:login');
  await esperar(200);
  await escolher('passar', 'acao:passar');
  await esperar(150);
  expect(div.querySelector('.pinfo button[aria-expanded="true"]')?.textContent).toContain('Passar');

  await escolher('continuar outra conta', 'acao:conta');
  await esperar(150);
  // A lista de contas aberta, com a outra conta (Estudos) para escolher; trocar ainda pede o clique e a confirmação.
  expect([...div.querySelectorAll('.acclist .accopt b')].map((b) => b.textContent)).toEqual(['Estudos']);
  expect(chamadas.some((c) => c.metodo === 'POST' && /\/(trocar-conta|continuar)/.test(c.url))).toBe(false);

  await escolher('modo planejar', 'acao:plano');
  await esperar(60);
  expect(chamadas.some((c) => c.metodo === 'POST' && c.url === '/api/assuntos/login/sessao' && (c.corpo as { modo?: string }).modo === 'plan')).toBe(true);
  expect(document.body.textContent).toContain('Modo Planejar em "Arrumar o login"');
});

test('Atualizar o Quadro pede confirmação: a paleta só chega até ela', async () => {
  const div = await montar(<App />);
  await escolher('atualizar quadro servidor', 'acao:atualizar:servidor');
  await esperar(200);
  const grupo = div.querySelector('[role="group"][aria-label="Atualizar o Quadro de Servidor"]');
  expect(grupo, 'a confirmação de Atualizar').toBeTruthy();
  expect(chamadas.some((c) => c.metodo === 'POST' && c.url.includes('/versao/atualizar'))).toBe(false);
});

test('G e a letra vão à aba; ? mostra os atalhos globais e os da aba; nada dispara com o foco num campo', async () => {
  const div = await montar(<App />);
  await teclar('g', {}, document.body);
  expect(document.querySelector('.g-dica')).toBeTruthy();
  await teclar('l', {}, document.body);
  expect(abaAtiva(div)).toBe(LISTA);
  expect(document.querySelector('.g-dica')).toBeNull();
  await teclar('g', {}, document.body);
  await teclar('e', {}, document.body);
  expect(abaAtiva(div)).toBe('Agora › Espera você');
  expect(location.hash).toBe('#/agora/espera');
  await teclar('g', {}, document.body);
  await teclar('u', {}, document.body);
  expect(abaAtiva(div)).toBe('Máquinas e contas › Contas e custos');

  // ? no Mapa: os globais e os do Mapa (a barra que busca, o F e o B).
  await teclar('g', {}, document.body);
  await teclar('q', {}, document.body);
  await teclar('?', { shiftKey: true }, document.body);
  const ajuda = document.querySelector<HTMLElement>('[data-atalhos]')!;
  expect(ajuda).toBeTruthy();
  expect(ajuda.textContent).toContain('⌘K / Ctrl+K');
  expect(ajuda.querySelector('[data-atalhos-aba="quadro"]')?.textContent).toContain('vai à busca do quadro');
  expect(ajuda.querySelectorAll('.atl-abas > div')).toHaveLength(7);
  // Esc fecha a ajuda.
  await teclar('Escape', {}, document.activeElement ?? document.body);
  expect(document.querySelector('[data-atalhos]')).toBeNull();
  // Numa aba sem atalhos próprios, a ajuda diz isso.
  await teclar('g', {}, document.body);
  await teclar('i', {}, document.body);
  await teclar('?', { shiftKey: true }, document.body);
  expect(document.querySelector('[data-atalhos-aba="issues"]')?.textContent).toContain('não tem atalhos próprios');
  await teclar('?', { shiftKey: true }, document.body);
  expect(document.querySelector('[data-atalhos]')).toBeNull();

  // Com o foco num campo de texto (a busca do quadro), G L e ? são letras.
  await teclar('g', {}, document.body);
  await teclar('q', {}, document.body);
  expect(abaAtiva(div)).toBe(MAPA);
  const busca = div.querySelector<HTMLInputElement>('.tb input[type=search]')!;
  busca.focus();
  await teclar('g', {}, busca);
  await teclar('l', {}, busca);
  await teclar('?', { shiftKey: true }, busca);
  expect(abaAtiva(div)).toBe(MAPA);
  expect(document.querySelector('[data-atalhos]')).toBeNull();
  expect(document.querySelector('.g-dica')).toBeNull();
});

test('o modo denso: o botão do topo liga e desliga, e a escolha fica guardada neste navegador', async () => {
  const div = await montar(<App />);
  const botao = div.querySelector<HTMLButtonElement>('[data-denso-botao]')!;
  expect(botao.getAttribute('aria-pressed')).toBe('false');
  expect(document.documentElement.dataset.denso).toBeUndefined();
  await act(async () => botao.click());
  expect(botao.getAttribute('aria-pressed')).toBe('true');
  expect(document.documentElement.dataset.denso).toBe('1');
  expect(localStorage.getItem('quadro-denso')).toBe('1');
  // Montar de novo (outra página do mesmo navegador) volta denso.
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  const outra = await montar(<App />);
  expect(outra.querySelector('[data-denso-botao]')?.getAttribute('aria-pressed')).toBe('true');
  await act(async () => outra.querySelector<HTMLButtonElement>('[data-denso-botao]')!.click());
  expect(document.documentElement.dataset.denso).toBeUndefined();
  expect(localStorage.getItem('quadro-denso')).toBe('0');
});
