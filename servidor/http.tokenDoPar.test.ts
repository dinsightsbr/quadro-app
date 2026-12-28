// O token do par vale para tudo o que o par faz, e não há token com menos poder: um registro do cofre com um `escopo`
// diferente de `completo` é descartado na leitura, e o token dele não abre rota nenhuma. Dois servidores de verdade nesta
// máquina, com o soquete da outra no lugar do túnel: nenhum teste roda ssh. Os tokens são textos de teste.

import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig, type Config } from './config.ts';
import { rodar } from './exec.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { lerCofre } from './maquinas/cofre.ts';
import { ligacaoPorSoquete } from './maquinas/par.ts';
import { escutarNoSoquete } from './soquete.ts';
import { entradaAberta } from '../testes/entrada.ts';

const RESTRITO = 'token-falso-do-teste-restrito';
const DESCONHECIDO = 'token-falso-do-teste-desconhecido';
const SEM_ESCOPO = 'token-falso-do-teste-sem-escopo';
const COMPLETO = 'token-falso-do-teste-completo';

const apps: App[] = [];
const abertos: http.Server[] = [];
const fechamentos: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const fechar of fechamentos.splice(0)) await fechar();
  for (const s of abertos.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  for (const app of apps.splice(0)) await app.parar();
});

type Resposta = { status: number; json: Record<string, unknown> };

function pedir(porta: number, metodo: 'GET' | 'POST', caminho: string, corpo?: unknown, cabecalhos: Record<string, string> = {}): Promise<Resposta> {
  return new Promise((resolve, reject) => {
    const texto = corpo === undefined ? undefined : JSON.stringify(corpo);
    const req = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: caminho, headers: { ...(texto !== undefined ? { 'content-type': 'application/json' } : {}), ...cabecalhos } }, (res) => {
      const pedacos: Buffer[] = [];
      res.on('data', (p: Buffer) => pedacos.push(p));
      res.on('end', () => {
        let json: Record<string, unknown> = {};
        try {
          json = JSON.parse(Buffer.concat(pedacos).toString('utf8') || '{}') as Record<string, unknown>;
        } catch {
          json = {};
        }
        resolve({ status: res.statusCode ?? 0, json });
      });
    });
    req.on('error', reject);
    req.end(texto);
  });
}

