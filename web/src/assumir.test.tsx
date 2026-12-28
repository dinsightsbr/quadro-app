// @vitest-environment jsdom
// "Continuar aqui" na tela: a faixa da conversa aberta por fora (o que pode, o que não pode com o motivo à vista, e a da
// pasta do app, que abre a lista de contas). DOM simulado.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { ReactElement } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { ContinuarAqui } from './painel/ContinuarAqui.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const montadas: (() => void)[] = [];
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
});
function montar(el: ReactElement): HTMLElement {
  const no = document.createElement('div');
  document.body.append(no);
  const raiz = createRoot(no);
  act(() => raiz.render(el));
  montadas.push(() => raiz.unmount());
  return no;
}
const botao = (no: HTMLElement, texto: string) => [...no.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto);

test('a faixa do painel: "Continuar aqui" com um clique, e desligado com o motivo à vista', () => {
  const aoContinuar = vi.fn();
  const faixa = (no: HTMLElement) => no.querySelector<HTMLElement>('[data-continuar-aqui]')!;
  // Pode: a faixa diz o que é, e o clique traz a conversa.
  let no = montar(<ContinuarAqui assumir={{ pode: true, motivo: null }} aoContinuar={aoContinuar} />);
  expect(faixa(no).getAttribute('aria-label')).toBe('Conversa aberta por fora do Quadro');
  expect(faixa(no).textContent).toMatch(/Conversa aberta por fora do Quadro\./);
  expect(botao(no, 'Continuar aqui')!.title).toBe('Passa a receber mensagem por aqui, na mesma pasta e conta. Nada é enviado agora.');
  act(() => botao(no, 'Continuar aqui')!.click());
  expect(aoContinuar).toHaveBeenCalledTimes(1);
  // Não pode: desligado, com o motivo escrito na faixa (e não só na dica) e ligado ao botão para o leitor de tela.
  no = montar(<ContinuarAqui assumir={{ pode: false, motivo: 'A conversa está em uso (o processo 4242 do Claude Code está com esta sessão aberta).' }} aoContinuar={aoContinuar} />);
  const desligado = botao(no, 'Continuar aqui')!;
  expect(desligado.disabled).toBe(true);
  expect(faixa(no).querySelector('[data-motivo]')!.textContent).toMatch(/processo 4242/);
  expect(no.ownerDocument.getElementById(desligado.getAttribute('aria-describedby')!)!.textContent).toMatch(/processo 4242/);
  expect(faixa(no).dataset.continuarAqui).toBe('nao');
  // Um pedido a caminho: o botão espera.
  no = montar(<ContinuarAqui assumir={{ pode: true, motivo: null }} ocupado aoContinuar={aoContinuar} />);
  expect(botao(no, 'Continuar aqui')!.disabled).toBe(true);
  // Conversa que ainda não gravou nada (sem o campo): nenhuma faixa.
  no = montar(<ContinuarAqui assumir={undefined} aoContinuar={aoContinuar} />);
  expect(no.querySelector('button')).toBeNull();
  expect(no.querySelector('[data-continuar-aqui]')).toBeNull();
});
