// O estado de uma máquina como a tela mostra: ligada, fora do ar e simulada, com o mesmo texto, o mesmo
// ícone e a mesma classe em todas as telas.

import { expect, test } from 'vitest';
import { estadoDaMaquina } from './maquina.tsx';

test('ligada, fora do ar e simulada: texto, ícone e classe', () => {
  expect(estadoDaMaquina({ estado: 'ligada' })).toEqual({ chave: 'ligada', texto: 'ligada', icone: 'maquina' });
  expect(estadoDaMaquina({ estado: 'fora do ar' })).toEqual({ chave: 'fora', texto: 'fora do ar', icone: 'desligar' });
  expect(estadoDaMaquina({ estado: 'simulada' })).toEqual({ chave: 'simulada', texto: 'simulada', icone: 'maquina' });
  // Esta máquina está sempre ligada para ela mesma.
  expect(estadoDaMaquina({ estado: 'fora do ar', local: true })).toEqual({ chave: 'ligada', texto: 'esta máquina', icone: 'maquina' });
  // Sem estado (o assunto só diz se a máquina dele está fora do ar).
  expect(estadoDaMaquina({ foraDoAr: true }).chave).toBe('fora');
  expect(estadoDaMaquina({}).chave).toBe('ligada');
});
