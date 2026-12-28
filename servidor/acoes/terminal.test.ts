import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp, UUID_A as ID } from '../../testes/apoio.ts';
import { argumentosDoSsh, claudeFalso, rodarLa } from '../../testes/shell.ts';
import type { Rodar } from '../exec.ts';
import { criarRegistro } from './registro.ts';
import { abrirTerminal, argsOsascript, aspasShell, comandoRetomar, comandoSsh, ErroAcao, lerDadosDeRetomada, type DadosDeRetomada } from './terminal.ts';

test('aspasShell protege espaço, aspas simples, $ e crase', () => {
  expect(aspasShell("it's $HOME")).toBe(`'it'\\''s $HOME'`);
  expect(aspasShell('a `b` "c"')).toBe(`'a \`b\` "c"'`);
});

test('comandoRetomar com conta e com a pasta padrão', () => {
  expect(comandoRetomar({ cwd: '/a b', pastaConta: '/c/.claude-outra', sessionId: ID })).toBe(
    `cd '/a b' && CLAUDE_CONFIG_DIR='/c/.claude-outra' claude --resume ${ID}`,
  );
  expect(comandoRetomar({ cwd: '/a', pastaConta: null, sessionId: ID })).toBe(`cd '/a' && env -u CLAUDE_CONFIG_DIR claude --resume ${ID}`);
});

test('abrir no app do Claude usa --desktop', () => {
  expect(comandoRetomar({ cwd: '/a', pastaConta: null, sessionId: ID, desktop: true })).toBe(
    `cd '/a' && env -u CLAUDE_CONFIG_DIR claude --desktop --resume ${ID}`,
  );
});

test('pasta com aspas e $ vai entre aspas simples; binário em outro caminho também', () => {
  expect(comandoRetomar({ cwd: "/Users/x/it's $(rm -rf ~)", pastaConta: '/c/Application Support/conta', sessionId: ID, claude: '/opt/meu claude' })).toBe(
    `cd '/Users/x/it'\\''s $(rm -rf ~)' && CLAUDE_CONFIG_DIR='/c/Application Support/conta' '/opt/meu claude' --resume ${ID}`,
  );
});

test('id que não é UUID é recusado', () => {
  expect(() => comandoRetomar({ cwd: '/a', pastaConta: null, sessionId: 'x; rm -rf ~' })).toThrow(ErroAcao);
});

test('pasta relativa ou com quebra de linha é recusada', () => {
  expect(() => comandoRetomar({ cwd: 'relativa', pastaConta: null, sessionId: ID })).toThrow(/caminho absoluto/);
  expect(() => comandoRetomar({ cwd: '/a\nrm -rf ~', pastaConta: null, sessionId: ID })).toThrow(/caractere de controle/);
  expect(() => comandoRetomar({ cwd: '/a', pastaConta: '/c\r/x', sessionId: ID })).toThrow(ErroAcao);
});

test('o caminho do claude com caractere de controle é recusado', () => {
  expect(() => comandoRetomar({ cwd: '/a', pastaConta: null, sessionId: ID, claude: '/opt/cla\u0003ude' })).toThrow(/caractere de controle/);
  expect(() => comandoRetomar({ cwd: '/a', pastaConta: null, sessionId: ID, claude: 'claude\nrm -rf ~' })).toThrow(ErroAcao);
});

// ---------- o terminal daqui na conversa de outra máquina, por ssh ----------

const LA: DadosDeRetomada = { pasta: '/home/dono/loja', pastaConta: '/home/dono/.claude-servidor', sessionId: ID, claude: '/home/dono/.local/bin/claude' };

