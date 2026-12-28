import { expect, test } from 'vitest';
import { assistente, inicio, resultado, sdkFalso, type ConsultaFalsa } from '../../testes/sdkFalso.ts';
import { esperarAte, UUID_A, UUID_B } from '../../testes/apoio.ts';
import { FERRAMENTAS_DE_ESCRITA } from './gerente.ts';
import { FERRAMENTAS_AO_LADO, MAX_TURNOS_AO_LADO, PerguntasAoLado, type LinhaAoLado, type PedidoAoLado } from './perguntaAoLado.ts';

function montar(o: { prazoMs?: number; responder?: (c: ConsultaFalsa, texto: string) => void } = {}) {
  const sdk = sdkFalso();
  const linhas: LinhaAoLado[] = [];
  let relogio = Date.parse('2026-12-03T12:00:00.000Z');
  const perguntas = new PerguntasAoLado({
    abrir: sdk.abrir,
    env: { PATH: '/usr/bin', ANTHROPIC_API_KEY: 'x', CLAUDE_CONFIG_DIR: '/do-servidor' },
    agora: () => (relogio += 500),
    registrar: (l) => linhas.push(l),
    ...(o.prazoMs ? { prazoMs: o.prazoMs } : {}),
  });
  const pedido: PedidoAoLado = { assuntoId: UUID_A, sessao: UUID_A, pastaConta: '/contas/trabalho', contaId: 'trabalho', cwd: '/r/loja', modelo: 'claude-opus-5-5', pergunta: 'Por que você escolheu o Postgres?' };
  return { sdk, linhas, perguntas, pedido };
}

/** Responde como o Claude Code: o início, o texto e o resultado com custo. */
function responder(c: ConsultaFalsa, texto = 'Porque o resto do projeto já usa.') {
  c.emitir(inicio('claude-opus-5-5', 'plan'));
  c.emitir(assistente([{ type: 'text', text: texto }]));
  c.emitir(resultado({ result: texto, total_cost_usd: 0.042, modelUsage: { 'claude-opus-5-5': { inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 3000, cacheCreationInputTokens: 0 } } }));
}

test('parte da sessão com resume e forkSession, sem gravar, só com ferramentas de leitura e na conta e no modelo da sessão', async () => {
  const { sdk, perguntas, pedido } = montar();
  const fim = perguntas.perguntar(pedido);
  await esperarAte(() => sdk.consultas[0]?.enviadas.length, { descricao: 'a pergunta chegar à consulta' });
  const c = sdk.consultas[0]!;
  expect(c.opcoes).toMatchObject({ resume: UUID_A, bifurcar: true, efemera: true, modo: 'plan', cwd: '/r/loja', modelo: 'claude-opus-5-5', maxTurnos: MAX_TURNOS_AO_LADO });
  // A bifurcação não leva sessionId: o id dela é do Claude Code, e ela não é gravada.
  expect(c.opcoes.sessionId).toBeUndefined();
  expect(c.opcoes.ferramentas).toEqual(['Read', 'Grep', 'Glob']);
  expect(FERRAMENTAS_AO_LADO).toEqual(['Read', 'Grep', 'Glob']);
  for (const f of [...FERRAMENTAS_DE_ESCRITA, 'Bash']) expect(c.opcoes.negadas).toContain(f);
  expect(c.opcoes.env).toEqual({ PATH: '/usr/bin', CLAUDE_CONFIG_DIR: '/contas/trabalho' });
  expect(c.opcoes.tetoUsd).toBeGreaterThan(0);
  // A pergunta vai com o aviso de que é ao lado: responder, sem continuar o trabalho.
  expect(c.enviadas[0]).toContain('Por que você escolheu o Postgres?');
  expect(c.enviadas[0]).toMatch(/pergunta ao lado/i);
  responder(c);
  const r = await fim;
  expect(r).toMatchObject({ ok: true, resposta: 'Porque o resto do projeto já usa.', custoUsd: 0.042, modelo: 'claude-opus-5-5' });
});

test('nenhum pedido de permissão é aprovado: a pergunta ao lado nega tudo sem perguntar à pessoa', async () => {
  const { sdk, perguntas, pedido } = montar();
  const fim = perguntas.perguntar(pedido);
  await esperarAte(() => sdk.consultas[0]?.enviadas.length, { descricao: 'a pergunta chegar' });
  const c = sdk.consultas[0]!;
  expect(await c.pedir('Read', { file_path: '/fora/da/pasta' })).toBe(false);
  expect(await c.pedir('Bash', { command: 'rm -rf x' })).toBe(false);
  responder(c);
  await fim;
});

