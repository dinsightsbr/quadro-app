// Conversa no cartão, de ponta a ponta na aplicação: assunto criado pelo quadro, mensagens, permissões,
// retomada depois de reiniciar, filhas, troca de conta no lugar e capítulos. O SDK é de mentira
// (testes/sdkFalso.ts): nenhuma sessão do Claude Code é aberta. O git roda de verdade, num repositório temporário.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { EventoFio } from '../compartilhado/tipos.ts';
import { confiarEm, confiarNo, escreverSessao, esperarAte, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso, tarefaComecou, tarefaTerminou, type ConsultaFalsa } from '../testes/sdkFalso.ts';
import { existe } from './arquivos.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';
import { nomeDaPastaDeProjeto } from './retomada.ts';

const apps: App[] = [];
/** O que o `ps` de mentira responde: linhas `pid comando`; null faz o `ps` falhar. */
let ps: string | null = '';
afterEach(async () => {
  ps = '';
  for (const app of apps.splice(0)) await app.parar();
});

const passo = (ms = 20) => new Promise((ok) => setTimeout(ok, ms));
const rodar: Rodar = async (cmd, args, o) => {
  if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
  if (cmd === 'ps') return ps === null ? { codigo: 1, saida: '', erro: 'ps falhou' } : { codigo: 0, saida: ps, erro: '' };
  return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
};

type Base = { base: string; contaA: string; contaB: string; raiz: string; externa: string };

async function preparar(): Promise<Base> {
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
  const daqui = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
  const amostra = (id: string, h5: number) => JSON.stringify({ accountId: id, fetchedAt: daqui(-3), windows: [{ id: '5h', utilization: h5, resetsAt: daqui(120) }, { id: '7d', utilization: 30, resetsAt: daqui(3000) }] });
  await fs.writeFile(path.join(isessions, 'history.jsonl'), `${amostra('A1', 60)}\n${amostra('B2', 10)}\n`);
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const raiz = await fs.realpath(repo.raiz);
  // Uma sessão aberta por fora, no checkout principal: é por ela que o Quadro conhece o repositório.
  const fora = sessaoSintetica({ cwd: raiz, branch: 'main', entrypoint: 'cli', inicio: daqui(-90) });
  await escreverSessao(contaA, { id: fora.id, mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('rode os testes', { origem: 'terminal' }), fora.assistente({ texto: 'Passaram.' })] });
  return { base, contaA, contaB, raiz, externa: fora.id };
}

async function subir(b: Base, o: { simular?: boolean; aoAbrir?: (c: ConsultaFalsa) => void; plataforma?: string } = {}) {
  const sdk = sdkFalso({ aoAbrir: o.aoAbrir });
  const cfg = lerConfig({ QUADRO_SIMULAR: o.simular ? '1' : '', QUADRO_ISESSIONS: path.join(b.base, 'iSessions'), QUADRO_DADOS: path.join(b.base, 'dados'), QUADRO_OCIOSA_MIN: '0' }, b.base, o.plataforma ?? process.platform);
  const app = await criarApp(cfg, { rodar, home: b.base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH, ANTHROPIC_API_KEY: 'x', CLAUDE_CONFIG_DIR: '/do-servidor' } });
  apps.push(app);
  await app.ciclo();
  const cartao = (id: string) => app.quadro({ headless: true, dias: null }).assuntos.find((a) => a.id === id);
  return { app, sdk, cartao };
}

/** A transcrição que o Claude Code teria gravado para a sessão, na pasta da conta. */
async function gravarTranscricao(pastaConta: string, id: string, cwd: string): Promise<string> {
  const s = sessaoSintetica({ id, cwd, branch: 'assunto/x', entrypoint: 'sdk-ts', inicio: new Date(Date.now() - 20 * 60_000).toISOString() });
  return escreverSessao(pastaConta, { id, mtime: new Date(Date.now() - 10 * 60_000), linhas: [s.usuario('Arrumar o login', { origem: 'sdk' }), s.assistente({ texto: 'Vou olhar.' })] });
}

/** Um assunto criado pelo quadro na conta Trabalho, com o primeiro turno encerrado e a transcrição gravada. */
async function comAssunto(b: Base, o: Parameters<typeof subir>[1] = {}) {
  const s = await subir(b, o);
  const r = await s.app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2' });
  const id = r.assuntoId!;
  const c = s.sdk.consultas[0]!;
  c.emitir(inicio('claude-haiku-5-5'));
  c.emitir(assistente([{ type: 'text', text: 'Vou olhar.' }]));
  c.emitir(resultado());
  await passo();
  const arquivo = await gravarTranscricao(b.contaB, id, c.opcoes.cwd);
  await s.app.ciclo();
  return { ...s, id, c, arquivo };
}

const tipos = (eventos: EventoFio[]) => eventos.map((e) => e.k).join('');

test('criar assunto abre a sessão na conta escolhida, manda o objetivo e mostra o estado exato e as permissões', async () => {
  const b = await preparar();
  const { app, sdk, cartao } = await subir(b);
  const opcoes = app.opcoesNovoAssunto();
  expect(opcoes.repos).toEqual([{ chave: 'acme/loja', nome: 'loja', raiz: b.raiz }]);
  expect(opcoes.contas.map((c) => c.nome)).toEqual(['Padrão', 'Pessoal', 'Trabalho']);

  const r = await app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2' });
  expect(r).toMatchObject({ ok: true, simulado: false });
  const id = r.assuntoId!;
  const c = sdk.consultas[0]!;
  expect(c.opcoes.env).toEqual({ PATH: process.env.PATH, CLAUDE_CONFIG_DIR: b.contaB });
  // Sem modo no pedido, a sessão nasce pedindo permissão, dito com todas as letras ao SDK.
  expect(c.opcoes).toMatchObject({ sessionId: id, modo: 'default', cwd: path.join(b.raiz, '.claude', 'worktrees', `assunto-arrumar-o-login-${id.slice(0, 4)}`) });
  expect(c.opcoes.modelo).toBeUndefined();
  expect(c.enviadas).toEqual(['Arrumar o login']);
  expect(cartao(id)).toMatchObject({ estado: 'trabalhando', quadro: true, contaId: 'B2', objetivo: 'Arrumar o login', aprovacoes: 0, repo: { chave: 'acme/loja' } });

  c.emitir(inicio('claude-haiku-5-5', 'auto'));
  c.emitir(assistente([{ type: 'text', text: 'Vou rodar os testes.' }]));
  await passo();
  const resposta = c.pedir('Bash', { command: 'npm test' });
  await passo();
  expect(cartao(id)).toMatchObject({ estado: 'esperando', aprovacoes: 1, agora: 'Vou rodar os testes.', precisa: [{ tipo: 'permissao', texto: 'aprovar 1 comando: Bash · npm test' }] });
  const d = (await app.detalhe(id))!;
  expect(d.sessao).toMatchObject({ viva: true, emTurno: true, aprovacoes: 1, modeloEmUso: 'claude-haiku-5-5', modo: 'auto', modelo: null });
  expect(d.progresso.prontoParaFechar).toBe(false);
  expect(d.capitulos).toHaveLength(1);
  const fio = (await app.fio(id, {}))!;
  expect(tipos(fio.eventos)).toBe('uap');
  expect(fio.vivo).toBe(true);
  const pedido = fio.eventos[2] as Extract<EventoFio, { k: 'p' }>;
  await app.responderPermissao(id, pedido.pedidoId, true);
  expect(await resposta).toBe(true);
  await expect(app.responderPermissao(id, pedido.pedidoId, true)).rejects.toThrow(/não está mais pendente/);
  c.emitir(resultado());
  await passo();
  // O turno acabou sem pergunta: nada depende da pessoa.
  expect(cartao(id)).toMatchObject({ estado: 'aguardando-mensagem', aprovacoes: 0 });
  await app.interromper(id);
  expect(c.interrupcoes).toBe(1);
  await app.configurarSessao(id, { modo: 'plan', modelo: 'opus' });
  expect(c.modos).toEqual(['plan']);
  expect(c.modelos).toEqual(['opus']);
  expect((await app.detalhe(id))!.sessao).toMatchObject({ modo: 'plan', modelo: 'opus' });
});

