// O ajudante de pseudoterminal (pty.py), pelo lado do Node (pty.ts). Os programas que rodam aqui são do sistema
// (`cat`, `sh`, `stty`, `sleep`): nenhum teste abre o `claude`. Cada teste confere que não sobrou processo.

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { pastaTemp } from '../../testes/apoio.ts';
import { abrirPty, AJUDANTE, vivo, type OpcoesPty, type Pty } from './pty.ts';

const abertos: Pty[] = [];
afterEach(async () => {
  for (const p of abertos.splice(0)) await p.encerrar();
});

const passo = (ms = 20) => new Promise((ok) => setTimeout(ok, ms));
async function ate(fn: () => boolean, oQue: string, ms = 8000): Promise<void> {
  const fim = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > fim) throw new Error(`não aconteceu no prazo: ${oQue}`);
    await passo();
  }
}

/** Abre um programa no pty e junta o que ele escreve. */
function abrir(comando: string, args: string[] = [], o: Partial<OpcoesPty> = {}) {
  let saida = '';
  const pty = abrirPty({ python: 'python3', comando, args, cwd: process.cwd(), env: { PATH: process.env.PATH ?? '', TERM: 'xterm-256color' }, cols: 80, rows: 24, aoDado: (d) => (saida += d.toString('utf8')), ...o });
  abertos.push(pty);
  return { pty, saida: () => saida, tem: (trecho: string | RegExp) => ate(() => (typeof trecho === 'string' ? saida.includes(trecho) : trecho.test(saida)), `a saída ter ${String(trecho)} (veio ${JSON.stringify(saida.slice(-300))})`) };
}

/** Os pids que o teste viu: o do ajudante (o que o Node lançou), o do interpretador e o do programa no pty. */
async function pids(pty: Pty): Promise<number[]> {
  await ate(() => pty.filho() !== null, 'o ajudante dizer o pid do programa');
  return [pty.pid!, pty.interpretador()!, pty.filho()!];
}

test('eco: o que entra pela entrada chega ao programa e o que ele escreve volta', async () => {
  const { pty, tem } = abrir('cat');
  pty.escrever('olá, terminal\n');
  // O pty ecoa o que se digita e o cat repete a linha: o texto aparece duas vezes.
  await tem(/olá, terminal\r\nolá, terminal\r\n/);
});

test('o tamanho mandado é o que o programa vê: `stty size` no começo e depois de mudar', async () => {
  const { pty, saida, tem } = abrir('/bin/sh', ['-c', 'stty size; read x; stty size; read y; stty size'], { cols: 91, rows: 27 });
  await tem('27 91');
  pty.redimensionar(120, 40);
  pty.escrever('\n');
  await tem('40 120');
  // Tamanho absurdo é ignorado: fica o último bom.
  pty.redimensionar(0, 999_999);
  pty.escrever('\n');
  await pty.fim;
  expect(saida().match(/40 120/g)).toHaveLength(2);
});

test('o programa recebe SIGWINCH quando o tamanho muda', async () => {
  const { pty, tem } = abrir('/bin/sh', ['-c', 'trap "stty size" WINCH; echo pronto; while :; do sleep 0.05; done']);
  await tem('pronto');
  pty.redimensionar(100, 30);
  await tem('30 100');
});

test('o ajudante sai quando o programa sai e devolve o código dele', async () => {
  expect(await abrir('/bin/sh', ['-c', 'exit 7']).pty.fim).toEqual({ codigo: 7, erro: null });
  expect(await abrir('/bin/sh', ['-c', 'echo fim']).pty.fim).toEqual({ codigo: 0, erro: null });
  // Morto por sinal: 128 + o número do sinal, como no shell.
  expect((await abrir('/bin/sh', ['-c', 'kill -9 $$']).pty.fim).codigo).toBe(137);
});

test('programa que não existe: código 127 e o motivo na saída, sem derrubar nada', async () => {
  const { pty, saida } = abrir('quadro-programa-que-nao-existe');
  expect((await pty.fim).codigo).toBe(127);
  expect(saida()).toContain('não consegui executar quadro-programa-que-nao-existe');
});

