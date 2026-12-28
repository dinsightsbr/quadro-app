// O terminal do cartão na aplicação: quem conduz a conversa é um de cada vez (o SDK sai antes, na trava do assunto), o
// comando, a conta, a pasta e o modelo, o limite, o modo simular e o que nunca vai para o disco. O `claude` daqui é um
// script de mentira numa pasta temporária, e o SDK é o de mentira: nenhuma sessão do Claude Code é aberta.

import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { comFolga, confiarEm, escreverSessao, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso } from '../testes/sdkFalso.ts';
import { existe } from './arquivos.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';
import { ambienteDoTerminal, claudeDoSdk, comandoDoClaude } from './terminal/comando.ts';
import { vivo } from './terminal/pty.ts';

const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.parar();
});

const passo = (ms = 20) => new Promise((ok) => setTimeout(ok, ms));
// O prazo é o teto de um processo de verdade (o `python3` do pseudoterminal subir e o programa responder): cresce com a
// carga da máquina (`comFolga`).
async function ate(fn: () => boolean, oQue: string | (() => string), ms = comFolga(8000)): Promise<void> {
  const fim = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > fim) throw new Error(`não aconteceu no prazo: ${typeof oQue === 'string' ? oQue : oQue()}`);
    await passo();
  }
}
const rodar: Rodar = async (cmd, args, o) => {
  if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
  return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
};

type Base = { base: string; contaA: string; contaB: string; claude: string; rodou: string };

async function preparar(): Promise<Base> {
  const base = await pastaTemp();
  const contaA = path.join(base, 'conta-a');
  const contaB = path.join(base, 'conta-b');
  const isessions = path.join(base, 'iSessions');
  for (const p of [path.join(base, '.claude', 'projects'), path.join(contaA, 'projects'), path.join(contaB, 'projects'), isessions]) await fs.mkdir(p, { recursive: true });
  await fs.writeFile(path.join(isessions, 'accounts.json'), JSON.stringify([{ id: 'A1', name: 'Pessoal', source: { local: { configDir: contaA } } }, { id: 'B2', name: 'Trabalho', source: { local: { configDir: contaB } } }]));
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const raiz = await fs.realpath(repo.raiz);
  const fora = sessaoSintetica({ cwd: raiz, branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 90 * 60_000).toISOString() });
  await escreverSessao(contaA, { id: fora.id, mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('rode os testes', { origem: 'terminal' }), fora.assistente({ texto: 'Passaram.' })] });
  // O "claude" de mentira: diz com que argumentos, pasta e ambiente foi chamado, deixa uma marca e vira um `cat`.
  const claude = path.join(base, 'claude-de-mentira');
  const rodou = path.join(base, 'claude-rodou');
  await fs.writeFile(
    claude,
    ['#!/bin/sh', `echo rodou >> '${rodou}'`, 'echo "args: $*"', 'echo "pasta: $(pwd)"', 'echo "conta: ${CLAUDE_CONFIG_DIR:-nenhuma}"', 'echo "chave: ${ANTHROPIC_API_KEY:-nenhuma}"', 'echo "token: ${CLAUDE_CODE_OAUTH_TOKEN:+definido}"','echo "term: $TERM"', 'echo "pid: $$"', 'exec cat', ''].join('\n'),
    { mode: 0o755 },
  );
  return { base, contaA, contaB, claude, rodou };
}

