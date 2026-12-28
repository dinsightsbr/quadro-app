// @vitest-environment jsdom
// A faixa do topo de Assuntos e o Tab que vai para o outro assunto mais recente, no App inteiro, num DOM simulado com a
// API de mentira (três assuntos sintéticos, cada um com a sessão dele). A faixa: uma linha só com as vistas, o "i", a
// busca em lupa, os filtros, "Novo assunto" e o menu "⋯"; nada flutua sobre o mapa; fora do Mapa, o que só vale para
// ele não aparece. O Tab: troca e volta como o Alt+Tab, leva o foco ao campo de mensagem e não é tomado em diálogo, com
// texto no campo, nem com o Shift. Nada é criado, reorganizado nem reaberto de verdade.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, AssuntoDetalhe, ContaComUso, Quadro as DadosQuadro } from '../../compartilhado/tipos.ts';
import { App } from './App.tsx';
import { ate as ateDoApoio } from './testes/espera.ts';
import { limparPedidos } from './paleta/pedidos.ts';
import { CHAVE_RECENTES } from './paleta/recentes.ts';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const conta = (id: string, nome: string): ContaComUso => ({ id, nome, sigla: nome.slice(0, 2), cor: id, pasta: `/contas/${id}`, app: false, uso: { contaId: id, lidoEm: null, h5: 20, semana: 30, h5ZeraEm: null, semanaZeraEm: null, outras: [] } });
const CONTAS = [conta('pessoal', 'Pessoal')];
const assunto = (id: string, titulo: string, ultimaData: string): Assunto =>
  ({
    id,
    sessionId: id,
    titulo,
    tituloEditado: false,
    objetivo: null,
    objetivoEm: null,
    estado: 'parada',
    processo: false,
    contaId: 'pessoal',
    contas: ['pessoal'],
    repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' },
    cwd: '/r/loja',
    branch: `feat/${id}`,
    ehWorktree: true,
    maquina: 'Notebook',
    pai: null,
    filhas: [],
    pos: null,
    agora: '',
    primeiraData: '2026-12-01T10:00:00.000Z',
    ultimaData,
    mensagens: 3,
    entrypoint: null,
    origem: 'interativa',
    prs: { total: 0, mergeados: 0 },
    artefatos: 0,
    antiga: false,
    quadro: true,
    aprovacoes: 0,
    cor: null,
  }) as unknown as Assunto;
const LOGIN = assunto('login', 'Arrumar o login', '2026-12-07T10:00:00.000Z');
const PIX = assunto('pix', 'Pagamento por Pix', '2026-12-09T10:00:00.000Z');
const FILA = assunto('fila', 'Vigiar a fila', '2026-12-08T10:00:00.000Z');
const ASSUNTOS = [LOGIN, PIX, FILA];
const detalhe = (a: Assunto): AssuntoDetalhe =>
  ({
    assunto: a,
    raiz: a,
    familia: [a],
    conta: CONTAS[0]!,
    outrasContas: [],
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
  }) as unknown as AssuntoDetalhe;

let quadro: DadosQuadro;
let chamadas: { metodo: string; url: string }[] = [];
const montadas: (() => void)[] = [];