test('programa que não existe, vários ao mesmo tempo: o motivo nunca se perde (no macOS, o pty perdia com a máquina carregada)', async () => {
  const abertos = Array.from({ length: 6 }, () => abrir('quadro-programa-que-nao-existe'));
  for (const { pty, saida } of abertos) {
    expect((await pty.fim).codigo).toBe(127);
    expect(saida()).toContain('não consegui executar quadro-programa-que-nao-existe');
  }
});

test('o programa no pty só herda 0, 1 e 2: nem o cano do motivo do exec nem os descritores do Node passam adiante', async () => {
  const { pty, saida } = abrir('/bin/sh', ['-c', 'for f in 3 4 5 6 7 8 9; do if (: >&$f) 2>/dev/null; then echo "aberto:$f"; fi; done; echo "fim-da-conta"']);
  expect((await pty.fim).codigo).toBe(0);
  expect(saida()).toContain('fim-da-conta');
  expect(saida()).not.toMatch(/aberto:\d/);
});

test('python que não existe: o fim vem com o erro, sem exceção solta', async () => {
  const { pty } = abrir('cat', [], { python: '/caminho/que/nao/existe/python3' });
  const fim = await pty.fim;
  expect(fim.codigo).toBeNull();
  expect(fim.erro).toMatch(/ENOENT|não/);
  expect(await pty.encerrar()).toBe(true);
});

test('entrada maior que o buffer do pty chega inteira, sem travar', async () => {
  const { pty, tem } = abrir('/bin/sh', ['-c', 'stty raw -echo; echo pronto; head -c 300000 | wc -c']);
  await tem('pronto');
  pty.escrever('x'.repeat(300_000));
  await tem(/\b300000\b/);
});

test('encerrar pede para sair (Ctrl+C duas vezes) e nenhum processo sobra, nem os filhos do programa', async () => {
  const { pty, saida, tem } = abrir('/bin/sh', ['-c', 'sleep 300 & echo neto=$!; sleep 300']);
  await tem(/neto=\d+/);
  const neto = Number(/neto=(\d+)/.exec(saida())![1]);
  const todos = [...(await pids(pty)), neto];
  expect(todos.every(vivo)).toBe(true);
  expect(await pty.encerrar()).toBe(true);
  // Saiu a pedido: quem o encerrou foi o Ctrl+C (SIGINT, 128 + 2), não o SIGTERM nem o SIGKILL dos degraus seguintes.
  expect((await pty.fim).codigo).toBe(130);
  await ate(() => !todos.some(vivo), 'todos os processos saírem');
});

test('programa que ignora Ctrl+C, SIGHUP e SIGTERM leva SIGKILL no grupo, e nada sobra', async () => {
  const { pty, saida, tem } = abrir('/bin/sh', ['-c', 'trap "" INT TERM HUP; sleep 300 & echo neto=$!; echo pronto; while :; do sleep 1; done'], { prazos: { pedidoMs: 200, termMs: 500, matarMs: 3000 } });
  await tem('pronto');
  const neto = Number(/neto=(\d+)/.exec(saida())![1]);
  const todos = [...(await pids(pty)), neto];
  expect(await pty.encerrar()).toBe(true);
  expect((await pty.fim).codigo).toBe(137);
  await ate(() => !todos.some(vivo), 'todos os processos saírem');
});

test('lançador que roda o interpretador num processo filho (o python3 do Xcode): encerrar leva o lançador, o interpretador e o programa', async () => {
  // Um "python3" que não vira o interpretador: ele o lança como filho e espera, como o lançador do Xcode.
  const pasta = await pastaTemp('quadro-lancador-');
  const lancador = path.join(pasta, 'python3');
  await fs.writeFile(lancador, '#!/bin/sh\npython3 "$@"\nexit $?\n', { mode: 0o755 });
  const { pty, tem } = abrir('/bin/sh', ['-c', 'trap "" INT; echo pronto; while :; do sleep 1; done'], { python: lancador, prazos: { pedidoMs: 200, termMs: 2000, matarMs: 3000 } });
  await tem('pronto');
  const [ajudante, interpretador, programa] = await pids(pty);
  expect(interpretador).not.toBe(ajudante);
  expect(await pty.encerrar()).toBe(true);
  await ate(() => ![ajudante!, interpretador!, programa!].some(vivo), 'lançador, interpretador e programa saírem');
});