async function subir(b: Base, o: { simular?: boolean; env?: Record<string, string> } = {}) {
  const sdk = sdkFalso();
  const cfg = lerConfig({ QUADRO_SIMULAR: o.simular ? '1' : '', QUADRO_ISESSIONS: path.join(b.base, 'iSessions'), QUADRO_DADOS: path.join(b.base, 'dados'), QUADRO_OCIOSA_MIN: '0', QUADRO_CLAUDE: b.claude }, b.base);
  const app = await criarApp(cfg, { rodar, home: b.base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH, ANTHROPIC_API_KEY: 'x', CLAUDE_CONFIG_DIR: '/do-servidor', ...o.env }, prazosDoTerminal: { pedidoMs: 400, termMs: 800, matarMs: 3000 } });
  apps.push(app);
  await app.ciclo();
  /** Tudo o que o terminal do assunto escreveu até agora. */
  const telas = new Map<string, string>();
  const ler = (id: string) => {
    telas.set(id, '');
    const a = app.terminal.assinar(id, null, (x) => x.tipo === 'saida' && telas.set(id, telas.get(id)! + x.pedaco.dados.toString('utf8')));
    telas.set(id, Buffer.concat(a!.pendentes.map((p) => p.dados)).toString('utf8') + telas.get(id)!);
    const tela = () => telas.get(id)!;
    return { tela, tem: (trecho: string | RegExp) => ate(() => (typeof trecho === 'string' ? tela().includes(trecho) : trecho.test(tela())), () => `a tela ter ${String(trecho)} (tem ${JSON.stringify(tela().slice(-200))})`) };
  };
  return { app, sdk, ler };
}

/** Um assunto criado pelo quadro na conta Trabalho, com o primeiro turno encerrado e a transcrição gravada. */
async function comAssunto(s: Awaited<ReturnType<typeof subir>>, b: Base, objetivo = 'Arrumar o login') {
  const r = await s.app.criarAssunto({ objetivo, repo: 'acme/loja', contaId: 'B2' });
  const id = r.assuntoId!;
  const c = s.sdk.consultas.at(-1)!;
  c.emitir(inicio('claude-haiku-5-5'));
  c.emitir(assistente([{ type: 'text', text: 'Vou olhar.' }]));
  c.emitir(resultado());
  await passo();
  const t = sessaoSintetica({ id, cwd: c.opcoes.cwd, branch: 'assunto/x', entrypoint: 'sdk-ts', inicio: new Date(Date.now() - 20 * 60_000).toISOString() });
  await escreverSessao(b.contaB, { id, mtime: new Date(Date.now() - 10 * 60_000), linhas: [t.usuario(objetivo, { origem: 'sdk' }), t.assistente({ texto: 'Vou olhar.' })] });
  await s.app.ciclo();
  return { id, c };
}

const TAMANHO = { cols: 100, rows: 30 };

test('abrir o terminal encerra antes a sessão do SDK e roda `claude --resume` na conta, na pasta e no modelo do assunto; com ele vivo, ninguém mais conduz', async () => {
  const b = await preparar();
  const s = await subir(b);
  const { id, c } = await comAssunto(s, b);
  expect((await s.app.detalhe(id))!.sessao).toMatchObject({ viva: true, terminal: null });

  expect(await s.app.terminal.abrir(id, TAMANHO)).toMatchObject({ ok: true, simulado: false });
  expect(c.encerrada).toBe(true);
  expect((await s.app.detalhe(id))!.sessao).toMatchObject({ viva: false, terminal: { vivo: true, simulado: false } });
  const { tela, tem } = s.ler(id);
  await tem(/pid: \d+/);
  expect(tela()).toContain(`args: --resume ${id} --model claude-haiku-5-5 --permission-mode default\r\n`);
  expect(tela()).toContain(`pasta: ${c.opcoes.cwd}\r\n`);
  // A mesma conta, e nenhuma variável de credencial do ambiente do servidor.
  expect(tela()).toContain(`conta: ${b.contaB}\r\n`);
  expect(tela()).toContain('chave: nenhuma');
  expect(tela()).toContain('token: \r\n');
  expect(tela()).toContain('term: xterm-256color');
  s.app.terminal.entrada(id, 'olá\r');
  await tem(/olá\r\nolá/);
  // Abrir de novo não abre um segundo: reconecta no mesmo.
  expect(await s.app.terminal.abrir(id, TAMANHO)).toMatchObject({ ok: true, mensagem: expect.stringMatching(/já está aberto/) });
  expect((await fs.readFile(b.rodou, 'utf8')).trim().split('\n')).toHaveLength(1);

  // Com o terminal aberto, é ele que conduz: mensagem, troca de conta, filha e "Abrir no terminal" são recusados, com o
  // motivo.
  const motivo = { ok: false, mensagem: expect.stringMatching(/terminal deste assunto está aberto/) };
  expect(await s.app.enviarMensagem(id, 'continue')).toMatchObject(motivo);
  expect(await s.app.trocarConta(id, 'A1')).toMatchObject(motivo);
  expect(await s.app.criarFilha(id, { mensagem: 'investigue', escreve: false })).toMatchObject(motivo);
  expect(await s.app.abrirNoTerminal(id)).toMatchObject(motivo);
  expect(s.sdk.consultas).toHaveLength(1);
  // "Fechar assunto": o terminal vivo segura o worktree, como a sessão viva.
  const plano = await s.app.simularFechar(id);
  expect(plano.sessoesVivas).toEqual([{ id, titulo: expect.any(String), emTurno: false }]);
  expect(plano.itens.find((x) => x.tipo === 'worktree')).toMatchObject({ acao: 'manter', motivo: expect.stringMatching(/terminal do cartão está aberto/) });

  // "Voltar ao fio" encerra o programa; a próxima mensagem retoma pelo SDK, a partir da transcrição.
  const pid = Number(/pid: (\d+)/.exec(tela())![1]);
  expect(vivo(pid)).toBe(true);
  expect(await s.app.terminal.encerrar(id)).toMatchObject({ ok: true, mensagem: expect.stringMatching(/encerrado/) });
  expect(vivo(pid)).toBe(false);
  expect((await s.app.detalhe(id))!.sessao).toMatchObject({ viva: false, terminal: null });
  expect(() => s.app.terminal.entrada(id, 'x')).toThrow(/não está aberto/);
  expect(await s.app.enviarMensagem(id, 'continue')).toMatchObject({ ok: true });
  expect(s.sdk.consultas).toHaveLength(2);
  expect(s.sdk.consultas[1]!.opcoes).toMatchObject({ resume: id, cwd: c.opcoes.cwd });
  expect(s.sdk.consultas[1]!.enviadas).toEqual(['continue']);
});

