import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp, UUID_A, UUID_B } from '../testes/apoio.ts';
import type { Rodar } from './exec.ts';
import { analisarLsof, analisarPs, lerProcessos, listarProcessos, processosDentro, sessaoEmUso, type ProcessoClaude } from './processos.ts';

const APP = '/Users/x/Library/Application Support/Claude/claude-code/2.1.330/claude';

test('reconhece claude com --resume, -r e --session-id', () => {
  const ps = [
    `  101 claude --resume ${UUID_A}`,
    `  102 /opt/homebrew/bin/claude -r ${UUID_B} --model fable`,
    `  103 claude --session-id=${UUID_A} texto do pedido com --resume falso`,
    '  104 claude',
    '  105 claude --continue',
  ].join('\n');
  expect(analisarPs(ps)).toEqual([
    { pid: 101, sessionId: UUID_A, headless: false },
    { pid: 102, sessionId: UUID_B, headless: false },
    { pid: 103, sessionId: UUID_A, headless: false },
    { pid: 104, sessionId: null, headless: false },
    { pid: 105, sessionId: null, headless: false },
  ]);
});

test('filha bifurcada pelo SDK: o processo é da sessão nova (--session-id), não da sessão retomada', () => {
  const ps = [
    // A ordem em que o Claude Agent SDK 0.3.332 monta os argumentos de uma bifurcação.
    `  301 ${APP} --output-format stream-json --verbose --input-format stream-json --resume=${UUID_A} --permission-mode default --fork-session --session-id=${UUID_B}`,
    `  302 claude --resume ${UUID_A} --fork-session`,
    `  303 claude --session-id ${UUID_B} --fork-session --resume ${UUID_A}`,
  ].join('\n');
  expect(analisarPs(ps)).toEqual([
    { pid: 301, sessionId: UUID_B, headless: false },
    // Bifurcação sem id novo na linha de comando: a sessão retomada não está aberta neste processo.
    { pid: 302, sessionId: null, headless: false },
    { pid: 303, sessionId: UUID_B, headless: false },
  ]);
});

test('reconhece o binário do app em caminho com espaço e o cli.js do npm', () => {
  const ps = [
    `  201 ${APP} --output-format stream-json --verbose --input-format stream-json`,
    '  202 node /usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js --resume ' + UUID_A,
  ].join('\n');
  expect(analisarPs(ps)).toEqual([
    { pid: 201, sessionId: null, headless: false },
    { pid: 202, sessionId: UUID_A, headless: false },
  ]);
});

test('ignora o invólucro disclaimer, o Claude.app e comandos que só citam claude', () => {
  const ps = [
    `  301 /Applications/Claude.app/Contents/Helpers/disclaimer --pgroup -- ${APP} --output-format stream-json`,
    '  302 /Applications/Claude.app/Contents/MacOS/Claude',
    '  303 /Applications/Claude.app/Contents/Frameworks/Claude Helper.app/Contents/MacOS/Claude Helper --type=gpu-process',
    '  304 tail -f /tmp/claude',
    '  305 /bin/zsh -c claude --resume x',
    '  306 vim claude.md',
    '  307 node servidor/main.ts',
    '  308 cat notas/claude',
    'linha sem pid',
    '',
  ].join('\n');
  expect(analisarPs(ps)).toEqual([]);
});

test('-p e --print marcam headless', () => {
  const ps = ['  401 claude -p --model x --output-format json', `  402 ${APP} --print --resume ${UUID_A}`, '  403 claude --permission-mode auto'].join('\n');
  expect(analisarPs(ps).map((p) => [p.pid, p.headless, p.sessionId])).toEqual([
    [401, true, null],
    [402, true, UUID_A],
    [403, false, null],
  ]);
});

test('analisarLsof casa pid e pasta', () => {
  const saida = ['p201', 'fcwd', 'n/Users/x/meu projeto', 'p202', 'fcwd', 'n/Users/x/outro', 'p999', 'fcwd'].join('\n');
  expect([...analisarLsof(saida)]).toEqual([
    [201, '/Users/x/meu projeto'],
    [202, '/Users/x/outro'],
  ]);
});

