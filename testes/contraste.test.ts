// O contraste das cores de texto do Quadro (web/src/estilo/tokens.css), nos dois temas: o texto (ink, ink-2, ink-3) e
// as cores de estado passam de 4,5:1 (WCAG 1.4.3) nos fundos das abas e dos cartões. O tema claro aparece duas vezes no
// arquivo (pelo sistema e por data-theme): as duas cópias têm de ser iguais.

import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

const tokens = fs.readFileSync(path.join(import.meta.dirname, '..', 'web', 'src', 'estilo', 'tokens.css'), 'utf8');
const [escuro, resto] = tokens.split('@media (prefers-color-scheme: light)');
const [claroDoSistema, claroPedido] = resto!.split(":root[data-theme='light']");

const cor = (bloco: string, nome: string) => {
  const m = new RegExp(`--${nome}:\\s*(#[0-9a-f]{6})`, 'i').exec(bloco);
  if (!m) throw new Error(`sem --${nome}`);
  return m[1]!;
};
const lum = (h: string) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const razao = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
};
const TEXTOS = ['ink', 'ink-2', 'ink-3', 'accent', 'ok', 'bad', 'warn', 'warn-q'];
const FUNDOS = ['bg', 'surface', 'surface-2', 'surface-3', 'goal'];

test.each([
  ['escuro', escuro!],
  ['claro (do sistema)', claroDoSistema!],
  ['claro (data-theme)', claroPedido!],
])('contraste no tema %s: texto e cores de estado acima de 4,5:1 em todos os fundos', (_tema, bloco) => {
  const abaixo: string[] = [];
  for (const texto of TEXTOS) {
    for (const fundo of FUNDOS) {
      const r = razao(cor(bloco, texto), cor(bloco, fundo));
      if (r < 4.5) abaixo.push(`${texto} sobre ${fundo}: ${r.toFixed(2)}:1`);
    }
  }
  expect(abaixo).toEqual([]);
});

test('no tema claro, a cor de estado passa de 4,5:1 no próprio fundo fraco (pílulas e blocos de erro, ok e aviso)', () => {
  for (const bloco of [claroDoSistema!, claroPedido!]) {
    for (const estado of ['ok', 'bad', 'warn']) expect(razao(cor(bloco, estado), cor(bloco, `${estado}-weak`)), estado).toBeGreaterThanOrEqual(4.5);
  }
});

test('as duas cópias do tema claro têm as mesmas cores de texto e de fundo', () => {
  for (const nome of [...TEXTOS, ...FUNDOS]) expect(cor(claroPedido!, nome), nome).toBe(cor(claroDoSistema!, nome));
});
