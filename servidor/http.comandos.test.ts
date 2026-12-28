// As rotas do terminal de comandos ("Rodar no terminal"): escrever o comando sem Enter, a saída por SSE, a entrada (o
// Enter é da pessoa), encerrar, e as recusas: o que não é uma linha, Origin de fora (também na leitura), quem não tem o
// token local. O terminal é de verdade, em simulação: o programa inofensivo (eco.ts) no pty, que só repete o que se
// digita. Nenhum shell roda.

import { afterEach, expect, test, vi } from 'vitest';
import { lerSaidaDoTerminal } from '../testes/sse.ts';
import { ErroApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { comandoSimulado } from './terminal/comando.ts';
import { criarTerminaisDeComandos } from './terminal/comandos.ts';
import { GerenteTerminais } from './terminal/gerente.ts';
import { abrirPty } from './terminal/pty.ts';
import { entradaAberta, entradaDe } from '../testes/entrada.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = 'b'.repeat(43);
const SEGREDO = 'segredo-digitado-0000';

const fechar: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const fn of fechar.splice(0)) await fn();
  vi.restoreAllMocks();
});

async function subir(o: { tokenLocal?: string } = {}) {
  const g = new GerenteTerminais({ abrirPty, python: 'python3', agora: Date.now, avisar: () => {}, prazos: { pedidoMs: 300, termMs: 800, matarMs: 3000 } });
  const registros: unknown[] = [];
  const comandos = criarTerminaisDeComandos({ terminais: g, max: 4, simulado: true, programaSimulado: comandoSimulado, env: { PATH: process.env.PATH ?? '' }, registrar: async (r) => void registros.push(r), escrita: { quietoMs: 150, maxMs: 3000 } });
  const fechado = () => new ErroApp(409, 'O terminal de comandos deste assunto não está aberto.');
  const app = {
    comandos: {
      escrever: (id: string, comando: string, t: { cols: number; rows: number }, n?: number) => comandos.escrever(id, '/tmp', comando, t, n),
      abrir: (id: string, t: { cols: number; rows: number }, n?: number) => comandos.abrir(id, '/tmp', t, n),
      entrada: (id: string, dados: string, n?: number) => {
        if (!comandos.entrada(id, dados, n)) throw fechado();
      },
      tamanho: (id: string, cols: number, rows: number, n?: number) => {
        if (!comandos.tamanho(id, cols, rows, n)) throw fechado();
      },
      encerrar: (id: string, o?: { n?: number; forcar?: boolean }) => comandos.encerrar(id, o),
      assinar: (id: string, desde: string | null, ouvinte: never, n?: number) => comandos.assinar(id, desde, ouvinte, n),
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
  const auth: Record<string, string> = o.tokenLocal ? { Authorization: `Bearer ${o.tokenLocal}` } : {};
  const post = async (caminho: string, corpo: unknown, cabecalhos: Record<string, string> = {}) => {
    const r = await fetch(`${base}${caminho}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth, ...cabecalhos }, body: JSON.stringify(corpo) });
    return { status: r.status, dados: (await r.json()) as Record<string, unknown> };
  };
  const ouvir = (cabecalhos: Record<string, string> = {}, t?: number) => lerSaidaDoTerminal(`${base}/assuntos/${ID}/comandos/terminal/saida${t ? `?t=${t}` : ''}`, { ...auth, ...cabecalhos });
  return { g, base, post, ouvir, registros };
}

const ROTA = `/assuntos/${ID}/comandos/terminal`;

test('Rodar no terminal: o comando é escrito sem Enter; o Enter é da pessoa; nem o comando nem o que ela digita vão para log ou registro', async () => {
  const espias = (['log', 'info', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m));
  const s = await subir();
  expect((await s.post(ROTA, { comando: 'npm test', cols: 0, rows: 24 })).status).toBe(400);
  expect((await s.post(ROTA, { comando: ['npm test'], cols: 80, rows: 24 })).status).toBe(400);
  expect((await s.post(ROTA, { cols: 80, rows: 24 })).status).toBe(400);
  expect((await s.post(`${ROTA}/entrada`, { dados: 'x' })).status).toBe(409);
  expect((await s.post(`${ROTA}/tamanho`, { cols: 80, rows: 24 })).status).toBe(409);
  // O que não é uma linha de comando não abre terminal: a resposta diz por quê, e nada é escrito.
  for (const ruim of ['cd app\nnpm test', 'npm test\r', 'echo \u001b[2J']) {
    expect(await s.post(ROTA, { comando: ruim, cols: 200, rows: 30 }), JSON.stringify(ruim)).toMatchObject({ status: 200, dados: { ok: false, mensagem: expect.stringMatching(/^Nada foi escrito no terminal/) } });
  }
  expect(s.g.vivos()).toEqual([]);

  const r = await s.post(ROTA, { comando: 'npm run migrar -- --clinica 12 --so-horarios', cols: 200, rows: 30 });
  expect(r).toMatchObject({ status: 200, dados: { ok: true, simulado: true, comando: 'npm run migrar -- --clinica 12 --so-horarios' } });
  const tela = await s.ouvir();
  await tela.chegou('inicio');
  await tela.tem('npm run migrar -- --clinica 12 --so-horarios');
  // Sem Enter: o programa inofensivo só repete a linha quando recebe Enter, e nada foi repetido.
  await new Promise((ok) => setTimeout(ok, 400));
  expect(tela.texto()).not.toContain('eco:');
  // A pessoa aperta Enter: só ela manda.
  expect((await s.post(`${ROTA}/entrada`, { dados: '\r' })).status).toBe(200);
  await tela.tem('eco: npm run migrar -- --clinica 12 --so-horarios');
  expect((await s.post(`${ROTA}/entrada`, { dados: `${SEGREDO}\r` })).status).toBe(200);
  await tela.tem(`eco: ${SEGREDO}`);
  expect((await s.post(`${ROTA}/tamanho`, { cols: 120, rows: 40 })).status).toBe(200);
  expect(await s.post(`${ROTA}/encerrar`, {})).toMatchObject({ status: 200, dados: { ok: true } });
  tela.cortar();
  expect(s.registros).toEqual([
    { acao: 'comando-terminal', alvo: ID, resultado: 'simulado', simulado: true, detalhe: { caracteres: 44, aberto: true } },
    { acao: 'comando-terminal-encerrar', alvo: ID, resultado: 'simulado', simulado: true, detalhe: {} },
  ]);
  for (const e of espias) for (const chamada of e.mock.calls) expect(JSON.stringify(chamada)).not.toMatch(new RegExp(`${SEGREDO}|migrar`));
});

test('o terminal de comandos recusa Origin de fora (também na leitura) e, com token local, quem não o tem', async () => {
  const s = await subir();
  const fora = { Origin: 'http://exemplo.invalid' };
  expect((await s.post(ROTA, { comando: 'npm test', cols: 80, rows: 24 }, fora)).status).toBe(403);
  const leitura = await fetch(`${s.base}${ROTA}/saida`, { headers: fora });
  expect(leitura.status).toBe(403);
  await leitura.body?.cancel();
  expect((await s.post(`${ROTA}/entrada`, { dados: 'x' }, fora)).status).toBe(403);
  expect((await s.post(`${ROTA}/encerrar`, {}, fora)).status).toBe(403);
  expect(s.g.vivos()).toEqual([]);

  const t = await subir({ tokenLocal: TOKEN });
  const semToken = await fetch(`${t.base}${ROTA}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ comando: 'npm test', cols: 80, rows: 24 }) });
  expect(semToken.status).toBe(401);
  await semToken.body?.cancel();
  expect(t.g.vivos()).toEqual([]);
  expect((await t.post(ROTA, { comando: 'npm test', cols: 80, rows: 24 })).status).toBe(200);
  await t.post(`${ROTA}/encerrar`, {});
});