test('listarProcessos junta ps e lsof e não lê o ambiente dos processos', async () => {
  const chamadas: string[][] = [];
  const rodar: Rodar = async (cmd, args) => {
    chamadas.push([cmd, ...args]);
    if (cmd === 'ps') return { codigo: 0, saida: `  201 ${APP} --output-format stream-json\n  77 claude --resume ${UUID_A}\n  5 launchd\n`, erro: '' };
    if (cmd === 'lsof') return { codigo: 0, saida: 'p201\nfcwd\nn/a/projeto\np77\nfcwd\nn/b\n', erro: '' };
    return { codigo: 1, saida: '', erro: '' };
  };
  expect(await listarProcessos(rodar)).toEqual([
    { pid: 201, sessionId: null, headless: false, cwd: '/a/projeto' },
    { pid: 77, sessionId: UUID_A, headless: false, cwd: '/b' },
  ]);
  expect(chamadas).toEqual([
    ['ps', '-axo', 'pid=,command='],
    ['lsof', '-a', '-d', 'cwd', '-p', '201,77', '-Fpn'],
  ]);
});

test('listarProcessos sem processo claude não chama o lsof; ps falhando devolve lista vazia', async () => {
  const chamadas: string[] = [];
  const semClaude: Rodar = async (cmd) => {
    chamadas.push(cmd);
    return { codigo: 0, saida: '  5 launchd\n', erro: '' };
  };
  expect(await listarProcessos(semClaude)).toEqual([]);
  expect(chamadas).toEqual(['ps']);
  expect(await listarProcessos(async () => ({ codigo: 1, saida: '', erro: 'falhou' }))).toEqual([]);
});

const AGORA = 1_800_000_000_000;
const sessao = (o: Partial<Parameters<typeof sessaoEmUso>[0]> = {}) => ({
  sessionId: UUID_A,
  cwd: '/a/projeto',
  mtimeMs: AGORA - 3_600_000,
  maisRecenteDoCwd: true,
  ...o,
});
const proc = (o: Partial<ProcessoClaude>): ProcessoClaude => ({ pid: 1, sessionId: null, cwd: null, headless: false, ...o });

test('sessaoEmUso: id explícito', () => {
  const r = sessaoEmUso(sessao(), [proc({ pid: 77, sessionId: UUID_A, cwd: '/outro' })], AGORA);
  expect(r.emUso).toBe(true);
  expect(r.motivo).toMatch(/processo 77/);
});

test('sessaoEmUso: gravação nos últimos 2 minutos', () => {
  expect(sessaoEmUso(sessao({ mtimeMs: AGORA - 119_000 }), [], AGORA).emUso).toBe(true);
  expect(sessaoEmUso(sessao({ mtimeMs: AGORA - 121_000 }), [], AGORA).emUso).toBe(false);
});

test('sessaoEmUso: processo sem id no mesmo cwd só pega a sessão mais recente daquele cwd', () => {
  const ps = [proc({ pid: 201, cwd: '/a/projeto' })];
  expect(sessaoEmUso(sessao(), ps, AGORA)).toEqual({ emUso: true, motivo: expect.stringMatching(/processo 201/) });
  expect(sessaoEmUso(sessao({ maisRecenteDoCwd: false }), ps, AGORA)).toEqual({ emUso: false, motivo: null });
  expect(sessaoEmUso(sessao({ cwd: '/a/outro' }), ps, AGORA).emUso).toBe(false);
});

test('sessaoEmUso: processo com id de outra sessão no mesmo cwd não conta', () => {
  expect(sessaoEmUso(sessao(), [proc({ pid: 5, sessionId: UUID_B, cwd: '/a/projeto' })], AGORA).emUso).toBe(false);
});

test('processosDentro não confunde /a/b com /a/bc', () => {
  const ps = [proc({ pid: 1, cwd: '/a/b' }), proc({ pid: 2, cwd: '/a/b/sub' }), proc({ pid: 3, cwd: '/a/bc' }), proc({ pid: 4, cwd: null })];
  expect(processosDentro(ps, '/a/b').map((p) => p.pid)).toEqual([1, 2]);
  expect(processosDentro(ps, '/a/b/').map((p) => p.pid)).toEqual([1, 2]);
});

