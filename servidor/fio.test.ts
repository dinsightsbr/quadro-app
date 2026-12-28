import fs from 'node:fs/promises';
import { expect, test } from 'vitest';
import { escreverSessao, linhasDe, pastaTemp, sessaoSintetica } from '../testes/apoio.ts';
import { capitulosDoAssunto, faixaDe } from './capitulos.ts';
import { leitorDoFio, lerFio, lerHistoria, MAX_TEXTO_FIO } from './fio.ts';
import { aplicarLinha, novoResumo, type ResumoSessao } from './transcricao.ts';

const faixaDoCapitulo = (r: ResumoSessao, n: number) => faixaDe(capitulosDoAssunto(r, {}), n, r.consumido);
const capitulosDe = (r: ResumoSessao) => capitulosDoAssunto(r, {});

const eventos = (itens: (object | string)[], limite?: number) => {
  const ler = leitorDoFio();
  return linhasDe(itens, limite).flatMap(ler);
};

test('pedido humano, do sdk e do terminal viram "u" com a origem', () => {
  const s = sessaoSintetica();
  const evs = eventos([
    s.usuario('<system-reminder>x</system-reminder>\nArrume o login'),
    s.usuario('Rode os testes', { origem: 'sdk' }),
    s.usuario('git status', { origem: 'terminal' }),
  ]);
  expect(evs.map((e) => [e.k, e.txt, e.k === 'u' ? e.origem : null])).toEqual([
    ['u', 'Arrume o login', 'humano'],
    ['u', 'Rode os testes', 'sdk'],
    ['u', 'git status', 'terminal'],
  ]);
  expect(evs[0]!.em).toMatch(/^2026-/);
  expect(new Set(evs.map((e) => e.id)).size).toBe(3);
});

test('texto do Claude vira "a"; raciocínio não aparece', () => {
  const s = sessaoSintetica();
  const evs = eventos([s.assistente({ pensamento: 'segredo', texto: 'Pronto.' }), s.assistente({ pensamento: 'só pensando' })]);
  expect(evs).toHaveLength(1);
  expect(evs[0]).toMatchObject({ k: 'a', txt: 'Pronto.', cortado: false });
  expect(JSON.stringify(evs)).not.toContain('segredo');
});

test('tool_use vira "t" resumido; tool_result não aparece', () => {
  const s = sessaoSintetica();
  const evs = eventos([
    s.assistente({ texto: 'Vou rodar.', ferramenta: { nome: 'Bash', input: { command: 'npm test', description: 'Roda os testes' } } }),
    s.resultado('saída enorme do comando'),
  ]);
  expect(evs.map((e) => e.k)).toEqual(['a', 't']);
  expect(evs[1]).toMatchObject({ k: 't', txt: 'Bash: Roda os testes', ferramenta: 'Bash' });
  expect(evs[0]!.pos).toBe(evs[1]!.pos);
  expect(evs[0]!.id).not.toBe(evs[1]!.id);
});

test('TodoWrite leva a lista de tarefas, e AskUserQuestion, a pergunta com as opções', () => {
  const s = sessaoSintetica();
  const evs = eventos([
    s.assistente({ ferramenta: { nome: 'TodoWrite', input: { todos: [{ content: 'Ler', status: 'completed', activeForm: 'Lendo' }, { content: 'Mudar', status: 'in_progress', activeForm: 'Mudando' }] } } }),
    s.assistente({ ferramenta: { nome: 'AskUserQuestion', input: { questions: [{ question: 'Seguir?', header: 'Rumo', multiSelect: false, options: [{ label: 'Sim', description: 'segue' }, { label: 'Não' }] }] } } }),
    s.assistente({ ferramenta: { nome: 'Read', input: { file_path: '/a/b.ts' } } }),
  ]);
  expect(evs[0]).toMatchObject({ k: 't', ferramenta: 'TodoWrite', tarefas: [{ texto: 'Ler', estado: 'feita' }, { texto: 'Mudar', estado: 'andamento' }] });
  expect(evs[1]).toMatchObject({ k: 't', ferramenta: 'AskUserQuestion', pergunta: { perguntas: [{ texto: 'Seguir?', opcoes: [{ rotulo: 'Sim' }, { rotulo: 'Não' }] }] } });
  expect(evs[2]).not.toHaveProperty('tarefas');
  expect(evs[2]).not.toHaveProperty('pergunta');
});

