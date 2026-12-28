// @vitest-environment jsdom
// O fio abre na última mensagem da pessoa: quando o Claude fez algo depois dela, ela fica no topo da área visível;
// senão o fio abre no fim, como sempre. Os dois botões do canto ("Ir para o fim", com a conta do que chegou, e "Sua
// última mensagem"), a mensagem nova que não puxa quem não está no fim, a releitura que não tira o trecho até a
// mensagem da pessoa e a rolagem animada só com movimento permitido. O jsdom não tem layout: cada evento do fio mede
// 100 px, a caixa 300 px, e a posição fica numa variável. A API e os eventos do servidor são de mentira.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Capitulo, EventoFio, Fio as DadosFio } from '../../compartilhado/tipos.ts';
import { Fio } from './painel/Fio.tsx';
import { ancoraDaPagina, ehAtalhoDaUltimaMensagem, juntarRelida, ladoDe, mensagensDepoisDe, topoParaAncora } from './painel/fio.ts';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ALTURA = 300;
const TOPO_DA_CAIXA = 50;
let topo = 0;
let pedidos: string[] = [];
let respostas: (url: URL) => DadosFio = () => ({ capitulo: 0, eventos: [], haAnteriores: false, proximoAntes: null, vivo: false });
let ouvintes: Map<string, (e: { data: string }) => void>[] = [];
const montadas: (() => void)[] = [];

const ev = (k: 'u' | 'a' | 't' | 'c', id: string, extra: Record<string, unknown> = {}): EventoFio =>
  ({ id, pos: 0, em: '2026-12-10T10:00:00.000Z', k, txt: `${k} ${id}`, ...(k === 'u' ? { origem: 'humano', cortado: false } : k === 'a' ? { cortado: false } : k === 't' ? { ferramenta: 'Read' } : {}), ...extra }) as EventoFio;
const pagina = (eventos: EventoFio[], extra: Partial<DadosFio> = {}): DadosFio => ({ capitulo: 0, eventos, haAnteriores: false, proximoAntes: null, vivo: false, ...extra });
const cap = (indice: number): Capitulo => ({ indice, titulo: `Parte ${indice + 1}`, inicioEm: null, mensagens: null, compactado: indice > 0, manual: false });
const eventosNaTela = () => [...document.querySelectorAll('.thread .ev')];
const maximo = () => Math.max(0, eventosNaTela().length * 100 - ALTURA);

beforeEach(() => {
  topo = 0;
  pedidos = [];
  ouvintes = [];
  fingirFluxo(class {
    mapa = new Map<string, (e: { data: string }) => void>();
    constructor() {
      ouvintes.push(this.mapa);
    }
    addEventListener(tipo: string, fn: (e: { data: string }) => void) {
      this.mapa.set(tipo, fn);
    }
    close() {}
  });
  vi.stubGlobal('fetch', async (url: string) => {
    pedidos.push(url);
    return new Response(JSON.stringify(respostas(new URL(url, 'http://quadro.invalid'))), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  // O layout de mentira: a caixa do fio tem 300 px e cada evento, 100 px.
  const doFio = (el: Element) => el.classList.contains('thread');
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get(this: HTMLElement) {
      return doFio(this) ? topo : 0;
    },
    set(this: HTMLElement, v: number) {
      if (doFio(this)) topo = Math.max(0, Math.min(v, maximo()));
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get(this: HTMLElement) { return doFio(this) ? ALTURA : 0; } });
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get(this: HTMLElement) { return doFio(this) ? eventosNaTela().length * 100 : 0; } });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const i = eventosNaTela().indexOf(this);
    const cima = doFio(this) ? TOPO_DA_CAIXA : i < 0 ? 0 : TOPO_DA_CAIXA + i * 100 - topo;
    const altura = doFio(this) ? ALTURA : i < 0 ? 0 : 100;
    return { top: cima, bottom: cima + altura, left: 0, right: 0, width: 0, height: altura, x: 0, y: cima, toJSON: () => ({}) };
  });
});
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  for (const p of ['scrollTop', 'clientHeight', 'scrollHeight', 'scrollTo']) Reflect.deleteProperty(HTMLElement.prototype, p);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const esperar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function montar(el: ReactElement) {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  await esperar();
  return { div, raiz };
}
const fio = (extra: Partial<Parameters<typeof Fio>[0]> = {}) => <Fio id="s1" capitulos={[cap(0)]} versao={0} contas={[]} contaId="c" {...extra} />;
const botao = (tipo: 'fim' | 'ancora') => document.querySelector<HTMLButtonElement>(`.fio-ir [data-ir="${tipo}"]`);
/** A pessoa rola o fio até `v` (o navegador avisa com o evento `scroll`). */
async function rolar(v: number): Promise<void> {
  topo = Math.max(0, Math.min(v, maximo()));
  await act(async () => void document.querySelector('.thread')!.dispatchEvent(new Event('scroll')));
}
async function clicar(el: Element | null): Promise<void> {
  expect(el, 'botão para clicar').toBeTruthy();
  await act(async () => void (el as HTMLElement).click());
  // O navegador avisa a rolagem que o clique causou.
  await act(async () => void document.querySelector('.thread')!.dispatchEvent(new Event('scroll')));
}
/** O servidor empurra eventos ao vivo do fio (SSE). */
async function aoVivo(eventos: EventoFio[]): Promise<void> {
  await act(async () => {
    for (const mapa of ouvintes) mapa.get('fio')?.({ data: JSON.stringify({ id: 's1', eventos }) });
  });
  await esperar(40);
}

