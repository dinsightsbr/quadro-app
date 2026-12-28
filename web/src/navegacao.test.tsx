// @vitest-environment jsdom
// A navegação no App inteiro, num DOM simulado com a API de mentira (duas máquinas, um assunto parado e um que espera a
// pessoa): as 3 seções e os itens, o caminho e o endereço, o número de "Espera você", o sino, o trilho e a barra de baixo
// da janela estreita. Nada é aprovado nem criado.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, ContaComUso, MaquinaInfo, Quadro as DadosQuadro } from '../../compartilhado/tipos.ts';
import { App } from './App.tsx';
import { ABRIR_MS, FECHAR_MS } from './navegacao/BarraLateral.tsx';
import { limparPedidos } from './paleta/pedidos.ts';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const conta = (id: string, nome: string, h5: number, semana: number): ContaComUso => ({ id, nome, sigla: nome.slice(0, 2), cor: id, pasta: `/contas/${id}`, app: false, uso: { contaId: id, lidoEm: null, h5, semana, h5ZeraEm: null, semanaZeraEm: null, outras: [] } });
const CONTAS = [conta('pessoal', 'Pessoal', 40, 70), conta('trabalho', 'Trabalho', 88, 82)];
const LOGIN = {
  id: 'login',
  sessionId: 'login',
  titulo: 'Arrumar o login',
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
  ehWorktree: true,
  maquina: 'Notebook',
  pai: null,
  filhas: [],
  pos: null,
  agora: '',
  primeiraData: '2026-12-01T10:00:00.000Z',
  ultimaData: '2026-12-02T10:00:00.000Z',
  mensagens: 3,
  entrypoint: null,
  origem: 'interativa',
  prs: { total: 0, mergeados: 0 },
  artefatos: 0,
  antiga: false,
  quadro: false,
  aprovacoes: 0,
  cor: null,
} as unknown as Assunto;
const PAGAR = { ...LOGIN, id: 'pagar', sessionId: 'pagar', titulo: 'Pagar por Pix', quadro: true, estado: 'esperando', precisa: [{ tipo: 'pergunta', texto: 'Sigo com a A?', desde: '2026-12-02T10:00:00.000Z' }] } as unknown as Assunto;
const MAQUINAS: MaquinaInfo[] = [
  { id: 'local', nome: 'Notebook', local: true, estado: 'ligada', vistoEm: null, host: null, motivo: null },
  { id: 'servidor', nome: 'Servidor', local: false, estado: 'ligada', vistoEm: null, host: 'servidor', motivo: null },
];
const QUADRO: DadosQuadro = {
  geradoEm: '2026-12-02T12:00:00.000Z',
  simular: true,
  maquina: 'Notebook',
  contas: CONTAS,
  assuntos: [LOGIN, PAGAR],
  ocultos: { headless: 0, antigas: 0, arquivadas: 0 },
  fechados: 0,
  dias: 14,
  varredura: { total: 2, lidos: 2, concluida: true },
  maquinas: MAQUINAS,
} as unknown as DadosQuadro;