test('a bifurcada é descartada depois de responder: a consulta é encerrada e nada fica vivo', async () => {
  const { sdk, perguntas, pedido } = montar();
  const fim = perguntas.perguntar(pedido);
  await esperarAte(() => sdk.consultas[0]?.enviadas.length, { descricao: 'a pergunta chegar' });
  expect(perguntas.emCurso(UUID_A)).toBe(true);
  expect(perguntas.ativas()).toBe(1);
  responder(sdk.consultas[0]!);
  await fim;
  expect(sdk.consultas[0]!.encerrada).toBe(true);
  // A pergunta ao lado não lê a lista de modelos: só a sessão do assunto, quando abre.
  expect(sdk.consultas[0]!.leiturasDeModelos).toBe(0);
  expect(perguntas.emCurso(UUID_A)).toBe(false);
  expect(perguntas.ativas()).toBe(0);
});

test('o custo vai para o livro como pergunta ao lado, sem o texto da pergunta nem da resposta', async () => {
  const { sdk, linhas, perguntas, pedido } = montar();
  const fim = perguntas.perguntar(pedido);
  await esperarAte(() => sdk.consultas[0]?.enviadas.length, { descricao: 'a pergunta chegar' });
  responder(sdk.consultas[0]!);
  await fim;
  expect(linhas).toHaveLength(1);
  expect(linhas[0]).toMatchObject({ v: 1, tipo: 'pergunta-ao-lado', assunto: UUID_A, conta: 'trabalho', modelo: 'claude-opus-5-5', custoUsd: 0.042, ok: true, tokens: { entrada: 10, saida: 20, cacheLida: 3000, cacheCriada: 0 } });
  expect(linhas[0]!.tempoMs).toBeGreaterThan(0);
  const bruto = JSON.stringify(linhas);
  expect(bruto).not.toContain('Postgres');
  expect(bruto).not.toContain('resto do projeto');
});

test('uma pergunta de cada vez por assunto; outro assunto pergunta ao mesmo tempo', async () => {
  const { sdk, perguntas, pedido } = montar();
  const primeira = perguntas.perguntar(pedido);
  await expect(perguntas.perguntar(pedido)).rejects.toThrow(/já há uma pergunta ao lado/);
  const outra = perguntas.perguntar({ ...pedido, assuntoId: UUID_B, sessao: UUID_B });
  await esperarAte(() => sdk.consultas.length === 2 && sdk.consultas.every((c) => c.enviadas.length), { descricao: 'as duas perguntas chegarem' });
  for (const c of sdk.consultas) responder(c);
  await Promise.all([primeira, outra]);
});

test('sem resposta no prazo: a bifurcada sai, o erro diz que passou do prazo e o custo desconhecido é null', async () => {
  const { sdk, linhas, perguntas, pedido } = montar({ prazoMs: 50 });
  const r = await perguntas.perguntar(pedido);
  expect(r.ok).toBe(false);
  expect(r.erro).toMatch(/prazo/);
  expect(sdk.consultas[0]!.encerrada).toBe(true);
  expect(linhas[0]).toMatchObject({ ok: false, custoUsd: null });
  expect(perguntas.emCurso(UUID_A)).toBe(false);
});

test('a consulta que cai devolve o erro, e o resultado com erro (teto de turnos) devolve o que veio de texto', async () => {
  const caiu = montar();
  const fim = caiu.perguntas.perguntar(caiu.pedido);
  await esperarAte(() => caiu.sdk.consultas[0]?.enviadas.length, { descricao: 'a pergunta chegar' });
  caiu.sdk.consultas[0]!.terminar(new Error('o processo saiu'));
  expect(await fim).toMatchObject({ ok: false, erro: expect.stringMatching(/o processo saiu/) });

  const teto = montar();
  const fim2 = teto.perguntas.perguntar(teto.pedido);
  await esperarAte(() => teto.sdk.consultas[0]?.enviadas.length, { descricao: 'a pergunta chegar' });
  const c = teto.sdk.consultas[0]!;
  c.emitir(assistente([{ type: 'text', text: 'Li dois arquivos e ainda não sei.' }]));
  c.emitir({ type: 'result', subtype: 'error_max_turns', is_error: true, total_cost_usd: 0.01 });
  const r = await fim2;
  expect(r).toMatchObject({ ok: false, resposta: 'Li dois arquivos e ainda não sei.', custoUsd: 0.01 });
  expect(r.erro).toMatch(/turnos/);
});

test('encerrarTodas tira as perguntas em curso (o servidor parando)', async () => {
  const { sdk, perguntas, pedido } = montar();
  const fim = perguntas.perguntar(pedido);
  await esperarAte(() => sdk.consultas[0]?.enviadas.length, { descricao: 'a pergunta chegar' });
  await perguntas.encerrarTodas();
  expect(sdk.consultas[0]!.encerrada).toBe(true);
  expect((await fim).ok).toBe(false);
});