test('a lógica pura: a âncora de uma página, a página relida que entra no fim, o que chegou e o lado da mensagem', () => {
  const evs = [ev('u', '1'), ev('a', '2'), ev('u', '3'), ev('a', '4'), ev('t', '5'), ev('u', '6', { origem: 'sdk' }), ev('a', '7')];
  // O pedido automático do SDK não é a pessoa; conta o que o Claude fez (textos e ações) e, à parte, só os textos.
  expect(ancoraDaPagina(evs, 2)).toEqual({ capitulo: 2, id: '3', depois: 3, mensagens: 2 });
  expect(ancoraDaPagina([ev('u', '1', { origem: 'sdk' }), ev('a', '2')], 0)).toBeNull();
  expect(ancoraDaPagina([ev('a', '1'), ev('u', '2', { origem: 'terminal' })], 0)).toEqual({ capitulo: 0, id: '2', depois: 0, mensagens: 0 });

  const tela = [ev('u', '1'), ev('a', '2'), ev('a', '3')];
  expect(juntarRelida(tela, [ev('a', '3'), ev('a', '4')])!.map((e) => e.id)).toEqual(['1', '2', '3', '4']);
  // O que a página relida traz vale sobre o que a tela tinha dali em diante (o evento ao vivo que virou o da transcrição).
  expect(juntarRelida(tela, [ev('a', '2', { txt: 'novo' }), ev('a', '9')])!.map((e) => e.txt)).toEqual(['u 1', 'novo', 'a 9']);
  expect(juntarRelida(tela, [ev('a', '8')])).toBeNull();
  expect(juntarRelida(tela, [])).toEqual([]);

  expect(mensagensDepoisDe([ev('a', '1'), ev('t', '2'), ev('a', '3'), ev('a', '4')], '1')).toBe(2);
  expect(mensagensDepoisDe([ev('a', '3')], 'sumiu')).toBe(0);

  const caixa = { top: 100, bottom: 400 };
  expect(ladoDe({ top: 0, bottom: 90 }, caixa)).toBe('acima');
  expect(ladoDe({ top: 420, bottom: 500 }, caixa)).toBe('abaixo');
  expect(ladoDe({ top: 80, bottom: 130 }, caixa)).toBeNull();
  // Para onde o fio rola: o topo da mensagem no topo da área visível, com a margem...
  const base = { rolado: 400, topoDaCaixa: 50, alturaDaCaixa: 300, margem: 8 };
  expect(topoParaAncora({ ...base, topoDaMensagem: 250, alturaDaMensagem: 60 })).toBe(592);
  expect(topoParaAncora({ ...base, topoDaMensagem: 250, alturaDaMensagem: 120 })).toBe(592);
  // ... e a mensagem alta (mais de 40% da área visível) fica só com o fim à vista: o resto é para o que o Claude fez.
  expect(topoParaAncora({ ...base, topoDaMensagem: 250, alturaDaMensagem: 900 })).toBe(592 + 780);
  expect(topoParaAncora({ ...base, alturaDaCaixa: 100, topoDaMensagem: 250, alturaDaMensagem: 200 })).toBe(592 + 104);
});