async function subir(o: { nome: string; cofre?: unknown; ligar?: () => string }) {
  const base = await pastaTemp();
  const web = path.join(base, 'web');
  await fs.mkdir(web, { recursive: true });
  await fs.writeFile(path.join(web, 'index.html'), '<!doctype html><title>Quadro</title>');
  const dados = path.join(base, 'dados');
  await fs.mkdir(path.join(base, '.claude', 'projects'), { recursive: true });
  const cfg: Config = lerConfig(
    { QUADRO_MAQUINA: o.nome, QUADRO_WEB: web, QUADRO_ISESSIONS: path.join(base, 'sem-isessions'), QUADRO_DADOS: dados, QUADRO_SOQUETE: '0', QUADRO_REGISTRO_APP: '0' },
    base,
    'linux',
    o.nome.toLowerCase(),
  );
  // O cofre cru, como um arquivo antigo ou editado à mão o deixaria.
  if (o.cofre) {
    await fs.mkdir(dados, { recursive: true });
    await fs.writeFile(cfg.arquivoMaquinas, JSON.stringify(o.cofre), { mode: 0o600 });
  }
  const app = await criarApp(cfg, { rodar, home: base, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' }, ligar: () => ligacaoPorSoquete(o.ligar?.() ?? path.join(base, 'ninguem.sock')) });
  apps.push(app);
  const local = criarServidorHttp(app, cfg, { entrada: entradaAberta });
  abertos.push(local);
  const porta = (await escutar(local, 0)).port;
  // O caminho de um soquete Unix é curto: a pasta dele fica em /tmp.
  const curta = await fs.mkdtemp('/tmp/q-');
  const soquete = path.join(curta, 'q.sock');
  const fechar = await escutarNoSoquete(criarServidorHttp(app, cfg, { entrada: entradaAberta, viaSoquete: true }), soquete);
  fechamentos.push(async () => {
    await fechar();
    await fs.rm(curta, { recursive: true, force: true });
  });
  return {
    soquete,
    cfg,
    dados,
    porta,
    post: (caminho: string, corpo: unknown) => pedir(porta, 'POST', `/api${caminho}`, corpo),
    get: (caminho: string) => pedir(porta, 'GET', `/api${caminho}`),
    doPar: (metodo: 'GET' | 'POST', caminho: string, token: string, corpo?: unknown) => pedir(porta, metodo, `/par${caminho}`, metodo === 'POST' ? (corpo ?? {}) : undefined, { authorization: `Bearer ${token}` }),
  };
}

async function servidorComPares() {
  return subir({
    nome: 'Servidor',
    cofre: {
      maquinas: [],
      pares: [
        { nome: 'Restrito', token: RESTRITO, desde: '2026-12-02T00:00:00.000Z', escopo: 'espelho' },
        { nome: 'Desconhecido', token: DESCONHECIDO, desde: '2026-12-02T00:00:00.000Z', escopo: 'tudo-e-mais' },
        { nome: 'Sem escopo', token: SEM_ESCOPO, desde: '2026-12-01T00:00:00.000Z' },
        { nome: 'Notebook', token: COMPLETO, desde: '2026-12-01T00:00:00.000Z', escopo: 'completo' },
      ],
    },
  });
}

test('par com escopo diferente de completo é descartado: o token dele dá 401 em tudo (o terminal, o Atualizar, o quadro, o clone, a passagem, esquecer)', async () => {
  const servidor = await servidorComPares();
  const negadas: ['GET' | 'POST', string, unknown?][] = [
    ['POST', '/esquecer', {}],
    ['POST', '/api/assuntos/0a1b2c3d-0000-4000-8000-00000000000a/terminal', { cols: 80, rows: 24 }],
    ['POST', '/api/assuntos/0a1b2c3d-0000-4000-8000-00000000000a/comandos/terminal/abrir', { cols: 80, rows: 24 }],
    ['POST', '/api/versao/atualizar', {}],
    ['GET', '/api/versao'],
    ['GET', '/api/custos'],
    ['GET', '/api/quadro'],
    ['GET', '/api/cadastro/clone?repo=dono/loja'],
    ['POST', '/api/cadastro/clonar-um', { repo: 'dono/loja' }],
    ['POST', '/api/assuntos/0a1b2c3d-0000-4000-8000-00000000000a/pergunta-ao-lado', { pergunta: 'o que falta?' }],
    ['POST', '/passagem/abrir', { sessao: 'x' }],
    ['POST', '/terminal/retomar', { id: 'x' }],
    ['POST', '/rota-que-nao-existe', {}],
  ];
  for (const token of [RESTRITO, DESCONHECIDO]) {
    for (const [metodo, caminho, corpo] of negadas) {
      const r = await servidor.doPar(metodo, caminho, token, corpo);
      expect({ caminho, status: r.status }).toEqual({ caminho, status: 401 });
    }
  }
});

test('par sem escopo ou com escopo completo vale para tudo', async () => {
  const servidor = await servidorComPares();
  for (const token of [SEM_ESCOPO, COMPLETO]) {
    expect((await servidor.doPar('GET', '/api/quadro', token)).status).toBe(200);
    // A pergunta ao lado chega à rota pelo par (uma máquina pergunta sobre um assunto da outra): o assunto que não existe é
    // recusado por ela, não pelo token.
    const pergunta = await servidor.doPar('POST', '/api/assuntos/0a1b2c3d-0000-4000-8000-00000000000a/pergunta-ao-lado', token, { pergunta: 'o que falta?' });
    expect({ status: pergunta.status, erro: pergunta.json.erro }).toEqual({ status: 404, erro: 'assunto não encontrado' });
  }
});

test('o pareamento grava o par nos dois cofres sem falar de escopo, e quem ligou lê o quadro da outra máquina', async () => {
  const servidor = await subir({ nome: 'Servidor' });
  const notebook = await subir({ nome: 'Notebook', ligar: () => servidor.soquete });
  const codigo = await servidor.post('/maquinas/codigo', {});
  expect(codigo.status).toBe(200);
  expect(codigo.json).not.toHaveProperty('escopo');

  const r = await notebook.post('/maquinas', { host: 'servidor', soquete: '/tmp/q-teste.sock', codigo: String(codigo.json.codigo) });
  expect(r.json).toMatchObject({ ok: true, mensagem: 'Máquina Servidor pareada.' });

  for (const arquivo of [servidor.cfg.arquivoMaquinas, notebook.cfg.arquivoMaquinas]) expect(await fs.readFile(arquivo, 'utf8')).not.toContain('escopo');
  expect((await lerCofre(servidor.cfg.arquivoMaquinas)).pares).toEqual([expect.objectContaining({ nome: 'Notebook' })]);
  expect((await lerCofre(notebook.cfg.arquivoMaquinas)).maquinas).toEqual([expect.objectContaining({ id: 'servidor' })]);

  const lista = (await notebook.get('/maquinas')).json as unknown as { id: string; estado: string; motivo: string | null }[];
  const naLista = lista.find((m) => m.id === 'servidor');
  expect(naLista).toMatchObject({ estado: 'ligada', motivo: null });
  expect(naLista).not.toHaveProperty('escopo');
  expect((await notebook.get('/m/servidor/quadro')).status).toBe(200);
});
