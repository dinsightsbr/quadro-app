// O gancho da guarda e o esforço. Nenhum teste abre uma sessão de verdade: os do
// esforço passam pelo código do SDK, mas o `claude` que ele lança é um de mentira (testes/claudeDeProtocoloFalso.mjs),
// que só anota os argumentos e os pedidos de controle, numa pasta temporária, sem conta, sem modelo e sem rede.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { ESFORCOS_DO_QUADRO } from '../../compartilhado/esforcos.ts';
import { esperarAte, pastaTemp } from '../../testes/apoio.ts';
import { recusaDaGuarda } from './guarda.ts';
import { LISTA_REAL } from '../../testes/modelosDoSdk.ts';
import { abrirConsultaSdk, ganchoDaGuarda, type OpcoesConsulta } from './sdk.ts';

const CLAUDE_FALSO = fileURLToPath(new URL('../../testes/claudeDeProtocoloFalso.mjs', import.meta.url));

/** Abre a consulta do adaptador de verdade contra o `claude` de mentira, e devolve o que ele anotou. */
async function comClaudeFalso(o: Partial<OpcoesConsulta> = {}, env: Record<string, string> = {}) {
  const pasta = await pastaTemp();
  const registro = path.join(pasta, 'registro.jsonl');
  const consulta = abrirConsultaSdk({
    cwd: pasta,
    projeto: { confia: false },
    env: { PATH: process.env.PATH ?? '', REGISTRO_DO_CLAUDE_FALSO: registro, ...env },
    modo: 'default',
    claude: CLAUDE_FALSO,
    pedirPermissao: async () => false,
    ...o,
  });
  // As mensagens são lidas como o gerente faz; o `claude` de mentira não manda nenhuma.
  const lendo = (async () => {
    try {
      for await (const _ of consulta.mensagens) void _;
    } catch {
      // o fim da consulta
    }
  })();
  type Linha = { tipo: 'argv'; argv: string[] } | { tipo: 'controle'; pedido: { subtype: string; settings?: unknown } } | { tipo: 'usuario'; forma: unknown[] };
  const linhas = async (): Promise<Linha[]> =>
    (await fs.readFile(registro, 'utf8').catch(() => ''))
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Linha);
  const argv = async () => (await linhas()).find((l) => l.tipo === 'argv')?.argv ?? null;
  const ajustes = async () => (await linhas()).flatMap((l) => (l.tipo === 'controle' && l.pedido.subtype === 'apply_flag_settings' ? [l.pedido.settings] : []));
  const fechar = async () => {
    const saiu = await consulta.encerrar();
    await lendo;
    return saiu;
  };
  /** Tudo o que o `claude` de mentira anotou, com os textos como chegaram (sem o escape do JSON). */
  const bruto = async () => (await linhas()).map((l) => JSON.stringify(l).replaceAll('\\n', '\n')).join('\n');
  /** A forma do conteúdo de cada mensagem do usuário que chegou ao `claude` de mentira (tipos de bloco e tamanhos). */
  const mensagens = async () => (await linhas()).flatMap((l) => (l.tipo === 'usuario' ? [l.forma] : []));
  /** Os subtipos dos pedidos de controle que chegaram ao `claude` de mentira, na ordem. */
  const controles = async () => (await linhas()).flatMap((l) => (l.tipo === 'controle' ? [l.pedido.subtype] : []));
  return { consulta, argv, ajustes, bruto, mensagens, fechar, pasta, controles };
}

/** O valor de uma opção nos argumentos, nas duas formas que o SDK usa (`--effort=high` e `--effort high`). */
const valorDe = (argv: string[], opcao: string) => {
  const junto = argv.find((a) => a.startsWith(`${opcao}=`));
  if (junto !== undefined) return junto.slice(opcao.length + 1);
  return argv.includes(opcao) ? argv[argv.indexOf(opcao) + 1] : undefined;
};
const temOpcao = (argv: string[], opcao: string) => argv.some((a) => a === opcao || a.startsWith(`${opcao}=`));

