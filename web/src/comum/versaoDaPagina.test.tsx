// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { QuadroAtualizado } from './QuadroAtualizado.tsx';
import { haBuildNovo, marcaDoDocumento, marcaDoHtml } from './versaoDaPagina.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const html = (js: string, css: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="/favicon.svg"><link rel="modulepreload" href="/assets/xterm-zzz.js"><script type="module" crossorigin src="/assets/index-${js}.js"></script><link rel="stylesheet" crossorigin href="/assets/index-${css}.css"></head><body><div id="raiz"></div></body></html>`;

afterEach(() => {
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  vi.unstubAllGlobals();
});

test('a marca de um build são o script de entrada e as folhas de estilo do index.html; o que é carregado sob demanda não conta', () => {
  expect(marcaDoHtml(html('aaa', 'bbb'))).toBe('/assets/index-aaa.js|/assets/index-bbb.css');
  expect(marcaDoHtml(html('aaa', 'bbb'))).toBe(marcaDoHtml(html('aaa', 'bbb').replace('crossorigin src', 'src')));
  expect(marcaDoHtml(html('aaa', 'bbb'))).not.toBe(marcaDoHtml(html('aaa', 'ccc')));
  // O servidor de desenvolvimento (sem /assets/), uma página de erro, um JSON: sem marca.
  expect(marcaDoHtml('<script type="module" src="/src/main.tsx"></script>')).toBeNull();
  expect(marcaDoHtml('{"erro":"não"}')).toBeNull();
  document.head.innerHTML = '<script type="module" src="/assets/index-aaa.js"></script><link rel="stylesheet" href="/assets/index-bbb.css"><link rel="modulepreload" href="/assets/xterm-zzz.js">';
  expect(marcaDoDocumento(document)).toBe('/assets/index-aaa.js|/assets/index-bbb.css');
});

test('"não sei" nunca vira aviso: só há build novo com as duas marcas, e diferentes', () => {
  expect(haBuildNovo('a', 'b')).toBe(true);
  expect(haBuildNovo('a', 'a')).toBe(false);
  expect(haBuildNovo(null, 'b')).toBe(false);
  expect(haBuildNovo('a', null)).toBe(false);
});

test('a página antiga avisa "Quadro atualizado" sem recarregar sozinha; "Recarregar" é da pessoa, e "Agora não" esconde até outro build', async () => {
  let servido = html('aaa', 'bbb');
  let pedidos = 0;
  vi.stubGlobal('fetch', async () => {
    pedidos += 1;
    return new Response(servido, { status: 200 });
  });
  let recarregou = 0;
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  await act(async () => raiz.render(<QuadroAtualizado daPagina={marcaDoHtml(html('aaa', 'bbb'))} intervaloMs={10} recarregar={() => void (recarregou += 1)} />));
  /** Espera mais duas conferências inteiras: o que o servidor serve agora já foi lido. */
  const conferida = async () => {
    const antes = pedidos;
    await act(async () => {
      await vi.waitFor(() => {
        if (pedidos < antes + 2) throw new Error('a página ainda não conferiu o index.html de novo');
      });
    });
  };
  await conferida();
  expect(div.querySelector('.qatual')).toBeNull();
  // O servidor foi atualizado: o index.html que ele serve agora carrega outros arquivos.
  servido = html('novo', 'bbb');
  await conferida();
  expect(div.querySelector('.qatual')?.textContent).toContain('Quadro atualizado');
  expect(recarregou).toBe(0);
  await act(async () => void (div.querySelector('.qatual .btn') as HTMLButtonElement).click());
  expect(recarregou).toBe(1);
  await act(async () => void (div.querySelector('.qatual [aria-label="Agora não"]') as HTMLButtonElement).click());
  expect(div.querySelector('.qatual')).toBeNull();
  await conferida();
  expect(div.querySelector('.qatual')).toBeNull();
  // Outro build: o aviso volta.
  servido = html('mais-novo', 'bbb');
  await conferida();
  expect(div.querySelector('.qatual')).not.toBeNull();
  // O servidor respondeu outra coisa no lugar da página (está reiniciando): o aviso fica como estava.
  servido = '{"erro":"fora"}';
  await conferida();
  expect(div.querySelector('.qatual')).not.toBeNull();
  await act(async () => raiz.unmount());
});