test('com novidade do Claude depois da última mensagem da pessoa, o fio abre nela, e "Ir para o fim" conta as mensagens', async () => {
  const eventos = [ev('a', '0'), ev('u', 'pessoa'), ev('a', '2'), ev('t', '3'), ev('a', '4'), ev('a', '5'), ev('a', '6'), ev('a', '7')];
  respostas = () => pagina(eventos, { ancora: { capitulo: 0, id: 'pessoa', depois: 6, mensagens: 5 } });
  const subiu = vi.fn();
  await montar(fio({ aoRolarParaCima: subiu }));
  // A primeira leitura pede a página até a mensagem da pessoa.
  expect(pedidos).toEqual(['/api/assuntos/s1/fio?capitulo=0&ancora=1']);
  // A mensagem (o segundo evento, a 100 px) fica no topo da área visível, com 8 px de margem; não é o fim (500).
  expect(document.querySelector('[data-ancora]')!.textContent).toContain('u pessoa');
  expect(topo).toBe(92);
  expect(botao('ancora')).toBeNull();
  expect(botao('fim')!.textContent).toBe('Ir para o fim ↓5');
  expect(botao('fim')!.getAttribute('aria-label')).toBe('Ir para o fim: 5 mensagens novas do Claude');

  // A pessoa desce até o fim: o "Ir para o fim" sai e aparece o caminho de volta à mensagem dela.
  await rolar(500);
  expect(botao('fim')).toBeNull();
  expect(botao('ancora')!.textContent).toBe('↑ Sua última mensagem');
  await clicar(botao('ancora'));
  expect(topo).toBe(92);
  expect(botao('ancora')).toBeNull();
  // A conta zerou quando a pessoa chegou ao fim: voltar não a traz de volta.
  expect(botao('fim')!.textContent).toBe('Ir para o fim ↓');
  await clicar(botao('fim'));
  expect(topo).toBe(500);
  // Abrir na mensagem e os dois botões não são a pessoa subindo: os Detalhes não recolhem. Subir à mão, sim.
  expect(subiu).not.toHaveBeenCalled();
  await rolar(300);
  expect(subiu).toHaveBeenCalledTimes(1);
});

test('a tecla U volta à última mensagem da pessoa, como o botão; não vale num campo de texto, no terminal, num diálogo nem com Cmd, Ctrl ou Alt', async () => {
  const tecla = (extra: Partial<KeyboardEventInit> = {}, alvo: EventTarget = document.body) => act(async () => void alvo.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', bubbles: true, cancelable: true, ...extra })));
  respostas = () => pagina([ev('a', '0'), ev('u', 'pessoa'), ev('a', '2'), ev('a', '3'), ev('a', '4'), ev('a', '5'), ev('a', '6'), ev('a', '7')], { ancora: { capitulo: 0, id: 'pessoa', depois: 6, mensagens: 6 } });
  await montar(fio());
  await rolar(500);
  expect(botao('ancora')!.title).toContain('tecla U');
  // Com o foco num campo (a pessoa está escrevendo), no terminal ou num diálogo, a letra é só uma letra.
  const campo = document.body.appendChild(document.createElement('textarea'));
  const terminal = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'xterm' }));
  const dialogo = document.body.appendChild(document.createElement('div'));
  dialogo.setAttribute('aria-modal', 'true');
  const dentro = dialogo.appendChild(document.createElement('button'));
  for (const alvo of [campo, terminal, dentro]) await tecla({}, alvo);
  for (const extra of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { repeat: true }, { key: 'x' }]) await tecla(extra);
  expect(topo).toBe(500);
  await tecla();
  expect(topo).toBe(92);
  await rolar(500);
  await tecla({ key: 'U', shiftKey: true });
  expect(topo).toBe(92);
  expect(ehAtalhoDaUltimaMensagem({ key: 'u', metaKey: false, ctrlKey: false, altKey: false, target: null })).toBe(true);
});

test('com um pedido de permissão esperando a pessoa, o fio abre no fim (o "Aprovar" à vista), com o caminho de volta à mensagem dela', async () => {
  const pedido = (situacao: string) => ({ id: 'p1', pos: 0, em: '2026-12-10T10:00:00.000Z', k: 'p', txt: 'npm test', ferramenta: 'Bash', pedidoId: 'p1', situacao }) as unknown as EventoFio;
  const eventos = (situacao: string) => [ev('a', '0'), ev('u', 'pessoa'), ev('a', '2'), ev('t', '3'), ev('a', '4'), ev('a', '5'), ev('a', '6'), pedido(situacao)];
  respostas = () => pagina(eventos('pendente'), { ancora: { capitulo: 0, id: 'pessoa', depois: 6, mensagens: 4 } });
  await montar(fio());
  // O que a pessoa precisa fazer está no fim: é lá que o fio abre, como antes.
  expect(topo).toBe(500);
  expect(botao('fim')).toBeNull();
  expect(botao('ancora')!.textContent).toBe('↑ Sua última mensagem');
  await clicar(botao('ancora'));
  expect(topo).toBe(92);

  // O pedido já decidido não segura nada: o fio abre na mensagem da pessoa.
  for (const desmontar of montadas.splice(0)) act(desmontar);
  topo = 0;
  respostas = () => pagina(eventos('aprovado'), { ancora: { capitulo: 0, id: 'pessoa', depois: 6, mensagens: 4 } });
  await montar(fio());
  expect(topo).toBe(92);
});