test('o esforço escolhido vai ao Claude Code como --effort ao abrir; sem escolha, a opção não vai', async () => {
  const com = await comClaudeFalso({ esforco: 'xhigh', modelo: 'haiku' });
  await esperarAte(async () => (await com.argv()) !== null, { descricao: 'o claude de mentira anotar os argumentos' });
  const argv = (await com.argv())!;
  expect(valorDe(argv, '--effort')).toBe('xhigh');
  expect(valorDe(argv, '--model')).toBe('haiku');
  expect(await com.fechar()).toBe(true);

  const sem = await comClaudeFalso();
  await esperarAte(async () => (await sem.argv()) !== null, { descricao: 'o claude de mentira anotar os argumentos' });
  expect(temOpcao((await sem.argv())!, '--effort')).toBe(false);
  // O que o teste lê é mesmo a linha de comando do SDK: as opções de sempre estão lá.
  expect(temOpcao((await sem.argv())!, '--permission-mode')).toBe(true);
  expect(await sem.fechar()).toBe(true);
});

test('a sessão do Quadro abre com a instrução de registro das abas no prompt de sistema; a pergunta ao lado, não', async () => {
  const marca = 'Registro para o Quadro';
  const com = await comClaudeFalso();
  await esperarAte(async () => (await com.bruto()).includes(marca), { descricao: 'a instrução de registro chegar ao claude de mentira' });
  const bruto = await com.bruto();
  // Os dois formatos vão inteiros, e nada além do texto fixo do Quadro.
  expect(bruto).toContain('```decisao');
  expect(bruto).toContain('```artefato');
  expect(await com.fechar()).toBe(true);

  const aoLado = await comClaudeFalso({ efemera: true });
  await esperarAte(async () => (await aoLado.bruto()).includes('"initialize"'), { descricao: 'o claude de mentira receber o initialize' });
  expect(await aoLado.bruto()).not.toContain(marca);
  expect(await aoLado.fechar()).toBe(true);
});

test('anexos: a pasta do assunto vai como --add-dir, e a mensagem leva o texto, a imagem e o PDF em blocos', async () => {
  const pastaDeAnexos = await pastaTemp();
  const com = await comClaudeFalso({ pastasAdicionais: [pastaDeAnexos] });
  await esperarAte(async () => (await com.argv()) !== null, { descricao: 'o claude de mentira anotar os argumentos' });
  expect(valorDe((await com.argv())!, '--add-dir')).toBe(pastaDeAnexos);
  const imagem = Buffer.from('imagem-de-mentira');
  const pdf = Buffer.from('%PDF-de-mentira');
  com.consulta.enviar('veja os dois', [
    { classe: 'imagem', tipo: 'image/jpeg', nome: 'foto.jpg', dados: imagem },
    { classe: 'pdf', tipo: 'application/pdf', nome: 'contrato.pdf', dados: pdf },
  ]);
  com.consulta.enviar('agora sem anexo');
  await esperarAte(async () => (await com.mensagens()).length === 2, { descricao: 'as duas mensagens chegarem ao claude de mentira' });
  expect(await com.mensagens()).toEqual([
    [
      { type: 'text', tamanho: 'veja os dois'.length },
      { type: 'image', media: 'image/jpeg', fonte: 'base64', tamanho: imagem.toString('base64').length },
      { type: 'document', media: 'application/pdf', fonte: 'base64', tamanho: pdf.toString('base64').length, titulo: 'contrato.pdf' },
    ],
    [{ type: 'string', tamanho: 'agora sem anexo'.length }],
  ]);
  expect(await com.fechar()).toBe(true);

  const sem = await comClaudeFalso();
  await esperarAte(async () => (await sem.argv()) !== null, { descricao: 'o claude de mentira anotar os argumentos' });
  expect(temOpcao((await sem.argv())!, '--add-dir')).toBe(false);
  expect(await sem.fechar()).toBe(true);
});

