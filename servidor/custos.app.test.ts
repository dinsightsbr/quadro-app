import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { CustosExportados, LivroDeCustos } from '../compartilhado/tipos.ts';
import { pastaTemp, UUID_A } from '../testes/apoio.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { entradaAberta } from '../testes/entrada.ts';

const abertos: { s: http.Server; app: App }[] = [];
afterEach(async () => {
  for (const { s, app } of abertos.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
    await app.parar();
  }
});

function pedir(porta: number, metodo: string, caminho: string): Promise<{ status: number; corpo: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: caminho, headers: metodo === 'POST' ? { 'content-type': 'application/json', origin: `http://127.0.0.1:${porta}` } : {} }, (res) => {
      const pedacos: Buffer[] = [];
      res.on('data', (p: Buffer) => pedacos.push(p));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, corpo: Buffer.concat(pedacos).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(metodo === 'POST' ? '{}' : undefined);
  });
}

test('GET /api/custos lê as medidas e as perguntas da pasta de dados; POST /api/custos/exportar grava o CSV e devolve o caminho', async () => {
  const base = await pastaTemp();
  const dados = path.join(base, 'dados');
  await fs.mkdir(path.join(dados, 'medidas'), { recursive: true });
  await fs.mkdir(path.join(dados, 'perguntas-ao-lado'), { recursive: true });
  const turno = { v: 1, tipo: 'turno', assunto: UUID_A, inicio: '2026-12-01T12:59:00.000Z', fim: '2026-12-01T13:00:00.000Z', ativoMs: 60_000, esperandoMs: 0, custoUsd: 0.25, acumuladoUsd: 0.25, tokens: null, tokensAcumulados: null, base: 'zero', modelo: 'claude-opus-5-5', conta: 'trabalho', ok: true };
  await fs.writeFile(path.join(dados, 'medidas', `${UUID_A}.jsonl`), `${JSON.stringify(turno)}\n`);
  const pergunta = { v: 1, tipo: 'pergunta-ao-lado', em: '2026-11-25T12:00:00.000Z', assunto: UUID_A, conta: 'a', modelo: 'claude-haiku-5-5', custoUsd: 0.03, tokens: null, tempoMs: 1000, ok: true };
  await fs.writeFile(path.join(dados, 'perguntas-ao-lado', 'livro.jsonl'), `${JSON.stringify(pergunta)}\n`);

  const cfg = lerConfig(
    { QUADRO_DADOS: dados, QUADRO_PASTA_APP: path.join(base, 'claude'), QUADRO_ISESSIONS: path.join(base, 'isessions'), QUADRO_WEB: path.join(base, 'web'), QUADRO_REGISTRO_APP: '0', QUADRO_MAQUINA: 'Servidor' },
    base,
    'darwin',
  );
  const app = await criarApp(cfg, { rodar: async () => ({ codigo: 1, saida: '', erro: '' }), home: base, agora: () => Date.parse('2026-12-02T15:00:00.000Z') });
  const s = criarServidorHttp(app, cfg, { entrada: entradaAberta });
  abertos.push({ s, app });
  const { port } = await escutar(s, 0);

  const r = await pedir(port, 'GET', '/api/custos');
  expect(r.status).toBe(200);
  const livro = JSON.parse(r.corpo) as LivroDeCustos;
  expect(livro.maquina).toBe('Servidor');
  expect(livro.fontes.map((f) => [f.fonte, f.estado, f.linhas])).toEqual([
    ['sessao', 'lida', 1],
    ['pergunta', 'lida', 1],
  ]);
  expect(livro.total).toMatchObject({ execucoes: 2, custoUsd: 0.28, semCusto: 0 });
  expect(livro.semana.atual.custoUsd).toBe(0.25);
  expect(livro.semana.anterior.custoUsd).toBe(0.03);

  const e = await pedir(port, 'POST', '/api/custos/exportar');
  expect(e.status).toBe(200);
  const exportado = JSON.parse(e.corpo) as CustosExportados;
  expect(exportado).toMatchObject({ maquina: 'Servidor', linhas: 2 });
  expect(path.dirname(exportado.arquivo)).toBe(path.join(dados, 'custos'));
  expect((await fs.readFile(exportado.arquivo, 'utf8')).trimEnd().split('\n')).toHaveLength(3);

  // Ler nunca grava nas fontes.
  expect(await fs.readdir(path.join(dados, 'medidas'))).toEqual([`${UUID_A}.jsonl`]);
});
