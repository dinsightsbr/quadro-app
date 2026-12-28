// O alvo do pedido (a linha `GET <alvo> HTTP/1.1`) com `//` no começo. O `new URL(req.url, base)` leria `//x/…` como o
// endereço de outro host: com `x` que não é host (`//%2Fapi/…`), lançaria (um 500, com a pilha no log); com `x` válido, o
// primeiro pedaço do caminho sumiria (`//par/api/saude` viraria `/api/saude`). Por isso o alvo é sempre caminho: `//x/…` é
// a interface (como qualquer caminho fora de `/api`), e alvo que não começa por `/` (a forma absoluta de proxy) é 400.

import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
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

async function subir() {
  const base = await pastaTemp();
  const web = path.join(base, 'web');
  await fs.mkdir(web, { recursive: true });
  await fs.writeFile(path.join(web, 'index.html'), '<!doctype html><title>Quadro</title>');
  const cfg = lerConfig({ QUADRO_WEB: web, QUADRO_DADOS: path.join(base, 'dados') }, base);
  const app = { saude: () => ({ ok: true, simular: false, versao: 'teste' }), aoMudar: () => () => {} } as unknown as App;
  const local = criarServidorHttp(app, cfg, { entrada: entradaAberta });
  abertos.push(local);
  return { local: (await escutar(local, 0)).port };
}

/** O pedido cru, pelo soquete: o alvo vai exatamente como está (o cliente do Node não mexe nele). */
function cru(porta: number, alvo: string, extra = ''): Promise<{ status: number; corpo: string }> {
  return new Promise((resolve, reject) => {
    // `write`, não `end`: com a escrita fechada, o Node encerra o soquete antes da resposta. O `Connection: close` fecha.
    const s = net.connect(porta, '127.0.0.1', () => s.write(`GET ${alvo} HTTP/1.1\r\nHost: 127.0.0.1:${porta}\r\nConnection: close\r\n${extra}\r\n`));
    const pedacos: Buffer[] = [];
    s.on('data', (p: Buffer) => pedacos.push(p));
    s.on('error', reject);
    s.on('end', () => {
      const texto = Buffer.concat(pedacos).toString('utf8');
      resolve({ status: Number(/^HTTP\/1\.1 (\d{3})/.exec(texto)?.[1] ?? 0), corpo: texto.slice(texto.indexOf('\r\n\r\n') + 4) });
    });
  });
}

test('o erro sem tratar vai para o log só com o caminho, sem a consulta (o texto da pessoa)', async () => {
  // O log do servidor pode ir para um arquivo, e a consulta pode levar texto da pessoa: um erro que não é ErroApp não pode
  // pôr esse texto no log.
  const p = await subir();
  const linhas: string[] = [];
  const original = console.error;
  console.error = (...a: unknown[]) => void linhas.push(a.map(String).join(' '));
  try {
    const r = await cru(p.local, '/api/issues?texto=frase-secreta-que-nao-pode-ir-ao-log');
    expect(r.status).toBe(500);
  } finally {
    console.error = original;
  }
  expect(linhas.join('\n')).toContain('/api/issues');
  expect(linhas.join('\n')).not.toContain('frase-secreta');
});

test('alvo com // no começo não vira 500', async () => {
  const p = await subir();
  for (const porta of [p.local]) {
    for (const alvo of ['//%2Fapi/saude', '//[/api/saude', '//:99999/api/saude', '//a b/api/saude'.replace(' ', '%20')]) {
      const r = await cru(porta, alvo);
      expect({ porta, alvo, status: r.status }).not.toMatchObject({ status: 500 });
      expect(r.status).toBeGreaterThanOrEqual(200);
      expect(r.status).toBeLessThan(500);
    }
  }
});

test('alvo com // no começo é caminho, não host: o primeiro pedaço não some', async () => {
  const p = await subir();
  // Antes, `//par/api/saude` virava `/api/saude` (o "par" era lido como host) e respondia a saúde.
  const r = await cru(p.local, '//par/api/saude');
  expect(r.status).toBe(200);
  expect(r.corpo).toContain('<title>Quadro</title>');
  expect(r.corpo).not.toContain('"versao"');
  // O caminho de sempre continua igual.
  expect(JSON.parse((await cru(p.local, '/api/saude')).corpo)).toEqual({ ok: true, simular: false, versao: 'teste' });
  expect(JSON.parse((await cru(p.local, '/api/x/../saude?a=1')).corpo)).toEqual({ ok: true, simular: false, versao: 'teste' });
});

test('a forma absoluta (de proxy) é recusada com 400', async () => {
  const p = await subir();
  for (const porta of [p.local]) {
    const r = await cru(porta, `http://127.0.0.1:${porta}/api/saude`);
    expect(r.status).toBe(400);
  }
});