test('no meio de um turno o terminal não abre e a sessão continua; SDK que não sai também não deixa abrir', async () => {
  const b = await preparar();
  const s = await subir(b);
  const { id, c } = await comAssunto(s, b);
  await s.app.enviarMensagem(id, 'trabalhe');
  expect(await s.app.terminal.abrir(id, TAMANHO)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/meio de um turno/) });
  expect(c.encerrada).toBe(false);
  c.emitir(resultado());
  await passo();
  c.sairAoEncerrar = false;
  expect(await s.app.terminal.abrir(id, TAMANHO)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/não saiu/) });
  expect((await s.app.detalhe(id))!.sessao!.terminal).toBeNull();
  expect(await existe(b.rodou)).toBe(false);
  expect(() => s.app.terminal.tamanho(id, 80, 24)).toThrow(/não está aberto/);
  await expect(s.app.terminal.abrir(id, { cols: 0, rows: 24 })).rejects.toThrow(/cols/);
});

test('terminal e mensagem pedidos ao mesmo tempo entram na trava do assunto: nunca há dois conduzindo', async () => {
  const b = await preparar();
  const s = await subir(b);
  const { id, c } = await comAssunto(s, b);
  // O SDK demora a sair: a mensagem que chega nesse meio espera a vez e é recusada, sem abrir outra sessão.
  c.atrasoAoEncerrar = 150;
  const [terminal, mensagem] = await Promise.all([s.app.terminal.abrir(id, TAMANHO), s.app.enviarMensagem(id, 'continue')]);
  expect(terminal).toMatchObject({ ok: true });
  expect(mensagem).toMatchObject({ ok: false, mensagem: expect.stringMatching(/terminal/) });
  expect(s.sdk.consultas).toHaveLength(1);
  expect(c.enviadas).toEqual(['Arrumar o login']);
  await s.app.terminal.encerrar(id);
  // Na ordem contrária a mensagem abre o turno, e o terminal é que é recusado.
  const [mensagem2, terminal2] = await Promise.all([s.app.enviarMensagem(id, 'continue'), s.app.terminal.abrir(id, TAMANHO)]);
  expect(mensagem2).toMatchObject({ ok: true });
  expect(terminal2).toMatchObject({ ok: false, mensagem: expect.stringMatching(/meio de um turno/) });
  expect((await s.app.detalhe(id))!.sessao).toMatchObject({ viva: true, terminal: null });
});

