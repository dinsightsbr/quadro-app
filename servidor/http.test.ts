import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { ErroApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { CABECALHOS_DA_API, POLITICA_CSP } from './csp.ts';
import { entradaAberta } from '../testes/entrada.ts';

const abertos: http.Server[] = [];
afterEach(async () => {
  for (const s of abertos.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
});

async function subir(parcial: Partial<App> = {}, simular = false) {
  const base = await pastaTemp();
  const web = path.join(base, 'web');
  await fs.mkdir(path.join(web, 'assets'), { recursive: true });
  await fs.writeFile(path.join(web, 'index.html'), '<!doctype html><title>Quadro</title>');
  await fs.writeFile(path.join(web, 'assets', 'app.js'), 'console.log(1)');
  await fs.writeFile(path.join(base, 'segredo.txt'), 'fora da pasta da interface');
  const cfg = lerConfig({ QUADRO_WEB: web, QUADRO_DADOS: path.join(base, 'dados'), QUADRO_SOQUETE: '0', ...(simular ? { QUADRO_SIMULAR: '1' } : {}) }, base);
  const app = { saude: () => ({ ok: true, simular: false, versao: 'teste' }), aoMudar: () => () => {}, ...parcial } as unknown as App;
  const servidor = criarServidorHttp(app, cfg, { entrada: entradaAberta });
  abertos.push(servidor);
  const endereco = await escutar(servidor, 0);
  return { endereco, porta: endereco.port };
}

type Resposta = { status: number; cabecalhos: http.IncomingHttpHeaders; corpo: string };
function pedir(porta: number, o: { metodo?: string; caminho: string; cabecalhos?: Record<string, string>; corpo?: string }): Promise<Resposta> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: porta, method: o.metodo ?? 'GET', path: o.caminho, headers: o.cabecalhos }, (res) => {
      const pedacos: Buffer[] = [];
      res.on('data', (p: Buffer) => pedacos.push(p));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, cabecalhos: res.headers, corpo: Buffer.concat(pedacos).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(o.corpo);
  });
}
const JSON_TIPO = { 'content-type': 'application/json' };

test('escuta só em 127.0.0.1', async () => {
  const { endereco } = await subir();
  expect(endereco.address).toBe('127.0.0.1');
});

test('Host de fora é recusado', async () => {
  const { porta } = await subir();
  const r = await pedir(porta, { caminho: '/api/saude', cabecalhos: { host: 'quadro.exemplo.com' } });
  expect(r.status).toBe(403);
  expect((await pedir(porta, { caminho: '/api/saude', cabecalhos: { host: `127.0.0.1:${porta + 1}` } })).status).toBe(403);
  expect((await pedir(porta, { caminho: '/api/saude', cabecalhos: { host: `localhost:${porta}` } })).status).toBe(200);
  const ok = await pedir(porta, { caminho: '/api/saude' });
  expect(JSON.parse(ok.corpo)).toEqual({ ok: true, simular: false, versao: 'teste' });
  expect(ok.cabecalhos['cache-control']).toBe('no-store');
});

test('o Vite do desenvolvimento (127.0.0.1:4328) só é aceito como Origin em modo simular', async () => {
  const limpar = { limparPosicoes: async () => {} };
  const postar = (porta: number, origin: string) => pedir(porta, { metodo: 'POST', caminho: '/api/posicoes/limpar', cabecalhos: { ...JSON_TIPO, origin }, corpo: '{}' });
  const simulando = await subir(limpar, true);
  expect((await postar(simulando.porta, 'http://127.0.0.1:4328')).status).toBe(200);
  expect((await postar(simulando.porta, 'http://localhost:4328')).status).toBe(200);
  expect((await postar(simulando.porta, 'http://127.0.0.1:4319')).status).toBe(403);
  expect((await postar(simulando.porta, 'https://site-malicioso.exemplo')).status).toBe(403);
  const deVerdade = await subir(limpar);
  expect((await postar(deVerdade.porta, 'http://127.0.0.1:4328')).status).toBe(403);
});

