import { expect, test } from 'vitest';
import { completarTarefa, dadosDoResultado, extrasDaAcao, MAX_ITENS_TAREFA, MAX_TEXTO_TAREFA } from './extrasDaAcao.ts';

test('TodoWrite vira a lista de tarefas, com o estado de cada uma', () => {
  const extras = extrasDaAcao('TodoWrite', {
    todos: [
      { content: 'Ler o código', status: 'completed', activeForm: 'Lendo o código' },
      { content: 'Mudar a rota', status: 'in_progress', activeForm: 'Mudando a rota' },
      { content: 'Abrir o PR', status: 'pending', activeForm: 'Abrindo o PR' },
    ],
  });
  expect(extras).toEqual({
    tarefas: [
      { texto: 'Ler o código', estado: 'feita' },
      { texto: 'Mudar a rota', estado: 'andamento' },
      { texto: 'Abrir o PR', estado: 'pendente' },
    ],
  });
});

test('lista vazia é uma lista (o Claude limpou as tarefas); entrada estranha não vira nada', () => {
  expect(extrasDaAcao('TodoWrite', { todos: [] })).toEqual({ tarefas: [] });
  expect(extrasDaAcao('TodoWrite', { todos: 'não é lista' })).toEqual({});
  expect(extrasDaAcao('TodoWrite', null)).toEqual({});
  // Item sem texto sai; estado desconhecido conta como pendente.
  expect(extrasDaAcao('TodoWrite', { todos: [{ content: '' }, { content: 'A', status: 'talvez' }, 7] })).toEqual({ tarefas: [{ texto: 'A', estado: 'pendente' }] });
  expect(extrasDaAcao('Read', { todos: [{ content: 'A', status: 'pending' }] })).toEqual({});
});

test('a lista tem teto de itens e de texto', () => {
  const muitos = Array.from({ length: MAX_ITENS_TAREFA + 5 }, (_, i) => ({ content: `${i} ${'x'.repeat(MAX_TEXTO_TAREFA)}`, status: 'pending' }));
  const { tarefas } = extrasDaAcao('TodoWrite', { todos: muitos });
  expect(tarefas).toHaveLength(MAX_ITENS_TAREFA);
  expect(tarefas![0]!.texto.length).toBeLessThanOrEqual(MAX_TEXTO_TAREFA);
});

test('AskUserQuestion vira a pergunta com as opções', () => {
  const extras = extrasDaAcao('AskUserQuestion', {
    questions: [
      {
        question: 'Qual banco usar?',
        header: 'Banco',
        multiSelect: false,
        options: [
          { label: 'SQLite (Recommended)', description: 'Sem serviço novo' },
          { label: 'Postgres', description: '' },
        ],
      },
    ],
  });
  expect(extras).toEqual({
    pergunta: {
      perguntas: [
        {
          texto: 'Qual banco usar?',
          titulo: 'Banco',
          varias: false,
          opcoes: [
            { rotulo: 'SQLite (Recommended)', descricao: 'Sem serviço novo' },
            { rotulo: 'Postgres', descricao: null },
          ],
        },
      ],
    },
  });
});

test('pergunta sem opção ou sem texto não vira botão', () => {
  expect(extrasDaAcao('AskUserQuestion', { questions: [{ question: 'Só texto?', options: [] }] })).toEqual({});
  expect(extrasDaAcao('AskUserQuestion', { questions: [{ question: '', options: [{ label: 'A' }] }] })).toEqual({});
  expect(extrasDaAcao('AskUserQuestion', {})).toEqual({});
});

