// O repasse a uma máquina pareada que foi tomada: ela responde o que quiser, e nada vira página, script nem redirecionamento
// na origem do Quadro. E o que o navegador diz que vai fazer com a resposta (`Sec-Fetch-Dest`), daqui e de lá.

import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, expect, test } from 'vitest';
import { entradaAberta } from '../testes/entrada.ts';
import { pastaTemp } from '../testes/apoio.ts';
import { cspDoArtefato } from './abas/arquivo.ts';
import type { App } from './app.ts';
import { lerConfig } from './config.ts';
import { CABECALHOS_DA_API, POLITICA_CSP } from './csp.ts';
import { criarServidorHttp, escutar } from './http.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const ANEXO = `/api/m/servidor/assuntos/${ID}/anexos/22222222-2222-4222-8222-222222222222`;
const ARTEFATO = `/api/m/servidor/assuntos/${ID}/artefato?c=`;
const DA_API = "default-src 'none'; sandbox";

const abertos: http.Server[] = [];
const pastas: string[] = [];
afterEach(async () => {
  for (const s of abertos.splice(0)) {
    s.closeAllConnections();
    await new Promise((ok) => s.close(ok));
  }
  for (const p of pastas.splice(0)) await fs.rm(p, { recursive: true, force: true });
});

type Resposta = { status: number; cabecalhos: http.IncomingHttpHeaders; corpo: Buffer };
type DeLa = { status?: number; cabecalhos?: Record<string, string | string[]>; corpo?: string | Buffer };

async function subir() {
  // O caminho de um soquete Unix é curto: a pasta dele fica em /tmp.
  const curta = await fs.mkdtemp('/tmp/q-');
  pastas.push(curta);
  const soquete = path.join(curta, 'par.sock');
  let deLa: DeLa = {};
  const recebidos: string[] = [];
  const par = http.createServer((req, res) => {
    recebidos.push(req.url ?? '');
    res.writeHead(deLa.status ?? 200, deLa.cabecalhos ?? {});
    res.end(deLa.corpo ?? '');
  });
  abertos.push(par);
  await new Promise<void>((ok) => par.listen(soquete, ok));
  const web = path.join(await pastaTemp(), 'web');
  await fs.mkdir(web, { recursive: true });
  await fs.writeFile(path.join(web, 'index.html'), '<!doctype html><title>Quadro</title>');
  const cfg = { ...lerConfig({ QUADRO_SIMULAR: '1', QUADRO_WEB: web }, '/tmp'), soquete: null };
  const app = {
    saude: () => ({ ok: true }),
    aoMudar: () => () => {},
    anexos: { ler: async () => ({ nome: 'a.png', imagem: 'image/png', dados: Buffer.from('x') }) },
    artefato: async () => ({ tipo: 'html', mime: 'text/html; charset=utf-8', dados: Buffer.from('<p>oi') }),
    maquinas: { acesso: async () => ({ nome: 'servidor', soquete, token: 'token-falso-do-par' }), parDoToken: (a: string | undefined) => (a === 'Bearer par' ? { nome: 'x' } : null) },
  };
  const s = criarServidorHttp(app as unknown as App, cfg, { entrada: entradaAberta });
  abertos.push(s);
  const { port } = await escutar(s, 0);
  const pedir = (caminho: string, cabecalhos: Record<string, string> = {}): Promise<Resposta> =>
    new Promise((ok, no) => {
      const r = http.get({ host: '127.0.0.1', port, path: caminho, headers: cabecalhos, agent: false }, (res) => {
        const partes: Buffer[] = [];
        const fim = () => ok({ status: res.statusCode ?? 0, cabecalhos: res.headers, corpo: Buffer.concat(partes) });
        res.on('data', (p: Buffer) => {
          partes.push(p);
          if (String(res.headers['content-type']).startsWith('text/event-stream')) {
            fim();
            r.destroy();
          }
        });
        res.on('end', fim);
      });
      r.on('error', no);
    });
  return { pedir, recebidos, responder: (r: DeLa) => void (deLa = r) };
}