test('POST com Origin de outro site é recusado', async () => {
  let chamadas = 0;
  const { porta } = await subir({ limparPosicoes: async () => void (chamadas += 1) });
  const fora = await pedir(porta, { metodo: 'POST', caminho: '/api/posicoes/limpar', cabecalhos: { ...JSON_TIPO, origin: 'https://site-malicioso.exemplo' }, corpo: '{}' });
  expect(fora.status).toBe(403);
  expect(chamadas).toBe(0);
  const outraPorta = await pedir(porta, { metodo: 'POST', caminho: '/api/posicoes/limpar', cabecalhos: { ...JSON_TIPO, origin: 'http://127.0.0.1:9' }, corpo: '{}' });
  expect(outraPorta.status).toBe(403);
  const daCasa = await pedir(porta, { metodo: 'POST', caminho: '/api/posicoes/limpar', cabecalhos: { ...JSON_TIPO, origin: `http://127.0.0.1:${porta}` }, corpo: '{}' });
  expect(daCasa.status).toBe(200);
  expect(chamadas).toBe(1);
});

test('POST sem JSON é recusado', async () => {
  let chamadas = 0;
  const { porta } = await subir({ limparPosicoes: async () => void (chamadas += 1) });
  const formulario = await pedir(porta, { metodo: 'POST', caminho: '/api/posicoes/limpar', cabecalhos: { 'content-type': 'application/x-www-form-urlencoded' }, corpo: 'a=1' });
  expect(formulario.status).toBe(415);
  expect((await pedir(porta, { metodo: 'POST', caminho: '/api/posicoes/limpar', cabecalhos: { 'content-type': 'text/plain' }, corpo: '{}' })).status).toBe(415);
  expect((await pedir(porta, { metodo: 'POST', caminho: '/api/posicoes/limpar', cabecalhos: JSON_TIPO, corpo: 'isto não é json' })).status).toBe(400);
  expect(chamadas).toBe(0);
});

test('corpo grande demais e método estranho são recusados', async () => {
  const { porta } = await subir({ limparPosicoes: async () => {} });
  const grande = await pedir(porta, { metodo: 'POST', caminho: '/api/posicoes/limpar', cabecalhos: JSON_TIPO, corpo: JSON.stringify({ x: 'a'.repeat(1024 * 1024 + 10) }) }).catch(
    () => ({ status: 413 }) as Resposta,
  );
  expect(grande.status).toBe(413);
  expect((await pedir(porta, { metodo: 'DELETE', caminho: '/api/saude' })).status).toBe(405);
});

test('caminho com .. não sai da pasta da interface', async () => {
  const { porta } = await subir();
  for (const caminho of ['/../segredo.txt', '/%2e%2e/segredo.txt', '/assets/../../segredo.txt', '/assets/%2e%2e%2f%2e%2e%2fsegredo.txt', '/..%5csegredo.txt']) {
    const r = await pedir(porta, { caminho });
    expect([caminho, r.status]).toEqual([caminho, 404]);
    expect(r.corpo).not.toContain('fora da pasta');
  }
});

test('serve a interface, com a página para rotas do navegador e 404 para arquivo que falta', async () => {
  const { porta } = await subir();
  const raiz = await pedir(porta, { caminho: '/' });
  expect(raiz.status).toBe(200);
  expect(raiz.cabecalhos['content-type']).toBe('text/html; charset=utf-8');
  expect(raiz.cabecalhos['content-security-policy']).toBe(POLITICA_CSP);
  expect([raiz.cabecalhos['x-content-type-options'], raiz.cabecalhos['referrer-policy']]).toEqual(['nosniff', 'no-referrer']);
  expect(raiz.corpo).toContain('<title>Quadro</title>');
  const js = await pedir(porta, { caminho: '/assets/app.js' });
  expect(js.cabecalhos['content-type']).toBe('text/javascript; charset=utf-8');
  expect(js.cabecalhos['cache-control']).toContain('immutable');
  expect((await pedir(porta, { caminho: '/issues' })).corpo).toContain('<title>Quadro</title>');
  expect((await pedir(porta, { caminho: '/assets/falta.js' })).status).toBe(404);
  expect((await pedir(porta, { metodo: 'POST', caminho: '/', cabecalhos: JSON_TIPO, corpo: '{}' })).status).toBe(405);
});

test('rota desconhecida da API dá 404 em JSON', async () => {
  const { porta } = await subir();
  const r = await pedir(porta, { caminho: '/api/nao-existe' });
  expect(r.status).toBe(404);
  expect(r.cabecalhos['content-type']).toBe('application/json; charset=utf-8');
  expect(JSON.parse(r.corpo)).toEqual({ erro: 'rota desconhecida' });
});

