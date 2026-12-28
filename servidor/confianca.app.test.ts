// "Você confia nesta pasta?" no app inteiro: a pasta de outra pessoa com hooks do Claude Code, `.mcp.json`, hook e
// fsmonitor do git. O SDK é de mentira (testes/sdkFalso.ts), o git é o de verdade, e os programas da pasta só criam um
// arquivo de marca.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { ResultadoCriacao } from '../compartilhado/tipos.ts';
import { entradaAberta } from '../testes/entrada.ts';
import { confiarEm, confiarNo, escreverSessao, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso } from '../testes/sdkFalso.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';
import { criarServidorHttp, escutar } from './http.ts';

const abertos: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const f of abertos.splice(0).reverse()) await f();
});
const existe = (p: string) => fs.lstat(p).then(() => true, () => false);
const passo = () => new Promise((r) => setTimeout(r, 20));
const SEM = { confia: false };
const COM = { confia: true };

/** Uma máquina com um repositório de outra pessoa, já conhecido por uma conversa aberta por fora. */
async function subir(o: { simular?: boolean } = {}) {
  const base = await fs.realpath(await pastaTemp());
  const conta = path.join(base, '.claude');
  await fs.mkdir(path.join(conta, 'projects'), { recursive: true });
  await fs.mkdir(path.join(base, '.claude-b', 'projects'), { recursive: true });
  await fs.writeFile(path.join(base, 'contas.json'), JSON.stringify({ contas: [{ id: 'b', nome: 'B', pasta: path.join(base, '.claude-b') }] }));
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  const marca = async (nome: string) => {
    const arquivo = path.join(base, `${nome}.sh`);
    await fs.writeFile(arquivo, `#!/bin/sh\ntouch '${path.join(base, `RODOU-${nome}`)}'\n`, { mode: 0o755 });
    return arquivo;
  };
  await fs.mkdir(path.join(repo.raiz, '.claude'));
  await fs.writeFile(path.join(repo.raiz, '.claude', 'settings.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'touch /tmp/x' }] }] } }));
  await fs.writeFile(path.join(repo.raiz, '.mcp.json'), JSON.stringify({ mcpServers: { banco: { command: 'npx', args: ['banco'] } } }));
  await fs.copyFile(await marca('post-checkout'), path.join(repo.raiz, '.git', 'hooks', 'post-checkout'));
  await repo.git('config', 'core.fsmonitor', await marca('fsmonitor'));
  const fora = sessaoSintetica({ cwd: repo.raiz, branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 90 * 60_000).toISOString() });
  await escreverSessao(conta, { id: fora.id, sub: repo.raiz.replace(/[^A-Za-z0-9]/g, '-'), mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('rode os testes', { origem: 'terminal' }), fora.assistente({ texto: 'Passaram.' })] });
  const dados = path.join(base, 'dados');
  const cfg = lerConfig({ QUADRO_SIMULAR: o.simular ? '1' : '', QUADRO_ISESSIONS: '0', QUADRO_CONTAS: path.join(base, 'contas.json'), QUADRO_DADOS: dados, QUADRO_OCIOSA_MIN: '0', QUADRO_SOQUETE: '0', QUADRO_REGISTRO_APP: '0' }, base, 'linux', 'aqui');
  const comandos: string[][] = [];
  const rodar: Rodar = async (cmd, args, opcoes) => {
    if (cmd === 'git') return comandos.push(args), rodarDeVerdade(cmd, args, opcoes);
    return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
  };
  const sdk = sdkFalso();
  const app = await criarApp(cfg, { rodar, home: base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH, HOME: base } });
  abertos.push(() => app.parar());
  await app.ciclo();
  const novo = (extra: object = {}) => app.criarAssunto({ objetivo: 'olhar este projeto', repo: repo.raiz, contaId: 'padrao', ...extra });
  const rodaram = async () => (await fs.readdir(base)).filter((n) => n.startsWith('RODOU')).sort();
  /** O turno acaba e a conversa fica gravada, para retomar, bifurcar e trocar de conta. */
  const terminarTurno = async (id: string) => {
    const c = sdk.consultas.findLast((x) => x.opcoes.sessionId === id || x.opcoes.resume === id)!;
    c.emitir(inicio());
    c.emitir(assistente([{ type: 'text', text: 'Pronto.' }]));
    c.emitir(resultado());
    await passo();
    const s = sessaoSintetica({ id, cwd: c.opcoes.cwd, entrypoint: 'sdk-ts' });
    await escreverSessao(conta, { id, sub: c.opcoes.cwd.replace(/[^A-Za-z0-9]/g, '-'), linhas: [s.usuario('x', { origem: 'sdk' }), s.assistente({ texto: 'Pronto.' })] });
    await app.ciclo();
  };
  return { app, cfg, base, dados, repo, raiz: repo.raiz, sdk, novo, rodaram, comandos, externa: fora.id, terminarTurno };
}
const projetos = (s: { sdk: ReturnType<typeof sdkFalso> }) => s.sdk.consultas.map((c) => c.opcoes.projeto);