test('com a sessão viva, o esforço vai pelo apply_flag_settings: cada nível da lista, e null para voltar ao padrão', async () => {
  const { consulta, ajustes, fechar } = await comClaudeFalso({ esforco: 'low' });
  for (const e of ESFORCOS_DO_QUADRO) await consulta.definirEsforco(e);
  await consulta.definirEsforco(undefined);
  // Só a chave do esforço viaja: nenhuma outra configuração (permissões, modelo) vai junto.
  expect(await ajustes()).toEqual([...ESFORCOS_DO_QUADRO.map((e) => ({ effortLevel: e })), { effortLevel: null }]);
  expect(await fechar()).toBe(true);
});

test('o Claude Code que recusa o pedido (um binário antigo) faz a troca falhar com o motivo, em vez de fingir', async () => {
  const { consulta, fechar } = await comClaudeFalso({}, { RECUSAR_NO_CLAUDE_FALSO: 'apply_flag_settings' });
  await expect(consulta.definirEsforco('high')).rejects.toThrow(/apply_flag_settings/);
  expect(await fechar()).toBe(true);
});

test('a lista de modelos é só leitura: sai da resposta de inicialização, como veio, sem pedido novo nem mensagem', async () => {
  const pasta = await pastaTemp();
  const arquivo = path.join(pasta, 'modelos.json');
  await fs.writeFile(arquivo, JSON.stringify(LISTA_REAL));
  const { consulta, controles, mensagens, ajustes, fechar } = await comClaudeFalso({}, { MODELOS_DO_CLAUDE_FALSO: arquivo, VERSAO_DO_CLAUDE_FALSO: '2.1.117' });
  const l = await consulta.modelos();
  expect(l).toEqual({ modelos: LISTA_REAL, versao: '2.1.117' });
  // Ler de novo não pede nada ao processo: é a mesma resposta guardada.
  expect(await consulta.modelos()).toEqual(l);
  expect(await controles()).toEqual(['initialize']);
  expect(await ajustes()).toEqual([]);
  expect(await mensagens()).toEqual([]);
  expect(await fechar()).toBe(true);
});

test('o Claude Code que não diz a versão nem os modelos devolve o que veio: quem confere é quem recebe', async () => {
  const { consulta, fechar } = await comClaudeFalso();
  expect(await consulta.modelos()).toEqual({ modelos: [], versao: null });
  expect(await fechar()).toBe(true);
});

const sinal = () => ({ signal: new AbortController().signal });
const chamada = (tool_name: string, tool_input: unknown) =>
  ({ hook_event_name: 'PreToolUse', tool_name, tool_input, tool_use_id: 't1', session_id: 's', transcript_path: '/t', cwd: '/r/loja' }) as never;

test('o gancho PreToolUse recusa o que a guarda recusa (em todo modo) e não opina no resto', async () => {
  const gancho = ganchoDaGuarda((f, e) => recusaDaGuarda(f, e, { cwd: '/r/loja', home: '/Users/dono' }));
  const negado = await gancho(chamada('Write', { file_path: '.claude/settings.local.json', content: '{}' }), 't1', sinal());
  expect(negado).toEqual({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: expect.stringContaining('troque o modo no Quadro') } });
  const bash = await gancho(chamada('Bash', { command: 'cat x > ~/.claude-trabalho/settings.json' }), 't1', sinal());
  expect(bash).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
  expect(await gancho(chamada('Bash', { command: 'git status' }), 't1', sinal())).toEqual({});
  expect(await gancho(chamada('Write', null), 't1', sinal())).toEqual({});
});

test('a guarda que lança erro recusa: na dúvida, a chamada não sai', async () => {
  const gancho = ganchoDaGuarda(() => {
    throw new Error('quebrou');
  });
  expect(await gancho(chamada('Bash', { command: 'ls' }), 't1', sinal())).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
});
