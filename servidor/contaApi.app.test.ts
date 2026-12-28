// A conta API de ponta a ponta na aplicação: conectar, a sessão com a chave só no ambiente dela, o teto do mês, "não
// sei", a escolha sempre explícita, as recusas de fora e que o valor da chave não aparece em nada do que o servidor
// emite. O SDK é de mentira (testes/sdkFalso.ts), a chave é sintética e tudo roda em pastas temporárias.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { confiarEm, escreverSessao, esperarAte, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso } from '../testes/sdkFalso.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';

const CHAVE = 'sk-ant-api03-CHAVE-DE-TESTE-nao-e-de-verdade-0123456789';
const MARCA = 'CHAVE-DE-TESTE';
const FILTROS = { headless: true, dias: null };

const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.parar();
  vi.restoreAllMocks();
});

const rodar: Rodar = async (cmd, args, o) => {
  if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
  return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
};

type Base = { base: string; dados: string; conta: string; tokens: string };

async function preparar(): Promise<Base> {
  const base = await pastaTemp();
  const conta = path.join(base, 'conta-a');
  const outra = path.join(base, 'conta-b');
  const isessions = path.join(base, 'iSessions');
  for (const p of [path.join(base, '.claude', 'projects'), path.join(conta, 'projects'), path.join(outra, 'projects'), isessions]) await fs.mkdir(p, { recursive: true });
  const contas = [
    { id: 'A1', name: 'Pessoal', source: { local: { configDir: conta } } },
    { id: 'B2', name: 'Trabalho', source: { local: { configDir: outra } } },
  ];
  await fs.writeFile(path.join(isessions, 'accounts.json'), JSON.stringify(contas));
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const raiz = await fs.realpath(repo.raiz);
  const fora = sessaoSintetica({ cwd: raiz, branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 90 * 60_000).toISOString() });
  await escreverSessao(conta, { id: fora.id, mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('rode os testes', { origem: 'terminal' }), fora.assistente({ texto: 'Passaram.' })] });
  return { base, dados: path.join(base, 'dados'), conta, tokens: path.join(base, 'tokens') };
}

async function subir(b: Base, o: { simular?: boolean } = {}) {
  const sdk = sdkFalso();
  const cfg = lerConfig({ QUADRO_SIMULAR: o.simular ? '1' : '', QUADRO_ISESSIONS: path.join(b.base, 'iSessions'), QUADRO_DADOS: b.dados, QUADRO_OCIOSA_MIN: '0' }, b.base);
  const app = await criarApp(cfg, { rodar, home: b.base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH, HOME: b.base, QUADRO_CHAVES: b.tokens } });
  apps.push(app);
  await app.ciclo();
  return { app, sdk };
}

/** A aplicação com uma conta API conectada (com a chave de teste). */
async function comContaApi(b: Base, tetoUsd = 50) {
  const s = await subir(b);
  const r = await s.app.contasApi.criar({ nome: 'API pessoal', tetoUsd, chave: CHAVE });
  expect(r.ok).toBe(true);
  const conta = s.app.contasApi.lista().contas[0]!;
  return { ...s, contaId: conta.id, criacao: r };
}

/** Um assunto criado pela pessoa na conta API, com a sessão aberta. */
async function comAssunto(b: Base, tetoUsd = 50) {
  const s = await comContaApi(b, tetoUsd);
  const r = await s.app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: s.contaId });
  expect(r.ok, r.mensagem).toBe(true);
  const c = s.sdk.consultas[0]!;
  c.emitir({ ...inicio('claude-haiku-5-5'), apiKeySource: 'ANTHROPIC_API_KEY' });
  return { ...s, id: r.assuntoId!, c };
}

