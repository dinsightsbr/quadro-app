// "Rodar no terminal" na aplicação: o terminal de comandos do assunto é um shell na pasta dele, com o comando escrito e
// sem Enter. Ele não conduz a conversa (a sessão do SDK continua viva e o fio manda mensagem), conta como processo
// dentro do worktree em "Fechar assunto" e não deixa o texto do comando em arquivo nenhum. O shell é o `/bin/sh` de
// verdade num repositório git temporário, com comandos inofensivos; o SDK é o de mentira.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { confiarEm, escreverSessao, esperarAte, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso } from '../testes/sdkFalso.ts';
import { ErroApp, criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';

const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.parar();
});

const rodar: Rodar = async (cmd, args, o) => {
  if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
  return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
};
const TAMANHO = { cols: 200, rows: 30 };

async function subir(o: { simular?: boolean } = {}) {
  const base = await pastaTemp();
  const contaA = path.join(base, 'conta-a');
  const isessions = path.join(base, 'iSessions');
  for (const p of [path.join(base, '.claude', 'projects'), path.join(contaA, 'projects'), isessions]) await fs.mkdir(p, { recursive: true });
  await fs.writeFile(path.join(isessions, 'accounts.json'), JSON.stringify([{ id: 'A1', name: 'Pessoal', source: { local: { configDir: contaA } } }]));
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const raiz = await fs.realpath(repo.raiz);
  // Uma conversa aberta por fora do Quadro, na pasta do repositório.
  const fora = sessaoSintetica({ cwd: raiz, branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 90 * 60_000).toISOString() });
  await escreverSessao(contaA, { id: fora.id, mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('rode os testes', { origem: 'terminal' }), fora.assistente({ texto: 'Rode `npm test`.' })] });
  const sdk = sdkFalso();
  const cfg = lerConfig({ QUADRO_SIMULAR: o.simular ? '1' : '', QUADRO_ISESSIONS: isessions, QUADRO_DADOS: path.join(base, 'dados'), QUADRO_OCIOSA_MIN: '0' }, base);
  const app = await criarApp(cfg, {
    rodar,
    home: base,
    abrirConsulta: sdk.abrir,
    // O shell da pessoa, nos testes, é o `/bin/sh`; as variáveis de credencial e do Quadro não podem chegar a ele.
    env: { PATH: process.env.PATH, SHELL: '/bin/sh', HOME: base, PS1: 'pronto> ', ANTHROPIC_API_KEY: 'nao-herda', QUADRO_DADOS: '/nao/herda' },
    prazosDoTerminal: { pedidoMs: 300, termMs: 800, matarMs: 3000 },
    escritaDoComando: { quietoMs: 150, maxMs: 4000 },
  });
  apps.push(app);
  await app.ciclo();
  const tela = (id: string) => {
    const pedacos: string[] = [];
    const a = app.comandos.assinar(id, null, (x) => x.tipo === 'saida' && pedacos.push(x.pedaco.dados.toString('utf8')))!;
    return () => [...a.pendentes.map((p) => p.dados.toString('utf8')), ...pedacos].join('');
  };
  return { app, sdk, base, contaA, raiz, fora: fora.id, tela };
}

/** Um assunto criado pelo Quadro, com o primeiro turno encerrado e a transcrição gravada: a sessão do SDK fica viva. */
async function comAssunto(s: Awaited<ReturnType<typeof subir>>) {
  const r = await s.app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'A1' });
  const id = r.assuntoId!;
  const c = s.sdk.consultas.at(-1)!;
  c.emitir(inicio('claude-haiku-5-5'));
  c.emitir(assistente([{ type: 'text', text: 'Rode isto no terminal.' }]));
  c.emitir(resultado());
  await new Promise((ok) => setTimeout(ok, 20));
  const t = sessaoSintetica({ id, cwd: c.opcoes.cwd, branch: 'assunto/x', entrypoint: 'sdk-ts', inicio: new Date(Date.now() - 20 * 60_000).toISOString() });
  await escreverSessao(s.contaA, { id, mtime: new Date(Date.now() - 10 * 60_000), linhas: [t.usuario('Arrumar o login', { origem: 'sdk' }), t.assistente({ texto: 'Rode isto no terminal.' })] });
  await s.app.ciclo();
  return { id, c, pasta: c.opcoes.cwd as string };
}