test('no máximo 4 terminais vivos por servidor: o quinto é recusado antes de mexer na sessão dele, e parar o servidor encerra todos', async () => {
  const b = await preparar();
  const s = await subir(b);
  const assuntos = [];
  for (const nome of ['um', 'dois', 'três', 'quatro', 'cinco']) assuntos.push(await comAssunto(s, b, `Assunto ${nome}`));
  for (const a of assuntos.slice(0, 4)) expect(await s.app.terminal.abrir(a.id, TAMANHO)).toMatchObject({ ok: true });
  const quinto = assuntos[4]!;
  expect(await s.app.terminal.abrir(quinto.id, TAMANHO)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/4 terminais abertos neste servidor/) });
  expect(quinto.c.encerrada).toBe(false);
  expect((await s.app.detalhe(quinto.id))!.sessao).toMatchObject({ viva: true, terminal: null });
  const pids: number[] = [];
  for (const a of assuntos.slice(0, 4)) {
    const { tela, tem } = s.ler(a.id);
    await tem(/pid: \d+/);
    pids.push(Number(/pid: (\d+)/.exec(tela())![1]));
  }
  expect(pids.every(vivo)).toBe(true);
  await s.app.parar();
  expect(pids.some(vivo)).toBe(false);
});

test('em modo simular o claude nunca é aberto: o terminal roda o programa inofensivo, que repete o que se digita e reage ao tamanho', async () => {
  const b = await preparar();
  const primeiro = await subir(b);
  const { id } = await comAssunto(primeiro, b);
  await primeiro.app.parar();
  apps.length = 0;

  const s = await subir(b, { simular: true });
  expect(await s.app.terminal.abrir(id, TAMANHO)).toMatchObject({ ok: true, simulado: true, mensagem: expect.stringMatching(/simulado/) });
  expect((await s.app.detalhe(id))!.sessao!.terminal).toMatchObject({ vivo: true, simulado: true });
  const { tela, tem } = s.ler(id);
  await tem('Terminal simulado do Quadro');
  expect(tela()).toContain('Tamanho: 100 x 30');
  s.app.terminal.entrada(id, 'rm -rf tudo\r');
  await tem('eco: rm -rf tudo');
  s.app.terminal.tamanho(id, 120, 40);
  await tem('[tamanho 120 x 40]');
  expect(await existe(b.rodou)).toBe(false);
  expect(s.sdk.consultas).toHaveLength(0);
  // Com o terminal simulado vivo, o fio também não manda mensagem (nem de mentira).
  expect(await s.app.enviarMensagem(id, 'continue')).toMatchObject({ ok: false, mensagem: expect.stringMatching(/terminal/) });

  // O programa sai sozinho: o painel fica sabendo que acabou, o fio volta a valer e "voltar ao fio" limpa o registro.
  s.app.terminal.entrada(id, 'sair\r');
  await ate(() => tela().includes('Fim do terminal simulado'), 'o programa sair');
  let terminal = (await s.app.detalhe(id))!.sessao!.terminal;
  for (let n = 0; n < 400 && terminal?.vivo; n += 1) {
    await passo();
    terminal = (await s.app.detalhe(id))!.sessao!.terminal;
  }
  expect(terminal).toMatchObject({ vivo: false, simulado: true, codigo: 0 });
  expect(await s.app.enviarMensagem(id, 'continue')).toMatchObject({ ok: true, simulado: true });
  expect(await s.app.terminal.encerrar(id)).toMatchObject({ ok: true, mensagem: 'De volta ao fio.' });
  expect((await s.app.detalhe(id))!.sessao!.terminal).toBeNull();
});

