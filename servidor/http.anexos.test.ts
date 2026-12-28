// As rotas dos anexos no chat: o envio em bytes com o teto aplicado durante a leitura, a leitura de volta com os
// cabeçalhos que não deixam o navegador abrir o que não é imagem, a mensagem com anexos, e que nada disso existe para o
// par (e por isso para o repasse de outra máquina).

import http from 'node:http';
import { afterEach, expect, test, vi } from 'vitest';
import { MAX_BYTES_DO_ANEXO } from '../compartilhado/anexos.ts';
import { pngFalso } from '../testes/anexos.ts';
import type { App, Ouvinte } from './app.ts';
import { lerConfig } from './config.ts';
import { criarServidorHttp, disposicaoDoAnexo, escutar } from './http.ts';
import { entradaAberta } from '../testes/entrada.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const ANEXO = '0f0e0d0c-0b0a-4909-8807-060504030201';
let servidor: http.Server | null = null;
afterEach(async () => {
  servidor?.closeAllConnections();
  await new Promise((ok) => (servidor ? servidor.close(ok) : ok(null)));
  servidor = null;
});

async function subir(o: { inatividadeMs?: number } = {}) {
  const ok = { ok: true, simulado: false, mensagem: 'feito', passos: [] };
  const guardado = { id: ANEXO, nome: 'tela.png', classe: 'imagem', tipo: 'image/png', tamanho: 64 };
  const app = {
    enviarMensagem: vi.fn(async () => ok),
    anexos: {
      podeReceber: vi.fn((): unknown => null),
      guardar: vi.fn(async (): Promise<unknown> => guardado),
      pendentes: vi.fn(async () => [guardado]),
      descartar: vi.fn(async () => ({ ok: true })),
      ler: vi.fn(async (): Promise<unknown> => ({ nome: 'tela.png', imagem: 'image/png', dados: pngFalso() })),
    },
    maquinas: { parDoToken: (cabecalho?: string) => (cabecalho === 'Bearer do-par' ? { nome: 'servidor', token: 'do-par' } : null) },
    aoMudar: (_fn: Ouvinte) => () => {},
  };
  servidor = criarServidorHttp(app as unknown as App, lerConfig({ QUADRO_SIMULAR: '1' }, '/tmp'), { ...o, entrada: entradaAberta });
  const { port } = await escutar(servidor, 0);
  return { app, port, base: `http://127.0.0.1:${port}` };
}

type Resposta = { status: number; cabecalhos: http.IncomingHttpHeaders; corpo: Buffer };

/** Um pedido cru: `corpo` em pedaços vai sem `Content-Length` (o servidor só sabe o tamanho lendo). */
function pedir(port: number, o: { metodo?: string; caminho: string; cabecalhos?: Record<string, string>; corpo?: Buffer | Buffer[]; segurar?: boolean }): Promise<Resposta> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: o.metodo ?? 'POST', path: o.caminho, headers: o.cabecalhos ?? {} }, (res) => {
      const pedacos: Buffer[] = [];
      res.on('data', (d: Buffer) => pedacos.push(d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, cabecalhos: res.headers, corpo: Buffer.concat(pedacos) }));
    });
    // O servidor responde e fecha antes de o corpo acabar (413): o erro de escrita depois da resposta não é o resultado.
    req.on('error', (e) => setTimeout(() => reject(e), 500));
    if (Array.isArray(o.corpo)) {
      for (const p of o.corpo) req.write(p);
      if (!o.segurar) req.end();
    } else req.end(o.corpo);
  });
}
const erro = (r: Resposta) => (JSON.parse(r.corpo.toString('utf8')) as { erro?: string }).erro;
const BYTES = { 'Content-Type': 'application/octet-stream', 'X-Quadro-Nome': encodeURIComponent('tela do login ção.png') };