test('lerProcessos: ps falhando ou lsof sem resposta não é leitura confiável', async () => {
  expect(await lerProcessos(async () => ({ codigo: 1, saida: '', erro: 'falhou' }))).toEqual({ processos: [], confiavel: false });
  const ps = `  101 claude --resume ${UUID_A}\n  102 claude\n`;
  const semLsof: Rodar = async (cmd) => (cmd === 'ps' ? { codigo: 0, saida: ps, erro: '' } : { codigo: 124, saida: '', erro: 'tempo esgotado' });
  const r = await lerProcessos(semLsof);
  expect(r.confiavel).toBe(false);
  expect(r.processos.map((p) => [p.pid, p.cwd])).toEqual([[101, null], [102, null]]);
});

test('lerProcessos: o lsof cortado no prazo (saída pela metade) não vale, nem pela parte que chegou', async () => {
  // No macOS o lsof pode travar num volume de rede: o rodar devolve o que saiu até o corte, com o código 124. A última
  // pasta vem cortada ("/a/pro" no lugar de "/a/projeto/wt"), e o "Fechar assunto" não veria o claude dentro do worktree.
  const ps = `  101 claude --resume ${UUID_A}\n  102 claude\n`;
  const cortado: Rodar = async (cmd) => (cmd === 'ps' ? { codigo: 0, saida: ps, erro: '' } : { codigo: 124, saida: 'p101\nfcwd\nn/a/outro\np102\nfcwd\nn/a/pro', erro: 'tempo esgotado' });
  const r = await lerProcessos(cortado);
  expect(r.confiavel).toBe(false);
  expect(r.processos.map((p) => [p.pid, p.cwd])).toEqual([[101, null], [102, null]]);
  // Saída sem o fim de linha, mesmo com código 0 ou 1, também é pela metade.
  const semFim: Rodar = async (cmd) => (cmd === 'ps' ? { codigo: 0, saida: ps, erro: '' } : { codigo: 1, saida: 'p101\nfcwd\nn/a/outro\np102\nfcwd\nn/a/pro', erro: '' });
  expect((await lerProcessos(semFim)).confiavel).toBe(false);
});

test('lerProcessos: com a pasta de todos os processos vivos, a leitura é confiável', async () => {
  // Sem processo do Claude Code não há o que conferir.
  expect(await lerProcessos(async () => ({ codigo: 0, saida: '  1 /sbin/launchd\n', erro: '' }))).toEqual({ processos: [], confiavel: true });
  // O 102 terminou entre o ps e o lsof: o lsof só devolve o 101, e o segundo ps já não mostra o 102.
  let vezes = 0;
  const terminou: Rodar = async (cmd) => {
    if (cmd !== 'ps') return { codigo: 1, saida: 'p101\nfcwd\nn/a/projeto\n', erro: '' };
    vezes += 1;
    return { codigo: 0, saida: `  101 claude --resume ${UUID_A}\n${vezes === 1 ? '  102 claude\n' : ''}`, erro: '' };
  };
  expect(await lerProcessos(terminou)).toEqual({ processos: [{ pid: 101, sessionId: UUID_A, cwd: '/a/projeto', headless: false }], confiavel: true });
  expect(vezes).toBe(2);
});

// ---------- Linux (Ubuntu 24.04, no WSL e num servidor) ----------

