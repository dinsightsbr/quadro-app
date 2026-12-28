// @vitest-environment jsdom
// O vigia do arraste contra o d3 de verdade: o mesmo d3-zoom (pan do fundo) e d3-drag (arraste do cartão) que o React
// Flow usa. Os dois começam o gesto no `mousedown` e só o terminam no `mouseup`; aqui o `mouseup` some, como numa
// janela que não o repassa, e o gesto tem de terminar assim mesmo.

import { drag } from 'd3-drag';
import { select } from 'd3-selection';
import { zoom, zoomTransform } from 'd3-zoom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { aoSoltarPonteiro, vigiarArraste, type FimDoGesto } from './arraste.ts';

let palco: HTMLDivElement;
let parar: () => void = () => {};
let fins: FimDoGesto[] = [];
/** A janela de verdade do documento: é nela que o d3 põe os ouvintes (`event.view`). */
const janela = document.defaultView!;

beforeEach(() => {
  palco = document.createElement('div');
  document.body.append(palco);
  fins = [];
});
afterEach(async () => {
  parar();
  parar = () => {};
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  // Depois de um gesto que andou, o d3 deixa na janela um ouvinte que engole o clique seguinte e só o tira na
  // vez seguinte (setTimeout 0). A janela do jsdom é a mesma para o arquivo inteiro: sem esperar essa vez, o
  // teste que vem logo depois de um pan herda o ouvinte e fica sem o clique dele, e a ordem decide o resultado.
  await depois();
});

const mouse = (alvo: EventTarget, tipo: string, x: number, y: number, buttons: number, button = 0) => {
  const e = new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x, clientY: y, button, buttons, detail: tipo === 'click' ? 1 : 0 });
  Object.defineProperty(e, 'view', { value: janela }); // o construtor do jsdom recusa a janela em `view`
  return alvo.dispatchEvent(e);
};
const tecla = (key: string) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  document.body.dispatchEvent(e);
  return e;
};
const depois = () => new Promise((ok) => setTimeout(ok, 5));
const vigiar = () => {
  parar = vigiarArraste(palco, (como) => fins.push(como));
};

/** O fundo do quadro: um elemento com o pan do d3-zoom, que aceita o botão esquerdo e o do meio como o do React Flow. `x()` diz quanto o quadro andou. */
function fundoComPan() {
  const fundo = document.createElement('div');
  palco.append(fundo);
  select(fundo).call(zoom<HTMLDivElement, unknown>().filter((e: MouseEvent) => !e.ctrlKey && e.button <= 1));
  return { fundo, x: () => zoomTransform(fundo).x };
}

/** Um cartão arrastável pelo d3-drag: guarda até onde foi levado e quantas vezes foi solto. Como no React Flow,
 *  o d3 nunca engole o clique por conta própria (`clickDistance` infinito): quem decide é o React Flow e o vigia. */
function cartaoArrastavel() {
  const cartao = document.createElement('div');
  palco.append(cartao);
  const visto = { x: 0, soltos: 0 };
  const arraste = drag<HTMLDivElement, unknown>()
    .clickDistance(Infinity)
    .on('drag', (e: { x: number }) => void (visto.x = e.x))
    .on('end', () => void (visto.soltos += 1));
  select(cartao).call(arraste);
  return { cartao, visto };
}

test('pan: sem o mouseup, o primeiro movimento sem botão encerra o pan e o quadro para de seguir o ponteiro', () => {
  const { fundo, x } = fundoComPan();
  vigiar();
  mouse(fundo, 'mousedown', 100, 100, 1);
  mouse(fundo, 'mousemove', 150, 100, 1);
  expect(x()).toBe(50);
  mouse(fundo, 'mousemove', 200, 100, 0); // o botão subiu e o mouseup não chegou
  mouse(fundo, 'mousemove', 300, 100, 0);
  expect(x()).toBe(50);
  expect(fins).toEqual(['soltar']);
});

test('cartão: sem o mouseup, o primeiro movimento sem botão solta o cartão uma vez, onde ele estava', () => {
  const { cartao, visto } = cartaoArrastavel();
  vigiar();
  mouse(cartao, 'mousedown', 10, 10, 1);
  mouse(cartao, 'mousemove', 60, 10, 1);
  mouse(cartao, 'mousemove', 90, 10, 0);
  mouse(cartao, 'mousemove', 200, 10, 0);
  expect(visto).toEqual({ x: 60, soltos: 1 });
  expect(fins).toEqual(['soltar']);
});