test('enviar um anexo: os bytes chegam inteiros à aplicação, com o nome decodificado', async () => {
  const { app, port } = await subir();
  const dados = pngFalso(800, 600, 300_000);
  const r = await pedir(port, { caminho: `/api/assuntos/${ID}/anexos`, cabecalhos: BYTES, corpo: dados });
  expect(r.status).toBe(200);
  expect(JSON.parse(r.corpo.toString('utf8'))).toEqual({ ok: true, simulado: false, anexo: { id: ANEXO, nome: 'tela.png', classe: 'imagem', tipo: 'image/png', tamanho: 64 } });
  expect(app.anexos.guardar).toHaveBeenCalledTimes(1);
  const [id, nome, recebido] = app.anexos.guardar.mock.calls[0] as unknown as [string, string, Buffer];
  expect([id, nome]).toEqual([ID, 'tela do login ção.png']);
  expect(recebido.equals(dados)).toBe(true);
});

test('o teto vale durante a leitura: o que passa de 10 MB não chega à aplicação, declarado ou não', async () => {
  const { app, port } = await subir();
  // Declarado maior do que o teto: recusado sem ler.
  const declarado = await pedir(port, { caminho: `/api/assuntos/${ID}/anexos`, cabecalhos: { ...BYTES, 'Content-Length': String(MAX_BYTES_DO_ANEXO + 1) }, corpo: [Buffer.alloc(1024)], segurar: true });
  expect(declarado.status).toBe(413);
  expect(erro(declarado)).toMatch(/passa de 10,0 MB/);
  // Sem declarar (em pedaços): o servidor conta o que chega e corta no teto.
  const pedaco = Buffer.alloc(1024 * 1024, 7);
  const emPedacos = await pedir(port, { caminho: `/api/assuntos/${ID}/anexos`, cabecalhos: BYTES, corpo: [...Array.from({ length: 10 }, () => pedaco), Buffer.alloc(1)] });
  expect(emPedacos.status).toBe(413);
  expect(app.anexos.guardar).not.toHaveBeenCalled();
  // No limite exato, passa.
  const noLimite = await pedir(port, { caminho: `/api/assuntos/${ID}/anexos`, cabecalhos: BYTES, corpo: Array.from({ length: 10 }, () => pedaco) });
  expect(noLimite.status).toBe(200);
  expect((app.anexos.guardar.mock.calls[0] as unknown as [string, string, Buffer])[2].length).toBe(MAX_BYTES_DO_ANEXO);
});

test('o envio parado no meio é cortado por inatividade, e o que não é bytes é recusado', async () => {
  const { app, port } = await subir({ inatividadeMs: 80 });
  const parado = await pedir(port, { caminho: `/api/assuntos/${ID}/anexos`, cabecalhos: BYTES, corpo: [Buffer.alloc(10)], segurar: true });
  expect(parado.status).toBe(408);
  expect((await pedir(port, { caminho: `/api/assuntos/${ID}/anexos`, cabecalhos: { 'Content-Type': 'application/json' }, corpo: Buffer.from('{}') })).status).toBe(415);
  expect((await pedir(port, { caminho: `/api/assuntos/${ID}/anexos`, cabecalhos: { 'Content-Type': 'multipart/form-data; boundary=x' }, corpo: Buffer.from('x') })).status).toBe(415);
  expect((await pedir(port, { caminho: `/api/assuntos/${ID}/anexos`, cabecalhos: { ...BYTES, 'X-Quadro-Nome': '%E0%A4%A' }, corpo: Buffer.from('x') })).status).toBe(400);
  // Origin de outro site: recusado antes de qualquer leitura, como toda rota de ação.
  expect((await pedir(port, { caminho: `/api/assuntos/${ID}/anexos`, cabecalhos: { ...BYTES, Origin: 'https://exemplo.com' }, corpo: Buffer.from('x') })).status).toBe(403);
  expect(app.anexos.guardar).not.toHaveBeenCalled();
});

