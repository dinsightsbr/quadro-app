// As medidas que a tela promete e o jsdom não calcula: conferidas no próprio CSS.

import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

const css = (f: string) => fs.readFileSync(path.join(import.meta.dirname, '..', 'web', 'src', 'estilo', f), 'utf8');
/** O bloco de uma regra, pelo seletor inteiro. */
const regra = (f: string, seletor: string): string => {
  const texto = css(f);
  const i = texto.indexOf(`${seletor} {`);
  expect(i, seletor).toBeGreaterThanOrEqual(0);
  return texto.slice(i, texto.indexOf('}', i));
};

test('o título e o conteúdo de cada tela têm a mesma largura e a mesma margem (Issues e PRs, Espera você)', () => {
  const coluna = regra('navegacao.css', '.nv-rola > .nv-cab, .nv-rola > .iv > .iw, .nv-rola > .nv-conteudo');
  expect(coluna).toContain('max-width: 1100px');
  expect(coluna).toContain('margin-inline: auto');
  // Nenhuma das duas telas troca a largura da coluna: o botão "Avisos" acaba onde os cartões acabam.
  expect(css('issues.css')).not.toMatch(/\.iw \{[^}]*max-width/);
  expect(regra('espera.css', '.ev-lista')).not.toContain('max-width');
});

test('no painel estreito, o título do assunto fica com a linha inteira, e as etiquetas, que encolhem, embaixo', () => {
  expect(regra('leitura.css', '.panel.t-painel .cab-t')).toContain('flex-direction: column');
  expect(regra('leitura.css', '.cab-meta')).toMatch(/flex: 0 1 auto; min-width: 0/);
  expect(regra('leitura.css', '.cab-maq, .cab-conta')).toMatch(/flex: 0 1 auto/);
  // Numa linha só (o painel largo), quem cede primeiro é o repositório, e o título tem um mínimo de verdade.
  expect(regra('leitura.css', '.cab-t .crumb')).toMatch(/min-width: min\(220px, 50%\)/);
});

test('o formulário do quadro fica por cima do assunto em tela cheia, e o aviso por cima do formulário', () => {
  const camada = (regra: RegExp, arquivo: string) => Number(regra.exec(css(arquivo))?.[1]);
  const cheio = camada(/^\.panel\.t-cheio \{[^}]*z-index: (\d+)/m, 'leitura.css');
  const novo = camada(/^\.novo \{[^}]*z-index: (\d+)/m, 'app.css');
  const aviso = camada(/^\.toast \{[^}]*z-index: (\d+)/m, 'app.css');
  expect(novo).toBeGreaterThan(cheio);
  expect(aviso).toBeGreaterThan(novo);
});

test('a tela de entrada não estica as linhas na altura da janela', () => {
  expect(css('entrada.css')).toMatch(/^\.entrada \{[^}]*align-content: start/m);
});
