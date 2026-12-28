// Na partida do servidor, a pasta de dados fica em 0700: aberta, outro usuário da máquina veria os nomes dos arquivos, que
// são ids de assunto. Pasta temporária, nenhuma ação de verdade.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar } from './exec.ts';

const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.parar();
});

test('a partida do servidor fecha em 0700 a pasta de dados que estava aberta', async () => {
  const base = await pastaTemp();
  const dados = path.join(base, 'dados');
  await fs.mkdir(dados, { mode: 0o755 });
  await fs.chmod(dados, 0o755);
  await fs.mkdir(path.join(base, '.claude', 'projects'), { recursive: true });
  const cfg = lerConfig(
    { QUADRO_SIMULAR: '1', QUADRO_MAQUINA: 'Teste', QUADRO_WEB: path.join(base, 'web'), QUADRO_ISESSIONS: path.join(base, 'sem-isessions'), QUADRO_DADOS: dados, QUADRO_SOQUETE: '0', QUADRO_REGISTRO_APP: '0' },
    base,
    'linux',
    'teste',
  );
  apps.push(await criarApp(cfg, { rodar, home: base, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } }));
  expect((await fs.stat(dados)).mode & 0o777).toBe(0o700);
});