const montadas: (() => void)[] = [];
let largura = 1440;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  limparPedidos();
  largura = 1440;
  history.replaceState(null, '', '/');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
  fingirFluxo();
  vi.stubGlobal('matchMedia', (q: string) => {
    const m = /max-width:\s*(\d+)px/.exec(q);
    return { matches: m ? largura <= Number(m[1]) : false, media: q, addEventListener() {}, removeEventListener() {} };
  });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
    const caminho = url.split('?')[0]!;
    if ((init?.method ?? 'GET') === 'POST') return json({ ok: true, simulado: true, mensagem: 'Simulação: nada foi feito.' });
    if (caminho === '/api/quadro') return json(QUADRO);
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
  await act(async () => void el!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })));
  await esperar();
}
async function irAoEndereco(hash: string): Promise<void> {
  await act(async () => {
    location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await esperar();
}
const caminho = (div: HTMLElement) => [...div.querySelectorAll('.nv-cam .nv-passo')].map((p) => p.textContent?.trim()).join(' › ');
const telaAVista = (div: HTMLElement) => [...div.querySelectorAll<HTMLElement>('section.nv-tela')].filter((s) => !s.hidden).map((s) => s.dataset.telaVista);

test('a barra lateral: as 3 seções com os itens, o ícone e o número', async () => {
  const div = await montar(<App />);
  // O nome de cada seção é o `aria-label` do grupo, e não um título à vista.
  const secoes = [...div.querySelectorAll('.nv-lado .nv-g')].map((g) => [g.getAttribute('aria-label'), [...g.querySelectorAll('.nv-sb .t')].map((t) => t.textContent)]);
  expect(secoes).toEqual([
    ['Agora', ['Espera você', 'Assuntos']],
    ['Código', ['Issues e PRs']],
    ['Máquinas e contas', ['Máquinas', 'Contas e custos']],
  ]);
  expect(div.querySelectorAll('.nv-lado .nv-sb svg')).toHaveLength(5);
  expect(div.querySelector('[aria-label="Telas"]')).toBeNull();
  expect(div.querySelector('header.top [role="tablist"]')).toBeNull();
  // O início é Espera você.
  expect(caminho(div)).toBe('Agora › Espera você');
  expect(telaAVista(div)).toEqual(['espera']);
  // Máquinas diz quantas estão ligadas.
  expect(div.querySelector('[data-tela="maquinas"] small')?.textContent).toBe('2 ligadas');
  // Os medidores das contas (5 h e semana) não ficam na barra: o caminho até eles é o item "Contas e custos". No
  // rodapé, os três botões lado a lado, só com o ícone (o nome é o do leitor de tela e o da dica).
  expect(div.querySelector('.nv-contas, .nv-ct, .nv-lado .acc')).toBeNull();
  expect(div.querySelector('.nv-lado')?.textContent).not.toMatch(/5 h|sem \d+%/);
  expect(div.querySelector('.nv-lado [data-tela="contas"]')?.getAttribute('href')).toBe('#/maquinas/contas');
  const rodape = [...div.querySelectorAll<HTMLElement>('.nv-lado .nv-pe > button')];
  expect(rodape.map((b) => b.getAttribute('aria-label'))).toEqual(['Fixar a barra lateral aberta', 'Atalhos do teclado', 'Modo denso']);
  expect(rodape.map((b) => b.textContent)).toEqual(['', '', '']);
  for (const b of rodape) expect(b.title, b.getAttribute('aria-label') ?? '').not.toBe('');
});

test('o número de Espera você é o de assuntos que pedem algo; o sino mostra o mesmo e leva lá', async () => {
  const div = await montar(<App />);
  const n = div.querySelector('.nv-lado [data-tela="espera"] .nv-cnt');
  expect(n?.textContent).toBe('1');
  expect(n?.classList.contains('pede')).toBe(true);
  expect(div.querySelector('[data-sino] .nv-cnt')?.textContent).toBe('1');
  expect(div.querySelector('#vista-espera .nv-cab h1')?.textContent).toBe('Espera você1');
  // A barra de baixo da janela estreita: Agora conta o mesmo.
  expect(div.querySelector('.nv-baixo [data-secao="agora"] .nv-cnt')?.textContent).toBe('1');
  // O sino, de outra tela, leva a Espera você, com o cartão do assunto.
  await clicar(div.querySelector('.nv-lado [data-tela="issues"]'));
  expect(caminho(div)).toBe('Código › Issues e PRs');
  await clicar(div.querySelector('[data-sino]'));
  expect(caminho(div)).toBe('Agora › Espera você');
  expect([...div.querySelectorAll<HTMLElement>('#vista-espera [data-espera]')].map((c) => [c.dataset.assunto, c.dataset.espera])).toEqual([['pagar', 'pergunta']]);
});

test('o caminho e o endereço: clicar muda o endereço, voltar do navegador volta, e a vista de Assuntos fica lembrada', async () => {
  const div = await montar(<App />);
  await clicar(div.querySelector('.nv-lado [data-tela="contas"]'));
  expect(location.hash).toBe('#/maquinas/contas');
  expect(caminho(div)).toBe('Máquinas e contas › Contas e custos');
  // A frase da tela, embaixo do título.
  expect(div.querySelector('#vista-contas .nv-cab p')?.textContent).toContain('o uso e quando zera');
  // A seção do caminho leva à primeira tela dela.
  await clicar(div.querySelector('.nv-cam .nv-passo a'));
  expect(location.hash).toBe('#/maquinas/maquinas');

  await clicar(div.querySelector('.nv-lado [data-tela="assuntos"]'));
  expect(location.hash).toBe('#/agora/assuntos?v=mapa');
  await clicar(div.querySelector('.nv-vistas [data-aba="lista"]'));
  expect(location.hash).toBe('#/agora/assuntos?v=lista');
  expect(caminho(div)).toBe('Agora › Assuntos › Por estado');
  expect(localStorage.getItem('quadro-vista-assuntos')).toBe('lista');
  // O filtro de máquina fica na barra de Assuntos, e não no topo.
  expect(div.querySelector('#vista-assuntos .nv-barra select[aria-label="Filtrar por máquina"]')).toBeTruthy();
  expect(div.querySelector('header.top select')).toBeNull();
  await clicar(div.querySelector('.nv-lado [data-tela="issues"]'));
  // Voltar com o histórico (o hashchange que o navegador manda).
  await irAoEndereco('#/agora/assuntos?v=lista');
  expect(caminho(div)).toBe('Agora › Assuntos › Por estado');
  // Assuntos sem vista abre na lembrada.
  await clicar(div.querySelector('.nv-lado [data-tela="espera"]'));
  expect(div.querySelector('.nv-lado [data-tela="assuntos"]')?.getAttribute('href')).toBe('#/agora/assuntos?v=lista');
  await irAoEndereco('#/agora/assuntos');
  expect(caminho(div)).toBe('Agora › Assuntos › Por estado');
});

/** O ponteiro do mouse entra na barra lateral (vindo de fora da página) ou sai dela (para o conteúdo). */
const ponteiro = (el: Element, tipo: 'pointerover' | 'pointerout', pointerType = 'mouse') =>
  act(async () => void el.dispatchEvent(new PointerEvent(tipo, { bubbles: true, cancelable: true, pointerType, relatedTarget: tipo === 'pointerout' ? document.body : null })));
const desmontarTudo = () => {
  act(() => montadas.splice(0).forEach((d) => d()));
  document.body.innerHTML = '';
};

test('a barra lateral começa recolhida no trilho (a escolha gravada com a chave de antes não vale) e abre por cima com o ponteiro, sem empurrar o conteúdo', async () => {
  // Quem tinha a barra larga gravada começa recolhido, como todo mundo: o padrão mudou.
  localStorage.setItem('quadro-barra', 'larga');
  const div = await montar(<App />);
  const lado = div.querySelector<HTMLElement>('.nv-lado')!;
  const item = lado.querySelector<HTMLAnchorElement>('[data-tela="espera"]')!;
  expect(lado.className).toBe('nv-lado trilho');
  expect([lado.dataset.trilho, lado.dataset.porCima]).toEqual(['1', '0']);
  // Recolhida, o nome fica no aria-label (com o número).
  expect(item.getAttribute('aria-label')).toMatch(/^Espera você/);

  // O ponteiro só de passagem não abre: sai antes do atraso.
  await ponteiro(lado, 'pointerover');
  await esperar(ABRIR_MS / 3);
  await ponteiro(lado, 'pointerout');
  await esperar(ABRIR_MS + FECHAR_MS + 60);
  expect(lado.className).toBe('nv-lado trilho');

  // O ponteiro em cima abre por cima: a classe é `flutua` (cresce sem empurrar), e o trilho continua sendo o lugar dela.
  await ponteiro(lado, 'pointerover');
  await esperar(ABRIR_MS + 60);
  expect(lado.className).toBe('nv-lado flutua');
  expect([lado.dataset.trilho, lado.dataset.porCima]).toEqual(['1', '1']);
  // Aberta, o nome está à vista: sem aria-label.
  expect(item.hasAttribute('aria-label')).toBe(false);
  // Sair e voltar antes do atraso não fecha (não pisca).
  await ponteiro(lado, 'pointerout');
  await esperar(FECHAR_MS / 3);
  expect(lado.className).toBe('nv-lado flutua');
  await ponteiro(lado, 'pointerover');
  await esperar(FECHAR_MS + 60);
  expect(lado.className).toBe('nv-lado flutua');
  // Sair de vez fecha, depois do atraso.
  await ponteiro(lado, 'pointerout');
  await esperar(FECHAR_MS + 60);
  expect(lado.className).toBe('nv-lado trilho');
  // O toque não tem "em cima": no toque, o trilho leva direto à tela.
  await ponteiro(lado, 'pointerover', 'touch');
  await esperar(ABRIR_MS + 60);
  expect(lado.className).toBe('nv-lado trilho');
  expect(localStorage.getItem('quadro-barra-fixa')).toBeNull();
});

test('a barra lateral abre por cima com o foco do teclado dentro e fecha quando ele sai; o foco de um clique não a segura aberta', async () => {
  const div = await montar(<App />);
  const lado = div.querySelector<HTMLElement>('.nv-lado')!;
  const item = lado.querySelector<HTMLAnchorElement>('[data-tela="maquinas"]')!;
  const outro = lado.querySelector<HTMLAnchorElement>('[data-tela="contas"]')!;
  const fora = div.querySelector<HTMLElement>('header.top .mark')!;
  const tab = (alvo: Element) => act(async () => void alvo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })));
  // O Tab traz o foco para dentro: abre.
  await tab(fora);
  await act(async () => item.focus());
  await esperar(30);
  expect(lado.className).toBe('nv-lado flutua');
  // Andar dentro dela não fecha.
  await tab(item);
  await act(async () => outro.focus());
  await esperar(FECHAR_MS + 60);
  expect(lado.className).toBe('nv-lado flutua');
  // O foco sai: fecha depois do atraso.
  await tab(outro);
  await act(async () => fora.focus());
  await esperar(FECHAR_MS + 60);
  expect(lado.className).toBe('nv-lado trilho');
  // O foco que veio de um clique num item (com o ponteiro já fora) não abre a barra em cima do conteúdo.
  await act(async () => void item.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' })));
  await act(async () => item.focus());
  await esperar(ABRIR_MS + 60);
  expect(lado.className).toBe('nv-lado trilho');
});