// As ferramentas de tarefa novas do Claude Code (`TaskCreate`, `TaskUpdate`, `TaskList`), no formato dos tipos do
// SDK (`sdk-tools.d.ts`): mandam um item por vez, e o id da tarefa criada só vem no resultado.
test('TaskCreate vira "criar" sem id (o id vem no resultado); TaskUpdate vira "mudar"', () => {
  expect(extrasDaAcao('TaskCreate', { subject: 'Ler o código', description: 'Ler tudo o que toca a rota', activeForm: 'Lendo o código' })).toEqual({
    tarefa: { op: 'criar', id: null, texto: 'Ler o código' },
  });
  expect(extrasDaAcao('TaskUpdate', { taskId: '3', status: 'in_progress' })).toEqual({ tarefa: { op: 'mudar', id: '3', texto: null, estado: 'andamento', apagar: false } });
  expect(extrasDaAcao('TaskUpdate', { taskId: '3', status: 'completed', subject: 'Ler o código todo' })).toEqual({
    tarefa: { op: 'mudar', id: '3', texto: 'Ler o código todo', estado: 'feita', apagar: false },
  });
  expect(extrasDaAcao('TaskUpdate', { taskId: '3', status: 'deleted' })).toEqual({ tarefa: { op: 'mudar', id: '3', texto: null, estado: null, apagar: true } });
  // Só dono ou dependência: não muda o que a lista mostra.
  expect(extrasDaAcao('TaskUpdate', { taskId: '3', owner: 'eu', addBlocks: ['4'] })).toEqual({});
  expect(extrasDaAcao('TaskList', {})).toEqual({ tarefa: { op: 'lista', itens: null } });
  expect(extrasDaAcao('TaskGet', { taskId: '3' })).toEqual({});
});

test('Task* fora do formato não vira nada, e o texto tem teto', () => {
  expect(extrasDaAcao('TaskCreate', { description: 'sem título' })).toEqual({});
  expect(extrasDaAcao('TaskUpdate', { status: 'completed' })).toEqual({});
  expect(extrasDaAcao('TaskUpdate', { taskId: 7, status: 'completed' })).toEqual({});
  expect(extrasDaAcao('TaskUpdate', { taskId: '3', status: 'talvez' })).toEqual({});
  const longo = extrasDaAcao('TaskCreate', { subject: 'x'.repeat(MAX_TEXTO_TAREFA + 10), description: '' });
  expect(longo.tarefa).toMatchObject({ op: 'criar', texto: 'x'.repeat(MAX_TEXTO_TAREFA) });
});

test('o resultado completa a mudança: o id do TaskCreate e a lista do TaskList', () => {
  const criar = { op: 'criar', id: null, texto: 'Ler' } as const;
  // Estruturado, como o SDK manda em `tool_use_result` e a transcrição grava em `toolUseResult`.
  expect(completarTarefa(criar, dadosDoResultado({ task: { id: '1', subject: 'Ler' } }, 'Task #1 created successfully: Ler'))).toEqual({ ...criar, id: '1' });
  // Só o texto (versão sem o resultado estruturado).
  expect(completarTarefa(criar, dadosDoResultado(undefined, 'Task #12 created successfully: Ler'))).toEqual({ ...criar, id: '12' });
  expect(completarTarefa(criar, dadosDoResultado(undefined, 'qualquer outra coisa'))).toEqual(criar);
  const lista = { op: 'lista', itens: null } as const;
  const tasks = [
    { id: '1', subject: 'Ler', status: 'completed', blockedBy: [] },
    { id: '2', subject: 'Mudar', status: 'in_progress', owner: 'x', blockedBy: ['1'] },
    { id: 3, subject: 'id que não é texto', status: 'pending', blockedBy: [] },
  ];
  expect(completarTarefa(lista, dadosDoResultado({ tasks }, '...'))).toEqual({
    op: 'lista',
    itens: [
      { id: '1', texto: 'Ler', estado: 'feita' },
      { id: '2', texto: 'Mudar', estado: 'andamento' },
    ],
  });
  // O id não serve à lista, nem a lista ao "criar"; "mudar" não muda com o resultado.
  expect(completarTarefa(lista, dadosDoResultado({ task: { id: '1', subject: 'Ler' } }, ''))).toEqual(lista);
  expect(completarTarefa(criar, dadosDoResultado({ tasks }, ''))).toEqual(criar);
  const mudar = { op: 'mudar', id: '1', texto: null, estado: 'feita', apagar: false } as const;
  expect(completarTarefa(mudar, dadosDoResultado({ task: { id: '9' } }, 'Task #9 created successfully: x'))).toEqual(mudar);
});
