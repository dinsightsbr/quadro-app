// A entrada pela rede: quem não entrou leva 401; o link vira uma sessão por `POST /api/entrar`, com a origem certa; o
// cookie só vale para a página do próprio Quadro; o repasse e o `/par` não o conhecem. Os tokens são textos de teste.

import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import type { App } from './app.ts';
import { lerConfig } from './config.ts';
import { criarServidorHttp, escutar } from './http.ts';
import type { Ligacao } from './maquinas/par.ts';
import { entradaDe } from '../testes/entrada.ts';
import { ligacaoPelaPorta } from '../testes/ponte.ts';

const TOKEN = 'a'.repeat(43);
const TOKEN_DO_PAR = 'token-falso-do-teste-par';

const abertos: http.Server[] = [];
const pontes: Ligacao[] = [];
/** O que as rotas dos bytes receberam. */
const pedidosAoApp: string[] = [];
afterEach(async () => {
  for (const p of pontes.splice(0)) await p.parar();
  for (const s of abertos.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
});

type Resposta = { status: number; cabecalhos: http.IncomingHttpHeaders; corpo: string };

function pedir(porta: number, caminho: string, cabecalhos: Record<string, string> = {}, metodo: 'GET' | 'POST' = 'GET', dados: object = {}): Promise<Resposta> {
  return new Promise((resolve, reject) => {
    const corpo = metodo === 'POST' ? JSON.stringify(dados) : undefined;
    const req = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: caminho, headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...cabecalhos } }, (res) => {
      const pedacos: Buffer[] = [];
      res.on('data', (p: Buffer) => pedacos.push(p));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, cabecalhos: res.headers, corpo: Buffer.concat(pedacos).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(corpo);
  });
}

