// O limite da conta na sessão, de ponta a ponta na aplicação: o evento oficial gravado no uso.jsonl, o turno cortado
// que vira "Sem limite na <conta> até HH:MM", a espera, a troca a um clique (a de sempre, sem mandar mensagem) e a
// trava por pasta. O SDK é de mentira (testes/sdkFalso.ts), o `ps` e o `lsof` também; o git roda de verdade num
// repositório temporário.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { horaDoLimite, MENSAGEM_CONTINUAR } from '../compartilhado/limiteDaConta.ts';
import { confiarEm, escreverSessao, esperarAte, pastaTemp, repoGit, sessaoSintetica, UUID_C } from '../testes/apoio.ts';
import { assistente, eventoDeLimiteSdk, inicio, resultado, sdkFalso, turnoCortadoPeloLimite } from '../testes/sdkFalso.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';

const apps: App[] = [];
/** O `ps` de mentira (linhas `pid comando`; null faz falhar) e a pasta de cada pid para o `lsof` (sem a pasta, ele não responde por ele). */
let ps: string | null = '';
let pastas = new Map<number, string>();
afterEach(async () => {
  ps = '';
  pastas = new Map();
  for (const app of apps.splice(0)) await app.parar();
});

const rodar: Rodar = async (cmd, args, o) => {
  if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
  if (cmd === 'ps') return ps === null ? { codigo: 1, saida: '', erro: 'ps falhou' } : { codigo: 0, saida: ps, erro: '' };
  if (cmd === 'lsof') return { codigo: 0, saida: [...pastas].map(([pid, pasta]) => `p${pid}\nfcwd\nn${pasta}\n`).join(''), erro: '' };
  return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
};

/** Daqui a `min` minutos, em segundos inteiros (o evento de limite leva a hora em segundos). */
const daqui = (min: number) => new Date(Math.round((Date.now() + min * 60_000) / 1000) * 1000).toISOString();

type Base = { base: string; contaA: string; contaB: string; raiz: string; dados: string };

/** Duas contas (Pessoal e Trabalho) com o uso lido do iSessions de mentira, e um repositório git que o Quadro conhece. */
async function preparar(uso: { pessoal?: number; trabalho?: number } = {}): Promise<Base> {
  const base = await pastaTemp();
  const contaA = path.join(base, 'conta-a');
  const contaB = path.join(base, 'conta-b');
  const isessions = path.join(base, 'iSessions');
  for (const p of [path.join(base, '.claude', 'projects'), path.join(contaA, 'projects'), path.join(contaB, 'projects'), isessions]) await fs.mkdir(p, { recursive: true });
  await fs.writeFile(
    path.join(isessions, 'accounts.json'),
    JSON.stringify([
      { id: 'A1', name: 'Pessoal', source: { local: { configDir: contaA } } },
      { id: 'B2', name: 'Trabalho', source: { local: { configDir: contaB } } },
    ]),
  );
  const amostra = (id: string, h5: number) => JSON.stringify({ accountId: id, fetchedAt: daqui(-3), windows: [{ id: '5h', utilization: h5, resetsAt: daqui(120) }, { id: '7d', utilization: 30, resetsAt: daqui(3000) }] });
  await fs.writeFile(path.join(isessions, 'history.jsonl'), `${amostra('A1', uso.pessoal ?? 20)}\n${amostra('B2', uso.trabalho ?? 40)}\n`);
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const raiz = await fs.realpath(repo.raiz);
  const fora = sessaoSintetica({ cwd: raiz, branch: 'main', entrypoint: 'cli', inicio: daqui(-90) });
  await escreverSessao(contaA, { id: fora.id, mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('rode os testes', { origem: 'terminal' }), fora.assistente({ texto: 'Passaram.' })] });
  return { base, contaA, contaB, raiz, dados: path.join(base, 'dados') };
}

