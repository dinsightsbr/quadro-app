// O que a sessão lê da configuração do projeto. As opções são conferidas nos argumentos com que o SDK de verdade lança o
// `claude` (o de mentira, testes/claudeDeProtocoloFalso.mjs), e uma varredura confere que nenhuma chamada de `query(`
// deixa as fontes por omissão: sem dizer nada, o SDK lê as do projeto, e os hooks delas rodam sem perguntar.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { esperarAte, pastaTemp } from '../../testes/apoio.ts';
import { abrirConsultaSdk, type OpcoesConsulta } from './sdk.ts';

const RAIZ = path.join(import.meta.dirname, '..', '..');
const CLAUDE_FALSO = fileURLToPath(new URL('../../testes/claudeDeProtocoloFalso.mjs', import.meta.url));

async function argumentosDe(o: Partial<OpcoesConsulta>): Promise<string[]> {
  const pasta = await pastaTemp();
  const registro = path.join(pasta, 'registro.jsonl');
  const consulta = abrirConsultaSdk({ cwd: pasta, projeto: { confia: false }, env: { PATH: process.env.PATH ?? '', REGISTRO_DO_CLAUDE_FALSO: registro }, modo: 'default', claude: CLAUDE_FALSO, pedirPermissao: async () => false, ...o });
  const lendo = (async () => {
    for await (const _ of consulta.mensagens) void _;
  })().catch(() => {});
  const linha = await esperarAte(async () => (await fs.readFile(registro, 'utf8').catch(() => '')).split('\n').find((l) => l.includes('"argv"')), { descricao: 'o claude de mentira anotar os argumentos' });
  await consulta.encerrar();
  await lendo;
  return (JSON.parse(linha) as { argv: string[] }).argv;
}
const opcao = (argv: string[], nome: string) => argv.find((a) => a.startsWith(`${nome}=`))?.slice(nome.length + 1) ?? (argv.includes(nome) ? (argv[argv.indexOf(nome) + 1] ?? '') : null);

test('sem confiança só entram as configurações da pessoa, e o .mcp.json fica de fora; com confiança, as três fontes por extenso', async () => {
  const sem = await argumentosDe({});
  expect(opcao(sem, '--setting-sources')).toBe('user');
  expect(sem).toContain('--strict-mcp-config');
  expect(opcao(sem, '--project-config-root')).toBeNull();

  const com = await argumentosDe({ projeto: { confia: true } });
  expect(opcao(com, '--setting-sources')).toBe('user,project,local');
  expect(com).not.toContain('--strict-mcp-config');
  expect(opcao(com, '--project-config-root')).toBeNull();

  // A branch que veio de outra máquina: a configuração sai do checkout principal.
  expect(opcao(await argumentosDe({ projeto: { confia: true, raiz: '/r/loja' } }), '--project-config-root')).toBe('/r/loja');
  // Retomada, bifurcação e pergunta ao lado passam pelo mesmo lugar.
  const id = '11111111-1111-4111-8111-111111111111';
  for (const o of [{ resume: id }, { resume: id, bifurcar: true }, { resume: id, bifurcar: true, efemera: true }]) {
    const argv = await argumentosDe(o);
    expect([opcao(argv, '--setting-sources'), argv.includes('--strict-mcp-config')]).toEqual(['user', true]);
  }
  // A pergunta ao lado não lê MCP nenhum, nem com confiança.
  expect(await argumentosDe({ projeto: { confia: true }, efemera: true })).toContain('--strict-mcp-config');
  // Quem chamasse sem dizer (só dá sem o TypeScript) não ganha a confiança.
  expect(opcao(await argumentosDe({ projeto: undefined as never }), '--setting-sources')).toBe('user');
});

/** O trecho entre a chave aberta em `de` e a que a fecha. */
function bloco(texto: string, de: number): string {
  let n = 0;
  for (let i = de; i < texto.length; i += 1) {
    if (texto[i] === '{') n += 1;
    else if (texto[i] === '}' && (n -= 1) === 0) return texto.slice(de, i + 1);
  }
  return '';
}

