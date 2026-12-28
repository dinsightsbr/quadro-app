// Quando o quadro pode animar um movimento: só com o palco à vista há pelo menos um quadro de animação. O defeito que
// isto cobre: na aba Issues e PRs o palco fica escondido (0 × 0); o atalho "N cartões" volta para o quadro e pede um
// movimento animado no mesmo instante, e o React Flow, que ainda guardava o tamanho zero, animava com NaN e derrubava a
// interface inteira.

import { expect, test } from 'vitest';
import { vigiarPalco } from './palco.ts';

/** Um palco e uma janela de mentira: o teste diz o tamanho que o ResizeObserver avisa e quando passa um quadro. */
function cena(inicial: { width: number; height: number }) {
  const quadros: (() => void)[] = [];
  const estado = { avisar: (_w: number, _h: number): void => {}, observando: 0 };
  class Observador {
    constructor(aoMudar: (entradas: { contentRect: { width: number; height: number } }[]) => void) {
      estado.avisar = (width, height) => aoMudar([{ contentRect: { width, height } }]);
    }
    observe() {
      estado.observando += 1;
    }
    disconnect() {
      estado.observando -= 1;
    }
  }
  const janela = { ResizeObserver: Observador as unknown as typeof ResizeObserver, requestAnimationFrame: (f: () => void) => quadros.push(f) };
  const palco = { getBoundingClientRect: () => inicial } as unknown as Element;
  return { palco, janela, estado, passarQuadro: () => quadros.splice(0).forEach((f) => f()) };
}

test('palco à vista ao montar: pode animar', () => {
  const c = cena({ width: 1440, height: 800 });
  expect(vigiarPalco(c.palco, c.janela).podeAnimar()).toBe(true);
});

test('palco escondido ao montar (aba Issues e PRs aberta): não anima', () => {
  const c = cena({ width: 0, height: 0 });
  expect(vigiarPalco(c.palco, c.janela).podeAnimar()).toBe(false);
});

test('palco que voltou à tela: só anima depois do quadro de animação seguinte ao aviso de tamanho', () => {
  const c = cena({ width: 1440, height: 800 });
  const vigia = vigiarPalco(c.palco, c.janela);
  c.estado.avisar(0, 0); // a aba Issues e PRs escondeu o quadro
  expect(vigia.podeAnimar()).toBe(false);
  c.estado.avisar(1440, 800); // voltou: o React Flow recebe o tamanho novo neste mesmo lote de avisos
  expect(vigia.podeAnimar()).toBe(false);
  c.passarQuadro();
  expect(vigia.podeAnimar()).toBe(true);
});

test('escondido de novo antes do quadro seguinte: continua sem animar', () => {
  const c = cena({ width: 1440, height: 800 });
  const vigia = vigiarPalco(c.palco, c.janela);
  c.estado.avisar(0, 0);
  c.estado.avisar(1440, 800);
  c.estado.avisar(0, 0);
  c.passarQuadro();
  expect(vigia.podeAnimar()).toBe(false);
});

test('sem ResizeObserver (jsdom): anima sempre, como antes', () => {
  const c = cena({ width: 0, height: 0 });
  expect(vigiarPalco(c.palco, { requestAnimationFrame: c.janela.requestAnimationFrame }).podeAnimar()).toBe(true);
});

test('parar desliga o observador', () => {
  const c = cena({ width: 1440, height: 800 });
  const vigia = vigiarPalco(c.palco, c.janela);
  expect(c.estado.observando).toBe(1);
  vigia.parar();
  expect(c.estado.observando).toBe(0);
});
