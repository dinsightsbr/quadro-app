// "Continuar aqui" na aplicação e pela rota: a conversa aberta por fora ganha o vínculo `sdk`, é reaberta com `resume` na
// conta e na pasta em que já estava, e passa a aceitar mensagem pelo Quadro. Só com ninguém mais nela: outro programa no
// meio de um turno (`claude -p --resume`) e a transcrição gravada há menos de 2 minutos recusam, e nada é gravado (o `ps`
// que não responde está em `acoes/assumir.test.ts`: no Linux a aplicação cai no `/proc` de verdade). Depois disso, o Quadro
// não manda mensagem se alguém a retomou por fora.
// SDK e `ps` de mentira, sessões sintéticas, git de verdade num repositório temporário.

import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { confiarEm, escreverSessao, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { sdkFalso } from '../testes/sdkFalso.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { entradaAberta } from '../testes/entrada.ts';

const apps: App[] = [];
const servidores: http.Server[] = [];
/** A saída do `ps` de mentira; null: o `ps` falha. */
let ps: string | null = '';
beforeEach(() => {
  ps = '';
});
afterEach(async () => {
  for (const s of servidores.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  for (const app of apps.splice(0)) await app.parar();
});

const rodar: Rodar = async (cmd, args, o) => {
  if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
  if (cmd === 'ps') return ps === null ? { codigo: 1, saida: '', erro: 'ps falhou' } : { codigo: 0, saida: ps, erro: '' };
  // O `lsof` de mentira: todo processo pedido está numa pasta de fora dos repositórios do teste.
  if (cmd === 'lsof') return { codigo: 0, saida: `${String(args[4] ?? '').split(',').filter(Boolean).map((pid) => `p${pid}\nn/pasta/de/fora\n`).join('')}`, erro: '' };
  return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
};

const MIN = 60_000;

/** Duas contas do Quadro, a pasta do app e uma conversa de fora em cada uma. */
async function preparar(o: { paradaHaMs?: number } = {}) {
  const base = await pastaTemp();
  const trabalho = path.join(base, 'conta-trabalho');
  const pessoal = path.join(base, 'conta-pessoal');
  const app = path.join(base, '.claude');
  const isessions = path.join(base, 'iSessions');
  for (const p of [path.join(app, 'projects'), path.join(trabalho, 'projects'), path.join(pessoal, 'projects'), isessions]) await fs.mkdir(p, { recursive: true });
  await fs.writeFile(
    path.join(isessions, 'accounts.json'),
    JSON.stringify([
      { id: 'B2', name: 'Trabalho', source: { local: { configDir: trabalho } } },
      { id: 'M1', name: 'Pessoal', source: { local: { configDir: pessoal } } },
    ]),
  );
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const raiz = await fs.realpath(repo.raiz);
  const fora = async (conta: string, entrypoint: string) => {
    const s = sessaoSintetica({ cwd: raiz, branch: 'main', entrypoint, inicio: new Date(Date.now() - 90 * MIN).toISOString() });
    const arquivo = await escreverSessao(conta, { id: s.id, mtime: new Date(Date.now() - (o.paradaHaMs ?? 80 * MIN)), linhas: [s.usuario('rode os testes', { origem: 'terminal' }), s.assistente({ texto: 'Passaram.' })] });
    return { id: s.id, arquivo };
  };
  return { base, raiz, naTrabalho: await fora(trabalho, 'claude-desktop'), naPessoal: await fora(pessoal, 'claude-desktop'), noApp: await fora(app, 'claude-desktop') };
}

async function subir(base: string, extra: Record<string, string> = {}, plataforma: string = process.platform) {
  const sdk = sdkFalso();
  const cfg = lerConfig({ QUADRO_ISESSIONS: path.join(base, 'iSessions'), QUADRO_DADOS: path.join(base, 'dados'), QUADRO_OCIOSA_MIN: '0', QUADRO_WEB: path.join(base, 'web'), QUADRO_REGISTRO_APP: '0', QUADRO_CHAVES: '0', QUADRO_SOQUETE: '0', ...extra }, base, plataforma);
  const app = await criarApp(cfg, { rodar, home: base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH } });
  apps.push(app);
  await app.ciclo();
  const salvo = async (id: string) => JSON.parse(await fs.readFile(path.join(base, 'dados', 'estado.json'), 'utf8').catch(() => '{"assuntos":{}}')).assuntos[id];
  return { app, sdk, cfg, salvo };
}

function pedir(porta: number, caminho: string, corpo: unknown): Promise<{ status: number; corpo: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: porta, method: 'POST', path: caminho, headers: { 'content-type': 'application/json' } }, (res) => {
      const p: Buffer[] = [];
      res.on('data', (c: Buffer) => p.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, corpo: Buffer.concat(p).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(corpo));
  });
}

