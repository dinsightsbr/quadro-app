// "Clonar lá" na aplicação: depois do clone, o repositório entra nos que a máquina conhece ("Novo assunto" e o destino
// do "Passar" leem daí), também depois de reiniciar; o acoes.log leva `clonar-um`. O `gh` é de mentira (cria um clone
// com `git init` e o origin do GitHub); o git é de verdade, numa pasta temporária.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';

const abertos: App[] = [];
afterEach(async () => {
  for (const app of abertos.splice(0)) await app.parar();
});

async function subir(base: string) {
  const clones: string[][] = [];
  const rodar: Rodar = async (cmd, args, o) => {
    if (cmd === 'gh' && args[0] === 'repo' && args[1] === 'clone') {
      clones.push(args);
      execFileSync('git', ['init', '-q', args[3]!]);
      execFileSync('git', ['-C', args[3]!, 'remote', 'add', 'origin', `https://github.com/${args[2]}.git`]);
      return { codigo: 0, saida: '', erro: '' };
    }
    if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
    return { codigo: 1, saida: '', erro: '' };
  };
  const cfg = lerConfig(
    { QUADRO_DADOS: path.join(base, 'dados'), QUADRO_PASTA_APP: path.join(base, 'claude'), QUADRO_ISESSIONS: path.join(base, 'isessions'), QUADRO_WEB: path.join(base, 'web'), QUADRO_REGISTRO_APP: '0', QUADRO_MAQUINA: 'Servidor', QUADRO_CHAVES: '0', QUADRO_GH: 'gh', QUADRO_GIT: 'git' },
    base,
    'linux',
  );
  const app = await criarApp(cfg, { rodar, home: base });
  abertos.push(app);
  return { app, clones, cfg };
}

test('o clone novo vira repositório conhecido da máquina (Novo assunto e Passar), e continua depois de reiniciar', async () => {
  const base = await pastaTemp();
  const { app, clones, cfg } = await subir(base);
  expect(app.opcoesNovoAssunto().repos.map((r) => r.chave)).not.toContain('exemplo/loja');
  const r = await app.cadastro.clonarUm('exemplo/loja', 'quadro');
  expect(r).toMatchObject({ ok: true, item: { estado: 'clonado' } });
  expect(clones).toEqual([['repo', 'clone', 'exemplo/loja', path.join(base, 'Code', 'loja')]]);
  expect(app.opcoesNovoAssunto().repos).toContainEqual({ chave: 'exemplo/loja', nome: 'loja', raiz: path.join(base, 'Code', 'loja') });
  const log = (await fs.readFile(path.join(cfg.pastaDados, 'acoes.log'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  expect(log.find((l) => l.acao === 'clonar-um')).toMatchObject({ alvo: 'exemplo/loja', resultado: 'feito', detalhe: { maquina: 'Servidor', caminho: '~/Code/loja', por: 'quadro' } });
  await app.parar();
  abertos.splice(0);

  // Reiniciado: o clone continua conhecido (a leitura do git roda na partida).
  const de_novo = await subir(base);
  de_novo.app.iniciar();
  await expect.poll(() => de_novo.app.opcoesNovoAssunto().repos.map((x) => x.chave), { timeout: 5000 }).toContain('exemplo/loja');
});
