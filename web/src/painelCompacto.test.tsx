// @vitest-environment jsdom
// O painel do assunto compacto: o cabeçalho numa linha com a conta em chip, os Detalhes fechados por padrão (e a
// escolha lembrada), os Detalhes abertos compactos (objetivo com "ver tudo", uma linha de branch, pasta e mensagens, a
// cor numa bolinha, a conta numa linha e o "Novo capítulo" com o "Encerrar sessão"), os Detalhes que recolhem ao rolar
// o fio para cima e ao mandar uma mensagem, e a alça de largura. A API é de mentira.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, AssuntoDetalhe, ContaComUso, EventoFio, Fio as DadosFio, SessaoQuadro } from '../../compartilhado/tipos.ts';
import { CHAVE_DETALHES, CHAVE_LARGURA, LARGURA_MINIMA, limitarLargura, lerLarguraDoPainel } from './leitura/tamanho.ts';
import { Painel } from './painel/Painel.tsx';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const conta = (id: string, nome: string, h5: number, semana: number): ContaComUso => ({ id, nome, sigla: nome.slice(0, 2).toUpperCase(), cor: 'azul', pasta: `/contas/${id}`, app: false, uso: { contaId: id, lidoEm: null, h5, semana, h5ZeraEm: null, semanaZeraEm: null, outras: [] } });
const Trabalho = conta('trabalho', 'Trabalho', 4, 98);
const OBJETIVO = 'Cruzar as regras de entrega com as telas, uma por uma, e dizer o que falta em cada uma delas';
const ASSUNTO = {
  id: 'pai', sessionId: 'pai', titulo: 'Mapear as entregas', tituloEditado: false, objetivo: OBJETIVO, objetivoEm: '2026-12-01T10:00:00.000Z', estado: 'esperando', processo: true,
  contaId: 'trabalho', contas: ['trabalho'], repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' }, cwd: '/r/loja/.claude/worktrees/assunto-x', branch: 'assunto/x', ehWorktree: true, maquina: 'Notebook',
  pai: null, filhas: [], pos: null, cor: 'verde', agora: null, primeiraData: null, ultimaData: null, mensagens: 37, entrypoint: 'sdk-ts', origem: 'headless', prs: { total: 0, mergeados: 0 }, artefatos: 0, antiga: false, quadro: true, aprovacoes: 0,
} as unknown as Assunto;
const SESSAO: SessaoQuadro = { viva: true, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: 'claude-opus-5-5', esforcoEmUso: 'high', modo: 'default', leitura: false };
const detalhe = (extra: Partial<AssuntoDetalhe> = {}): AssuntoDetalhe => ({
  assunto: ASSUNTO, raiz: ASSUNTO, familia: [ASSUNTO], conta: Trabalho, outrasContas: [], prs: [], prsCarregando: false,
  progresso: { etapas: [], feitas: 1, total: 4, prontoParaFechar: false, pendencias: [] }, worktrees: [], artefatos: [],
  capitulos: [{ indice: 0, titulo: 'Início', inicioEm: null, mensagens: null, compactado: false, manual: false }], trocas: [], sessao: SESSAO, podeBifurcar: true,
  acoes: { abrirNoApp: false, emUso: false, motivoEmUso: null, podeRetomar: true, motivoRetomar: null },
  ...extra,
});

const ev = (e: Record<string, unknown>, i: number) => ({ id: `e${i}`, pos: i, em: '2026-12-02T10:00:00.000Z', ...e }) as EventoFio;
let detalheAtual = detalhe();
let chamadas: { url: string; corpo: unknown }[] = [];
const montadas: (() => void)[] = [];

