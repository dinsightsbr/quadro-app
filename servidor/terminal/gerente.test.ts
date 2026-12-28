// Os terminais vivos do servidor: saída numerada, o fim recente guardado em memória para quem reabre o painel,
// o limite de terminais e o encerramento. Roda programas do sistema no pty de verdade; nunca o `claude`.

import { afterEach, expect, test } from 'vitest';
import { GerenteTerminais, ErroLimiteDeTerminais, type AvisoTerminal, type PedacoDeSaida } from './gerente.ts';
import { abrirPty, vivo } from './pty.ts';

const gerentes: GerenteTerminais[] = [];
afterEach(async () => {
  for (const g of gerentes.splice(0)) await g.encerrarTodos();
});

const passo = (ms = 20) => new Promise((ok) => setTimeout(ok, ms));
async function ate(fn: () => boolean, oQue: string, ms = 8000): Promise<void> {
  const fim = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > fim) throw new Error(`não aconteceu no prazo: ${oQue}`);
    await passo();
  }
}

function novo(o: { max?: number; maxGuardado?: number } = {}) {
  const avisos: string[] = [];
  const g = new GerenteTerminais({ abrirPty, python: 'python3', agora: Date.now, avisar: (id) => avisos.push(id), prazos: { pedidoMs: 300, termMs: 800, matarMs: 3000 }, ...o });
  gerentes.push(g);
  const abrir = (id: string, comando = 'cat', args: string[] = []) => g.abrir({ id, comando, args, cwd: process.cwd(), env: { PATH: process.env.PATH ?? '' }, cols: 80, rows: 24, simulado: true });
  return { g, avisos, abrir };
}

/** Assina a saída e junta tudo o que chega (o que estava guardado e o que vem ao vivo). */
function ouvir(g: GerenteTerminais, id: string, desde: string | null = null) {
  const avisos: AvisoTerminal[] = [];
  const a = g.assinar(id, desde, (x) => avisos.push(x))!;
  const pedacos = (): PedacoDeSaida[] => [...a.pendentes, ...avisos.flatMap((x) => (x.tipo === 'saida' ? [x.pedaco] : []))];
  return { a, avisos, pedacos, texto: () => Buffer.concat(pedacos().map((p) => p.dados)).toString('utf8'), ultimo: () => pedacos().at(-1)?.id ?? null };
}

test('abrir, escrever e ler: a saída chega em pedaços numerados em ordem, e a situação diz que está vivo', async () => {
  const { g, abrir, avisos } = novo();
  abrir('a');
  expect(g.situacao('a')).toMatchObject({ vivo: true, simulado: true, cols: 80, rows: 24 });
  expect(avisos).toEqual(['a']);
  const o = ouvir(g, 'a');
  expect(o.a).toMatchObject({ reinicio: true, pendentes: [] });
  expect(g.entrada('a', 'primeira\n')).toBe(true);
  await ate(() => o.texto().includes('primeira\r\nprimeira'), 'o eco');
  g.entrada('a', 'segunda\n');
  await ate(() => o.texto().includes('segunda\r\nsegunda'), 'o segundo eco');
  const seqs = o.pedacos().map((p) => p.seq);
  expect(seqs).toEqual(seqs.map((_, n) => n + 1));
  expect(o.pedacos().every((p) => p.id === `${o.a.marca}:${p.seq}`)).toBe(true);
  // Assunto sem terminal: nada a assinar, e a entrada não vai a lugar nenhum.
  expect(g.assinar('outro', null, () => {})).toBeNull();
  expect(g.entrada('outro', 'x')).toBe(false);
  expect(g.tamanho('outro', 80, 24)).toBe(false);
});

