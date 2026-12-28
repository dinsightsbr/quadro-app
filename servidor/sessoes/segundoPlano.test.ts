// A sessão do Quadro não é fechada por ociosidade enquanto tem tarefa em segundo plano: o fim da tarefa a acorda.

import { expect, test } from 'vitest';
import { assistente, inicio, resultado, sdkFalso, tarefaComecou, tarefasVivas, tarefaTerminou } from '../../testes/sdkFalso.ts';
import { UUID_A } from '../../testes/apoio.ts';
import { GerenteSessoes, type Abertura, type AvisoSessao } from './gerente.ts';
import { aplicarTarefa, emSegundoPlano, textoDaDuracao, type TarefaConhecida } from './segundoPlano.ts';

const passo = (ms = 0) => new Promise((ok) => setTimeout(ok, ms));

function montar(o: { ociosaMs?: number; tetoMs?: number } = {}) {
  const sdk = sdkFalso();
  const avisos: AvisoSessao[] = [];
  const gerente = new GerenteSessoes({
    abrir: sdk.abrir,
    env: { PATH: '/usr/bin' },
    agora: () => Date.now(),
    ociosaMs: o.ociosaMs ?? 0,
    ...(o.tetoMs !== undefined ? { tetoSegundoPlanoMs: o.tetoMs } : {}),
    avisar: (a) => avisos.push(a),
  });
  const base: Abertura = { assuntoId: UUID_A, pastaConta: '/contas/a', cwd: '/r/loja', modo: 'default', tipo: 'nova' };
  return { sdk, avisos, gerente, base };
}

/** Um turno que lança uma tarefa em segundo plano e termina. */
async function turnoComTarefa(m: ReturnType<typeof montar>, id = 'b1', descricao = 'Testes da loja e do painel') {
  m.gerente.enviar(UUID_A, 'rode os testes em segundo plano e me avise');
  const c = m.sdk.consultas[0]!;
  c.emitir(inicio());
  c.emitir(assistente([{ type: 'text', text: 'Lancei; um vigia me avisa quando terminarem.' }]));
  c.emitir(tarefaComecou(id, descricao));
  c.emitir(resultado());
  await passo();
  return c;
}

test('a tarefa em segundo plano viva segura a ociosidade; sem ela, a sessão fecha', async () => {
  const m = montar({ ociosaMs: 40 });
  m.gerente.abrir(m.base);
  await turnoComTarefa(m);
  await passo(150);
  expect(m.gerente.viva(UUID_A)).toBeDefined();
  expect(m.sdk.consultas[0]!.encerrada).toBe(false);
  // A tarefa acaba e o turno que ela acordou termina: aí sim a ociosidade vale.
  const c = m.sdk.consultas[0]!;
  c.emitir(tarefaTerminou('b1'));
  c.emitir(inicio());
  c.emitir(resultado());
  await passo(150);
  expect(m.gerente.viva(UUID_A)).toBeUndefined();
  expect(c.encerrada).toBe(true);
});

test('o cartão mostra a espera: trabalhando, com a tarefa, a descrição e desde quando', async () => {
  const m = montar();
  m.gerente.abrir(m.base);
  const antes = Date.now();
  await turnoComTarefa(m);
  const v = m.gerente.viva(UUID_A)!;
  expect(v).toMatchObject({ estado: 'trabalhando', emTurno: false, aprovacoes: 0 });
  expect(v.segundoPlano).toEqual([{ id: 'b1', descricao: 'Testes da loja e do painel', desde: expect.any(String) }]);
  expect(Date.parse(v.segundoPlano[0]!.desde)).toBeGreaterThanOrEqual(antes - 5);
  expect(v.agora).toBe('Esperando 1 tarefa em segundo plano: Testes da loja e do painel');
  expect(m.avisos.filter((a) => a.tipo === 'segundoPlano').at(-1)).toMatchObject({ tipo: 'segundoPlano', id: UUID_A, tarefas: [{ id: 'b1' }] });
});

test('o fim da tarefa acorda a sessão: o fio diz que terminou, e o turno que ela abre aparece no cartão', async () => {
  const m = montar({ ociosaMs: 40 });
  m.gerente.abrir(m.base);
  const c = await turnoComTarefa(m);
  c.emitir(tarefaTerminou('b1', 'completed'));
  await passo();
  expect(m.gerente.viva(UUID_A)!.segundoPlano).toEqual([]);
  expect(m.gerente.fio(UUID_A)!.eventos.at(-1)).toMatchObject({ k: 'n', txt: 'A tarefa em segundo plano «Testes da loja e do painel» terminou (concluída). A sessão recebe o aviso e continua.' });
  expect(m.avisos.filter((a) => a.tipo === 'segundoPlano').at(-1)).toMatchObject({ tarefas: [] });
  // O Claude Code abre sozinho o turno da notificação (o "system" que acorda a sessão).
  c.emitir(inicio());
  c.emitir(assistente([{ type: 'text', text: 'Os dois terminaram; vou revisar os PRs.' }]));
  await passo();
  expect(m.gerente.viva(UUID_A)).toMatchObject({ estado: 'trabalhando', emTurno: true, agora: 'Os dois terminaram; vou revisar os PRs.' });
  await passo(120);
  expect(m.gerente.viva(UUID_A)).toBeDefined();
  c.emitir(resultado());
  await passo(150);
  expect(m.gerente.viva(UUID_A)).toBeUndefined();
});