beforeEach(() => {
  localStorage.clear();
  detalheAtual = detalhe();
  chamadas = [];
  fingirFluxo();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') chamadas.push({ url, corpo: JSON.parse(String(init.body)) });
    const fio: DadosFio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: true, eventos: [ev({ k: 'u', txt: 'Mapeie as regras', origem: 'humano', cortado: false }, 0), ev({ k: 'a', txt: 'Feito.', cortado: false }, 1)] };
    const dados = url.includes('/fio?') ? fio : init?.method === 'POST' ? { ok: true, simulado: false, mensagem: 'feito', passos: [] } : detalheAtual;
    return new Response(JSON.stringify(dados), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
  await act(async () => void (el as HTMLElement).click());
  await esperar();
}
async function disparar(el: EventTarget, evento: Event): Promise<void> {
  await act(async () => void el.dispatchEvent(evento));
  await esperar();
}
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
const porRotulo = (raiz: Element, rotulo: string) => raiz.querySelector<HTMLElement>(`[aria-label="${rotulo}"]`);
const nada = () => {};
const painel = () => <Painel id="pai" versao={1} simular={false} aoSelecionar={nada} avisar={nada} avisarAcao={nada} recarregar={nada} />;

test('o cabeçalho numa linha: repositório › título, estado, máquina, a conta em chip e os botões; sem o objetivo', async () => {
  const div = await montar(painel());
  const cab = div.querySelector('.ph.cab')!;
  expect(cab.querySelector('.crumb')?.textContent).toBe('lojaMapear as entregas');
  expect(cab.querySelector('.cab-st')?.textContent).toBe('Precisa de você');
  expect(cab.querySelector('[data-cab-maquina]')?.textContent).toBe('Notebook');
  const chip = cab.querySelector('[data-cab-conta]')!;
  expect(chip.textContent).toBe('TR · 5 h 4% · sem. 98%');
  expect(chip.getAttribute('title')).toContain('Conta Trabalho');
  // O objetivo, a branch e o "Editar o título" ficam nos Detalhes: o cabeçalho é a linha do que importa.
  expect(cab.querySelector('.cab-obj')).toBeNull();
  expect(cab.textContent).not.toContain(OBJETIVO);
  expect(porRotulo(cab, 'Editar o título')).toBeNull();
  expect(botao(cab, 'Detalhes')?.getAttribute('aria-expanded')).toBe('false');
});

test('os Detalhes nascem fechados e a escolha fica lembrada neste navegador', async () => {
  const div = await montar(painel());
  expect(div.querySelector('.det')).toBeNull();
  await clicar(botao(div, 'Detalhes'));
  expect(div.querySelector('.det')).toBeTruthy();
  expect(localStorage.getItem(CHAVE_DETALHES)).toBe('1');

  // Outro painel (ou o mesmo, depois de recarregar) abre com os Detalhes como a pessoa deixou.
  const outro = await montar(painel());
  expect(outro.querySelector('.det')).toBeTruthy();
  await clicar(botao(outro, 'Detalhes'));
  expect(localStorage.getItem(CHAVE_DETALHES)).toBe('0');
  const terceiro = await montar(painel());
  expect(terceiro.querySelector('.det')).toBeNull();
});

test('os Detalhes abertos são compactos: objetivo do tamanho do texto, uma linha com a dica, a conta numa linha e o "Novo capítulo" com o "Encerrar sessão"', async () => {
  localStorage.setItem(CHAVE_DETALHES, '1');
  const div = await montar(painel());
  const det = div.querySelector('.det')!;
  expect(det.querySelector('.gtxt')?.textContent).toBe(OBJETIVO);
  expect(det.querySelector('.gbig')).toBeNull();
  // Uma linha só: branch, pasta, mensagens e o "há quanto", com o texto inteiro na dica.
  const linha = det.querySelector('.dlinha .dtexto')!;
  expect(linha.textContent).toContain('assunto/x');
  expect(linha.textContent).toContain('37 mensagens');
  const dica = linha.getAttribute('title')!;
  expect(dica).toContain('assunto/x');
  expect(dica).toContain('/r/loja/.claude/worktrees/assunto-x');
  expect(dica).toContain('37 mensagens');
  // O "Editar o título" mora na linha dos Detalhes e abre o campo no cabeçalho.
  await clicar(porRotulo(det, 'Editar o título'));
  expect(div.querySelector('.ph.cab input.tin')).toBeTruthy();
  // A conta numa linha: sigla, nome, medidores e "Trocar de conta".
  const acc = det.querySelector('.accrow')!;
  expect(acc.querySelector('.meters')).toBeTruthy();
  expect(botao(acc, 'Trocar de conta')).toBeTruthy();
  // O "Novo capítulo" e o "Encerrar sessão" numa linha. O modo mora no campo da conversa, ao lado do modelo e do
  // esforço.
  const sess = det.querySelector('.sess')!;
  expect(sess.querySelector('select')).toBeNull();
  expect(div.querySelector('.comp select[aria-label="Modo da sessão"]')).toBeTruthy();
  expect(botao(sess, 'Novo capítulo')).toBeTruthy();
  expect(botao(sess, 'Encerrar sessão')).toBeTruthy();
});

test('o objetivo longo fica em 3 linhas, com "ver tudo" que mostra inteiro', async () => {
  // O jsdom não mede: o objetivo "transborda" quando a altura do conteúdo passa da caixa.
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('gtxt') ? 90 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('gtxt') ? 54 : 0;
  });
  localStorage.setItem(CHAVE_DETALHES, '1');
  const div = await montar(painel());
  const texto = div.querySelector('.det .gtxt')!;
  expect(texto.classList.contains('inteiro')).toBe(false);
  const ver = botao(div.querySelector('.det')!, 'ver tudo')!;
  expect(ver.getAttribute('aria-expanded')).toBe('false');
  await clicar(ver);
  expect(div.querySelector('.det .gtxt')!.classList.contains('inteiro')).toBe(true);
  expect(botao(div.querySelector('.det')!, 'ver menos')?.getAttribute('aria-expanded')).toBe('true');
});