test('o código de saída chega mesmo com o lançador no meio', async () => {
  const pasta = await pastaTemp('quadro-lancador-');
  const lancador = path.join(pasta, 'python3');
  await fs.writeFile(lancador, '#!/bin/sh\npython3 "$@"\nexit 0\n', { mode: 0o755 });
  expect((await abrir('/bin/sh', ['-c', 'exit 9'], { python: lancador }).pty.fim).codigo).toBe(9);
});

for (const fecha of ['a entrada', 'o canal de controle'] as const)
  test(`se ${fecha} fecha (o servidor morreu), o ajudante encerra o programa sozinho e sai`, async () => {
  // Direto no ajudante, como o servidor o lança: entrada, saída, erro, controle (3) e estado (4).
  const p = spawn('python3', ['-I', AJUDANTE, '80', '24', '0.5', '--', '/bin/sh', '-c', 'trap "" INT TERM HUP; echo pronto; while :; do sleep 1; done'], { detached: true, stdio: ['pipe', 'pipe', 'pipe', 'pipe', 'pipe'] });
  let estado = '';
  let saida = '';
  p.stdio[4]!.on('data', (d: Buffer) => (estado += d.toString('utf8')));
  p.stdout!.on('data', (d: Buffer) => (saida += d.toString('utf8')));
  const fechou = new Promise<number | null>((ok) => p.on('close', (codigo) => ok(codigo)));
  await ate(() => saida.includes('pronto') && estado.includes('"pid"'), 'o programa começar');
  const primeiro = JSON.parse(estado.split('\n')[0]!) as { pid: number; ajudante: number };
  expect(vivo(primeiro.pid)).toBe(true);
  if (fecha === 'a entrada') p.stdin!.end();
  else (p.stdio[3] as NodeJS.WritableStream).end();
  expect(await fechou).toBe(137);
  expect(estado).toContain('{"saiu": 137}');
  await ate(() => !vivo(primeiro.pid) && !vivo(primeiro.ajudante), 'o programa e o ajudante saírem');
});

// ---------- "está na frente?": o que o terminal de comandos pergunta antes de escrever ----------

async function ateFrente(pty: Pty, esperado: boolean | null): Promise<void> {
  const fim = Date.now() + 8000;
  for (;;) {
    const frente = await pty.naFrente();
    if (frente === esperado) return;
    if (Date.now() > fim) throw new Error(`naFrente não chegou a ${String(esperado)} (ficou ${String(frente)})`);
    await passo();
  }
}

test('naFrente: o shell parado no prompt está na frente; com um comando rodando, quem está na frente é o comando', async () => {
  const { pty, tem } = abrir('/bin/sh', ['-i'], { env: { PATH: process.env.PATH ?? '', TERM: 'dumb', PS1: 'pronto> ' } });
  await tem('pronto> ');
  expect(await pty.naFrente()).toBe(true);
  pty.escrever('sleep 30\n');
  await ateFrente(pty, false);
  // Ctrl+C: o comando sai e o shell volta à frente.
  pty.escrever('\x03');
  await ateFrente(pty, true);
  // Várias perguntas ao mesmo tempo: cada uma recebe a sua resposta.
  expect(await Promise.all([pty.naFrente(), pty.naFrente(), pty.naFrente()])).toEqual([true, true, true]);
});

test('naFrente: o programa que não é shell está na frente dele mesmo, e depois de sair não há o que saber', async () => {
  const { pty } = abrir('cat');
  await ateFrente(pty, true);
  expect(await pty.encerrar()).toBe(true);
  expect(await pty.naFrente()).toBeNull();
});

test('o ajudante só usa a biblioteca padrão e não importa nada da pasta em que roda', async () => {
  const fonte = await fs.readFile(AJUDANTE, 'utf8');
  const importados = [...fonte.matchAll(/^(?:import|from)\s+([a-z_]+)/gm)].map((m) => m[1]);
  expect([...new Set(importados)].sort()).toEqual(['fcntl', 'json', 'os', 'select', 'signal', 'struct', 'sys', 'termios', 'time']);
});
