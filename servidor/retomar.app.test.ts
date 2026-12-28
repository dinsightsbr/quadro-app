// "Retomar" a sessão interrompida pelo reinício, na aplicação e pela rota de sempre da mensagem: o Quadro
// reinicia com a tarefa em segundo plano viva, a sessão aparece em "Espera você" (o item `retomar`) e o cartão depende da
// pessoa; o clique manda "Retome de onde parou." por `POST /api/assuntos/<id>/mensagem`, a mensagem chega à sessão com o
// aviso na frente e o aviso sai (o item e o estado somem). Nada é mandado sem o pedido: a partida não retoma ninguém.
// SDK de mentira, git de verdade num repositório temporário.

import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { MENSAGEM_RETOMAR } from '../compartilhado/interrompida.ts';
import { confiarEm, escreverSessao, esperarAte, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso, tarefaComecou } from '../testes/sdkFalso.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { entradaAberta } from '../testes/entrada.ts';

const apps: App[] = [];
const servidores: http.Server[] = [];
afterEach(async () => {
  for (const s of servidores.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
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

async function subir(base: string) {
  const sdk = sdkFalso();
  const cfg = lerConfig({ QUADRO_ISESSIONS: path.join(base, 'iSessions'), QUADRO_DADOS: path.join(base, 'dados'), QUADRO_OCIOSA_MIN: '0', QUADRO_WEB: path.join(base, 'web'), QUADRO_REGISTRO_APP: '0', QUADRO_CHAVES: '0', QUADRO_SOQUETE: '0' }, base);
  const app = await criarApp(cfg, { rodar, home: base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH } });
  apps.push(app);
  await app.ciclo();
  const cartao = (id: string) => app.quadro({ headless: true, dias: null }).assuntos.find((a) => a.id === id);
  return { app, sdk, cfg, cartao };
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

/** Um Quadro "de antes" abre a sessão, que fica esperando a tarefa em segundo plano, e para: a tarefa morre com ele. */
async function interromper() {
  const { base, conta } = await preparar();
  const antes = await subir(base);
  const id = (await antes.app.criarAssunto({ objetivo: 'Publicar o catálogo', repo: 'acme/loja', contaId: 'B2' })).assuntoId!;
  const c = antes.sdk.consultas[0]!;
  c.emitir(inicio('claude-haiku-5-5'));
  c.emitir(assistente([{ type: 'text', text: 'Rodando os testes.' }]));
  c.emitir(tarefaComecou('b1', 'Wait until both test suites finish'));
  c.emitir(resultado());
  await passo();
  const s = sessaoSintetica({ id, cwd: c.opcoes.cwd, branch: 'assunto/x', entrypoint: 'sdk-ts', inicio: new Date(Date.now() - 20 * 60_000).toISOString() });
  const linhas: (object | string)[] = [s.usuario('Publicar o catálogo', { origem: 'sdk' }), s.assistente({ texto: 'Rodando os testes.' })];
  await escreverSessao(conta, { id, mtime: new Date(Date.now() - 10 * 60_000), linhas });
  const estado = async () => JSON.parse(await fs.readFile(path.join(base, 'dados', 'estado.json'), 'utf8')).assuntos[id];
  await esperarAte(async () => (await estado()).sdk.segundoPlano?.length === 1, { descricao: 'a tarefa viva gravada' });
  await antes.app.parar();
  return { base, conta, id, s, linhas, estado };
}

test('o reinício com a tarefa viva põe a sessão em "Espera você"; o "Retomar" pela rota da mensagem leva o aviso e o limpa', async () => {
  const { base, id, estado } = await interromper();

  // O Quadro voltou: nada foi mandado à sessão sozinho, e o caso aparece como dependendo da pessoa.
  const { app, sdk, cfg, cartao } = await subir(base);
  expect(sdk.consultas).toHaveLength(0);
  expect(cartao(id)).toMatchObject({ estado: 'esperando', interrompida: { motivo: 'reinicio', tarefas: ['Wait until both test suites finish'] }, precisa: [{ tipo: 'retomar' }] });

  const servidor = criarServidorHttp(app, cfg, { entrada: entradaAberta });
  servidores.push(servidor);
  const { port } = await escutar(servidor, 0);
  const r = await pedir(port, `/api/assuntos/${id}/mensagem`, { texto: MENSAGEM_RETOMAR });
  expect(r.status).toBe(200);
  expect(JSON.parse(r.corpo)).toMatchObject({ ok: true, simulado: false });
  expect(sdk.consultas[0]!.enviadas).toEqual([
    `Aviso do Quadro: o Quadro reiniciou; a tarefa em segundo plano «Wait until both test suites finish» foi interrompida; confira o que ela deixou (logs, PRs) antes de seguir.\n\n${MENSAGEM_RETOMAR}`,
  ]);
  expect((await estado()).sdk.avisoInterrompidas).toBeUndefined();
  expect(cartao(id)!.interrompida).toBeUndefined();
  expect(cartao(id)!.estado).toBe('trabalhando');
});

test('a sessão retomada por fora do Quadro (claude -p --resume): só o turno terminado depois do aviso tira a faixa, o "Espera você" e o aviso do estado', async () => {
  const { base, conta, id, s, linhas, estado } = await interromper();
  const { app, sdk, cartao } = await subir(base);
  const aviso = (await estado()).sdk.avisoInterrompidas;
  expect(aviso).toMatchObject({ tarefas: ['Wait until both test suites finish'] });
  const interrompida = { estado: 'esperando', interrompida: { motivo: 'reinicio' }, precisa: [{ tipo: 'retomar' }] };
  expect(cartao(id)).toMatchObject(interrompida);

  // Outro programa retoma a sessão por fora (`claude -p --resume`): a transcrição anda sem passar pelo Quadro.
  s.ctx.entrypoint = 'sdk-cli';
  const depois = (seg: number) => new Date(Date.parse(aviso.em) + seg * 1000).toISOString();
  const mudar = async (...novas: (object | string)[]) => {
    linhas.push(...novas);
    await escreverSessao(conta, { id, linhas });
    await app.ciclo();
  };

  // A transcrição que não se lê (a linha cortada no meio): o aviso fica.
  await mudar('{"type":"assistant","message":{"role":"assistant","stop_reason":"end_tu');
  expect(cartao(id)).toMatchObject(interrompida);
  // O turno de depois começou, mas não terminou: o aviso fica.
  await mudar(s.usuario('Confira os testes e siga.', { origem: 'sdk', em: depois(60) }));
  expect(cartao(id)).toMatchObject(interrompida);
  expect((await estado()).sdk.avisoInterrompidas).toEqual(aviso);

  // O turno terminou depois do aviso: a sessão seguiu sem ele, e ele sai da faixa, do rótulo, do "Espera você" e do estado.
  await mudar(s.assistente({ texto: 'TUDO PRONTO', em: depois(120) }));
  expect(cartao(id)!.interrompida).toBeUndefined();
  expect(cartao(id)!.precisa).toBeUndefined();
  expect(cartao(id)!.estado).toBe('parada');
  const salvo = await estado();
  expect(salvo.sdk.avisoInterrompidas).toBeUndefined();
  // O fio diz o que aconteceu, uma vez só.
  expect(salvo.notas.at(-1).txt).toBe('A sessão terminou um turno fora do Quadro depois da interrupção: o aviso saiu.');
  await app.ciclo();
  expect((await estado()).notas).toHaveLength(salvo.notas.length);
  // Nada foi mandado à sessão pelo Quadro.
  expect(sdk.consultas).toHaveLength(0);
});