test('o que passa pelo terminal não vai para arquivo nem para o log: só a memória guarda o fim recente', async () => {
  const b = await preparar();
  const s = await subir(b);
  const { id } = await comAssunto(s, b);
  const espiao = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
  await s.app.terminal.abrir(id, TAMANHO);
  const segredo = `conversa-privada-${randomUUID()}`;
  const { tem } = s.ler(id);
  await tem(/pid: \d+/);
  s.app.terminal.entrada(id, `${segredo}\r`);
  await tem(new RegExp(`${segredo}\\r\\n${segredo}`));
  await s.app.terminal.encerrar(id);
  await s.app.parar();
  apps.length = 0;
  let arquivos = 0;
  async function varrer(pasta: string): Promise<void> {
    for (const e of await fs.readdir(pasta, { withFileTypes: true })) {
      const caminho = path.join(pasta, e.name);
      if (e.isDirectory()) await varrer(caminho);
      else if (e.isFile()) {
        arquivos += 1;
        expect((await fs.readFile(caminho, 'utf8')).includes(segredo), caminho).toBe(false);
      }
    }
  }
  await varrer(b.base);
  expect(arquivos).toBeGreaterThan(5);
  for (const e of espiao) expect(JSON.stringify(e.mock.calls)).not.toContain(segredo);
  vi.restoreAllMocks();
  // O registro de ações diz que o terminal abriu e fechou, sem conteúdo.
  const log = await fs.readFile(path.join(b.base, 'dados', 'acoes.log'), 'utf8');
  expect(log).toContain('terminal-abrir');
  expect(log).toContain('terminal-encerrar');
});

test('o comando do terminal: resume, modelo, modo de permissão e a filha de leitura sem as ferramentas de escrita', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  expect(comandoDoClaude({ claude: 'claude', sessionId: id })).toEqual({ comando: 'claude', args: ['--resume', id, '--permission-mode', 'default'] });
  expect(comandoDoClaude({ claude: '/opt/claude', sessionId: id, modelo: 'opus', modo: 'plan' })).toEqual({ comando: '/opt/claude', args: ['--resume', id, '--model', 'opus', '--permission-mode', 'plan'] });
  // A filha de leitura roda na pasta do pai: sem escrita e sem "aceitar edições", também no terminal.
  expect(comandoDoClaude({ claude: 'claude', sessionId: id, modo: 'acceptEdits', leitura: true }).args).toEqual(['--resume', id, '--permission-mode', 'default', '--disallowedTools', 'Write,Edit,MultiEdit,NotebookEdit']);
  // Só os três modos do Quadro: `bypassPermissions` nunca chega ao comando.
  expect(comandoDoClaude({ claude: 'claude', sessionId: id, modo: 'bypassPermissions' as never }).args).toContain('default');
  // O automático não vai ao terminal: a guarda do Quadro é um gancho do SDK, e lá a pessoa liga o automático à vista.
  expect(comandoDoClaude({ claude: 'claude', sessionId: id, modo: 'auto' }).args).toEqual(['--resume', id, '--permission-mode', 'default']);
  expect(comandoDoClaude({ claude: 'claude', sessionId: id, modo: 'dontAsk' as never }).args).toContain('default');
  expect(() => comandoDoClaude({ claude: 'claude', sessionId: 'não é uuid' })).toThrow(/UUID/);
  expect(() => comandoDoClaude({ claude: 'claude', sessionId: id, modelo: 'x; rm -rf /' })).toThrow(/modelo/);
  // Sem conta (a pasta do app), a variável não existe; com conta, é a pasta dela. Credencial do servidor nunca passa.
  const base = { PATH: '/bin', ANTHROPIC_API_KEY: 'k', CLAUDE_CONFIG_DIR: '/do-servidor', CLAUDE_CODE_OAUTH_TOKEN: 't' };
  expect(ambienteDoTerminal(base, null)).toEqual({ PATH: '/bin', TERM: 'xterm-256color', COLORTERM: 'truecolor' });
  expect(ambienteDoTerminal(base, { id: 'b', pasta: '/contas/b' })).toEqual({ PATH: '/bin', CLAUDE_CONFIG_DIR: '/contas/b', TERM: 'xterm-256color', COLORTERM: 'truecolor' });
});

test('sem claude da pessoa na máquina, o terminal tem o binário que vem no pacote do SDK', () => {
  // A busca do `claude` da pessoa (QUADRO_CLAUDE, ~/.local/bin, PATH) é a de acoes/binario.ts, com os testes dela.
  const doSdk = claudeDoSdk();
  expect(doSdk === null || (path.isAbsolute(doSdk) && path.basename(doSdk) === 'claude' && doSdk.includes('claude-agent-sdk-'))).toBe(true);
});
