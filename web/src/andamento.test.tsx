// @vitest-environment jsdom
// As conversas em andamento no App inteiro, num DOM simulado com a API de mentira: a faixa embaixo do topo (quem entra,
// a ordem, o sinal de cada uma, a dica, a ficha do assunto aberto, o clique que abre o painel e tira o filtro de
// máquina, o "novo" que some depois de aberto, o "+N" com a lista inteira) e a seção "Em andamento" da barra lateral (a
// mesma lista, nos três estados da barra). Nada é enviado.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, ContaComUso, MaquinaInfo, Quadro as DadosQuadro } from '../../compartilhado/tipos.ts';
import { App } from './App.tsx';
import { CHAVE_VISTOS } from './navegacao/andamento.ts';
import { ABRIR_MS } from './navegacao/BarraLateral.tsx';
import { limparPedidos } from './paleta/pedidos.ts';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const conta = (id: string, nome: string): ContaComUso => ({ id, nome, sigla: nome.slice(0, 2), cor: id, pasta: `/contas/${id}`, app: false, uso: { contaId: id, lidoEm: null, h5: 40, semana: 70, h5ZeraEm: null, semanaZeraEm: null, outras: [] } });
const CONTAS = [conta('pessoal', 'Pessoal'), conta('trabalho', 'Trabalho')];

function assunto(id: string, titulo: string, mais: Partial<Assunto> = {}): Assunto {
  return {
    id,
    sessionId: id,
    titulo,
    tituloEditado: true,
    objetivo: null,
    objetivoEm: null,
    estado: 'parada',
    processo: false,
    contaId: 'pessoal',
    contas: ['pessoal'],
    repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' },
    cwd: '/r/loja',
    branch: `assunto/${id}`,
    maquina: 'Notebook',
    pai: null,
    filhas: [],
    pos: null,
    cor: null,
    agora: '',
    primeiraData: ha(600),
    ultimaData: ha(3 * 24 * 60),
    mensagens: 3,
    origem: 'interativa',
    prs: { total: 0, mergeados: 0 },
    artefatos: 0,
    antiga: false,
    quadro: true,
    aprovacoes: 0,
    ...mais,
  };
}

const PARADO = assunto('parado', 'Arrumar o login');
const PEDE = assunto('pede', 'Dependências do checkout', { estado: 'esperando', aprovacoes: 1, precisa: [{ tipo: 'permissao', texto: 'aprovar 1 comando: Bash · npm test', desde: ha(5) }] });
const DECIDE = assunto('decide', 'Aviso de decisão pendente', { estado: 'esperando', contaId: 'trabalho', precisa: [{ tipo: 'pergunta', texto: 'Onde mostrar o aviso', desde: ha(2), opcoes: ['No cartão', 'No painel'] }] });
const TRABALHA = assunto('trabalha', 'Mapear regras e telas de entregas', { estado: 'trabalhando', processo: true, primeiraData: ha(300), ultimaData: ha(1) });
const FUNDO = assunto('fundo', 'Avisos de estoque baixo na loja', { estado: 'aguardando-mensagem', primeiraData: ha(100), segundoPlano: { n: 1, descricao: 'vigia dos testes', desde: ha(40) } });
const TERMINOU = assunto('terminou', 'E-mail de boas-vindas', { estado: 'aguardando-mensagem', ultimaData: ha(12) });
/** Um assunto do Servidor (a máquina pareada), trabalhando: no quadro juntado o id dele é `servidor:la`. */
const DO_SERVIDOR = assunto('la', 'Fechar o estoque no Servidor', { estado: 'trabalhando', processo: true, maquina: 'Servidor', primeiraData: ha(50), ultimaData: ha(0) });
const VIVOS = [PARADO, TERMINOU, TRABALHA, DECIDE, FUNDO, PEDE];