test('aviso de tarefa e mensagem de outra sessão viram nota curta; sintética do app não aparece', () => {
  const s = sessaoSintetica();
  const evs = eventos([
    s.usuario('<task-notification>conteúdo interno</task-notification>', { origem: 'tarefa' }),
    s.usuario('recado', { origem: 'par' }),
    s.usuario('continue', { origem: 'sintetico' }),
  ]);
  expect(evs.map((e) => [e.k, e.txt])).toEqual([
    ['n', 'Aviso de tarefa em segundo plano'],
    ['n', 'Mensagem de outra sessão'],
  ]);
});

test('meta, resumo de compactação, comando e conversa lateral não aparecem; a compactação vira "c"', () => {
  const s = sessaoSintetica();
  const lateral = { ...s.usuario('pedido de subagente'), isSidechain: true };
  const evs = eventos([
    s.usuario('contexto', { meta: true }),
    s.usuario('<command-name>/clear</command-name>'),
    lateral,
    s.compactacao(),
    s.resumoCompactacao('Resumo longo'),
    s.titulo('Título'),
    'isto não é JSON',
  ]);
  expect(evs.map((e) => e.k)).toEqual(['c']);
});

test('texto longo é cortado', () => {
  const s = sessaoSintetica();
  const evs = eventos([s.usuario('x'.repeat(MAX_TEXTO_FIO + 500)), s.assistente({ texto: 'y'.repeat(MAX_TEXTO_FIO + 1) }), s.usuario('curto')]);
  expect(evs.map((e) => [e.txt.length, 'cortado' in e && e.cortado])).toEqual([
    [MAX_TEXTO_FIO, true],
    [MAX_TEXTO_FIO, true],
    [5, false],
  ]);
});

// Sequências como o Claude Code grava: a ação no assistente, e o resultado (com `toolUseResult`) na linha seguinte.
test('TaskCreate ganha o id do resultado; TaskUpdate e TaskList seguem; ação que falhou não muda a lista', () => {
  const s = sessaoSintetica();
  const evs = eventos([
    s.assistente({ ferramenta: { id: 'tc1', nome: 'TaskCreate', input: { subject: 'Ler', description: 'Ler o código', activeForm: 'Lendo' } } }),
    s.resultado('Task #1 created successfully: Ler', { id: 'tc1', estruturado: { task: { id: '1', subject: 'Ler' } } }),
    s.assistente({ ferramenta: { id: 'tc2', nome: 'TaskCreate', input: { subject: 'Mudar', description: 'Mudar a rota' } } }),
    // Versão sem o resultado estruturado: o id sai do texto.
    s.resultado('Task #2 created successfully: Mudar', { id: 'tc2', estruturado: 'Task #2 created successfully: Mudar' }),
    s.assistente({ ferramenta: { id: 'tu1', nome: 'TaskUpdate', input: { taskId: '1', status: 'completed' } } }),
    s.resultado('Updated task #1 status', { id: 'tu1', estruturado: { success: true, taskId: '1', updatedFields: ['status'] } }),
    s.assistente({ ferramenta: { id: 'tc3', nome: 'TaskCreate', input: { subject: 'Falhou', description: 'x' } } }),
    s.resultado('Error: algo', { id: 'tc3', erro: true, estruturado: 'Error: algo' }),
    s.assistente({ ferramenta: { id: 'tl1', nome: 'TaskList', input: {} } }),
    s.resultado('#1 [completed] Ler\n#2 [pending] Mudar', {
      id: 'tl1',
      estruturado: { tasks: [{ id: '1', subject: 'Ler', status: 'completed', blockedBy: [] }, { id: '2', subject: 'Mudar', status: 'pending', blockedBy: [] }] },
    }),
  ]);
  expect(evs.map((e) => e.k)).toEqual(['t', 't', 't', 't', 't']);
  expect(evs.map((e) => (e.k === 't' ? e.tarefa : null))).toEqual([
    { op: 'criar', id: '1', texto: 'Ler' },
    { op: 'criar', id: '2', texto: 'Mudar' },
    { op: 'mudar', id: '1', texto: null, estado: 'feita', apagar: false },
    undefined,
    { op: 'lista', itens: [{ id: '1', texto: 'Ler', estado: 'feita' }, { id: '2', texto: 'Mudar', estado: 'pendente' }] },
  ]);
  expect(evs[0]!.txt).toBe('TaskCreate: Ler');
  expect(JSON.stringify(evs)).not.toContain('tc1');
});

