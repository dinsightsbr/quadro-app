// @vitest-environment jsdom
// O código de pareamento na tela Máquinas: esta máquina dá o token, e o código de uso único aparece só depois do clique.
// DOM simulado e API de mentira.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CodigoDePareamento } from './quadro/Maquinas.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let chamadas: { url: string; corpo: unknown }[];
beforeEach(() => {
  chamadas = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    chamadas.push({ url, corpo: JSON.parse(String(init?.body ?? 'null')) });
    return new Response(JSON.stringify({ codigo: '1234-5678', expiraEm: Date.now() + 600_000 }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});
const montadas: (() => void)[] = [];
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

async function montar(el: ReactElement): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  return div;
}

test('o código de pareamento desta máquina só sai com o clique, com a validade', async () => {
  const div = await montar(<CodigoDePareamento avisar={() => {}} />);
  expect(chamadas).toEqual([]);
  const botao = [...div.querySelectorAll('button')].find((b) => b.textContent?.includes('Código de pareamento'))!;
  await act(async () => botao.click());
  expect(chamadas).toEqual([{ url: '/api/maquinas/codigo', corpo: {} }]);
  expect(div.textContent).toContain('1234-5678');
  expect(div.textContent).toContain('uma vez só');
});