// ---------- tarefas em segundo plano ----------

/** Um turno que lança uma tarefa em segundo plano (os testes) e termina. */
async function lancarVigia(c: ConsultaFalsa, app: App, id: string) {
  await app.enviarMensagem(id, 'rode os testes em segundo plano e me avise quando terminarem');
  c.emitir(inicio('claude-haiku-5-5'));
  c.emitir(assistente([{ type: 'text', text: 'Lancei; um vigia me avisa.' }]));
  c.emitir(tarefaComecou('b1', 'Testes da loja e do painel'));
  c.emitir(resultado());
  await passo();
}

test('tarefas em segundo plano no painel: a lista vem no detalhe, e "Não precisa mais" pede ao SDK para parar só a tarefa viva, com registro', async () => {
  const b = await preparar();
  const { app, id, c } = await comAssunto(b);
  await lancarVigia(c, app, id);
  expect((await app.detalhe(id))!.sessao!.tarefas).toEqual([{ id: 'b1', descricao: 'Testes da loja e do painel', desde: expect.any(String), tipo: 'comando' }]);
  // Uma tarefa que a sessão não tem: nada vai ao SDK, e a resposta diz por quê.
  expect(await app.pararTarefa(id, 'nao-existe')).toMatchObject({ ok: false, mensagem: expect.stringContaining('não está mais rodando') });
  await expect(app.pararTarefa(id, 'com espaço')).rejects.toThrow('tarefa inválida');
  expect(c.tarefasParadas).toEqual([]);
  expect(await app.pararTarefa(id, 'b1')).toMatchObject({ ok: true, simulado: false });
  expect(c.tarefasParadas).toEqual(['b1']);
  // O `acoes.log` leva o id da tarefa, nunca a descrição (texto do modelo).
  const log = await fs.readFile(path.join(b.base, 'dados', 'acoes.log'), 'utf8');
  const linha = log.split('\n').filter((l) => l.includes('tarefa-parar')).at(-1)!;
  expect(JSON.parse(linha)).toMatchObject({ acao: 'tarefa-parar', alvo: id, resultado: 'feito', detalhe: { tarefa: 'b1' } });
  expect(log).not.toContain('Testes da loja');
  // O SDK avisa que parou: a lista esvazia.
  c.emitir(tarefaTerminou('b1', 'stopped'));
  await passo();
  expect((await app.detalhe(id))!.sessao!.tarefas).toEqual([]);
  // O SDK que recusa: a ação diz que dá para pedir à sessão por mensagem.
  c.emitir(tarefaComecou('b2', 'Build'));
  await passo();
  c.erroAoPararTarefa = new Error('recusado');
  expect(await app.pararTarefa(id, 'b2')).toMatchObject({ ok: false, mensagem: expect.stringContaining('pedir à sessão') });
});

test('tarefa em segundo plano: o cartão mostra a espera, o fim dela acorda a sessão e o estado.json acompanha', async () => {
  const b = await preparar();
  const { app, id, c, cartao } = await comAssunto(b);
  await lancarVigia(c, app, id);
  expect(cartao(id)).toMatchObject({ estado: 'trabalhando', agora: 'Esperando 1 tarefa em segundo plano: Testes da loja e do painel', segundoPlano: { n: 1, descricao: 'Testes da loja e do painel' } });
  const estado = async () => JSON.parse(await fs.readFile(path.join(b.base, 'dados', 'estado.json'), 'utf8')).assuntos[id];
  await esperarAte(async () => (await estado()).sdk.segundoPlano?.length === 1, { descricao: 'a tarefa viva gravada no estado.json' });
  c.emitir(tarefaTerminou('b1'));
  c.emitir(inicio('claude-haiku-5-5'));
  c.emitir(assistente([{ type: 'text', text: 'Os dois terminaram; vou revisar os PRs.' }]));
  await passo();
  expect(cartao(id)).toMatchObject({ estado: 'trabalhando', agora: 'Os dois terminaram; vou revisar os PRs.' });
  expect(cartao(id)!.segundoPlano).toBeUndefined();
  const fio = (await app.fio(id, {}))!;
  expect(fio.eventos.some((e) => e.k === 'n' && e.txt.startsWith('A tarefa em segundo plano «Testes da loja e do painel» terminou (concluída)'))).toBe(true);
  await esperarAte(async () => (await estado()).sdk.segundoPlano === undefined, { descricao: 'a lista vazia sai do estado.json' });
});

test('o servidor reinicia com a tarefa viva: o fio conta, o cartão avisa e a próxima mensagem leva o aviso à sessão', async () => {
  const b = await preparar();
  const { app, id, c } = await comAssunto(b);
  await lancarVigia(c, app, id);
  await esperarAte(async () => JSON.parse(await fs.readFile(path.join(b.base, 'dados', 'estado.json'), 'utf8')).assuntos[id].sdk.segundoPlano?.length === 1, { descricao: 'a tarefa viva gravada' });
  await app.parar();
  expect(c.encerrada).toBe(true);

  const { app: novo, sdk, cartao } = await subir(b);
  const aviso = 'o Quadro reiniciou; a tarefa em segundo plano «Testes da loja e do painel» foi interrompida; confira o que ela deixou (logs, PRs) antes de seguir.';
  // Interrompida pelo reinício: depende da pessoa (o motivo `retomar`), e o "agora" continua.
  expect(cartao(id)).toMatchObject({ estado: 'esperando', precisa: [{ tipo: 'retomar' }], agora: 'O Quadro reiniciou: 1 tarefa em segundo plano foi interrompida. A próxima mensagem avisa a sessão.' });
  const fio = (await novo.fio(id, {}))!;
  expect(fio.eventos.filter((e) => e.k === 'n').map((e) => e.txt)).toContain(`O${aviso.slice(1)}`);
  expect(await novo.enviarMensagem(id, 'continue')).toMatchObject({ ok: true });
  expect(sdk.consultas[0]!.enviadas).toEqual([`Aviso do Quadro: ${aviso}\n\ncontinue`]);
  // O aviso vai uma vez só.
  sdk.consultas[0]!.emitir(resultado());
  await passo();
  expect(await novo.enviarMensagem(id, 'e agora?')).toMatchObject({ ok: true });
  expect(sdk.consultas[0]!.enviadas.at(-1)).toBe('e agora?');
  // A nota continua no fio depois do aviso.
  expect((await novo.fio(id, {}))!.eventos.some((e) => e.k === 'n' && e.txt === `O${aviso.slice(1)}`)).toBe(true);
});