test('a cor no quadro é uma bolinha que abre a paleta; escolher fecha a paleta e grava no assunto raiz', async () => {
  localStorage.setItem(CHAVE_DETALHES, '1');
  const div = await montar(painel());
  const det = div.querySelector('.det')!;
  // Fechada, nenhuma amostra à vista: só a bolinha, com a cor de agora na dica.
  expect(det.querySelectorAll('[role=radio]')).toHaveLength(0);
  const bolinha = porRotulo(det, 'Cor no quadro')!;
  expect(bolinha.getAttribute('aria-expanded')).toBe('false');
  expect(bolinha.getAttribute('title')).toContain('Verde');
  await clicar(bolinha);
  const paleta = porRotulo(det, 'Cor do assunto')!;
  expect(paleta.querySelectorAll('[role=radio]')).toHaveLength(9);
  expect(paleta.querySelector('[aria-checked="true"]')?.getAttribute('aria-label')).toBe('Verde');
  await clicar(paleta.querySelector('[aria-label="Amarelo"]'));
  expect(chamadas.filter((c) => c.url.endsWith('/cor'))).toEqual([{ url: '/api/assuntos/pai/cor', corpo: { cor: 'amarelo' } }]);
  expect(porRotulo(det, 'Cor do assunto')).toBeNull();

  // Esc fecha só a paleta (o painel fica).
  await clicar(porRotulo(det, 'Cor no quadro'));
  await disparar(window, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(porRotulo(det, 'Cor do assunto')).toBeNull();
  expect(div.querySelector('aside.panel')).toBeTruthy();
});

test('rolar o fio para cima recolhe os Detalhes (sem mudar a escolha guardada); descer não recolhe', async () => {
  localStorage.setItem(CHAVE_DETALHES, '1');
  const div = await montar(painel());
  const fio = div.querySelector<HTMLElement>('.thread')!;
  let topo = 400;
  Object.defineProperty(fio, 'scrollTop', { configurable: true, get: () => topo, set: (v: number) => (topo = v) });
  Object.defineProperty(fio, 'clientHeight', { configurable: true, get: () => 300 });
  await disparar(fio, new Event('scroll'));
  topo = 600; // desce: os Detalhes ficam
  await disparar(fio, new Event('scroll'));
  expect(div.querySelector('.det')).toBeTruthy();
  topo = 520; // sobe
  await disparar(fio, new Event('scroll'));
  expect(div.querySelector('.det')).toBeNull();
  expect(localStorage.getItem(CHAVE_DETALHES)).toBe('1');

  // A roda do mouse para cima também recolhe.
  await clicar(botao(div, 'Detalhes'));
  expect(div.querySelector('.det')).toBeTruthy();
  await disparar(div.querySelector('.thread')!, new WheelEvent('wheel', { deltaY: -60, bubbles: true }));
  expect(div.querySelector('.det')).toBeNull();
});

test('o fio que encolhe ou cresce (os Detalhes abrindo) não conta como rolar para cima', async () => {
  localStorage.setItem(CHAVE_DETALHES, '1');
  const div = await montar(painel());
  const fio = div.querySelector<HTMLElement>('.thread')!;
  let topo = 800;
  let altura = 300;
  Object.defineProperty(fio, 'scrollTop', { configurable: true, get: () => topo, set: (v: number) => (topo = v) });
  Object.defineProperty(fio, 'clientHeight', { configurable: true, get: () => altura });
  await disparar(fio, new Event('scroll'));
  // A caixa do fio mudou de altura e o navegador ajustou a posição: não foi a pessoa que subiu.
  altura = 500;
  topo = 600;
  await disparar(fio, new Event('scroll'));
  expect(div.querySelector('.det')).toBeTruthy();
  // O conteúdo mudou de altura (a janela mudou de largura e o texto quebrou de outro jeito) e o navegador desceu a
  // posição para caber: também não foi a pessoa que subiu.
  let conteudo = 2000;
  Object.defineProperty(fio, 'scrollHeight', { configurable: true, get: () => conteudo });
  topo = 1500;
  await disparar(fio, new Event('scroll'));
  conteudo = 1400;
  topo = 900;
  await disparar(fio, new Event('scroll'));
  expect(div.querySelector('.det')).toBeTruthy();
  // Com a caixa e o conteúdo iguais, subir continua recolhendo.
  topo = 800;
  await disparar(fio, new Event('scroll'));
  expect(div.querySelector('.det')).toBeNull();
});

test('quem lê o fim do fio continua vendo o fim quando a caixa muda de altura (o campo que cresce); quem subiu fica onde está', async () => {
  // O jsdom não tem ResizeObserver: um de mentira, que o teste dispara.
  const vigias: { fn: (entradas: unknown[]) => void; alvos: Element[] }[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      alvos: Element[] = [];
      fn: (entradas: unknown[]) => void;
      constructor(fn: (entradas: unknown[]) => void) {
        this.fn = fn;
        vigias.push(this);
      }
      observe(e: Element) {
        this.alvos.push(e);
      }
      disconnect() {}
    },
  );
  const div = await montar(painel());
  const fio = div.querySelector<HTMLElement>('.thread')!;
  const doFio = vigias.find((v) => v.alvos.includes(fio))!;
  expect(doFio).toBeTruthy();
  let topo = 700;
  let altura = 300;
  Object.defineProperty(fio, 'scrollTop', { configurable: true, get: () => topo, set: (v: number) => (topo = v) });
  Object.defineProperty(fio, 'clientHeight', { configurable: true, get: () => altura });
  Object.defineProperty(fio, 'scrollHeight', { configurable: true, get: () => 1000 });
  // No fim (700 + 300 = 1000). O campo de mensagem cresceu e a caixa do fio encolheu: o fim continua à vista.
  await disparar(fio, new Event('scroll'));
  altura = 180;
  await act(async () => doFio.fn([]));
  expect(topo).toBe(1000);
  // Subiu para ler o começo: a caixa muda de altura e a posição fica.
  topo = 200;
  await disparar(fio, new Event('scroll'));
  altura = 300;
  await act(async () => doFio.fn([]));
  expect(topo).toBe(200);

  // O evento de rolagem atrasado: no fim (700 + 300 = 1000), a caixa encolhe (a lista de contas abriu nos Detalhes) e
  // um evento de rolagem de antes chega já com a altura nova, antes do aviso do ResizeObserver. Ele mede "longe do fim"
  // (1000 - 700 - 180 = 120), mas quem estava no fim continua no fim: o pedido de permissão fica à vista.
  topo = 700;
  await disparar(fio, new Event('scroll'));
  altura = 180;
  await disparar(fio, new Event('scroll'));
  await act(async () => doFio.fn([]));
  expect(topo).toBe(1000);
  // Quem subiu de verdade continua onde está, com o mesmo evento atrasado.
  altura = 300;
  await act(async () => doFio.fn([]));
  topo = 200;
  await disparar(fio, new Event('scroll'));
  altura = 180;
  await disparar(fio, new Event('scroll'));
  await act(async () => doFio.fn([]));
  expect(topo).toBe(200);
});

