import { expect, test } from 'vitest';
import { haQuantoTempo, textoDaEspera, textoDaEsperaComTempo } from './segundoPlano.ts';

const DESDE = '2026-12-03T22:00:00.000Z';
const depois = (min: number) => Date.parse(DESDE) + min * 60_000;

test('o texto da espera, com uma e com várias tarefas', () => {
  expect(textoDaEspera({ n: 1, descricao: 'Vigia dos testes da loja' })).toBe('Esperando 1 tarefa em segundo plano: Vigia dos testes da loja');
  expect(textoDaEspera({ n: 3, descricao: 'Vigia dos testes da loja' })).toBe('Esperando 3 tarefas em segundo plano: Vigia dos testes da loja e mais 2');
});

test('há quanto tempo: minutos, horas e o que não é data', () => {
  expect(haQuantoTempo(DESDE, depois(0.5))).toBe('há menos de 1 min');
  expect(haQuantoTempo(DESDE, depois(12))).toBe('há 12 min');
  expect(haQuantoTempo(DESDE, depois(120))).toBe('há 2 h');
  expect(haQuantoTempo(DESDE, depois(130))).toBe('há 2 h 10 min');
  // Relógio da tela atrás do servidor: nunca "há -3 min".
  expect(haQuantoTempo(DESDE, depois(-3))).toBe('há menos de 1 min');
  expect(haQuantoTempo('não é data', depois(1))).toBe('');
  expect(textoDaEsperaComTempo({ n: 1, descricao: 'Vigia', desde: DESDE }, depois(40))).toBe('Esperando 1 tarefa em segundo plano: Vigia, há 40 min');
  expect(textoDaEsperaComTempo({ n: 1, descricao: 'Vigia', desde: '' }, depois(40))).toBe('Esperando 1 tarefa em segundo plano: Vigia');
});