test('a conversa de fora, parada e sem processo, é assumida pela rota: vínculo gravado, sessão reaberta com resume e mensagem aceita', async () => {
  const { base, raiz, naTrabalho } = await preparar();
  const { app, sdk, cfg, salvo } = await subir(base);
  const id = naTrabalho.id;

  // Antes: só leitura, com o botão de assumir oferecido e a mensagem recusada.
  const antes = (await app.detalhe(id))!;
  expect(antes.sessao).toBeNull();
  expect(antes.acoes.assumir).toEqual({ pode: true, motivo: null });
  expect((await app.enviarMensagem(id, 'oi')).mensagem).toMatch(/"Continuar aqui"/);

  const servidor = criarServidorHttp(app, cfg, { entrada: entradaAberta });
  servidores.push(servidor);
  const { port } = await escutar(servidor, 0);
  const r = await pedir(port, `/api/assuntos/${id}/assumir`, {});
  expect(r.status).toBe(200);
  expect(JSON.parse(r.corpo)).toMatchObject({ ok: true, simulado: false });

  // O vínculo: na pasta de retomada, no modo que pergunta, na conta em que a transcrição está, sem troca automática.
  const s = await salvo(id);
  expect(s.sdk).toMatchObject({ cwd: raiz, modo: 'default', iniciada: true });
  expect(typeof s.sdk.assumida.em).toBe('string');
  expect(s.sdk.proprio).toBeUndefined();
  expect(s.contaAtual).toBe('B2');
  expect(s.notas.at(-1).txt).toMatch(/Você trouxe esta conversa para o Quadro/);
  // A sessão foi reaberta com resume, na pasta e na conta de antes; nada foi copiado para outra conta.
  expect(sdk.consultas).toHaveLength(1);
  expect(sdk.consultas[0]!.opcoes).toMatchObject({ resume: id, cwd: raiz });
  expect(sdk.consultas[0]!.opcoes.env.CLAUDE_CONFIG_DIR).toBe(path.join(base, 'conta-trabalho'));
  expect(await fs.readdir(path.join(base, 'conta-pessoal', 'projects', '-tmp-projeto'))).not.toContain(`${id}.jsonl`);

  // Depois: é uma sessão do Quadro, viva, e a mensagem da pessoa chega a ela.
  const depois = (await app.detalhe(id))!;
  expect(depois.sessao).toMatchObject({ viva: true, modo: 'default', leitura: false });
  expect(depois.acoes.assumir).toBeUndefined();
  expect(await app.enviarMensagem(id, 'continue de onde parou')).toMatchObject({ ok: true });
  expect(sdk.consultas[0]!.enviadas).toHaveLength(1);
  expect(sdk.consultas[0]!.enviadas[0]).toMatch(/continue de onde parou$/);
  // A primeira mensagem da pessoa leva na frente a instrução de registro, como em toda sessão que já existia.
  expect(sdk.consultas[0]!.enviadas[0]).toMatch(/^<system-reminder>/);
  // O fio: o que a pessoa escreveu por fora continua sendo fala dela (nunca "do Quadro"), e a nota entra depois.
  const fio = (await app.fio(id, {}))!;
  const deFora = fio.eventos.find((e) => e.k === 'u' && e.txt === 'rode os testes');
  expect(deFora).toBeDefined();
  expect(deFora).not.toHaveProperty('origem', 'quadro');
  expect(JSON.stringify(fio.eventos)).toMatch(/Você trouxe esta conversa para o Quadro/);
  // De novo (um segundo clique, outra aba): já é do Quadro, nada muda e nada abre.
  expect(await app.assumir(id)).toMatchObject({ ok: true, simulado: false, mensagem: expect.stringMatching(/já é conduzida pelo Quadro/) });
  expect(await app.continuarAqui(id, 'M1')).toMatchObject({ ok: true, mensagem: expect.stringMatching(/já é conduzida pelo Quadro/) });
  expect(sdk.consultas).toHaveLength(1);
  expect((await salvo(id)).sdk.assumida.em).toBe(s.sdk.assumida.em);
  expect((await salvo(id)).contaAtual).toBe('B2');
  const log = await fs.readFile(path.join(base, 'dados', 'acoes.log'), 'utf8');
  expect(log).toMatch(/"acao":"assumir".*"resultado":"feito"/);
  // "Passar" de máquina continua fora: a pasta e a branch não são do Quadro.
  expect(await app.passagem.local.descrever(id)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/assumida pelo Quadro/) });
});

