// @vitest-environment jsdom
// O esqueleto comum: o lugar do conteúdo enquanto a primeira resposta não chega, com a forma do que vai aparecer,
// aria-busy e um texto só para o leitor de tela. DOM simulado.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';
import { Esqueleto, EsqCartao, EsqItem, EsqLinha, EsqPonto, EsqTabela } from './comum/Esqueleto.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const montadas: (() => void)[] = [];
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
});

function montar(no: React.ReactNode): HTMLElement {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => (raiz.unmount(), div.remove()));
  act(() => raiz.render(no));
  return div;
}

test('aria-busy, o texto escondido para o leitor de tela e os blocos fora da árvore de acessibilidade', () => {
  const div = montar(<Esqueleto rotulo="Lendo as contas…" forma="lista" n={4} />);
  const r = div.querySelector('[aria-busy="true"]')!;
  expect(r).toBeTruthy();
  expect(r.classList.contains('esq')).toBe(true);
  const sr = r.querySelector('.esq-sr')!;
  expect(sr.textContent).toBe('Lendo as contas…');
  expect(r.querySelectorAll('.esq-item')).toHaveLength(4);
  for (const i of r.querySelectorAll('.esq-item')) expect(i.getAttribute('aria-hidden')).toBe('true');
  // O único texto da região é o do leitor de tela.
  expect(r.textContent).toBe('Lendo as contas…');
});

test('as formas: linhas, cartões, lista e tabela', () => {
  const q = (no: React.ReactNode) => montar(no).querySelector('[aria-busy="true"]')!;
  expect(q(<Esqueleto rotulo="a" forma="linhas" n={3} />).querySelectorAll('.esq-linha')).toHaveLength(3);
  expect(q(<Esqueleto rotulo="b" forma="cartoes" n={2} />).querySelectorAll('.esq-cartao')).toHaveLength(2);
  const t = q(<Esqueleto rotulo="c" forma="tabela" n={5} colunas={3} />);
  expect(t.querySelectorAll('.esq-tr')).toHaveLength(5);
  expect(t.querySelectorAll('.esq-tr')[0]!.querySelectorAll('.esq-linha')).toHaveLength(3);
});

test('a forma própria: as peças soltas dentro da região, com as classes e os atributos de quem usa', () => {
  const div = montar(
    <Esqueleto rotulo="Lendo o plano…" className="minha" data-x="1">
      <EsqLinha largura="40%" alta />
      <EsqPonto />
      <EsqCartao className="c" />
      <EsqItem />
      <EsqTabela linhas={2} colunas={2} />
    </Esqueleto>,
  );
  const r = div.querySelector('[aria-busy="true"]') as HTMLElement;
  expect(r.className).toBe('esq minha');
  expect(r.dataset.x).toBe('1');
  expect((r.querySelector('.esq-linha.alta') as HTMLElement).style.width).toBe('40%');
  expect(r.querySelector('.esq-ponto')).toBeTruthy();
  expect(r.querySelector('.esq-cartao.c')).toBeTruthy();
  expect(r.textContent).toBe('Lendo o plano…');
});

// O CSS (cores só pelos tokens, o brilho que para com prefers-reduced-motion) é conferido em testes/esqueleto.test.ts.