/** Todo arquivo da pasta, com o conteúdo (para procurar a chave no que o servidor gravou). */
async function arquivosDe(pasta: string): Promise<{ arquivo: string; texto: string }[]> {
  const lista: { arquivo: string; texto: string }[] = [];
  for (const e of await fs.readdir(pasta, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(pasta, e.name);
    if (e.isDirectory()) lista.push(...(await arquivosDe(p)));
    else if (e.isFile()) lista.push({ arquivo: p, texto: await fs.readFile(p, 'utf8') });
  }
  return lista;
}

const modo = async (p: string) => (await fs.lstat(p)).mode & 0o777;
const gastoDe = (app: App, contaId: string) => app.contasApi.lista().contas.find((c) => c.id === contaId)!.gasto;

test('conectar: a chave vai para o arquivo dela (0600 em pasta 0700) e não volta em resposta, registro, log nem evento', async () => {
  const b = await preparar();
  const saidas: string[] = [];
  for (const m of ['log', 'error', 'warn', 'info'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void saidas.push(a.map(String).join(' ')));
  const s = await subir(b);
  const eventos: unknown[] = [];
  s.app.aoMudar((e) => eventos.push(e));
  const criacao = await s.app.contasApi.criar({ nome: 'API pessoal', chave: CHAVE });
  const tela = s.app.contasApi.lista();
  const conta = tela.contas[0]!;
  expect(criacao).toMatchObject({ ok: true, simulado: false });
  expect(conta).toMatchObject({ nome: 'API pessoal', gasto: { estado: 'ok', chave: true, gastoUsd: 0, tetoUsd: 50, motivo: null }, motivoDaChave: null, conversas: 0 });
  const arquivo = path.join(b.tokens, `${conta.id}.chave`);
  expect(conta.arquivoDaChave).toBe(arquivo);
  expect(await modo(b.tokens)).toBe(0o700);
  expect(await modo(arquivo)).toBe(0o600);
  expect(await fs.readFile(arquivo, 'utf8')).toBe(`${CHAVE}\n`);
  // A pasta de configuração da conta é do Quadro, na pasta de dados, e nasce vazia (sem login).
  expect(await fs.readdir(path.join(b.dados, 'contas-api', conta.id))).toEqual([]);

  // Trocar a chave por uma inválida e por outra boa, mudar o teto: nada disso devolve o valor.
  const respostas: unknown[] = [criacao, tela];
  await expect(s.app.contasApi.gravarChave(conta.id, `${CHAVE} com espaço`)).rejects.toThrow(/espaço/);
  respostas.push(await s.app.contasApi.gravarChave(conta.id, CHAVE));
  respostas.push(await s.app.contasApi.alterar(conta.id, { tetoUsd: 80 }));
  respostas.push(s.app.quadro(FILTROS), s.app.opcoesNovoAssunto(), s.app.avisos(0), s.app.contasApi.lista());
  await s.app.ciclo();

  const emitido = [JSON.stringify(respostas), JSON.stringify(eventos), saidas.join('\n')].join('\n');
  expect(emitido).not.toContain(MARCA);
  const gravados = await arquivosDe(b.dados);
  expect(gravados.some((g) => g.arquivo.endsWith('acoes.log') && g.texto.includes('conta-api-criar'))).toBe(true);
  for (const g of gravados) expect(g.texto, g.arquivo).not.toContain(MARCA);
});

test('a conta API fica à parte: fora das listas de escolha e das outras contas', async () => {
  const b = await preparar();
  const s = await comContaApi(b);
  const opcoes = s.app.opcoesNovoAssunto();
  expect(opcoes.contas.map((c) => c.id).sort()).toEqual(['A1', 'B2', 'padrao']);
  expect(opcoes.contas.some((c) => c.api)).toBe(false);
  expect(opcoes.contasApi).toMatchObject([{ id: s.contaId, api: true, uso: null, gasto: { estado: 'ok', tetoUsd: 50 } }]);
  // De fora (o par), a opção nem aparece.
  expect(s.app.opcoesNovoAssunto({ deFora: true }).contasApi).toBeUndefined();
  // No quadro ela aparece (para o cartão ter a cor e o gasto), marcada.
  const doQuadro = s.app.quadro(FILTROS).contas.find((c) => c.id === s.contaId);
  expect(doQuadro).toMatchObject({ api: true, uso: null, gasto: { estado: 'ok' } });
  // No painel de um assunto de assinatura: à parte, nunca entre as outras contas.
  const assunto = s.app.quadro(FILTROS).assuntos[0]!;
  const d = (await s.app.detalhe(assunto.id))!;
  expect(d.outrasContas.map((c) => c.id)).toEqual(['padrao', 'B2']);
  expect(d.contasApi?.map((c) => c.id)).toEqual([s.contaId]);
});

test('a sessão da conta API roda com a chave só no ambiente dela, na pasta de configuração do Quadro', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  const env = s.c.opcoes.env;
  expect(env.ANTHROPIC_API_KEY).toBe(CHAVE);
  expect(env.CLAUDE_CONFIG_DIR).toBe(path.join(b.dados, 'contas-api', s.contaId));
  expect(Object.keys(env).filter((k) => /^(ANTHROPIC_|CLAUDE)/.test(k)).sort()).toEqual(['ANTHROPIC_API_KEY', 'CLAUDE_CODE_SUBPROCESS_ENV_SCRUB', 'CLAUDE_CONFIG_DIR']);
  // E a sessão de uma conta de assinatura continua sem chave nenhuma.
  const r = await s.app.criarAssunto({ objetivo: 'Outro', repo: 'acme/loja', contaId: 'A1' });
  expect(r.ok).toBe(true);
  const outra = s.sdk.consultas[1]!.opcoes.env;
  expect(outra.ANTHROPIC_API_KEY).toBeUndefined();
  expect(outra.CLAUDE_CONFIG_DIR).toBe(b.conta);
});

test('o gasto do mês soma o custo dos turnos; a 80% avisa, e no teto recusa mensagem e sessão nova (o turno em andamento termina)', async () => {
  const b = await preparar();
  const s = await comAssunto(b, 10);
  s.c.emitir(assistente([{ type: 'text', text: 'Feito.' }]));
  s.c.emitir(resultado({ total_cost_usd: 8.5 }));
  await esperarAte(() => gastoDe(s.app, s.contaId).gastoUsd === 8.5, { descricao: 'o gasto do primeiro turno' });
  expect(gastoDe(s.app, s.contaId)).toMatchObject({ estado: 'aviso', pct: 85, motivo: null });
  await s.app.ciclo();
  expect(s.app.avisos(0).avisos.filter((a) => a.tipo === 'conta-api').map((a) => a.titulo)).toEqual(['Conta API pessoal acima de 80% do teto']);

  // Abaixo do teto a mensagem entra; o turno passa do teto e termina mesmo assim.
  expect(await s.app.enviarMensagem(s.id, 'continue')).toMatchObject({ ok: true });
  expect(s.c.enviadas).toContain('continue');
  s.c.emitir(resultado({ total_cost_usd: 11.25 }));
  await esperarAte(() => gastoDe(s.app, s.contaId).estado === 'teto', { descricao: 'o gasto no teto' });

  const recusada = await s.app.enviarMensagem(s.id, 'mais uma');
  expect(recusada.ok).toBe(false);
  expect(recusada.mensagem).toContain('chegou ao teto de');
  expect(recusada.mensagem).toContain('US$ 11,25 de US$ 10,00');
  expect(s.c.enviadas).not.toContain('mais uma');
  const nova = await s.app.criarAssunto({ objetivo: 'Outro', repo: 'acme/loja', contaId: s.contaId });
  expect(nova.ok).toBe(false);
  expect(nova.mensagem).toContain('chegou ao teto');
  expect(s.sdk.consultas).toHaveLength(1);
  expect((await s.app.trocarConta(s.id, 'B2')).ok).toBe(true);
  expect((await s.app.trocarConta(s.id, s.contaId)).mensagem).toContain('chegou ao teto');

  // A pessoa aumenta o teto: a conta volta a poder gastar.
  await s.app.contasApi.alterar(s.contaId, { tetoUsd: 30 });
  expect(gastoDe(s.app, s.contaId)).toMatchObject({ estado: 'ok', gastoUsd: 11.25, tetoUsd: 30 });
});

test('"não sei" o gasto conta como não poder gastar', async () => {
  const b = await preparar();
  // Uma medida que não dá para ler (uma pasta no lugar do arquivo): a soma por conta deixa de ser confiável.
  await fs.mkdir(path.join(b.dados, 'medidas', '11111111-1111-4111-8111-111111111111.jsonl'), { recursive: true });
  const s = await comContaApi(b);
  expect(gastoDe(s.app, s.contaId)).toMatchObject({ estado: 'nao-sei', gastoUsd: null });
  const r = await s.app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: s.contaId });
  expect(r.ok).toBe(false);
  expect(r.mensagem).toContain('Não consegui ler o gasto da conta API');
  expect(s.sdk.consultas).toHaveLength(0);
});