test('o comando é escrito sem Enter num shell na pasta do assunto; a sessão continua viva, o fio manda mensagem e só o Enter da pessoa roda', async () => {
  const s = await subir();
  const { id, c, pasta } = await comAssunto(s);
  const avisos: string[] = [];
  s.app.aoMudar((evento, dados) => evento === 'assunto' && avisos.push((dados as { id: string }).id));

  const r = await s.app.comandos.escrever(id, 'echo $((6*7)) > conta.txt', TAMANHO);
  expect(r).toMatchObject({ ok: true, simulado: false, comando: 'echo $((6*7)) > conta.txt', mensagem: expect.stringMatching(/sem Enter\. Confira e aperte Enter/), passos: [`Abrir /bin/sh em ${pasta}`, 'Escrever, sem Enter: echo $((6*7)) > conta.txt'] });
  // Ele não conduz a conversa: a sessão do SDK não saiu, o assunto não tem "terminal do cartão" e o fio manda mensagem.
  expect(c.encerrada).toBe(false);
  const d = (await s.app.detalhe(id))!;
  expect(d.sessao).toMatchObject({ viva: true, terminal: null });
  expect(d.terminalDeComandos).toMatchObject({ vivo: true, simulado: false });
  expect(await s.app.enviarMensagem(id, 'continue')).toMatchObject({ ok: true });
  // O painel soube pelo evento do assunto (e não pelo id do terminal).
  expect(avisos).toContain(id);
  expect(avisos.some((a) => a.startsWith('comando:'))).toBe(false);

  // Escrito, e não rodado.
  const texto = s.tela(id);
  await esperarAte(() => texto().includes('conta.txt'), { descricao: 'o comando escrito na linha do shell' });
  await new Promise((ok) => setTimeout(ok, 300));
  expect(await fs.readdir(pasta)).not.toContain('conta.txt');
  // O Enter é da pessoa, e o comando roda na pasta do assunto.
  s.app.comandos.entrada(id, '\r');
  await esperarAte(async () => (await fs.readFile(path.join(pasta, 'conta.txt'), 'utf8').catch(() => '')).trim() === '42', { descricao: 'o comando rodar depois do Enter da pessoa' });
  // O shell não herda credencial nem variável do Quadro.
  s.app.comandos.entrada(id, 'env > ambiente.txt\r');
  await esperarAte(async () => (await fs.readFile(path.join(pasta, 'ambiente.txt'), 'utf8').catch(() => '')).includes('PWD='), { descricao: 'o ambiente do shell gravado' });
  expect(await fs.readFile(path.join(pasta, 'ambiente.txt'), 'utf8')).not.toMatch(/QUADRO_|ANTHROPIC_|CLAUDE/);

  // "Fechar assunto": o shell é um processo dentro do worktree. Com a sessão do SDK já encerrada, é ele quem o segura.
  expect(await s.app.encerrarSessao(id)).toMatchObject({ ok: true });
  // (Sem os arquivos que os comandos criaram: com alteração não commitada, o worktree já ficaria por isso.)
  for (const arquivo of ['conta.txt', 'ambiente.txt']) await fs.rm(path.join(pasta, arquivo));
  expect((await s.app.detalhe(id))!.terminalDeComandos).toMatchObject({ vivo: true });
  const plano = await s.app.simularFechar(id);
  expect(plano.sessoesVivas).toEqual([{ id, titulo: expect.any(String), emTurno: false, comandos: true }]);
  expect(JSON.stringify(plano.itens)).toContain('o terminal de comandos está aberto');

  expect(await s.app.comandos.encerrar(id)).toMatchObject({ ok: true, simulado: false });
  expect((await s.app.detalhe(id))!.terminalDeComandos).toBeNull();
  expect(() => s.app.comandos.entrada(id, 'x')).toThrow(/não está aberto/);
  expect(JSON.stringify((await s.app.simularFechar(id)).itens)).not.toContain('terminal de comandos');

  // O registro leva só o tamanho do comando; o texto dele e o que a pessoa digitou não vão para arquivo nenhum.
  const log = await fs.readFile(path.join(s.base, 'dados', 'acoes.log'), 'utf8');
  expect(log).toContain('"acao":"comando-terminal"');
  expect(log).toContain('"caracteres":25');
  expect(log).toContain('"acao":"comando-terminal-encerrar"');
  expect(log).not.toMatch(/conta\.txt|ambiente\.txt/);
});