const quadroCom = (assuntos: Assunto[], doServidor: Assunto[] = []): DadosQuadro => {
  const base = { geradoEm: new Date().toISOString(), simular: true, contas: CONTAS, ocultos: { headless: 0, antigas: 0, arquivadas: 0 }, fechados: 0, dias: 14 };
  const maquinas: MaquinaInfo[] = [
    { id: 'local', nome: 'Notebook', local: true, estado: 'ligada', vistoEm: null, host: null, motivo: null },
    { id: 'servidor', nome: 'Servidor', local: false, estado: 'ligada', vistoEm: null, host: 'servidor', motivo: null, quadro: { ...base, maquina: 'Servidor', assuntos: doServidor, varredura: { total: doServidor.length, lidos: doServidor.length, concluida: true } } } as unknown as MaquinaInfo,
  ];
  return { ...base, maquina: 'Notebook', assuntos, varredura: { total: assuntos.length, lidos: assuntos.length, concluida: true }, maquinas } as unknown as DadosQuadro;
};

let quadroDaApi: DadosQuadro = quadroCom([PARADO]);
const montadas: (() => void)[] = [];
/** A largura de cada ficha e a da faixa, para o "+N" (o jsdom não tem layout): 0 deixa tudo com tamanho zero. */
let medidas = { ficha: 0, faixa: 0 };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  limparPedidos();
  medidas = { ficha: 0, faixa: 0 };
  quadroDaApi = quadroCom([PARADO]);
  // A pessoa usa este navegador desde ontem: o que terminou depois disso e ela não abriu é novo.
  localStorage.setItem(CHAVE_VISTOS, JSON.stringify({ base: ha(24 * 60), ids: {} }));
  history.replaceState(null, '', '/');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
  fingirFluxo();
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
    if ((init?.method ?? 'GET') === 'POST') return json({ ok: true, simulado: true, mensagem: 'Simulação: nada foi feito.' });
    if (url.split('?')[0] === '/api/quadro') return json(quadroDaApi);
    return json({ erro: 'não há' }, 404);
  });
  // As fichas da faixa, uma ao lado da outra, e a faixa com a largura pedida.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const caixa = (esq: number, largura: number) => ({ left: esq, right: esq + largura, top: 0, bottom: 22, width: largura, height: 22, x: esq, y: 0, toJSON: () => ({}) }) as DOMRect;
    if (this.matches('.and-rol')) return caixa(0, medidas.faixa);
    const li = this.matches('.and-rol .and-i') ? this.closest('li') : null;
    if (li) return caixa([...li.parentElement!.children].indexOf(li) * medidas.ficha, medidas.ficha);
    return caixa(0, 0);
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
const tecla = (el: Element, key: string) => act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
const faixa = (div: HTMLElement) => div.querySelector<HTMLElement>('nav.and-faixa');
const fichas = (raiz: Element | null, seletor = '.and-i') => [...(raiz?.querySelectorAll<HTMLButtonElement>(seletor) ?? [])];
const resumo = (lista: HTMLButtonElement[]) => lista.map((f) => [f.dataset.andamento, f.dataset.sinal, f.querySelector('.and-t')?.textContent, f.querySelector('.and-s em')?.textContent]);
const telaAVista = (div: HTMLElement) => [...div.querySelectorAll<HTMLElement>('section.nv-tela')].filter((s) => !s.hidden).map((s) => s.dataset.telaVista);
const painelAberto = () => document.querySelector('aside.panel') !== null;

const ESPERADO = [
  ['pede', 'pede', 'Dependências do checkout', 'aprovação'],
  ['decide', 'pede', 'Aviso de decisão pendente', 'decisão'],
  ['trabalha', 'trabalha', 'Mapear regras e telas de entregas', 'trabalhando'],
  ['fundo', 'fundo', 'Avisos de estoque baixo na loja', '2º plano'],
  ['servidor:la', 'trabalha', 'Fechar o estoque no Servidor', 'trabalhando'],
  ['terminou', 'novo', 'E-mail de boas-vindas', 'novo'],
];

test('sem nenhuma conversa em andamento, a faixa não existe e a barra lateral não tem a seção', async () => {
  const div = await montar(<App />);
  expect(div.querySelector('.nv-lado')).not.toBeNull();
  expect(faixa(div)).toBeNull();
  expect(div.querySelector('.nv-and')).toBeNull();
});

