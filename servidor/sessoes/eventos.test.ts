import { expect, test } from 'vitest';
import { MAX_TEXTO_FIO } from '../fio.ts';
import { traduzir } from './eventos.ts';

const assistente = (content: unknown[], extra: object = {}) => ({ type: 'assistant', parent_tool_use_id: null, message: { role: 'assistant', content }, ...extra });

test('texto e ação do Claude viram mensagem e ação resumida', () => {
  const t = traduzir(assistente([{ type: 'text', text: ' Vou olhar. ' }, { type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: '/a/b/login.ts' } }]));
  expect(t.novos).toHaveLength(2);
  expect(t.novos[0]).toEqual({ k: 'a', txt: 'Vou olhar.', cortado: false });
  expect(t.novos[1]).toMatchObject({ k: 't', ferramenta: 'Read', toolUseId: 'tu1' });
  expect((t.novos[1] as { txt: string }).txt).toContain('login.ts');
  expect(t.atividade).toBe(true);
});

test('TodoWrite ao vivo leva a lista; AskUserQuestion, a pergunta', () => {
  const t = traduzir(
    assistente([
      { type: 'tool_use', id: 'tu1', name: 'TodoWrite', input: { todos: [{ content: 'Medir', status: 'pending', activeForm: 'Medindo' }] } },
      { type: 'tool_use', id: 'tu2', name: 'AskUserQuestion', input: { questions: [{ question: 'Qual?', header: 'H', options: [{ label: 'A' }] }] } },
    ]),
  );
  expect(t.novos[0]).toMatchObject({ k: 't', ferramenta: 'TodoWrite', toolUseId: 'tu1', tarefas: [{ texto: 'Medir', estado: 'pendente' }] });
  expect(t.novos[1]).toMatchObject({ k: 't', pergunta: { perguntas: [{ texto: 'Qual?', titulo: 'H', varias: false, opcoes: [{ rotulo: 'A', descricao: null }] }] } });
});

test('o início do turno informa o esforço quando o Claude Code manda', () => {
  expect(traduzir({ type: 'system', subtype: 'init', model: 'm', permissionMode: 'default', effort: 'high' }).inicio).toEqual({ modelo: 'm', modo: 'default', esforco: 'high' });
  expect(traduzir({ type: 'system', subtype: 'init', model: 'm', permissionMode: 'default' }).inicio).toEqual({ modelo: 'm', modo: 'default', esforco: null });
});

test('mensagem de subagente não entra no fio', () => {
  expect(traduzir(assistente([{ type: 'text', text: 'interno' }], { parent_tool_use_id: 'tu9' })).novos).toEqual([]);
});

test('texto longo sai cortado', () => {
  const t = traduzir(assistente([{ type: 'text', text: 'x'.repeat(MAX_TEXTO_FIO + 10) }]));
  expect(t.novos[0]).toMatchObject({ k: 'a', cortado: true });
  expect((t.novos[0] as { txt: string }).txt).toHaveLength(MAX_TEXTO_FIO);
});

test('resultado de ferramenta marca a ação, com erro ou sem', () => {
  const t = traduzir({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', is_error: true, content: 'falhou' }, { type: 'tool_result', tool_use_id: 'tu2', content: 'ok' }] } });
  expect(t.novos).toEqual([]);
  expect(t.resultados).toEqual([{ toolUseId: 'tu1', erro: true }, { toolUseId: 'tu2', erro: false }]);
});

test('ferramentas de tarefa ao vivo: a ação leva a mudança, e o resultado traz o id ou a lista', () => {
  const t = traduzir(assistente([{ type: 'tool_use', id: 'tc1', name: 'TaskCreate', input: { subject: 'Medir', description: 'Medir o zoom' } }]));
  expect(t.novos[0]).toMatchObject({ k: 't', ferramenta: 'TaskCreate', toolUseId: 'tc1', txt: 'TaskCreate: Medir', tarefa: { op: 'criar', id: null, texto: 'Medir' } });
  // O SDK manda o resultado estruturado em `tool_use_result`.
  const r = traduzir({
    type: 'user',
    parent_tool_use_id: null,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tc1', content: 'Task #4 created successfully: Medir' }] },
    tool_use_result: { task: { id: '4', subject: 'Medir' } },
  });
  expect(r.resultados).toEqual([{ toolUseId: 'tc1', erro: false, dados: { id: '4' } }]);
  // Sem o estruturado, pelo texto (que pode vir em blocos).
  const s = traduzir({
    type: 'user',
    parent_tool_use_id: null,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tc2', content: [{ type: 'text', text: 'Task #5 created successfully: Cortar' }] }] },
  });
  expect(s.resultados).toEqual([{ toolUseId: 'tc2', erro: false, dados: { id: '5' } }]);
});

test('o resultado fecha o turno', () => {
  const ok = traduzir({ type: 'result', subtype: 'success', is_error: false, duration_ms: 12_300, result: 'ok' });
  expect(ok.fimDoTurno).toBe(true);
  expect(ok.novos).toEqual([{ k: 'r', txt: 'Turno concluído em 12 s', ok: true }]);
  const erro = traduzir({ type: 'result', subtype: 'error_during_execution', is_error: true, duration_ms: 5, errors: ['sem conexão'] });
  expect(erro.fimDoTurno).toBe(true);
  expect(erro.novos).toEqual([{ k: 'r', txt: 'O turno parou com erro: sem conexão', ok: false }]);
  const limite = traduzir({ type: 'result', subtype: 'success', is_error: true, duration_ms: 5, result: 'Limite de uso atingido' });
  expect(limite.novos).toEqual([{ k: 'r', txt: 'O turno terminou com erro: Limite de uso atingido', ok: false }]);
});

test('o início do turno informa o modelo e o modo; a compactação é avisada', () => {
  expect(traduzir({ type: 'system', subtype: 'init', model: 'claude-haiku-5-5', permissionMode: 'default' })).toMatchObject({ inicio: { modelo: 'claude-haiku-5-5', modo: 'default' }, atividade: true, novos: [] });
  expect(traduzir({ type: 'system', subtype: 'compact_boundary' })).toMatchObject({ compactou: true, novos: [] });
  expect(traduzir({ type: 'system', subtype: 'status', permissionMode: 'plan' })).toMatchObject({ modo: 'plan' });
});

test('tipo desconhecido não gera nada', () => {
  expect(traduzir({ type: 'stream_event' })).toEqual({ novos: [], resultados: [], atividade: false });
  expect(traduzir({ type: 'assistant', message: null })).toMatchObject({ novos: [] });
});
