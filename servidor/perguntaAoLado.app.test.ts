// A pergunta ao lado na aplicação: com a sessão principal trabalhando, a pessoa pergunta algo sobre a conversa; a
// pergunta abre uma consulta à parte (bifurcada, sem gravar, só leitura), a sessão principal não é interrompida nem
// muda de estado, a resposta não entra no fio, a bifurcada sai e o custo vai para o livro. O SDK é de mentira
// (testes/sdkFalso.ts) e o git roda de verdade num repositório temporário.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { confiarEm, escreverSessao, esperarAte, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso } from '../testes/sdkFalso.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';

const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.parar();
});

const passo = (ms = 20) => new Promise((ok) => setTimeout(ok, ms));
const rodar: Rodar = async (cmd, args, o) => {
  if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
  return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
};

async function preparar() {
  const base = await pastaTemp();
  const conta = path.join(base, 'conta-b');
  const isessions = path.join(base, 'iSessions');
  for (const p of [path.join(base, '.claude', 'projects'), path.join(conta, 'projects'), isessions]) await fs.mkdir(p, { recursive: true });
  await fs.writeFile(path.join(isessions, 'accounts.json'), JSON.stringify([{ id: 'B2', name: 'Trabalho', source: { local: { configDir: conta } } }]));
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const raiz = await fs.realpath(repo.raiz);
  const fora = sessaoSintetica({ cwd: raiz, branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 90 * 60_000).toISOString() });
  await escreverSessao(conta, { id: fora.id, mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('rode os testes', { origem: 'terminal' }), fora.assistente({ texto: 'Passaram.' })] });
  return { base, conta };
}

async function subir(b: { base: string }, simular = false) {
  const sdk = sdkFalso();
  const cfg = lerConfig({ QUADRO_SIMULAR: simular ? '1' : '', QUADRO_ISESSIONS: path.join(b.base, 'iSessions'), QUADRO_DADOS: path.join(b.base, 'dados'), QUADRO_OCIOSA_MIN: '0' }, b.base);
  const app = await criarApp(cfg, { rodar, home: b.base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH, ANTHROPIC_API_KEY: 'x', CLAUDE_CONFIG_DIR: '/do-servidor' } });
  apps.push(app);
  await app.ciclo();
  return { app, sdk, cfg };
}

/** Um assunto do Quadro com a transcrição gravada e a sessão principal no meio de um turno. */
async function comAssuntoTrabalhando(b: { base: string; conta: string }) {
  const s = await subir(b);
  const r = await s.app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2' });
  const id = r.assuntoId!;
  const principal = s.sdk.consultas[0]!;
  principal.emitir(inicio('claude-opus-5-5'));
  principal.emitir(assistente([{ type: 'text', text: 'Vou olhar.' }]));
  principal.emitir(resultado());
  await passo();
  const t = sessaoSintetica({ id, cwd: principal.opcoes.cwd, branch: 'assunto/x', entrypoint: 'sdk-ts', inicio: new Date(Date.now() - 20 * 60_000).toISOString() });
  await escreverSessao(b.conta, { id, mtime: new Date(Date.now() - 10 * 60_000), linhas: [t.usuario('Arrumar o login', { origem: 'sdk' }), t.assistente({ texto: 'Vou olhar.' })] });
  await s.app.ciclo();
  // Um segundo turno, que fica andando: é com a sessão trabalhando que a pessoa pergunta ao lado.
  await s.app.enviarMensagem(id, 'Agora rode os testes');
  principal.emitir(inicio('claude-opus-5-5'));
  principal.emitir(assistente([{ type: 'text', text: 'Rodando os testes.' }]));
  await passo();
  return { ...s, id, principal };
}

const cartao = (app: App, id: string) => app.quadro({ headless: true, dias: null }).assuntos.find((a) => a.id === id);

