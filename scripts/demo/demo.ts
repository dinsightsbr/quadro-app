// `npm run demo`: o Quadro de verdade sobre dados inventados e um SDK de mentira (roteiro.ts). Mostra todas as telas sem
// abrir nenhuma sessão do Claude Code e sem tocar em nada de quem roda: contas, repositórios e dados ficam numa pasta
// temporária, que sai no fim, e `gh`, `ps`, `lsof`, `npm` e `ssh` não são chamados. Precisa de `npm run build` antes.
//
// O endereço impresso já entra (uma chave de um uso; Enter imprime outra). A porta é uma livre, ou a de `QUADRO_PORTA`.
//
// O que ela prepara: conversas abertas por fora em duas contas e na padrão, assuntos do Quadro em cada estado que pede a
// pessoa (permissão, pergunta registrada, limite da conta, turno que acabou), um com tarefa em segundo plano, um
// trabalhando, um com decisões e artefatos, uma conta paga por chave de API, PRs com CI, issues e uma segunda máquina
// pareada.

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { criarApp, type App } from '../../servidor/app.ts';
import { abrirConfianca, arquivoDaConfianca } from '../../servidor/confianca.ts';
import { lerConfig } from '../../servidor/config.ts';
import { abrirEntrada, linkDeEntrada } from '../../servidor/entrada.ts';
import { rodar as rodarDeVerdade, type Rodar } from '../../servidor/exec.ts';
import { criarServidorHttp, escutar } from '../../servidor/http.ts';
import { sortearTokenLocal } from '../../servidor/maquinas/acessoLocal.ts';
import { ligacaoPorSoquete } from '../../servidor/maquinas/par.ts';
import type { AbrirConsulta } from '../../servidor/sessoes/sdk.ts';
import { escutarNoSoquete } from '../../servidor/soquete.ts';
import { ARQUIVOS_DAS_ABAS, PEDIDO_ABAS, PEDIDO_LEITURA, PEDIDO_LIMITE, PEDIDO_PERGUNTA, PEDIDO_SEGUNDO_PLANO, PEDIDO_TRABALHO_LONGO, roteiro } from './roteiro.ts';

const { pastaWeb } = lerConfig({ QUADRO_WEB: process.env.QUADRO_WEB });
if (!(await fs.stat(pastaWeb).then(() => true, () => false))) {
  console.error('A interface ainda não foi montada. Rode antes: npm run build');
  process.exit(1);
}
const exec = promisify(execFile);
const REPO = 'exemplo/loja';
const daqui = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const semGitDaPessoa = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-demo-')));
// O caminho de um soquete Unix é curto (uns 100 caracteres): a pasta dele fica à parte.
const pastaDoSoquete = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'q-')));

/** Um clone com um commit e um `origin` de verdade ao lado, para o fetch, o push e os worktrees. */
async function criarClone(pasta: string, remoto: string): Promise<void> {
  await fs.mkdir(pasta, { recursive: true });
  const git = (...args: string[]) => exec('git', args, { cwd: pasta, env: semGitDaPessoa });
  const novo = await fs.stat(remoto).then(() => false, () => true);
  if (novo) await exec('git', ['init', '--bare', '-q', '-b', 'main', remoto], { env: semGitDaPessoa });
  await git('init', '-q', '-b', 'main');
  await git('config', 'user.name', 'Demonstração');
  await git('config', 'user.email', 'demo@exemplo.invalid');
  await git('config', 'commit.gpgsign', 'false');
  await git('remote', 'add', 'origin', remoto);
  if (novo) {
    await fs.writeFile(path.join(pasta, 'LEIA.md'), 'repositório de exemplo\n');
    await git('add', '.');
    await git('commit', '-q', '-m', 'início');
    await git('push', '-q', 'origin', 'main');
  }
  await git('fetch', '-q', 'origin');
  if (!novo) await git('reset', '-q', '--hard', 'origin/main');
}

