import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { assistente, resultado, sdkFalso } from '../testes/sdkFalso.ts';
import { UUID_A, UUID_B } from '../testes/apoio.ts';
import { GerenteSessoes } from './sessoes/gerente.ts';
import { LivroDeMedidas, Medidor, type LinhaMedida } from './medida.ts';

const T0 = Date.parse('2026-12-02T10:00:00.000Z');
const s = (n: number) => T0 + n * 1000;
const uso = (entrada: number, saida: number, cacheLida = 0, cacheCriada = 0) => ({
  'claude-opus-5-5': { inputTokens: entrada, outputTokens: saida, cacheReadInputTokens: cacheLida, cacheCreationInputTokens: cacheCriada, webSearchRequests: 0, costUSD: 0, contextWindow: 0, maxOutputTokens: 0 },
});

/** Um medidor com o livro em memória: o que ele gravaria, linha a linha. */
function medidorEmMemoria(ultimos: Record<string, { custoUsd: number | null; tokens: { entrada: number; saida: number; cacheLida: number; cacheCriada: number } | null }> = {}) {
  const linhas: LinhaMedida[] = [];
  const m = new Medidor({ gravar: (l) => void linhas.push(l), ultimo: (id) => ultimos[id] ?? null });
  return { m, linhas };
}