test('mandar uma mensagem recolhe os Detalhes', async () => {
  localStorage.setItem(CHAVE_DETALHES, '1');
  const div = await montar(painel());
  expect(div.querySelector('.det')).toBeTruthy();
  const campo = div.querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensagem para a sessão"]')!;
  await act(async () => {
    const definir = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    definir.call(campo, 'Siga com o R002');
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await clicar(botao(div.querySelector('.comp')!, 'Enviar'));
  expect(chamadas.some((c) => c.url.endsWith('/mensagem'))).toBe(true);
  expect(div.querySelector('.det')).toBeNull();
  expect(localStorage.getItem(CHAVE_DETALHES)).toBe('1');
});

test('a alça na borda esquerda muda a largura do painel pelo teclado, guarda no navegador e o duplo clique volta ao padrão', async () => {
  vi.stubGlobal('innerWidth', 1440);
  const div = await montar(painel());
  const aside = div.querySelector<HTMLElement>('aside.panel')!;
  const alca = div.querySelector<HTMLElement>('aside.panel > .alca')!;
  expect(alca.getAttribute('role')).toBe('separator');
  expect(alca.getAttribute('aria-label')).toBe('Largura do painel');
  expect(aside.classList.contains('com-largura')).toBe(false);
  await disparar(alca, new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  expect(aside.classList.contains('com-largura')).toBe(true);
  const px = Number(localStorage.getItem(`${CHAVE_LARGURA}.painel`));
  expect(px).toBeGreaterThan(492);
  expect(aside.style.getPropertyValue('--larg')).toBe(`${px}px`);
  await disparar(alca, new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  expect(Number(localStorage.getItem(`${CHAVE_LARGURA}.painel`))).toBe(492);

  // Cada tamanho guarda a sua: o largo não herda a do lateral; na tela cheia não há alça.
  await clicar(porRotulo(div, 'Painel largo'));
  expect(aside.classList.contains('com-largura')).toBe(false);
  await clicar(porRotulo(div, 'Tela cheia'));
  expect(div.querySelector('aside.panel > .alca')).toBeNull();
  await clicar(porRotulo(div, 'Sair da tela cheia'));
  await clicar(porRotulo(div, 'Painel estreito'));
  expect(aside.classList.contains('com-largura')).toBe(true);

  await disparar(div.querySelector('aside.panel > .alca')!, new MouseEvent('dblclick', { bubbles: true }));
  expect(aside.classList.contains('com-largura')).toBe(false);
  expect(localStorage.getItem(`${CHAVE_LARGURA}.painel`)).toBeNull();
});

test('a largura guardada fica entre o mínimo e a janela', () => {
  expect(limitarLargura(100, 1440)).toBe(LARGURA_MINIMA);
  expect(limitarLargura(5000, 1440)).toBe(1440 - 24);
  expect(limitarLargura(640.4, 1440)).toBe(640);
  localStorage.setItem(`${CHAVE_LARGURA}.painel`, 'abc');
  expect(lerLarguraDoPainel('painel')).toBeNull();
  localStorage.setItem(`${CHAVE_LARGURA}.largo`, '720');
  expect(lerLarguraDoPainel('largo')).toBe(720);
});
