// Com o locale C (o servidor lançado sem `LANG`), o `lsof` escreve cada byte fora do ASCII como `\xNN`. Aqui roda o
// `lsof` de verdade, com um `sleep` do teste dentro de uma pasta temporária com acento, e o servidor "sem LANG" é um
// `rodar` que tira do ambiente toda variável de locale.

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { pastaTemp, UUID_A } from '../testes/apoio.ts';
import { rodar, type Rodar } from './exec.ts';
import { analisarLsof, lerProcessos } from './processos.ts';

const LSOF = ['/usr/sbin/lsof', '/usr/bin/lsof', '/bin/lsof'].find((c) => existsSync(c));

/** O servidor lançado sem `LANG` nem `LC_*` (como pode vir do iSessions ou do launchd): só o que o código pede. */
const semLocale: Rodar = (cmd, args, o = {}) => {
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'LANG' && !k.startsWith('LC_')) base[k] = v;
  return rodar(cmd, args, { ...o, envExato: o.envExato ?? { ...base, ...o.env } });
};

const vivos: ChildProcess[] = [];
afterEach(() => {
  for (const p of vivos.splice(0)) p.kill('SIGKILL');
});

async function processoEmPastaComAcento(): Promise<{ pid: number; pasta: string }> {
  const pasta = path.join(await pastaTemp('quadro-lsof-'), 'pásta çã');
  await fs.mkdir(pasta);
  const p = spawn('/bin/sleep', ['60'], { cwd: pasta, stdio: 'ignore' });
  vivos.push(p);
  return { pid: p.pid!, pasta: realpathSync(pasta) };
}

test.skipIf(!LSOF)('o "Fechar assunto": o claude numa pasta com acento tem a pasta certa, com o servidor sem LANG', async () => {
  const { pid, pasta } = await processoEmPastaComAcento();
  // O `ps` é de mentira (o `sleep` faz o papel do claude); o `lsof` é o de verdade.
  const r: Rodar = (cmd, args, o) => (cmd === 'ps' ? Promise.resolve({ codigo: 0, saida: `${pid} claude --resume ${UUID_A}\n`, erro: '' }) : semLocale(cmd, args, o));
  const leitura = await lerProcessos(r, { ps: 'ps', lsof: LSOF! });
  expect(leitura).toEqual({ confiavel: true, processos: [{ pid, sessionId: UUID_A, cwd: pasta, headless: false }] });
});

test('a pasta que o lsof ainda escreve com \\xNN (locale que falta na máquina) não vale: fica sem pasta, "não sei"', () => {
  const saida = 'p101\nfcwd\nn/Users/dono/p\\xc3\\xa1sta\np202\nfcwd\nn/Users/dono/wt\n';
  expect([...analisarLsof(saida)]).toEqual([[202, '/Users/dono/wt']]);
});

test('o lerProcessos com a pasta escapada é "não sei" (o processo continua vivo e sem pasta)', async () => {
  const r: Rodar = async (cmd) =>
    cmd === 'ps' ? { codigo: 0, saida: `101 claude --resume ${UUID_A}\n`, erro: '' } : { codigo: 0, saida: 'p101\nfcwd\nn/a/p\\xc3\\xa1sta\n', erro: '' };
  expect(await lerProcessos(r)).toEqual({ confiavel: false, processos: [{ pid: 101, sessionId: UUID_A, cwd: null, headless: false }] });
});

test('o lsof pede o locale UTF-8 (LC_ALL=C.UTF-8), que vale sobre o LANG do servidor', async () => {
  const pedidos: (Record<string, string> | undefined)[] = [];
  const r: Rodar = async (cmd, _args, o) => {
    if (cmd === 'ps') return { codigo: 0, saida: `101 claude --resume ${UUID_A}\n`, erro: '' };
    pedidos.push(o?.env);
    return { codigo: 0, saida: 'p101\nfcwd\nn/a\n', erro: '' };
  };
  await lerProcessos(r);
  expect(pedidos).toEqual([{ LC_ALL: 'C.UTF-8' }]);
});
