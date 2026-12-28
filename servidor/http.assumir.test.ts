// As rotas de "Continuar aqui": `POST /api/assuntos/<id>/assumir` (no lugar, na conta e na pasta em que a conversa está) e
// `POST /api/assuntos/<id>/continuar-aqui` (numa conta que a pessoa escolheu: copia a conversa para ela). Do quadro desta
// máquina e do par. Do pedido só vem, na segunda, a conta. As proteções das rotas de ação valem: Host, `Origin` e, onde
// há, o token local.

import http from 'node:http';
import { afterEach, expect, test, vi } from 'vitest';
import type { App, Ouvinte } from './app.ts';
import { lerConfig } from './config.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { entradaAberta, entradaDe } from '../testes/entrada.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = 'c'.repeat(43);
const servidores: http.Server[] = [];
afterEach(async () => {
  for (const s of servidores.splice(0)) {
    s.closeAllConnections();
    await new Promise((ok) => s.close(ok));
  }
});

async function subir(o: { tokenLocal?: string } = {}) {
  const ok = { ok: true, simulado: false, mensagem: 'A conversa continua aqui.', passos: ['Gravar o vínculo (pasta /Users/dono/loja)'] };
  const app = {
    assumir: vi.fn(async (..._a: unknown[]) => ok),
    continuarAqui: vi.fn(async (..._a: unknown[]) => ok),
    maquinas: { parDoToken: (cabecalho?: string) => (cabecalho === 'Bearer do-par' ? { nome: 'servidor', token: 'do-par' } : null) },
    aoMudar: (_fn: Ouvinte) => () => {},
  };
  const servidor = criarServidorHttp(app as unknown as App, lerConfig({ QUADRO_SIMULAR: '1' }, '/tmp'), { entrada: o.tokenLocal ? entradaDe(o.tokenLocal) : entradaAberta });
  servidores.push(servidor);
  const { port } = await escutar(servidor, 0);
  return { app, port };
}