test('quem reabre o painel vê a tela de novo: sem saber de nada recebe o que está guardado; sabendo, só o que faltou', async () => {
  const { g, abrir } = novo();
  abrir('a');
  const primeiro = ouvir(g, 'a');
  g.entrada('a', 'um\n');
  await ate(() => primeiro.texto().includes('um\r\num'), 'o eco');
  const ateAqui = primeiro.ultimo();
  primeiro.a.cancelar();
  g.entrada('a', 'dois\n');
  await passo(150);
  // O painel fechou e o terminal continuou: nada chegou a quem cancelou.
  expect(primeiro.texto()).not.toContain('dois');

  const doZero = ouvir(g, 'a');
  expect(doZero.a.reinicio).toBe(true);
  expect(doZero.texto()).toContain('um\r\num');
  expect(doZero.texto()).toContain('dois\r\ndois');

  const continuando = ouvir(g, 'a', ateAqui);
  expect(continuando.a.reinicio).toBe(false);
  expect(continuando.texto()).not.toContain('um');
  expect(continuando.texto()).toContain('dois\r\ndois');

  // Número de outra abertura do terminal (ou qualquer coisa que não seja deste): a tela recomeça do que está guardado.
  for (const estranho of ['outra-marca:2', `${doZero.a.marca}:9999`, 'lixo']) {
    const r = ouvir(g, 'a', estranho);
    expect(r.a.reinicio).toBe(true);
    expect(r.texto()).toContain('um\r\num');
  }
});

test('só o fim recente da saída fica guardado, e só em memória; quem estava atrás demais recomeça do que há', async () => {
  const { g, abrir } = novo({ maxGuardado: 2000 });
  abrir('a', '/bin/sh', ['-c', 'stty -echo; while read linha; do echo "$linha$linha$linha$linha"; done']);
  const o = ouvir(g, 'a');
  for (let n = 0; n < 40; n += 1) {
    g.entrada('a', `${String(n).padStart(3, '0')}-${'x'.repeat(96)}\n`);
    await ate(() => o.texto().includes(`${String(n).padStart(3, '0')}-`), `a linha ${n}`);
  }
  const guardado = ouvir(g, 'a');
  const bytes = guardado.a.pendentes.reduce((n, p) => n + p.dados.length, 0);
  expect(bytes).toBeGreaterThan(0);
  expect(bytes).toBeLessThanOrEqual(2000);
  expect(guardado.texto()).toContain('039-');
  expect(guardado.texto()).not.toContain('000-');
  // Quem parou no primeiro pedaço não tem como continuar de onde estava.
  expect(ouvir(g, 'a', `${o.a.marca}:1`).a.reinicio).toBe(true);
});

test('no máximo 4 terminais vivos: o quinto é recusado com mensagem clara, e o que acabou não conta', async () => {
  const { g, abrir } = novo();
  for (const id of ['a', 'b', 'c', 'd']) abrir(id);
  expect(g.vivos().sort()).toEqual(['a', 'b', 'c', 'd']);
  expect(() => abrir('e')).toThrow(ErroLimiteDeTerminais);
  expect(() => abrir('e')).toThrow(/4 terminais/);
  expect(g.situacao('e')).toBeNull();
  // O mesmo assunto de novo não abre um segundo terminal.
  expect(() => abrir('a')).toThrow(/já está aberto/);
  expect(await g.encerrar('b')).toBe(true);
  abrir('e');
  expect(g.vivos().sort()).toEqual(['a', 'c', 'd', 'e']);
});

test('quando o programa sai sozinho, quem assina recebe o fim com o código, a situação guarda e o lugar fica livre', async () => {
  const { g, abrir, avisos } = novo({ max: 1 });
  abrir('a', '/bin/sh', ['-c', 'echo tchau; exit 3']);
  const o = ouvir(g, 'a');
  await ate(() => o.avisos.some((x) => x.tipo === 'fim'), 'o fim');
  expect(o.avisos.at(-1)).toEqual({ tipo: 'fim', codigo: 3 });
  expect(g.situacao('a')).toMatchObject({ vivo: false, codigo: 3, simulado: true });
  expect(g.vivo('a')).toBe(false);
  expect(avisos).toEqual(['a', 'a']);
  expect(g.entrada('a', 'x')).toBe(false);
  // A última tela continua guardada para o painel que abrir depois, que também fica sabendo que acabou.
  const depois = ouvir(g, 'a');
  expect(depois.texto()).toContain('tchau');
  expect(depois.a.situacao).toMatchObject({ vivo: false, codigo: 3 });
  // Com o limite em 1, o lugar já está livre para outro assunto, e o mesmo assunto pode abrir de novo.
  abrir('b');
  expect(await g.encerrar('b')).toBe(true);
  abrir('a');
  expect(g.situacao('a')).toMatchObject({ vivo: true });
  expect(ouvir(g, 'a').texto()).not.toContain('tchau');
});

