// @vitest-environment jsdom
// Acessibilidade: o diálogo que prende e devolve o foco, o anúncio dos avisos numa região viva que já existe antes do
// texto e as setas nas abas. O contraste dos tokens fica em testes/contraste.test.ts.

import { act, useState, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';
import { ligarSetasNasAbas } from './comum/abas.ts';
import { Anuncio } from './comum/Aviso.tsx';
import { prenderFoco } from './comum/dialogo.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const montadas: (() => void)[] = [];
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
});
async function montar(el: ReactElement): Promise<{ div: HTMLElement; trocar: (el: ReactElement) => Promise<void> }> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  return { div, trocar: async (novo) => act(async () => raiz.render(novo)) };
}
const tab = (alvo: Element, shift = false) => {
  const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true });
  alvo.dispatchEvent(e);
  return e.defaultPrevented;
};

function Dialogo({ aoFechar }: { aoFechar: () => void }) {
  return (
    <div ref={prenderFoco} role="dialog" aria-label="Teste">
      <input aria-label="Nome" />
      <button disabled>Desligado</button>
      <button onClick={aoFechar}>Fechar</button>
    </div>
  );
}
function ComDialogo() {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button id="abrir" onClick={() => setAberto(true)}>
        Abrir
      </button>
      {aberto && <Dialogo aoFechar={() => setAberto(false)} />}
    </>
  );
}

test('diálogo: o foco entra no primeiro campo, o Tab fica dentro (nos dois sentidos) e, ao fechar, volta para quem abriu', async () => {
  const { div } = await montar(<ComDialogo />);
  const abrir = div.querySelector<HTMLButtonElement>('#abrir')!;
  abrir.focus();
  await act(async () => abrir.click());
  const campo = div.querySelector('input')!;
  const fechar = [...div.querySelectorAll('button')].find((b) => b.textContent === 'Fechar')!;
  expect(document.activeElement).toBe(campo);
  // Shift+Tab no primeiro vai ao último (o botão desligado não conta); Tab no último volta ao primeiro.
  expect(tab(campo, true)).toBe(true);
  expect(document.activeElement).toBe(fechar);
  expect(tab(fechar)).toBe(true);
  expect(document.activeElement).toBe(campo);
  // No meio, o Tab segue o navegador.
  expect(tab(campo)).toBe(false);
  await act(async () => fechar.click());
  expect(div.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(abrir);
});

test('diálogo: com o foco já dentro (autoFocus), não o tira de lá', async () => {
  function ComAuto() {
    return (
      <div ref={prenderFoco} role="dialog" aria-label="Teste">
        <button>Primeiro</button>
        <textarea aria-label="Texto" autoFocus />
      </div>
    );
  }
  const { div } = await montar(<ComAuto />);
  expect(document.activeElement).toBe(div.querySelector('textarea'));
});

test('anúncio dos avisos: as regiões vivas existem antes do texto, o aviso comum vai para a polida e o erro para a de alerta', async () => {
  const { div, trocar } = await montar(<Anuncio aviso={null} />);
  const polida = div.querySelector('[role="status"]')!;
  const alerta = div.querySelector('[role="alert"]')!;
  expect(polida.getAttribute('aria-live')).toBe('polite');
  expect(polida.textContent).toBe('');
  expect(alerta.textContent).toBe('');
  await trocar(<Anuncio aviso={{ texto: 'Feito.', erro: false }} />);
  expect(div.querySelector('[role="status"]')).toBe(polida);
  expect(polida.textContent).toBe('Feito.');
  expect(alerta.textContent).toBe('');
  await trocar(<Anuncio aviso={{ texto: 'Não deu.', erro: true }} />);
  expect(div.querySelector('[role="alert"]')).toBe(alerta);
  expect(alerta.textContent).toBe('Não deu.');
  expect(polida.textContent).toBe('');
});

test('abas: as setas, Home e End andam entre as abas da mesma lista, sem trocar de aba (Enter troca)', async () => {
  const desligar = ligarSetasNasAbas(document);
  try {
    const { div } = await montar(
      <>
        <div role="tablist" aria-label="Telas">
          <button role="tab" aria-selected="true">
            A
          </button>
          <button role="tab" aria-selected="false">
            B
          </button>
          <button role="tab" aria-selected="false">
            C
          </button>
        </div>
        <button id="fora">fora</button>
      </>,
    );
    const [a, b, c] = [...div.querySelectorAll<HTMLElement>('[role="tab"]')];
    const tecla = (key: string) => {
      const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(e);
      return e.defaultPrevented;
    };
    a!.focus();
    expect(tecla('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(b);
    tecla('End');
    expect(document.activeElement).toBe(c);
    tecla('ArrowRight');
    expect(document.activeElement).toBe(a);
    tecla('ArrowLeft');
    expect(document.activeElement).toBe(c);
    tecla('Home');
    expect(document.activeElement).toBe(a);
    expect(a!.getAttribute('aria-selected')).toBe('true');
    // Fora de uma aba, as setas não são dela.
    div.querySelector<HTMLElement>('#fora')!.focus();
    expect(tecla('ArrowRight')).toBe(false);
  } finally {
    desligar();
  }
});