test('mais de um terminal por assunto: abrir pela rota, o número do terminal no corpo, e as mesmas recusas', async () => {
  const s = await subir();
  const tam = { cols: 80, rows: 24 };
  // A rota de abrir tem as proteções do terminal: Origin de fora não abre nada.
  expect((await s.post(`${ROTA}/abrir`, tam, { Origin: 'http://exemplo.invalid' })).status).toBe(403);
  expect(s.g.vivos()).toEqual([]);
  expect((await s.post(`${ROTA}/abrir`, tam)).dados).toMatchObject({ ok: true, terminal: 1 });
  expect((await s.post(`${ROTA}/abrir`, tam)).dados).toMatchObject({ ok: true, terminal: 2 });
  expect(s.g.vivos().sort()).toEqual([`comando:${ID}`, `comando:${ID}:2`]);
  // O número que não é de 1 a 4 é recusado antes de qualquer coisa.
  for (const t of [0, 5, '2', 1.5]) expect((await s.post(`${ROTA}/entrada`, { dados: 'x', t })).status, `t=${String(t)}`).toBe(400);
  expect((await s.post(ROTA, { comando: 'echo oi', ...tam, t: 9 })).status).toBe(400);
  const ruim = await fetch(`${s.base}${ROTA}/saida?t=7`);
  expect(ruim.status).toBe(400);
  await ruim.body?.cancel();
  // O comando e as teclas vão só para o terminal pedido; a saída de cada um é lida pelo número.
  expect((await s.post(ROTA, { comando: 'echo no-dois', ...tam, t: 2 })).dados).toMatchObject({ ok: true });
  const dois = await s.ouvir({}, 2);
  await dois.tem('echo no-dois');
  const um = await s.ouvir();
  await new Promise((ok) => setTimeout(ok, 200));
  expect(um.texto()).not.toContain('no-dois');
  dois.cortar();
  um.cortar();
  // Fechar o 2 não mexe no 1; o terminal que não existe responde 409 nas teclas.
  expect((await s.post(`${ROTA}/encerrar`, { t: 2 })).dados).toMatchObject({ ok: true });
  expect(s.g.vivos()).toEqual([`comando:${ID}`]);
  expect((await s.post(`${ROTA}/entrada`, { dados: 'x', t: 2 })).status).toBe(409);
  expect((await s.post(`${ROTA}/entrada`, { dados: 'x' })).status).toBe(200);
  expect(JSON.stringify(s.registros)).not.toContain('no-dois');
});
