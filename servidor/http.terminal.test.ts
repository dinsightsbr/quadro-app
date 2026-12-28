// Rotas do terminal do cartão: abrir, entrada, tamanho, a saída por SSE (numerada, com reconexão), encerrar, o
// limite e as recusas (sem token local, com Origin de fora, com Host de fora). A aplicação é de mentira, mas os
// terminais são de verdade: um `cat` no pty, nunca o `claude`.

import http from 'node:http';
import { afterEach, expect, test } from 'vitest';
import { lerSaidaDoTerminal } from '../testes/sse.ts';
import { ErroApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { GerenteTerminais } from './terminal/gerente.ts';
import { abrirPty } from './terminal/pty.ts';
import { entradaAberta, entradaDe } from '../testes/entrada.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = 'a'.repeat(43);
const fechar: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const fn of fechar.splice(0)) await fn();
});

const passo = (ms = 20) => new Promise((ok) => setTimeout(ok, ms));
async function ate(fn: () => boolean, oQue: () => string, ms = 8000): Promise<void> {
  const fim = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > fim) throw new Error(`não aconteceu no prazo: ${oQue()}`);
    await passo();
  }
}

async function subir(o: { tokenLocal?: string } = {}) {
  const g = new GerenteTerminais({ abrirPty, python: 'python3', agora: Date.now, avisar: () => {}, prazos: { pedidoMs: 300, termMs: 800, matarMs: 3000 } });
  const feito = { ok: true, simulado: true, mensagem: 'feito', passos: [] };
  const semTerminal = () => new ErroApp(409, 'O terminal deste assunto não está aberto.');
  const app = {
    terminal: {
      abrir: async (id: string, t: { cols: number; rows: number }) => {
        try {
          g.abrir({ id, comando: 'cat', args: [], cwd: process.cwd(), env: { PATH: process.env.PATH ?? '' }, ...t, simulado: true });
          return feito;
        } catch (e) {
          return { ...feito, ok: false, mensagem: (e as Error).message };
        }
      },
      entrada: (id: string, dados: string) => {
        if (!g.entrada(id, dados)) throw semTerminal();
      },
      tamanho: (id: string, cols: number, rows: number) => {
        if (!g.tamanho(id, cols, rows)) throw semTerminal();
      },
      encerrar: async (id: string) => ((await g.encerrar(id)) ? feito : { ...feito, ok: false }),
      assinar: g.assinar.bind(g),
    },
    aoMudar: () => () => {},
  };
  const servidor = criarServidorHttp(app as unknown as App, lerConfig({ QUADRO_SIMULAR: '1' }, '/tmp'), { entrada: o.tokenLocal ? entradaDe(o.tokenLocal) : entradaAberta });
  const { port } = await escutar(servidor, 0);
  fechar.push(async () => {
    servidor.closeAllConnections();
    await new Promise((ok) => servidor.close(ok));
    await g.encerrarTodos();
  });
  const base = `http://127.0.0.1:${port}/api`;
  const post = async (caminho: string, corpo: unknown, cabecalhos: Record<string, string> = {}) => {
    const r = await fetch(`${base}${caminho}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(o.tokenLocal ? { Authorization: `Bearer ${o.tokenLocal}` } : {}), ...cabecalhos }, body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) });
    return { status: r.status, dados: (await r.json()) as Record<string, unknown> };
  };
  return { g, base, port, post };
}

/** Lê a saída do terminal pelo SSE, como a tela faz. */
const ouvir = (base: string, id: string, o: { desde?: string; ultimo?: string; cabecalhos?: Record<string, string> } = {}) =>
  lerSaidaDoTerminal(`${base}/assuntos/${id}/terminal/saida${o.desde ? `?desde=${encodeURIComponent(o.desde)}` : ''}`, { ...(o.ultimo ? { 'Last-Event-ID': o.ultimo } : {}), ...o.cabecalhos });

test('abrir, digitar e ler: a entrada vai por POST, a saída volta por SSE em pedaços numerados, e o tamanho é validado', async () => {
  const { base, post, g } = await subir();
  expect((await post(`/assuntos/${ID}/terminal`, { cols: 0, rows: 24 })).status).toBe(400);
  expect((await post(`/assuntos/${ID}/terminal`, { cols: '80', rows: 24 })).status).toBe(400);
  expect((await post(`/assuntos/${ID}/terminal/entrada`, { dados: 'x' })).status).toBe(409);
  expect(await post(`/assuntos/${ID}/terminal`, { cols: 90, rows: 28 })).toMatchObject({ status: 200, dados: { ok: true } });

  const tela = await ouvir(base, ID);
  expect(tela.tipo).toContain('text/event-stream');
  await tela.chegou('inicio');
  expect(tela.inicio()).toEqual({ vivo: true, simulado: true, desde: expect.any(String), reinicio: true, cols: 90, rows: 28 });
  // Depois do que estava guardado vem o `pronto`: daí em diante a saída é ao vivo.
  await tela.chegou('pronto');
  expect(await post(`/assuntos/${ID}/terminal/entrada`, { dados: 'um\r' })).toEqual({ status: 200, dados: { ok: true } });
  await tela.tem('um\r\num');
  await post(`/assuntos/${ID}/terminal/entrada`, { dados: 'dois é com acento\r' });
  await tela.tem('dois é com acento\r\ndois é com acento');
  const ids = tela.saidas().map((e) => e.id!);
  const marca = ids[0]!.split(':')[0]!;
  expect(ids).toEqual(ids.map((_, n) => `${marca}:${n + 1}`));

  expect((await post(`/assuntos/${ID}/terminal/entrada`, {})).status).toBe(400);
  expect((await post(`/assuntos/${ID}/terminal/entrada`, { dados: '' })).status).toBe(400);
  expect((await post(`/assuntos/${ID}/terminal/entrada`, { dados: 'x'.repeat(256 * 1024 + 1) })).status).toBe(400);
  expect((await post(`/assuntos/${ID}/terminal/tamanho`, { cols: 132, rows: 43 })).status).toBe(200);
  expect(g.situacao(ID)).toMatchObject({ cols: 132, rows: 43 });
  expect((await post(`/assuntos/${ID}/terminal/tamanho`, { cols: 132 })).status).toBe(400);
  expect((await post(`/assuntos/${ID}/terminal/tamanho`, { cols: 5000, rows: 43 })).status).toBe(400);
  expect(g.situacao(ID)).toMatchObject({ cols: 132, rows: 43 });
  tela.cortar();
});

test('reconexão: quem diz o último pedaço que tem (Last-Event-ID ou ?desde=) recebe só o que falta; sem dizer, a tela recomeça do que está guardado', async () => {
  const { base, post } = await subir();
  await post(`/assuntos/${ID}/terminal`, { cols: 80, rows: 24 });
  const primeira = await ouvir(base, ID);
  await post(`/assuntos/${ID}/terminal/entrada`, { dados: 'antes\r' });
  await primeira.tem('antes\r\nantes');
  const ultimo = primeira.saidas().at(-1)!.id!;
  primeira.cortar();
  // O painel fechou; o terminal continua no servidor e o que ele escreve fica guardado.
  await post(`/assuntos/${ID}/terminal/entrada`, { dados: 'depois\r' });

  const pelaConsulta = await ouvir(base, ID, { desde: ultimo });
  await pelaConsulta.tem('depois\r\ndepois');
  expect(pelaConsulta.inicio().reinicio).toBe(false);
  expect(pelaConsulta.texto()).not.toContain('antes');
  expect(Number(pelaConsulta.saidas()[0]!.id!.split(':')[1])).toBe(Number(ultimo.split(':')[1]) + 1);
  pelaConsulta.cortar();

  // O navegador reconecta sozinho com o cabeçalho, que vale sobre o `desde` antigo do endereço.
  const peloCabecalho = await ouvir(base, ID, { desde: 'velho:1', ultimo });
  await peloCabecalho.tem('depois\r\ndepois');
  expect(peloCabecalho.inicio().reinicio).toBe(false);
  expect(peloCabecalho.texto()).not.toContain('antes');
  peloCabecalho.cortar();

  const doZero = await ouvir(base, ID);
  await doZero.tem('depois\r\ndepois');
  expect(doZero.inicio().reinicio).toBe(true);
  // A ordem: o começo, tudo o que estava guardado e só então o `pronto`.
  await doZero.chegou('pronto');
  const tipos = doZero.eventos.map((e) => e.tipo);
  expect(tipos[0]).toBe('inicio');
  expect(tipos.indexOf('pronto')).toBeGreaterThan(tipos.lastIndexOf('saida'));
  expect(doZero.texto()).toContain('antes\r\nantes');
  doZero.cortar();
});

test('encerrar: quem lia recebe o fim e o fechamento, a ligação termina, e depois não há o que ler', async () => {
  const { base, post, g } = await subir();
  await post(`/assuntos/${ID}/terminal`, { cols: 80, rows: 24 });
  const tela = await ouvir(base, ID);
  await tela.chegou('inicio');
  expect(await post(`/assuntos/${ID}/terminal/encerrar`, {})).toMatchObject({ status: 200, dados: { ok: true } });
  await tela.chegou('fechado');
  expect(tela.eventos.map((e) => e.tipo)).toEqual(expect.arrayContaining(['fim', 'fechado']));
  await ate(() => tela.acabou(), () => 'a ligação terminar');
  expect(g.situacao(ID)).toBeNull();
  const depois = await ouvir(base, ID);
  await depois.chegou('fechado');
  expect(depois.eventos.map((e) => e.tipo)).toEqual(['fechado']);
  expect((await post(`/assuntos/${ID}/terminal/entrada`, { dados: 'x' })).status).toBe(409);
  // Encerrar de novo (ou voltar ao fio sem terminal) não é erro.
  expect((await post(`/assuntos/${ID}/terminal/encerrar`, {})).status).toBe(200);
});

test('limite de 4 terminais: o quinto é recusado com mensagem clara', async () => {
  const { post, g } = await subir();
  const id = (n: number) => ID.replace(/1$/, String(n));
  for (let n = 1; n <= 4; n += 1) expect((await post(`/assuntos/${id(n)}/terminal`, { cols: 80, rows: 24 })).dados).toMatchObject({ ok: true });
  expect((await post(`/assuntos/${id(5)}/terminal`, { cols: 80, rows: 24 })).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/4 terminais abertos neste servidor/) });
  expect(g.vivos()).toHaveLength(4);
});

test('a entrada do terminal recusa quem não tem o token local, Origin de fora, Host de fora e corpo que não é JSON, e nada chega ao programa', async () => {
  const { base, port, post, g } = await subir({ tokenLocal: TOKEN });
  await post(`/assuntos/${ID}/terminal`, { cols: 80, rows: 24 });
  const tela = await ouvir(base, ID, { cabecalhos: { Authorization: `Bearer ${TOKEN}` } });
  await tela.chegou('inicio');
  const entrada = `/assuntos/${ID}/terminal/entrada`;
  const corpo = { dados: 'echo invasor\r' };

  expect((await post(entrada, corpo, { Authorization: '' })).status).toBe(401);
  expect((await post(entrada, corpo, { Authorization: `Bearer ${'b'.repeat(43)}` })).status).toBe(401);
  for (const origem of ['https://malicioso.example', 'http://127.0.0.1:1', `http://localhost.malicioso.example:${port}`, 'null']) {
    expect((await post(entrada, corpo, { Origin: origem })).status, origem).toBe(403);
  }
  // Formulário de outro site não consegue mandar JSON sem pedir licença; texto puro é recusado.
  expect((await post(entrada, JSON.stringify(corpo), { 'Content-Type': 'text/plain' })).status).toBe(415);
  // Outro nome apontando para 127.0.0.1 (DNS rebinding): o Host não é o do servidor.
  const comOutroHost = await new Promise<number>((ok, falhou) => {
    const pedido = http.request({ host: '127.0.0.1', port, path: `/api${entrada}`, method: 'POST', headers: { Host: `malicioso.example:${port}`, 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` } }, (res) => {
      res.resume();
      ok(res.statusCode ?? 0);
    });
    pedido.on('error', falhou);
    pedido.end(JSON.stringify(corpo));
  });
  expect(comOutroHost).toBe(403);
  // Abrir, mudar o tamanho e encerrar têm as mesmas recusas.
  for (const caminho of ['', '/tamanho', '/encerrar']) {
    expect((await post(`/assuntos/${ID}/terminal${caminho}`, { cols: 80, rows: 24 }, { Authorization: '' })).status, caminho).toBe(401);
    expect((await post(`/assuntos/${ID}/terminal${caminho}`, { cols: 80, rows: 24 }, { Origin: 'https://malicioso.example' })).status, caminho).toBe(403);
  }
  // A saída é a conversa da pessoa: sem token não se lê, e página de outra origem não lê nem com ele.
  expect((await ouvir(base, ID)).status).toBe(401);
  expect((await ouvir(base, ID, { cabecalhos: { Authorization: `Bearer ${TOKEN}`, Origin: 'https://malicioso.example' } })).status).toBe(403);

  await passo(200);
  expect(tela.texto()).not.toContain('invasor');
  expect(g.vivo(ID)).toBe(true);
  // A própria interface (mesma origem) e quem tem o token passam.
  expect((await post(entrada, { dados: 'da pessoa\r' }, { Origin: `http://127.0.0.1:${port}` })).status).toBe(200);
  await tela.tem('da pessoa\r\nda pessoa');
  tela.cortar();
});