/** Sobe o Quadro e cria um assunto na conta Trabalho, com o primeiro turno encerrado e a transcrição gravada. */
async function comAssunto(b: Base, o: { simular?: boolean } = {}) {
  const sdk = sdkFalso();
  const cfg = lerConfig({ QUADRO_SIMULAR: o.simular ? '1' : '', QUADRO_ISESSIONS: path.join(b.base, 'iSessions'), QUADRO_DADOS: b.dados, QUADRO_OCIOSA_MIN: '0' }, b.base);
  const app = await criarApp(cfg, { rodar, home: b.base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH } });
  apps.push(app);
  await app.ciclo();
  const cartao = (id: string) => app.quadro({ headless: true, dias: null }).assuntos.find((a) => a.id === id);
  const r = await app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2' });
  const id = r.assuntoId!;
  const c = sdk.consultas[0]!;
  c.emitir(inicio('claude-haiku-5-5'));
  c.emitir(assistente([{ type: 'text', text: 'Vou olhar.' }]));
  c.emitir(resultado());
  await esperarAte(() => cartao(id)?.estado === 'aguardando-mensagem', { descricao: 'o primeiro turno acabar' });
  const s = sessaoSintetica({ id, cwd: c.opcoes.cwd, branch: 'assunto/x', entrypoint: 'sdk-ts', inicio: daqui(-20) });
  await escreverSessao(b.contaB, { id, mtime: new Date(Date.now() - 10 * 60_000), linhas: [s.usuario('Arrumar o login', { origem: 'sdk' }), s.assistente({ texto: 'Vou olhar.' })] });
  await app.ciclo();
  return { app, sdk, cartao, id, c, cwd: c.opcoes.cwd };
}

/** Um turno que o limite da janela de 5 h corta, com a hora de zerar. */
async function cortar(s: Awaited<ReturnType<typeof comAssunto>>, zeraEm: string, texto = 'continue a migração'): Promise<void> {
  expect(await s.app.enviarMensagem(s.id, texto)).toMatchObject({ ok: true });
  const c = s.sdk.consultas.at(-1)!;
  c.emitir(eventoDeLimiteSdk('rejected', { tipo: 'five_hour', zeraEm, janelas: { h5: 1, h5ZeraEm: zeraEm, semana: 0.31, semanaZeraEm: daqui(3000) } }));
  for (const m of turnoCortadoPeloLimite()) c.emitir(m);
  await esperarAte(() => s.cartao(s.id)?.limite !== undefined, { descricao: 'o cartão saber do turno cortado pelo limite' });
}

test('o turno cortado pelo limite: "Sem limite na conta Trabalho até HH:MM", sem sugerir outra conta; o evento fica no uso.jsonl', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  const zera = daqui(90);
  const hora = horaDoLimite(zera, Date.now());
  await cortar(s, zera);
  const a = s.cartao(s.id)!;
  expect(a).toMatchObject({
    estado: 'esperando',
    precisa: [{ tipo: 'limite', texto: `sem limite na conta Trabalho até ${hora}` }],
    limite: { fase: 'cortado', contaId: 'B2', conta: 'Trabalho', janela: '5h', ate: zera, esperando: false },
  });
  // O fio não diz "erro": diz o limite, a hora e o que fazer.
  const fio = (await s.app.fio(s.id, {}))!;
  expect(fio.eventos.at(-1)).toMatchObject({ k: 'r', ok: false, txt: expect.stringContaining(`zera às ${hora}`) });
  // O evento oficial ficou no uso.jsonl, com o id da conta.
  await esperarAte(async () => (await fs.readFile(path.join(b.dados, 'uso.jsonl'), 'utf8').catch(() => '')).includes('"B2"'), { descricao: 'a amostra entrar no uso.jsonl' });
  const linhas = (await fs.readFile(path.join(b.dados, 'uso.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as { accountId: string; windows: { id: string; utilization: number }[] });
  expect(linhas.at(-1)).toMatchObject({ accountId: 'B2', windows: [{ id: '5h', utilization: 100 }, { id: '7d', utilization: 31 }] });
  // Nada foi enviado nem trocado sozinho.
  expect(s.sdk.consultas).toHaveLength(1);
  expect(s.c.enviadas).toEqual(['Arrumar o login', 'continue a migração']);
  expect((await s.app.detalhe(s.id))!.assunto.contaId).toBe('B2');
});

test('"Esperar até": só registra a espera (o cartão sai de "Precisa de você"), e desfazer volta', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  const zera = daqui(90);
  const hora = horaDoLimite(zera, Date.now());
  await cortar(s, zera);
  const r = await s.app.esperarLimite(s.id, true);
  expect(r).toMatchObject({ ok: true, simulado: false });
  expect(r.mensagem).toContain(`Esperando o limite da conta Trabalho voltar às ${hora}`);
  const a = s.cartao(s.id)!;
  expect(a).toMatchObject({ estado: 'aguardando-mensagem', agora: `Esperando o limite da conta Trabalho voltar às ${hora}`, limite: { fase: 'cortado', esperando: true } });
  expect(a.precisa ?? []).toEqual([]);
  // Nada foi enviado nem trocado por esperar.
  expect(s.c.enviadas).toHaveLength(2);
  expect(await s.app.esperarLimite(s.id, false)).toMatchObject({ ok: true });
  expect(s.cartao(s.id)).toMatchObject({ estado: 'esperando', limite: { esperando: false } });
});

test('a janela que já zerou: o assunto volta a pedir a pessoa, com ou sem a espera marcada', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  const zera = daqui(-1);
  await cortar(s, zera);
  expect(s.cartao(s.id)).toMatchObject({ estado: 'esperando', limite: { fase: 'zerou', esperando: false }, precisa: [{ tipo: 'limite', texto: `o limite da conta Trabalho voltou às ${horaDoLimite(zera, Date.now())}: dá para continuar` }] });
  expect(await s.app.esperarLimite(s.id, true)).toMatchObject({ ok: false, mensagem: expect.stringContaining('Não há o que esperar') });
});

