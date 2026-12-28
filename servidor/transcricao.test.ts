import { expect, test } from 'vitest';
import { linhasDe, sessaoSintetica, UUID_A } from '../testes/apoio.ts';
import { aplicarLinha, classificarUsuario, novoResumo, origemDe, tituloDe, type ResumoSessao } from './transcricao.ts';

function resumir(itens: (object | string)[], limite?: number): ResumoSessao {
  const r = novoResumo({ arquivo: '/tmp/x.jsonl', sessionId: UUID_A, contaId: 'app', pastaProjeto: '-tmp' });
  for (const l of linhasDe(itens, limite)) aplicarLinha(r, l);
  return r;
}

test('título: custom-title, depois agent-name, depois o começo do primeiro pedido', () => {
  const s = sessaoSintetica();
  const base = [s.cabecalho(), s.usuario('Arrume o login do portal'), s.assistente({ texto: 'Feito.' })];
  expect(tituloDe(resumir(base))).toBe('Arrume o login do portal');
  expect(tituloDe(resumir([...base, s.agente('agente-login')]))).toBe('agente-login');
  expect(tituloDe(resumir([...base, s.agente('agente-login'), s.titulo('Login do portal')]))).toBe('Login do portal');
});

test('o último custom-title vale', () => {
  const s = sessaoSintetica();
  const r = resumir([s.titulo('Primeiro'), s.usuario('oi'), s.titulo('Segundo')]);
  expect(tituloDe(r)).toBe('Segundo');
});

test('o título não usa pedido que é só comando nem lembrete do sistema', () => {
  const s = sessaoSintetica();
  const r = resumir([
    s.usuario('<command-name>/clear</command-name>'),
    s.usuario('<system-reminder>contexto</system-reminder>\n\nRevisar o relatório de vendas'),
  ]);
  expect(tituloDe(r)).toBe('Revisar o relatório de vendas');
  expect(r.prompts.humano).toBe(1);
});

test('sessão sem nada que sirva de título', () => {
  expect(tituloDe(resumir([sessaoSintetica().cabecalho()]))).toBe('Sessão sem título');
});

test('guarda cwd, branch e entrypoint mais recentes e a primeira e a última data', () => {
  const s = sessaoSintetica({ cwd: '/a/um', branch: 'main', inicio: '2026-11-20T10:00:00.000Z' });
  const linhas = [s.usuario('oi', { em: '2026-11-20T10:00:01.000Z' })];
  s.ctx.cwd = '/a/um/.claude/worktrees/x';
  s.ctx.branch = 'feat/x';
  linhas.push(s.usuario('continue', { em: '2026-11-21T09:30:00.000Z' }));
  const r = resumir(linhas);
  expect(r.cwd).toBe('/a/um/.claude/worktrees/x');
  expect(r.gitBranch).toBe('feat/x');
  expect(r.entrypoint).toBe('claude-desktop');
  expect(r.primeiraData).toBe('2026-11-20T10:00:01.000Z');
  expect(r.ultimaData).toBe('2026-11-21T09:30:00.000Z');
});

test('PRs sem repetição e artefatos só com frameUrl', () => {
  const s = sessaoSintetica();
  const r = resumir([
    s.pr(12),
    s.pr(12),
    s.pr(15, 'acme/site'),
    s.artefatoVazio(),
    s.artefato('Relatório', 'https://claude.ai/artifact/x'),
    s.artefato('Relatório v2', 'https://claude.ai/artifact/x'),
  ]);
  expect(r.prs.map((p) => [p.numero, p.repo, p.url])).toEqual([
    [12, 'acme/loja', 'https://github.com/acme/loja/pull/12'],
    [15, 'acme/site', 'https://github.com/acme/site/pull/15'],
  ]);
  expect(r.artefatos).toEqual([{ titulo: 'Relatório v2', url: 'https://claude.ai/artifact/x', em: expect.any(String) }]);
});

