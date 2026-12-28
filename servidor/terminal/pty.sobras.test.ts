// O ajudante segura uma ponta do escravo até colher o programa (pty.py diz por quê). Aqui se confere que isso não deixa
// nada para trás nos dois casos de fora: o programa morto com SIGKILL (com um neto no mesmo grupo que ignora SIGHUP e
// segura o terminal) e o servidor que cai (os canos fecham). E que o Node não fica com descritor sobrando depois de
// muitos terminais. Só programas do sistema (`sh`, `sleep`).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { afterEach, expect, test } from 'vitest';
import { esperarAte } from '../../testes/apoio.ts';
import { abrirPty, AJUDANTE, vivo, type Pty } from './pty.ts';

const abertos: Pty[] = [];
afterEach(async () => {
  for (const p of abertos.splice(0)) await p.encerrar();
});

/** Os descritores abertos deste processo (macOS: /dev/fd; Linux: /proc/self/fd). */
const descritores = () => fs.readdirSync(process.platform === 'linux' ? '/proc/self/fd' : '/dev/fd').length;

function abrir(script: string) {
  let saida = '';
  const pty = abrirPty({ python: 'python3', comando: '/bin/sh', args: ['-c', script], cwd: process.cwd(), env: { PATH: process.env.PATH ?? '', TERM: 'xterm-256color' }, cols: 80, rows: 24, aoDado: (d) => (saida += d.toString('utf8')), prazos: { pedidoMs: 200, termMs: 500, matarMs: 3000 } });
  abertos.push(pty);
  return { pty, saida: () => saida };
}

// O neto ignora SIGHUP e fica com o terminal (o escravo) aberto: é o caso em que o mestre não vê o fim sozinho.
const COM_NETO = 'trap "" HUP; (trap "" HUP INT TERM; while :; do sleep 1; done) & echo neto=$!; echo pronto; while :; do sleep 1; done';

test('o programa morto com SIGKILL de fora: o ajudante sai com 137 e leva o neto que segura o terminal', async () => {
  const { pty, saida } = abrir(COM_NETO);
  await esperarAte(() => saida().includes('pronto') && pty.filho() !== null, { descricao: 'o programa começar' });
  const neto = Number(/neto=(\d+)/.exec(saida())![1]);
  const todos = [pty.pid!, pty.interpretador()!, pty.filho()!, neto];
  expect(todos.every(vivo)).toBe(true);
  process.kill(pty.filho()!, 'SIGKILL');
  expect((await pty.fim).codigo).toBe(137);
  await esperarAte(() => !todos.some(vivo), { descricao: 'o ajudante, o programa e o neto saírem' });
});

test('o servidor cai (todos os canos fecham de uma vez): o ajudante encerra o programa e o neto e sai', async () => {
  const p = spawn('python3', ['-I', AJUDANTE, '80', '24', '0.5', '--', '/bin/sh', '-c', `trap "" INT TERM; ${COM_NETO}`], { detached: true, stdio: ['pipe', 'pipe', 'pipe', 'pipe', 'pipe'] });
  let estado = '';
  let saida = '';
  p.stdio[4]!.on('data', (d: Buffer) => (estado += d.toString('utf8')));
  p.stdout!.on('data', (d: Buffer) => (saida += d.toString('utf8')));
  for (const f of p.stdio) f?.on('error', () => {});
  const fechou = new Promise<void>((ok) => p.on('close', () => ok()));
  await esperarAte(() => saida.includes('pronto') && estado.includes('"pid"'), { descricao: 'o programa começar' });
  const { pid, ajudante } = JSON.parse(estado.split('\n')[0]!) as { pid: number; ajudante: number };
  const neto = Number(/neto=(\d+)/.exec(saida)![1]);
  // Como quando o processo do Node some: nenhum dos cinco canos tem mais quem escreva ou leia.
  for (const f of p.stdio) f?.destroy();
  await fechou;
  await esperarAte(() => ![pid, ajudante, neto].some(vivo), { descricao: 'o ajudante, o programa e o neto saírem' });
});

test('depois de muitos terminais mortos com SIGKILL, o Node não fica com descritor sobrando', async () => {
  // Um primeiro, para o que o Node abre uma vez só (o cano de sinais do libuv, por exemplo) não entrar na conta.
  const primeiro = abrir('echo pronto; exec sleep 300');
  await esperarAte(() => primeiro.saida().includes('pronto') && primeiro.pty.filho() !== null, { descricao: 'o primeiro começar' });
  process.kill(primeiro.pty.filho()!, 'SIGKILL');
  await primeiro.pty.fim;
  const antes = descritores();
  const varios = Array.from({ length: 8 }, () => abrir('echo pronto; exec sleep 300'));
  await esperarAte(() => varios.every((v) => v.saida().includes('pronto') && v.pty.filho() !== null), { descricao: 'todos começarem' });
  for (const v of varios) process.kill(v.pty.filho()!, 'SIGKILL');
  for (const v of varios) expect((await v.pty.fim).codigo).toBe(137);
  await esperarAte(() => descritores() <= antes, { descricao: `os descritores voltarem a ${antes}` });
}, 30_000);