test('sem chave, a conta não abre sessão; apagar a chave encerra as sessões dela', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  s.c.emitir(resultado({ total_cost_usd: 0.2 }));
  const apagada = await s.app.contasApi.apagarChave(s.contaId);
  expect(apagada.ok).toBe(true);
  expect(apagada.mensagem).toContain('1 sessão dela foi encerrada');
  expect(s.c.encerrada).toBe(true);
  await expect(fs.access(path.join(b.tokens, `${s.contaId}.chave`))).rejects.toThrow();
  expect(gastoDe(s.app, s.contaId)).toMatchObject({ estado: 'sem-chave', chave: false });
  const r = await s.app.enviarMensagem(s.id, 'oi');
  expect(r.ok).toBe(false);
  expect(r.mensagem).toContain('está sem chave');
  // Arquivo da chave mal guardado (aberto para o grupo) vale como sem chave, com o motivo.
  await s.app.contasApi.gravarChave(s.contaId, CHAVE);
  await fs.chmod(path.join(b.tokens, `${s.contaId}.chave`), 0o640);
  const aberto = await s.app.criarAssunto({ objetivo: 'Outro', repo: 'acme/loja', contaId: s.contaId });
  expect(aberto.ok).toBe(false);
  expect(aberto.mensagem).toContain('além de 0600');
  expect(aberto.mensagem).not.toContain(MARCA);
});