test('o teto: a tarefa que passa dele fecha a sessão e o aviso de fim traz o texto para o fio', async () => {
  const m = montar({ ociosaMs: 20, tetoMs: 60 });
  m.gerente.abrir(m.base);
  await turnoComTarefa(m, 'b9', 'Vigia que nunca acaba');
  await passo(30);
  expect(m.gerente.viva(UUID_A)).toBeDefined();
  await passo(150);
  expect(m.gerente.viva(UUID_A)).toBeUndefined();
  expect(m.sdk.consultas[0]!.encerrada).toBe(true);
  const fim = m.avisos.find((a) => a.tipo === 'fim');
  expect(fim).toMatchObject({ tipo: 'fim', erro: null, tarefas: ['Vigia que nunca acaba'], teto: 'A tarefa em segundo plano «Vigia que nunca acaba» passou de 60 ms; a sessão parou.' });
});

test('o teto espera o turno em andamento terminar', async () => {
  const m = montar({ tetoMs: 30 });
  m.gerente.abrir(m.base);
  const c = await turnoComTarefa(m);
  m.gerente.enviar(UUID_A, 'mais uma coisa');
  await passo(100);
  expect(m.gerente.viva(UUID_A)).toBeDefined();
  c.emitir(resultado());
  await passo(60);
  expect(m.gerente.viva(UUID_A)).toBeUndefined();
});

test('o fim da sessão com tarefa viva diz quais foram interrompidas', async () => {
  const m = montar();
  m.gerente.abrir(m.base);
  await turnoComTarefa(m);
  expect(await m.gerente.encerrar(UUID_A)).toBe(true);
  expect(m.avisos.find((a) => a.tipo === 'fim')).toMatchObject({ tarefas: ['Testes da loja e do painel'], teto: null });
});

// ---------- a leitura das mensagens do SDK ----------

test('aplicarTarefa: começo em segundo plano, passagem para o fundo, fim e o conjunto inteiro', () => {
  const mapa = new Map<string, TarefaConhecida>();
  expect(aplicarTarefa(mapa, { type: 'assistant' }, 0)).toBeNull();
  // Subagente em primeiro plano: conhecido, mas não segura a sessão (o turno espera por ele).
  expect(aplicarTarefa(mapa, tarefaComecou('f1', 'Revisar', { is_backgrounded: false, task_type: 'local_agent' }), 10)).toEqual({ mudou: false });
  expect(emSegundoPlano(mapa)).toEqual([]);
  // A pessoa (ou o modelo) mandou para o fundo.
  expect(aplicarTarefa(mapa, { type: 'system', subtype: 'task_updated', task_id: 'f1', patch: { is_backgrounded: true } }, 20)).toEqual({ mudou: true });
  // O Monitor não diz is_backgrounded: é de fundo.
  expect(aplicarTarefa(mapa, tarefaComecou('m1', 'Vigiar o CI', { is_backgrounded: undefined, task_type: 'monitor' }), 30)).toEqual({ mudou: true });
  // Tarefa de bastidor (ambient) não conta como atividade.
  expect(aplicarTarefa(mapa, tarefaComecou('x1', 'bastidor', { ambient: true }), 30)).toEqual({ mudou: false });
  expect(emSegundoPlano(mapa).map((t) => t.id)).toEqual(['f1', 'm1']);
  expect(aplicarTarefa(mapa, tarefaTerminou('f1', 'failed'), 40)).toEqual({ mudou: true, terminou: { descricao: 'Revisar', status: 'failed' } });
  // O conjunto inteiro troca o que havia: o que sumiu dele acabou; o novo entra com a hora de agora.
  expect(aplicarTarefa(mapa, tarefasVivas([{ task_id: 'b2', description: 'Build' }, { task_id: 'z', description: 'bastidor', ambient: true }]), 50)).toEqual({ mudou: true });
  expect(emSegundoPlano(mapa)).toEqual([{ id: 'b2', descricao: 'Build', desde: 50 }]);
  // Repetir o mesmo conjunto não muda nada.
  expect(aplicarTarefa(mapa, tarefasVivas([{ task_id: 'b2', description: 'Build' }]), 60)).toEqual({ mudou: false });
  // O fim de uma tarefa que ninguém conhecia não muda nada nem inventa descrição.
  expect(aplicarTarefa(mapa, tarefaTerminou('?'), 70)).toEqual({ mudou: false });
  // Formato inesperado não derruba nada.
  expect(aplicarTarefa(mapa, { type: 'system', subtype: 'background_tasks_changed', tasks: 'x' }, 80)).toEqual({ mudou: false });
  expect(aplicarTarefa(mapa, { type: 'system', subtype: 'task_started' }, 80)).toEqual({ mudou: false });
});

