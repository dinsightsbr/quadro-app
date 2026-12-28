import { expect, test } from 'vitest';
import type { EventoFio } from '../../../compartilhado/tipos.ts';
import { linhas, listaDeTarefas, perguntaPendente } from './leitura.ts';
import { lerBlocos, lerInline } from './markdown.ts';
import { realcar } from './realce.ts';
import { pararAoSoltar, SEGURAR_MS, tempoDeFala, textoFalado } from './voz.ts';

test('Markdown: títulos, parágrafo com quebra, régua e citação', () => {
  expect(lerBlocos('# Título\n## Sub **forte**\n\nlinha 1\nlinha 2\n\n---\n> citado\n> mais')).toEqual([
    { t: 'titulo', nivel: 1, f: [{ t: 'texto', v: 'Título' }] },
    { t: 'titulo', nivel: 2, f: [{ t: 'texto', v: 'Sub ' }, { t: 'forte', f: [{ t: 'texto', v: 'forte' }] }] },
    { t: 'paragrafo', f: [{ t: 'texto', v: 'linha 1' }, { t: 'quebra' }, { t: 'texto', v: 'linha 2' }] },
    { t: 'regua' },
    { t: 'citacao', blocos: [{ t: 'paragrafo', f: [{ t: 'texto', v: 'citado' }, { t: 'quebra' }, { t: 'texto', v: 'mais' }] }] },
  ]);
});

test('Markdown: listas com e sem número, aninhadas e com caixa de tarefa', () => {
  const b = lerBlocos('- um\n- dois\n  - dois.a\n- [x] feito\n- [ ] falta\n\n3. três\n4. quatro');
  expect(b).toHaveLength(2);
  const l = b[0]!;
  expect(l).toMatchObject({ t: 'lista', ordenada: false });
  if (l.t !== 'lista') throw new Error();
  expect(l.itens).toHaveLength(4);
  expect(l.itens[1]!.blocos[1]).toMatchObject({ t: 'lista', itens: [{ blocos: [{ t: 'paragrafo', f: [{ t: 'texto', v: 'dois.a' }] }] }] });
  expect(l.itens[2]!.marca).toBe(true);
  expect(l.itens[3]!.marca).toBe(false);
  expect(l.itens[0]!.marca).toBeNull();
  expect(b[1]).toMatchObject({ t: 'lista', ordenada: true, inicio: 3 });
});

test('Markdown: bloco de código guarda o texto como veio, com a linguagem', () => {
  expect(lerBlocos('antes\n```ts\nconst a = 1;\n\n  b();\n```\ndepois')).toEqual([
    { t: 'paragrafo', f: [{ t: 'texto', v: 'antes' }] },
    { t: 'codigo', lang: 'ts', v: 'const a = 1;\n\n  b();' },
    { t: 'paragrafo', f: [{ t: 'texto', v: 'depois' }] },
  ]);
  // Bloco sem fim vai até o fim do texto (mensagem cortada), e é marcado: pode estar incompleto.
  expect(lerBlocos('```\nsem fim')).toEqual([{ t: 'codigo', lang: null, v: 'sem fim', aberto: true }]);
});

test('Markdown: tabela com alinhamento', () => {
  const [t] = lerBlocos('| Falha | Onde |\n| :--- | ---: |\n| `R002` | site |\n| R003 | apps |');
  expect(t).toMatchObject({ t: 'tabela', alin: ['esq', 'dir'] });
  if (t?.t !== 'tabela') throw new Error();
  expect(t.cab).toEqual([[{ t: 'texto', v: 'Falha' }], [{ t: 'texto', v: 'Onde' }]]);
  expect(t.linhas[0]![0]).toEqual([{ t: 'codigo', v: 'R002' }]);
  expect(t.linhas).toHaveLength(2);
});

