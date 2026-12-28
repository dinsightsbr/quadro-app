// A resposta JSON grande vai comprimida quando quem pede aceita gzip: o quadro de 400 assuntos tinha 180 KB (19 KB
// comprimido).

import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import type { App } from './app.ts';
import { lerConfig } from './config.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { entradaAberta } from '../testes/entrada.ts';

const abertos: http.Server[] = [];
afterEach(async () => {
  for (const s of abertos.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
});

const GRANDE = { ok: true, simular: false, versao: 'teste', lista: Array.from({ length: 800 }, (_, n) => ({ id: n, titulo: `assunto ${n} da escala` })) };

async function subir(saude: unknown) {
  const base = await pastaTemp();
  const cfg = lerConfig({ QUADRO_WEB: path.join(base, 'web'), QUADRO_DADOS: path.join(base, 'dados') }, base);
  await fs.mkdir(cfg.pastaWeb, { recursive: true });
  const app = { saude: () => saude, aoMudar: () => () => {} } as unknown as App;
  const servidor = criarServidorHttp(app, cfg, { entrada: entradaAberta });
  abertos.push(servidor);
  return (await escutar(servidor, 0)).port;
}

function pedir(porta: number, cabecalhos: Record<string, string> = {}): Promise<{ status: number; cabecalhos: http.IncomingHttpHeaders; corpo: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: porta, path: '/api/saude', headers: cabecalhos }, (res) => {
      const pedacos: Buffer[] = [];
      res.on('data', (p: Buffer) => pedacos.push(p));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, cabecalhos: res.headers, corpo: Buffer.concat(pedacos) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('JSON grande vai em gzip para quem aceita, com Vary e o tamanho comprimido', async () => {
  const porta = await subir(GRANDE);
  const r = await pedir(porta, { 'accept-encoding': 'gzip, deflate, br' });
  expect(r.status).toBe(200);
  expect(r.cabecalhos['content-encoding']).toBe('gzip');
  expect(r.cabecalhos.vary).toMatch(/accept-encoding/i);
  expect(Number(r.cabecalhos['content-length'])).toBe(r.corpo.length);
  expect(r.corpo.length).toBeLessThan(JSON.stringify(GRANDE).length / 4);
  expect(JSON.parse(zlib.gunzipSync(r.corpo).toString('utf8'))).toEqual(GRANDE);
});

test('sem Accept-Encoding, ou com gzip;q=0, vai como sempre foi', async () => {
  const porta = await subir(GRANDE);
  for (const cab of [{}, { 'accept-encoding': 'gzip;q=0, identity' }, { 'accept-encoding': 'br' }] as Record<string, string>[]) {
    const r = await pedir(porta, cab);
    expect(r.cabecalhos['content-encoding']).toBeUndefined();
    expect(JSON.parse(r.corpo.toString('utf8'))).toEqual(GRANDE);
  }
});

test('JSON pequeno não é comprimido (não compensa)', async () => {
  const porta = await subir({ ok: true, simular: false, versao: 'teste' });
  const r = await pedir(porta, { 'accept-encoding': 'gzip' });
  expect(r.cabecalhos['content-encoding']).toBeUndefined();
  expect(JSON.parse(r.corpo.toString('utf8'))).toMatchObject({ ok: true });
});