beforeEach(() => {
  quadro = {
    geradoEm: '2026-12-09T12:00:00.000Z',
    simular: true,
    maquina: 'Notebook',
    contas: CONTAS,
    assuntos: ASSUNTOS,
    ocultos: { headless: 4, antigas: 9, arquivadas: 1 },
    fechados: 0,
    dias: 14,
    varredura: { total: 3, lidos: 3, concluida: true },
  } as unknown as DadosQuadro;
  chamadas = [];
  localStorage.clear();
  sessionStorage.clear();
  limparPedidos();
  history.replaceState(null, '', '/#/agora/assuntos?v=mapa');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // O jsdom não mede a página: o "/" do quadro só vale com o palco à vista (com `offsetParent`).
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
  fingirFluxo();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? 'GET';
    chamadas.push({ metodo, url });
    const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
    const caminho = url.split('?')[0]!;
    if (metodo === 'POST') return json({ ok: true, simulado: true, mensagem: 'Simulação: nada foi feito.' });
    if (caminho === '/api/quadro') return json(quadro);
    if (caminho === '/api/arquivo') return json([assunto('velho', 'Assunto fechado', '2026-11-01T10:00:00.000Z')]);
    if (caminho === '/api/novo-assunto') return json({ repos: [{ chave: 'acme/loja', nome: 'loja', raiz: '/r/loja' }], contas: CONTAS, modos: ['default', 'acceptEdits', 'plan'] });
    const m = /^\/api\/assuntos\/([a-z]+)(\/fio)?$/.exec(caminho);
    const a = m ? ASSUNTOS.find((x) => x.id === m[1]) : null;
    if (a) return json(m![2] ? { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: false, eventos: [] } : detalhe(a));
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
  await esperar(80);
  return div;
}
async function clicar(el: Element | null | undefined): Promise<void> {
  expect(el, 'elemento para clicar').toBeTruthy();
  // O clique de verdade começa com o ponteiro descendo (é o que diz ao Tab que a pessoa não está andando pelo teclado).
  await act(async () => {
    el!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'mouse' }));
    el!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    el!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });
  await esperar();
}
async function teclar(key: string, mais: KeyboardEventInit = {}, alvo: EventTarget = document.activeElement ?? document.body): Promise<KeyboardEvent> {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mais });
  await act(async () => void alvo.dispatchEvent(e));
  await esperar();
  return e;
}
async function digitar(campo: HTMLInputElement | HTMLTextAreaElement, texto: string): Promise<void> {
  const prototipo = campo instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototipo, 'value')!.set!.call(campo, texto);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await esperar();
}
const faixa = (div: HTMLElement) => div.querySelector<HTMLElement>('#vista-assuntos .nv-faixa')!;
const lupa = (div: HTMLElement) => div.querySelector<HTMLButtonElement>('[data-busca-do-quadro]')!;
const campoDaBusca = (div: HTMLElement) => div.querySelector<HTMLInputElement>('.tb-busca input[type=search]')!;
const buscaAberta = (div: HTMLElement) => !campoDaBusca(div).closest<HTMLElement>('.tb-campo')!.hidden;
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
const lugares = (div: HTMLElement) => [...faixa(div).querySelectorAll<HTMLElement>('.nv-lugar')].map((l) => l.hidden);
/** O assunto do painel aberto (pelo nome do painel), ou null enquanto ele abre. */
const painelDe = (div: HTMLElement) => div.querySelector('aside.panel[aria-label^="Assunto:"]')?.getAttribute('aria-label')?.replace('Assunto: ', '') ?? null;
const campoDeMensagem = (div: HTMLElement) => div.querySelector<HTMLTextAreaElement>('aside.panel textarea[aria-label="Mensagem para a sessão"]');
/**
 * Espera a condição, e não o tempo: falha dizendo o que não chegou. O prazo é o do apoio comum (10 s, e mais com a
 * máquina carregada).
 */
const ate = (condicao: () => boolean, descricao: string, prazoMs?: number): Promise<void> =>
  ateDoApoio(condicao, `${descricao} (painel: ${painelDe(document.body as HTMLElement)}; foco: ${document.activeElement?.tagName})`, prazoMs);
/** O Tab chegou: o painel do assunto abriu e o foco está no campo de mensagem dele. */
const chegar = (div: HTMLElement, titulo: string) => ate(() => painelDe(div) === titulo && document.activeElement === campoDeMensagem(div), `"${titulo}" aberto com o foco no campo de mensagem`);
/** Abre um assunto pela busca do quadro: o termo e Enter (o clique no cartão não existe no jsdom, que não mede o mapa). */
async function abrir(div: HTMLElement, termo: string, titulo: string): Promise<void> {
  if (!buscaAberta(div)) await clicar(lupa(div));
  await digitar(campoDaBusca(div), termo);
  await teclar('Enter', {}, campoDaBusca(div));
  await ate(() => painelDe(div) === titulo, `o painel de "${titulo}"`);
  await teclar('Escape', {}, campoDaBusca(div));
}