test('conta pedidos e respostas com texto; resultado de ferramenta e meta não contam', () => {
  const s = sessaoSintetica();
  const r = resumir([
    s.usuario('primeiro pedido'),
    s.assistente({ pensamento: 'pensando' }),
    s.assistente({ texto: 'Vou olhar.' }),
    s.assistente({ ferramenta: { nome: 'Bash', input: { command: 'ls', description: 'Lista arquivos' } } }),
    s.resultado('a.txt'),
    s.usuario('lembrete interno', { meta: true }),
    s.usuario('segundo pedido', { blocos: true }),
    s.usuario('aviso de tarefa', { origem: 'tarefa' }),
  ]);
  expect(r.mensagens).toBe(3);
  expect(r.acoes).toBe(1);
  expect(r.prompts).toEqual({ humano: 2, sdk: 0, terminal: 0 });
});

test('classificarUsuario', () => {
  const s = sessaoSintetica();
  expect(classificarUsuario(s.usuario('x'))).toBe('humano');
  expect(classificarUsuario(s.usuario('x', { origem: 'sdk' }))).toBe('sdk');
  expect(classificarUsuario(s.usuario('x', { origem: 'terminal' }))).toBe('terminal');
  expect(classificarUsuario(s.usuario('x', { origem: 'tarefa' }))).toBe('sintetico');
  expect(classificarUsuario(s.usuario('x', { origem: 'sintetico' }))).toBe('sintetico');
  expect(classificarUsuario(s.usuario('x', { origem: 'par' }))).toBe('sintetico');
  expect(classificarUsuario(s.usuario('x', { meta: true }))).toBe('meta');
  expect(classificarUsuario(s.resumoCompactacao())).toBe('meta');
  expect(classificarUsuario(s.resultado())).toBe('resultado');
});

test('sessão sem tela (headless): sdk-cli', () => {
  const s = sessaoSintetica({ entrypoint: 'sdk-cli' });
  const r = resumir([s.fila('faça x'), s.usuario('faça x', { origem: 'sdk' }), s.assistente({ texto: 'ok' })]);
  expect(origemDe(r)).toBe('headless');
});

test('sessão sem tela que herdou claude-desktop: só pedidos sdk e sem título', () => {
  const s = sessaoSintetica({ entrypoint: 'claude-desktop' });
  const r = resumir([s.cabecalho(), s.fila('faça x'), s.usuario('faça x', { origem: 'sdk' }), s.usuario('terminou', { origem: 'tarefa' })]);
  expect(origemDe(r)).toBe('headless');
});

test('sessão do app aberta por pedido sdk, mas com custom-title, é interativa', () => {
  const s = sessaoSintetica({ entrypoint: 'claude-desktop' });
  const r = resumir([s.fila('x'), s.usuario('faça x', { origem: 'sdk' }), s.titulo('Fazer x'), s.agente('fazer-x')]);
  expect(origemDe(r)).toBe('interativa');
});

test('sessão do app com pedido de gente é interativa mesmo sem título', () => {
  const s = sessaoSintetica({ entrypoint: 'claude-desktop' });
  expect(origemDe(resumir([s.usuario('oi')]))).toBe('interativa');
});

test('sessão de terminal é interativa', () => {
  const s = sessaoSintetica({ entrypoint: 'cli' });
  const r = resumir([s.usuario('arrume o teste', { origem: 'terminal' })]);
  expect(r.prompts.terminal).toBe(1);
  expect(origemDe(r)).toBe('interativa');
});

test('sdk-cli antigo, com pedido sem marca de origem, continua headless', () => {
  const s = sessaoSintetica({ entrypoint: 'sdk-cli' });
  expect(origemDe(resumir([s.usuario('faça x', { origem: 'terminal' })]))).toBe('headless');
});

test('sessão sem pedido é vazia', () => {
  const s = sessaoSintetica();
  expect(origemDe(resumir([s.cabecalho(), s.usuario('aviso', { origem: 'tarefa' })]))).toBe('vazia');
});