test('recusa, sem gravar nada: outro programa no meio de um turno e a transcrição gravada há menos de 2 minutos', async () => {
  const { base, naTrabalho } = await preparar();
  const { app, sdk, salvo } = await subir(base);
  const id = naTrabalho.id;

  // Outro programa está num turno: `claude -p --resume <id>`.
  ps = `4242 claude -p --resume ${id}\n`;
  const noTurno = await app.assumir(id);
  expect(noTurno).toMatchObject({ ok: false });
  expect(noTurno.mensagem).toMatch(/processo 4242 do Claude Code está com esta conversa aberta \(sem tela: outro programa/);

  // O turno acabou há 30 s: a transcrição ainda não está parada há 2 minutos.
  ps = '';
  const agora = new Date(Date.now() - 30_000);
  await fs.utimes(naTrabalho.arquivo, agora, agora);
  const recente = await app.assumir(id);
  expect(recente).toMatchObject({ ok: false });
  expect(recente.mensagem).toMatch(/gravada há menos de 2 minutos/);

  expect((await salvo(id))?.sdk).toBeUndefined();
  expect(sdk.consultas).toHaveLength(0);
  expect((await app.detalhe(id))!.sessao).toBeNull();
});

test('depois de assumida: com alguém de fora na mesma conversa, a mensagem não vai (sessão viva ou fechada)', async () => {
  const { base, naTrabalho } = await preparar();
  const { app, sdk } = await subir(base);
  const id = naTrabalho.id;
  expect(await app.assumir(id)).toMatchObject({ ok: true });

  // Viva no Quadro: um processo com a sessão é o do próprio Quadro; a mensagem vai.
  ps = `5000 claude --resume ${id}\n`;
  expect(await app.enviarMensagem(id, 'primeira')).toMatchObject({ ok: true });
  // Outro programa a retomou por fora com a sessão do Quadro viva: dois processos, a mensagem não vai.
  ps = `5000 claude --resume ${id}\n4242 claude -p --resume ${id}\n`;
  const dois = await app.enviarMensagem(id, 'segunda');
  expect(dois).toMatchObject({ ok: false });
  expect(dois.mensagem).toMatch(/retomou esta conversa por fora/);
  expect(sdk.consultas[0]!.enviadas).toHaveLength(1);

  // A sessão do Quadro saiu; o de fora está num turno: o Quadro não reabre por cima dele.
  ps = '';
  expect(await app.encerrarSessao(id)).toMatchObject({ ok: true });
  ps = `4242 claude -p --resume ${id}\n`;
  const ocupada = await app.enviarMensagem(id, 'terceira');
  expect(ocupada).toMatchObject({ ok: false });
  expect(ocupada.mensagem).toMatch(/processo 4242 do Claude Code está com esta sessão aberta/);
  expect(sdk.consultas).toHaveLength(1);
  // O de fora terminou: a mensagem reabre a sessão com resume.
  ps = '';
  expect(await app.enviarMensagem(id, 'terceira')).toMatchObject({ ok: true });
  expect(sdk.consultas).toHaveLength(2);
  expect(sdk.consultas[1]!.opcoes).toMatchObject({ resume: id });
});

test('a conversa da conta padrão e a de outra conta se assumem no lugar; a padrão sem CLAUDE_CONFIG_DIR, que mudaria o login', async () => {
  const { base, naPessoal, noApp } = await preparar();
  const { app, sdk, salvo } = await subir(base);
  expect((await app.detalhe(noApp.id))!.acoes.assumir).toEqual({ pode: true, motivo: null });
  expect(await app.assumir(noApp.id)).toMatchObject({ ok: true });
  expect((await salvo(noApp.id)).contaAtual).toBe('padrao');
  expect(sdk.consultas[0]!.opcoes.env).not.toHaveProperty('CLAUDE_CONFIG_DIR');
  expect(await app.assumir(naPessoal.id)).toMatchObject({ ok: true });
  expect((await salvo(naPessoal.id)).contaAtual).toBe('M1');
  expect(sdk.consultas[1]!.opcoes.env.CLAUDE_CONFIG_DIR).toBe(path.join(base, 'conta-pessoal'));
});

test('alguém retoma por fora a conversa assumida com a sessão do Quadro parada: a passada encerra a sessão do Quadro, e a mensagem seguinte reabre com o que foi gravado', async () => {
  const { base, naTrabalho } = await preparar();
  const { app, sdk, salvo } = await subir(base);
  const id = naTrabalho.id;
  expect(await app.assumir(id)).toMatchObject({ ok: true });

  // Só o processo do Quadro com a sessão: a passada não mexe nela.
  ps = `5000 claude --resume ${id}\n`;
  await app.ciclo();
  expect((await app.detalhe(id))!.sessao).toMatchObject({ viva: true });

  // Outro programa entrou com a sessão do Quadro parada entre turnos: dois processos, e o Quadro sai da frente.
  ps = `5000 claude --resume ${id}\n4242 claude -p --resume ${id}\n`;
  await app.ciclo();
  expect((await app.detalhe(id))!.sessao).toMatchObject({ viva: false });
  const s = await salvo(id);
  expect(s.sdk.assumida).toBeTruthy();
  expect(s.notas.at(-1).txt).toMatch(/retomou esta conversa por fora com a sessão do Quadro parada/);

  // Com o de fora ainda no turno, a mensagem não reabre a sessão; depois de ele sair, reabre com resume.
  ps = `4242 claude -p --resume ${id}\n`;
  expect(await app.enviarMensagem(id, 'e agora?')).toMatchObject({ ok: false });
  expect(sdk.consultas).toHaveLength(1);
  ps = '';
  expect(await app.enviarMensagem(id, 'e agora?')).toMatchObject({ ok: true });
  expect(sdk.consultas).toHaveLength(2);
  expect(sdk.consultas[1]!.opcoes).toMatchObject({ resume: id });

  // No meio de um turno do Quadro, a passada não encerra nada: quem entrou por fora é que não esperou.
  ps = `5001 claude --resume ${id}\n4243 claude -p --resume ${id}\n`;
  await app.ciclo();
  expect((await app.detalhe(id))!.sessao).toMatchObject({ viva: true });
});

test('em simular, assumir só descreve: nada é gravado nem aberto', async () => {
  const { base, naTrabalho } = await preparar();
  const { app, sdk, salvo } = await subir(base, { QUADRO_SIMULAR: '1' });
  const r = await app.assumir(naTrabalho.id);
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(r.passos.join('\n')).toMatch(/resume/);
  expect((await salvo(naTrabalho.id))?.sdk).toBeUndefined();
  expect(sdk.consultas).toHaveLength(0);
});

// ---------- "Continuar aqui" numa conta escolhida ----------

const lerArquivo = (arquivo: string) => fs.readFile(arquivo, 'utf8');

test('"Continuar aqui" numa conta escolhida: a conversa é copiada para ela, e o Quadro conduz a cópia', async () => {
  const { base, raiz, noApp } = await preparar();
  const { app, sdk, cfg, salvo } = await subir(base);
  const id = noApp.id;
  const original = await lerArquivo(noApp.arquivo);
  const dataDoOriginal = (await fs.stat(noApp.arquivo)).mtimeMs;
  const copia = path.join(base, 'conta-trabalho', 'projects', '-tmp-projeto', `${id}.jsonl`);

  // Conta que não existe: recusa, sem copiar nem gravar nada.
  expect(await app.continuarAqui(id, 'nao-existe')).toMatchObject({ ok: false, mensagem: expect.stringMatching(/conta escolhida não está na lista/) });
  expect(await fs.readdir(path.join(base, 'conta-trabalho', 'projects', '-tmp-projeto'))).not.toContain(`${id}.jsonl`);
  expect((await salvo(id))?.sdk).toBeUndefined();
  expect(sdk.consultas).toHaveLength(0);

  // Pela rota, com a conta que a pessoa clicou.
  const servidor = criarServidorHttp(app, cfg, { entrada: entradaAberta });
  servidores.push(servidor);
  const { port } = await escutar(servidor, 0);
  const r = await pedir(port, `/api/assuntos/${id}/continuar-aqui`, { contaId: 'B2' });
  expect(r.status).toBe(200);
  expect(JSON.parse(r.corpo)).toMatchObject({ ok: true, simulado: false, mensagem: expect.stringMatching(/copiada para a conta Trabalho/) });

  // A cópia entrou na conta escolhida, e a transcrição de origem ficou como estava.
  expect(await lerArquivo(copia)).toBe(original);
  expect(await lerArquivo(noApp.arquivo)).toBe(original);
  expect((await fs.stat(noApp.arquivo)).mtimeMs).toBe(dataDoOriginal);
  // O vínculo é na conta escolhida, na pasta de retomada, com a conta de antes no histórico.
  const s = await salvo(id);
  expect(s.sdk).toMatchObject({ cwd: raiz, modo: 'default', iniciada: true });
  expect(typeof s.sdk.assumida.em).toBe('string');
  expect(s.contaAtual).toBe('B2');
  expect(s.trocas).toEqual([expect.objectContaining({ de: 'padrao', para: 'B2' })]);
  expect(s.notas.at(-1).txt).toMatch(/copiada para a conta Trabalho/);
  // A sessão abriu com resume no ambiente da conta escolhida, e a mensagem da pessoa chega a ela.
  expect(sdk.consultas).toHaveLength(1);
  expect(sdk.consultas[0]!.opcoes).toMatchObject({ resume: id, cwd: raiz });
  expect(sdk.consultas[0]!.opcoes.env.CLAUDE_CONFIG_DIR).toBe(path.join(base, 'conta-trabalho'));
  expect((await app.detalhe(id))!.sessao).toMatchObject({ viva: true });
  expect(await app.enviarMensagem(id, 'siga daqui')).toMatchObject({ ok: true });
  expect(sdk.consultas[0]!.enviadas[0]).toMatch(/siga daqui$/);
  const log = await lerArquivo(path.join(base, 'dados', 'acoes.log'));
  expect(log).toMatch(/"acao":"assumir".*"resultado":"feito".*"de":"padrao"/);
  // Do pedido só vale a conta: sem ela, a rota recusa.
  expect((await pedir(port, `/api/assuntos/${id}/continuar-aqui`, {})).status).toBe(400);
});

test('"Continuar aqui" numa conta escolhida passa pelas travas de sempre: conversa em uso e simular', async () => {
  const { base, noApp } = await preparar();
  // Como no macOS, onde só o `ps` diz o que está aberto (no Linux, sem ele, o `/proc` responde).
  const { app, sdk, salvo } = await subir(base, {}, 'darwin');
  const id = noApp.id;
  const destino = path.join(base, 'conta-trabalho', 'projects', '-tmp-projeto');

  ps = `4242 claude --resume ${id}\n`;
  expect(await app.continuarAqui(id, 'B2')).toMatchObject({ ok: false, mensagem: expect.stringMatching(/processo 4242/) });
  ps = null;
  expect(await app.continuarAqui(id, 'B2')).toMatchObject({ ok: false, mensagem: expect.stringMatching(/ps não respondeu/) });
  expect(await fs.readdir(destino)).not.toContain(`${id}.jsonl`);
  expect((await salvo(id))?.sdk).toBeUndefined();
  expect(sdk.consultas).toHaveLength(0);
  // Sem ninguém, segue.
  ps = '';
  expect(await app.continuarAqui(id, 'B2')).toMatchObject({ ok: true });
  expect(await fs.readdir(destino)).toContain(`${id}.jsonl`);

  // Em simular: descreve a cópia e a reabertura, e nada acontece.
  const outra = await preparar();
  const sim = await subir(outra.base, { QUADRO_SIMULAR: '1' });
  const r = await sim.app.continuarAqui(outra.noApp.id, 'B2');
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(r.passos.join('\n')).toMatch(/Copiar .*conta Trabalho[\s\S]*resume/);
  expect(await fs.readdir(path.join(outra.base, 'conta-trabalho', 'projects', '-tmp-projeto'))).not.toContain(`${outra.noApp.id}.jsonl`);
  expect((await sim.salvo(outra.noApp.id))?.sdk).toBeUndefined();
  expect(sim.sdk.consultas).toHaveLength(0);
});

test('a conversa que nasceu numa pasta e terminou numa subpasta continua na pasta de retomada (a dona da pasta de projeto)', async () => {
  const { base, raiz } = await preparar();
  const sub = path.join(raiz, 'pacotes', 'loja');
  await fs.mkdir(sub, { recursive: true });
  const inicio = new Date(Date.now() - 90 * MIN).toISOString();
  const s = sessaoSintetica({ cwd: raiz, branch: 'main', inicio });
  const depois = sessaoSintetica({ id: s.id, cwd: sub, branch: 'main', inicio: new Date(Date.now() - 85 * MIN).toISOString() });
  // A transcrição mora na pasta de projeto da pasta em que a sessão nasceu, como o Claude Code grava.
  await escreverSessao(path.join(base, 'conta-trabalho'), {
    sub: raiz.replace(/[^A-Za-z0-9]/g, '-'),
    id: s.id,
    mtime: new Date(Date.now() - 80 * MIN),
    linhas: [s.usuario('entre em pacotes/loja', { origem: 'terminal' }), s.assistente({ texto: 'Entrei.' }), depois.usuario('rode os testes daqui', { origem: 'terminal' }), depois.assistente({ texto: 'Passaram.' })],
  });
  const { app, sdk, salvo } = await subir(base);
  expect(await app.assumir(s.id)).toMatchObject({ ok: true });
  // O `resume` só acha a conversa a partir da pasta dona da pasta de projeto: é nela que o vínculo fica, não na última.
  expect((await salvo(s.id)).sdk.cwd).toBe(raiz);
  expect(sdk.consultas[0]!.opcoes).toMatchObject({ resume: s.id, cwd: raiz });
});

test('"Fechar assunto" não ganha nada com a conversa trazida para o Quadro: o checkout principal e o worktree de fora ficam como antes', async () => {
  const { base, raiz, naTrabalho } = await preparar();
  // Um worktree que o Quadro não criou, com uma conversa de fora nele e trabalho não commitado.
  const fora = path.join(base, 'wt-de-fora');
  await rodarDeVerdade('git', ['-C', raiz, 'worktree', 'add', '-q', '-b', 'ajuste-de-fora', fora]);
  const pastaFora = await fs.realpath(fora);
  await fs.writeFile(path.join(pastaFora, 'rascunho.txt'), 'trabalho em andamento\n');
  const s = sessaoSintetica({ cwd: pastaFora, branch: 'ajuste-de-fora', inicio: new Date(Date.now() - 90 * MIN).toISOString() });
  await escreverSessao(path.join(base, 'conta-trabalho'), { sub: pastaFora.replace(/[^A-Za-z0-9]/g, '-'), id: s.id, mtime: new Date(Date.now() - 80 * MIN), linhas: [s.usuario('ajuste o frete', { origem: 'terminal' }), s.assistente({ texto: 'Ajustei.' })] });
  const { app, salvo } = await subir(base);

  /** O que o plano tira (worktrees e branches): só o que tem comando. */
  const sai = async (id: string) => {
    const p = await app.simularFechar(id);
    return p.itens.map((x) => ({ tipo: x.tipo, alvo: x.alvo, acao: x.acao, comando: x.comando, motivo: x.motivo }));
  };
  const antes = { principal: await sai(naTrabalho.id), deFora: await sai(s.id) };
  // Antes: nada sai (o checkout principal nunca; o worktree de fora tem alteração não commitada).
  expect(antes.principal.some((x) => x.tipo === 'worktree')).toBe(true);
  expect(antes.deFora.some((x) => x.tipo === 'worktree')).toBe(true);
  expect(antes.principal.every((x) => x.comando === null)).toBe(true);
  expect(antes.deFora.every((x) => x.comando === null)).toBe(true);

  expect(await app.assumir(naTrabalho.id)).toMatchObject({ ok: true });
  expect(await app.assumir(s.id)).toMatchObject({ ok: true });
  expect((await salvo(s.id)).sdk).toMatchObject({ cwd: pastaFora });
  // O vínculo não marca a pasta como criada pelo Quadro.
  expect((await salvo(s.id)).sdk.proprio).toBeUndefined();
  // Com a sessão viva, o plano continua sem tirar nada; encerrada, volta a ser exatamente o de antes.
  expect((await sai(naTrabalho.id)).every((x) => x.comando === null)).toBe(true);
  expect((await sai(s.id)).every((x) => x.comando === null)).toBe(true);
  expect(await app.encerrarSessao(naTrabalho.id)).toMatchObject({ ok: true });
  expect(await app.encerrarSessao(s.id)).toMatchObject({ ok: true });
  expect(await sai(naTrabalho.id)).toEqual(antes.principal);
  expect(await sai(s.id)).toEqual(antes.deFora);
  // E nada saiu do disco.
  expect(await lerArquivo(path.join(pastaFora, 'rascunho.txt'))).toBe('trabalho em andamento\n');
});

test('o assunto arquivado não vem para o Quadro', async () => {
  const { base, naTrabalho } = await preparar();
  const { app, sdk, salvo } = await subir(base);
  const plano = await app.simularFechar(naTrabalho.id);
  expect(await app.confirmarFechar(naTrabalho.id, plano.assinatura)).toMatchObject({ executado: true });
  expect(await app.assumir(naTrabalho.id)).toMatchObject({ ok: false });
  expect((await salvo(naTrabalho.id))?.sdk).toBeUndefined();
  expect(sdk.consultas).toHaveLength(0);
});