test('Esc no meio do gesto cancela, e esse Esc não segue adiante (não fecha o painel)', () => {
  const { fundo, x } = fundoComPan();
  const outros = vi.fn();
  janela.addEventListener('keydown', outros);
  vigiar();
  mouse(fundo, 'mousedown', 100, 100, 1);
  mouse(fundo, 'mousemove', 150, 100, 1);
  const esc = tecla('Escape');
  mouse(fundo, 'mousemove', 300, 100, 1); // o botão continua apertado, mas o gesto acabou
  expect(x()).toBe(50);
  expect(fins).toEqual(['cancelar']);
  expect(esc.defaultPrevented).toBe(true);
  expect(outros).not.toHaveBeenCalled();
  // Sem gesto em andamento, o Esc passa.
  mouse(fundo, 'mouseup', 300, 100, 0);
  expect(tecla('Escape').defaultPrevented).toBe(false);
  expect(outros).toHaveBeenCalledTimes(1);
  janela.removeEventListener('keydown', outros);
});

test('depois de cancelar, o clique de quem solta o botão é engolido; o clique seguinte vale', async () => {
  const { cartao } = cartaoArrastavel();
  const cliques = vi.fn();
  cartao.addEventListener('click', cliques);
  vigiar();
  mouse(cartao, 'mousedown', 10, 10, 1);
  mouse(cartao, 'mousemove', 60, 10, 1);
  tecla('Escape');
  await depois(); // o d3 engole o clique só até o fim da vez em que o gesto acabou
  mouse(cartao, 'mouseup', 60, 10, 0);
  mouse(cartao, 'click', 60, 10, 0);
  expect(fins).toEqual(['cancelar']);
  expect(cliques).not.toHaveBeenCalled();
  await depois();
  mouse(cartao, 'mousedown', 10, 10, 1);
  mouse(cartao, 'mouseup', 10, 10, 0);
  mouse(cartao, 'click', 10, 10, 0);
  expect(cliques).toHaveBeenCalledTimes(1);
});

test('soltar sem ter arrastado (um movimento chega sem botão antes do mouseup): o clique do mouseup vale', () => {
  const { cartao } = cartaoArrastavel();
  const cliques = vi.fn();
  cartao.addEventListener('click', cliques);
  vigiar();
  mouse(cartao, 'mousedown', 10, 10, 1);
  mouse(cartao, 'mousemove', 11, 10, 1); // 1 px com o botão apertado: no React Flow ainda não é arraste
  mouse(cartao, 'mousemove', 12, 10, 0);
  mouse(cartao, 'mouseup', 12, 10, 0);
  mouse(cartao, 'click', 12, 10, 0);
  expect(fins).toEqual(['soltar']);
  expect(cliques).toHaveBeenCalledTimes(1);
});

test('soltar depois de arrastar: o clique do mouseup atrasado é engolido', () => {
  const { cartao } = cartaoArrastavel();
  const cliques = vi.fn();
  cartao.addEventListener('click', cliques);
  vigiar();
  mouse(cartao, 'mousedown', 10, 10, 1);
  mouse(cartao, 'mousemove', 12, 10, 1); // 2 px: passou do limiar, o cartão andou
  mouse(cartao, 'mousemove', 13, 10, 0);
  mouse(cartao, 'mouseup', 13, 10, 0);
  mouse(cartao, 'click', 13, 10, 0);
  expect(fins).toEqual(['soltar']);
  expect(cliques).not.toHaveBeenCalled();
});

test('o mouseup que faltou sai do elemento em que o gesto começou (o React Flow engole o clique quando o mouseup vem de fora do cartão)', () => {
  const { cartao } = cartaoArrastavel();
  const titulo = document.createElement('span');
  cartao.append(titulo);
  const alvos: (EventTarget | null)[] = [];
  const anotar = (e: Event) => void alvos.push(e.target);
  janela.addEventListener('mouseup', anotar, true); // na captura e antes do d3, que para o evento
  vigiar();
  mouse(titulo, 'mousedown', 10, 10, 1);
  mouse(titulo, 'mousemove', 11, 10, 0);
  expect(alvos).toEqual([titulo]);
  janela.removeEventListener('mouseup', anotar, true);
});

test('se o elemento em que o gesto começou saiu da página, o mouseup que faltou sai do palco e o gesto termina', () => {
  const { cartao, visto } = cartaoArrastavel();
  const titulo = document.createElement('span');
  cartao.append(titulo);
  vigiar();
  mouse(titulo, 'mousedown', 10, 10, 1);
  mouse(titulo, 'mousemove', 60, 10, 1);
  titulo.remove();
  mouse(cartao, 'mousemove', 90, 10, 0);
  expect(visto).toEqual({ x: 60, soltos: 1 });
});

test('perder o foco da janela ou esconder a página cancela o gesto; o blur de um campo, não', () => {
  const { fundo, x } = fundoComPan();
  vigiar();
  mouse(fundo, 'mousedown', 100, 100, 1);
  mouse(fundo, 'mousemove', 150, 100, 1);
  fundo.dispatchEvent(new FocusEvent('blur'));
  mouse(fundo, 'mousemove', 160, 100, 1);
  expect(x()).toBe(60);
  janela.dispatchEvent(new Event('blur'));
  mouse(fundo, 'mousemove', 300, 100, 1);
  expect(x()).toBe(60);

  mouse(fundo, 'mouseup', 300, 100, 0);
  mouse(fundo, 'mousedown', 300, 100, 1);
  mouse(fundo, 'mousemove', 320, 100, 1);
  expect(x()).toBe(80);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
  mouse(fundo, 'mousemove', 400, 100, 1);
  expect(x()).toBe(80);
  expect(fins).toEqual(['cancelar', 'cancelar']);
});