test('página, script, estilo, SVG, bytes ou nada declarado: 502 em JSON, sem um byte do que veio de lá', async () => {
  const s = await subir();
  const tipos = ['text/html', 'text/html; charset=utf-8', 'text/javascript', 'application/javascript', 'module', 'text/css', 'image/svg+xml', 'image/png', 'application/xhtml+xml', 'text/xml', 'text/plain', 'application/octet-stream', 'application/pdf', 'application/json+html', 'text/html;application/json', ''];
  for (const tipo of tipos) {
    s.responder({ cabecalhos: tipo ? { 'content-type': tipo } : {}, corpo: '<script>mau()</script>' });
    const r = await s.pedir('/api/m/servidor/quadro');
    expect([tipo, r.status, r.cabecalhos['content-type'], r.cabecalhos['content-security-policy']]).toEqual([tipo, 502, 'application/json; charset=utf-8', DA_API]);
    expect(JSON.parse(r.corpo.toString())).toEqual({ erro: expect.stringContaining('A máquina servidor respondeu com algo que o Quadro não repassa') });
  }
});

test('o JSON e os eventos passam, com os cabeçalhos daqui: os de lá (cookie, política, destino) ficam para trás', async () => {
  const s = await subir();
  const maus = { 'content-security-policy': "script-src *", 'set-cookie': ['quadro_app_token=x; Path=/'], location: 'http://mau.example/', 'x-content-type-options': 'off', 'cross-origin-resource-policy': 'cross-origin', 'content-disposition': 'inline', refresh: '0;url=http://mau.example', 'service-worker-allowed': '/', link: '</x>; rel=preload' };
  s.responder({ cabecalhos: { ...maus, 'content-type': 'application/json; charset=utf-16; x=<script>', etag: 'sem aspas <x>' }, corpo: '{"a":1}' });
  const json = await s.pedir('/api/m/servidor/quadro');
  expect([json.status, json.corpo.toString()]).toEqual([200, '{"a":1}']);
  const { date: _d, connection: _c, 'keep-alive': _k, 'transfer-encoding': _t, ...soOsDaqui } = json.cabecalhos;
  expect(soOsDaqui).toEqual({
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy': DA_API,
    'cross-origin-resource-policy': 'same-origin',
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  });
  s.responder({ status: 409, cabecalhos: { 'content-type': 'application/json' }, corpo: '{"erro":"não"}' });
  expect((await s.pedir('/api/m/servidor/quadro')).status).toBe(409);
  s.responder({ cabecalhos: { ...maus, 'content-type': 'text/event-stream' }, corpo: 'event: quadro\ndata: {}\n\n' });
  const sse = await s.pedir('/api/m/servidor/eventos');
  expect([sse.cabecalhos['content-type'], sse.cabecalhos['content-security-policy'], sse.cabecalhos['set-cookie'], sse.corpo.toString()]).toEqual(['text/event-stream; charset=utf-8', DA_API, undefined, 'event: quadro\ndata: {}\n\n']);
});

test('gzip e ETag bem formado atravessam; outra codificação é 502', async () => {
  const s = await subir();
  const corpo = zlib.gzipSync('{"a":1}');
  s.responder({ cabecalhos: { 'content-type': 'application/json', 'content-encoding': 'gzip', etag: '"abc"' }, corpo });
  const r = await s.pedir('/api/m/servidor/quadro');
  expect([r.status, r.cabecalhos['content-encoding'], r.cabecalhos.etag, r.cabecalhos.vary, zlib.gunzipSync(r.corpo).toString()]).toEqual([200, 'gzip', '"abc"', 'Accept-Encoding', '{"a":1}']);
  s.responder({ cabecalhos: { 'content-type': 'application/json', 'content-encoding': 'br' }, corpo });
  expect((await s.pedir('/api/m/servidor/quadro')).status).toBe(502);
});

test('redirecionamento é 502, sem o destino; o 304 passa sem corpo', async () => {
  const s = await subir();
  for (const status of [300, 301, 302, 303, 307, 308]) {
    s.responder({ status, cabecalhos: { location: 'http://mau.example/', 'content-type': 'application/json' }, corpo: '{}' });
    const r = await s.pedir('/api/m/servidor/quadro');
    expect([status, r.status, r.cabecalhos.location]).toEqual([status, 502, undefined]);
  }
  s.responder({ status: 304, cabecalhos: { etag: '"abc"', 'content-type': 'text/html' } });
  const r = await s.pedir('/api/m/servidor/quadro');
  expect([r.status, r.cabecalhos.etag, r.cabecalhos['content-type'], r.corpo.length]).toEqual([304, '"abc"', undefined, 0]);
});

