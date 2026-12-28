// @vitest-environment jsdom
// O campo "Issue" e a medida no painel, e a linha do cartão.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import type { Assunto } from '../../../compartilhado/tipos.ts';
import { EloNoCartao } from '../quadro/EloNoCartao.tsx';
import { EloEMedida } from './EloEMedida.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let caixa: HTMLDivElement | null = null;
afterEach(() => {
  act(() => raiz?.unmount());
  caixa?.remove();
  raiz = null;
});
const montar = (el: React.ReactElement) => {
  caixa = document.createElement('div');
  document.body.append(caixa);
  raiz = createRoot(caixa);
  act(() => raiz!.render(el));
  return caixa;
};

const base = {
  id: 'a',
  titulo: 'Login',
  quadro: true,
  issue: {
    repo: 'acme/loja',
    numero: 12,
    url: 'https://github.com/acme/loja/issues/12',
    fonte: 'branch',
  },
  medida: { turnos: 2, ativoMs: 80 * 60_000, esperandoMs: 6 * 60_000, custoUsd: 0.42, semCusto: 0, tokens: { entrada: 12_000, saida: 3_000, cacheLida: 50_000, cacheCriada: 1_000 } },
} as unknown as Assunto;

test('o painel mostra a issue com o link e a fonte, e a medida', () => {
  const el = montar(<EloEMedida a={base} aoSalvar={async () => {}} />);
  const link = el.querySelector('a')!;
  expect(link.getAttribute('href')).toBe('https://github.com/acme/loja/issues/12');
  expect(el.textContent).toContain('acme/loja#12');
  expect(el.textContent).toContain('pela branch');
  expect(el.textContent).toContain('1 h 20 min');
  expect(el.textContent).toContain('6 min');
  expect(el.textContent).toContain('US$ 0,42');
  expect(el.textContent).toContain('16 mil');
});

test('trocar a issue manda o texto; "Tirar" manda null e "Automático" volta ao elo automático', async () => {
  const aoSalvar = vi.fn(async () => {});
  const el = montar(<EloEMedida a={base} aoSalvar={aoSalvar} />);
  const botao = (texto: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(texto))!;
  await act(async () => botao('Tirar').click());
  expect(aoSalvar).toHaveBeenLastCalledWith(null);
  await act(async () => botao('Trocar').click());
  const input = el.querySelector('input')!;
  const definir = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    definir.call(input, 'acme/api#3');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => el.querySelector('form')!.requestSubmit());
  expect(aoSalvar).toHaveBeenLastCalledWith('acme/api#3');
  await act(async () => botao('Trocar').click());
  await act(async () => botao('Automático').click());
  expect(aoSalvar).toHaveBeenLastCalledWith('automatico');
});

test('sem issue e sem medida: o convite para ligar e o aviso de que a medida começa no próximo turno', () => {
  const el = montar(<EloEMedida a={{ ...base, issue: null, medida: null }} aoSalvar={async () => {}} />);
  expect(el.textContent).toContain('Sem issue');
  expect(el.textContent).toContain('Ligar a uma issue');
  expect(el.textContent).toContain('próximo turno');
});

test('a linha do cartão: o número da issue e o tempo com o custo', () => {
  const el = montar(<EloNoCartao a={base} />);
  expect(el.querySelector('a.nissue')!.textContent).toBe('#12');
  expect(el.querySelector('.nmed')!.textContent).toBe('1 h 20 min · US$ 0,42');
});
