import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../../testes/apoio.ts';
import { lerConfig } from '../config.ts';
import { gravarTokenLocal, sortearTokenLocal, tokenLocalConfere, tokenLocalParaPedido } from './acessoLocal.ts';

test('o token local é sorteado, nasce com 0600 e toma o lugar do anterior, mesmo aberto a outros', async () => {
  const arquivo = path.join(await pastaTemp(), 'dados', 'token-local');
  const t = sortearTokenLocal();
  expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(sortearTokenLocal()).not.toBe(t);
  await gravarTokenLocal(arquivo, sortearTokenLocal());
  expect((await fs.stat(arquivo)).mode & 0o777).toBe(0o600);
  await fs.chmod(arquivo, 0o644);
  await gravarTokenLocal(arquivo, t);
  expect((await fs.stat(arquivo)).mode & 0o777).toBe(0o600);
  expect(await fs.readFile(arquivo, 'utf8')).toBe(`${t}\n`);
  expect(await fs.readdir(path.dirname(arquivo))).toEqual(['token-local']);

  expect(tokenLocalConfere(`Bearer ${t}`, t)).toBe(true);
  for (const c of [undefined, '', 'Bearer ', `Basic ${t}`, `Bearer ${t}x`, [`Bearer ${t}`]]) expect(tokenLocalConfere(c, t)).toBe(false);
});

test('o script local acha o token pelo arquivo; sem arquivo, ou com lixo nele, fica sem token', async () => {
  const cfg = lerConfig({ QUADRO_DADOS: await pastaTemp() }, '/casa', 'darwin');
  expect(await tokenLocalParaPedido(cfg)).toBe('');
  const t = sortearTokenLocal();
  await gravarTokenLocal(cfg.arquivoTokenLocal, t);
  expect(await tokenLocalParaPedido(cfg)).toBe(t);
  await fs.writeFile(cfg.arquivoTokenLocal, 'lixo\n');
  expect(await tokenLocalParaPedido(cfg)).toBe('');
});