test('a faixa embaixo do topo: uma ficha por conversa viva, quem precisa da pessoa na frente, depois quem trabalha e quem terminou sem ser aberto; cada uma com a conta, o título e o sinal', async () => {
  quadroDaApi = quadroCom(VIVOS, [DO_SERVIDOR]);
  const div = await montar(<App />);
  const nav = faixa(div)!;
  // Uma `nav` com nome, entre o topo e o resto da página, em qualquer tela (o início é Espera você).
  expect(telaAVista(div)).toEqual(['espera']);
  expect(nav.getAttribute('aria-label')).toBe('Conversas em andamento: 6, 2 precisam de você');
  expect(nav.previousElementSibling?.matches('header.top')).toBe(true);
  expect(nav.nextElementSibling?.matches('.nv-casca')).toBe(true);
  const lista = fichas(nav);
  expect(resumo(lista)).toEqual(ESPERADO);
  // Cada ficha é um botão com a bolinha da conta (a cor dela), e a dica com o título, o estado por extenso, o tempo, a
  // conta e a máquina.
  for (const f of lista) expect([f.tagName, f.type, f.querySelector('.and-c') !== null]).toEqual(['BUTTON', 'button', true]);
  expect(lista[0]!.querySelector<HTMLElement>('.and-c')!.style.getPropertyValue('--c')).toBe('var(--a-pessoal)');
  expect(lista[1]!.querySelector<HTMLElement>('.and-c')!.style.getPropertyValue('--c')).toBe('var(--a-trabalho)');
  expect(lista[0]!.title).toBe('Dependências do checkout\nPrecisa de você: 1 aprovação, há 5 min\nConta Pessoal · Notebook');
  expect(lista[0]!.getAttribute('aria-label')).toBe('Dependências do checkout: Precisa de você: 1 aprovação, há 5 min. Conta Pessoal · Notebook');
  expect(lista[3]!.title).toBe('Avisos de estoque baixo na loja\nEsperando 1 tarefa em segundo plano, há 40 min\nConta Pessoal · Notebook');
  expect(lista[4]!.title).toContain('Conta Pessoal · Servidor · Servidor');
  expect(lista[5]!.title).toContain('Terminou, e você ainda não abriu (aguardando sua mensagem), há 12 min');
  // Nenhuma está marcada: não há painel aberto.
  expect(lista.filter((f) => f.hasAttribute('aria-current'))).toEqual([]);
  // O assunto parado há dias não entra.
  expect(nav.textContent).not.toContain('Arrumar o login');
});

test('clicar numa ficha abre o painel do assunto no Mapa, de qualquer tela, e a ficha dele fica marcada', async () => {
  quadroDaApi = quadroCom(VIVOS, [DO_SERVIDOR]);
  const div = await montar(<App />);
  expect(telaAVista(div)).toEqual(['espera']);
  expect(painelAberto()).toBe(false);
  await clicar(fichas(faixa(div)).find((f) => f.dataset.andamento === 'trabalha'));
  await esperar(120);
  expect(location.hash).toBe('#/agora/assuntos?v=mapa');
  expect(painelAberto()).toBe(true);
  const marcadas = () => fichas(div, '.and-i[aria-current]').map((f) => [f.dataset.andamento, f.closest('.and-faixa') ? 'faixa' : 'barra']);
  expect(marcadas()).toEqual([
    ['trabalha', 'faixa'],
    ['trabalha', 'barra'],
  ]);
  // O clique de teclado (Enter na ficha) deixa o foco na ficha: quem anda por elas com o teclado continua de onde estava.
  const ficha = fichas(faixa(div)).find((f) => f.dataset.andamento === 'fundo')!;
  await act(async () => ficha.focus());
  await clicar(ficha);
  expect(document.activeElement).toBe(ficha);
  // Já no Mapa, outra ficha troca o painel na hora.
  await clicar(fichas(faixa(div)).find((f) => f.dataset.andamento === 'pede'));
  expect(marcadas().map(([id]) => id)).toEqual(['pede', 'pede']);
});

