// @vitest-environment jsdom
// O estilo do xterm sem `<style>`: a CSP do Quadro não aceita estilo inline, e o xterm cria três `<style>` com conteúdo
// que muda (tamanho e tema). Enquanto ele monta, o `<style>` que ele pede vira uma folha construída
// (`adoptedStyleSheets`, CSSOM, que a CSP não barra). A folha aqui é de mentira: o jsdom não tem `replaceSync`.

import { afterEach, expect, test } from 'vitest';
import { comEstiloSemInline, estiloDaCelulaPeloCssom } from './estiloSemInline.ts';

test('a cor RGB da célula do xterm (setAttribute("style") num span) vai pelo CSSOM, que a CSP não barra; o resto fica como era', () => {
  const doElemento = Element.prototype.setAttribute;
  const chamadas: string[] = [];
  Element.prototype.setAttribute = function (this: Element, nome: string, valor: string) {
    chamadas.push(`${this.tagName.toLowerCase()}:${nome}`);
    return doElemento.call(this, nome, valor);
  };
  try {
    estiloDaCelulaPeloCssom();
    estiloDaCelulaPeloCssom();
    const celula = document.createElement('span');
    // O que o `_addStyle` do renderizador DOM do xterm faz: lê o atributo e acrescenta.
    celula.setAttribute('style', `${celula.getAttribute('style') || ''}background-color:#010203;`);
    celula.setAttribute('style', `${celula.getAttribute('style') || ''}color:#7dd3fc;`);
    expect(celula.style.backgroundColor).toBe('rgb(1, 2, 3)');
    expect(celula.style.color).toBe('rgb(125, 211, 252)');
    celula.setAttribute('class', 'xterm-fg-1');
    const outro = document.createElement('div');
    outro.setAttribute('style', 'width: 1px');
    // Pelo atributo (o que a CSP barra), só o que não é o `style` do span.
    expect(chamadas).toEqual(['span:class', 'div:style']);
  } finally {
    Element.prototype.setAttribute = doElemento;
    delete (HTMLSpanElement.prototype as { setAttribute?: unknown }).setAttribute;
  }
});

class FolhaFalsa {
  texto = '';
  replaceSync(t: string) {
    this.texto = t;
  }
}

const temAdotadas = (doc: Document) => {
  let lista: unknown[] = [];
  Object.defineProperty(doc, 'adoptedStyleSheets', { configurable: true, get: () => lista, set: (v: unknown[]) => void (lista = v) });
  return () => lista as FolhaFalsa[];
};

afterEach(() => {
  delete (document as { adoptedStyleSheets?: unknown }).adoptedStyleSheets;
  document.body.replaceChildren();
});

test('o <style> pedido vira folha construída: o texto vai para a folha, nada de <style> na página', () => {
  const adotadas = temAdotadas(document);
  const caixa = document.createElement('div');
  document.body.append(caixa);
  const criado = comEstiloSemInline(() => {
    const e = document.createElement('style');
    caixa.appendChild(e);
    e.textContent = '.xterm { color: red }';
    caixa.appendChild(document.createElement('span'));
    return e;
  }, { documento: document, Folha: FolhaFalsa as unknown as typeof CSSStyleSheet });
  expect(document.querySelectorAll('style')).toHaveLength(0);
  expect(caixa.querySelectorAll('span')).toHaveLength(1);
  expect(adotadas().map((f) => f.texto)).toEqual(['.xterm { color: red }']);
  // O xterm troca o texto depois (tamanho, tema), fora da montagem: a mesma folha muda.
  criado.textContent = '.xterm { color: blue }';
  expect(criado.textContent).toBe('.xterm { color: blue }');
  expect(adotadas().map((f) => f.texto)).toEqual(['.xterm { color: blue }']);
  // Ao destruir o terminal, o xterm chama remove(): a folha sai junto.
  criado.remove();
  expect(adotadas()).toEqual([]);
  expect(caixa.childElementCount).toBe(1);
});

test('fora da montagem, e mesmo se ela falhar, o createElement volta a ser o do documento', () => {
  temAdotadas(document);
  const opcoes = { documento: document, Folha: FolhaFalsa as unknown as typeof CSSStyleSheet };
  expect(() =>
    comEstiloSemInline(() => {
      throw new Error('falhou no meio');
    }, opcoes),
  ).toThrow('falhou no meio');
  expect(Object.hasOwn(document, 'createElement')).toBe(false);
  expect(document.createElement('style')).toBeInstanceOf(HTMLStyleElement);
});

test('sem folha construída no navegador, fica o <style> de sempre (a CSP o recusa, mas nada quebra)', () => {
  const criado = comEstiloSemInline(() => document.createElement('style'), { documento: document, Folha: null });
  expect(criado).toBeInstanceOf(HTMLStyleElement);
});
