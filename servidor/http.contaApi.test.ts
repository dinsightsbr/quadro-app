// As rotas das contas API: só do quadro desta máquina. Para o par (e por isso para o repasse de outra máquina) elas não
// existem; a chave vem no corpo, vai para a aplicação e não volta na resposta; e os pedidos de fora que escolhem conta
// chegam à aplicação marcados `deFora`.

import http from 'node:http';
import { afterEach, expect, test, vi } from 'vitest';
import type { App, Ouvinte } from './app.ts';
import { lerConfig } from './config.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { entradaAberta } from '../testes/entrada.ts';

const CHAVE = 'sk-ant-api03-CHAVE-DE-TESTE-nao-e-de-verdade-0123456789';
const CONTA = 'api-1a2b3c4d';
const ID = '11111111-1111-4111-8111-111111111111';
let servidor: http.Server | null = null;
afterEach(async () => {
  servidor?.closeAllConnections();
  await new Promise((ok) => (servidor ? servidor.close(ok) : ok(null)));
  servidor = null;
});

async function subir() {
  const ok = { ok: true, simulado: false, mensagem: 'feito', passos: [] };
  const app = {
    contasApi: {
      lista: vi.fn(() => ({ disponivel: true, motivo: null, simular: false, tetoPadraoUsd: 50, maximo: 8, contas: [] })),
      criar: vi.fn(async () => ok),
      alterar: vi.fn(async () => ok),
      gravarChave: vi.fn(async () => ok),
      apagarChave: vi.fn(async () => ok),
      remover: vi.fn(async () => ok),
    },
    opcoesNovoAssunto: vi.fn(() => ({ repos: [], issues: {}, contas: [], modos: [] })),
    criarAssunto: vi.fn(async (..._a: unknown[]) => ({ ...ok, assuntoId: ID })),
    criarFilha: vi.fn(async (..._a: unknown[]) => ({ ...ok, assuntoId: ID })),
    enviarMensagem: vi.fn(async (..._a: unknown[]) => ok),
    trocarConta: vi.fn(async (..._a: unknown[]) => ok),
    detalhe: vi.fn(async () => ({ assunto: { id: ID }, outrasContas: [], contasApi: [{ id: CONTA }] })),
    maquinas: { parDoToken: (cabecalho?: string) => (cabecalho === 'Bearer do-par' ? { nome: 'servidor', token: 'do-par' } : null) },
    aoMudar: (_fn: Ouvinte) => () => {},
  };
  servidor = criarServidorHttp(app as unknown as App, lerConfig({ QUADRO_SIMULAR: '1' }, '/tmp'), { entrada: entradaAberta });
  const { port } = await escutar(servidor, 0);
  return { app, port };
}