test('a faixa de Assuntos: uma linha com as vistas, o "i", a busca, os filtros, "Novo assunto" e o "⋯"; nada flutua sobre o mapa', async () => {
  const div = await montar(<App />);
  const f = faixa(div);
  // A ordem da faixa (sem outras máquinas, o filtro delas não aparece): os dois lugares são os do portal do quadro.
  expect([...f.children].map((e) => e.className)).toEqual(['seg nv-vistas', 'nv-info', 'nv-sep', 'nv-lugar', 'tb tb-filtros', 'tb tb-dir']);
  expect(lugares(div)).toEqual([false, false]);
  expect(f.querySelector('.nv-lugar .tb-busca[role="search"]')).toBeTruthy();
  expect([...f.querySelector('.tb-dir')!.children].map((e) => e.textContent || e.className)).toEqual(['Novo assunto', 'nv-lugar']);
  expect(f.querySelector('.tb-dir .nv-lugar [data-mais-do-quadro]')).toBeTruthy();
  // Rótulos curtos nos filtros; a dica continua inteira.
  expect([...f.querySelectorAll('.tb-filtros button')].map((b) => b.textContent)).toEqual(['Headless · 4', 'Arquivadas · 1']);
  expect([...f.querySelectorAll<HTMLOptionElement>('.tb-filtros option')].map((o) => o.textContent)).toEqual(['7 dias', '14 dias', '30 dias', '90 dias', 'Tudo']);
  expect(botao(f, 'Arquivadas')!.title).toBe('1 conversa arquivada no app do Claude está escondida. Clique para mostrar.');
  // Nada flutua sobre o mapa: nem busca, nem filtro, nem botão dentro do palco.
  const palco = div.querySelector('#vista-quadro .stage')!;
  expect(palco.querySelector('.tb, [role="search"], input[type="search"], select')).toBeNull();
  expect(botao(palco, 'Novo assunto')).toBeUndefined();
  expect(botao(palco, 'Reorganizar')).toBeUndefined();
  // O filtro continua pedindo o quadro ao servidor e ficando guardado.
  await clicar(botao(f, 'Headless'));
  expect(chamadas.at(-1)!.url).toBe('/api/quadro?headless=1&dias=14&arquivadas=0');
  expect(botao(f, 'Headless')!.getAttribute('aria-pressed')).toBe('true');
  expect(botao(f, 'Headless')!.textContent).toBe('Headless');
});

test('com outras máquinas, o filtro delas e o aviso "fora do ar" continuam à vista na faixa, antes da busca', async () => {
  quadro = {
    ...quadro,
    maquinas: [
      { id: 'local', nome: 'Notebook', local: true, estado: 'ligada', vistoEm: null, host: null, motivo: null },
      { id: 'reserva', nome: 'Reserva', local: false, estado: 'fora', vistoEm: null, host: 'reserva', motivo: 'sem resposta' },
      { id: 'servidor', nome: 'Servidor', local: false, estado: 'fora', vistoEm: null, host: 'servidor', motivo: 'sem resposta' },
    ],
  } as unknown as DadosQuadro;
  const div = await montar(<App />);
  const f = faixa(div);
  expect([...f.children].map((e) => e.className)).toEqual(['seg nv-vistas', 'nv-info', 'maqs', 'nv-sep', 'nv-lugar', 'tb tb-filtros', 'tb tb-dir']);
  expect(f.querySelector('.maqs select')?.getAttribute('aria-label')).toBe('Filtrar por máquina');
  const aviso = f.querySelector<HTMLAnchorElement>('.maqs a.fora')!;
  expect(aviso.textContent).toBe('2 máquinas fora do ar');
  expect(aviso.getAttribute('href')).toBe('#/maquinas/maquinas');
});

test('fora do Mapa, a busca e o "⋯" não aparecem; os filtros continuam, e "Novo assunto" leva ao Mapa com o formulário aberto', async () => {
  const div = await montar(<App />);
  await clicar(div.querySelector('.nv-vistas [data-aba="lista"]'));
  expect(location.hash).toBe('#/agora/assuntos?v=lista');
  // Os dois lugares do quadro (a busca e o "⋯") ficam escondidos: só valem para o Mapa.
  expect(lugares(div)).toEqual([true, true]);
  // Os filtros valem para as duas vistas (o mesmo quadro): continuam à vista e funcionando.
  expect([...faixa(div).querySelectorAll('.tb-filtros button')].map((b) => b.textContent)).toEqual(['Headless · 4', 'Arquivadas · 1']);
  expect(faixa(div).querySelector('.tb-filtros')!.closest('[hidden]')).toBeNull();
  expect(faixa(div).querySelector('[data-dica-da-tela="assuntos"]')).toBeTruthy();
  await clicar(botao(faixa(div), 'Arquivadas'));
  expect(chamadas.at(-1)!.url).toBe('/api/quadro?headless=0&dias=14&arquivadas=1');
  // "Novo assunto" da lista: vai ao Mapa e abre o formulário de sempre (o do quadro).
  expect(div.querySelector('[role="dialog"][aria-label="Novo assunto"]')).toBeNull();
  await clicar(div.querySelector('[data-novo-assunto]'));
  await esperar(80);
  expect(location.hash).toBe('#/agora/assuntos?v=mapa');
  expect(lugares(div)).toEqual([false, false]);
  expect(div.querySelector('#vista-quadro .stage [role="dialog"][aria-label="Novo assunto"]')).toBeTruthy();
});