test('erros da aplicação viram o status certo; erro inesperado vira 500 sem detalhes', async () => {
  const { porta } = await subir({
    detalhe: async () => null,
    definirPai: async () => {
      throw new ErroApp(409, 'isso criaria um ciclo');
    },
    arquivo: () => {
      throw new Error('detalhe interno /Users/alguem/segredo');
    },
  });
  expect((await pedir(porta, { caminho: '/api/assuntos/abc' })).status).toBe(404);
  const ciclo = await pedir(porta, { metodo: 'POST', caminho: '/api/assuntos/abc/pai', cabecalhos: JSON_TIPO, corpo: '{"pai":"def"}' });
  expect([ciclo.status, JSON.parse(ciclo.corpo)]).toEqual([409, { erro: 'isso criaria um ciclo' }]);
  expect((await pedir(porta, { metodo: 'POST', caminho: '/api/assuntos/abc/pai', cabecalhos: JSON_TIPO, corpo: '{"pai":7}' })).status).toBe(400);
  const interno = await pedir(porta, { caminho: '/api/arquivo' });
  expect(interno.status).toBe(500);
  expect(interno.corpo).not.toContain('segredo');
});

test('os filtros do quadro vêm da consulta, com os padrões da configuração', async () => {
  const vistos: unknown[] = [];
  const { porta } = await subir({ filtrosPadrao: () => ({ headless: false, dias: 14, arquivadas: false }), quadroComMaquinas: (f) => (vistos.push(f), {}) as never });
  await pedir(porta, { caminho: '/api/quadro' });
  await pedir(porta, { caminho: '/api/quadro?headless=1&dias=todas' });
  await pedir(porta, { caminho: '/api/quadro?dias=30' });
  await pedir(porta, { caminho: '/api/quadro?arquivadas=1' });
  await pedir(porta, { caminho: '/api/quadro?arquivadas=0&headless=1' });
  await pedir(porta, { caminho: '/api/quadro?arquivadas=sim' });
  expect(vistos).toEqual([
    { headless: false, dias: 14, arquivadas: false },
    { headless: true, dias: null, arquivadas: false },
    { headless: false, dias: 30, arquivadas: false },
    { headless: false, dias: 14, arquivadas: true },
    { headless: true, dias: 14, arquivadas: false },
    { headless: false, dias: 14, arquivadas: false },
  ]);
});

test('para outro servidor (/par/api) o filtro das arquivadas vale igual', async () => {
  const vistos: unknown[] = [];
  const { porta } = await subir({
    filtrosPadrao: () => ({ headless: false, dias: 14, arquivadas: false }),
    quadro: (f) => (vistos.push(f), {}) as never,
    maquinas: { parDoToken: (cabecalho: string | undefined) => (cabecalho === 'Bearer token-do-par' ? 'notebook' : null) } as never,
  });
  for (const consulta of ['headless=0&dias=14&arquivadas=1', 'headless=0&dias=14&arquivadas=0', 'headless=1&dias=todas']) {
    expect((await pedir(porta, { caminho: `/par/api/quadro?${consulta}`, cabecalhos: { authorization: 'Bearer token-do-par' } })).status).toBe(200);
  }
  expect(vistos).toEqual([
    { headless: false, dias: 14, arquivadas: true },
    { headless: false, dias: 14, arquivadas: false },
    { headless: true, dias: null, arquivadas: false },
  ]);
});

test('o quadro vem com versão (ETag); a mesma versão de novo dá 304 sem corpo, e a hora da leitura não conta', async () => {
  let n = 0;
  let assuntos: unknown[] = [{ id: 'a' }];
  // A cada leitura, `geradoEm` e o `vistoEm` da outra máquina mudam; o que a tela mostra, não.
  const quadro = () => ((n += 1), { geradoEm: `2026-11-27T10:00:0${n}.000Z`, assuntos, maquinas: [{ id: 'servidor', vistoEm: `t${n}`, quadro: { geradoEm: `g${n}`, assuntos: [] } }] }) as never;
  const { porta } = await subir({ filtrosPadrao: () => ({ headless: false, dias: 14 }), quadroComMaquinas: quadro });
  const primeira = await pedir(porta, { caminho: '/api/quadro' });
  const versao = String(primeira.cabecalhos.etag);
  expect(primeira.status).toBe(200);
  expect(versao).toMatch(/^".+"$/);
  const igual = await pedir(porta, { caminho: '/api/quadro', cabecalhos: { 'If-None-Match': versao } });
  expect(igual.status).toBe(304);
  expect(igual.corpo).toBe('');
  expect(igual.cabecalhos.etag).toBe(versao);
  assuntos = [{ id: 'a' }, { id: 'b' }];
  const mudou = await pedir(porta, { caminho: '/api/quadro', cabecalhos: { 'If-None-Match': versao } });
  expect(mudou.status).toBe(200);
  expect(mudou.cabecalhos.etag).not.toBe(versao);
  expect(JSON.parse(mudou.corpo).assuntos).toHaveLength(2);
});