test('encerrar tira o processo e o registro; quem assinava fica sabendo; encerrar o que não existe não é erro', async () => {
  const { g, abrir } = novo();
  abrir('a', '/bin/sh', ['-c', 'trap "" INT TERM HUP; echo pronto; while :; do sleep 1; done']);
  const o = ouvir(g, 'a');
  await ate(() => o.texto().includes('pronto'), 'o programa começar');
  await ate(() => g.pidDoPrograma('a') !== null, 'o pid');
  const pid = g.pidDoPrograma('a')!;
  expect(vivo(pid)).toBe(true);
  expect(await g.encerrar('a')).toBe(true);
  expect(vivo(pid)).toBe(false);
  expect(g.situacao('a')).toBeNull();
  expect(o.avisos.map((x) => x.tipo)).toEqual(expect.arrayContaining(['fim', 'fechado']));
  expect(await g.encerrar('a')).toBe(true);
  expect(await g.encerrar('nunca-existiu')).toBe(true);
});

test('encerrarTodos (o servidor parando) não deixa terminal vivo', async () => {
  const { g, abrir } = novo();
  abrir('a');
  abrir('b', '/bin/sh', ['-c', 'echo pronto; sleep 300']);
  const o = ouvir(g, 'b');
  await ate(() => o.texto().includes('pronto'), 'o programa começar');
  await ate(() => g.pidDoPrograma('a') !== null && g.pidDoPrograma('b') !== null, 'os pids');
  const pids = [g.pidDoPrograma('a'), g.pidDoPrograma('b')];
  await g.encerrarTodos();
  expect(g.vivos()).toEqual([]);
  expect(pids.some((p) => vivo(p!))).toBe(false);
});

test('o tamanho mandado chega ao programa e fica na situação; tamanho inválido é recusado', async () => {
  const { g, abrir } = novo();
  abrir('a', '/bin/sh', ['-c', 'trap "stty size" WINCH; echo pronto; while :; do sleep 0.05; done']);
  const o = ouvir(g, 'a');
  await ate(() => o.texto().includes('pronto'), 'o programa começar');
  expect(g.tamanho('a', 132, 43)).toBe(true);
  await ate(() => o.texto().includes('43 132'), 'o tamanho novo');
  expect(g.situacao('a')).toMatchObject({ cols: 132, rows: 43 });
  expect(g.tamanho('a', 0, 43)).toBe(false);
  expect(g.tamanho('a', 80.5, 24)).toBe(false);
  expect(g.situacao('a')).toMatchObject({ cols: 132, rows: 43 });
});

test('sem python3 o terminal não começa: a situação diz o motivo, sem exceção solta, e o lugar fica livre', async () => {
  const avisos: string[] = [];
  const g = new GerenteTerminais({ abrirPty, python: '/caminho/que/nao/existe/python3', agora: Date.now, avisar: (id) => avisos.push(id), max: 1 });
  gerentes.push(g);
  g.abrir({ id: 'a', comando: 'cat', args: [], cwd: process.cwd(), env: { PATH: process.env.PATH ?? '' }, cols: 80, rows: 24, simulado: false });
  await ate(() => g.situacao('a')?.vivo === false, 'o terminal acabar');
  expect(g.situacao('a')).toMatchObject({ vivo: false, codigo: null, erro: expect.stringMatching(/não começou .*python3/) });
  expect(g.vivos()).toEqual([]);
  expect(await g.encerrar('a')).toBe(true);
});