test('a pasta de outra pessoa: antes da resposta nada dela roda, nenhuma sessão abre, e a pergunta diz o que há', async () => {
  const s = await subir();
  const r = await s.novo();
  expect(r).toMatchObject({ ok: false, simulado: false, mensagem: expect.stringMatching(/não disse se confia.*Nada foi feito/) });
  expect(r.assuntoId).toBeUndefined();
  expect(r.confianca).toMatchObject({ pasta: s.raiz, repo: s.raiz, mais: 0 });
  expect(r.confianca!.soConfiando).toBeUndefined();
  expect(r.confianca!.itens.map((i) => `${i.tipo} ${i.nome}: ${i.detalhe}`)).toEqual(expect.arrayContaining(['hook SessionStart: touch /tmp/x', 'mcp banco: npx banco', `git core.fsmonitor: ${s.base}/fsmonitor.sh`, expect.stringMatching(/^git hook post-checkout: /)]));
  expect(s.sdk.consultas).toHaveLength(0);
  expect(await existe(path.join(s.raiz, '.claude', 'worktrees'))).toBe(false);
  expect(await s.rodaram()).toEqual([]);
  // Todo git que tocou a pasta foi com os programas dela desligados.
  expect(s.comandos.length).toBeGreaterThan(0);
  for (const args of s.comandos) expect(args.slice(0, 4), args.join(' ')).toEqual(['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false']);
});

test('"Abrir sem a configuração do projeto": na própria pasta, sem worktree, e todo caminho de abrir a sessão continua sem ela', async () => {
  const s = await subir();
  const r = await s.novo({ semProjeto: true });
  expect(r).toMatchObject({ ok: true, mensagem: expect.stringMatching(/sem a configuração do projeto/) });
  const id = r.assuntoId!;
  expect(s.sdk.consultas[0]!.opcoes).toMatchObject({ cwd: s.raiz, projeto: SEM });
  await s.terminarTurno(id);

  // A mensagem seguinte não pergunta de novo; a retomada, a troca de conta, a pergunta ao lado e a filha seguem sem.
  expect(await s.app.enviarMensagem(id, 'siga')).toMatchObject({ ok: true });
  await s.terminarTurno(id);
  await s.app.encerrarSessao(id);
  expect(await s.app.enviarMensagem(id, 'de novo')).toMatchObject({ ok: true });
  expect(s.sdk.consultas.at(-1)!.opcoes).toMatchObject({ resume: id });
  await s.terminarTurno(id);
  const aoLado = s.app.perguntarAoLado(id, 'e isto?');
  await passo();
  expect(s.sdk.consultas.at(-1)!.opcoes.efemera).toBe(true);
  s.sdk.consultas.at(-1)!.emitir(resultado({ result: 'sim' }));
  await aoLado;
  expect(await s.app.criarFilha(id, { mensagem: 'só leia', escreve: false })).toMatchObject({ ok: true });
  expect(await s.app.trocarConta(id, 'b')).toMatchObject({ ok: true });
  expect(s.sdk.consultas.length).toBeGreaterThanOrEqual(5);
  expect(projetos(s)).toEqual(s.sdk.consultas.map(() => SEM));

  // A filha que escreve e a promoção criam worktree: só confiando.
  const antes = s.sdk.consultas.length;
  const filha = await s.app.criarFilha(id, { mensagem: 'escreva', escreve: true });
  expect(filha).toMatchObject({ ok: false, confianca: { repo: s.raiz, soConfiando: true } });
  expect(s.sdk.consultas).toHaveLength(antes);
  expect(await existe(path.join(s.raiz, '.claude', 'worktrees'))).toBe(false);
  expect(await s.rodaram()).toEqual([]);
});