// Saída de `ps -axo pid=,command=` no formato do procps-ng 4.0.4 (o do Ubuntu 24.04): o pid alinhado à direita
// numa coluna de 7 casas e a linha de comando inteira. As linhas são sintéticas (usuário "dono"), com o que
// aparece numa máquina dessas: o init do WSL, o systemd do usuário, a entrada por ssh, o servidor do Quadro e o
// Claude Code instalado em ~/.local/bin, o do pacote do SDK e um headless.
const SDK_LINUX = '/home/dono/quadro/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude';
const PS_LINUX = [
  '      1 /sbin/init',
  '      2 /init',
  '    214 /usr/lib/systemd/systemd-journald',
  '    611 /usr/lib/systemd/systemd --user',
  '    612 (sd-pam)',
  '    903 sshd: dono@pts/0',
  '    904 -bash',
  '   1432 /home/dono/.nvm/versions/node/v26.1.0/bin/node servidor/main.ts',
  `  20211 /home/dono/.local/bin/claude --resume ${UUID_A}`,
  '  20355 claude',
  `  20410 ${SDK_LINUX} --output-format stream-json --verbose --input-format stream-json --resume=${UUID_B} --permission-mode default`,
  '  20502 claude -p --model haiku --output-format json',
  '  20611 /bin/sh -c claude --resume x',
  '  20700 grep --color=auto claude',
  '  20701 tail -f /home/dono/.claude-servidor/history.jsonl',
  '  20702 [kworker/0:1-events]',
  '1048575 ps -axo pid=,command=',
  '',
].join('\n');

test('Linux: a saída do ps do procps traz o claude de ~/.local/bin, o do pacote do SDK e o headless, e ignora o resto', () => {
  expect(analisarPs(PS_LINUX)).toEqual([
    { pid: 20211, sessionId: UUID_A, headless: false },
    { pid: 20355, sessionId: null, headless: false },
    { pid: 20410, sessionId: UUID_B, headless: false },
    { pid: 20502, sessionId: null, headless: true },
  ]);
});

/** Um `/proc` de mentira numa pasta temporária: `<pid>/cmdline` (argumentos separados por NUL) e `<pid>/cwd` (link). */
async function procFalso(processos: { pid: number; args?: string[]; cwd?: string }[]): Promise<string> {
  const proc = path.join(await pastaTemp(), 'proc');
  await fs.mkdir(path.join(proc, 'sys'), { recursive: true }); // o /proc tem pastas que não são de processo
  await fs.writeFile(path.join(proc, 'uptime'), '1 1\n');
  for (const p of processos) {
    const dir = path.join(proc, String(p.pid));
    await fs.mkdir(dir);
    if (p.args) await fs.writeFile(path.join(dir, 'cmdline'), `${p.args.join('\0')}\0`);
    if (p.cwd) await fs.symlink(p.cwd, path.join(dir, 'cwd'));
  }
  return proc;
}

test('Linux: a pasta de cada processo vem de /proc/<pid>/cwd, sem o lsof (que falta em instalação mínima)', async () => {
  const proc = await procFalso([{ pid: 20211, cwd: '/home/dono/loja' }, { pid: 20355, cwd: '/home/dono/meu projeto' }, { pid: 20410, cwd: '/home/dono/loja/.claude/worktrees/x' }, { pid: 20502, cwd: '/tmp' }]);
  const chamadas: string[] = [];
  const rodar: Rodar = async (cmd) => {
    chamadas.push(cmd);
    return cmd === 'ps' ? { codigo: 0, saida: PS_LINUX, erro: '' } : { codigo: 127, saida: '', erro: 'lsof: comando não encontrado' };
  };
  const r = await lerProcessos(rodar, { ps: 'ps', lsof: 'lsof' }, proc);
  expect(r.confiavel).toBe(true);
  expect(r.processos.map((p) => [p.pid, p.sessionId, p.cwd])).toEqual([
    [20211, UUID_A, '/home/dono/loja'],
    [20355, null, '/home/dono/meu projeto'],
    [20410, UUID_B, '/home/dono/loja/.claude/worktrees/x'],
    [20502, null, '/tmp'],
  ]);
  expect(chamadas).toEqual(['ps']);
});

