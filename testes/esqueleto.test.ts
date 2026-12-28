// O CSS do esqueleto comum (web/src/estilo/esqueleto.css): cores só pelos tokens, que existem nos dois temas de
// tokens.css; o osso se distingue do cartão nos dois temas; o brilho para com prefers-reduced-motion; o texto do leitor
// de tela fica escondido só de vista.

import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

const estilo = (nome: string) => fs.readFileSync(path.join(import.meta.dirname, '..', 'web', 'src', 'estilo', nome), 'utf8');
const css = estilo('esqueleto.css');
const tokens = estilo('tokens.css');
const [escuro, resto] = tokens.split('@media (prefers-color-scheme: light)');
const claro = resto!.split(":root[data-theme='light']")[1]!;

test('nenhuma cor escrita à mão: tudo por var(--…), e cada token usado existe nos dois temas', () => {
  const semComentario = css.replace(/\/\*[\s\S]*?\*\//g, '');
  expect(semComentario).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  const usados = [...new Set([...semComentario.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]!))].filter((t) => !t.startsWith('--esq'));
  expect(usados.length).toBeGreaterThan(0);
  for (const t of usados) {
    expect(escuro, `${t} no tema escuro`).toContain(`${t}:`);
    expect(claro, `${t} no tema claro`).toContain(`${t}:`);
  }
});

test('o osso (surface-3) se distingue do fundo do cartão (surface) nos dois temas', () => {
  const cor = (bloco: string, nome: string) => new RegExp(`--${nome}:\\s*(#[0-9a-f]{6})`, 'i').exec(bloco)![1]!.toLowerCase();
  for (const bloco of [escuro!, claro]) expect(cor(bloco, 'surface-3')).not.toBe(cor(bloco, 'surface'));
  expect(css).toMatch(/\.esq-b \{[^}]*background-color: var\(--surface-3\)/);
});

test('o brilho passa devagar e para com prefers-reduced-motion; o texto só para o leitor de tela', () => {
  const duracao = /animation: esq-brilho ([\d.]+)s/.exec(css);
  expect(Number(duracao?.[1])).toBeGreaterThanOrEqual(1.4);
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^}]*\.esq-b \{[^}]*animation: none/);
  expect(css).toMatch(/\.esq-sr \{[^}]*clip-path: inset\(50%\)/);
});