test('os bytes só passam nas rotas deles e com os tipos daqui: o tipo, a disposição e a política saem da tabela deste servidor', async () => {
  const s = await subir();
  const ver = async (caminho: string, tipo: string) => {
    s.responder({ cabecalhos: { 'content-type': tipo, 'content-disposition': 'inline; filename="x.html"', 'content-security-policy': 'script-src *' }, corpo: 'bytes' });
    const r = await s.pedir(caminho);
    return r.status === 200 ? [r.cabecalhos['content-type'], r.cabecalhos['content-disposition'], r.cabecalhos['content-security-policy']] : r.status;
  };
  expect(await ver(ANEXO, 'image/png')).toEqual(['image/png', 'inline; filename="anexo.png"', DA_API]);
  expect(await ver(ANEXO, 'application/octet-stream')).toEqual(['application/octet-stream', 'attachment; filename="anexo"', DA_API]);
  for (const tipo of ['text/html', 'image/svg+xml', 'application/pdf', 'text/javascript', 'constructor']) expect([tipo, await ver(ANEXO, tipo)]).toEqual([tipo, 502]);
  expect(await ver(`${ARTEFATO}docs/tela.html`, 'text/html')).toEqual(['text/html; charset=utf-8', undefined, cspDoArtefato('html')]);
  expect(await ver(`${ARTEFATO}a.pdf`, 'application/pdf')).toEqual(['application/pdf', undefined, cspDoArtefato('pdf')]);
  // O tipo é o da extensão pedida: um HTML no lugar da imagem (ou do PDF, que sai sem sandbox) não passa.
  for (const [arquivo, tipo] of [['a.png', 'text/html'], ['a.pdf', 'text/html'], ['a.js', 'text/javascript'], ['a.html', 'text/javascript'], ['', 'text/html']]) expect([arquivo, tipo, await ver(`${ARTEFATO}${arquivo}`, tipo!)]).toEqual([arquivo, tipo, 502]);
});

test('o que o navegador abriria como página, quadro, script ou worker: 403, daqui e pelo repasse, sem chegar à outra máquina', async () => {
  const s = await subir();
  s.responder({ cabecalhos: { 'content-type': 'application/json' }, corpo: '{}' });
  for (const destino of ['document', 'iframe', 'frame', 'embed', 'object', 'script', 'style', 'worker', 'sharedworker', 'serviceworker', 'manifest', 'image', 'xslt', 'qualquer']) {
    for (const caminho of ['/api/saude', '/api/eventos', '/api/m/servidor/quadro', '/api/m/servidor/codigo.js', `/api/m/servidor/x/artefato`]) {
      const r = await s.pedir(caminho, { 'sec-fetch-dest': destino, 'sec-fetch-site': 'same-origin' });
      expect([destino, caminho, r.status, r.cabecalhos['content-security-policy']]).toEqual([destino, caminho, 403, DA_API]);
    }
    expect((await s.pedir('/par/api/saude', { 'sec-fetch-dest': destino, authorization: 'Bearer par' })).status).toBe(403);
  }
  expect(s.recebidos).toEqual([]);
  for (const caminho of ['/api/saude', '/api/m/servidor/quadro']) expect((await s.pedir(caminho, { 'sec-fetch-dest': 'empty' })).status).toBe(200);
  // Os bytes abrem na tela, nunca como script; só o artefato entra num quadro.
  const quais = async (caminho: string) => {
    const abre: string[] = [];
    for (const destino of ['empty', 'document', 'image', 'iframe', 'script', 'style', 'object', 'embed', 'serviceworker']) if ((await s.pedir(caminho, { 'sec-fetch-dest': destino })).status === 200) abre.push(destino);
    return abre;
  };
  expect(await quais(`/api/assuntos/${ID}/artefato?c=a.html`)).toEqual(['empty', 'document', 'image', 'iframe']);
  expect(await quais(`/api/assuntos/${ID}/anexos/22222222-2222-4222-8222-222222222222`)).toEqual(['empty', 'document', 'image']);
});

test('toda resposta de /api e /par leva a política dos dados; a página, a dela', async () => {
  const s = await subir();
  for (const [caminho, status] of [['/api/saude', 200], ['/api/eventos', 200], ['/api/nao-existe', 404], ['/par/api/saude', 401], ['/par/nada', 401]] as const) {
    const r = await s.pedir(caminho);
    expect([caminho, r.status]).toEqual([caminho, status]);
    for (const [nome, valor] of Object.entries(CABECALHOS_DA_API)) expect([caminho, nome, r.cabecalhos[nome.toLowerCase()]]).toEqual([caminho, nome, valor]);
  }
  const doPar = await s.pedir('/par/api/saude', { authorization: 'Bearer par' });
  expect([doPar.status, doPar.cabecalhos['content-security-policy']]).toEqual([200, DA_API]);
  expect((await s.pedir('/')).cabecalhos['content-security-policy']).toBe(POLITICA_CSP);
});