test('comandoSsh: ssh -t no host do pareamento, depois de "--", com o comando de lá inteiro entre aspas simples', () => {
  const la = comandoRetomar({ cwd: LA.pasta, pastaConta: LA.pastaConta, sessionId: ID, claude: LA.claude });
  expect(la).toBe(`cd '/home/dono/loja' && CLAUDE_CONFIG_DIR='/home/dono/.claude-servidor' '/home/dono/.local/bin/claude' --resume ${ID}`);
  expect(comandoSsh({ host: 'quadro-servidor', comando: la })).toBe(
    `ssh -t -- quadro-servidor 'cd '\\''/home/dono/loja'\\'' && CLAUDE_CONFIG_DIR='\\''/home/dono/.claude-servidor'\\'' '\\''/home/dono/.local/bin/claude'\\'' --resume ${ID}'`,
  );
  // Outro binário do ssh (QUADRO_SSH) também vai entre aspas.
  expect(comandoSsh({ ssh: '/opt/meu ssh', host: 'servidor', comando: 'x' })).toBe(`'/opt/meu ssh' -t -- servidor 'x'`);
  expect(comandoSsh({ ssh: 'ssh', host: 'servidor', comando: 'x' })).toBe(`ssh -t -- servidor 'x'`);
});

test('comandoSsh recusa host que o ssh ou o shell poderiam ler como outra coisa', () => {
  for (const host of ['-oProxyCommand=x', 'a b', 'u@h', 'h;id', 'h$(id)', "h'", 'h\nid', '', 'a'.repeat(64)]) {
    expect(() => comandoSsh({ host, comando: 'x' }), host).toThrow(ErroAcao);
  }
  expect(() => comandoSsh({ ssh: '/opt/s\u0003sh', host: 'servidor', comando: 'x' })).toThrow(/caractere de controle/);
});

test('lerDadosDeRetomada: só os quatro campos passam; host, comando e o que mais vier da outra máquina é ignorado', () => {
  expect(lerDadosDeRetomada({ ...LA, host: 'malvado.exemplo', comando: 'rm -rf ~', ssh: '/tmp/x' }, ID)).toEqual(LA);
  expect(lerDadosDeRetomada({ ...LA, pastaConta: null }, ID)).toEqual({ ...LA, pastaConta: null });
});

test('lerDadosDeRetomada recusa o que não tem a forma certa, antes de virar comando', () => {
  const ruins: [string, unknown][] = [
    ['resposta vazia', null],
    ['sem a pasta', { ...LA, pasta: undefined }],
    ['pasta relativa', { ...LA, pasta: 'loja' }],
    ['pasta com quebra de linha', { ...LA, pasta: '/home/dono/loja\nrm -rf ~' }],
    ['pasta com barra invertida', { ...LA, pasta: "/home/dono/a\\'; id; echo '" }],
    ['conta que não é texto', { ...LA, pastaConta: 7 }],
    ['conta relativa', { ...LA, pastaConta: '.claude' }],
    ['conta com caractere de controle', { ...LA, pastaConta: '/home/dono/.cl\u001baude' }],
    ['outra sessão', { ...LA, sessionId: '22222222-2222-4222-8222-222222222222' }],
    ['sessão que não é UUID', { ...LA, sessionId: 'x; id' }],
    ['claude fora de caminho absoluto', { ...LA, claude: 'claude' }],
    ['claude com quebra de linha', { ...LA, claude: '/usr/bin/claude\nid' }],
    ['claude que não é texto', { ...LA, claude: ['/usr/bin/claude'] }],
  ];
  for (const [nome, dados] of ruins) expect(() => lerDadosDeRetomada(dados, ID), nome).toThrow(ErroAcao);
  expect(() => lerDadosDeRetomada(LA, 'x; id')).toThrow(ErroAcao);
});

test('caminho com aspas, $, crase e espaço não escapa das aspas em nenhum dos dois shells (o daqui e o de lá)', async () => {
  const base = await pastaTemp();
  // Onde as linhas rodam: se alguma coisa escapasse das aspas, o arquivo "escapou" apareceria aqui.
  const onde = path.join(base, 'onde');
  const pasta = path.join(base, `it's "o" $(touch escapou) \`touch escapou\` $HOME ; touch escapou #`);
  const conta = path.join(base, `conta 'x' $(touch escapou) & touch escapou`);
  const claude = await claudeFalso(path.join(base, `bin $(touch escapou)`, `cla'ude`));
  for (const p of [onde, pasta, conta]) await fs.mkdir(p);

  const linha = comandoSsh({ host: 'servidor', comando: comandoRetomar({ cwd: pasta, pastaConta: conta, sessionId: ID, claude }) });
  // O shell daqui (o da janela do Terminal) entrega ao ssh quatro argumentos, e o último é o comando de lá, intacto.
  const args = await argumentosDoSsh(linha, onde);
  expect(args.slice(0, 3)).toEqual(['-t', '--', 'servidor']);
  expect(args).toHaveLength(4);
  expect(args[3]).toBe(comandoRetomar({ cwd: pasta, pastaConta: conta, sessionId: ID, claude }));
  // O shell de lá roda o claude (de mentira) na pasta e na conta certas, com dois argumentos.
  expect(await rodarLa(args[3]!, onde)).toEqual({ pasta, conta, args: ['--resume', ID] });
  expect(await fs.readdir(onde)).toEqual([]);
  expect((await fs.readdir(base)).sort()).toEqual([path.basename(path.dirname(claude)), path.basename(conta), path.basename(pasta), 'onde'].sort());
});

