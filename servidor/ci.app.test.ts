// O CI à vista na aplicação: `GET /api/ci` só lê, e a política: o quadro e o par leem (quem tem a interface vê o das
// pareadas).
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { ciValido, type CiDaMaquina } from '../compartilhado/ci.ts';
import { pastaTemp } from '../testes/apoio.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { POLITICA } from './politicaDeRotas.ts';
import { entradaAberta } from '../testes/entrada.ts';

const abertos: { s: http.Server; app: App }[] = [];
afterEach(async () => {
  for (const { s, app } of abertos.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
    await app.parar();
  }
});

function pedir(porta: number, caminho: string, metodo = 'GET'): Promise<{ status: number; corpo: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: caminho }, (res) => {
      const pedacos: Buffer[] = [];
      res.on('data', (p: Buffer) => pedacos.push(p));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, corpo: Buffer.concat(pedacos).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('GET /api/ci: responde no contrato, sem repositório quando não há assunto vivo, e não chama o gh à toa', async () => {
  const base = await pastaTemp();
  const dados = path.join(base, 'dados');
  await fs.mkdir(dados, { recursive: true });
  const cfg = lerConfig(
    { QUADRO_DADOS: dados, QUADRO_PASTA_APP: path.join(base, 'claude'), QUADRO_CONTAS: path.join(base, 'contas.json'), QUADRO_WEB: path.join(base, 'web'), QUADRO_REGISTRO_APP: '0', QUADRO_MAQUINA: 'Servidor', QUADRO_CHAVES: '0', QUADRO_SOQUETE: '0' },
    base,
    'linux',
  );
  const chamadas: string[][] = [];
  const rodar = async (cmd: string, args: string[]) => {
    chamadas.push([cmd, ...args]);
    return { codigo: 1, saida: '', erro: '' };
  };
  const app = await criarApp(cfg, { rodar, home: base });
  const s = criarServidorHttp(app, cfg, { entrada: entradaAberta });
  abertos.push({ s, app });
  const porta = (await escutar(s, 0)).port;

  const resp = await pedir(porta, '/api/ci');
  expect(resp.status).toBe(200);
  const r = JSON.parse(resp.corpo) as CiDaMaquina;
  expect(ciValido(r)).toBe(true);
  expect(r).toMatchObject({ maquina: 'Servidor', repos: [] });
  expect(chamadas.some((c) => c.includes('run'))).toBe(false);
  // Só GET.
  expect((await pedir(porta, '/api/ci', 'POST')).status).toBe(404);
});

test('a política: o quadro e o par leem o CI (quem tem a interface vê o das pareadas)', () => {
  const e = POLITICA.find((x) => x.caminho === '/ci');
  expect(e).toMatchObject({ metodo: 'GET', zona: 'api', local: true, par: true });
});