test('encerrar a sessão com tarefa viva deixa a nota no fio e o aviso na próxima mensagem', async () => {
  const b = await preparar();
  const { app, id, c, sdk } = await comAssunto(b);
  await lancarVigia(c, app, id);
  expect(await app.encerrarSessao(id)).toMatchObject({ ok: true });
  await esperarAte(async () => ((await app.fio(id, {}))?.eventos ?? []).some((e) => e.k === 'n' && e.txt.startsWith('A sessão foi encerrada; a tarefa em segundo plano')), { descricao: 'a nota do encerramento no fio' });
  expect(await app.enviarMensagem(id, 'siga')).toMatchObject({ ok: true });
  expect(sdk.consultas.at(-1)!.enviadas[0]).toMatch(/^Aviso do Quadro: a sessão foi encerrada; a tarefa em segundo plano «Testes da loja e do painel» foi interrompida;/);
});

test('depois de reiniciar o servidor a sessão fica parada e a próxima mensagem a retoma com resume', async () => {
  const b = await preparar();
  const { app, id, c } = await comAssunto(b);
  await app.parar();
  expect(c.encerrada).toBe(true);

  const { app: novo, sdk, cartao } = await subir(b);
  expect(cartao(id)).toMatchObject({ estado: 'parada', quadro: true, contaId: 'B2' });
  expect((await novo.detalhe(id))!.sessao).toMatchObject({ viva: false, modeloEmUso: 'claude-haiku-5-5' });
  expect(sdk.consultas).toHaveLength(0);
  expect(await novo.enviarMensagem(id, 'continue')).toMatchObject({ ok: true });
  const retomada = sdk.consultas[0]!;
  expect(retomada.opcoes).toMatchObject({ resume: id, modelo: 'claude-haiku-5-5', cwd: c.opcoes.cwd });
  expect(retomada.opcoes.sessionId).toBeUndefined();
  expect(retomada.opcoes.env.CLAUDE_CONFIG_DIR).toBe(b.contaB);
  expect(retomada.enviadas).toEqual(['continue']);
  expect(cartao(id)).toMatchObject({ estado: 'trabalhando' });
  // O que veio antes está na transcrição; o que a sessão viva produz vem depois, sem repetir.
  expect(tipos((await novo.fio(id, {}))!.eventos)).toBe('uau');
});

// ---------- esforço por assunto ----------

test('esforço: escolhido ao criar o assunto, trocado com a sessão viva, gravado por assunto e repetido na retomada', async () => {
  const b = await preparar();
  const { app, sdk } = await subir(b);
  // "Novo assunto" oferece só os níveis que o SDK aceita.
  expect(app.opcoesNovoAssunto().esforcos).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
  const r = await app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2', esforco: 'xhigh' });
  expect(r).toMatchObject({ ok: true, simulado: false });
  const id = r.assuntoId!;
  const c = sdk.consultas[0]!;
  expect(c.opcoes.esforco).toBe('xhigh');
  expect((await app.detalhe(id))!.sessao).toMatchObject({ viva: true, esforco: 'xhigh' });
  // Com a sessão viva, a troca vai pelo SDK (vale a partir do próximo turno) e fica gravada.
  await app.configurarSessao(id, { esforco: 'low' });
  expect(c.esforcos).toEqual(['low']);
  expect((await app.detalhe(id))!.sessao).toMatchObject({ esforco: 'low' });
  // Valor fora da lista do SDK: recusado, e nada muda.
  await expect(app.configurarSessao(id, { esforco: 'ultra' as never })).rejects.toThrow(/esforço/);
  await expect(app.configurarSessao(id, { esforco: 3 as never })).rejects.toThrow(/esforço/);
  expect(c.esforcos).toEqual(['low']);
  expect((await app.detalhe(id))!.sessao).toMatchObject({ esforco: 'low' });
  // "Padrão da conta": a escolha sai do estado.json, e a sessão viva volta ao padrão.
  const salvo = async () => JSON.parse(await fs.readFile(path.join(b.base, 'dados', 'estado.json'), 'utf8')).assuntos[id].sdk;
  expect((await salvo()).esforco).toBe('low');
  await app.configurarSessao(id, { esforco: null });
  expect(c.esforcos).toEqual(['low', undefined]);
  expect((await app.detalhe(id))!.sessao).toMatchObject({ esforco: null });
  expect('esforco' in (await salvo())).toBe(false);
  // Trocar o modo ou o modelo não mexe no esforço (e vice-versa).
  await app.configurarSessao(id, { esforco: 'max' });
  await app.configurarSessao(id, { modo: 'plan', modelo: 'opus' });
  expect(c.esforcos).toEqual(['low', undefined, 'max']);
  expect((await app.detalhe(id))!.sessao).toMatchObject({ esforco: 'max', modo: 'plan', modelo: 'opus' });

  // O servidor reinicia: a sessão parada guarda a escolha; trocar com ela parada só grava, e a retomada abre com ela.
  c.emitir(inicio('claude-haiku-5-5'));
  c.emitir(assistente([{ type: 'text', text: 'Vou olhar.' }]));
  c.emitir(resultado());
  await passo();
  await gravarTranscricao(b.contaB, id, c.opcoes.cwd);
  await app.parar();
  const novo = await subir(b);
  expect((await novo.app.detalhe(id))!.sessao).toMatchObject({ viva: false, esforco: 'max' });
  await novo.app.configurarSessao(id, { esforco: 'medium' });
  expect(novo.sdk.consultas).toHaveLength(0);
  expect(await novo.app.enviarMensagem(id, 'continue')).toMatchObject({ ok: true });
  expect(novo.sdk.consultas[0]!.opcoes).toMatchObject({ resume: id, esforco: 'medium' });
  expect(novo.sdk.consultas[0]!.esforcos).toEqual([]);
});