test('com a sessão trabalhando: a pergunta ao lado bifurca sem interromper, a resposta não entra no fio, a bifurcada sai e o custo vai para o livro', async () => {
  const b = await preparar();
  const { app, sdk, cfg, id, principal } = await comAssuntoTrabalhando(b);
  expect(cartao(app, id)).toMatchObject({ estado: 'trabalhando' });
  const enviadasAntes = [...principal.enviadas];
  const fioAntes = (await app.fio(id, {}))!.eventos.length;
  const assuntosAntes = app.quadro({ headless: true, dias: null }).assuntos.length;

  const pergunta = app.perguntarAoLado(id, 'Por que o login usa cookie?');
  const lateral = await esperarAte(() => (sdk.consultas[1]?.enviadas.length ? sdk.consultas[1] : null), { descricao: 'a bifurcada receber a pergunta' });
  expect(lateral.opcoes).toMatchObject({ resume: id, bifurcar: true, efemera: true, modo: 'plan', ferramentas: ['Read', 'Grep', 'Glob'], modelo: 'claude-opus-5-5', cwd: principal.opcoes.cwd });
  expect(lateral.opcoes.env).toEqual({ PATH: process.env.PATH, CLAUDE_CONFIG_DIR: b.conta });
  // Enquanto a pergunta anda, o cartão continua do jeito que estava.
  expect(cartao(app, id)).toMatchObject({ estado: 'trabalhando' });
  lateral.emitir(inicio('claude-opus-5-5', 'plan'));
  lateral.emitir(assistente([{ type: 'text', text: 'Porque o portal antigo já usava.' }]));
  lateral.emitir(resultado({ result: 'Porque o portal antigo já usava.', total_cost_usd: 0.031, modelUsage: { 'claude-opus-5-5': { inputTokens: 5, outputTokens: 40, cacheReadInputTokens: 9000, cacheCreationInputTokens: 0 } } }));
  const r = await pergunta;
  expect(r).toMatchObject({ ok: true, simulado: false, resposta: 'Porque o portal antigo já usava.', custoUsd: 0.031 });

  // A sessão principal: nenhuma mensagem nova, nenhuma interrupção, o mesmo estado e o mesmo turno.
  expect(principal.enviadas).toEqual(enviadasAntes);
  expect(principal.interrupcoes).toBe(0);
  expect(principal.encerrada).toBe(false);
  expect(cartao(app, id)).toMatchObject({ estado: 'trabalhando' });
  // A resposta não entra no fio, e a pergunta também não.
  const fio = (await app.fio(id, {}))!;
  expect(fio.eventos).toHaveLength(fioAntes);
  expect(JSON.stringify(fio)).not.toContain('portal antigo');
  expect(JSON.stringify(fio)).not.toContain('cookie');
  // A bifurcada foi descartada: encerrada, sem assunto novo no quadro.
  expect(lateral.encerrada).toBe(true);
  await app.ciclo();
  expect(app.quadro({ headless: true, dias: null }).assuntos).toHaveLength(assuntosAntes);

  // O custo, no livro de custos, como pergunta ao lado; o arquivo não leva a conversa.
  const livro = await app.custos();
  const linha = livro.linhas.find((l) => l.papel === 'pergunta');
  expect(linha).toMatchObject({ fonte: 'pergunta', assunto: id, custoUsd: 0.031, conta: 'Trabalho', ok: true });
  expect(livro.fontes.find((f) => f.fonte === 'pergunta')).toMatchObject({ estado: 'lida', linhas: 1 });
  const arquivo = path.join(cfg.pastaDados, 'perguntas-ao-lado', 'livro.jsonl');
  const bruto = await fs.readFile(arquivo, 'utf8');
  expect(bruto).not.toContain('cookie');
  expect(bruto).not.toContain('portal antigo');
  expect((await fs.stat(arquivo)).mode & 0o777).toBe(0o600);
  // O acoes.log diz que houve a pergunta, sem o texto.
  const log = await fs.readFile(path.join(cfg.pastaDados, 'acoes.log'), 'utf8');
  expect(log).toContain('pergunta-ao-lado');
  expect(log).not.toContain('cookie');
});

test('recusa a pergunta vazia, a segunda pergunta do mesmo assunto em curso e o assunto sem transcrição', async () => {
  const b = await preparar();
  const { app, sdk, id } = await comAssuntoTrabalhando(b);
  expect(await app.perguntarAoLado(id, '   ')).toMatchObject({ ok: false, resposta: null });
  const primeira = app.perguntarAoLado(id, 'Quanto falta?');
  const lateral = await esperarAte(() => (sdk.consultas[1]?.enviadas.length ? sdk.consultas[1] : null), { descricao: 'a primeira pergunta chegar' });
  expect(await app.perguntarAoLado(id, 'E agora?')).toMatchObject({ ok: false, mensagem: expect.stringMatching(/já há uma pergunta ao lado/i) });
  lateral.emitir(resultado({ result: 'Pouco.' }));
  expect(await primeira).toMatchObject({ ok: true, resposta: 'Pouco.' });

  // Assunto novo, ainda sem transcrição: não há conversa para perguntar.
  const novo = await app.criarAssunto({ objetivo: 'Outra coisa', repo: 'acme/loja', contaId: 'B2' });
  expect(await app.perguntarAoLado(novo.assuntoId!, 'O quê?')).toMatchObject({ ok: false, mensagem: expect.stringMatching(/ainda não gravou/) });
});

test('em simular, só descreve: nenhuma consulta é aberta', async () => {
  const b = await preparar();
  const { app, sdk } = await subir(b, true);
  const id = app.quadro({ headless: true, dias: null }).assuntos[0]!.id;
  const r = await app.perguntarAoLado(id, 'O que você fez?');
  expect(r).toMatchObject({ ok: true, simulado: true, resposta: null });
  expect(r.passos.join(' ')).toMatch(/forkSession/);
  expect(sdk.consultas).toHaveLength(0);
});