test('sem novidade depois da mensagem da pessoa, ou só com o pedido automático do SDK, o fio abre no fim, como sempre', async () => {
  respostas = () => pagina([ev('a', '0'), ev('a', '1'), ev('a', '2'), ev('a', '3'), ev('u', 'pessoa')], { ancora: { capitulo: 0, id: 'pessoa', depois: 0, mensagens: 0 } });
  await montar(fio());
  expect(topo).toBe(200);
  expect(botao('fim')).toBeNull();
  expect(botao('ancora')).toBeNull();
  // Subindo, a mensagem (a última do fio) fica para baixo: o botão aponta para lá.
  await rolar(0);
  expect(botao('ancora')!.textContent).toBe('↓ Sua última mensagem');
  expect(botao('fim')!.textContent).toBe('Ir para o fim ↓');

  for (const desmontar of montadas.splice(0)) act(desmontar);
  topo = 0;
  respostas = () => pagina([ev('u', 'auto', { origem: 'sdk' }), ev('a', '1'), ev('a', '2'), ev('a', '3'), ev('a', '4')], { ancora: null });
  await montar(fio());
  expect(topo).toBe(200);
  expect(document.querySelector('[data-ancora]')).toBeNull();
  await rolar(0);
  expect(botao('ancora')).toBeNull();
});

test('servidor de antes (sem o campo `ancora`): vale a mensagem da pessoa que estiver na página', async () => {
  respostas = () => pagina([ev('u', 'pessoa'), ev('a', '1'), ev('a', '2'), ev('a', '3'), ev('a', '4'), ev('a', '5')]);
  await montar(fio());
  expect(topo).toBe(0);
  expect(botao('fim')!.textContent).toBe('Ir para o fim ↓5');
});

test('a mensagem da pessoa num capítulo anterior: o capítulo abre, é lido até ela, e o fio vai até lá', async () => {
  respostas = (url) =>
    url.searchParams.get('capitulo') === '1'
      ? pagina([ev('c', 'c1'), ev('a', 'r2'), ev('a', 'r3')], { capitulo: 1, ancora: { capitulo: 0, id: 'pessoa', depois: 3, mensagens: 3 } })
      : pagina([ev('a', 'x0'), ev('a', 'x1'), ev('u', 'pessoa'), ev('a', 'r1')], { ancora: { capitulo: 0, id: 'pessoa', depois: 1, mensagens: 1 } });
  await montar(fio({ capitulos: [cap(0), cap(1)] }));
  expect(pedidos).toEqual(['/api/assuntos/s1/fio?capitulo=1&ancora=1', '/api/assuntos/s1/fio?capitulo=1', '/api/assuntos/s1/fio?capitulo=0&ancora=1']);
  expect([...document.querySelectorAll('.chh')].map((b) => b.getAttribute('aria-expanded'))).toEqual(['true', 'true']);
  // A mensagem é o terceiro evento da tela (200 px): o fio foi até ela.
  expect(topo).toBe(192);
  expect(botao('fim')!.textContent).toBe('Ir para o fim ↓3');
  // Com o capítulo dela recolhido, o botão o abre de novo e volta a ela.
  await rolar(400);
  await act(async () => void document.querySelector<HTMLButtonElement>('.chh')!.click());
  await rolar(0);
  expect(document.querySelector('[data-ancora]')).toBeNull();
  expect(botao('ancora')!.textContent).toBe('↑ Sua última mensagem');
  await clicar(botao('ancora'));
  expect(document.querySelector('[data-ancora]')).toBeTruthy();
  expect(topo).toBe(192);
});