test('esforço: sem escolha, a sessão abre sem ele (vale o da conta), e um valor estranho no estado.json não chega ao SDK', async () => {
  const b = await preparar();
  const { app, id, c } = await comAssunto(b);
  expect(c.opcoes.esforco).toBeUndefined();
  expect((await app.detalhe(id))!.sessao).toMatchObject({ esforco: null });
  await app.parar();
  // O estado.json editado à mão (ou de uma versão futura) com um nível que este SDK não conhece.
  const arquivo = path.join(b.base, 'dados', 'estado.json');
  const dados = JSON.parse(await fs.readFile(arquivo, 'utf8'));
  dados.assuntos[id].sdk.esforco = 'ultra';
  await fs.writeFile(arquivo, JSON.stringify(dados));
  const novo = await subir(b);
  expect((await novo.app.detalhe(id))!.sessao).toMatchObject({ esforco: null });
  expect(await novo.app.enviarMensagem(id, 'continue')).toMatchObject({ ok: true });
  expect(novo.sdk.consultas[0]!.opcoes.esforco).toBeUndefined();
});

test('esforço que a sessão viva não aceita agora: fica gravado para a próxima retomada, e o erro diz isso', async () => {
  const b = await preparar();
  const { app, id, c } = await comAssunto(b);
  c.erroAoDefinirEsforco = new Error('unknown control request subtype');
  await expect(app.configurarSessao(id, { esforco: 'high' })).rejects.toThrow(/ficou gravado.*próxima retomada.*unknown control request subtype/s);
  expect((await app.detalhe(id))!.sessao).toMatchObject({ viva: true, esforco: 'high' });
});

test('esforço em modo simular: "Novo assunto" descreve o esforço e nada é aberto', async () => {
  const b = await preparar();
  const { app, sdk } = await subir(b, { simular: true });
  const r = await app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2', esforco: 'high' });
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(r.passos.join('\n')).toContain('esforço alto');
  expect(sdk.consultas).toHaveLength(0);
});

test('em modo simular nenhuma sessão do SDK é aberta, e sessão aberta por fora continua só para leitura', async () => {
  const b = await preparar();
  const { app, sdk } = await subir(b, { simular: true });
  const r = await app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2' });
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(await app.criarFilha(b.externa, { mensagem: 'Investigue', escreve: false })).toMatchObject({ ok: true, simulado: true });
  expect(await app.enviarMensagem(b.externa, 'oi')).toMatchObject({ ok: false });
  expect(sdk.consultas).toHaveLength(0);
  expect(app.quadro({ headless: true, dias: null }).assuntos.map((a) => a.id)).toEqual([b.externa]);

  const real = await subir(await preparar());
  expect(await real.app.enviarMensagem(real.app.quadro({ headless: true, dias: null }).assuntos[0]!.id, 'oi')).toMatchObject({ ok: false });
  expect(real.sdk.consultas).toHaveLength(0);
  expect((await real.app.detalhe(real.app.quadro({ headless: true, dias: null }).assuntos[0]!.id))!.sessao).toBeNull();
});

test('filha bifurca a sessão do pai na pasta dele; a que vai escrever ganha worktree e, se a bifurcação falha, recomeça avisando', async () => {
  const b = await preparar();
  let cwdDoPai = '';
  const { app, sdk, id, c, cartao } = await comAssunto(b, {
    aoAbrir: (falsa) => {
      if (falsa.opcoes.bifurcar && falsa.opcoes.cwd !== cwdDoPai) setTimeout(() => falsa.terminar(new Error('No conversation found with session ID')), 5);
    },
  });
  cwdDoPai = c.opcoes.cwd;
  // A filha continua com o modelo em uso e com o esforço escolhido no pai.
  await app.configurarSessao(id, { esforco: 'high' });

  const leitura = await app.criarFilha(id, { mensagem: 'Investigue os testes lentos', escreve: false });
  expect(leitura).toMatchObject({ ok: true });
  const f1 = sdk.consultas[1]!;
  expect(f1.opcoes).toMatchObject({ resume: id, bifurcar: true, sessionId: leitura.assuntoId, cwd: cwdDoPai, modelo: 'claude-haiku-5-5', esforco: 'high' });
  expect((await app.detalhe(leitura.assuntoId!))!.sessao).toMatchObject({ esforco: 'high', leitura: true });
  expect(f1.opcoes.env.CLAUDE_CONFIG_DIR).toBe(b.contaB);
  expect(f1.enviadas).toEqual(['Investigue os testes lentos']);
  expect(cartao(leitura.assuntoId!)).toMatchObject({ pai: id, quadro: true, estado: 'trabalhando' });
  const d = (await app.detalhe(leitura.assuntoId!))!;
  expect(d.raiz.id).toBe(id);
  expect(d.raiz.objetivo).toBe('Arrumar o login');
  expect(d.familia.map((a) => a.id)).toEqual([id, leitura.assuntoId]);
  expect((await app.detalhe(id))!.podeBifurcar).toBe(true);

  const escrita = await app.criarFilha(id, { mensagem: 'Corrija o teste lento', escreve: true });
  expect(escrita).toMatchObject({ ok: true });
  const f2 = sdk.consultas[2]!;
  const worktree = path.join(b.raiz, '.claude', 'worktrees', `assunto-corrija-o-teste-lento-${escrita.assuntoId!.slice(0, 4)}`);
  expect(f2.opcoes).toMatchObject({ resume: id, bifurcar: true, cwd: worktree });
  const f3 = await esperarAte(() => sdk.consultas[3], { descricao: 'a filha que escreve reabrir como sessão nova, sem o histórico' });
  await esperarAte(() => f3.enviadas.length > 0, { descricao: 'a primeira mensagem da filha reaberta' });
  expect(f3.opcoes).toMatchObject({ sessionId: escrita.assuntoId, cwd: worktree, esforco: 'high' });
  expect(f3.opcoes.resume).toBeUndefined();
  expect(f3.enviadas).toEqual(['Objetivo do assunto: Arrumar o login\n\nCorrija o teste lento']);
  const fio = (await app.fio(escrita.assuntoId!, {}))!;
  expect(fio.eventos.some((e) => e.k === 'n' && e.txt.includes('sem o histórico'))).toBe(true);
  expect(cartao(escrita.assuntoId!)).toMatchObject({ estado: 'trabalhando', branch: `assunto/corrija-o-teste-lento-${escrita.assuntoId!.slice(0, 4)}` });
});

