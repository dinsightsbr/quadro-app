// O relógio de minuto: o "há 5 min" dos cartões e dos painéis anda sozinho, sem depender de o quadro mudar.

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { criarRelogio } from './relogio.ts';

beforeEach(() => void vi.useFakeTimers({ now: Date.parse('2026-11-26T12:00:10.000Z') }));
afterEach(() => void vi.useRealTimers());

test('avisa quem assina a cada minuto, e a hora lida só anda junto com o aviso', () => {
  const relogio = criarRelogio();
  const aviso = vi.fn();
  const parar = relogio.assinar(aviso);
  const inicio = relogio.agora();
  expect(inicio).toBe(Date.now());
  vi.advanceTimersByTime(59_000);
  expect(aviso).not.toHaveBeenCalled();
  expect(relogio.agora()).toBe(inicio); // a mesma leitura entre dois avisos: o React não refaz nada à toa
  vi.advanceTimersByTime(1_000);
  expect(aviso).toHaveBeenCalledTimes(1);
  expect(relogio.agora() - inicio).toBe(60_000);
  parar();
});

test('um temporizador só para todos os que assinam, e nenhum quando ninguém assina', () => {
  const relogio = criarRelogio();
  expect(vi.getTimerCount()).toBe(0);
  const a = relogio.assinar(() => {});
  const b = relogio.assinar(() => {});
  expect(vi.getTimerCount()).toBe(1);
  a();
  expect(vi.getTimerCount()).toBe(1);
  b();
  expect(vi.getTimerCount()).toBe(0);
});

test('sem ninguém assinando, a leitura não fica parada na hora antiga', () => {
  const relogio = criarRelogio();
  relogio.assinar(() => {})();
  vi.advanceTimersByTime(5 * 60_000);
  expect(relogio.agora()).toBe(Date.now());
  // E continua a mesma dentro do minuto: o React lê duas vezes na mesma renderização e espera o mesmo valor.
  const lida = relogio.agora();
  vi.advanceTimersByTime(20_000);
  expect(relogio.agora()).toBe(lida);
});