type Resposta = { status: number; corpo: string };
function pedir(port: number, caminho: string, o: { corpo?: unknown; cru?: string; cabecalhos?: Record<string, string> } = {}): Promise<Resposta> {
  return new Promise((resolve, reject) => {
    const dados = o.cru !== undefined ? Buffer.from(o.cru) : Buffer.from(JSON.stringify(o.corpo ?? {}));
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: caminho, headers: { 'Content-Type': 'application/json', ...o.cabecalhos } }, (res) => {
      const pedacos: Buffer[] = [];
      res.on('data', (d: Buffer) => pedacos.push(d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, corpo: Buffer.concat(pedacos).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(dados);
  });
}
const DO_PAR = { cabecalhos: { Authorization: 'Bearer do-par' } };

test('do quadro desta máquina: as duas rotas, e do pedido só vale a conta', async () => {
  const { app, port } = await subir();
  expect((await pedir(port, `/api/assuntos/${ID}/assumir`)).status).toBe(200);
  expect(app.assumir.mock.lastCall).toEqual([ID]);
  // Campo a mais (uma pasta, uma conta, um texto) não chega à aplicação.
  await pedir(port, `/api/assuntos/${ID}/assumir`, { corpo: { cwd: '/etc', contaId: 'outra', mensagem: 'rm -rf' } });
  expect(app.assumir.mock.lastCall).toEqual([ID]);

  expect((await pedir(port, `/api/assuntos/${ID}/continuar-aqui`, { corpo: { contaId: 'trabalho' } })).status).toBe(200);
  expect(app.continuarAqui.mock.lastCall).toEqual([ID, 'trabalho']);
  await pedir(port, `/api/assuntos/${ID}/continuar-aqui`, { corpo: { contaId: 'trabalho', cwd: '/etc' } });
  expect(app.continuarAqui.mock.lastCall).toEqual([ID, 'trabalho']);
});

test('corpo fora do formato e id estranho são recusados sem chegar à aplicação', async () => {
  const { app, port } = await subir();
  // Sem a conta, com a conta que não é texto, ou vazia: 400.
  for (const corpo of [{}, { contaId: 7 }, { contaId: '' }, { contaId: ['trabalho'] }, { contaId: null }]) {
    expect((await pedir(port, `/api/assuntos/${ID}/continuar-aqui`, { corpo })).status, JSON.stringify(corpo)).toBe(400);
  }
  // O que não é JSON, e o que não se declara JSON.
  expect((await pedir(port, `/api/assuntos/${ID}/assumir`, { cru: '{"x":' })).status).toBe(400);
  expect((await pedir(port, `/api/assuntos/${ID}/continuar-aqui`, { cru: 'contaId=trabalho', cabecalhos: { 'Content-Type': 'application/x-www-form-urlencoded' } })).status).toBe(415);
  // Id fora da forma não casa com rota nenhuma.
  for (const caminho of ['/api/assuntos/a%2Fb/assumir', '/api/assuntos/..%2F..%2Fx/continuar-aqui', `/api/assuntos/${ID}/continuar-aqui/x`]) {
    expect((await pedir(port, caminho, { corpo: { contaId: 'trabalho' } })).status, caminho).toBe(404);
  }
  expect(app.assumir).not.toHaveBeenCalled();
  expect(app.continuarAqui).not.toHaveBeenCalled();
});

test('do par (o assunto de outra máquina é trazido na máquina dele): as duas rotas valem', async () => {
  const { app, port } = await subir();
  expect((await pedir(port, `/par/api/assuntos/${ID}/assumir`, DO_PAR)).status).toBe(200);
  expect(app.assumir.mock.lastCall).toEqual([ID]);
  expect((await pedir(port, `/par/api/assuntos/${ID}/continuar-aqui`, { ...DO_PAR, corpo: { contaId: 'servidor' } })).status).toBe(200);
  expect(app.continuarAqui.mock.lastCall).toEqual([ID, 'servidor']);
  // Sem o token do par, o /par não atende.
  expect((await pedir(port, `/par/api/assuntos/${ID}/assumir`)).status).toBeGreaterThanOrEqual(401);
  expect((await pedir(port, `/par/api/assuntos/${ID}/continuar-aqui`, { corpo: { contaId: 'servidor' }, cabecalhos: { Authorization: 'Bearer outro' } })).status).toBeGreaterThanOrEqual(401);
  expect(app.assumir).toHaveBeenCalledTimes(1);
  expect(app.continuarAqui).toHaveBeenCalledTimes(1);
});

test('as proteções das rotas de ação: Host de fora, Origin de fora e, com token local, quem não o tem', async () => {
  const { app, port } = await subir();
  for (const caminho of [`/api/assuntos/${ID}/assumir`, `/api/assuntos/${ID}/continuar-aqui`]) {
    expect((await pedir(port, caminho, { corpo: { contaId: 'trabalho' }, cabecalhos: { Host: 'exemplo.invalid' } })).status, `${caminho} com Host de fora`).toBe(403);
    expect((await pedir(port, caminho, { corpo: { contaId: 'trabalho' }, cabecalhos: { Origin: 'http://exemplo.invalid' } })).status, `${caminho} com Origin de fora`).toBe(403);
  }
  expect(app.assumir).not.toHaveBeenCalled();
  expect(app.continuarAqui).not.toHaveBeenCalled();

  const t = await subir({ tokenLocal: TOKEN });
  expect((await pedir(t.port, `/api/assuntos/${ID}/assumir`)).status).toBe(401);
  expect((await pedir(t.port, `/api/assuntos/${ID}/continuar-aqui`, { corpo: { contaId: 'trabalho' } })).status).toBe(401);
  expect((await pedir(t.port, `/api/assuntos/${ID}/continuar-aqui`, { corpo: { contaId: 'trabalho' }, cabecalhos: { Authorization: 'Bearer errado' } })).status).toBe(401);
  expect(t.app.assumir).not.toHaveBeenCalled();
  expect(t.app.continuarAqui).not.toHaveBeenCalled();
  expect((await pedir(t.port, `/api/assuntos/${ID}/assumir`, { cabecalhos: { Authorization: `Bearer ${TOKEN}` } })).status).toBe(200);
  expect((await pedir(t.port, `/api/assuntos/${ID}/continuar-aqui`, { corpo: { contaId: 'trabalho' }, cabecalhos: { Authorization: `Bearer ${TOKEN}` } })).status).toBe(200);
});