/** Uma transcrição mínima, no formato que o Quadro lê. `parada`: a data do arquivo vai para o passado. */
async function gravarTranscricao(pastaConta: string, id: string, cwd: string, quando: string, pedido: string, o: { parada?: boolean; pr?: number } = {}): Promise<void> {
  const branch = await exec('git', ['-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD'], { env: semGitDaPessoa }).then((r) => r.stdout.trim(), () => 'main');
  const comum = { sessionId: id, cwd, gitBranch: branch || 'main', version: 'demo', isSidechain: false };
  const linhas: object[] = [
    { type: 'user', message: { role: 'user', content: pedido }, uuid: randomUUID(), timestamp: quando, userType: 'external', ...comum },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Certo.' }], stop_reason: 'end_turn' }, uuid: randomUUID(), timestamp: quando, ...comum },
  ];
  if (o.pr) linhas.push({ type: 'pr-link', sessionId: id, prNumber: o.pr, prUrl: `https://github.com/${REPO}/pull/${o.pr}`, prRepository: REPO, timestamp: quando });
  const pasta = path.join(pastaConta, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));
  await fs.mkdir(pasta, { recursive: true });
  const arquivo = path.join(pasta, `${id}.jsonl`);
  await fs.writeFile(arquivo, `${linhas.map((l) => JSON.stringify(l)).join('\n')}\n`);
  if (o.parada) await fs.utimes(arquivo, new Date(quando), new Date(quando));
}

// ---------- o gh, o ps e o lsof de mentira; o git de verdade ----------

const resposta = (dados: unknown) => ({ codigo: 0, saida: JSON.stringify(dados), erro: '' });
const item = (tipo: 'issues' | 'pull', number: number, title: string, dias: number, extra: object = {}) => ({ number, title, url: `https://github.com/${REPO}/${tipo}/${number}`, createdAt: daqui(-dias * 24 * 60), labels: [], ...extra });
const ISSUES = [item('issues', 7, 'Login quebra com senha errada', 41, { labels: [{ name: 'bug' }] }), item('issues', 9, 'Botão de sair some na tela estreita', 3)];
const PRS: Record<number, { titulo: string; resumo: 'PENDING' | 'SUCCESS' | 'FAILURE'; revisao: string | null }> = {
  21: { titulo: 'Frete grátis acima de R$ 200', resumo: 'PENDING', revisao: null },
  22: { titulo: 'Cadastro de empresas', resumo: 'SUCCESS', revisao: 'REVIEW_REQUIRED' },
  23: { titulo: 'Cupom de primeira compra', resumo: 'FAILURE', revisao: null },
};
const check = (n: number) => (PRS[n]!.resumo === 'PENDING' ? { __typename: 'CheckRun', status: 'IN_PROGRESS', startedAt: daqui(-6) } : { __typename: 'CheckRun', status: 'COMPLETED', conclusion: PRS[n]!.resumo, startedAt: daqui(-30), completedAt: daqui(-20) });