test('Markdown em linha: código, ênfase, riscado, links seguros e snake_case intacto', () => {
  expect(lerInline('use `a*b*c` e *isto* e ~~aquilo~~')).toEqual([
    { t: 'texto', v: 'use ' },
    { t: 'codigo', v: 'a*b*c' },
    { t: 'texto', v: ' e ' },
    { t: 'enfase', f: [{ t: 'texto', v: 'isto' }] },
    { t: 'texto', v: ' e ' },
    { t: 'riscado', f: [{ t: 'texto', v: 'aquilo' }] },
  ]);
  expect(lerInline('nao_fez e nao_conferiu')).toEqual([{ t: 'texto', v: 'nao_fez e nao_conferiu' }]);
  expect(lerInline('[PR](https://github.com/a/b/pull/1)')).toEqual([{ t: 'link', href: 'https://github.com/a/b/pull/1', f: [{ t: 'texto', v: 'PR' }] }]);
  // Endereço que não é http, https nem mailto não vira link: só o texto.
  expect(lerInline('[clique](javascript:alert(1))')).toEqual([{ t: 'texto', v: 'clique' }]);
  expect(lerInline('veja https://exemplo.com/x.')).toEqual([{ t: 'texto', v: 'veja ' }, { t: 'link', href: 'https://exemplo.com/x', f: [{ t: 'texto', v: 'https://exemplo.com/x' }] }, { t: 'texto', v: '.' }]);
  // Imagem não é carregada: vira link com o texto alternativo.
  expect(lerInline('![logo](https://exemplo.com/l.png)')).toEqual([{ t: 'link', href: 'https://exemplo.com/l.png', f: [{ t: 'texto', v: 'logo' }] }]);
  expect(lerInline('\\*literal\\*')).toEqual([{ t: 'texto', v: '*literal*' }]);
});

test('HTML cru fica como texto', () => {
  expect(lerBlocos('<b>oi</b> <script>x()</script>')).toEqual([{ t: 'paragrafo', f: [{ t: 'texto', v: '<b>oi</b> <script>x()</script>' }] }]);
});

test('realce simples: palavra-chave, texto, número e comentário', () => {
  const r = realcar('const a = "x"; // nota\nreturn 42;', 'ts');
  expect(r.map((p) => p.v).join('')).toBe('const a = "x"; // nota\nreturn 42;');
  expect(r).toContainEqual({ t: 'k', v: 'const' });
  expect(r).toContainEqual({ t: 's', v: '"x"' });
  expect(r).toContainEqual({ t: 'c', v: '// nota' });
  expect(r).toContainEqual({ t: 'n', v: '42' });
  expect(realcar('echo "oi" # comentário', 'sh')).toContainEqual({ t: 'c', v: '# comentário' });
  expect(realcar('SELECT 1 -- x', 'sql')).toContainEqual({ t: 'k', v: 'SELECT' });
  // Linguagem desconhecida: o texto passa inteiro, sem palavra-chave.
  expect(realcar('if x', null)).toEqual([{ t: null, v: 'if x' }]);
});

const ev = (e: Partial<EventoFio> & { k: EventoFio['k'] }, i: number) => ({ id: `e${i}`, pos: i, em: null, txt: '', ...e }) as EventoFio;
const seq = (...es: (Partial<EventoFio> & { k: EventoFio['k'] })[]) => es.map(ev);

test('a lista de tarefas é a da última ação que a trouxe', () => {
  expect(listaDeTarefas(seq({ k: 'a', txt: 'oi', cortado: false }))).toBeNull();
  const eventos = seq(
    { k: 't', ferramenta: 'TodoWrite', tarefas: [{ texto: 'A', estado: 'andamento' }] },
    { k: 't', ferramenta: 'Read' },
    { k: 't', ferramenta: 'TodoWrite', tarefas: [{ texto: 'A', estado: 'feita' }, { texto: 'B', estado: 'pendente' }] },
  );
  expect(listaDeTarefas(eventos)).toEqual([{ texto: 'A', estado: 'feita' }, { texto: 'B', estado: 'pendente' }]);
  expect(listaDeTarefas(seq(...eventos, { k: 't', ferramenta: 'TodoWrite', tarefas: [] }))).toEqual([]);
});