/** A "outra máquina" do repasse: só anota os cabeçalhos que chegaram. */
async function outraMaquina() {
  const recebidos: http.IncomingHttpHeaders[] = [];
  const s = http.createServer((req, res) => {
    recebidos.push(req.headers);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
  abertos.push(s);
  return { porta: (await escutar(s, 0)).port, recebidos };
}

async function subir(portaDoPar = 1) {
  const base = await pastaTemp();
  const web = path.join(base, 'web');
  await fs.mkdir(web, { recursive: true });
  await fs.writeFile(path.join(web, 'index.html'), '<!doctype html><title>Quadro</title>');
  const cfg = lerConfig({ QUADRO_WEB: web, QUADRO_DADOS: path.join(base, 'dados') }, base, 'darwin');
  cfg.soquete = null;
  const ligacao = ligacaoPelaPorta(portaDoPar);
  pontes.push(ligacao);
  const app = {
    saude: () => ({ ok: true, simular: false, versao: 'teste' }),
    aoMudar: () => () => {},
    limparPosicoes: async () => {},
    artefato: async (_id: string, c: string) => (pedidosAoApp.push(c), { tipo: 'html', mime: 'text/html; charset=utf-8', dados: Buffer.from('<p>oi') }),
    anexos: { ler: async (_id: string, anexo: string) => (pedidosAoApp.push(anexo), { nome: 'a.png', imagem: 'image/png', dados: Buffer.from('x') }) },
    maquinas: {
      acesso: async (nome: string) => ({ nome, soquete: await ligacao.soquete(), token: TOKEN_DO_PAR }),
      parDoToken: () => null,
    },
  } as unknown as App;
  const local = criarServidorHttp(app, cfg, { entrada: entradaDe(TOKEN) });
  abertos.push(local);
  return { local: (await escutar(local, 0)).port };
}

const script = { authorization: `Bearer ${TOKEN}` };
const daPagina = (porta: number) => ({ origin: `http://127.0.0.1:${porta}`, 'sec-fetch-site': 'same-origin' });

/** Pede o link como `npm run entrar` e troca a chave como a página. */
async function entrar(porta: number): Promise<{ chave: string; cookie: string; dentro: { cookie: string; 'x-quadro-segredo': string } }> {
  const { chave } = JSON.parse((await pedir(porta, '/api/entrar/link', script, 'POST')).corpo) as { chave: string };
  const r = await pedir(porta, '/api/entrar', daPagina(porta), 'POST', { chave });
  expect(r.status).toBe(200);
  const cookie = r.cabecalhos['set-cookie']![0]!.split(';')[0]!;
  const { segredo } = JSON.parse(r.corpo) as { segredo: string };
  expect(segredo).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(JSON.stringify(r.cabecalhos)).not.toContain(segredo);
  // `dentro`: o que a página manda, o cookie e o segredo dela.
  return { chave, cookie, dentro: { cookie, 'x-quadro-segredo': segredo } };
}

test('sem nada, a API responde 401 e diz o que rodar; a página abre sem credencial', async () => {
  const { local } = await subir();
  const r = await pedir(local, '/api/saude');
  expect(r.status).toBe(401);
  expect(JSON.parse(r.corpo)).toMatchObject({ entrar: true, erro: expect.stringContaining('npm run entrar') });
  expect((await pedir(local, '/')).status).toBe(200);
  expect((await pedir(local, '/api/saude', script)).status).toBe(200);
  expect((await pedir(local, '/api/saude', { authorization: `Bearer ${'b'.repeat(43)}` })).status).toBe(401);
});

test('o link vira sessão: a chave vale uma vez, o cookie abre a API e "sair" o encerra', async () => {
  const { local } = await subir();
  const { chave, dentro } = await entrar(local);
  expect((await pedir(local, '/api/saude', dentro)).status).toBe(200);
  expect((await pedir(local, '/api/entrar', daPagina(local), 'POST', { chave })).status).toBe(403);
  const sair = await pedir(local, '/api/sair', { ...dentro, ...daPagina(local) }, 'POST');
  expect([sair.status, sair.cabecalhos['set-cookie']?.[0]]).toEqual([200, expect.stringContaining('Max-Age=0')]);
  expect((await pedir(local, '/api/saude', dentro)).status).toBe(401);
});

test('o cookie que outra porta desta máquina recebeu não abre nada, nem com a origem forjada: falta o segredo', async () => {
  const la = await outraMaquina();
  const { local } = await subir(la.porta);
  const { cookie, dentro } = await entrar(local);
  for (const roubado of [{ cookie }, { cookie, 'x-quadro-segredo': 'x'.repeat(43) }, { 'x-quadro-segredo': dentro['x-quadro-segredo'] }] as Record<string, string>[]) {
    for (const [caminho, metodo] of [['/api/saude', 'GET'], ['/api/eventos', 'GET'], ['/api/m/servidor/quadro', 'GET'], ['/api/posicoes/limpar', 'POST'], ['/api/sair', 'POST'], ['/api/bilhete', 'POST']] as const) {
      const r = await pedir(local, caminho, { ...roubado, ...daPagina(local) }, metodo);
      expect([Object.keys(roubado), caminho, r.status, JSON.parse(r.corpo).entrar]).toEqual([Object.keys(roubado), caminho, 401, true]);
    }
  }
  expect(la.recebidos).toEqual([]);
});

const ID = '11111111-1111-4111-8111-111111111111';
const ARTEFATO = `/api/assuntos/${ID}/artefato?c=docs%2Ftela.html`;
const ANEXO = `/api/assuntos/${ID}/anexos/22222222-2222-4222-8222-222222222222`;

test('bilhete: com o cookie, abre só aquele artefato ou anexo, só por GET; nada mais aceita bilhete', async () => {
  const { local } = await subir();
  const [a, b] = [await entrar(local), await entrar(local)];
  const pedirBilhete = (caminho: unknown, credencial: Record<string, string> = a.dentro) => pedir(local, '/api/bilhete', { ...credencial, ...daPagina(local) }, 'POST', { caminho });
  for (const caminho of [ARTEFATO, ANEXO]) {
    const r = await pedirBilhete(caminho);
    const { endereco, valeMs } = JSON.parse(r.corpo) as { endereco: string; valeMs: number };
    const bilhete = /bilhete=([A-Za-z0-9_-]{43})$/.exec(endereco)![1]!;
    expect([r.status, endereco, valeMs]).toEqual([200, `${caminho}${caminho.includes('?') ? '&' : '?'}bilhete=${bilhete}`, 60_000]);
    const abrir = async (url: string, cabecalhos: Record<string, string> = { cookie: a.cookie }, metodo: 'GET' | 'POST' = 'GET') => (await pedir(local, url, cabecalhos, metodo)).status;
    expect(await abrir(endereco)).toBe(200);
    // Sem o cookie, com o de outra sessão, por POST, ou noutro caminho: nada.
    expect(await abrir(endereco, {})).toBe(401);
    expect(await abrir(endereco, { cookie: b.cookie })).toBe(401);
    expect(await abrir(endereco, { cookie: a.cookie, ...daPagina(local) }, 'POST')).toBe(401);
    for (const outro of [`/api/saude?bilhete=${bilhete}`, `/api/quadro?bilhete=${bilhete}`, `/api/assuntos/${ID}/artefato?c=outra.html&bilhete=${bilhete}`, `/api/assuntos/${ID}/anexos/33333333-3333-4333-8333-333333333333?bilhete=${bilhete}`, `/api/m/servidor${caminho.slice(4)}${caminho.includes('?') ? '&' : '?'}bilhete=${bilhete}`]) {
      const recusa = await pedir(local, outro, { cookie: a.cookie });
      expect([outro, recusa.status, JSON.parse(recusa.corpo)]).toEqual([outro, 401, { erro: expect.stringContaining('Este endereço venceu') }]);
    }
    // De outro site, o bilhete certo com o cookie certo também não entra.
    expect(await abrir(endereco, { cookie: a.cookie, 'sec-fetch-site': 'same-site' })).toBe(403);
    // A rota do artefato recebe a consulta sem o bilhete.
    expect(pedidosAoApp.at(-1)).not.toContain('bilhete');
  }
  for (const ruim of ['/api/saude', '/api/quadro', `/api/assuntos/${ID}`, `/api/assuntos/${ID}/terminal/saida`, '/', 'http://mau.example/api/assuntos/x/artefato', `${ARTEFATO}&bilhete=${'x'.repeat(43)}`, '', 7, null]) expect([ruim, (await pedirBilhete(ruim)).status]).toEqual([ruim, 400]);
  expect((await pedirBilhete(ARTEFATO, script)).status).toBe(400);
  expect((await pedir(local, '/api/bilhete', { cookie: a.cookie, ...daPagina(local) }, 'POST', { caminho: ARTEFATO })).status).toBe(401);
});

test('entrar exige a origem certa, e o link só sai para quem tem o token local', async () => {
  const { local } = await subir();
  const { dentro } = await entrar(local);
  const link = JSON.parse((await pedir(local, '/api/entrar/link', script, 'POST')).corpo) as { porta: number; chave: string };
  // Só a porta e a chave: quem monta o endereço é o script.
  expect(link).toEqual({ porta: local, chave: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), expiraEm: expect.any(String) });
  const { chave } = link;
  for (const cabecalhos of [{}, { origin: 'http://evil.example' }, { origin: 'null' }, { origin: `http://127.0.0.1:${local + 1}` }, { origin: `http://127.0.0.1:${local}`, 'sec-fetch-site': 'same-site' }] as Record<string, string>[]) {
    expect([cabecalhos, (await pedir(local, '/api/entrar', cabecalhos, 'POST', { chave })).status]).toEqual([cabecalhos, 403]);
  }
  // Nenhuma das recusas gastou a chave.
  expect((await pedir(local, '/api/entrar', daPagina(local), 'POST', { chave })).status).toBe(200);
  expect((await pedir(local, '/api/entrar/link', {}, 'POST')).status).toBe(401);
  expect((await pedir(local, '/api/entrar/link', { ...dentro, ...daPagina(local) }, 'POST')).status).toBe(403);
  expect((await pedir(local, '/api/sair/todos', { ...dentro, ...daPagina(local) }, 'POST')).status).toBe(403);
  expect((await pedir(local, '/api/entrar', daPagina(local))).status).toBe(405);
});

test('sair de todos, pelo token, encerra as sessões de todos os navegadores', async () => {
  const { local } = await subir();
  const dentro = [(await entrar(local)).dentro, (await entrar(local)).dentro];
  expect(JSON.parse((await pedir(local, '/api/sair/todos', script, 'POST')).corpo)).toEqual({ ok: true, sessoes: 2 });
  for (const c of dentro) expect((await pedir(local, '/api/saude', c)).status).toBe(401);
  // O token de antes também deixou de valer.
  expect((await pedir(local, '/api/saude', script)).status).toBe(401);
});

test('de outro site ou de outra porta (Sec-Fetch-Site), nada entra em /api, com cookie, com token ou sem nada', async () => {
  const { local } = await subir();
  const { dentro } = await entrar(local);
  for (const site of ['same-origin', 'none']) expect((await pedir(local, '/api/saude', { ...dentro, 'sec-fetch-site': site })).status, site).toBe(200);
  for (const site of ['same-site', 'cross-site', 'qualquer']) {
    for (const credencial of [dentro, script, {}] as Record<string, string>[]) expect((await pedir(local, '/api/saude', { ...credencial, 'sec-fetch-site': site })).status, site).toBe(403);
  }
});

test('pelo cookie, POST sem Origin é recusado; pelo token, passa (é um script daqui); Origin de fora, nunca', async () => {
  const { local } = await subir();
  const { dentro } = await entrar(local);
  const limpar = async (cabecalhos: Record<string, string>) => (await pedir(local, '/api/posicoes/limpar', cabecalhos, 'POST')).status;
  expect(await limpar(dentro)).toBe(403);
  expect(await limpar({ ...dentro, origin: 'http://evil.example' })).toBe(403);
  expect(await limpar({ ...dentro, ...daPagina(local) })).toBe(200);
  expect(await limpar(script)).toBe(200);
  expect(await limpar({ ...script, origin: 'http://evil.example' })).toBe(403);
});

test('nenhuma resposta traz o token local nem a sessão, fora a de quem entra', async () => {
  const { local } = await subir();
  const { cookie, dentro } = await entrar(local);
  for (const [caminho, cabecalhos] of [['/api/saude', dentro], ['/api/saude', { cookie: `quadro_app_token=${TOKEN}` }], ['/', dentro]] as const) {
    const r = await pedir(local, caminho, cabecalhos);
    const tudo = JSON.stringify(r.cabecalhos) + r.corpo;
    expect(r.cabecalhos['set-cookie']).toBeUndefined();
    expect(tudo).not.toContain(TOKEN);
    expect(tudo).not.toContain(cookie.split('=')[1]);
    expect(tudo).not.toContain(dentro['x-quadro-segredo']);
  }
});

test('o repasse a outra máquina não leva o cookie nem o segredo (credencial não viaja): lá chega só o token do par', async () => {
  const la = await outraMaquina();
  const { local } = await subir(la.porta);
  const { cookie, dentro } = await entrar(local);
  const r = await pedir(local, '/api/m/servidor/quadro', { ...dentro, cookie: `${cookie}; tema=escuro` });
  expect(r.status).toBe(200);
  expect(la.recebidos).toHaveLength(1);
  expect(la.recebidos[0]!.cookie).toBeUndefined();
  expect(la.recebidos[0]!.authorization).toBe(`Bearer ${TOKEN_DO_PAR}`);
  expect(JSON.stringify(la.recebidos[0])).not.toContain(TOKEN);
  expect(JSON.stringify(la.recebidos[0])).not.toContain(dentro['x-quadro-segredo']);
  expect((await pedir(local, '/api/m/servidor/quadro')).status).toBe(401);
  expect(la.recebidos).toHaveLength(1);
});

test('no /par, nem a sessão nem o token local valem: só o token de um par', async () => {
  const { local } = await subir();
  const { dentro } = await entrar(local);
  expect((await pedir(local, '/par/api/saude', dentro)).status).toBe(401);
  expect((await pedir(local, '/par/api/saude', script)).status).toBe(401);
});