test('o clique tira o filtro de máquina que esconderia o assunto', async () => {
  quadroDaApi = quadroCom(VIVOS, [DO_SERVIDOR]);
  history.replaceState(null, '', '/#/agora/assuntos?v=mapa');
  const div = await montar(<App />);
  // O filtro no Servidor: os assuntos do Notebook saem do mapa, mas continuam na faixa (ela é de todas as máquinas).
  const filtro = div.querySelector<HTMLSelectElement>('select[aria-label="Filtrar por máquina"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(filtro, 'servidor');
    filtro.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(filtro.value).toBe('servidor');
  expect(div.querySelector('.nv-vistas .count')?.textContent).toBe('1');
  expect(fichas(faixa(div))).toHaveLength(6);
  await clicar(fichas(faixa(div)).find((f) => f.dataset.andamento === 'decide'));
  expect(div.querySelector('.nv-vistas .count')?.textContent).toBe('7');
  expect(painelAberto()).toBe(true);
  expect(fichas(faixa(div), '.and-i[aria-current]').map((f) => f.dataset.andamento)).toEqual(['decide']);
});

test('o "novo" some quando a pessoa abre o assunto, e a marca fica guardada no navegador (só o id e a data)', async () => {
  quadroDaApi = quadroCom([PARADO, TERMINOU, TRABALHA]);
  history.replaceState(null, '', '/#/agora/assuntos?v=mapa');
  const div = await montar(<App />);
  expect(resumo(fichas(faixa(div))).map(([id, sinal]) => [id, sinal])).toEqual([
    ['trabalha', 'trabalha'],
    ['terminou', 'novo'],
  ]);
  await clicar(fichas(faixa(div)).find((f) => f.dataset.andamento === 'terminou'));
  expect(painelAberto()).toBe(true);
  expect(fichas(faixa(div)).map((f) => f.dataset.andamento)).toEqual(['trabalha']);
  const guardado = JSON.parse(localStorage.getItem(CHAVE_VISTOS)!) as { ids: Record<string, string> };
  expect(guardado.ids).toEqual({ terminou: TERMINOU.ultimaData });
  expect(localStorage.getItem(CHAVE_VISTOS)).not.toContain('boas-vindas');
  // Em outra tela o painel não está à vista: nenhuma ficha fica marcada (o assunto continua escolhido no Mapa, e a
  // marca volta com ele).
  await clicar(div.querySelector('.nv-lado [data-tela="issues"]'));
  expect(telaAVista(div)).toEqual(['issues']);
  expect(fichas(div, '.and-i[aria-current]')).toEqual([]);
  await clicar(div.querySelector('.nv-lado [data-tela="assuntos"]'));
  expect(painelAberto()).toBe(true);
  // Fechado o painel, continua vista: outra página deste navegador também não a mostra como nova.
  await tecla(document.body, 'Escape');
  expect(painelAberto()).toBe(false);
  expect(fichas(faixa(div)).map((f) => f.dataset.andamento)).toEqual(['trabalha']);
  for (const desmontar of montadas.splice(0)) act(desmontar);
  const outra = await montar(<App />);
  expect(fichas(faixa(outra)).map((f) => f.dataset.andamento)).toEqual(['trabalha']);
});

test('com mais fichas do que cabem, o "+N" diz quantas ficaram fora da vista e abre a lista inteira, por grupo; Esc fecha e devolve o foco', async () => {
  quadroDaApi = quadroCom(VIVOS, [DO_SERVIDOR]);
  // Cabem quatro fichas de 100 px numa faixa de 400 px: duas ficam de fora.
  medidas = { ficha: 100, faixa: 400 };
  const div = await montar(<App />);
  const mais = () => div.querySelector<HTMLButtonElement>('[data-andamento-mais]');
  expect(mais()?.textContent).toBe('+2');
  expect(mais()!.getAttribute('aria-expanded')).toBe('false');
  expect(mais()!.getAttribute('aria-label')).toBe('Mais 2 fora da vista: abrir a lista das 6 conversas em andamento');
  expect(div.querySelector('.and-tudo')).toBeNull();
  await clicar(mais());
  const tudo = div.querySelector<HTMLElement>('.and-tudo')!;
  expect(mais()!.getAttribute('aria-expanded')).toBe('true');
  expect([tudo.getAttribute('role'), tudo.getAttribute('aria-label')]).toEqual(['dialog', 'Todas as conversas em andamento']);
  expect([...tudo.querySelectorAll('[role="group"]')].map((g) => [g.getAttribute('aria-label'), fichas(g).map((f) => f.dataset.andamento)])).toEqual([
    ['Precisam de você', ['pede', 'decide']],
    ['Trabalhando', ['trabalha', 'fundo', 'servidor:la']],
    ['Terminaram, e você ainda não abriu', ['terminou']],
  ]);
  // O foco entra na lista; as setas andam por ela; Esc fecha, devolve o foco ao "+N" e não fecha mais nada.
  expect((document.activeElement as HTMLElement).dataset.andamento).toBe('pede');
  await tecla(document.activeElement!, 'ArrowDown');
  expect((document.activeElement as HTMLElement).dataset.andamento).toBe('decide');
  await tecla(document.activeElement!, 'End');
  expect((document.activeElement as HTMLElement).dataset.andamento).toBe('terminou');
  await tecla(document.activeElement!, 'Escape');
  expect(div.querySelector('.and-tudo')).toBeNull();
  expect(document.activeElement).toBe(mais());
  // Escolher um assunto na lista abre o painel dele e fecha a lista.
  await clicar(mais());
  await clicar(fichas(div.querySelector('.and-tudo')).find((f) => f.dataset.andamento === 'servidor:la'));
  await esperar(120);
  expect(div.querySelector('.and-tudo')).toBeNull();
  expect(painelAberto()).toBe(true);
  expect(fichas(faixa(div), '.and-rol .and-i[aria-current]').map((f) => f.dataset.andamento)).toEqual(['servidor:la']);
});

test('cabendo todas, não há "+N"', async () => {
  quadroDaApi = quadroCom(VIVOS, [DO_SERVIDOR]);
  medidas = { ficha: 100, faixa: 900 };
  const div = await montar(<App />);
  expect(fichas(faixa(div))).toHaveLength(6);
  expect(div.querySelector('[data-andamento-mais]')).toBeNull();
});

test('a barra lateral: a seção "Em andamento" com a mesma lista e o mesmo item da faixa, no trilho, aberta pelo ponteiro e fixada', async () => {
  quadroDaApi = quadroCom(VIVOS, [DO_SERVIDOR]);
  const div = await montar(<App />);
  const lado = () => div.querySelector<HTMLElement>('.nv-lado')!;
  const secao = () => lado().querySelector<HTMLElement>('.nv-and')!;
  const conferir = (estado: string) => {
    expect([secao().getAttribute('role'), secao().getAttribute('aria-label')], estado).toEqual(['group', 'Conversas em andamento: 6']);
    expect(resumo(fichas(secao())), estado).toEqual(ESPERADO);
    // O mesmo item da faixa: o mesmo nome para o leitor de tela e a mesma dica (é o que sobra no trilho, só com o sinal).
    const daFaixa = fichas(faixa(div));
    expect(fichas(secao()).map((f) => [f.getAttribute('aria-label'), f.title]), estado).toEqual(daFaixa.map((f) => [f.getAttribute('aria-label'), f.title]));
    // Fica entre os itens de navegação e o rodapé.
    expect([secao().previousElementSibling?.className, secao().nextElementSibling?.className], estado).toEqual(['nv-grupos', 'nv-pe']);
  };
  expect(lado().className).toBe('nv-lado trilho');
  conferir('no trilho');
  await act(async () => void lado().dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })));
  await esperar(ABRIR_MS + 60);
  expect(lado().className).toBe('nv-lado flutua');
  conferir('aberta pelo ponteiro');
  await clicar(div.querySelector('[data-alfinete]'));
  expect(lado().className).toBe('nv-lado');
  conferir('fixada');
  // O clique numa linha abre o painel, como na faixa.
  await clicar(fichas(secao()).find((f) => f.dataset.andamento === 'fundo'));
  await esperar(120);
  expect(painelAberto()).toBe(true);
  expect(fichas(secao(), '.and-i[aria-current]').map((f) => f.dataset.andamento)).toEqual(['fundo']);
});
