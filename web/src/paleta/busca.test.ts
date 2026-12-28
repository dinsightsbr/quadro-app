// A busca aproximada da paleta: sem biblioteca, sem acento e sem caixa; palavras em qualquer ordem; letras salteadas
// valem menos que o pedaço inteiro; o título pesa mais que o resto.

import { expect, test } from 'vitest';
import { buscar, normalizar, pontuar } from './busca.ts';

test('normalizar tira acento e caixa', () => {
  expect(normalizar('Última Ação São')).toBe('ultima acao sao');
});

test('pontuar: pedaço inteiro, palavras em qualquer ordem e letras salteadas; o que não bate é null', () => {
  expect(pontuar('login', 'Arrumar o login')).not.toBeNull();
  expect(pontuar('login arrumar', 'Arrumar o login')).not.toBeNull();
  expect(pontuar('arlg', 'Arrumar o login')).not.toBeNull();
  expect(pontuar('xyz', 'Arrumar o login')).toBeNull();
  expect(pontuar('login pagamento', 'Arrumar o login')).toBeNull();
  // O pedaço inteiro vale mais que as letras salteadas, e o começo de palavra mais que o meio.
  expect(pontuar('log', 'login')!).toBeGreaterThan(pontuar('lgn', 'login')!);
  expect(pontuar('pag', 'pagamento')!).toBeGreaterThan(pontuar('pag', 'apagar')!);
  expect(pontuar('', 'qualquer')).toBe(0);
});

test('buscar ordena pela pontuação, com o título pesando mais, e corta no limite', () => {
  const itens = [
    { chave: 'a', titulo: 'Frete', busca: 'aba' },
    { chave: 'b', titulo: 'Arrumar o login', busca: 'LOJA-21 · loja#7 · Servidor · Pessoal' },
    { chave: 'c', titulo: 'Testes do pagamento', busca: 'login no detalhe' },
  ];
  expect(buscar(itens, 'login').map((i) => i.chave)).toEqual(['b', 'c']);
  expect(buscar(itens, 'loja21').map((i) => i.chave)).toEqual(['b']);
  expect(buscar(itens, 'servidor pessoal').map((i) => i.chave)).toEqual(['b']);
  expect(buscar(itens, 'e', 1)).toHaveLength(1);
});