test('gesto que começa fora do quadro não é do vigia: nada de mouseup inventado nem de Esc engolido', () => {
  const fora = document.createElement('button');
  document.body.append(fora);
  const levantou = vi.fn();
  janela.addEventListener('mouseup', levantou);
  vigiar();
  mouse(fora, 'mousedown', 5, 5, 1);
  mouse(fora, 'mousemove', 9, 9, 0);
  expect(tecla('Escape').defaultPrevented).toBe(false);
  expect(levantou).not.toHaveBeenCalled();
  expect(fins).toEqual([]);
  janela.removeEventListener('mouseup', levantou);
});

test('botão direito não é gesto do quadro: nada de mouseup inventado nem de Esc engolido', () => {
  const { fundo } = fundoComPan();
  const levantou = vi.fn();
  janela.addEventListener('mouseup', levantou);
  vigiar();
  mouse(fundo, 'mousedown', 100, 100, 2, 2); // o menu de contexto abre e consome o mouseup
  expect(tecla('Escape').defaultPrevented).toBe(false);
  mouse(fundo, 'mousemove', 120, 100, 0);
  expect(levantou).not.toHaveBeenCalled();
  expect(fins).toEqual([]);
  janela.removeEventListener('mouseup', levantou);
});

test('pan com o botão do meio (o React Flow aceita): sem o mouseup, termina no primeiro movimento sem botão', () => {
  const { fundo, x } = fundoComPan();
  vigiar();
  mouse(fundo, 'mousedown', 100, 100, 4, 1);
  mouse(fundo, 'mousemove', 150, 100, 4, 1);
  expect(x()).toBe(50);
  mouse(fundo, 'mousemove', 200, 100, 0);
  mouse(fundo, 'mousemove', 300, 100, 0);
  expect(x()).toBe(50);
  expect(fins).toEqual(['soltar']);
});

test('menu de contexto no começo do gesto (Ctrl + clique no macOS) cancela: o d3 recebe o mouseup que o menu consumiria e o Esc seguinte passa', () => {
  const { cartao, visto } = cartaoArrastavel();
  vigiar();
  mouse(cartao, 'mousedown', 10, 10, 1);
  const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  cartao.dispatchEvent(menu);
  expect(fins).toEqual(['cancelar']);
  expect(visto.soltos).toBe(1);
  expect(menu.defaultPrevented).toBe(false); // o menu do navegador abre normalmente
  expect(tecla('Escape').defaultPrevented).toBe(false);
});

test('arraste nativo do navegador: barrado dentro do quadro, menos em campo de texto', () => {
  const imagem = document.createElement('img');
  const campo = document.createElement('input');
  palco.append(imagem, campo);
  vigiar();
  const tentar = (el: Element) => {
    const e = new Event('dragstart', { bubbles: true, cancelable: true });
    el.dispatchEvent(e);
    return e.defaultPrevented;
  };
  expect(tentar(imagem)).toBe(true);
  expect(tentar(campo)).toBe(false);
});

const ponteiro = (tipo: string, buttons: number) => document.body.dispatchEvent(new MouseEvent(tipo, { bubbles: true, buttons }));

test('puxar e soltar (o "+" do cartão): vale o pointerup ou, sem ele, o primeiro movimento sem botão; uma vez só', () => {
  const feito = vi.fn();
  aoSoltarPonteiro(feito);
  ponteiro('pointermove', 1);
  expect(feito).not.toHaveBeenCalled();
  ponteiro('pointermove', 0);
  ponteiro('pointerup', 0);
  expect(feito).toHaveBeenCalledTimes(1);

  aoSoltarPonteiro(feito);
  ponteiro('pointerup', 0);
  ponteiro('pointermove', 0);
  expect(feito).toHaveBeenCalledTimes(2);
});

test('puxar e soltar: se o menu de contexto abre (Ctrl + clique no macOS), a espera acaba e o movimento seguinte não vale', () => {
  const feito = vi.fn();
  aoSoltarPonteiro(feito);
  document.body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
  ponteiro('pointermove', 0);
  ponteiro('pointerup', 0);
  expect(feito).not.toHaveBeenCalled();
});

test('puxar e soltar: o Esc cancela, e o pointerup que vier depois não vale', () => {
  const mais = document.createElement('button');
  palco.append(mais);
  const feito = vi.fn();
  vigiar();
  aoSoltarPonteiro(feito); // no pointerdown, que vem antes do mousedown
  mouse(mais, 'mousedown', 5, 5, 1);
  tecla('Escape');
  ponteiro('pointerup', 0);
  expect(fins).toEqual(['cancelar']);
  expect(feito).not.toHaveBeenCalled();
});