test('linha gigante: o pedido aparece sem o conteúdo, a ação vira resumo e o resultado some', () => {
  const s = sessaoSintetica();
  const evs = eventos(
    [
      s.usuario('p'.repeat(3000)),
      s.assistente({ ferramenta: { nome: 'Write', input: { content: 'c'.repeat(3000) } } }),
      s.resultado('r'.repeat(3000)),
    ],
    800,
  );
  expect(evs.map((e) => e.k)).toEqual(['u', 't']);
  expect(evs[0]).toMatchObject({ k: 'u', origem: 'humano', cortado: true });
  expect(evs[0]!.txt).not.toContain('ppp');
  expect(evs[0]!.em).toMatch(/^2026-/);
});

async function sessaoLonga(n: number) {
  const s = sessaoSintetica();
  const linhas: object[] = [];
  for (let i = 1; i <= n; i += 1) linhas.push(s.usuario(`pedido ${i}`), s.assistente({ texto: `resposta ${i}` }));
  const arquivo = await escreverSessao(await pastaTemp(), { id: s.id, linhas });
  return { arquivo, tamanho: (await fs.stat(arquivo)).size };
}

test('lerFio devolve os últimos N eventos e diz que há anteriores', async () => {
  const { arquivo, tamanho } = await sessaoLonga(10);
  const r = await lerFio(arquivo, { inicio: 0, fim: tamanho }, { limite: 4 });
  expect(r.eventos.map((e) => e.txt)).toEqual(['pedido 9', 'resposta 9', 'pedido 10', 'resposta 10']);
  expect(r.haAnteriores).toBe(true);
  expect(r.proximoAntes).toBe(r.eventos[0]!.pos);
});

test('quando tudo cabe, não há anteriores', async () => {
  const { arquivo, tamanho } = await sessaoLonga(2);
  const r = await lerFio(arquivo, { inicio: 0, fim: tamanho }, { limite: 50 });
  expect(r.eventos).toHaveLength(4);
  expect(r.haAnteriores).toBe(false);
  expect(r.proximoAntes).toBeNull();
});

test('pedir os anteriores continua de onde parou, sem repetir, com janelas que começam no meio de uma linha', async () => {
  const { arquivo, tamanho } = await sessaoLonga(5);
  const vistos: string[] = [];
  let antes: number | undefined;
  let paginas = 0;
  for (; paginas < 10; paginas += 1) {
    const r = await lerFio(arquivo, { inicio: 0, fim: tamanho }, { limite: 4, antes, janela: 300 });
    vistos.unshift(...r.eventos.map((e) => e.txt));
    if (!r.haAnteriores) break;
    antes = r.proximoAntes!;
  }
  expect(vistos).toEqual([1, 2, 3, 4, 5].flatMap((i) => [`pedido ${i}`, `resposta ${i}`]));
  expect(paginas).toBeLessThan(10);
});

test('o corte nunca separa os eventos de uma mesma linha', async () => {
  const s = sessaoSintetica();
  const linhas = [
    s.usuario('pedido'),
    s.assistente({ texto: 'Vou olhar.', ferramenta: { nome: 'Read', input: { file_path: '/a/b/c.ts' } } }),
    s.assistente({ texto: 'Feito.' }),
  ];
  const arquivo = await escreverSessao(await pastaTemp(), { id: s.id, linhas });
  const tamanho = (await fs.stat(arquivo)).size;
  const r = await lerFio(arquivo, { inicio: 0, fim: tamanho }, { limite: 2 });
  expect(r.eventos.map((e) => e.k)).toEqual(['a', 't', 'a']);
  const antes = await lerFio(arquivo, { inicio: 0, fim: tamanho }, { limite: 2, antes: r.proximoAntes! });
  expect(antes.eventos.map((e) => e.txt)).toEqual(['pedido']);
  expect(antes.haAnteriores).toBe(false);
});