describe('Medidor: o relógio de cada assunto', () => {
  it('turno com custo: tempo ativo, uso e custo do turno, e a espera pela pessoa até a próxima mensagem', () => {
    const { m, linhas } = medidorEmMemoria();
    m.registrar({ tipo: 'abriu', id: UUID_A, em: s(0), conta: 'trabalho' });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(0) });
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(90), modelo: 'claude-opus-5-5', continua: false, msg: resultado({ total_cost_usd: 0.25, modelUsage: uso(1000, 200, 5000, 300) }) });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(390) });
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(420), modelo: 'claude-opus-5-5', continua: false, msg: resultado({ total_cost_usd: 0.4, modelUsage: uso(1500, 260, 9000, 300) }) });
    m.registrar({ tipo: 'fim', id: UUID_A, em: s(1620) });

    expect(linhas.map((l) => l.tipo)).toEqual(['turno', 'espera', 'turno', 'espera']);
    const [t1, e1, t2, e2] = linhas as [Extract<LinhaMedida, { tipo: 'turno' }>, Extract<LinhaMedida, { tipo: 'espera' }>, Extract<LinhaMedida, { tipo: 'turno' }>, Extract<LinhaMedida, { tipo: 'espera' }>];
    expect(t1).toMatchObject({ v: 1, assunto: UUID_A, conta: 'trabalho', modelo: 'claude-opus-5-5', ativoMs: 90_000, esperandoMs: 0, custoUsd: 0.25, acumuladoUsd: 0.25, base: 'zero', ok: true });
    expect(t1.tokens).toEqual({ entrada: 1000, saida: 200, cacheLida: 5000, cacheCriada: 300 });
    expect(e1).toMatchObject({ esperandoMs: 300_000, ate: 'mensagem', inicio: new Date(s(90)).toISOString(), fim: new Date(s(390)).toISOString() });
    // O SDK manda o acumulado da consulta: o turno é a diferença.
    expect(t2).toMatchObject({ ativoMs: 30_000, custoUsd: 0.15, acumuladoUsd: 0.4, base: 'consulta' });
    expect(t2.tokens).toEqual({ entrada: 500, saida: 60, cacheLida: 4000, cacheCriada: 0 });
    // A espera termina quando a sessão fecha (por ociosidade, por exemplo).
    expect(e2).toMatchObject({ esperandoMs: 1_200_000, ate: 'sessao-encerrada' });
  });

  it('turno sem custo (o SDK não mandou total_cost_usd): o custo fica null, o tempo conta', () => {
    const { m, linhas } = medidorEmMemoria();
    m.registrar({ tipo: 'abriu', id: UUID_A, em: s(0), conta: null });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(0) });
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(12), modelo: null, continua: false, msg: resultado({ usage: { input_tokens: 40, output_tokens: 7, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }) });
    expect(linhas[0]).toMatchObject({ tipo: 'turno', ativoMs: 12_000, custoUsd: null, acumuladoUsd: null, base: null });
    // Sem modelUsage, vale o uso do turno (só o laço principal).
    expect((linhas[0] as Extract<LinhaMedida, { tipo: 'turno' }>).tokens).toEqual({ entrada: 40, saida: 7, cacheLida: 0, cacheCriada: 0 });
  });

  it('o tempo com pedido de permissão aberto é espera pela pessoa, não trabalho', () => {
    const { m, linhas } = medidorEmMemoria();
    m.registrar({ tipo: 'abriu', id: UUID_A, em: s(0), conta: 'trabalho' });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(0) });
    m.registrar({ tipo: 'pedidos', id: UUID_A, em: s(10), n: 1 });
    m.registrar({ tipo: 'pedidos', id: UUID_A, em: s(20), n: 2 });
    m.registrar({ tipo: 'pedidos', id: UUID_A, em: s(70), n: 1 });
    m.registrar({ tipo: 'pedidos', id: UUID_A, em: s(130), n: 0 });
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(150), modelo: null, continua: false, msg: resultado({ total_cost_usd: 0.1 }) });
    expect(linhas[0]).toMatchObject({ tipo: 'turno', ativoMs: 30_000, esperandoMs: 120_000 });
  });

  it('mensagem na fila: o turno seguinte começa no fim do anterior, sem espera no meio', () => {
    const { m, linhas } = medidorEmMemoria();
    m.registrar({ tipo: 'abriu', id: UUID_A, em: s(0), conta: 'trabalho' });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(0) });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(5) }); // a segunda mensagem chega com a sessão ocupada
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(20), modelo: null, continua: true, msg: resultado({ total_cost_usd: 0.1 }) });
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(50), modelo: null, continua: false, msg: resultado({ total_cost_usd: 0.3 }) });
    expect(linhas.map((l) => [l.tipo, (l as { ativoMs?: number }).ativoMs])).toEqual([
      ['turno', 20_000],
      ['turno', 30_000],
    ]);
    expect((linhas[1] as { custoUsd: number }).custoUsd).toBeCloseTo(0.2, 6);
  });

  it('sessão retomada: o primeiro resultado traz o total salvo na transcrição, e o turno é a diferença do que o livro já tem', () => {
    const { m, linhas } = medidorEmMemoria({ [UUID_A]: { custoUsd: 1.5, tokens: { entrada: 100, saida: 10, cacheLida: 0, cacheCriada: 0 } } });
    m.registrar({ tipo: 'abriu', id: UUID_A, em: s(0), conta: 'trabalho' });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(0) });
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(10), modelo: null, continua: false, msg: resultado({ total_cost_usd: 1.75, modelUsage: uso(130, 14) }) });
    expect(linhas[0]).toMatchObject({ custoUsd: 0.25, base: 'arquivo', tokens: { entrada: 30, saida: 4, cacheLida: 0, cacheCriada: 0 } });
  });

  it('acumulado menor que a base (a transcrição não salvou o total, ou /clear): o turno vale o acumulado inteiro', () => {
    const { m, linhas } = medidorEmMemoria({ [UUID_A]: { custoUsd: 1.5, tokens: null } });
    m.registrar({ tipo: 'abriu', id: UUID_A, em: s(0), conta: 'trabalho' });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(0) });
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(10), modelo: null, continua: false, msg: resultado({ total_cost_usd: 0.2 }) });
    expect(linhas[0]).toMatchObject({ custoUsd: 0.2, base: 'recomecou' });
  });

  it('filha bifurcada: a base do primeiro turno é o último acumulado do pai', () => {
    const { m, linhas } = medidorEmMemoria({ [UUID_A]: { custoUsd: 2, tokens: null } });
    m.registrar({ tipo: 'abriu', id: UUID_B, em: s(0), conta: 'trabalho', bifurcadaDe: UUID_A });
    m.registrar({ tipo: 'turno', id: UUID_B, em: s(0) });
    m.registrar({ tipo: 'resultado', id: UUID_B, em: s(10), modelo: null, continua: false, msg: resultado({ total_cost_usd: 2.3 }) });
    expect((linhas[0] as { custoUsd: number }).custoUsd).toBeCloseTo(0.3, 6);
    expect(linhas[0]).toMatchObject({ assunto: UUID_B, base: 'pai' });
  });

  it('a sessão cai no meio do turno: o turno fica registrado sem custo, como não concluído', () => {
    const { m, linhas } = medidorEmMemoria();
    m.registrar({ tipo: 'abriu', id: UUID_A, em: s(0), conta: 'trabalho' });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(0) });
    m.registrar({ tipo: 'fim', id: UUID_A, em: s(40) });
    expect(linhas).toEqual([expect.objectContaining({ tipo: 'turno', ativoMs: 40_000, custoUsd: null, ok: false, motivo: 'sessao-encerrada' })]);
  });

  it('o esforço do turno (o que o início do turno informou) vai na linha; sem ele, null', () => {
    const { m, linhas } = medidorEmMemoria();
    m.registrar({ tipo: 'abriu', id: UUID_A, em: s(0), conta: 'trabalho' });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(0) });
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(10), modelo: 'claude-opus-5-5', esforco: 'xhigh', continua: false, msg: resultado({ total_cost_usd: 0.1 }) });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(20) });
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(30), modelo: 'claude-opus-5-5', esforco: null, continua: false, msg: resultado({ total_cost_usd: 0.2 }) });
    // A sessão que cai no meio do turno: não se sabe o esforço de um turno sem resultado.
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(40) });
    m.registrar({ tipo: 'fim', id: UUID_A, em: s(50) });
    expect(linhas.filter((l) => l.tipo === 'turno').map((l) => (l as Extract<LinhaMedida, { tipo: 'turno' }>).esforco)).toEqual(['xhigh', null, null]);
  });

  it('um resultado com erro conta como turno, com ok false', () => {
    const { m, linhas } = medidorEmMemoria();
    m.registrar({ tipo: 'abriu', id: UUID_A, em: s(0), conta: 'trabalho' });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(0) });
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(3), modelo: null, continua: false, msg: { type: 'result', subtype: 'error_max_budget_usd', is_error: true, total_cost_usd: 0.5 } });
    expect(linhas[0]).toMatchObject({ ok: false, custoUsd: 0.5 });
  });
});

