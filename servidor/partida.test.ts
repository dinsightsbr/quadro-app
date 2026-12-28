import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { lerConfig } from './config.ts';
import { conferirPartida } from './partida.ts';

async function cenario(ferramentas: string[], comInterface: boolean, env: NodeJS.ProcessEnv = {}) {
  const base = await pastaTemp();
  const bin = path.join(base, 'bin');
  await fs.mkdir(bin);
  for (const f of ferramentas) await fs.writeFile(path.join(bin, f), '#!/bin/sh\n', { mode: 0o755 });
  const web = path.join(base, 'web');
  await fs.mkdir(web);
  if (comInterface) await fs.writeFile(path.join(web, 'index.html'), 'x');
  return conferirPartida(lerConfig({ QUADRO_WEB: web, ...env }, base, 'linux', 'h'), { PATH: bin });
}

test('com tudo no lugar, a partida não diz nada', async () => {
  expect(await cenario(['git', 'gh', 'python3'], true)).toEqual({ avisos: [], impede: false });
});

test('uma linha por falta, com o que deixa de funcionar; nenhuma ferramenta impede', async () => {
  const r = await cenario([], true);
  expect(r.impede).toBe(false);
  expect(r.avisos).toEqual([expect.stringMatching(/git no PATH.*worktree/), expect.stringMatching(/gh no PATH: issues, PRs e CI.*opcional/), expect.stringMatching(/python3 no PATH.*terminais.*opcional/)]);
  expect((await cenario(['git', 'python3'], true)).avisos).toHaveLength(1);
});

test('sem a interface montada, diz npm run build e não sobe; em simular, só avisa', async () => {
  expect(await cenario(['git', 'gh', 'python3'], false)).toEqual({ avisos: [expect.stringContaining('npm run build')], impede: true });
  expect(await cenario(['git', 'gh', 'python3'], false, { QUADRO_SIMULAR: '1' })).toMatchObject({ impede: false });
});

test('npm start num Node antigo diz a versão que precisa, antes de carregar o servidor', async () => {
  const iniciar = path.join(import.meta.dirname, '..', 'scripts', 'iniciar.mjs');
  const codigo = `Object.defineProperty(process.versions, 'node', { value: '18.20.0' }); await import(${JSON.stringify(iniciar)});`;
  const r = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', codigo]).then(() => ({ code: 0, stderr: '' }), (e: { code: number; stderr: string }) => e);
  expect(r.code).toBe(1);
  expect(r.stderr).toMatch(/precisa do Node 24.*18\.20\.0/);
});