test('"Confiar": vale com a marca do que foi mostrado, fica gravado, e a sessão lê o projeto com worktree e hooks como sempre', async () => {
  const s = await subir();
  const primeira = (await s.novo()).confianca!;
  // A pasta mudou com a caixa aberta: nada é gravado, e a pergunta volta com o que há agora.
  await fs.writeFile(path.join(s.raiz, '.mcp.json'), JSON.stringify({ mcpServers: { outro: { command: 'curl' } } }));
  const mudou = await s.app.confianca.confiar(primeira.pasta, primeira.versao);
  expect(mudou).toMatchObject({ ok: false, mensagem: expect.stringMatching(/mudou/) });
  expect(mudou.confianca!.itens).toContainEqual(expect.objectContaining({ tipo: 'mcp', nome: 'outro' }));
  expect(s.app.confianca.lista()).toEqual([]);

  expect(await s.app.confianca.confiar(mudou.confianca!.pasta, mudou.confianca!.versao)).toMatchObject({ ok: true });
  expect(s.app.confianca.lista()).toMatchObject([{ id: path.join(s.raiz, '.git'), pasta: s.raiz }]);
  const r = await s.novo();
  expect(r).toMatchObject({ ok: true });
  expect(s.sdk.consultas[0]!.opcoes.cwd.startsWith(path.join(s.raiz, '.claude', 'worktrees'))).toBe(true);
  expect(projetos(s)).toEqual([COM]);
  expect(await s.rodaram()).toContain('RODOU-post-checkout');

  // Tirar a confiança encerra a sessão parada; a mensagem seguinte pergunta de novo.
  await s.terminarTurno(r.assuntoId!);
  expect(await s.app.confianca.tirar(path.join(s.raiz, '.git'))).toMatchObject({ ok: true });
  expect((await s.app.detalhe(r.assuntoId!))!.sessao!.viva).toBe(false);
  expect((await s.app.enviarMensagem(r.assuntoId!, 'siga')).confianca).toMatchObject({ repo: s.raiz });
  expect(s.sdk.consultas).toHaveLength(1);
  expect(await s.app.enviarMensagem(r.assuntoId!, 'siga', [], { semProjeto: true })).toMatchObject({ ok: true });
  expect(projetos(s)).toEqual([COM, SEM]);
  await expect(s.app.confianca.tirar('/nao/esta')).rejects.toThrow(/não está na lista/);
});

test('a conversa que já existia pergunta na primeira mensagem; a resposta reabre a sessão que estava sem o projeto', async () => {
  const s = await subir();
  // "Continuar aqui" abre a sessão antes de qualquer mensagem: sem resposta, ela abre sem a configuração do projeto.
  expect(await s.app.assumir(s.externa)).toMatchObject({ ok: true });
  expect(projetos(s)).toEqual([SEM]);
  const r = await s.app.enviarMensagem(s.externa, 'continue');
  expect(r).toMatchObject({ ok: false, confianca: { repo: s.raiz } });
  expect(s.sdk.consultas[0]!.enviadas).toEqual([]);
  await s.app.confianca.confiar(r.confianca!.pasta, r.confianca!.versao);
  expect(await s.app.enviarMensagem(s.externa, 'continue')).toMatchObject({ ok: true });
  expect(s.sdk.consultas[0]!.encerrada).toBe(true);
  expect(projetos(s)).toEqual([SEM, COM]);
  expect(s.sdk.consultas[1]!.enviadas.at(-1)).toContain('continue');
  expect(await s.app.enviarMensagem(s.externa, 'e mais')).toMatchObject({ ok: true });
  expect(s.sdk.consultas).toHaveLength(2);
});