test('Linux sem o ps: a lista sai de /proc/<pid>/cmdline, com os mesmos processos', async () => {
  const proc = await procFalso([
    { pid: 1, args: ['/sbin/init'], cwd: '/' },
    { pid: 1432, args: ['/home/dono/.nvm/versions/node/v26.1.0/bin/node', 'servidor/main.ts'], cwd: '/home/dono/quadro' },
    { pid: 20211, args: ['/home/dono/.local/bin/claude', '--resume', UUID_A], cwd: '/home/dono/loja' },
    { pid: 20410, args: [SDK_LINUX, '--output-format', 'stream-json', `--resume=${UUID_B}`], cwd: '/home/dono/loja/.claude/worktrees/x' },
    { pid: 20502, args: ['claude', '-p', '--model', 'haiku'], cwd: '/tmp' },
    { pid: 20702 }, // thread do kernel: sem linha de comando
  ]);
  const semPs: Rodar = async () => ({ codigo: 127, saida: '', erro: 'comando não encontrado' });
  expect(await lerProcessos(semPs, { ps: 'ps', lsof: 'lsof' }, proc)).toEqual({
    confiavel: true,
    processos: [
      { pid: 20211, sessionId: UUID_A, headless: false, cwd: '/home/dono/loja' },
      { pid: 20410, sessionId: UUID_B, headless: false, cwd: '/home/dono/loja/.claude/worktrees/x' },
      { pid: 20502, sessionId: null, headless: true, cwd: '/tmp' },
    ],
  });
  // Fora do Linux (sem /proc), o ps que falha continua sendo "não sei".
  expect(await lerProcessos(semPs)).toEqual({ processos: [], confiavel: false });
  // /proc que não dá para listar também é "não sei", e não "nenhum processo".
  expect(await lerProcessos(semPs, { ps: 'ps', lsof: 'lsof' }, path.join(proc, 'nao-existe'))).toEqual({ processos: [], confiavel: false });
});

test('Linux: processo sem /proc/<pid>/cwd legível cai no lsof; sem resposta dele, a leitura não é confiável', async () => {
  // O 20355 é de outro usuário: o link cwd dele não pode ser lido.
  const proc = await procFalso([{ pid: 20211, cwd: '/home/dono/loja' }, { pid: 20410, cwd: '/home/dono/loja' }, { pid: 20502, cwd: '/tmp' }]);
  const pedidos: string[][] = [];
  const comLsof: Rodar = async (cmd, args) => {
    if (cmd === 'ps') return { codigo: 0, saida: PS_LINUX, erro: '' };
    pedidos.push(args);
    return { codigo: 0, saida: 'p20355\nfcwd\nn/home/outro/x\n', erro: '' };
  };
  const r = await lerProcessos(comLsof, { ps: 'ps', lsof: 'lsof' }, proc);
  expect(r.confiavel).toBe(true);
  expect(r.processos.find((p) => p.pid === 20355)!.cwd).toBe('/home/outro/x');
  expect(pedidos).toEqual([['-a', '-d', 'cwd', '-p', '20355', '-Fpn']]);
  const semLsof: Rodar = async (cmd) => (cmd === 'ps' ? { codigo: 0, saida: PS_LINUX, erro: '' } : { codigo: 127, saida: '', erro: '' });
  const s = await lerProcessos(semLsof, { ps: 'ps', lsof: 'lsof' }, proc);
  expect(s.confiavel).toBe(false);
  expect(s.processos.map((p) => [p.pid, p.cwd])).toContainEqual([20355, null]);
});

test('Linux: pasta apagada com o processo dentro vem sem o " (deleted)" que o kernel acrescenta', async () => {
  const base = await pastaTemp();
  const existe = path.join(base, 'pasta (deleted)');
  await fs.mkdir(existe);
  const proc = await procFalso([{ pid: 20211, cwd: path.join(base, 'worktree-apagado (deleted)') }, { pid: 20355, cwd: existe }]);
  const rodar: Rodar = async (cmd) => (cmd === 'ps' ? { codigo: 0, saida: `  20211 claude --resume ${UUID_A}\n  20355 claude\n`, erro: '' } : { codigo: 1, saida: '', erro: '' });
  const r = await lerProcessos(rodar, { ps: 'ps', lsof: 'lsof' }, proc);
  // A pasta que existe com esse nome de verdade fica como é.
  expect(r.processos.map((p) => p.cwd)).toEqual([path.join(base, 'worktree-apagado'), existe]);
  expect(processosDentro(r.processos, path.join(base, 'worktree-apagado')).map((p) => p.pid)).toEqual([20211]);
});