test('de fora (o par), nada gasta na conta API: assunto, mensagem, filha e troca são recusados', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  s.c.emitir(resultado({ total_cost_usd: 0.1 }));
  const fora = { deFora: true };
  const motivo = 'só se usa pelo quadro da máquina dela';
  expect((await s.app.criarAssunto({ objetivo: 'Outro', repo: 'acme/loja', contaId: s.contaId }, fora)).mensagem).toContain(motivo);
  expect((await s.app.enviarMensagem(s.id, 'oi', [], fora)).mensagem).toContain(motivo);
  expect((await s.app.trocarConta(s.id, 'B2', fora)).mensagem).toContain(motivo);
  expect(s.c.enviadas).not.toContain('oi');
  expect(s.sdk.consultas).toHaveLength(1);
});

test('a sessão que não está usando a chave da API (outro login apareceu) é fechada, com o motivo no cartão', async () => {
  const b = await preparar();
  const s = await comContaApi(b);
  const r = await s.app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: s.contaId });
  const c = s.sdk.consultas[0]!;
  c.emitir({ ...inicio('claude-haiku-5-5'), apiKeySource: 'none' });
  await esperarAte(() => c.encerrada, { descricao: 'a sessão fechar' });
  const fio = (await s.app.fio(r.assuntoId!, {}))!;
  expect(JSON.stringify(fio.eventos)).toContain('não estava usando a chave da API');
});

test('o terminal do cartão e a pergunta ao lado ficam desligados na conta API, com o motivo', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  s.c.emitir(resultado({ total_cost_usd: 0.1 }));
  const t = sessaoSintetica({ id: s.id, cwd: s.c.opcoes.cwd, branch: 'assunto/x', entrypoint: 'sdk-ts', inicio: new Date(Date.now() - 20 * 60_000).toISOString() });
  await escreverSessao(path.join(b.dados, 'contas-api', s.contaId), { id: s.id, mtime: new Date(Date.now() - 10 * 60_000), linhas: [t.usuario('Arrumar o login', { origem: 'sdk' }), t.assistente({ texto: 'Feito.' })] });
  await s.app.ciclo();
  const terminal = await s.app.terminal.abrir(s.id, { cols: 80, rows: 24 });
  expect(terminal.ok).toBe(false);
  expect(terminal.mensagem).toContain('é uma conta API');
  const pergunta = await s.app.perguntarAoLado(s.id, 'quanto falta?');
  expect(JSON.stringify(pergunta)).toContain('fica desligada na conta API');
  // E a conta com conversa não é removida (a conversa sumiria do quadro).
  const remocao = await s.app.contasApi.remover(s.contaId);
  expect(remocao.ok).toBe(false);
  expect(remocao.mensagem).toContain('tem 1 conversa');
});

test('em simular nada é gravado: a conta, a pasta e a chave só são descritas', async () => {
  const b = await preparar();
  const s = await subir(b, { simular: true });
  const r = await s.app.contasApi.criar({ nome: 'API pessoal', chave: CHAVE });
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(JSON.stringify(r)).not.toContain(MARCA);
  expect(s.app.contasApi.lista()).toMatchObject({ simular: true, contas: [] });
  await expect(fs.access(b.tokens)).rejects.toThrow();
  await expect(fs.access(path.join(b.dados, 'contas-api.json'))).rejects.toThrow();
  // A forma da chave é conferida mesmo em simular (a pessoa vê o erro antes de valer).
  await expect(s.app.contasApi.criar({ nome: 'Outra', chave: 'não é chave' })).rejects.toThrow(/chave/);
});

test('sem pasta de chaves, a tela diz que não há onde guardar e a conta não é criada pela metade', async () => {
  const b = await preparar();
  const sdk = sdkFalso();
  const cfg = lerConfig({ QUADRO_ISESSIONS: path.join(b.base, 'iSessions'), QUADRO_DADOS: b.dados, QUADRO_OCIOSA_MIN: '0' }, b.base);
  const app = await criarApp(cfg, { rodar, home: b.base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH, HOME: b.base, QUADRO_CHAVES: '0' } });
  apps.push(app);
  expect(app.contasApi.lista()).toMatchObject({ disponivel: false });
  await expect(app.contasApi.criar({ nome: 'API pessoal', chave: CHAVE })).rejects.toThrow(/não foi criada/);
  expect(app.contasApi.lista().contas).toEqual([]);
});
