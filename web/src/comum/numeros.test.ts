import { expect, test } from 'vitest';
import { duracao, diaEHora, horaCurta, linkSeguro, usd } from './numeros.ts';

test('as horas saem no fuso da máquina (nos testes, UTC-3)', () => {
  expect(diaEHora('2026-12-10T12:00:00.000Z')).toBe('10/12 09:00');
  expect(diaEHora('2026-12-11T02:30:00.000Z')).toBe('10/12 23:30');
  expect(diaEHora('não é data')).toBe('');
  expect(horaCurta(Date.parse('2026-12-10T12:20:05.000Z'))).toBe('09:20:05');
});

test('dinheiro e duração', () => {
  expect(usd(3.5)).toBe('US$ 3,50');
  expect(usd(null)).toBe('US$ 0,00');
  expect([duracao(900), duracao(12_400), duracao(180_000), duracao(null)]).toEqual(['900 ms', '12,4 s', '3 min', '']);
});

test('só endereço https vira link', () => {
  expect(linkSeguro('https://github.com/exemplo/loja/issues/1')).toBe('https://github.com/exemplo/loja/issues/1');
  expect(linkSeguro('javascript:alert(1)')).toBeNull();
  expect(linkSeguro('http://exemplo.com')).toBeNull();
});