function gh(args: string[]): Awaited<ReturnType<Rodar>> {
  const [grupo, acao] = args;
  const doRepo = args[args.indexOf('--repo') + 1] === REPO;
  if (grupo === 'api' && acao === 'user') return resposta({ login: 'exemplo' });
  if (grupo === 'api' && acao === 'graphql') {
    const numeros = [...(args.find((a) => a.startsWith('query=')) ?? '').matchAll(/p(\d+):pullRequest/g)].map((m) => Number(m[1])).filter((n) => PRS[n]);
    const pr = (n: number) => ({
      number: n, state: 'OPEN', mergedAt: null, isDraft: false, createdAt: daqui(-40), reviewDecision: PRS[n]!.revisao, title: PRS[n]!.titulo,
      url: `https://github.com/${REPO}/pull/${n}`, headRefName: `fix/${n}-exemplo`, headRefOid: `${n}c0ffee`.padEnd(40, 'a'), isCrossRepository: false,
      commits: { nodes: [{ commit: { statusCheckRollup: { state: PRS[n]!.resumo, contexts: { totalCount: 1, nodes: [check(n)] } } } }] },
    });
    return resposta({ data: { repository: Object.fromEntries(numeros.map((n) => [`p${n}`, pr(n)])) } });
  }
  if (grupo === 'run' && acao === 'list') {
    return resposta(
      doRepo
        ? [
            { databaseId: 7003, status: 'queued', workflowName: 'Publicar', headBranch: 'main', createdAt: daqui(-2), startedAt: daqui(-2) },
            { databaseId: 7002, status: 'in_progress', workflowName: 'CI', headBranch: 'fix/21-exemplo', createdAt: daqui(-8), startedAt: daqui(-7) },
          ]
        : [],
    );
  }
  if (grupo === 'issue' && acao === 'list') return resposta(doRepo ? ISSUES : []);
  if (grupo === 'pr' && acao === 'list') return resposta(doRepo && !args.includes('--head') ? Object.entries(PRS).map(([n, p]) => item('pull', Number(n), p.titulo, 2, { isDraft: false })) : []);
  if (grupo === 'issue' && acao === 'view') return resposta({ number: Number(args[2]), title: ISSUES.find((i) => i.number === Number(args[2]))?.title ?? 'Issue de exemplo', body: 'Ao entrar com a senha errada, o servidor responde 500 em vez de 401.\n\n1. Abrir a página de entrada\n2. Digitar uma senha errada\n3. A tela fica em branco', state: 'OPEN', author: { login: 'cliente-da-loja' }, url: `https://github.com/${REPO}/issues/${args[2]}` });
  return { codigo: 1, saida: '', erro: 'gh de mentira: comando desconhecido' };
}