// As ferramentas novas (TaskCreate, TaskUpdate, TaskList): um item por vez, com o id que o resultado deu.
const criar = (id: string | null, texto: string) => ({ k: 't' as const, ferramenta: 'TaskCreate', tarefa: { op: 'criar' as const, id, texto } });
const mudar = (id: string, m: { texto?: string; estado?: 'pendente' | 'andamento' | 'feita'; apagar?: boolean }) => ({
  k: 't' as const,
  ferramenta: 'TaskUpdate',
  tarefa: { op: 'mudar' as const, id, texto: m.texto ?? null, estado: m.estado ?? null, apagar: m.apagar === true },
});

test('TaskCreate e TaskUpdate montam a lista: criar, andar, terminar, renomear e apagar', () => {
  const eventos = seq(
    criar('1', 'Ler o código'),
    criar('2', 'Mudar a rota'),
    criar('3', 'Abrir o PR'),
    { k: 'a', txt: 'Vou começar.', cortado: false },
    mudar('1', { estado: 'andamento' }),
    mudar('1', { estado: 'feita' }),
    mudar('2', { estado: 'andamento', texto: 'Mudar a rota e o teste' }),
    mudar('3', { apagar: true }),
    // Id que a lista não conhece (de antes do capítulo carregado): não inventa item.
    mudar('99', { estado: 'feita' }),
  );
  expect(listaDeTarefas(eventos)).toEqual([
    { texto: 'Ler o código', estado: 'feita' },
    { texto: 'Mudar a rota e o teste', estado: 'andamento' },
  ]);
  expect(listaDeTarefas(seq(mudar('99', { estado: 'feita' })))).toBeNull();
});

test('ação de tarefa que falhou (ao vivo) não muda a lista; criada sem id ainda aparece', () => {
  const eventos = seq(
    criar('1', 'Ler'),
    { ...criar(null, 'Falhou'), resultado: 'erro' as const },
    { ...mudar('1', { estado: 'feita' }), resultado: 'erro' as const },
    criar(null, 'Esperando o id'),
  );
  expect(listaDeTarefas(eventos)).toEqual([
    { texto: 'Ler', estado: 'pendente' },
    { texto: 'Esperando o id', estado: 'pendente' },
  ]);
});

test('TaskList troca as tarefas pela lista que o resultado trouxe', () => {
  const eventos = seq(
    criar('1', 'Ler'),
    criar('2', 'Mudar'),
    { k: 't', ferramenta: 'TaskList', tarefa: { op: 'lista', itens: [{ id: '2', texto: 'Mudar', estado: 'andamento' }, { id: '4', texto: 'Testar', estado: 'pendente' }] } },
    // Sem o resultado ainda: não apaga nada.
    { k: 't', ferramenta: 'TaskList', tarefa: { op: 'lista', itens: null } },
    mudar('4', { estado: 'feita' }),
  );
  expect(listaDeTarefas(eventos)).toEqual([
    { texto: 'Mudar', estado: 'andamento' },
    { texto: 'Testar', estado: 'feita' },
  ]);
});