test('a mensagem da pessoa abre um turno novo e o "sem limite" sai; sem corte, não há o que esperar', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  expect(await s.app.esperarLimite(s.id, true)).toMatchObject({ ok: false, mensagem: 'Este assunto não está parado pelo limite da conta.' });
  await cortar(s, daqui(90));
  expect(await s.app.enviarMensagem(s.id, MENSAGEM_CONTINUAR)).toMatchObject({ ok: true });
  await esperarAte(() => s.cartao(s.id)?.limite === undefined, { descricao: 'o "sem limite" sair com a mensagem da pessoa' });
  expect(s.cartao(s.id)).toMatchObject({ estado: 'trabalhando' });
  s.c.emitir(assistente([{ type: 'text', text: 'Segui.' }]));
  s.c.emitir(resultado());
  await esperarAte(() => s.cartao(s.id)?.estado === 'aguardando-mensagem', { descricao: 'o turno acabar' });
  expect(s.cartao(s.id)!.limite).toBeUndefined();
});

test('trocar de conta por clique com o turno cortado: a sessão reabre na conta escolhida e nada é enviado', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  await cortar(s, daqui(90));
  const escolhida = 'A1';
  expect(await s.app.trocarConta(s.id, escolhida)).toMatchObject({ ok: true, simulado: false });
  await s.app.ciclo();
  const depois = s.cartao(s.id)!;
  expect(depois.limite).toBeUndefined();
  expect(depois.precisa ?? []).toEqual([]);
  // A consulta nova abriu na conta Pessoal, retomando a mesma sessão, e não recebeu mensagem nenhuma: quem manda é a
  // pessoa.
  expect(s.sdk.consultas).toHaveLength(2);
  expect(s.sdk.consultas[1]!.opcoes).toMatchObject({ resume: s.id, env: { CLAUDE_CONFIG_DIR: b.contaA } });
  expect(s.sdk.consultas[1]!.enviadas).toEqual([]);
});

test('abaixo do limiar, nada: nem aviso, nem limite no cartão', async () => {
  const b = await preparar({ trabalho: 94 });
  const s = await comAssunto(b);
  expect(s.cartao(s.id)!.limite).toBeUndefined();
  await s.app.ciclo();
  expect(s.app.avisos(0).avisos.filter((x) => x.tipo === 'limite')).toEqual([]);
});

test('em simular, "Esperar até" só descreve', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  await cortar(s, daqui(90));
  await s.app.parar();
  apps.length = 0;
  const cfg = lerConfig({ QUADRO_SIMULAR: '1', QUADRO_ISESSIONS: path.join(b.base, 'iSessions'), QUADRO_DADOS: b.dados, QUADRO_OCIOSA_MIN: '0' }, b.base);
  const app = await criarApp(cfg, { rodar, home: b.base, abrirConsulta: sdkFalso().abrir, env: { PATH: process.env.PATH } });
  apps.push(app);
  await app.ciclo();
  // O corte ficou gravado: depois de reiniciar, o cartão continua dizendo "sem limite".
  expect(app.quadro({ headless: true, dias: null }).assuntos.find((a) => a.id === s.id)).toMatchObject({ estado: 'esperando', limite: { fase: 'cortado', esperando: false } });
  expect(await app.esperarLimite(s.id, true)).toMatchObject({ ok: true, simulado: true });
  expect(app.quadro({ headless: true, dias: null }).assuntos.find((a) => a.id === s.id)).toMatchObject({ limite: { esperando: false } });
});