test('trocar de conta no lugar: encerra, copia a transcrição, retoma na conta nova com o mesmo modelo e registra no fio', async () => {
  const b = await preparar();
  const { app, sdk, id, c, arquivo, cartao } = await comAssunto(b);
  const copia = path.join(b.contaA, 'projects', path.basename(path.dirname(arquivo)), `${id}.jsonl`);
  // O esforço escolhido é do assunto: vai junto para a conta nova.
  await app.configurarSessao(id, { esforco: 'low' });

  expect(await app.trocarConta(id, 'B2')).toMatchObject({ ok: false });
  await expect(app.trocarConta(id, 'nao-existe')).rejects.toThrow(/conta desconhecida/);
  await app.enviarMensagem(id, 'mais uma coisa');
  expect(await app.trocarConta(id, 'A1')).toMatchObject({ ok: false, mensagem: expect.stringContaining('turno') });
  c.emitir(resultado());
  await passo();
  c.sairAoEncerrar = false;
  expect(await app.trocarConta(id, 'A1')).toMatchObject({ ok: false, mensagem: expect.stringContaining('não saiu') });
  expect(await existe(copia)).toBe(false);
  expect(cartao(id)).toMatchObject({ contaId: 'B2' });

  c.sairAoEncerrar = true;
  const r = await app.trocarConta(id, 'A1');
  expect(r).toMatchObject({ ok: true, simulado: false });
  expect(c.encerrada).toBe(true);
  expect(await fs.readFile(copia, 'utf8')).toBe(await fs.readFile(arquivo, 'utf8'));
  const nova = sdk.consultas.at(-1)!;
  expect(nova).not.toBe(c);
  expect(nova.opcoes).toMatchObject({ resume: id, modelo: 'claude-haiku-5-5', cwd: c.opcoes.cwd, esforco: 'low' });
  expect(nova.opcoes.env.CLAUDE_CONFIG_DIR).toBe(b.contaA);
  expect(cartao(id)).toMatchObject({ contaId: 'A1', estado: 'aguardando-mensagem' });
  const d = (await app.detalhe(id))!;
  expect(d.trocas).toMatchObject([{ de: 'B2', para: 'A1' }]);
  expect(d.conta?.id).toBe('A1');
  const fio = (await app.fio(id, {}))!;
  expect(fio.eventos.at(-1)).toMatchObject({ k: 'x', de: 'B2', para: 'A1', txt: 'Continuou na conta Pessoal' });
});

test('trocar de conta em modo simular só descreve', async () => {
  const b = await preparar();
  const { app, id } = await comAssunto(b);
  await app.parar();
  const s = await subir(b, { simular: true });
  const r = await s.app.trocarConta(id, 'A1');
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(r.passos.join('\n')).toContain('resume');
  expect(await existe(path.join(b.contaA, 'projects', '-tmp-projeto', `${id}.jsonl`))).toBe(false);
  expect(s.sdk.consultas).toHaveLength(0);
  expect(await s.app.enviarMensagem(id, 'oi')).toMatchObject({ ok: true, simulado: true });
});

test('capítulos: a pessoa abre um novo, a mensagem seguinte dá o título e o título pode ser editado', async () => {
  const b = await preparar();
  const { app, id, c } = await comAssunto(b);
  await app.enviarMensagem(id, 'no meio do turno');
  await expect(app.novoCapitulo(id)).rejects.toThrow(/turno/);
  c.emitir(resultado());
  await passo();

  await app.novoCapitulo(id);
  let caps = (await app.detalhe(id))!.capitulos;
  expect(caps.map((x) => [x.indice, x.titulo, x.manual])).toEqual([
    [0, 'Arrumar o login', false],
    [1, 'Novo capítulo', true],
  ]);
  expect((await app.fio(id, {}))!.eventos).toEqual([]);
  expect(tipos((await app.fio(id, { capitulo: 0 }))!.eventos)).toBe('ua');

  await app.enviarMensagem(id, 'Agora os testes do login');
  caps = (await app.detalhe(id))!.capitulos;
  expect(caps[1]!.titulo).toBe('Agora os testes do login');
  expect(tipos((await app.fio(id, {}))!.eventos)).toBe('u');

  await app.tituloCapitulo(id, 0, 'Começo');
  expect((await app.detalhe(id))!.capitulos[0]!.titulo).toBe('Começo');
  await app.tituloCapitulo(id, 0, '');
  expect((await app.detalhe(id))!.capitulos[0]!.titulo).toBe('Arrumar o login');
  await expect(app.tituloCapitulo(id, 9, 'x')).rejects.toThrow();
});

// ---------- filhas, terminal e encerramento ----------

/** Uma filha criada pelo quadro, com o primeiro turno encerrado e a transcrição gravada na pasta em que ela roda. */
async function comFilha(s: Awaited<ReturnType<typeof comAssunto>>, b: Base, escreve: boolean) {
  const r = await s.app.criarFilha(s.id, { mensagem: 'Investigue os testes lentos', escreve });
  const f = s.sdk.consultas.at(-1)!;
  f.emitir(inicio('claude-haiku-5-5'));
  f.emitir(assistente([{ type: 'text', text: 'Olhando.' }]));
  f.emitir(resultado());
  await passo();
  await gravarTranscricao(b.contaB, r.assuntoId!, f.opcoes.cwd);
  await s.app.ciclo();
  return { filha: r.assuntoId!, f };
}

test('sessão aberta em outro processo não ganha uma segunda instância: mensagem, troca de conta e terminal são recusados', async () => {
  const b = await preparar();
  // Como no macOS, onde só o `ps` diz o que está aberto (no Linux, sem ele, o `/proc` responde).
  const { app, sdk, id, cartao } = await comAssunto(b, { plataforma: 'darwin' });
  expect(await app.abrirNoTerminal(id)).toMatchObject({ ok: false, mensagem: expect.stringContaining('viva no Quadro') });
  expect(await app.encerrarSessao(id)).toMatchObject({ ok: true });

  // A pessoa abriu a sessão no terminal: o processo de lá está com ela.
  ps = `  4242 claude --resume ${id}`;
  expect(await app.enviarMensagem(id, 'continue')).toMatchObject({ ok: false, mensagem: expect.stringContaining('4242') });
  expect(await app.trocarConta(id, 'A1')).toMatchObject({ ok: false, mensagem: expect.stringContaining('4242') });
  expect(sdk.consultas).toHaveLength(1);
  expect(cartao(id)).toMatchObject({ contaId: 'B2' });
  expect((await app.detalhe(id))!.trocas).toEqual([]);

  // "Não sei" não vira "está livre": sem o ps, a sessão não é aberta.
  ps = null;
  expect(await app.enviarMensagem(id, 'continue')).toMatchObject({ ok: false, mensagem: expect.stringContaining('processos') });
  expect(sdk.consultas).toHaveLength(1);

  ps = '';
  expect(await app.enviarMensagem(id, 'continue')).toMatchObject({ ok: true });
  expect(sdk.consultas).toHaveLength(2);
});

test('mensagem mandada durante a troca de conta espera a troca e chega à sessão na conta nova', async () => {
  const b = await preparar();
  const { app, sdk, id, c } = await comAssunto(b);
  c.atrasoAoEncerrar = 30;
  const troca = app.trocarConta(id, 'A1');
  const mensagem = app.enviarMensagem(id, 'e mais isto');
  expect(await troca).toMatchObject({ ok: true });
  expect(await mensagem).toMatchObject({ ok: true });
  const nova = sdk.consultas.at(-1)!;
  expect(nova.opcoes.env.CLAUDE_CONFIG_DIR).toBe(b.contaA);
  expect(nova.enviadas).toEqual(['e mais isto']);
  expect(c.enviadas).toEqual(['Arrumar o login']);
  expect(sdk.consultas).toHaveLength(2);
});