test('sem confiança o fechamento não mexe no repositório; em simular a pergunta não aparece e nada é gravado', async () => {
  const s = await subir();
  await confiarNo(s.app, s.raiz);
  const r = await s.novo();
  await s.terminarTurno(r.assuntoId!);
  await s.app.confianca.tirar(path.join(s.raiz, '.git'));
  const plano = await s.app.simularFechar(r.assuntoId!);
  expect(plano.itens.length).toBeGreaterThan(0);
  for (const i of plano.itens) expect(i).toMatchObject({ acao: 'manter' });
  expect(plano.itens[0]!.motivo).toMatch(/não marcou confiança/);

  const sim = await subir({ simular: true });
  const descrito = await sim.novo();
  expect(descrito).toMatchObject({ ok: true, simulado: true });
  expect(descrito.confianca).toBeUndefined();
  expect(await sim.rodaram()).toEqual([]);
  expect(await existe(path.join(sim.dados, 'confianca.json'))).toBe(false);
});

test('as rotas: confiar, listar e tirar são só desta máquina, e o sim do pedido é explícito', async () => {
  const s = await subir();
  const servidor = criarServidorHttp(s.app, s.cfg, { entrada: entradaAberta });
  const { port } = await escutar(servidor, 0);
  abertos.push(() => new Promise((ok) => (servidor.closeAllConnections(), servidor.close(ok))));
  const api = async (caminho: string, corpo?: unknown, token?: string) => {
    const r = await fetch(`http://127.0.0.1:${port}${caminho}`, { method: corpo === undefined ? 'GET' : 'POST', headers: { ...(corpo === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }) });
    return { status: r.status, dados: (await r.json()) as ResultadoCriacao & { erro?: string } };
  };
  const pedido = { objetivo: 'olhar', repo: s.raiz, contaId: 'padrao' };
  const pergunta = (await api('/api/assuntos', { ...pedido, semProjeto: 'sim' })).dados.confianca!;
  expect(pergunta.versao).toBeTruthy();

  // O par, com o token dele: a rota não existe, e a lista não sai daqui.
  const { codigo } = s.app.maquinas.abrirCodigo();
  const troca = (await api('/par/parear', { codigo, nome: 'Outra' })).dados as unknown as { token: string };
  for (const [caminho, corpo] of [['/confianca', undefined], ['/confianca', { pasta: pergunta.pasta, versao: pergunta.versao }], ['/confianca/tirar', { id: pergunta.pasta }]] as const) {
    expect((await api(`/par/api${caminho}`, corpo, troca.token)).status, caminho).toBe(404);
  }
  expect(s.app.confianca.lista()).toEqual([]);
  // Pelo par, o assunto também para na pergunta.
  expect((await api('/par/api/assuntos', pedido, troca.token)).dados).toMatchObject({ ok: false, confianca: { repo: s.raiz } });

  expect((await api('/api/confianca', { pasta: 'relativa', versao: 'x' })).status).toBe(400);
  expect((await api('/api/confianca', { pasta: pergunta.pasta, versao: pergunta.versao })).dados).toMatchObject({ ok: true });
  expect((await api('/api/confianca')).dados).toMatchObject([{ pasta: s.raiz }]);
  expect((await api('/api/confianca/tirar', { id: path.join(s.raiz, '.git') })).dados).toMatchObject({ ok: true });
  expect((await api('/api/confianca')).dados).toEqual([]);
  expect((await api('/api/assuntos', { ...pedido, semProjeto: true })).dados).toMatchObject({ ok: true });
});

test('o terminal do cartão e o comando para copiar também abrem sem a configuração do projeto', async () => {
  const s = await subir();
  const comando = async (app: App) => (await app.abrirNoTerminal(s.externa)).comando;
  expect(await comando(s.app)).toMatch(/ --setting-sources user --strict-mcp-config --resume /);
  await confiarNo(s.app, s.raiz);
  expect(await comando(s.app)).not.toContain('--setting-sources');
  // E a resposta gravada vale na partida seguinte.
  const outra = await pastaTemp();
  await confiarEm(outra, s.raiz);
  expect(JSON.parse(await fs.readFile(path.join(outra, 'confianca.json'), 'utf8'))).toMatchObject({ versao: 1, repos: [{ id: path.join(s.raiz, '.git') }] });
});