// ---------- a trava por pasta ----------

/** A sessão do assunto encerrada, para a mensagem seguinte ter de retomá-la (é aí que os processos são conferidos). */
async function comSessaoParada(b: Base) {
  const s = await comAssunto(b);
  expect(await s.app.encerrarSessao(s.id)).toMatchObject({ ok: true });
  return s;
}

test('trava por pasta: outro claude com a pasta de trabalho no worktree do assunto recusa a retomada, com a explicação', async () => {
  const b = await preparar();
  const s = await comSessaoParada(b);
  ps = '4242 claude';
  pastas.set(4242, s.cwd);
  const r = await s.app.enviarMensagem(s.id, 'siga');
  expect(r.ok).toBe(false);
  expect(r.mensagem).toContain('O processo 4242 do Claude Code está com a pasta de trabalho na pasta deste assunto');
  expect(r.mensagem).toContain('Dois processos do Claude Code na mesma pasta se atropelam');
  expect(s.sdk.consultas).toHaveLength(1);
  // Numa subpasta do worktree, e em outra conversa, também.
  ps = `4243 claude --resume ${UUID_C}`;
  pastas = new Map([[4243, path.join(s.cwd, 'src')]]);
  expect((await s.app.enviarMensagem(s.id, 'siga')).mensagem).toContain('O processo 4243 do Claude Code está com a pasta de trabalho na pasta deste assunto');
  expect(s.sdk.consultas).toHaveLength(1);
});

test('trava por pasta: sem a pasta de um processo, "não sei" não é "livre"', async () => {
  const b = await preparar();
  const s = await comSessaoParada(b);
  ps = '4242 claude';
  const r = await s.app.enviarMensagem(s.id, 'siga');
  expect(r.ok).toBe(false);
  expect(r.mensagem).toContain('Não consegui ler a pasta de trabalho do processo 4242 do Claude Code');
  expect(r.mensagem).toContain('"não sei" não é "livre"');
  expect(s.sdk.consultas).toHaveLength(1);
});

test('trava por pasta: claude em outra pasta (o checkout principal, outro worktree) não segura a retomada', async () => {
  const b = await preparar();
  const s = await comSessaoParada(b);
  const outro = path.join(b.raiz, '.claude', 'worktrees', 'outro');
  await rodarDeVerdade('git', ['-C', b.raiz, 'worktree', 'add', '-q', '-b', 'outro', outro], {});
  ps = `4242 claude\n4243 claude --resume ${UUID_C}`;
  pastas = new Map([
    [4242, b.raiz],
    [4243, outro],
  ]);
  expect(await s.app.enviarMensagem(s.id, 'siga')).toMatchObject({ ok: true });
  expect(s.sdk.consultas).toHaveLength(2);
});

test('trava por pasta: a troca de conta também confere, e com a pasta ocupada a conta não muda', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  ps = '4242 claude';
  pastas.set(4242, s.cwd);
  const r = await s.app.trocarConta(s.id, 'A1');
  expect(r.ok).toBe(false);
  expect(r.mensagem).toContain('O processo 4242 do Claude Code está com a pasta de trabalho na pasta deste assunto');
  expect(r.mensagem).toContain('a conta não mudou');
  expect((await s.app.detalhe(s.id))!.assunto.contaId).toBe('B2');
});

test('trava por pasta: a filha de leitura roda na pasta do pai de propósito e não é barrada; ela também não barra o pai', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  const r = await s.app.criarFilha(s.id, { mensagem: 'Só leia e me diga o que acha.', escreve: false });
  expect(r).toMatchObject({ ok: true });
  const filha = r.assuntoId!;
  expect(s.sdk.consultas.at(-1)!.opcoes.cwd).toBe(s.cwd);
  // O pai parado e a filha de leitura viva, na mesma pasta: a mensagem ao pai retoma a sessão dele.
  expect(await s.app.encerrarSessao(s.id)).toMatchObject({ ok: true });
  ps = `4250 claude --resume ${s.id} --fork-session --session-id ${filha}`;
  pastas.set(4250, s.cwd);
  expect(await s.app.enviarMensagem(s.id, 'siga')).toMatchObject({ ok: true });
});