test('cada compactação abre um capítulo, com título do primeiro pedido depois dela', () => {
  const s = sessaoSintetica();
  const itens = [
    s.usuario('Primeiro pedido'),
    s.assistente({ texto: 'Resposta um' }),
    s.compactacao(),
    s.resumoCompactacao(),
    s.usuario('Segundo assunto'),
  ];
  const linhas = linhasDe(itens);
  const r = resumir(itens);
  expect(r.capitulos.map((c) => [c.titulo, c.mensagens])).toEqual([
    ['Primeiro pedido', 2],
    ['Segundo assunto', 1],
  ]);
  expect(r.capitulos[0]!.inicio).toBe(0);
  expect(r.capitulos[1]!.inicio).toBe(linhas[2]!.inicio);
  expect(r.capitulos[1]!.em).toBe((itens[2] as { timestamp: string }).timestamp);
});

test('ultimo guarda a última resposta ou a última ação resumida', () => {
  const s = sessaoSintetica();
  const base = [s.usuario('rode os testes')];
  expect(resumir(base).ultimo).toMatchObject({ tipo: 'usuario', texto: 'rode os testes' });
  const comAcao = [...base, s.assistente({ ferramenta: { nome: 'Bash', input: { command: 'npm test', description: 'Roda os testes' } } })];
  expect(resumir(comAcao).ultimo).toMatchObject({ tipo: 'acao', texto: 'Bash: Roda os testes', stop: 'tool_use' });
  const comResposta = [...comAcao, s.resultado('ok'), s.assistente({ texto: 'Todos os testes passaram.' })];
  expect(resumir(comResposta).ultimo).toMatchObject({ tipo: 'claude', texto: 'Todos os testes passaram.', stop: 'end_turn' });
});

test('linha gigante de tool_result não vira mensagem; pedido gigante conta', () => {
  const s = sessaoSintetica({ cwd: '/a/gigante', branch: 'feat/g' });
  const grande = 'x'.repeat(4000);
  const r = resumir([s.resultado(grande), s.usuario(grande), s.assistente({ ferramenta: { nome: 'Write', input: { content: grande } } })], 1000);
  expect(r.mensagens).toBe(1);
  expect(r.prompts.humano).toBe(1);
  expect(r.acoes).toBe(1);
  expect(r.cwd).toBe('/a/gigante');
  expect(r.gitBranch).toBe('feat/g');
  expect(r.entrypoint).toBe('claude-desktop');
  expect(r.ultimaData).not.toBeNull();
});

test('linha inválida, tipo desconhecido e linhas pesadas de API são ignorados', () => {
  const s = sessaoSintetica();
  const r = resumir(['{ isto não fecha', '[1,2,3]', '"texto"', { type: 'tipo-novo', x: 1 }, s.apiRequest(), s.ultimoPedido('x'), s.usuario('oi')]);
  expect(r.mensagens).toBe(1);
  expect(tituloDe(r)).toBe('oi');
});

test('formato futuro com type na frente de uma linha de mensagem ainda é lido', () => {
  const s = sessaoSintetica();
  const u = s.usuario('pedido em formato novo') as Record<string, unknown>;
  const { type, ...resto } = u;
  const r = resumir([{ type, ...resto }]);
  expect(r.mensagens).toBe(1);
  expect(r.cwd).toBe('/tmp/projeto');
});

test('mensagens de cadeia lateral (subagente) não contam', () => {
  const s = sessaoSintetica();
  const lateral = { ...s.usuario('pedido do subagente'), isSidechain: true };
  expect(resumir([lateral]).mensagens).toBe(0);
});

test('a última mensagem vai ao cartão sem os blocos de registro, e os registros continuam lidos', () => {
  const s = sessaoSintetica();
  const bloco = '```pergunta\n{"titulo":"Onde mostrar?","opcoes":["Na página","No e-mail"]}\n```';
  const r = resumir([s.usuario('Monte a tela'), s.assistente({ texto: `Montei a tela.\n\n${bloco}` })]);
  expect(r.ultimo.texto).toBe('Montei a tela.');
  expect(r.perguntas).toHaveLength(1);
  const soBloco = resumir([s.usuario('Monte a tela'), s.assistente({ texto: bloco })]);
  expect(soBloco.ultimo.texto).toBe('Deixou um registro na conversa');
  expect(soBloco.perguntas).toHaveLength(1);
});