test('textoDaDuracao: horas, minutos e o resto', () => {
  expect(textoDaDuracao(24 * 3_600_000)).toBe('24 h');
  expect(textoDaDuracao(90 * 60_000)).toBe('90 min');
  expect(textoDaDuracao(60)).toBe('60 ms');
});

// ---------- a lista do painel e o "Não precisa mais" ----------

test('a lista do painel: o tipo, o pedido e o andamento de cada tarefa, como o SDK disse; também no meio de um turno', async () => {
  const m = montar();
  m.gerente.abrir(m.base);
  m.gerente.enviar(UUID_A, 'rode os testes e revise em paralelo');
  const c = m.sdk.consultas[0]!;
  c.emitir(inicio());
  c.emitir(tarefaComecou('b1', 'npm run test:e2e'));
  c.emitir(tarefaComecou('a1', 'Revisar o PR 12', { task_type: 'local_agent', prompt: 'Leia o diff do PR 12 e aponte os riscos.' }));
  c.emitir(tarefaComecou('f1', 'Em primeiro plano', { is_backgrounded: false }));
  c.emitir({ type: 'system', subtype: 'task_progress', task_id: 'a1', description: 'Revisar o PR 12', summary: 'Lendo  servidor/http.ts', last_tool_name: 'Read', usage: { total_tokens: 900, tool_uses: 7, duration_ms: 4000 } });
  await passo();
  // O turno ainda anda, e a lista já existe: só as de segundo plano, da mais antiga para a mais nova.
  expect(m.gerente.viva(UUID_A)!.emTurno).toBe(true);
  expect(m.gerente.tarefasDe(UUID_A)).toEqual([
    { id: 'b1', descricao: 'npm run test:e2e', desde: expect.any(String), tipo: 'comando' },
    { id: 'a1', descricao: 'Revisar o PR 12', desde: expect.any(String), tipo: 'agente', pedido: 'Leia o diff do PR 12 e aponte os riscos.', resumo: 'Lendo servidor/http.ts', ferramenta: 'Read', usos: 7 },
  ]);
  // O andamento e o pedido não vão para o cartão nem para o estado.json: o aviso leva só o id, a descrição e a hora.
  const aviso = m.avisos.filter((a) => a.tipo === 'segundoPlano').at(-1)!;
  expect(aviso.tarefas.map((t) => Object.keys(t).sort())).toEqual([['descricao', 'desde', 'id'], ['descricao', 'desde', 'id']]);
  expect(m.gerente.tarefasDe('outro-assunto')).toEqual([]);
});

test('"Não precisa mais": o parar vai ao SDK só para uma tarefa em segundo plano que a sessão tem viva', async () => {
  const m = montar();
  m.gerente.abrir(m.base);
  const c = await turnoComTarefa(m);
  c.emitir(tarefaComecou('f1', 'Em primeiro plano', { is_backgrounded: false }));
  await passo();
  // Um id que a sessão não informou, ou o de uma tarefa em primeiro plano, nunca chega ao SDK.
  expect(await m.gerente.pararTarefa(UUID_A, 'inventado')).toBe(false);
  expect(await m.gerente.pararTarefa(UUID_A, 'f1')).toBe(false);
  expect(c.tarefasParadas).toEqual([]);
  expect(await m.gerente.pararTarefa(UUID_A, 'b1')).toBe(true);
  expect(c.tarefasParadas).toEqual(['b1']);
  // Quem tira a tarefa da lista é o aviso do SDK (`stopped`), e o fio conta que ela parou.
  expect(m.gerente.tarefasDe(UUID_A).map((t) => t.id)).toEqual(['b1']);
  c.emitir(tarefaTerminou('b1', 'stopped'));
  await passo();
  expect(m.gerente.tarefasDe(UUID_A)).toEqual([]);
  expect(await m.gerente.pararTarefa(UUID_A, 'b1')).toBe(false);
  // O erro do SDK sobe para quem pediu (a ação o mostra à pessoa).
  c.emitir(tarefaComecou('b2', 'Build'));
  await passo();
  c.erroAoPararTarefa = new Error('stop_task não é aceito por este Claude Code');
  await expect(m.gerente.pararTarefa(UUID_A, 'b2')).rejects.toThrow('stop_task');
  await expect(m.gerente.pararTarefa('sem-sessao', 'b2')).rejects.toThrow('a sessão não está aberta');
});