describe('LivroDeMedidas: um arquivo por assunto, só de acréscimo', () => {
  let pasta = '';
  afterEach(async () => {
    if (pasta) await fs.rm(pasta, { recursive: true, force: true });
  });

  it('grava, soma e relê depois de reabrir, sem nunca reescrever o que já está lá', async () => {
    pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-medidas-'));
    const livro = await LivroDeMedidas.abrir(pasta);
    const m = new Medidor(livro);
    m.registrar({ tipo: 'abriu', id: UUID_A, em: s(0), conta: 'trabalho' });
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(0) });
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(60), modelo: 'm', continua: false, msg: resultado({ total_cost_usd: 0.1, modelUsage: uso(100, 10) }) });
    await livro.esperar();
    const arquivo = path.join(pasta, `${UUID_A}.jsonl`);
    const antes = await fs.readFile(arquivo, 'utf8');
    m.registrar({ tipo: 'turno', id: UUID_A, em: s(100) });
    m.registrar({ tipo: 'resultado', id: UUID_A, em: s(130), modelo: 'm', continua: false, msg: resultado({}) });
    m.registrar({ tipo: 'fim', id: UUID_A, em: s(200) });
    await livro.esperar();
    const depois = await fs.readFile(arquivo, 'utf8');
    expect(depois.startsWith(antes)).toBe(true);
    expect(depois.trim().split('\n')).toHaveLength(4);
    expect((await fs.stat(arquivo)).mode & 0o777).toBe(0o600);
    expect((await fs.stat(pasta)).mode & 0o777).toBe(0o700);

    const esperado = { turnos: 2, ativoMs: 90_000, esperandoMs: 110_000, custoUsd: 0.1, semCusto: 1, tokens: { entrada: 100, saida: 10, cacheLida: 0, cacheCriada: 0 } };
    expect(livro.totais(UUID_A)).toEqual(esperado);
    expect(livro.totais(UUID_B)).toBeNull();
    // O acumulado do último turno com custo é a base da próxima consulta.
    expect(livro.ultimo(UUID_A)).toEqual({ custoUsd: 0.1, tokens: { entrada: 100, saida: 10, cacheLida: 0, cacheCriada: 0 } });

    const relido = await LivroDeMedidas.abrir(pasta);
    expect(relido.totais(UUID_A)).toEqual(esperado);
    expect(await relido.linhas(UUID_A)).toHaveLength(4);
  });

  it('linha estragada (o servidor caiu no meio da gravação) não derruba a leitura', async () => {
    pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-medidas-'));
    const linha = { v: 1, tipo: 'espera', assunto: UUID_A, inicio: new Date(s(0)).toISOString(), fim: new Date(s(5)).toISOString(), esperandoMs: 5000, ate: 'mensagem' };
    await fs.writeFile(path.join(pasta, `${UUID_A}.jsonl`), `${JSON.stringify(linha)}\n{"v":1,"tipo":"tur`);
    const livro = await LivroDeMedidas.abrir(pasta);
    expect(livro.totais(UUID_A)).toMatchObject({ turnos: 0, esperandoMs: 5000 });
  });

  it('id que não é de sessão não vira nome de arquivo', async () => {
    pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-medidas-'));
    const livro = await LivroDeMedidas.abrir(pasta);
    livro.gravar({ v: 1, tipo: 'espera', assunto: '../fora', inicio: '', fim: '', esperandoMs: 1, ate: 'mensagem' });
    await livro.esperar();
    expect(await fs.readdir(pasta)).toEqual([]);
    expect(await fs.readdir(path.dirname(pasta))).not.toContain('fora.jsonl');
  });
});

