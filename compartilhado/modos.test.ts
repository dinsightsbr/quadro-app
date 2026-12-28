import { expect, test } from 'vitest';
import { ehModoDoQuadro, MODO_PADRAO, MODOS_DO_QUADRO, modoNaLeitura } from './modos.ts';

test('os modos do Quadro: pedir permissão (o dos assuntos novos), aceitar edições, planejar e o automático; nunca bypass nem dontAsk', () => {
  expect(MODOS_DO_QUADRO).toEqual(['default', 'acceptEdits', 'plan', 'auto']);
  expect(MODO_PADRAO).toBe('default');
  for (const m of MODOS_DO_QUADRO) expect(ehModoDoQuadro(m)).toBe(true);
  for (const m of ['bypassPermissions', 'dontAsk', 'manual', '', null, 3, 'AUTO']) expect(ehModoDoQuadro(m)).toBe(false);
});

test('a filha de leitura não aceita edições nem o automático: vale pedir permissão', () => {
  expect(modoNaLeitura('acceptEdits')).toBe('default');
  expect(modoNaLeitura('auto')).toBe('default');
  expect(modoNaLeitura('plan')).toBe('plan');
  expect(modoNaLeitura('default')).toBe('default');
});
