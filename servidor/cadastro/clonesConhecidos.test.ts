import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { criarClonesConhecidos } from './clonesConhecidos.ts';

let pasta: string;
beforeEach(async () => {
  pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'q-clones-'));
});
afterEach(async () => {
  await fs.rm(pasta, { recursive: true, force: true });
});

test('guarda os caminhos (0600), sem repetir, e os relê depois de reiniciar', async () => {
  const arquivo = path.join(pasta, 'dados', 'clones.json');
  const c = criarClonesConhecidos(arquivo);
  expect(await c.carregar()).toEqual([]);
  await c.adicionar('/casa/Code/loja');
  await c.adicionar('/casa/Code/loja');
  await c.adicionar('relativo/nao');
  expect(c.pastas()).toEqual(['/casa/Code/loja']);
  expect((await fs.stat(arquivo)).mode & 0o777).toBe(0o600);
  const depois = criarClonesConhecidos(arquivo);
  expect(await depois.carregar()).toEqual(['/casa/Code/loja']);
});

test('muitos ao mesmo tempo: todos ficam gravados, sem temporário; uma gravação que falha não trava as seguintes', async () => {
  const arquivo = path.join(pasta, 'clones.json');
  const c = criarClonesConhecidos(arquivo);
  await c.carregar();
  // O lugar do arquivo ocupado por uma pasta com conteúdo: o rename falha.
  await fs.mkdir(path.join(arquivo, 'ocupado'), { recursive: true });
  await expect(c.adicionar('/casa/Code/a')).rejects.toThrow();
  await fs.rm(arquivo, { recursive: true });
  const pastas = Array.from({ length: 15 }, (_, i) => `/casa/Code/r${i}`);
  await Promise.all(pastas.map((p) => c.adicionar(p)));
  expect(await criarClonesConhecidos(arquivo).carregar()).toEqual(['/casa/Code/a', ...pastas]);
  expect(await fs.readdir(pasta)).toEqual(['clones.json']);
});

test('arquivo ilegível ou com lixo vale como vazio', async () => {
  const arquivo = path.join(pasta, 'clones.json');
  await fs.writeFile(arquivo, '{ nao é json');
  expect(await criarClonesConhecidos(arquivo).carregar()).toEqual([]);
  await fs.writeFile(arquivo, JSON.stringify({ pastas: ['/ok', 3, 'rel', null] }));
  expect(await criarClonesConhecidos(arquivo).carregar()).toEqual(['/ok']);
});
