// O que a escuta junta no campo: nenhum evento do reconhecedor apaga o que já foi falado.

import { expect, test } from 'vitest';
import { aplicarResultados, novoDitado, reancorarDitado } from './voz.ts';

const lista = (...partes: string[]) => partes.map((t) => [{ transcript: t }]);

test('a fala entra depois do que já estava no campo, e a revisão do provisório troca o texto', () => {
  const d = novoDitado('Antes');
  expect(aplicarResultados(d, lista('corrija a'))).toBe('Antes corrija a');
  expect(aplicarResultados(d, lista('corrija a R002'))).toBe('Antes corrija a R002');
  expect(aplicarResultados(d, lista('corrija a R002', 'agora'))).toBe('Antes corrija a R002 agora');
  // O reconhecedor revê o que ouviu: a revisão vale.
  expect(aplicarResultados(d, lista('corrija a R002', 'agora mesmo'))).toBe('Antes corrija a R002 agora mesmo');
});

test('a lista que chega vazia depois de já ter trazido fala não apaga o campo', () => {
  const d = novoDitado('');
  expect(aplicarResultados(d, lista('tudo o que eu acabei de falar'))).toBe('tudo o que eu acabei de falar');
  expect(aplicarResultados(d, lista())).toBeNull();
  expect(aplicarResultados(d, lista(''))).toBeNull();
  expect(aplicarResultados(d, lista('   '), true)).toBeNull();
  // E a fala continua de onde estava.
  expect(d.falado).toBe('tudo o que eu acabei de falar');
});

test('sem fala nenhuma, a lista vazia não muda o campo', () => {
  const d = novoDitado('Antes');
  expect(aplicarResultados(d, lista())).toBe('Antes');
});

test('a lista que recomeça com outra fala (o reconhecedor reiniciou por dentro) guarda o que já foi dito', () => {
  const d = novoDitado('Antes');
  aplicarResultados(d, lista('a primeira frase inteira', 'e a segunda'));
  // Menos resultados que antes, com outra fala: a de antes fica no campo, e a nova entra depois.
  expect(aplicarResultados(d, lista('uma terceira'))).toBe('Antes a primeira frase inteira e a segunda uma terceira');
  expect(aplicarResultados(d, lista('uma terceira frase', 'e mais'))).toBe('Antes a primeira frase inteira e a segunda uma terceira frase e mais');
});

test('a lista que encolhe com a mesma fala (os resultados foram juntados) é só uma revisão: nada duplica', () => {
  const d = novoDitado('');
  aplicarResultados(d, lista('a primeira frase inteira', 'e a segunda'));
  expect(aplicarResultados(d, lista('a primeira frase inteira e a segunda parte'))).toBe('a primeira frase inteira e a segunda parte');
});

test('depois do "parar", o fim da fala entra, mas não encurta o campo para menos da metade', () => {
  const d = novoDitado('');
  aplicarResultados(d, lista('só as telas do caixa', 'e o site também'));
  // O fim da fala, revisto: entra.
  expect(aplicarResultados(d, lista('só as telas do caixa', 'e o site também, por favor'), true)).toBe('só as telas do caixa e o site também, por favor');
  // Um evento do fim só com o último pedaço não apaga o resto.
  expect(aplicarResultados(d, lista('só as telas do caixa', 'por'), true)).toBe('só as telas do caixa por');
  const e = novoDitado('');
  aplicarResultados(e, lista('uma frase bem comprida que a pessoa acabou de ditar inteira'));
  expect(aplicarResultados(e, lista('uma'), true)).toBeNull();
  expect(e.falado).toBe('uma frase bem comprida que a pessoa acabou de ditar inteira');
});

test('a pessoa mexe no campo com a escuta ligada: a fala de depois entra no fim do texto novo', () => {
  const d = novoDitado('');
  aplicarResultados(d, lista('corrija a R002'));
  reancorarDitado(d, 'corrija a R003.');
  // O resultado que já estava no campo não volta.
  expect(aplicarResultados(d, lista('corrija a R002'))).toBe('corrija a R003.');
  expect(aplicarResultados(d, lista('corrija a R002', 'e a R004'))).toBe('corrija a R003. e a R004');
  // Depois de reancorar, a lista que recomeça não repete nem apaga: o campo fica, e a fala nova entra depois.
  expect(aplicarResultados(d, lista('e por fim'))).toBe('corrija a R003. e a R004 e por fim');
});