test('troca de conta que não consegue reabrir a sessão não muda a conta nem registra a troca', async () => {
  const b = await preparar();
  let falhar = false;
  const { app, sdk, id, cartao } = await comAssunto(b, {
    aoAbrir: () => {
      if (falhar) throw new Error('o processo não subiu');
    },
  });
  falhar = true;
  expect(await app.trocarConta(id, 'A1')).toMatchObject({ ok: false, mensagem: expect.stringContaining('A conta não mudou') });
  expect((await app.detalhe(id))!.trocas).toEqual([]);
  expect(cartao(id)).toMatchObject({ contaId: 'B2' });
  falhar = false;
  expect(await app.enviarMensagem(id, 'continue')).toMatchObject({ ok: true });
  expect(sdk.consultas.at(-1)!.opcoes.env.CLAUDE_CONFIG_DIR).toBe(b.contaB);
});

test('mensagem mandada com a sessão saindo espera a saída e retoma a sessão, em vez de sumir', async () => {
  const b = await preparar();
  const { app, sdk, id, c } = await comAssunto(b);
  c.atrasoAoEncerrar = 30;
  const saindo = app.encerrarSessao(id);
  expect(await app.enviarMensagem(id, 'ainda aqui?')).toMatchObject({ ok: true });
  expect(await saindo).toMatchObject({ ok: true });
  expect(c.enviadas).toEqual(['Arrumar o login']);
  expect(sdk.consultas).toHaveLength(2);
  expect(sdk.consultas[1]!.opcoes).toMatchObject({ resume: id });
  expect(sdk.consultas[1]!.enviadas).toEqual(['ainda aqui?']);
});

test('filha de leitura: sem ferramentas de escrita, sem "aceitar edições", e fechá-la não toca no worktree nem na branch do pai', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  const { app, id, c } = s;
  const { filha, f } = await comFilha(s, b, false);
  expect(f.opcoes).toMatchObject({ cwd: c.opcoes.cwd, negadas: ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'] });
  expect((await app.detalhe(filha))!.sessao).toMatchObject({ leitura: true, modo: 'default' });
  expect((await app.detalhe(id))!.sessao!.leitura).toBe(false);
  await expect(app.configurarSessao(filha, { modo: 'acceptEdits' })).rejects.toThrow(/leitura/);
  expect(f.modos).toEqual([]);
  expect((await app.detalhe(filha))!.sessao).toMatchObject({ modo: 'default' });
  await app.configurarSessao(filha, { modo: 'plan' });
  expect(f.modos).toEqual(['plan']);

  await app.encerrarSessao(filha);
  await app.encerrarSessao(id);
  // A filha de leitura roda na pasta do pai: o plano dela não leva o worktree nem a branch dele.
  expect((await app.simularFechar(filha)).itens).toEqual([]);
  // Fechando a família inteira, o worktree do pai sai.
  expect((await app.simularFechar(id)).itens.find((i) => i.tipo === 'worktree')).toMatchObject({ acao: 'remover', alvo: c.opcoes.cwd });
  // A retomada da filha de leitura continua sem as ferramentas de escrita.
  await app.enviarMensagem(filha, 'continue');
  expect(s.sdk.consultas.at(-1)!.opcoes).toMatchObject({ resume: filha, negadas: ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'] });
});

test('promover a filha de leitura: worktree e branch próprios, a mesma conversa retomada lá, e o cartão e o fio mostram', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  const { app, id, c, cartao } = s;
  const { filha, f } = await comFilha(s, b, false);
  const original = path.join(b.contaB, 'projects', '-tmp-projeto', `${filha}.jsonl`);
  expect(cartao(filha)).toMatchObject({ pai: id, leitura: true, cwd: c.opcoes.cwd });
  expect(cartao(id)!.leitura).toBeUndefined();

  // Trabalhando: recusa sem mexer em nada.
  await app.enviarMensagem(filha, 'mais uma coisa');
  expect(await app.planoPromocao(filha)).toMatchObject({ pode: false, motivo: expect.stringContaining('trabalhando') });
  expect(await app.promover(filha, '')).toMatchObject({ ok: false, mensagem: expect.stringContaining('trabalhando') });
  expect(f.encerrada).toBe(false);
  f.emitir(resultado());
  await passo();

  const plano = await app.planoPromocao(filha);
  // A base é a branch que o git diz estar no worktree do pai (a transcrição sintética fala em assunto/x).
  expect(plano).toMatchObject({ pode: true, simulado: false, alteracoesDoPai: 0, base: { branch: expect.stringMatching(/^assunto\/arrumar-o-login-/) } });
  const novo = plano.worktree!;
  expect(novo.startsWith(path.join(b.raiz, '.claude', 'worktrees', 'assunto-'))).toBe(true);
  // A confirmação de um plano velho não faz nada (nem encerra a sessão) e devolve o plano de agora.
  expect(await app.promover(filha, 'plano-velho')).toMatchObject({ ok: false, plano: { assinatura: plano.assinatura } });
  expect(f.encerrada).toBe(false);
  const r = await app.promover(filha, plano.assinatura!);
  expect(r).toMatchObject({ ok: true, simulado: false });
  expect(f.encerrada).toBe(true);
  // A cópia está na pasta de projeto do worktree novo, na mesma conta; a original continua onde estava.
  const copia = path.join(b.contaB, 'projects', nomeDaPastaDeProjeto(novo), `${filha}.jsonl`);
  expect(await fs.readFile(copia, 'utf8')).toBe(await fs.readFile(original, 'utf8'));
  expect(await existe(path.join(b.contaA, 'projects', nomeDaPastaDeProjeto(novo)))).toBe(false);

  // O cartão mostra a branch própria e continua ligado ao pai.
  expect(cartao(filha)).toMatchObject({ pai: id, branch: plano.branch, cwd: novo, quadro: true });
  expect(cartao(filha)!.leitura).toBeUndefined();
  expect(cartao(id)!.filhas).toContain(filha);
  const d = (await app.detalhe(filha))!;
  expect(d.sessao).toMatchObject({ leitura: false, viva: false });
  expect(d.acoes.podeRetomar).toBe(true);
  const fio = (await app.fio(filha, {}))!;
  expect(fio.eventos.at(-1)).toMatchObject({ k: 'x', txt: `Promovida: agora escreve em ${plano.branch}, criada no commit ${plano.base!.commit} da branch ${plano.base!.branch}` });
  expect(await fs.readFile(path.join(b.base, 'dados', 'acoes.log'), 'utf8')).toMatch(/"acao":"promover".*"resultado":"feito"/);

  // A próxima mensagem retoma a mesma conversa no worktree novo, com as ferramentas de escrita, e avisa da pasta nova.
  expect(await app.enviarMensagem(filha, 'agora corrija')).toMatchObject({ ok: true });
  const nova = s.sdk.consultas.at(-1)!;
  expect(nova.opcoes).toMatchObject({ resume: filha, cwd: novo });
  expect(nova.opcoes.negadas).toBeUndefined();
  expect(nova.opcoes.env.CLAUDE_CONFIG_DIR).toBe(b.contaB);
  expect(nova.enviadas[0]).toContain(novo);
  expect(nova.enviadas[0]).toContain(plano.branch!);
  expect(nova.enviadas[0]!.endsWith('agora corrija')).toBe(true);
  nova.emitir(resultado());
  await passo();
  await app.enviarMensagem(filha, 'e mais isto');
  expect(nova.enviadas[1]).toBe('e mais isto');
  await app.configurarSessao(filha, { modo: 'acceptEdits' });

  // Já escreve: não promove de novo. E fechar a filha agora leva o worktree e a branch dela.
  expect(await app.promover(filha, plano.assinatura!)).toMatchObject({ ok: false, mensagem: expect.stringContaining('já escreve') });
  nova.emitir(resultado());
  await passo();
  await app.encerrarSessao(filha);
  expect((await app.simularFechar(filha)).itens.find((i) => i.tipo === 'worktree')).toMatchObject({ alvo: novo });
});

test('promover em modo simular só descreve: nada é encerrado, criado nem copiado', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  const { filha } = await comFilha(s, b, false);
  await s.app.parar();
  const antes = await fs.readdir(b.contaB, { recursive: true });
  const sim = await subir(b, { simular: true });
  const plano = await sim.app.planoPromocao(filha);
  expect(plano).toMatchObject({ pode: true, simulado: true });
  const r = await sim.app.promover(filha, plano.assinatura!);
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(r.passos.join('\n')).toContain(plano.branch!);
  expect(await existe(plano.worktree!)).toBe(false);
  expect(await fs.readdir(b.contaB, { recursive: true })).toEqual(antes);
  expect(sim.sdk.consultas).toHaveLength(0);
  expect(sim.cartao(filha)).toMatchObject({ leitura: true });
});

test('filha que vai escrever tem as ferramentas de escrita, no worktree dela', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  const { f } = await comFilha(s, b, true);
  expect(f.opcoes.negadas).toBeUndefined();
  expect(f.opcoes.cwd).not.toBe(s.c.opcoes.cwd);
});