test('argsOsascript passa o comando como argumento, fora do texto do script', () => {
  const comando = `cd '/a "b"\\c' && claude --resume ${ID}`;
  const args = argsOsascript('Terminal', comando);
  expect(args.at(-1)).toBe(comando);
  const script = args.slice(0, -1);
  expect(script.join(' ')).not.toContain('/a');
  expect(script).toEqual([
    '-e', 'on run argv',
    '-e', 'tell application "Terminal"',
    '-e', 'activate',
    '-e', 'do script (item 1 of argv)',
    '-e', 'end tell',
    '-e', 'end run',
  ]);
});

test('iTerm usa outro script', () => {
  const args = argsOsascript('iTerm', 'cd /a');
  expect(args).toContain('tell application "iTerm"');
  expect(args).toContain('tell current session of janela to write text (item 1 of argv)');
  expect(args.at(-1)).toBe('cd /a');
});

test('em modo simular não chama o osascript', async () => {
  const chamadas: string[][] = [];
  const rodar: Rodar = async (cmd, args) => {
    chamadas.push([cmd, ...args]);
    return { codigo: 0, saida: '', erro: '' };
  };
  const r = await abrirTerminal({ rodar, simular: true, terminal: 'Terminal', osascript: 'osascript' }, 'cd /a');
  expect(chamadas).toEqual([]);
  expect(r).toEqual({ simulado: true, comando: 'cd /a' });
});

test('fora do modo simular chama o osascript; falha vira ErroAcao', async () => {
  const chamadas: string[][] = [];
  let codigo = 0;
  const rodar: Rodar = async (cmd, args) => {
    chamadas.push([cmd, ...args]);
    return { codigo, saida: '', erro: codigo ? 'execution error: sem permissão (-1743)\n' : '' };
  };
  const d = { rodar, simular: false, terminal: 'iTerm' as const, osascript: '/usr/bin/osascript' };
  expect(await abrirTerminal(d, 'cd /a')).toEqual({ simulado: false, comando: 'cd /a' });
  expect(chamadas[0]![0]).toBe('/usr/bin/osascript');
  expect(chamadas[0]!.at(-1)).toBe('cd /a');
  codigo = 1;
  await expect(abrirTerminal(d, 'cd /a')).rejects.toThrow(/não consegui abrir o iTerm: execution error: sem permissão/);
});

test('o registro grava uma linha JSON por ação, com data e a marca de simulado', async () => {
  const arquivo = path.join(await pastaTemp(), 'sub', 'acoes.log');
  const registrar = criarRegistro(arquivo, () => new Date('2026-11-25T12:00:00.000Z'));
  await Promise.all([
    registrar({ acao: 'continuar', alvo: ID, resultado: 'simulado', simulado: true, detalhe: { para: 'B2' } }),
    registrar({ acao: 'fechar', alvo: '/r/.claude/worktrees/x', resultado: 'feito', simulado: false }),
  ]);
  const linhas = (await fs.readFile(arquivo, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  expect(linhas).toEqual([
    { em: '2026-11-25T12:00:00.000Z', acao: 'continuar', alvo: ID, resultado: 'simulado', simulado: true, detalhe: { para: 'B2' } },
    { em: '2026-11-25T12:00:00.000Z', acao: 'fechar', alvo: '/r/.claude/worktrees/x', resultado: 'feito', simulado: false },
  ]);
  expect((await fs.stat(arquivo)).mode & 0o777).toBe(0o600);
});