test('o alfinete fixa a barra aberta ao lado do conteúdo e a escolha fica gravada; abaixo de 1280 px ele vale só naquela janela', async () => {
  const div = await montar(<App />);
  const lado = () => div.querySelector<HTMLElement>('.nv-lado')!;
  const alfinete = () => div.querySelector<HTMLButtonElement>('[data-alfinete]')!;
  expect(alfinete().getAttribute('aria-pressed')).toBe('false');
  expect(alfinete().getAttribute('aria-label')).toBe('Fixar a barra lateral aberta');
  // Aberta por cima (o ponteiro em cima), o clique no alfinete a fixa: deixa de flutuar e passa a ocupar o lugar dela.
  await ponteiro(lado(), 'pointerover');
  await esperar(ABRIR_MS + 60);
  await clicar(alfinete());
  expect(lado().className).toBe('nv-lado');
  expect([lado().dataset.trilho, lado().dataset.porCima]).toEqual(['0', '0']);
  expect(alfinete().getAttribute('aria-pressed')).toBe('true');
  expect(localStorage.getItem('quadro-barra-fixa')).toBe('1');
  expect(div.querySelector('.nv-lado [data-tela="espera"]')?.hasAttribute('aria-label')).toBe(false);
  // Outra página do mesmo navegador abre fixada.
  desmontarTudo();
  const outra = await montar(<App />);
  expect(outra.querySelector('.nv-lado')!.className).toBe('nv-lado');
  // Soltar o alfinete: volta ao trilho na hora (mesmo com o ponteiro ainda em cima) e a escolha sai do navegador.
  await clicar(outra.querySelector('[data-alfinete]'));
  expect(outra.querySelector('.nv-lado')!.className).toBe('nv-lado trilho');
  expect(localStorage.getItem('quadro-barra-fixa')).toBeNull();

  // Abaixo de 1280 px o alfinete gravado não vale: a janela é pequena para a barra larga.
  localStorage.setItem('quadro-barra-fixa', '1');
  largura = 1200;
  desmontarTudo();
  const estreita = await montar(<App />);
  expect(estreita.querySelector('.nv-lado')!.className).toBe('nv-lado trilho');
  expect(estreita.querySelector('[data-alfinete]')!.getAttribute('aria-pressed')).toBe('false');
  // O botão fixa só nesta janela (não grava nem apaga a escolha da janela larga).
  await clicar(estreita.querySelector('[data-alfinete]'));
  expect(estreita.querySelector('.nv-lado')!.className).toBe('nv-lado');
  expect(estreita.querySelector('[data-alfinete]')!.getAttribute('aria-pressed')).toBe('true');
  expect(localStorage.getItem('quadro-barra-fixa')).toBe('1');
});