// ---------- a âncora: a página que chega até a última mensagem da pessoa ----------

const doDono = (e: { k: string; origem?: string }) => e.k === 'u' && e.origem !== 'sdk';

/** Um pedido da pessoa, `n` voltas do Claude (um texto e uma ação cada) e, se pedido, um pedido automático no fim. */
async function sessaoComTrabalho(n: number, o: { automatico?: boolean } = {}) {
  const s = sessaoSintetica();
  const linhas: object[] = [s.usuario('pedido antigo'), s.assistente({ texto: 'resposta antiga' }), s.usuario('o pedido da pessoa')];
  for (let i = 1; i <= n; i += 1) linhas.push(s.assistente({ texto: `passo ${i}`, ferramenta: { nome: 'Read', input: { file_path: `/a/${i}.ts` } } }), s.resultado('ok'));
  if (o.automatico) linhas.push(s.usuario('pedido automático', { origem: 'sdk' }), s.assistente({ texto: 'feito' }));
  const arquivo = await escreverSessao(await pastaTemp(), { id: s.id, linhas });
  return { arquivo, faixa: { inicio: 0, fim: (await fs.stat(arquivo)).size } };
}

test('com a âncora, a página vai até a última mensagem da pessoa, mesmo além do limite, e diz o que veio depois', async () => {
  const { arquivo, faixa } = await sessaoComTrabalho(20);
  // Sem a âncora, só as últimas 4: a mensagem da pessoa ficou para trás.
  expect((await lerFio(arquivo, faixa, { limite: 4 })).eventos.some(doDono)).toBe(false);
  for (const janela of [undefined, 200]) {
    const r = await lerFio(arquivo, faixa, { limite: 4, ancora: doDono, ...(janela ? { janela } : {}) });
    expect(r.eventos[0]).toMatchObject({ k: 'u', txt: 'o pedido da pessoa' });
    expect(r.ancora).toEqual({ id: r.eventos[0]!.id, depois: 40, mensagens: 20 });
    expect(r.eventos).toHaveLength(41);
    expect(r.haAnteriores).toBe(true);
    // "Mostrar anteriores" continua de onde a página começa, sem repetir.
    const antes = await lerFio(arquivo, faixa, { limite: 4, antes: r.proximoAntes! });
    expect(antes.eventos.map((e) => e.txt)).toEqual(['pedido antigo', 'resposta antiga']);
  }
});

test('a âncora perto do fim não encolhe a página: ela continua com o limite de sempre', async () => {
  const { arquivo, faixa } = await sessaoComTrabalho(1);
  const r = await lerFio(arquivo, faixa, { limite: 50, ancora: doDono });
  expect(r.eventos.map((e) => e.k).join('')).toBe('uauat');
  expect(r.eventos[2]!.txt).toBe('o pedido da pessoa');
  expect(r.ancora).toMatchObject({ id: r.eventos[2]!.id, depois: 2, mensagens: 1 });
  expect(r.haAnteriores).toBe(false);
});

test('o pedido automático do SDK não é âncora: vale a última mensagem da pessoa, antes dele', async () => {
  const { arquivo, faixa } = await sessaoComTrabalho(2, { automatico: true });
  const r = await lerFio(arquivo, faixa, { limite: 2, ancora: doDono });
  expect(r.eventos[0]).toMatchObject({ k: 'u', txt: 'o pedido da pessoa' });
  // O pedido automático não conta como novidade do Claude; as respostas dele, sim.
  expect(r.ancora).toMatchObject({ depois: 5, mensagens: 3 });
});