test('"Novo assunto" no Mapa abre o formulário; nada é criado', async () => {
  const div = await montar(<App />);
  await clicar(div.querySelector('[data-novo-assunto]'));
  expect(div.querySelector('#vista-quadro .stage [role="dialog"][aria-label="Novo assunto"]')).toBeTruthy();
  expect(chamadas.filter((c) => c.metodo === 'POST')).toEqual([]);
});

test('a busca é uma lupa: o clique ou a tecla "/" abre o campo; Esc fecha e limpa; com termo, fica aberto com a contagem', async () => {
  const div = await montar(<App />);
  // Fechada: só a lupa. O campo está na página (quem escreve nele por código o acha), mas escondido.
  expect(buscaAberta(div)).toBe(false);
  expect(lupa(div).getAttribute('aria-expanded')).toBe('false');
  expect(lupa(div).getAttribute('aria-label')).toBe('Buscar no quadro (tecla /)');
  expect(lupa(div).getAttribute('aria-controls')).toBe(campoDaBusca(div).id);
  expect(div.querySelector('.tbinfo')).toBeNull();

  // O clique abre e leva o foco ao campo.
  await clicar(lupa(div));
  expect(buscaAberta(div)).toBe(true);
  expect(lupa(div).getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(campoDaBusca(div));
  expect(campoDaBusca(div).getAttribute('aria-label')).toBe('Buscar no quadro');
  // Vazio, fecha ao perder o foco.
  await act(async () => campoDaBusca(div).blur());
  expect(buscaAberta(div)).toBe(false);

  // A tecla "/" abre de qualquer lugar que não seja um campo de texto.
  const barra = await teclar('/', {}, document.body);
  expect(barra.defaultPrevented).toBe(true);
  expect(buscaAberta(div)).toBe(true);
  expect(document.activeElement).toBe(campoDaBusca(div));
  // Com termo: a contagem do que casa, e o campo continua aberto sem o foco.
  await digitar(campoDaBusca(div), 'pix');
  expect(div.querySelector('.tbinfo')?.textContent).toBe('1 de 3');
  await act(async () => campoDaBusca(div).blur());
  expect(buscaAberta(div)).toBe(true);
  expect(div.querySelector('.tbinfo')?.textContent).toBe('1 de 3');
  // Na outra vista a busca some; de volta ao Mapa, o termo continua lá.
  await clicar(div.querySelector('.nv-vistas [data-aba="lista"]'));
  expect(lugares(div)[0]).toBe(true);
  await clicar(div.querySelector('.nv-vistas [data-aba="quadro"]'));
  expect(campoDaBusca(div).value).toBe('pix');
  expect(buscaAberta(div)).toBe(true);

  // Esc limpa, fecha e devolve o foco à lupa; o painel aberto não fecha por causa dele.
  await teclar('Enter', {}, campoDaBusca(div));
  await esperar(120);
  expect(painelDe(div)).toBe('Pagamento por Pix');
  await act(async () => campoDaBusca(div).focus());
  await teclar('Escape', {}, campoDaBusca(div));
  expect(campoDaBusca(div).value).toBe('');
  expect(buscaAberta(div)).toBe(false);
  expect(document.activeElement).toBe(lupa(div));
  expect(painelDe(div)).toBe('Pagamento por Pix');
  // Aberta, a lupa também fecha e limpa.
  await clicar(lupa(div));
  await digitar(campoDaBusca(div), 'login');
  expect(lupa(div).getAttribute('aria-label')).toBe('Fechar a busca do quadro');
  await clicar(lupa(div));
  expect([campoDaBusca(div).value, buscaAberta(div)]).toEqual(['', false]);
});

test('o menu "⋯": Reorganizar continua pedindo a confirmação, o Arquivo fica desligado sem assunto fechado, e o Esc fecha o menu e devolve o foco', async () => {
  const div = await montar(<App />);
  const mais = div.querySelector<HTMLButtonElement>('[data-mais-do-quadro]')!;
  expect(mais.getAttribute('aria-haspopup')).toBe('menu');
  expect(mais.getAttribute('aria-expanded')).toBe('false');
  expect(div.querySelector('[role="menu"]')).toBeNull();
  await clicar(mais);
  const menu = div.querySelector<HTMLElement>('[role="menu"]')!;
  expect(mais.getAttribute('aria-expanded')).toBe('true');
  const itens = [...menu.querySelectorAll<HTMLButtonElement>('button')];
  expect(itens.map((b) => [b.getAttribute('role'), b.firstChild?.textContent?.trim(), b.disabled])).toEqual([
    ['menuitem', 'Reorganizar', false],
    ['menuitemcheckbox', 'Arquivo', true],
  ]);
  expect(itens[1]!.textContent).toContain('nenhum assunto fechado');
  // O foco entra no primeiro item; Esc fecha o menu, devolve o foco ao botão e não fecha mais nada.
  expect(document.activeElement).toBe(itens[0]);
  await teclar('Escape', {}, itens[0]!);
  expect(div.querySelector('[role="menu"]')).toBeNull();
  expect(document.activeElement).toBe(mais);
  // O clique fora também fecha.
  await clicar(mais);
  expect(div.querySelector('[role="menu"]')).toBeTruthy();
  await clicar(div.querySelector('#vista-quadro .stage'));
  expect(div.querySelector('[role="menu"]')).toBeNull();

  // Reorganizar: abre a confirmação de sempre, sobre o mapa; cancelar não limpa nada e o foco volta ao "⋯".
  await clicar(mais);
  await clicar(div.querySelector('[role="menu"] [role="menuitem"]'));
  expect(div.querySelector('[role="menu"]')).toBeNull();
  const confirmacao = div.querySelector<HTMLElement>('#vista-quadro .stage [role="alertdialog"][aria-label="Reorganizar o quadro"]')!;
  expect(confirmacao.textContent).toContain('voltar ao arranjo automático');
  await clicar(botao(confirmacao, 'Cancelar'));
  await esperar();
  expect(div.querySelector('[role="alertdialog"]')).toBeNull();
  expect(document.activeElement).toBe(mais);
  expect(chamadas.filter((c) => c.metodo === 'POST')).toEqual([]);
});

test('o menu "⋯" com assuntos fechados: o Arquivo abre a lista com o Reabrir de cada um, e ela tem como fechar', async () => {
  quadro = { ...quadro, fechados: 1 };
  const div = await montar(<App />);
  const mais = div.querySelector<HTMLButtonElement>('[data-mais-do-quadro]')!;
  await clicar(mais);
  const arquivo = div.querySelector<HTMLButtonElement>('[role="menu"] [role="menuitemcheckbox"]')!;
  expect([arquivo.disabled, arquivo.getAttribute('aria-checked')]).toEqual([false, 'false']);
  expect(arquivo.textContent).toContain('1 assunto fechado');
  // As setas andam pelos itens (e dão a volta).
  await teclar('ArrowDown', {}, document.activeElement!);
  expect(document.activeElement).toBe(arquivo);
  await teclar('ArrowDown', {}, arquivo);
  expect(document.activeElement?.textContent).toContain('Reorganizar');
  await clicar(arquivo);
  await esperar(60);
  const lista = div.querySelector<HTMLElement>('#vista-quadro .stage [aria-label="Assuntos fechados"]')!;
  expect(lista.textContent).toContain('Assunto fechado');
  expect(botao(lista, 'Reabrir')).toBeTruthy();
  // Aberta, o item do menu diz que está marcado; o botão da lista a fecha.
  await clicar(mais);
  expect(div.querySelector('[role="menu"] [role="menuitemcheckbox"]')!.getAttribute('aria-checked')).toBe('true');
  await teclar('Escape', {}, document.activeElement!);
  await clicar(lista.querySelector('[aria-label="Fechar a lista dos assuntos fechados"]'));
  expect(div.querySelector('[aria-label="Assuntos fechados"]')).toBeNull();
});

// ---------- o Tab: ir para o outro assunto mais recente ----------

test('o Tab vai para o assunto aberto antes do atual e volta (como o Alt+Tab), com o foco no campo de mensagem; a lista fica nesta janela', async () => {
  const div = await montar(<App />);
  await abrir(div, 'login', 'Arrumar o login');
  await abrir(div, 'pix', 'Pagamento por Pix');
  expect(JSON.parse(sessionStorage.getItem(CHAVE_RECENTES)!)).toEqual(['pix', 'login']);
  expect(localStorage.getItem(CHAVE_RECENTES)).toBeNull();

  // A pessoa clica no campo de mensagem do Pix (vazio) e aperta Tab: vai para o Login, e o foco chega ao campo dele.
  const campo = campoDeMensagem(div)!;
  await clicar(campo);
  await act(async () => campo.focus());
  const ida = await teclar('Tab', {}, campo);
  expect(ida.defaultPrevented).toBe(true);
  await chegar(div, 'Arrumar o login');
  expect(JSON.parse(sessionStorage.getItem(CHAVE_RECENTES)!)).toEqual(['login', 'pix']);
  // De novo, do campo aonde chegou: volta para o Pix.
  const volta = await teclar('Tab', {}, campoDeMensagem(div)!);
  expect(volta.defaultPrevented).toBe(true);
  await chegar(div, 'Pagamento por Pix');
  expect(location.hash).toBe('#/agora/assuntos?v=mapa');
});

test('com texto no campo o Tab troca de assunto e o rascunho fica guardado: volta quando a pessoa volta ao assunto', async () => {
  const div = await montar(<App />);
  await abrir(div, 'login', 'Arrumar o login');
  await abrir(div, 'pix', 'Pagamento por Pix');
  const campo = campoDeMensagem(div)!;
  await clicar(campo);
  await act(async () => campo.focus());
  await digitar(campo, 'um rascunho que não pode se perder');
  expect((await teclar('Tab', {}, campo)).defaultPrevented).toBe(true);
  await chegar(div, 'Arrumar o login');
  // O campo do outro assunto é o dele: o rascunho do Pix não aparece aqui.
  expect(campoDeMensagem(div)!.value).toBe('');
  await digitar(campoDeMensagem(div)!, 'e este é do login');
  expect((await teclar('Tab', {}, campoDeMensagem(div)!)).defaultPrevented).toBe(true);
  await chegar(div, 'Pagamento por Pix');
  expect(campoDeMensagem(div)!.value).toBe('um rascunho que não pode se perder');
  expect((await teclar('Tab', {}, campoDeMensagem(div)!)).defaultPrevented).toBe(true);
  await chegar(div, 'Arrumar o login');
  expect(campoDeMensagem(div)!.value).toBe('e este é do login');
});

test('a página recarregou com um rascunho no campo: o assunto que estava aberto volta a abrir, com o texto; sem rascunho, nada abre', async () => {
  let div = await montar(<App />);
  await abrir(div, 'pix', 'Pagamento por Pix');
  // Sem rascunho, a recarga abre o quadro sem painel, como sempre.
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  div = await montar(<App />);
  expect(painelDe(div)).toBeNull();
  await abrir(div, 'pix', 'Pagamento por Pix');
  await digitar(campoDeMensagem(div)!, 'eu estava ditando isto quando a página recarregou');
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  div = await montar(<App />);
  await ate(() => painelDe(div) === 'Pagamento por Pix' && campoDeMensagem(div) !== null, 'o Pix aberto de novo depois da recarga');
  expect(campoDeMensagem(div)!.value).toBe('eu estava ditando isto quando a página recarregou');
});

test('o Tab não é tomado com o Shift, num diálogo nem noutro controle', async () => {
  const div = await montar(<App />);
  await abrir(div, 'login', 'Arrumar o login');
  await abrir(div, 'pix', 'Pagamento por Pix');
  const campo = campoDeMensagem(div)!;
  await clicar(campo);
  await act(async () => campo.focus());
  // O Shift+Tab nunca é tomado; e depois dele a pessoa está andando pelos controles: o Tab segue andando.
  await clicar(campo);
  expect((await teclar('Tab', { shiftKey: true }, campo)).defaultPrevented).toBe(false);
  expect((await teclar('Tab', {}, campo)).defaultPrevented).toBe(false);
  // Noutro controle do painel (um botão), o Tab é o de sempre, mesmo depois de um clique.
  const fechar = div.querySelector<HTMLButtonElement>('aside.panel button[aria-label="Fechar o painel"]')!;
  await act(async () => void fechar.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  expect((await teclar('Tab', {}, fechar)).defaultPrevented).toBe(false);
  // Dentro de um diálogo (o "Novo assunto"), o Tab fica com o diálogo.
  await clicar(div.querySelector('[data-novo-assunto]'));
  const dialogo = div.querySelector<HTMLElement>('[role="dialog"][aria-label="Novo assunto"]')!;
  const objetivo = dialogo.querySelector<HTMLTextAreaElement>('textarea')!;
  await clicar(objetivo);
  expect((await teclar('Tab', {}, objetivo)).defaultPrevented).toBe(false);
  await esperar(120);
  expect(painelDe(div)).toBe('Pagamento por Pix');
});

test('com o foco fora dos controles (o corpo da página ou a raiz do painel, depois de um clique), o Tab troca de assunto', async () => {
  const div = await montar(<App />);
  await abrir(div, 'login', 'Arrumar o login');
  await abrir(div, 'fila', 'Vigiar a fila');
  // Um clique na conversa deixa o foco na raiz do painel: o Tab vai para o assunto de antes.
  const painel = div.querySelector<HTMLElement>('aside.panel')!;
  await clicar(painel);
  await act(async () => painel.focus());
  expect((await teclar('Tab', {}, painel)).defaultPrevented).toBe(true);
  await chegar(div, 'Arrumar o login');
  // Com o painel fechado e o foco no corpo da página, o Tab abre o assunto que esteve aberto antes do último.
  await clicar(div.querySelector('aside.panel button[aria-label="Fechar o painel"]'));
  expect(div.querySelector('aside.panel')).toBeNull();
  await act(async () => (document.activeElement as HTMLElement | null)?.blur());
  await clicar(document.body);
  expect((await teclar('Tab', {}, document.body)).defaultPrevented).toBe(true);
  await chegar(div, 'Arrumar o login');
});

test('sem assunto anterior nesta janela, o Tab vai para o de atividade mais recente; de outra tela, leva ao Mapa', async () => {
  history.replaceState(null, '', '/#/agora/espera');
  const div = await montar(<App />);
  expect(sessionStorage.getItem(CHAVE_RECENTES)).toBeNull();
  // Nada aberto e nada na lista: o de atividade mais recente (o Pix).
  expect((await teclar('Tab', {}, document.body)).defaultPrevented).toBe(true);
  await chegar(div, 'Pagamento por Pix');
  expect(location.hash).toBe('#/agora/assuntos?v=mapa');
  // Dali, sem anterior, o Tab vai para o mais recente que não é o atual (a Fila), e de novo volta ao Pix.
  await teclar('Tab', {}, campoDeMensagem(div)!);
  await chegar(div, 'Vigiar a fila');
  await teclar('Tab', {}, campoDeMensagem(div)!);
  await chegar(div, 'Pagamento por Pix');
});

test('quem abriu o assunto pelo teclado continua andando pelo painel com o Tab, e o campo de mensagem é só mais uma parada', async () => {
  const div = await montar(<App />);
  await abrir(div, 'login', 'Arrumar o login');
  await abrir(div, 'pix', 'Pagamento por Pix');
  // Enter num controle (como o cartão) e o foco na raiz do painel: o Tab entra no painel.
  const painel = div.querySelector<HTMLElement>('aside.panel')!;
  await teclar('Enter', {}, lupa(div));
  await act(async () => painel.focus());
  expect((await teclar('Tab', {}, painel)).defaultPrevented).toBe(false);
  expect((await teclar('Tab', {}, campoDeMensagem(div)!)).defaultPrevented).toBe(false);
  await esperar(120);
  expect(painelDe(div)).toBe('Pagamento por Pix');
});