test('as duas famílias na mesma sessão não duplicam tarefa', () => {
  // Começou com TodoWrite e passou para as ferramentas novas (sessão retomada com um Claude Code mais novo).
  const eventos = seq(
    { k: 't', ferramenta: 'TodoWrite', tarefas: [{ texto: 'Ler o código', estado: 'feita' }, { texto: 'Mudar a rota', estado: 'andamento' }, { texto: 'Abrir o PR', estado: 'pendente' }] },
    criar('1', 'Mudar  a rota'),
    mudar('1', { estado: 'andamento' }),
    criar('2', 'Escrever o teste'),
  );
  expect(listaDeTarefas(eventos)).toEqual([
    { texto: 'Mudar  a rota', estado: 'andamento' },
    { texto: 'Escrever o teste', estado: 'pendente' },
    { texto: 'Ler o código', estado: 'feita' },
    { texto: 'Abrir o PR', estado: 'pendente' },
  ]);
  // E o contrário: um TodoWrite depois das tarefas atualiza a de mesmo texto, sem repetir, e troca só a lista dele.
  const depois = seq(
    ...eventos,
    { k: 't', ferramenta: 'TodoWrite', tarefas: [{ texto: 'Escrever o teste', estado: 'feita' }, { texto: 'Revisar', estado: 'pendente' }] },
    mudar('1', { estado: 'feita' }),
  );
  expect(listaDeTarefas(depois)).toEqual([
    { texto: 'Mudar  a rota', estado: 'feita' },
    { texto: 'Escrever o teste', estado: 'feita' },
    { texto: 'Revisar', estado: 'pendente' },
  ]);
});

test('pergunta pendente: a com opções da última ação, até a sessão seguir', () => {
  const opcoes = { perguntas: [{ texto: 'Qual?', titulo: null, varias: false, opcoes: [{ rotulo: 'A', descricao: null }] }] };
  const pergunta = { k: 't' as const, ferramenta: 'AskUserQuestion', pergunta: opcoes };
  expect(perguntaPendente(seq(pergunta))).toMatchObject({ tipo: 'opcoes', pergunta: opcoes, id: 'e0' });
  // O fim do turno não conta como resposta; a mensagem da pessoa, sim.
  expect(perguntaPendente(seq(pergunta, { k: 'r', txt: 'Turno concluído', ok: true }))).toMatchObject({ tipo: 'opcoes', id: 'e0' });
  expect(perguntaPendente(seq(pergunta, { k: 'u', txt: 'pode', origem: 'humano', cortado: false }))).toBeNull();
  // Depois da pergunta com opções, a sessão seguiu (respondida no terminal): não está mais pendente.
  expect(perguntaPendente(seq(pergunta, { k: 'a', txt: 'Ok, A.', cortado: false }))).toBeNull();
});

test('linhas: a resposta de várias perguntas sai uma por linha', () => {
  expect(linhas([{ pergunta: 'Banco?', respostas: ['SQLite'] }])).toBe('SQLite');
  expect(linhas([{ pergunta: 'Banco?', respostas: ['SQLite'] }, { pergunta: 'Telas?', respostas: ['iOS', 'Android'] }])).toBe('Banco?: SQLite\nTelas?: iOS, Android');
});

test('fala: o cronômetro em m:ss, o texto a partir de um resultado e a regra de soltar o botão', () => {
  expect(tempoDeFala(0)).toBe('0:00');
  expect(tempoDeFala(7_900)).toBe('0:07');
  expect(tempoDeFala(67_000)).toBe('1:07');
  expect(tempoDeFala(-50)).toBe('0:00');
  const resultados = [[{ transcript: ' um ' }], [{ transcript: 'dois' }], [{ transcript: '' }], [{ transcript: 'três' }]];
  expect(textoFalado(resultados)).toBe('um dois três');
  // Quem mexeu no campo depois dos dois primeiros só recebe o que veio depois deles.
  expect(textoFalado(resultados, 2)).toBe('três');
  expect(textoFalado(resultados, 9)).toBe('');
  // Um clique (soltou antes de 0,4 s) deixa ouvindo; quem segurou para ao soltar; e o aperto com a escuta ligada para.
  expect(pararAoSoltar({ comecou: true, em: 1000 }, 1000 + SEGURAR_MS - 1)).toBe(false);
  expect(pararAoSoltar({ comecou: true, em: 1000 }, 1000 + SEGURAR_MS)).toBe(true);
  expect(pararAoSoltar({ comecou: false, em: 1000 }, 1010)).toBe(true);
});