test('bifurcação que responde com erro antes de começar recomeça sem o histórico, como a que sai com erro', async () => {
  const b = await preparar();
  let cwdDoPai = '';
  const { app, sdk, id, c } = await comAssunto(b, {
    aoAbrir: (falsa) => {
      if (falsa.opcoes.bifurcar && falsa.opcoes.cwd !== cwdDoPai) setTimeout(() => falsa.emitir({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['No conversation found with session ID'] }), 5);
    },
  });
  cwdDoPai = c.opcoes.cwd;
  const escrita = await app.criarFilha(id, { mensagem: 'Corrija o teste lento', escreve: true });
  await passo(80);
  const nova = sdk.consultas.at(-1)!;
  expect(nova.opcoes).toMatchObject({ sessionId: escrita.assuntoId });
  expect(nova.opcoes.resume).toBeUndefined();
  expect(nova.enviadas).toEqual(['Objetivo do assunto: Arrumar o login\n\nCorrija o teste lento']);
});

test('em assunto do Quadro, o que a pessoa escreveu aparece como dela também quando vem da transcrição', async () => {
  const b = await preparar();
  const { app, id, cartao } = await comAssunto(b);
  await app.encerrarSessao(id);
  expect((await app.fio(id, {}))!.eventos[0]).toMatchObject({ k: 'u', origem: 'humano' });
  expect(cartao(id)).toMatchObject({ origem: 'interativa' });
  expect((await app.fio(b.externa, {}))!.eventos[0]).toMatchObject({ k: 'u', origem: 'terminal' });
});

// ---------- a âncora do fio: a última mensagem da pessoa ----------

test('a âncora do fio: a página vai até a última mensagem da pessoa, também num capítulo anterior; sem pedido da pessoa, nada', async () => {
  const b = await preparar();
  const ha = (min: number) => new Date(Date.now() - min * 60_000);
  // 1. Conversa longa aberta por fora: o pedido da pessoa e 80 mensagens do Claude depois (mais que uma página).
  const longa = sessaoSintetica({ cwd: b.raiz, branch: 'main', entrypoint: 'cli', inicio: ha(70).toISOString() });
  const linhas: object[] = [longa.usuario('pedido antigo', { origem: 'terminal' }), longa.assistente({ texto: 'ok' }), longa.usuario('o pedido da pessoa', { origem: 'terminal' })];
  for (let n = 1; n <= 80; n += 1) linhas.push(longa.assistente({ texto: `passo ${n}` }));
  await escreverSessao(b.contaA, { id: longa.id, mtime: ha(30), linhas });
  // 2. O pedido da pessoa, a compactação e só o Claude no capítulo novo.
  const partida = sessaoSintetica({ cwd: b.raiz, branch: 'main', entrypoint: 'cli', inicio: ha(60).toISOString() });
  await escreverSessao(b.contaA, {
    id: partida.id,
    mtime: ha(20),
    linhas: [partida.usuario('antes da compactação', { origem: 'terminal' }), partida.assistente({ texto: 'r1' }), partida.compactacao(), partida.resumoCompactacao(), partida.assistente({ texto: 'r2' }), partida.assistente({ texto: 'r3' })],
  });
  // 3. Só o pedido automático (uma sessão sem tela).
  const auto = sessaoSintetica({ cwd: b.raiz, branch: 'main', entrypoint: 'sdk-ts', inicio: ha(50).toISOString() });
  await escreverSessao(b.contaA, { id: auto.id, mtime: ha(10), linhas: [auto.usuario('brief', { origem: 'sdk' }), auto.assistente({ texto: 'feito' })] });
  const { app } = await subir(b);

  const semAncora = (await app.fio(longa.id, {}))!;
  expect(semAncora.eventos).toHaveLength(60);
  expect('ancora' in semAncora).toBe(false);
  const f = (await app.fio(longa.id, { ancora: true }))!;
  expect(f.eventos[0]).toMatchObject({ k: 'u', txt: 'o pedido da pessoa' });
  expect(f.eventos).toHaveLength(81);
  expect(f.ancora).toEqual({ capitulo: 0, id: f.eventos[0]!.id, depois: 80, mensagens: 80 });
  expect(f.haAnteriores).toBe(true);
  // As páginas anteriores não levam âncora.
  expect('ancora' in (await app.fio(longa.id, { ancora: true, antes: f.proximoAntes! }))!).toBe(false);

  const p = (await app.fio(partida.id, { ancora: true }))!;
  expect(p.capitulo).toBe(1);
  expect(tipos(p.eventos)).toBe('caa');
  const doCapitulo = (await app.fio(partida.id, { capitulo: 0, ancora: true }))!;
  expect(p.ancora).toEqual({ capitulo: 0, id: doCapitulo.eventos[0]!.id, depois: 3, mensagens: 3 });
  expect(doCapitulo.eventos[0]).toMatchObject({ k: 'u', txt: 'antes da compactação' });
  expect(doCapitulo.ancora).toMatchObject({ capitulo: 0, id: doCapitulo.eventos[0]!.id });

  expect((await app.fio(auto.id, { ancora: true }))!.ancora).toBeNull();
});