/** Por que as chamadas do SDK deste arquivo não servem. O arquivo que não importa a função dele não tem chamada. */
function chamadasSemFontes(texto: string): string[] {
  const importa = [...texto.matchAll(/import\s+(?!type\b)([^;]*?)from\s+'@anthropic-ai\/claude-agent-sdk'/g)].map((m) => m[1]!);
  if (!importa.length) return /import\(\s*['"]@anthropic-ai\/claude-agent-sdk/.test(texto) ? ['import dinâmico do SDK'] : [];
  if (importa.some((x) => /\*\s+as|\bquery\s+as\b|\bstartup\b|\bunstable_/.test(x))) return ['o SDK entra por outro nome, que esta varredura não segue'];
  const erros: string[] = [];
  for (const m of texto.replace(/^\s*(\/\/|\*).*$/gm, (l) => ' '.repeat(l.length)).matchAll(/(?<![\w.])query\(/g)) {
    const chamada = bloco(texto, texto.indexOf('{', m.index));
    const nome = /\boptions:\s*(\w+)\s*[,}]/.exec(chamada)?.[1];
    const declara = nome ? new RegExp(`const ${nome}\\b[^=]*=\\s*\\{`).exec(texto) : null;
    const opcoes = declara ? bloco(texto, declara.index + declara[0].length - 1) : chamada;
    for (const campo of ['settingSources', 'strictMcpConfig']) if (!new RegExp(`(^|[{,\\n])\\s*${campo}:`).test(opcoes)) erros.push(`query( sem ${campo}`);
  }
  return erros;
}

test('nenhuma chamada de query( deixa as fontes de configuração por omissão', async () => {
  const arquivos = (await fs.readdir(path.join(RAIZ, 'servidor'), { recursive: true })).map((f) => path.join('servidor', f));
  arquivos.push(...(await fs.readdir(path.join(RAIZ, 'scripts'), { recursive: true })).map((f) => path.join('scripts', f)));
  const erros: string[] = [];
  let chamadas = 0;
  for (const f of arquivos.filter((x) => /\.(ts|mjs|js)$/.test(x) && !x.endsWith('.test.ts'))) {
    const texto = await fs.readFile(path.join(RAIZ, f), 'utf8');
    if (/^import (?!type).*claude-agent-sdk'/m.test(texto)) chamadas += (texto.match(/(?<![\w.])query\(\{/g) ?? []).length;
    erros.push(...chamadasSemFontes(texto).map((e) => `${f}: ${e}`));
  }
  expect(erros).toEqual([]);
  expect(chamadas).toBeGreaterThan(0);
});

test('a varredura acima pega a chamada que não diz as fontes', () => {
  const importa = "import { query, type Options } from '@anthropic-ai/claude-agent-sdk';\n";
  expect(chamadasSemFontes(`${importa}query({ prompt: 'x', options: { cwd } });`)).toEqual(['query( sem settingSources', 'query( sem strictMcpConfig']);
  expect(chamadasSemFontes(`${importa}const o: Options = {\n  cwd,\n  // settingSources: ['user'],\n  strictMcpConfig: true,\n};\nquery({ prompt, options: o });`)).toEqual(['query( sem settingSources']);
  expect(chamadasSemFontes(`${importa}const o: Options = {\n  settingSources: ['user'],\n  strictMcpConfig: true,\n};\nquery({ prompt, options: o });`)).toEqual([]);
  expect(chamadasSemFontes("import * as sdk from '@anthropic-ai/claude-agent-sdk';\nsdk.query({});")).toHaveLength(1);
  expect(chamadasSemFontes("import type { Options } from '@anthropic-ai/claude-agent-sdk';\nconst query = 1;")).toEqual([]);
});