describe('GerenteSessoes manda ao medidor o que já recebe do SDK', () => {
  it('turno, pedido de permissão, resultado e fim', async () => {
    const sdk = sdkFalso();
    let relogio = T0;
    const eventos: { tipo: string; em: number; n?: number; continua?: boolean }[] = [];
    const gerente = new GerenteSessoes({
      abrir: sdk.abrir,
      env: { PATH: '/usr/bin' },
      agora: () => relogio,
      ociosaMs: 0,
      avisar: () => {},
      medir: (e) => eventos.push({ tipo: e.tipo, em: e.em, ...('n' in e ? { n: e.n } : {}), ...('continua' in e ? { continua: e.continua } : {}) }),
    });
    gerente.abrir({ assuntoId: UUID_A, pastaConta: '/contas/a', contaId: 'a', cwd: '/r', modo: 'default', tipo: 'nova' });
    gerente.enviar(UUID_A, 'oi');
    const c = sdk.consultas[0]!;
    const passo = () => new Promise((ok) => setTimeout(ok, 0));
    relogio = s(5);
    c.emitir(assistente([{ type: 'text', text: 'vou rodar' }]));
    await passo();
    relogio = s(10);
    const pedido = c.pedir('Bash', { command: 'ls' });
    await passo();
    const id = gerente.fio(UUID_A)!.eventos.find((e) => e.k === 'p')!;
    relogio = s(40);
    gerente.responder(UUID_A, (id as { pedidoId: string }).pedidoId, true);
    await pedido;
    relogio = s(60);
    c.emitir(resultado({ total_cost_usd: 0.05 }));
    await passo();
    relogio = s(90);
    c.terminar();
    await passo();
    await passo();
    expect(eventos).toEqual([
      { tipo: 'abriu', em: T0 },
      { tipo: 'turno', em: T0 },
      { tipo: 'pedidos', em: s(10), n: 1 },
      { tipo: 'pedidos', em: s(40), n: 0 },
      { tipo: 'resultado', em: s(60), continua: false },
      { tipo: 'fim', em: s(90) },
    ]);
  });

  it('o resultado leva o modelo e o esforço que o início do turno informou', async () => {
    const sdk = sdkFalso();
    const resultados: { modelo: string | null; esforco: string | null | undefined }[] = [];
    const gerente = new GerenteSessoes({
      abrir: sdk.abrir,
      env: { PATH: '/usr/bin' },
      agora: () => T0,
      ociosaMs: 0,
      avisar: () => {},
      medir: (e) => void (e.tipo === 'resultado' && resultados.push({ modelo: e.modelo, esforco: e.esforco })),
    });
    gerente.abrir({ assuntoId: UUID_A, pastaConta: '/contas/a', contaId: 'a', cwd: '/r', modo: 'default', tipo: 'nova' });
    const c = sdk.consultas[0]!;
    const passo = () => new Promise((ok) => setTimeout(ok, 0));
    gerente.enviar(UUID_A, 'oi');
    c.emitir({ type: 'system', subtype: 'init', model: 'claude-opus-5-5', permissionMode: 'default', effort: 'high' });
    c.emitir(resultado({ total_cost_usd: 0.05 }));
    await passo();
    // O init seguinte sem o campo: o esforço do turno não se sabe (não fica o de antes).
    gerente.enviar(UUID_A, 'mais');
    c.emitir({ type: 'system', subtype: 'init', model: 'claude-opus-5-5', permissionMode: 'default' });
    c.emitir(resultado({ total_cost_usd: 0.1 }));
    await passo();
    expect(resultados).toEqual([
      { modelo: 'claude-opus-5-5', esforco: 'high' },
      { modelo: 'claude-opus-5-5', esforco: null },
    ]);
  });
});