test('cor do assunto: a rota só aceita null ou uma cor da paleta', async () => {
  const vistos: unknown[] = [];
  const { porta } = await subir({ definirCor: async (id, cor) => void vistos.push([id, cor]) });
  const postar = (corpo: string) => pedir(porta, { metodo: 'POST', caminho: '/api/assuntos/abc/cor', cabecalhos: JSON_TIPO, corpo });
  expect((await postar('{"cor":"verde"}')).status).toBe(200);
  expect((await postar('{"cor":null}')).status).toBe(200);
  for (const ruim of ['{"cor":"fucsia"}', '{"cor":"#ff0000"}', '{"cor":7}', '{"cor":""}', '{}']) expect([ruim, (await postar(ruim)).status]).toEqual([ruim, 400]);
  expect(vistos).toEqual([['abc', 'verde'], ['abc', null]]);
});

test('cor do grupo: a rota só aceita uma chave de grupo com null ou uma cor da paleta', async () => {
  const vistos: unknown[] = [];
  const { porta } = await subir({ definirCorDoGrupo: async (chave, cor) => void vistos.push([chave, cor]) });
  const postar = (corpo: unknown) => pedir(porta, { metodo: 'POST', caminho: '/api/regioes/cor', cabecalhos: JSON_TIPO, corpo: JSON.stringify(corpo) });
  expect([(await postar({ chave: 'acme/loja', cor: 'verde' })).status, (await postar({ chave: 'local:/r/loja', cor: null })).status]).toEqual([200, 200]);
  const ruins = [{ chave: 'acme/loja', cor: 'fucsia' }, { chave: 'acme/loja', cor: '#ff0000' }, { chave: 'acme/loja' }, { cor: 'verde' }, { chave: '', cor: 'verde' }, { chave: 7, cor: 'verde' }, { chave: '__proto__', cor: 'verde' }, { chave: `pasta:${'x'.repeat(5000)}`, cor: 'verde' }];
  for (const ruim of ruins) expect([JSON.stringify(ruim).slice(0, 40), (await postar(ruim)).status]).toEqual([JSON.stringify(ruim).slice(0, 40), 400]);
  expect(vistos).toEqual([['acme/loja', 'verde'], ['local:/r/loja', null]]);
});

test('cor do grupo: a rota é só desta máquina; para outro servidor (/par/api) ela não existe', async () => {
  const vistos: unknown[] = [];
  const { porta } = await subir({
    definirCorDoGrupo: async (chave, cor) => void vistos.push([chave, cor]),
    maquinas: { parDoToken: (cabecalho: string | undefined) => (cabecalho === 'Bearer token-do-par' ? 'servidor' : null) } as never,
  });
  const r = await pedir(porta, { metodo: 'POST', caminho: '/par/api/regioes/cor', cabecalhos: { ...JSON_TIPO, authorization: 'Bearer token-do-par' }, corpo: '{"chave":"acme/loja","cor":"verde"}' });
  expect([r.status, JSON.parse(r.corpo)]).toEqual([404, { erro: 'rota desconhecida' }]);
  expect(vistos).toEqual([]);
});

// Os da API em detalhe: servidor/http.repasse.test.ts.
test('toda resposta leva uma CSP, o nosniff e o no-referrer: a da página na página, e a dos dados (sem script nem rede) em /api e /par', async () => {
  const { porta } = await subir();
  const dosDados = CABECALHOS_DA_API['Content-Security-Policy'];
  for (const [caminho, politica] of [['/', POLITICA_CSP], ['/issues', POLITICA_CSP], ['/assets/app.js', POLITICA_CSP], ['/api/saude', dosDados], ['/api/nao-existe', dosDados], ['/assets/falta.js', dosDados]]) {
    const r = await pedir(porta, { caminho: caminho! });
    expect([caminho, r.cabecalhos['content-security-policy'], r.cabecalhos['x-content-type-options'], r.cabecalhos['referrer-policy']]).toEqual([caminho, politica, 'nosniff', 'no-referrer']);
  }
});