test('a recusa e a simulação da aplicação saem como vieram, e o erro não leva o nome nem o conteúdo', async () => {
  const { app, port } = await subir();
  app.anexos.podeReceber.mockReturnValueOnce({ status: 409, erro: 'Esta sessão foi aberta por fora do Quadro' });
  const recusa = await pedir(port, { caminho: `/api/assuntos/${ID}/anexos`, cabecalhos: BYTES, corpo: Buffer.from('conteúdo secreto') });
  expect(recusa.status).toBe(409);
  expect(recusa.corpo.toString('utf8')).not.toMatch(/tela do login|conteúdo secreto/);
  app.anexos.podeReceber.mockReturnValueOnce({ simulado: { ok: true, simulado: true, mensagem: 'Simulação: o anexo não foi guardado.', passos: [] } });
  const simulado = await pedir(port, { caminho: `/api/assuntos/${ID}/anexos`, cabecalhos: BYTES, corpo: Buffer.from('x') });
  expect(JSON.parse(simulado.corpo.toString('utf8'))).toMatchObject({ ok: true, simulado: true });
  expect(app.anexos.guardar).not.toHaveBeenCalled();
  app.anexos.guardar.mockResolvedValueOnce({ status: 415, erro: 'O nome diz .png, mas o conteúdo não é PNG.' });
  const tipo = await pedir(port, { caminho: `/api/assuntos/${ID}/anexos`, cabecalhos: BYTES, corpo: Buffer.from('x') });
  expect([tipo.status, erro(tipo)]).toEqual([415, 'O nome diz .png, mas o conteúdo não é PNG.']);
});

