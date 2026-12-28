// A fila de pedidos da paleta às abas: um por tipo, tomado por quem atende, e o velho some sozinho.

import { afterEach, expect, test } from 'vitest';
import { lerPedidos, limparPedidos, pedidoDe, pedir, tomar } from './pedidos.ts';

afterEach(limparPedidos);

test('um pedido por tipo; pedidoDe ignora o vencido; quem atende toma', () => {
  pedir({ tipo: 'atualizar', maquina: 'servidor' }, 1000);
  pedir({ tipo: 'atualizar', maquina: 'reserva' }, 2000);
  pedir({ tipo: 'passar', id: 'x' }, 2000);
  expect(lerPedidos().filter((p) => p.tipo === 'atualizar')).toHaveLength(1);
  const p = pedidoDe(lerPedidos(), 'atualizar', 3000)!;
  expect(p.maquina).toBe('reserva');
  expect(pedidoDe(lerPedidos(), 'atualizar', 40_000)).toBeNull();
  tomar(p.n);
  expect(pedidoDe(lerPedidos(), 'atualizar', 3000)).toBeNull();
  expect(pedidoDe(lerPedidos(), 'passar', 3000)?.id).toBe('x');
});
