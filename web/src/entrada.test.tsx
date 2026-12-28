// @vitest-environment jsdom
// A entrada da página: a chave sai do endereço na hora, vira sessão uma vez, e sem sessão a tela fica parada.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api } from './api.ts';
import { Entrada } from './entrada/Entrada.tsx';
import { sair, tirarChaveDoEndereco } from './entrada/sessao.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CHAVE = 'k'.repeat(43);
const SEGREDO = 's'.repeat(43);
const guardado = () => localStorage.getItem('quadro.segredo');
/** O cookie de mentira: o servidor de mentira, como o de verdade, só abre com ele e o segredo no cabeçalho. */
let dentro: boolean;
let chamadas: { url: string; corpo: unknown }[];
let desmontar: (() => void) | null = null;

beforeEach(() => {
  dentro = false;
  chamadas = [];
  localStorage.clear();
  history.replaceState(null, '', '/');
  vi.stubGlobal('fetch', async (url: string, o?: { body?: string; headers?: Record<string, string> }) => {
    chamadas.push({ url, corpo: o?.body ? JSON.parse(o.body) : null });
    const json = (status: number, dados: unknown) => new Response(JSON.stringify(dados), { status });
    if (url === '/api/entrar') {
      const { chave } = JSON.parse(o!.body!) as { chave: string };
      if (chave !== CHAVE) return json(403, { erro: 'Este link já foi usado ou venceu.' });
      dentro = true;
      return json(200, { ok: true, segredo: SEGREDO });
    }
    if (!dentro || o?.headers?.['X-Quadro-Segredo'] !== SEGREDO) return json(401, { erro: 'Você não entrou', entrar: true });
    if (url === '/api/sair') dentro = false;
    return json(200, { ok: true });
  });
});
afterEach(() => {
  if (desmontar) act(desmontar);
  desmontar = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

const esperar = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function abrir(endereco: string) {
  history.replaceState(null, '', endereco);
  const chave = tirarChaveDoEndereco();
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  desmontar = () => raiz.unmount();
  await act(async () => raiz.render(<Entrada chave={chave}><p data-quadro>o quadro</p></Entrada>));
  await esperar();
  return div;
}

test('com o link: a chave some do endereço antes de qualquer pedido, é trocada uma vez, e o Quadro aparece', async () => {
  history.replaceState(null, '', `/#entrar=${CHAVE}`);
  expect(tirarChaveDoEndereco()).toBe(CHAVE);
  expect(location.href).not.toContain('entrar');
  expect(tirarChaveDoEndereco()).toBeNull();
  const div = await abrir(`/#entrar=${CHAVE}`);
  expect(location.hash).toBe('');
  expect(chamadas).toEqual([{ url: '/api/entrar', corpo: { chave: CHAVE } }]);
  expect(div.querySelector('[data-quadro]')).toBeTruthy();
  // O segredo que veio na resposta fica no navegador e vai no pedido seguinte.
  expect(guardado()).toBe(SEGREDO);
  expect(await api.maquinas()).toEqual({ ok: true });
});

test('cookie válido com o localStorage vazio: a tela de entrada, com o texto de sempre; o link novo entra', async () => {
  dentro = true;
  const div = await abrir('/');
  expect(div.querySelector('[data-quadro]')).toBeNull();
  expect(div.querySelector('[data-entrada]')!.textContent).toContain('Este navegador ainda não entrou.');
  await act(async () => {
    history.replaceState(null, '', `/#entrar=${CHAVE}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await esperar();
  expect(div.querySelector('[data-quadro]')).toBeTruthy();
});

test('"Sair" apaga os dois: o servidor encerra a sessão com o segredo no pedido, e o segredo sai do navegador, mesmo sem resposta', async () => {
  dentro = true;
  localStorage.setItem('quadro.segredo', SEGREDO);
  const div = await abrir('/');
  await act(async () => void (await sair()));
  expect([dentro, guardado(), div.querySelector('[data-entrada]') !== null]).toEqual([false, null, true]);
  localStorage.setItem('quadro.segredo', SEGREDO);
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  await act(async () => void (await sair()));
  expect(guardado()).toBeNull();
});

test('sem sessão: diz o comando, pergunta uma vez só e fica parada', async () => {
  const div = await abrir('/');
  expect(div.querySelector('[data-quadro]')).toBeNull();
  expect(div.querySelector('[data-entrada]')!.textContent).toContain('npm run entrar');
  await esperar(150);
  expect(chamadas).toHaveLength(1);
});

test('link vencido: a tela diz por quê; o link novo colado na mesma aba entra', async () => {
  const div = await abrir(`/#entrar=${'v'.repeat(43)}`);
  expect(div.querySelector('[role="alert"]')!.textContent).toMatch(/já foi usado ou venceu/);
  await act(async () => {
    history.replaceState(null, '', `/#entrar=${CHAVE}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await esperar();
  expect(location.hash).toBe('');
  expect(div.querySelector('[data-quadro]')).toBeTruthy();
});

test('link já usado num navegador que está dentro não tira ninguém', async () => {
  dentro = true;
  localStorage.setItem('quadro.segredo', SEGREDO);
  const div = await abrir(`/#entrar=${'v'.repeat(43)}`);
  expect(div.querySelector('[data-quadro]')).toBeTruthy();
});

test('a sessão que acaba no meio leva à entrada; o 401 que vem de outra máquina, não', async () => {
  dentro = true;
  localStorage.setItem('quadro.segredo', SEGREDO);
  const div = await abrir('/');
  expect(div.querySelector('[data-quadro]')).toBeTruthy();
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ erro: 'token recusado' }), { status: 401 }));
  await act(async () => void (await api.maquinas().catch(() => {})));
  expect(div.querySelector('[data-quadro]')).toBeTruthy();
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ erro: 'Você não entrou', entrar: true }), { status: 401 }));
  await act(async () => void (await api.maquinas().catch(() => {})));
  expect(div.querySelector('[data-quadro]')).toBeNull();
  expect(div.querySelector('[data-entrada]')).toBeTruthy();
});