test('âncora longe demais (além de maxAncora) ou que não existe: a página de sempre, sem âncora, com a conta do que foi lido', async () => {
  const { arquivo, faixa } = await sessaoComTrabalho(20);
  const longe = await lerFio(arquivo, faixa, { limite: 4, ancora: doDono, maxAncora: 10, janela: 200 });
  expect(longe.eventos).toHaveLength(4);
  expect(longe.ancora).toBeNull();
  expect(longe.lidos).toBeGreaterThanOrEqual(10);
  const nenhuma = await lerFio(arquivo, faixa, { limite: 4, ancora: (e) => e.k === 'c' });
  expect(nenhuma.eventos).toHaveLength(4);
  expect(nenhuma.ancora).toBeNull();
  // Leu a faixa inteira: 3 do começo e 40 do trabalho.
  expect(nenhuma).toMatchObject({ lidos: 43, depois: 41, mensagens: 21 });
  // Com `antes` (as páginas anteriores), a âncora não vale.
  expect((await lerFio(arquivo, faixa, { limite: 4, ancora: doDono, antes: faixa.fim })).ancora).toBeUndefined();
});

test('lerHistoria leva a âncora ao que é anterior à janela ao vivo', async () => {
  const s = sessaoSintetica();
  const linhas: object[] = [s.usuario('o pedido da pessoa')];
  for (let i = 1; i <= 6; i += 1) linhas.push(s.assistente({ texto: `passo ${i}` }));
  const arquivo = await escreverSessao(await pastaTemp(), { id: s.id, linhas });
  const faixa = { inicio: 0, fim: (await fs.stat(arquivo)).size };
  const todos = (await lerFio(arquivo, faixa, { limite: 50 })).eventos;
  // A janela ao vivo começou no passo 5: a história vai até o passo 4.
  const r = await lerHistoria(arquivo, faixa, { limite: 2, desde: todos[5]!.em!, ancora: doDono });
  expect(r.eventos.map((e) => e.txt)).toEqual(['o pedido da pessoa', 'passo 1', 'passo 2', 'passo 3', 'passo 4']);
  expect(r.ancora).toMatchObject({ id: todos[0]!.id, depois: 4, mensagens: 4 });
  // Sem a âncora, a história é a de sempre.
  expect((await lerHistoria(arquivo, faixa, { limite: 2, desde: todos[5]!.em! })).eventos.map((e) => e.txt)).toEqual(['passo 3', 'passo 4']);
});

async function sessaoComDoisCapitulos() {
  const s = sessaoSintetica();
  const linhas = [
    s.usuario('Primeiro pedido'),
    s.assistente({ texto: 'r1' }),
    s.compactacao(),
    s.resumoCompactacao(),
    s.usuario('Segundo assunto'),
    s.assistente({ texto: 'r2' }),
  ];
  const arquivo = await escreverSessao(await pastaTemp(), { id: s.id, linhas });
  const r = novoResumo({ arquivo, sessionId: s.id, contaId: 'app', pastaProjeto: '-tmp-projeto' });
  for (const l of linhasDe(linhas)) aplicarLinha(r, l);
  r.consumido = (await fs.stat(arquivo)).size;
  return { arquivo, r };
}

test('o capítulo respeita a faixa de bytes', async () => {
  const { arquivo, r } = await sessaoComDoisCapitulos();
  const primeiro = await lerFio(arquivo, faixaDoCapitulo(r, 0)!, { limite: 50 });
  expect(primeiro.eventos.map((e) => e.txt)).toEqual(['Primeiro pedido', 'r1']);
  const segundo = await lerFio(arquivo, faixaDoCapitulo(r, 1)!, { limite: 50 });
  expect(segundo.eventos.map((e) => e.k)).toEqual(['c', 'u', 'a']);
  expect(segundo.eventos[1]!.txt).toBe('Segundo assunto');
  expect(segundo.haAnteriores).toBe(false);
  expect(faixaDoCapitulo(r, 2)).toBeNull();
  expect(faixaDoCapitulo(r, -1)).toBeNull();
});

test('capitulosDe numera e usa "Início" quando não há título', async () => {
  const vazio = novoResumo({ arquivo: '/x', sessionId: 'x', contaId: 'app', pastaProjeto: 'p' });
  expect(capitulosDe(vazio)).toEqual([{ indice: 0, titulo: 'Início', inicioEm: null, mensagens: 0, compactado: false, manual: false, inicio: 0 }]);
  const { r } = await sessaoComDoisCapitulos();
  expect(capitulosDe(r).map((c) => [c.indice, c.titulo, c.mensagens, c.compactado])).toEqual([
    [0, 'Primeiro pedido', 2, false],
    [1, 'Segundo assunto', 2, true],
  ]);
});
