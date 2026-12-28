// No macOS, quando o último descritor do escravo fecha, o kernel joga fora o que ainda está na fila do pty. O programa
// que deixa o terminal não bloqueante (o Bun do `claude`) sai sem esperar a fila, e a última mensagem se perderia se o
// ajudante não segurasse o escravo. Aqui rodam programas de verdade no pty de verdade, que escrevem e saem na hora,
// muitos ao mesmo tempo, e cada um tem de chegar inteiro com o código.

import { afterEach, expect, test } from 'vitest';
import { abrirPty, type Pty } from './pty.ts';

const abertos: Pty[] = [];
afterEach(async () => {
  for (const p of abertos.splice(0)) await p.encerrar();
});

function rodarNoPty(comando: string, args: string[]): Promise<{ codigo: number | null; saida: string }> {
  const partes: Buffer[] = [];
  const pty = abrirPty({ python: 'python3', comando, args, cwd: process.cwd(), env: { PATH: process.env.PATH ?? '', TERM: 'xterm-256color' }, cols: 80, rows: 24, aoDado: (d) => partes.push(Buffer.from(d)) });
  abertos.push(pty);
  return pty.fim.then((f) => ({ codigo: f.codigo, saida: Buffer.concat(partes).toString('utf8') }));
}

/** `quantos` programas, `juntos` de cada vez. */
async function emLotes<T>(quantos: number, juntos: number, fazer: (i: number) => Promise<T>): Promise<T[]> {
  const tudo: T[] = [];
  for (let i = 0; i < quantos; i += juntos) tudo.push(...(await Promise.all(Array.from({ length: Math.min(juntos, quantos - i) }, (_, j) => fazer(i + j)))));
  return tudo;
}

test('a linha que o programa escreve logo antes de sair chega, com o código, em 30 programas, 10 de cada vez', async () => {
  const fins = await emLotes(30, 10, (i) => rodarNoPty('/bin/sh', ['-c', `printf 'quadro: a ultima linha %s\\n' ${i}; exit 3`]));
  const perdidas = fins.map((f, i) => (f.saida.includes(`quadro: a ultima linha ${i}`) ? null : i)).filter((i) => i !== null);
  expect(perdidas).toEqual([]);
  expect(fins.every((f) => f.codigo === 3)).toBe(true);
}, 60_000);

test('sem fim de linha e sem shell no meio (o próprio programa escreve e sai)', async () => {
  const fins = await emLotes(20, 10, (i) => rodarNoPty('/usr/bin/printf', [`sem-fim-de-linha-${i}`]));
  expect(fins.map((f, i) => f.saida.endsWith(`sem-fim-de-linha-${i}`))).toEqual(fins.map(() => true));
}, 60_000);

// O caso do `claude` (Bun) e do Node: o terminal fica em modo não bloqueante, e no macOS o `exit` com a saída ainda na
// fila do pty a descarta na hora (sem o tempo de esvaziar que o modo bloqueante dá).
test('programa que deixa o terminal não bloqueante, escreve o motivo e sai: o motivo chega (60, 12 de cada vez)', async () => {
  const py = `import os,sys; os.set_blocking(1, False); os.write(1, b'quadro: falhou ao retomar %s\\n' % sys.argv[1].encode()); os._exit(1)`;
  const fins = await emLotes(60, 12, (i) => rodarNoPty('python3', ['-I', '-c', py, String(i)]));
  const perdidas = fins.map((f, i) => (f.saida.includes(`quadro: falhou ao retomar ${i}`) ? null : i)).filter((i) => i !== null);
  expect(perdidas).toEqual([]);
  expect(fins.every((f) => f.codigo === 1)).toBe(true);
}, 60_000);

test('o node que escreve e sai com process.exit: a mensagem chega (20, 10 de cada vez)', async () => {
  const fins = await emLotes(20, 10, (i) => rodarNoPty(process.execPath, ['-e', `process.stdout.write('quadro: node saiu ${i}\\n'); process.exit(2)`]));
  const perdidas = fins.map((f, i) => (f.saida.includes(`quadro: node saiu ${i}`) ? null : i)).filter((i) => i !== null);
  expect(perdidas).toEqual([]);
}, 60_000);

/** Segura o laço de eventos do Node (o servidor ocupado): ninguém lê o cano do ajudante nesse tempo. */
const segurarONode = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

test.each([20, 66, 130])('com o servidor ocupado 2 s, a saída de %i KB que o programa escreve antes de sair chega inteira', async (kb) => {
  const espera = rodarNoPty('/bin/sh', ['-c', `head -c ${kb * 1024} /dev/zero | tr '\\0' x; printf 'FIM'; exit 4`]);
  await new Promise((ok) => setTimeout(ok, 150));
  segurarONode(2000);
  const f = await espera;
  expect(f.codigo).toBe(4);
  expect(f.saida.replace(/[^x]/g, '').length).toBe(kb * 1024);
  expect(f.saida.endsWith('FIM')).toBe(true);
}, 30_000);

test('a saída grande que termina na hora da saída chega inteira (200 KB, mais que o buffer do pty)', async () => {
  const fins = await emLotes(6, 3, () => rodarNoPty('/bin/sh', ['-c', `head -c 204800 /dev/zero | tr '\\0' x; printf 'FIM'; exit 5`]));
  for (const f of fins) {
    expect(f.codigo).toBe(5);
    expect(f.saida.endsWith('FIM')).toBe(true);
    expect(f.saida.replace(/[^x]/g, '').length).toBe(204800);
  }
}, 60_000);