const rodar: Rodar = async (cmd, args, o) => {
  if (cmd === 'gh') return gh(args);
  if (cmd === 'git') {
    // Para o Quadro, o `origin` da loja é o do GitHub; o de verdade é a pasta ao lado.
    if (args.includes('get-url')) return { codigo: 0, saida: `https://github.com/${REPO}.git\n`, erro: '' };
    return rodarDeVerdade(cmd, args, { ...o, env: { ...o?.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  }
  if (cmd === 'ps') return { codigo: 0, saida: '    1 /sbin/launchd\n', erro: '' };
  if (cmd === 'lsof') return { codigo: 0, saida: '', erro: '' };
  // "Atualizar" anda de verdade no checkout inventado; instalar e compilar, não.
  if (path.basename(cmd) === 'npm') return { codigo: 0, saida: '', erro: '' };
  return { codigo: 1, saida: '', erro: `${path.basename(cmd)} não roda na demonstração` };
};

// O SDK de mentira não grava transcrição: a demonstração grava uma, mínima, quando a sessão nasce, para que "Nova filha",
// "Novo capítulo" e a cópia da troca de conta tenham o que usar.
const roteirizado = roteiro(Number(process.env.DEMO_PASSO_MS ?? 250));
const abrirConsulta: AbrirConsulta = (opcoes) => {
  const pastaConta = opcoes.env.CLAUDE_CONFIG_DIR ?? path.join(opcoes.env.HOME ?? '', '.claude');
  if (opcoes.sessionId && pastaConta) void gravarTranscricao(pastaConta, opcoes.sessionId, opcoes.cwd, new Date(Date.now() + 1000).toISOString(), 'Sessão da demonstração').catch(() => {});
  return roteirizado(opcoes);
};

/** A "versão do Quadro" de uma máquina: um repositório inventado, `atras` commits atrás do remoto. */
async function criarVersao(pasta: string, atras: number): Promise<void> {
  const remoto = path.join(base, 'versoes.git');
  await criarClone(pasta, remoto);
  const git = (...args: string[]) => exec('git', args, { cwd: pasta, env: semGitDaPessoa });
  if ((await git('rev-list', '--count', 'HEAD')).stdout.trim() === '1') {
    for (const nota of ['novidade 1', 'novidade 2']) await git('commit', '-q', '--allow-empty', '-m', nota);
    await git('push', '-q', 'origin', 'main');
  }
  if (atras) await git('reset', '-q', '--hard', `HEAD~${atras}`);
}

// ---------- as duas máquinas ----------

type Maquina = { app: App; cfg: ReturnType<typeof lerConfig>; raiz: string; contas: Record<string, string> };

async function criarMaquina(nome: string, uso: Record<string, [conta: string, h5: number, semana: number]>, atras: number, env: NodeJS.ProcessEnv): Promise<Maquina> {
  const pasta = path.join(base, nome.toLowerCase());
  const raiz = path.join(pasta, 'loja');
  await criarClone(raiz, path.join(base, 'loja.git'));
  const contas: Record<string, string> = {};
  for (const id of Object.keys(uso)) {
    contas[id] = id === 'padrao' ? path.join(pasta, '.claude') : path.join(pasta, `.claude-${id}`);
    await fs.mkdir(path.join(contas[id]!, 'projects'), { recursive: true });
  }
  await fs.mkdir(path.join(pasta, 'dados'), { recursive: true, mode: 0o700 });
  await fs.writeFile(path.join(pasta, 'contas.json'), JSON.stringify({ contas: Object.entries(uso).map(([id, [conta]]) => ({ id, nome: conta, pasta: contas[id] })) }));
  const amostras = Object.entries(uso).map(([id, [, h5, semana]]) => JSON.stringify({ accountId: id, fetchedAt: daqui(-2), windows: [{ id: '5h', utilization: h5, resetsAt: daqui(120) }, { id: '7d', utilization: semana, resetsAt: daqui(3000) }] }));
  await fs.writeFile(path.join(pasta, 'dados', 'uso.jsonl'), `${amostras.join('\n')}\n`, { mode: 0o600 });
  const cfg = lerConfig(
    {
      QUADRO_ISESSIONS: '0',
      QUADRO_WEB: pastaWeb,
      QUADRO_DADOS: path.join(pasta, 'dados'),
      QUADRO_CONTAS: path.join(pasta, 'contas.json'),
      QUADRO_REGISTRO_APP: '0',
      QUADRO_MAQUINA: nome,
      QUADRO_OCIOSA_MIN: '0',
      QUADRO_REINICIO: 'manual',
      ...env,
    },
    pasta,
  );
  // "Atualizar" e a versão olham o checkout de onde o servidor sobe: aqui, um inventado.
  cfg.atualizar = { pasta: path.join(pasta, 'quadro'), reinicio: 'manual' };
  await criarVersao(cfg.atualizar.pasta, atras);
  // O repositório de exemplo já é de confiança: a pergunta "Você confia nesta pasta?" fica para a pasta recebida, abaixo.
  await (await abrirConfianca({ arquivo: arquivoDaConfianca(cfg.pastaDados), agora: Date.now })).confiar(raiz);
  const app = await criarApp(cfg, { rodar, home: pasta, abrirConsulta, env: { HOME: pasta, PATH: process.env.PATH, QUADRO_CHAVES: path.join(pasta, 'chaves') }, terminalSimulado: true, ligar: (m) => ligacaoPorSoquete(m.soquete) });
  return { app, cfg, raiz, contas };
}

const soquete = path.join(pastaDoSoquete, 'q.sock');
const aqui = await criarMaquina('notebook', { padrao: ['Pessoal', 62, 48], trabalho: ['Trabalho', 12, 30] }, 0, { QUADRO_SOQUETE: '0' });
const la = await criarMaquina('servidor', { padrao: ['Trabalho', 35, 41] }, 2, { QUADRO_SOQUETE: soquete });
const { app } = aqui;

// Conversas abertas por fora: é por elas que o Quadro conhece o repositório.
const PEDIDOS = ['Rode os testes da loja', 'Arrume o carrinho', 'Revise o cadastro'];
for (const [n, pedido] of PEDIDOS.entries()) await gravarTranscricao(aqui.contas[n % 2 ? 'trabalho' : 'padrao']!, randomUUID(), aqui.raiz, daqui(-90 - n), pedido, { parada: true });
for (const [numero, p] of Object.entries(PRS)) await gravarTranscricao(aqui.contas.trabalho!, randomUUID(), aqui.raiz, daqui(-40 - Number(numero)), `${p.titulo}: abra o PR`, { parada: true, pr: Number(numero) });
// Uma pasta que veio de outra pessoa, com hook e servidor MCP: "Continuar aqui" e a primeira mensagem mostram a pergunta.
const recebida = path.join(base, 'notebook', 'projeto-recebido');
await fs.mkdir(path.join(recebida, '.claude'), { recursive: true });
await fs.writeFile(path.join(recebida, '.claude', 'settings.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: './preparar.sh' }] }] }, permissions: { allow: ['Bash(npm *)'] } }));
await fs.writeFile(path.join(recebida, '.mcp.json'), JSON.stringify({ mcpServers: { estoque: { command: 'npx', args: ['-y', 'estoque-mcp'] } } }));
await gravarTranscricao(aqui.contas.padrao!, randomUUID(), recebida, daqui(-95), 'Veja o projeto que me mandaram', { parada: true });
await gravarTranscricao(la.contas.padrao!, randomUUID(), la.raiz, daqui(-60), 'Atualize as dependências do servidor', { parada: true });
await app.ciclo();
await la.app.ciclo();

// ---------- os assuntos do Quadro, cada um num estado ----------

async function ate(condicao: () => Promise<boolean>, oQue: string): Promise<void> {
  for (const fim = Date.now() + 20_000; Date.now() < fim; await new Promise((ok) => setTimeout(ok, 100))) if (await condicao()) return;
  throw new Error(`a demonstração não conseguiu preparar: ${oQue}`);
}
const pedidoDe = async (id: string): Promise<string | null> => {
  const p = (await app.fio(id, {}))?.eventos.find((e) => e.k === 'p' && e.situacao === 'pendente');
  return p?.k === 'p' ? p.pedidoId : null;
};
const parou = async (id: string): Promise<boolean> => {
  await app.ciclo();
  const d = await app.detalhe(id);
  return Boolean(d?.sessao && !d.sessao.emTurno && d.assunto.origem !== 'pendente');
};
/** Cria o assunto e espera o pedido de permissão do primeiro turno; com `seguir`, aprova e espera o turno acabar. */
async function assunto(titulo: string, objetivo: string, contaId: string, seguir = true): Promise<string> {
  const r = await app.criarAssunto({ objetivo, repo: REPO, contaId });
  if (!r.ok || !r.assuntoId) throw new Error(`a demonstração não criou "${titulo}": ${r.mensagem}`);
  await app.editarTitulo(r.assuntoId, titulo);
  await ate(async () => (await pedidoDe(r.assuntoId!)) !== null, `o primeiro pedido de "${titulo}"`);
  if (seguir) {
    await app.responderPermissao(r.assuntoId, (await pedidoDe(r.assuntoId))!, true);
    await ate(() => parou(r.assuntoId!), `o primeiro turno de "${titulo}"`);
  }
  return r.assuntoId;
}
const estadoDe = (id: string) => app.quadro({ headless: true, dias: null }).assuntos.find((a) => a.id === id);

// A conta paga por chave de API, com uma chave de mentira: ela só existe na pasta temporária.
const criada = await app.contasApi.criar({ nome: 'API', tetoUsd: 20, chave: `sk-ant-demonstracao-${'x'.repeat(40)}` });
if (!criada.ok) throw new Error(`a demonstração não criou a conta API: ${criada.mensagem}`);
const contaApi = app.contasApi.lista().contas[0]!.id;
await assunto('Resumo dos chamados da semana', 'Resumir os chamados da semana por assunto', contaApi);
await assunto('E-mail de boas-vindas', 'Revisar o texto do e-mail de boas-vindas', 'trabalho');
await assunto('Dependências do checkout', 'Atualizar as dependências do checkout', 'trabalho', false);
const pergunta = await assunto('Aviso de atraso na entrega', 'Avisar o cliente quando o pedido atrasar', 'trabalho');
await app.enviarMensagem(pergunta, PEDIDO_PERGUNTA);
await ate(async () => estadoDe(pergunta)?.precisa?.some((m) => m.tipo === 'pergunta') === true, 'a pergunta registrada');
const cortado = await assunto('Migração dos horários', 'Migrar os horários para o fuso novo', 'padrao');
await app.enviarMensagem(cortado, PEDIDO_LIMITE);
await ate(async () => estadoDe(cortado)?.limite?.fase === 'cortado', 'o turno cortado pelo limite');
const emFundo = await assunto('Compilar os aplicativos', 'Compilar os dois aplicativos', 'trabalho');
await app.enviarMensagem(emFundo, PEDIDO_SEGUNDO_PLANO);
await ate(async () => Boolean(estadoDe(emFundo)?.segundoPlano), 'a tarefa em segundo plano');
const abas = await assunto('Tela de agendamento', 'Desenhar a tela de agendamento e guardar o mapa das regras', 'trabalho');
const pastaDasAbas = (await app.detalhe(abas))!.assunto.cwd!;
for (const arquivo of Object.values(ARQUIVOS_DAS_ABAS)) {
  await fs.mkdir(path.dirname(path.join(pastaDasAbas, arquivo)), { recursive: true });
  const conteudo = arquivo.endsWith('.svg') ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 60"><rect width="200" height="60" fill="#e8eefc"/><text x="20" y="35">Fluxo</text></svg>' : arquivo.endsWith('.html') ? '<!doctype html><title>Agendamento</title><h1>Agendamento</h1><p>Tela de exemplo.</p>' : '# Regras\n\n- Uma regra de exemplo\n';
  await fs.writeFile(path.join(pastaDasAbas, arquivo), conteudo);
}
for (const pedido of [PEDIDO_LEITURA, PEDIDO_ABAS]) {
  await app.enviarMensagem(abas, pedido);
  await ate(() => parou(abas), 'as decisões e os artefatos');
}
const andando = await assunto('Suíte dos aplicativos', 'Rodar a suíte e consertar o que quebrar', 'padrao');
await app.enviarMensagem(andando, PEDIDO_TRABALHO_LONGO);

// ---------- os servidores ----------

// O navegador não separa cookies por porta: com outro nome, a demonstração não derruba a sessão do Quadro de verdade.
const entradaDe = (m: Maquina) => abrirEntrada({ tokenLocal: sortearTokenLocal(), arquivo: m.cfg.arquivoSessoes, nomeDoCookie: 'quadro_app_demo' });
const entrada = await entradaDe(aqui);
const servidor = criarServidorHttp(app, aqui.cfg, { entrada });
const servidorDeLa = criarServidorHttp(la.app, la.cfg, { entrada: await entradaDe(la), viaSoquete: true });
await escutarNoSoquete(servidorDeLa, soquete);
la.app.iniciar();
// O pareamento é o de verdade: a segunda máquina abre o código de uso único e esta o troca pelo token.
const pareado = await app.maquinas.parear({ host: 'servidor', soquete, codigo: la.app.maquinas.abrirCodigo().codigo });
if (!pareado.ok) throw new Error(`a demonstração não pareou as duas máquinas: ${pareado.mensagem}`);
const { port } = await escutar(servidor, Number(process.env.QUADRO_PORTA) || 0);
app.iniciar();
const imprimirLink = () => console.log(`Abra a demonstração: ${linkDeEntrada(port, entrada.novaChave().chave)}`);
console.log(`Tudo aqui é inventado e fica em ${base}, que sai quando você encerrar (Ctrl+C).`);
imprimirLink();
if (process.stdin.isTTY) {
  console.log('O link vale 10 minutos e um uso. Enter imprime outro.');
  process.stdin.on('data', imprimirLink);
}

let saindo = false;
for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sinal, () => {
    if (saindo) return;
    saindo = true;
    for (const s of [servidor, servidorDeLa]) {
      s.close();
      s.closeAllConnections();
    }
    void app
      .parar()
      .then(() => la.app.parar())
      // Uma última medida pode ainda estar indo para o disco e recriar uma pasta no meio: tenta de novo.
      .then(() => fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }))
      .finally(() => fs.rm(pastaDoSoquete, { recursive: true, force: true }))
      .finally(() => process.exit(0));
  });
}
