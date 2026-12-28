// @vitest-environment jsdom
// O endereço com bilhete da imagem, do quadro e dos links: a tela pede, usa e troca sozinha o que venceu.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { comBilhete } from '../testes/bilhete.ts';
import { ImagemDaApi, LinkDaApi, QuadroDaApi, TROCAR_O_LINK_MS } from './bytes.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FOTO = '/api/assuntos/pai/anexos/0f0e0d0c-0b0a-4909-8807-060504030201';
const TELA = '/api/assuntos/pai/artefato?c=docs%2Ftela.html';
let pedidos: string[];
let recusar: boolean;
const montadas: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  pedidos = [];
  recusar = false;
  vi.stubGlobal('fetch', async (url: string, o: { method: string; body: string }) => {
    expect([url, o.method]).toEqual(['/api/bilhete', 'POST']);
    const { caminho } = JSON.parse(o.body) as { caminho: string };
    pedidos.push(caminho);
    return recusar ? new Response('{"erro":"não"}', { status: 500 }) : new Response(JSON.stringify({ endereco: comBilhete(caminho, `n${pedidos.length}`) }));
  });
});
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const andar = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function montar(el: ReactElement) {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  const desenhar = async (x: ReactElement) => {
    await act(async () => raiz.render(x));
    await andar();
  };
  await desenhar(el);
  return { div, desenhar };
}

test('imagem: o endereço venceu antes de ela carregar, a tela pede outro; a que não existe para depois de duas trocas', async () => {
  const { div } = await montar(<ImagemDaApi caminho={FOTO} alt="foto" />);
  const img = div.querySelector('img')!;
  const falhar = async () => {
    await act(async () => void img.dispatchEvent(new Event('error')));
    await andar();
  };
  expect(img.getAttribute('src')).toBe(comBilhete(FOTO, 'n1'));
  await falhar();
  expect(img.getAttribute('src')).toBe(comBilhete(FOTO, 'n2'));
  await act(async () => void img.dispatchEvent(new Event('load')));
  for (let i = 0; i < 5; i += 1) await falhar();
  expect(pedidos).toHaveLength(4);
});

test('imagem: trocou de arquivo, o endereço do anterior não aparece no novo', async () => {
  const { div, desenhar } = await montar(<ImagemDaApi caminho={FOTO} alt="" />);
  recusar = true;
  const outra = FOTO.replace(/1$/, '2');
  await desenhar(<ImagemDaApi caminho={outra} alt="" />);
  expect(div.querySelector('img')!.getAttribute('src')).toBeNull();
  // Sem resposta boa do servidor, tenta de novo sozinha.
  recusar = false;
  await andar(2000);
  expect(div.querySelector('img')!.getAttribute('src')).toBe(comBilhete(outra, 'n3'));
});

test('quadro: nasce já com o endereço, em sandbox sem permissão, e não recarrega sozinho', async () => {
  const { div } = await montar(<QuadroDaApi className="art-quadro" caminho={TELA} title="Tela" />);
  const quadro = div.querySelector('iframe')!;
  expect([quadro.getAttribute('src'), quadro.getAttribute('sandbox'), quadro.getAttribute('referrerpolicy')]).toEqual([comBilhete(TELA, 'n1'), '', 'no-referrer']);
  await andar(10 * 60_000);
  expect([div.querySelector('iframe'), pedidos.length]).toEqual([quadro, 1]);
});

test('link: o endereço é trocado antes de vencer; o que ficou velho pede outro no clique e segue', async () => {
  const { div } = await montar(<LinkDaApi caminho={TELA} target="_blank">Abrir em janela</LinkDaApi>);
  const a = div.querySelector('a')!;
  const abertos: string[] = [];
  // O jsdom não navega: anota o que o navegador abriria.
  document.body.addEventListener('click', (e) => {
    if (!e.defaultPrevented) abertos.push(a.getAttribute('href')!);
    e.preventDefault();
  });
  const clicar = async () => {
    await act(async () => a.click());
    await andar();
  };
  await clicar();
  await andar(TROCAR_O_LINK_MS);
  await clicar();
  expect(abertos).toEqual([comBilhete(TELA, 'n1'), comBilhete(TELA, 'n2')]);
  // Com a janela escondida (ou a máquina dormindo) ninguém troca, e o endereço vence.
  const visivel = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await andar(5 * 60_000);
  visivel.mockRestore();
  expect(pedidos).toHaveLength(2);
  await clicar();
  expect(abertos.slice(2)).toEqual([comBilhete(TELA, 'n3')]);
});