test('a mensagem nova não puxa quem foi posto na própria mensagem nem quem subiu; quem está no fim acompanha, e a conta cresce só fora do fim', async () => {
  respostas = () => pagina([ev('u', 'pessoa'), ev('a', '1'), ev('a', '2'), ev('a', '3')], { vivo: true, ancora: { capitulo: 0, id: 'pessoa', depois: 3, mensagens: 3 } });
  await montar(fio());
  // Aberto na mensagem (o topo), a 100 px do fim: dentro da distância de "acompanhar a conversa", mas a pessoa não rolou.
  expect([topo, maximo()]).toEqual([0, 100]);
  await aoVivo([ev('a', 'v1')]);
  expect(topo).toBe(0);
  expect(botao('fim')!.textContent).toBe('Ir para o fim ↓4');
  // No fim, a conversa é acompanhada, e a conta fica zerada.
  await clicar(botao('fim'));
  expect(topo).toBe(200);
  expect(botao('fim')).toBeNull();
  await aoVivo([ev('a', 'v2')]);
  expect(topo).toBe(300);
  await rolar(300);
  expect(botao('fim')).toBeNull();
  // Quem subiu para longe do fim fica onde está, e vê quantas chegaram.
  await rolar(0);
  await aoVivo([ev('t', 'v3'), ev('a', 'v4')]);
  expect(topo).toBe(0);
  expect(botao('fim')!.textContent).toBe('Ir para o fim ↓1');
  // A mensagem nova da pessoa passa a ser a âncora.
  await aoVivo([ev('u', 'nova')]);
  expect(document.querySelector('[data-ancora]')!.textContent).toContain('u nova');
});

test('reler quando a conversa anda põe o fim novo sem tirar o trecho até a mensagem da pessoa; sem encontro, relê até ela', async () => {
  const antigos = [ev('u', 'pessoa'), ...Array.from({ length: 7 }, (_, i) => ev('a', `a${i}`))];
  respostas = () => pagina(antigos, { haAnteriores: true, proximoAntes: 10, ancora: { capitulo: 0, id: 'pessoa', depois: 7, mensagens: 7 } });
  const { raiz } = await montar(fio());
  // (A linha "Mensagens anteriores recolhidas" é a primeira da tela: a mensagem da pessoa vem logo abaixo, a 100 px.)
  expect(topo).toBe(92);
  // A conversa andou: a página de sempre (o fim) traz dois eventos novos e começa no meio do que a tela tem.
  respostas = () => pagina([...antigos.slice(5), ev('a', 'n1'), ev('a', 'n2')], { haAnteriores: true, proximoAntes: 50 });
  await act(async () => raiz.render(fio({ versao: 1 })));
  await esperar();
  expect(pedidos.at(-1)).toBe('/api/assuntos/s1/fio?capitulo=0');
  expect(eventosNaTela()).toHaveLength(11);
  expect(document.querySelector('[data-ancora]')!.textContent).toContain('u pessoa');
  // Quem estava lendo a própria mensagem continua nela, e as duas novas entram na conta.
  expect(topo).toBe(92);
  expect(botao('fim')!.textContent).toBe('Ir para o fim ↓9');
  // "Mostrar anteriores" continua de onde a tela começa, não de onde a página relida começa.
  respostas = () => pagina([ev('a', 'velho')]);
  await act(async () => void [...document.querySelectorAll('button')].find((b) => b.textContent === 'Mostrar anteriores')!.click());
  await esperar();
  expect(pedidos.at(-1)).toBe('/api/assuntos/s1/fio?capitulo=0&antes=10');

  // Chegou mais do que uma página desde a última leitura: a página relida não encontra a da tela, e o capítulo é relido até a mensagem.
  const muitos = Array.from({ length: 4 }, (_, i) => ev('a', `z${i}`));
  respostas = (url) => (url.searchParams.get('ancora') === '1' ? pagina([ev('u', 'pessoa'), ...muitos], { ancora: { capitulo: 0, id: 'pessoa', depois: 4, mensagens: 4 } }) : pagina(muitos.slice(2), { haAnteriores: true, proximoAntes: 90 }));
  await act(async () => raiz.render(fio({ versao: 2 })));
  await esperar();
  expect(pedidos.slice(-2)).toEqual(['/api/assuntos/s1/fio?capitulo=0', '/api/assuntos/s1/fio?capitulo=0&ancora=1']);
  expect(eventosNaTela().map((e) => e.textContent?.includes('u pessoa'))).toEqual([true, false, false, false, false]);
});

test('os botões rolam com animação só quando o movimento é permitido (prefers-reduced-motion)', async () => {
  respostas = () => pagina([ev('u', 'pessoa'), ...Array.from({ length: 8 }, (_, i) => ev('a', `a${i}`))], { ancora: { capitulo: 0, id: 'pessoa', depois: 8, mensagens: 8 } });
  const chamadas: unknown[] = [];
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value(this: HTMLElement, o: { top: number }) { chamadas.push(o); this.scrollTop = o.top; } });
  await montar(fio());
  // Abrir na mensagem nunca é animado.
  expect(chamadas).toEqual([]);
  await clicar(botao('fim'));
  expect(chamadas).toEqual([{ top: 600, behavior: 'smooth' }]);
  // Com "reduzir movimento", o fio vai direto.
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }));
  await clicar(botao('ancora'));
  expect(chamadas).toHaveLength(1);
  expect(topo).toBe(0);
});