test('os grupos da barra lateral não têm título nem frase, no trilho, aberta pelo ponteiro ou fixada pelo alfinete: só os itens, com o nome do grupo para o leitor de tela', async () => {
  const div = await montar(<App />);
  const lado = () => div.querySelector<HTMLElement>('.nv-lado')!;
  const conferir = (estado: string) => {
    const grupos = [...lado().querySelectorAll<HTMLElement>('.nv-grupos > *')];
    // Os três grupos continuam lá, nomeados para o leitor de tela (`role="group"` com `aria-label`).
    expect(grupos.map((g) => [g.getAttribute('role'), g.getAttribute('aria-label')]), estado).toEqual([
      ['group', 'Agora'],
      ['group', 'Código'],
      ['group', 'Máquinas e contas'],
    ]);
    for (const g of grupos) {
      // Dentro do grupo só há os itens: nem título, nem frase (entre um grupo e outro fica só a linha, que é do CSS).
      expect(g.children.length, `${estado}: ${g.getAttribute('aria-label')}`).toBeGreaterThan(0);
      expect([...g.children].filter((c) => !c.matches('a.nv-sb')).map((c) => c.className), `${estado}: ${g.getAttribute('aria-label')}`).toEqual([]);
      expect(g.hasAttribute('aria-labelledby'), estado).toBe(false);
    }
    expect(lado().querySelector('.nv-gt'), estado).toBeNull();
    // O texto à vista nos grupos é só o dos itens: nenhum nome de seção e nenhuma frase.
    const texto = lado().querySelector('.nv-grupos')!.textContent ?? '';
    for (const fora of ['Agora', 'Código', 'Máquinas e contas']) expect(texto, `${estado}: "${fora}"`).not.toContain(fora);
    expect(texto, estado).toContain('Espera você');
  };
  expect(lado().className).toBe('nv-lado trilho');
  conferir('no trilho');
  await ponteiro(lado(), 'pointerover');
  await esperar(ABRIR_MS + 60);
  expect(lado().className).toBe('nv-lado flutua');
  conferir('aberta pelo ponteiro');
  await clicar(div.querySelector('[data-alfinete]'));
  expect(lado().className).toBe('nv-lado');
  conferir('fixada pelo alfinete');
  // O nome da seção continua onde sempre esteve fora da barra: no caminho do topo e na barra de baixo da janela
  // estreita.
  expect(caminho(div)).toBe('Agora › Espera você');
  expect([...div.querySelectorAll('.nv-baixo a')].map((a) => a.textContent?.replace(/\d+$/, ''))).toEqual(['Agora', 'Código', 'Máquinas']);
});