test('a âncora do fio na sessão viva do Quadro: a mensagem que a pessoa mandou pelo painel, e a da transcrição depois de reiniciar', async () => {
  const b = await preparar();
  const { app, id, c } = await comAssunto(b);
  const vivo = (await app.fio(id, { ancora: true }))!;
  expect(vivo.vivo).toBe(true);
  // (A transcrição sintética tem data de antes da sessão viva: o mesmo pedido aparece também na parte lida do arquivo.)
  const primeira = vivo.eventos.findLast((e) => e.k === 'u')!;
  expect(primeira.id).toMatch(/^v/);
  expect(vivo.ancora).toEqual({ capitulo: 0, id: primeira.id, depois: 1, mensagens: 1 });
  // A mensagem seguinte passa a ser a âncora; o que o Claude faz depois dela conta.
  expect(await app.enviarMensagem(id, 'e os testes?')).toMatchObject({ ok: true });
  c.emitir(inicio('claude-haiku-5-5'));
  c.emitir(assistente([{ type: 'text', text: 'Rodando.' }, { type: 'tool_use', id: 'u1', name: 'Bash', input: { command: 'npm test' } }]));
  await passo();
  const depois = (await app.fio(id, { ancora: true }))!;
  const segunda = depois.eventos.findLast((e) => e.k === 'u')!;
  expect(segunda).toMatchObject({ txt: 'e os testes?' });
  expect(depois.ancora).toEqual({ capitulo: 0, id: segunda.id, depois: 2, mensagens: 1 });
  c.emitir(resultado());
  await passo();
  await app.parar();
  // Sem a sessão viva, a âncora sai da transcrição: o pedido que chegou "pelo SDK" é o que a pessoa escreveu.
  const { app: novo } = await subir(b);
  const lido = (await novo.fio(id, { ancora: true }))!;
  expect(lido.eventos[0]).toMatchObject({ k: 'u', txt: 'Arrumar o login', origem: 'humano' });
  expect(lido.ancora).toEqual({ capitulo: 0, id: lido.eventos[0]!.id, depois: 1, mensagens: 1 });
});

test('fechar assunto: a sessão viva segura o worktree, o plano diz quais estão vivas e arquivar encerra as sessões da família', async () => {
  const b = await preparar();
  const { app, id, c } = await comAssunto(b);
  const plano = await app.simularFechar(id);
  expect(plano.sessoesVivas).toEqual([{ id, titulo: 'Arrumar o login', emTurno: false }]);
  expect(plano.itens.find((i) => i.tipo === 'worktree')).toMatchObject({ acao: 'manter', motivo: expect.stringContaining('viva no Quadro') });
  const r = await app.confirmarFechar(id, plano.assinatura);
  expect(r).toMatchObject({ executado: true, arquivado: true });
  expect(c.encerrada).toBe(true);
  expect((await app.detalhe(id))!.sessao).toMatchObject({ viva: false });
  expect(await existe(c.opcoes.cwd)).toBe(true);
});

test('objetivo editado depois vai para a sessão junto com a próxima mensagem, sem abrir turno sozinho', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  const { app, id, c } = s;
  const { filha, f } = await comFilha(s, b, false);
  await app.fixarObjetivo(id, 'Arrumar o login e o cadastro');
  expect(c.enviadas).toEqual(['Arrumar o login']);
  await app.enviarMensagem(id, 'continue');
  expect(c.enviadas.at(-1)).toBe('O objetivo do assunto agora é: Arrumar o login e o cadastro\n\ncontinue');
  await app.enviarMensagem(id, 'e depois?');
  expect(c.enviadas.at(-1)).toBe('e depois?');
  // A filha herda o objetivo do assunto raiz: recebe o novo com a próxima mensagem dela.
  await app.enviarMensagem(filha, 'siga');
  expect(f.enviadas.at(-1)).toBe('O objetivo do assunto agora é: Arrumar o login e o cadastro\n\nsiga');
});

test('"Novo assunto" aceita o caminho de uma pasta: o checkout dela serve mesmo sem sessão nenhuma, a pasta sem git roda nela mesma, e o que não existe ou não é pasta é recusado com o motivo', async () => {
  const b = await preparar();
  const { app, sdk } = await subir(b);
  const outro = await repoGit({ remoto: 'https://github.com/acme/novo.git', nome: 'novo' });
  const raiz = await fs.realpath(outro.raiz);
  expect(app.opcoesNovoAssunto().repos.map((r) => r.chave)).not.toContain('acme/novo');
  const arquivo = path.join(b.base, 'arquivo.txt');
  await fs.writeFile(arquivo, 'x');
  for (const [ruim, motivo] of [['/nao/existe', /não existe/], ['~/nao-existe', /não existe/], [arquivo, /não uma pasta/], ['relativo/x', /Não achei/], ['../loja', /Não achei/], ['', /Não achei/]] as const) {
    expect(await app.criarAssunto({ objetivo: 'Começar', repo: ruim, contaId: 'B2' }), ruim).toMatchObject({ ok: false, mensagem: expect.stringMatching(motivo) });
  }
  expect(sdk.consultas).toHaveLength(0);
  await confiarNo(app, raiz);
  const r = await app.criarAssunto({ objetivo: 'Começar', repo: raiz, contaId: 'B2' });
  expect(r).toMatchObject({ ok: true, simulado: false });
  expect(sdk.consultas[0]!.opcoes.cwd.startsWith(path.join(raiz, '.claude', 'worktrees'))).toBe(true);
  expect(app.quadro({ headless: true, dias: null }).assuntos.find((a) => a.id === r.assuntoId)!.repo.chave).toBe('acme/novo');
  const semGit = path.join(b.base, 'so-uma-pasta');
  await fs.mkdir(semGit);
  await confiarNo(app, semGit);
  const direto = await app.criarAssunto({ objetivo: 'Organizar', repo: semGit, contaId: 'B2' });
  expect(direto).toMatchObject({ ok: true });
  expect(sdk.consultas[1]!.opcoes.cwd).toBe(await fs.realpath(semGit));
  expect(app.quadro({ headless: true, dias: null }).assuntos.find((a) => a.id === direto.assuntoId)).toMatchObject({ branch: null, repo: { raiz: null } });
});

test('trocar de conta, continuar e criar assunto só com a conta que veio no pedido: conta desconhecida é recusada', async () => {
  const b = await preparar();
  const s = await comAssunto(b);
  expect(await s.app.criarAssunto({ objetivo: 'x', repo: 'acme/loja', contaId: 'nao-existe' })).toMatchObject({ ok: false });
  await expect(s.app.trocarConta(s.id, 'nao-existe')).rejects.toThrow(/conta desconhecida/);
});
