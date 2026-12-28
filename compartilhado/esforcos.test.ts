import { expect, test } from 'vitest';
import { ehEsforco, ESFORCOS_DO_QUADRO, ROTULO_ESFORCO } from './esforcos.ts';

test('os esforços do Quadro são os níveis que o Claude Agent SDK aceita, e nada mais', () => {
  expect(ESFORCOS_DO_QUADRO).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
  for (const e of ESFORCOS_DO_QUADRO) {
    expect(ehEsforco(e)).toBe(true);
    expect(ROTULO_ESFORCO[e]).toBeTruthy();
  }
  // Só o texto exato de um nível: nada de maiúscula, espaço, número, lista nem nome de propriedade de objeto.
  for (const v of ['', 'ultra', 'HIGH', 'high ', 3, null, undefined, {}, ['high'], '__proto__', 'constructor', 'toString']) expect(ehEsforco(v)).toBe(false);
});

test('cada nível tem o nome em português que a tela mostra', () => {
  expect(ROTULO_ESFORCO).toEqual({ low: 'baixo', medium: 'médio', high: 'alto', xhigh: 'muito alto', max: 'máximo' });
});
