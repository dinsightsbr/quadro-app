// @vitest-environment jsdom
// O "+" e a cor do cartão escondem com visibility (app.css) e só aparecem com o foco no cartão: o Shift+Tab a partir do
// cartão seguinte os pulava.

import { afterEach, expect, test } from 'vitest';
import { voltarPeloTab } from './teclado.ts';

const paradas: (() => void)[] = [];
afterEach(() => {
  for (const parar of paradas.splice(0)) parar();
  document.body.innerHTML = '';
});

/** Dois cartões como o React Flow monta: o invólucro do nó (focável) com o cartão dentro. */
function montar(): { a: HTMLElement; b: HTMLElement; corA: HTMLElement; maisA: HTMLElement; maisB: HTMLElement } {
  document.body.innerHTML = `
    <input id="busca">
    <div id="palco">
      <div class="react-flow__node" tabindex="0" id="a"><div class="node"><div class="nh"><button class="corbtn">cor</button></div><p>título</p><button class="plus">+</button></div></div>
      <div class="react-flow__node" tabindex="0" id="b"><div class="node"><p>título</p><button class="plus">+</button></div></div>
    </div>`;
  const $ = (s: string) => document.querySelector<HTMLElement>(s)!;
  paradas.push(voltarPeloTab($('#palco')));
  return { a: $('#a'), b: $('#b'), corA: $('#a .corbtn'), maisA: $('#a .plus'), maisB: $('#b .plus') };
}
const tecla = (tipo: 'keydown' | 'keyup', shiftKey: boolean) => document.dispatchEvent(new KeyboardEvent(tipo, { key: 'Tab', shiftKey, bubbles: true }));
/** O que o navegador faz no Shift+Tab: a tecla desce, o foco vai para o elemento anterior, a tecla sobe. */
function shiftTabPara(el: HTMLElement): void {
  tecla('keydown', true);
  el.focus();
  tecla('keyup', true);
}

test('Shift+Tab a partir do cartão seguinte para no último controle do cartão anterior, e daí segue para trás', () => {
  const { a, b, corA, maisA } = montar();
  b.focus();
  shiftTabPara(a);
  expect(document.activeElement).toBe(maisA);
  // Dentro do cartão o foco anda como sempre: do "+" para a cor, da cor para o cartão.
  shiftTabPara(corA);
  expect(document.activeElement).toBe(corA);
  shiftTabPara(a);
  expect(document.activeElement).toBe(a);
});

test('chegando de fora do quadro por Shift+Tab (do painel, por exemplo), também para no último controle', () => {
  const { b, maisB } = montar();
  const painel = document.createElement('textarea');
  document.body.append(painel);
  painel.focus();
  shiftTabPara(b);
  expect(document.activeElement).toBe(maisB);
});

test('Tab para a frente, clique e foco posto pelo código não mudam nada', () => {
  const { a, b } = montar();
  document.querySelector<HTMLElement>('#busca')!.focus();
  tecla('keydown', false);
  a.focus();
  tecla('keyup', false);
  expect(document.activeElement).toBe(a);
  // Sem tecla nenhuma (clique no cartão, foco posto pelo código).
  b.focus();
  a.focus();
  expect(document.activeElement).toBe(a);
  // Depois de o Shift+Tab subir, o foco que vem do código também fica onde foi posto.
  shiftTabPara(b);
  a.focus();
  expect(document.activeElement).toBe(a);
});

test('desligado, não mexe mais no foco', () => {
  const { a, b } = montar();
  for (const parar of paradas.splice(0)) parar();
  b.focus();
  shiftTabPara(a);
  expect(document.activeElement).toBe(a);
});