type Resposta = { status: number; corpo: string };
function pedir(port: number, caminho: string, o: { metodo?: string; corpo?: unknown; par?: boolean } = {}): Promise<Resposta> {
  return new Promise((resolve, reject) => {
    const dados = o.corpo === undefined ? undefined : Buffer.from(JSON.stringify(o.corpo));
    const cabecalhos: Record<string, string> = { ...(dados ? { 'Content-Type': 'application/json' } : {}), ...(o.par ? { Authorization: 'Bearer do-par' } : {}) };
    const req = http.request({ host: '127.0.0.1', port, method: o.metodo ?? (dados ? 'POST' : 'GET'), path: caminho, headers: cabecalhos }, (res) => {
      const pedacos: Buffer[] = [];
      res.on('data', (d: Buffer) => pedacos.push(d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, corpo: Buffer.concat(pedacos).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(dados);
  });
}

test('do quadro desta máquina: conectar, mudar o teto, trocar e apagar a chave e remover; a chave não volta na resposta', async () => {
  const { app, port } = await subir();
  expect((await pedir(port, '/api/contas-api')).status).toBe(200);
  const criar = await pedir(port, '/api/contas-api', { corpo: { nome: 'API pessoal', tetoUsd: 50, chave: CHAVE, outro: 'campo a mais' } });
  expect(criar.status).toBe(200);
  expect(criar.corpo).not.toContain('CHAVE-DE-TESTE');
  // Do corpo só valem o nome, o teto e a chave.
  expect(app.contasApi.criar).toHaveBeenCalledWith({ nome: 'API pessoal', tetoUsd: 50, chave: CHAVE });
  expect((await pedir(port, `/api/contas-api/${CONTA}`, { corpo: { tetoUsd: 80 } })).status).toBe(200);
  expect(app.contasApi.alterar).toHaveBeenCalledWith(CONTA, { tetoUsd: 80 });
  const chave = await pedir(port, `/api/contas-api/${CONTA}/chave`, { corpo: { chave: CHAVE } });
  expect(chave.status).toBe(200);
  expect(chave.corpo).not.toContain('CHAVE-DE-TESTE');
  expect(app.contasApi.gravarChave).toHaveBeenCalledWith(CONTA, CHAVE);
  expect((await pedir(port, `/api/contas-api/${CONTA}/chave/apagar`, { corpo: {} })).status).toBe(200);
  expect((await pedir(port, `/api/contas-api/${CONTA}/remover`, { corpo: {} })).status).toBe(200);
  // Id que não é de conta API não casa com rota nenhuma.
  for (const id of ['A1', 'api-', 'api-..', 'API-1A2B']) expect((await pedir(port, `/api/contas-api/${id}/chave`, { corpo: { chave: CHAVE } })).status).toBe(404);
  expect(app.contasApi.gravarChave).toHaveBeenCalledTimes(1);
});

test('para o par as rotas das contas API não existem: credencial não viaja', async () => {
  const { app, port } = await subir();
  const par = { par: true };
  expect((await pedir(port, '/par/api/contas-api', par)).status).toBe(404);
  expect((await pedir(port, '/par/api/contas-api', { ...par, corpo: { nome: 'x', chave: CHAVE } })).status).toBe(404);
  expect((await pedir(port, `/par/api/contas-api/${CONTA}`, { ...par, corpo: { tetoUsd: 9000 } })).status).toBe(404);
  expect((await pedir(port, `/par/api/contas-api/${CONTA}/chave`, { ...par, corpo: { chave: CHAVE } })).status).toBe(404);
  expect((await pedir(port, `/par/api/contas-api/${CONTA}/chave/apagar`, { ...par, corpo: {} })).status).toBe(404);
  expect((await pedir(port, `/par/api/contas-api/${CONTA}/remover`, { ...par, corpo: {} })).status).toBe(404);
  for (const f of Object.values(app.contasApi)) expect(f).not.toHaveBeenCalled();
});

test('o que vem do par chega à aplicação marcado de fora, e o detalhe vai sem as contas API', async () => {
  const { app, port } = await subir();
  const par = { par: true };
  await pedir(port, '/par/api/novo-assunto', par);
  expect(app.opcoesNovoAssunto).toHaveBeenLastCalledWith({ deFora: true });
  await pedir(port, '/par/api/assuntos', { ...par, corpo: { objetivo: 'Arrumar', repo: 'acme/loja', contaId: CONTA } });
  expect(app.criarAssunto.mock.lastCall?.[1]).toEqual({ deFora: true });
  await pedir(port, `/par/api/assuntos/${ID}/mensagem`, { ...par, corpo: { texto: 'oi' } });
  expect(app.enviarMensagem.mock.lastCall?.[3]).toEqual({ deFora: true });
  await pedir(port, `/par/api/assuntos/${ID}/trocar-conta`, { ...par, corpo: { contaId: CONTA } });
  expect(app.trocarConta.mock.lastCall?.[2]).toEqual({ deFora: true });
  await pedir(port, `/par/api/assuntos/${ID}/filha`, { ...par, corpo: { mensagem: 'veja', escreve: false } });
  expect(app.criarFilha.mock.lastCall?.[2]).toEqual({ deFora: true });
  const detalhe = await pedir(port, `/par/api/assuntos/${ID}`, par);
  expect(detalhe.status).toBe(200);
  expect(detalhe.corpo).not.toContain('contasApi');

  // Do quadro desta máquina, não é de fora, e o detalhe traz as contas API.
  await pedir(port, '/api/novo-assunto');
  expect(app.opcoesNovoAssunto).toHaveBeenLastCalledWith({ deFora: false });
  await pedir(port, `/api/assuntos/${ID}/trocar-conta`, { corpo: { contaId: CONTA } });
  expect(app.trocarConta.mock.lastCall?.[2]).toEqual({ deFora: false });
  expect((await pedir(port, `/api/assuntos/${ID}`)).corpo).toContain('contasApi');
});