test('ler de volta: a imagem como imagem; o resto só como download, com nosniff e o nome seguro no cabeçalho', async () => {
  const { app, port } = await subir();
  const img = await pedir(port, { metodo: 'GET', caminho: `/api/assuntos/${ID}/anexos/${ANEXO}` });
  expect(img.status).toBe(200);
  expect(img.cabecalhos).toMatchObject({ 'content-type': 'image/png', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' });
  expect(img.cabecalhos['content-disposition']).toBe(`inline; filename="tela.png"; filename*=UTF-8''tela.png`);
  expect(img.corpo.equals(pngFalso())).toBe(true);
  expect(app.anexos.ler).toHaveBeenCalledWith(ID, ANEXO);
  // Um HTML com nome malicioso: nunca `text/html`, nunca inline, e o nome não quebra o cabeçalho.
  app.anexos.ler.mockResolvedValueOnce({ nome: 'página "x"\'; (1)*.html', imagem: null, dados: Buffer.from('<script>alert(1)</script>') });
  const html = await pedir(port, { metodo: 'GET', caminho: `/api/assuntos/${ID}/anexos/${ANEXO}` });
  expect(html.cabecalhos).toMatchObject({ 'content-type': 'application/octet-stream', 'x-content-type-options': 'nosniff' });
  expect(html.cabecalhos['content-disposition']).toBe(`attachment; filename="p_gina_x_1_.html"; filename*=UTF-8''p%C3%A1gina%20%22x%22%27%3B%20%281%29%2A.html`);
  app.anexos.ler.mockResolvedValueOnce(null);
  expect((await pedir(port, { metodo: 'GET', caminho: `/api/assuntos/${ID}/anexos/${ANEXO}` })).status).toBe(404);
  // O id do anexo tem forma de UUID: caminho nenhum chega à aplicação.
  app.anexos.ler.mockClear();
  for (const ruim of ['..%2F..%2Fetc%2Fpasswd', '../segredo', 'a.png', `${ANEXO}/..`]) {
    expect((await pedir(port, { metodo: 'GET', caminho: `/api/assuntos/${ID}/anexos/${ruim}` })).status).toBe(404);
  }
  expect(app.anexos.ler).not.toHaveBeenCalled();
  expect(disposicaoDoAnexo('ç', false)).toBe(`attachment; filename="_"; filename*=UTF-8''%C3%A7`);
});

test('os que esperam, tirar um, e a mensagem com anexos (o texto pode vir vazio; a lista é conferida)', async () => {
  const { app, base } = await subir();
  const post = async (caminho: string, corpo: unknown) => {
    const r = await fetch(`${base}/api${caminho}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    return { status: r.status, dados: (await r.json()) as Record<string, unknown> };
  };
  expect(await (await fetch(`${base}/api/assuntos/${ID}/anexos`)).json()).toMatchObject({ anexos: [{ id: ANEXO }] });
  expect((await post(`/assuntos/${ID}/anexos/${ANEXO}/descartar`, {})).dados).toEqual({ ok: true });
  expect(app.anexos.descartar).toHaveBeenCalledWith(ID, ANEXO);

  expect((await post(`/assuntos/${ID}/mensagem`, { texto: 'veja', anexos: [ANEXO] })).status).toBe(200);
  expect(app.enviarMensagem).toHaveBeenLastCalledWith(ID, 'veja', [ANEXO], { deFora: false });
  expect((await post(`/assuntos/${ID}/mensagem`, { anexos: [ANEXO] })).status).toBe(200);
  expect(app.enviarMensagem).toHaveBeenLastCalledWith(ID, '', [ANEXO], { deFora: false });
  // Sem anexos, a mensagem continua como era: texto obrigatório, e a aplicação recebe só o texto.
  expect((await post(`/assuntos/${ID}/mensagem`, { texto: 'oi', anexos: [] })).status).toBe(200);
  expect(app.enviarMensagem).toHaveBeenLastCalledWith(ID, 'oi', [], { deFora: false });
  expect((await post(`/assuntos/${ID}/mensagem`, { texto: '', anexos: [] })).status).toBe(400);
  const chamadas = app.enviarMensagem.mock.calls.length;
  const seis = Array.from({ length: 6 }, (_, n) => `0f0e0d0c-0b0a-4909-8807-06050403020${n}`);
  for (const ruim of [seis, [ANEXO, ANEXO], ['../../etc/passwd'], 'x', [1], { 0: ANEXO }]) {
    expect((await post(`/assuntos/${ID}/mensagem`, { texto: 'veja', anexos: ruim })).status).toBe(400);
  }
  expect((await post(`/assuntos/${ID}/mensagem`, { texto: 'x'.repeat(100_001), anexos: [ANEXO] })).status).toBe(400);
  expect(app.enviarMensagem).toHaveBeenCalledTimes(chamadas);
});

test('para o par (e por isso para o assunto de outra máquina, pelo repasse) os anexos não existem', async () => {
  const { app, port } = await subir();
  const doPar = { Authorization: 'Bearer do-par' };
  const envio = await pedir(port, { caminho: `/par/api/assuntos/${ID}/anexos`, cabecalhos: { ...BYTES, ...doPar }, corpo: pngFalso() });
  expect([envio.status, erro(envio)]).toEqual([404, 'rota desconhecida']);
  expect((await pedir(port, { metodo: 'GET', caminho: `/par/api/assuntos/${ID}/anexos/${ANEXO}`, cabecalhos: doPar })).status).toBe(404);
  expect((await pedir(port, { metodo: 'GET', caminho: `/par/api/assuntos/${ID}/anexos`, cabecalhos: doPar })).status).toBe(404);
  const json = { ...doPar, 'Content-Type': 'application/json' };
  expect((await pedir(port, { caminho: `/par/api/assuntos/${ID}/anexos/${ANEXO}/descartar`, cabecalhos: json, corpo: Buffer.from('{}') })).status).toBe(404);
  // A mensagem do par continua valendo, mas nunca com anexos.
  const comAnexo = await pedir(port, { caminho: `/par/api/assuntos/${ID}/mensagem`, cabecalhos: json, corpo: Buffer.from(JSON.stringify({ texto: 'veja', anexos: [ANEXO] })) });
  expect([comAnexo.status, erro(comAnexo)]).toEqual([403, expect.stringContaining('não viaja')]);
  expect((await pedir(port, { caminho: `/par/api/assuntos/${ID}/mensagem`, cabecalhos: json, corpo: Buffer.from(JSON.stringify({ texto: 'veja' })) })).status).toBe(200);
  expect(app.enviarMensagem).toHaveBeenCalledTimes(1);
  expect(app.anexos.guardar).not.toHaveBeenCalled();
  expect(app.anexos.ler).not.toHaveBeenCalled();
});