test('o que não é uma linha de comando, o assunto arquivado, o que não existe e o tamanho inválido são recusados sem abrir nada', async () => {
  const s = await subir();
  // A conversa aberta por fora do Quadro também tem terminal de comandos: é só um shell na pasta dela.
  for (const ruim of ['', 'cd app\nnpm test', 'npm test\r', 'npm\ttest', 'echo \u001b[2J', 'echo ‮oculto']) {
    expect(await s.app.comandos.escrever(s.fora, ruim, TAMANHO), JSON.stringify(ruim)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/^Nada foi escrito no terminal/) });
  }
  await expect(s.app.comandos.escrever('nao-existe', 'npm test', TAMANHO)).rejects.toMatchObject({ status: 404 });
  await expect(s.app.comandos.escrever(s.fora, 'npm test', { cols: 0, rows: 30 })).rejects.toBeInstanceOf(ErroApp);
  expect(() => s.app.comandos.tamanho(s.fora, 80, 24)).toThrow(/não está aberto/);
  expect((await s.app.detalhe(s.fora))!.terminalDeComandos).toBeNull();

  const r = await s.app.comandos.escrever(s.fora, 'echo ola', TAMANHO);
  expect(r).toMatchObject({ ok: true, passos: [`Abrir /bin/sh em ${s.raiz}`, 'Escrever, sem Enter: echo ola'] });
  expect((await s.app.detalhe(s.fora))!.terminalDeComandos).toMatchObject({ vivo: true });
  s.app.comandos.tamanho(s.fora, 120, 40);
  expect(await s.app.comandos.encerrar(s.fora)).toMatchObject({ ok: true });
});

test('em QUADRO_SIMULAR=1 nada roda: o terminal é o programa inofensivo, numa pasta temporária, que só repete o que se digita', async () => {
  const s = await subir({ simular: true });
  const r = await s.app.comandos.escrever(s.fora, 'rm -rf pasta-que-nao-some', TAMANHO);
  expect(r).toMatchObject({ ok: true, simulado: true, mensagem: expect.stringMatching(/simulado.*Nada roda/), passos: ['Rodar o programa inofensivo do repositório no lugar do shell', 'Escrever, sem Enter: rm -rf pasta-que-nao-some'] });
  expect((await s.app.detalhe(s.fora))!.terminalDeComandos).toMatchObject({ vivo: true, simulado: true });
  const texto = s.tela(s.fora);
  await esperarAte(() => texto().includes('rm -rf pasta-que-nao-some'), { descricao: 'o comando escrito no terminal simulado' });
  // O Enter só faz o programa repetir a linha.
  s.app.comandos.entrada(s.fora, '\r');
  await esperarAte(() => texto().includes('eco: rm -rf pasta-que-nao-some'), { descricao: 'o eco da linha' });
  expect(await s.app.comandos.encerrar(s.fora)).toMatchObject({ ok: true, simulado: true });
});
