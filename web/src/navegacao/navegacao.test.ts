// A navegação sem DOM: as seções, o endereço de cada tela, o caminho "onde você está" e os destinos dos atalhos.

import { expect, test } from 'vitest';
import { ABAS } from '../paleta/atalhos.ts';
import { lugarDe, type Destino } from './destinos.ts';
import { caminhoDe, hashDe, INICIO, lerHash, pedacosDaFrase, SECOES, TELAS, textoDoCaminho, VISTAS } from './rotas.ts';

test('as 3 seções, na ordem, com os itens de cada uma, e as duas vistas de Assuntos', () => {
  expect(SECOES.map((s) => [s.nome, s.telas.map((t) => TELAS[t].nome)])).toEqual([
    ['Agora', ['Espera você', 'Assuntos']],
    ['Código', ['Issues e PRs']],
    ['Máquinas e contas', ['Máquinas', 'Contas e custos']],
  ]);
  expect(VISTAS.map((v) => v.nome)).toEqual(['Mapa', 'Por estado']);
});

test('cada tela tem endereço próprio, e o endereço volta ao mesmo lugar', () => {
  for (const t of Object.values(TELAS)) {
    const h = hashDe({ tela: t.id });
    expect(h).toBe(`#/${t.caminho}`);
    expect(lerHash(h)).toEqual({ tela: t.id });
  }
  expect(hashDe({ tela: 'espera' })).toBe('#/agora/espera');
  expect(hashDe({ tela: 'issues' })).toBe('#/codigo/issues');
  expect(lerHash('#/agora/assuntos?v=lista')).toEqual({ tela: 'assuntos', vista: 'lista' });
  expect(hashDe({ tela: 'assuntos', vista: 'mapa' })).toBe('#/agora/assuntos?v=mapa');
  // A parte só rola: não entra no endereço do lugar.
  expect(lerHash('#/maquinas/contas?parte=custos')).toEqual({ tela: 'contas', parte: 'custos' });
  expect(lerHash('#/agora/espera?parte=custos')).toEqual({ tela: 'espera' });
  // O que não é tela não vira tela.
  for (const h of ['', '#', '#/', '#/agora/nada', '#/maquinas/maquinas/outra', '#caixa-fila']) expect(lerHash(h)).toBeNull();
  expect(INICIO).toEqual({ tela: 'espera' });
});

test('o caminho "onde você está"', () => {
  expect(textoDoCaminho({ tela: 'issues' })).toBe('Código › Issues e PRs');
  expect(textoDoCaminho({ tela: 'assuntos', vista: 'lista' })).toBe('Agora › Assuntos › Por estado');
  // A seção leva à primeira tela dela; o último passo é onde a pessoa está.
  const [secao, ...resto] = caminhoDe({ tela: 'contas' });
  expect(secao).toEqual({ rotulo: 'Máquinas e contas', ir: { tela: 'maquinas' } });
  expect(resto).toEqual([{ rotulo: 'Contas e custos', ir: null }]);
});

test('cada tela tem uma frase, com o negrito marcado', () => {
  for (const t of Object.values(TELAS)) {
    expect(t.frase.length, t.id).toBeGreaterThan(40);
    expect(pedacosDaFrase(t.frase).length % 2, t.id).toBe(1);
  }
  expect(pedacosDaFrase('a **b** c')).toEqual(['a ', 'b', ' c']);
});

test('cada destino dos atalhos abre a tela certa, e as letras do G não se repetem', () => {
  const esperado: Record<Destino, string> = {
    espera: '#/agora/espera',
    quadro: '#/agora/assuntos?v=mapa',
    lista: '#/agora/assuntos?v=lista',
    issues: '#/codigo/issues',
    maquinas: '#/maquinas/maquinas',
    contas: '#/maquinas/contas',
    custos: '#/maquinas/contas',
  };
  for (const [d, h] of Object.entries(esperado)) expect(hashDe(lugarDe(d as Destino)), d).toBe(h);
  expect(lugarDe('custos').parte).toBe('custos');
  expect(ABAS.map((a) => a.id).sort()).toEqual(Object.keys(esperado).sort());
  expect(new Set(ABAS.map((a) => a.letra)).size).toBe(ABAS.length);
});
