import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../../testes/apoio.ts';
import { acharClaude } from './binario.ts';

/** Uma casa de mentira: `~/.local/bin`, duas pastas de PATH e um lugar fora de tudo. */
async function casa() {
  const home = await pastaTemp();
  const local = path.join(home, '.local', 'bin');
  const pathA = path.join(home, 'path-a');
  const pathB = path.join(home, 'path-b');
  const fora = path.join(home, 'opt');
  for (const p of [local, pathA, pathB, fora]) await fs.mkdir(p, { recursive: true });
  const executavel = async (arquivo: string, modo = 0o755) => {
    await fs.writeFile(arquivo, '#!/bin/sh\n', { mode: modo });
    await fs.chmod(arquivo, modo);
    return arquivo;
  };
  return { home, local, pathA, pathB, fora, executavel, PATH: `${pathA}:${pathB}` };
}

test('acharClaude: QUADRO_CLAUDE com caminho absoluto vale sobre tudo, se for um executável', async () => {
  const c = await casa();
  await c.executavel(path.join(c.local, 'claude'));
  const meu = await c.executavel(path.join(c.fora, 'meu claude'));
  expect(await acharClaude({ configurado: meu, path: c.PATH, home: c.home })).toBe(meu);
  // Configurado para um arquivo que não existe ou não executa: "não achei", e não outro binário no lugar.
  expect(await acharClaude({ configurado: path.join(c.fora, 'sumiu'), path: c.PATH, home: c.home })).toBeNull();
  const semX = await c.executavel(path.join(c.fora, 'sem-x'), 0o644);
  expect(await acharClaude({ configurado: semX, path: c.PATH, home: c.home })).toBeNull();
});

test('acharClaude: sem configuração, ~/.local/bin (onde o instalador põe o claude) vem antes do PATH do servidor', async () => {
  const c = await casa();
  const doPath = await c.executavel(path.join(c.pathB, 'claude'));
  expect(await acharClaude({ configurado: 'claude', path: c.PATH, home: c.home })).toBe(doPath);
  const daCasa = await c.executavel(path.join(c.local, 'claude'));
  expect(await acharClaude({ configurado: 'claude', path: c.PATH, home: c.home })).toBe(daCasa);
  // Sem PATH nenhum (serviço do systemd), a casa basta.
  expect(await acharClaude({ configurado: 'claude', path: undefined, home: c.home })).toBe(daCasa);
});

test('acharClaude: no PATH, pula pasta relativa, pasta com o nome do binário e arquivo sem permissão de execução', async () => {
  const c = await casa();
  await fs.mkdir(path.join(c.pathA, 'claude')); // uma pasta chamada claude
  await c.executavel(path.join(c.pathB, 'claude'), 0o644);
  expect(await acharClaude({ configurado: 'claude', path: `relativa:.:${c.PATH}`, home: c.home })).toBeNull();
  await fs.chmod(path.join(c.pathB, 'claude'), 0o755);
  expect(await acharClaude({ configurado: 'claude', path: `relativa:.:${c.PATH}`, home: c.home })).toBe(path.join(c.pathB, 'claude'));
  // Outro nome de binário (QUADRO_CLAUDE=claude-beta) é procurado do mesmo jeito; caminho relativo com barra, não.
  const beta = await c.executavel(path.join(c.pathA, 'claude-beta'));
  expect(await acharClaude({ configurado: 'claude-beta', path: c.PATH, home: c.home })).toBe(beta);
  expect(await acharClaude({ configurado: 'path-a/claude-beta', path: c.PATH, home: c.home })).toBeNull();
});