test('com o painel de um assunto aberto no Mapa, abaixo de 1600 px, a barra fixada volta ao trilho (e abre por cima como sempre)', async () => {
  localStorage.setItem('quadro-barra-fixa', '1');
  history.replaceState(null, '', '/#/agora/assuntos?v=mapa');
  const div = await montar(<App />);
  const lado = div.querySelector<HTMLElement>('.nv-lado')!;
  expect(lado.className).toBe('nv-lado');
  // Abre o assunto pela busca do quadro (Enter no primeiro que casa).
  await clicar(div.querySelector('[data-busca-do-quadro]'));
  const busca = div.querySelector<HTMLInputElement>('.tb-busca input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(busca, 'login');
    busca.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => void busca.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  await esperar(60);
  expect(div.querySelector('#vista-quadro')!.classList.contains('has-panel')).toBe(true);
  expect(lado.className).toBe('nv-lado trilho');
  // O alfinete continua ligado: fechar o painel devolve a barra larga.
  expect(div.querySelector('[data-alfinete]')!.getAttribute('aria-pressed')).toBe('true');
  await ponteiro(lado, 'pointerover');
  await esperar(ABRIR_MS + 60);
  expect(lado.className).toBe('nv-lado flutua');
});

test('Ctrl+\\ esconde a barra lateral inteira e traz de volta; escondida, o botão do topo também a traz, e a escolha fica gravada', async () => {
  const div = await montar(<App />);
  const barra = (mais: KeyboardEventInit = { ctrlKey: true }) => act(async () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', bubbles: true, cancelable: true, ...mais })));
  expect(div.querySelector('.nv-lado')).toBeTruthy();
  expect(div.querySelector('[data-mostrar-barra]')).toBeNull();
  await barra();
  expect(div.querySelector('.nv-lado')).toBeNull();
  expect(localStorage.getItem('quadro-barra-escondida')).toBe('1');
  // O conteúdo continua: a tela à vista é a mesma, e o caminho do topo ainda leva a qualquer seção.
  expect(telaAVista(div)).toEqual(['espera']);
  await barra();
  expect(div.querySelector('.nv-lado')).toBeTruthy();
  expect(localStorage.getItem('quadro-barra-escondida')).toBeNull();
  // Sem o Ctrl, nada.
  await barra({});
  expect(div.querySelector('.nv-lado')).toBeTruthy();

  // Escondida, a outra página abre sem ela, com o botão que a traz de volta no topo.
  await barra();
  desmontarTudo();
  const outra = await montar(<App />);
  expect(outra.querySelector('.nv-lado')).toBeNull();
  const mostrar = outra.querySelector<HTMLButtonElement>('header.top [data-mostrar-barra]')!;
  expect(mostrar.getAttribute('aria-label')).toBe('Mostrar a barra lateral');
  await clicar(mostrar);
  expect(outra.querySelector('.nv-lado')).toBeTruthy();
  expect(outra.querySelector('[data-mostrar-barra]')).toBeNull();
  expect(localStorage.getItem('quadro-barra-escondida')).toBeNull();
});

test('Assuntos não tem o título grande nem a frase: a frase é a dica do "i" ao lado das vistas; as outras telas continuam como eram', async () => {
  history.replaceState(null, '', '/#/agora/assuntos?v=mapa');
  const div = await montar(<App />);
  const tela = div.querySelector<HTMLElement>('#vista-assuntos')!;
  const cab = tela.querySelector<HTMLElement>('.nv-cab')!;
  expect(tela.classList.contains('enxuta')).toBe(true);
  // O título continua na página, fora da vista, e nomeia a tela para o leitor de tela; a frase não vem embaixo dele.
  expect(cab.querySelector('h1')?.textContent).toBe('Assuntos');
  expect(tela.getAttribute('aria-labelledby')).toBe(cab.querySelector('h1')!.id);
  expect(cab.querySelector('.nv-cab-t p')).toBeNull();
  // O "i" vem logo depois das vistas: um botão (o Tab chega nele), com nome e com a frase como descrição.
  const i = cab.querySelector<HTMLButtonElement>('[data-dica-da-tela="assuntos"]')!;
  const caixa = i.closest('.nv-info')!;
  expect(caixa.previousElementSibling?.classList.contains('nv-vistas')).toBe(true);
  expect(i.tagName).toBe('BUTTON');
  expect(i.getAttribute('aria-label')).toBe('Sobre a tela Assuntos');
  const dica = document.getElementById(i.getAttribute('aria-describedby')!)!;
  expect(dica.getAttribute('role')).toBe('tooltip');
  expect(dica.textContent).toBe('Cada assunto é uma conversa com o Claude sobre uma tarefa. A cor da faixa é a conta, e a primeira linha do cartão diz o que está acontecendo de verdade agora.');
  expect(dica.querySelector('b')?.textContent).toBe('A cor da faixa é a conta');
  // A dica aparece com o foco e com o ponteiro, e o Esc a fecha.
  expect(caixa.classList.contains('aberta')).toBe(false);
  await act(async () => i.focus());
  expect(caixa.classList.contains('aberta')).toBe(true);
  await act(async () => void i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  expect(caixa.classList.contains('aberta')).toBe(false);
  await ponteiro(caixa, 'pointerover');
  expect(caixa.classList.contains('aberta')).toBe(true);
  await ponteiro(caixa, 'pointerout');
  expect(caixa.classList.contains('aberta')).toBe(false);
  // No toque: abre com o toque no "i" e fecha com o toque fora.
  await clicar(i);
  expect(caixa.classList.contains('aberta')).toBe(true);
  await act(async () => void document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' })));
  expect(caixa.classList.contains('aberta')).toBe(false);

  // As outras telas ficam como estavam: o título grande e a frase embaixo, sem o "i".
  await clicar(div.querySelector('.nv-lado [data-tela="maquinas"]'));
  const maquinas = div.querySelector<HTMLElement>('#vista-maquinas')!;
  expect(maquinas.classList.contains('enxuta')).toBe(false);
  expect(maquinas.querySelector('.nv-cab h1')?.textContent).toBe('Máquinas');
  expect(maquinas.querySelector('.nv-cab p')?.textContent).toContain('a versão do Quadro de cada uma');
  expect(maquinas.querySelector('[data-dica-da-tela]')).toBeNull();
});

test('a janela estreita: a barra de baixo com as 3 seções; tocar numa leva à primeira tela dela, que mostra as outras da seção', async () => {
  largura = 390;
  const div = await montar(<App />);
  const baixo = [...div.querySelectorAll<HTMLAnchorElement>('.nv-baixo a')];
  expect(baixo.map((a) => a.textContent?.replace(/\d+$/, ''))).toEqual(['Agora', 'Código', 'Máquinas']);
  expect(baixo[0]!.getAttribute('aria-current')).toBe('page');
  await clicar(baixo[2]);
  expect(caminho(div)).toBe('Máquinas e contas › Máquinas');
  expect(div.querySelector('.nv-baixo [data-secao="maquinas"]')?.getAttribute('aria-current')).toBe('page');
  const sub = [...div.querySelectorAll<HTMLAnchorElement>('#vista-maquinas .nv-sub a')];
  expect(sub.map((a) => a.textContent)).toEqual(['Máquinas', 'Contas e custos']);
  await clicar(sub[1]);
  expect(caminho(div)).toBe('Máquinas e contas › Contas e custos');
  // A barra de baixo fica fora da área que rola (não cobre o conteúdo): é irmã da casca, não filha da tela.
  expect(div.querySelector('.nv-baixo')!.parentElement).toBe(div.querySelector('.nv-casca')!.parentElement);
  expect(div.querySelector('main .nv-baixo')).toBeNull();
});

test('a paleta acha as telas pelo nome', async () => {
  const div = await montar(<App />);
  await act(async () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })));
  await esperar();
  const campo = document.querySelector<HTMLInputElement>('[data-paleta] input')!;
  const definir = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  const buscar = async (t: string) => {
    await act(async () => {
      definir.call(campo, t);
      campo.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await esperar();
    return document.querySelector<HTMLElement>('[data-paleta] [role="option"]')?.dataset.chave;
  };
  expect(await buscar('issues e prs')).toBe('aba:issues');
  expect(await buscar('espera voce')).toBe('aba:espera');
  expect(await buscar('contas e custos')).toBe('aba:contas');
  expect(await buscar('por estado')).toBe('aba:lista');
  expect(div).toBeTruthy();
});
