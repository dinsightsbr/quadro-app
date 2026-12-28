import { expect, test } from 'vitest';
import { INSTRUCAO_DE_REGISTRO, lerArtefatoRegistrado, lerDecisaoRegistrada, registrosDoTexto, semRegistros, tipoDoArtefato } from './abasDaConversa.ts';

const bloco = (lingua: string, o: unknown) => `\`\`\`${lingua}\n${typeof o === 'string' ? o : JSON.stringify(o)}\n\`\`\``;
const DECISAO = { titulo: 'Onde guardar o mapa das regras', opcoes: ['docs/regras.md', 'Comentário no PR', 'Só no chat'], escolhida: 'docs/regras.md', porque: 'O repositório já tem a pasta docs/.' };

test('a decisão registrada sai com a escolhida como índice e quem decidiu', () => {
  expect(lerDecisaoRegistrada(JSON.stringify(DECISAO))).toEqual({ titulo: DECISAO.titulo, opcoes: DECISAO.opcoes, escolhida: 0, porque: DECISAO.porque, por: 'claude' });
  expect(lerDecisaoRegistrada(JSON.stringify({ ...DECISAO, escolhida: 2, por: 'dono', porque: undefined }))).toMatchObject({ escolhida: 2, por: 'dono', porque: null });
  // A escolhida casa sem diferença de maiúscula nem de espaço.
  expect(lerDecisaoRegistrada(JSON.stringify({ ...DECISAO, escolhida: '  comentário   no pr ' }))?.escolhida).toBe(1);
});

test('decisão fora do formato não vira nada', () => {
  const ruins: unknown[] = [
    'isto não é JSON',
    [DECISAO],
    { ...DECISAO, titulo: '  ' },
    { ...DECISAO, titulo: 12 },
    { ...DECISAO, opcoes: ['uma só'], escolhida: 'uma só' },
    { ...DECISAO, opcoes: 'docs/regras.md' },
    { ...DECISAO, opcoes: ['a', 'A'], escolhida: 'a' },
    { ...DECISAO, opcoes: ['a', ''], escolhida: 'a' },
    { ...DECISAO, opcoes: Array.from({ length: 9 }, (_, i) => `opção ${i}`), escolhida: 'opção 0' },
    { ...DECISAO, escolhida: 'outra coisa' },
    { ...DECISAO, escolhida: 3 },
    { ...DECISAO, escolhida: 0.5 },
    { ...DECISAO, escolhida: null },
  ];
  for (const r of ruins) expect(lerDecisaoRegistrada(typeof r === 'string' ? r : JSON.stringify(r)), JSON.stringify(r)).toBeNull();
});

test('o artefato registrado pede um arquivo de extensão conhecida e sem caractere de controle', () => {
  expect(lerArtefatoRegistrado('{"arquivo": " docs/tela.html ", "titulo": "Tela  de\\nagendamento"}')).toEqual({ arquivo: 'docs/tela.html', titulo: 'Tela de agendamento' });
  expect(lerArtefatoRegistrado('{"arquivo": "captura.PNG"}')).toEqual({ arquivo: 'captura.PNG', titulo: null });
  for (const arquivo of ['.env', 'segredo.json', 'script.sh', 'sem-extensao', '.html', 'a\\nb.html', '']) expect(lerArtefatoRegistrado(JSON.stringify({ arquivo: arquivo.replace('\\n', '\n') })), arquivo).toBeNull();
  expect(lerArtefatoRegistrado('{"arquivo": 3}')).toBeNull();
});

test('os registros saem só dos blocos decisao e artefato que fecham', () => {
  const txt = ['Guardei o mapa.', '', bloco('decisao', DECISAO), '', 'E a tela:', bloco('artefato', { arquivo: 'docs/tela.html', titulo: 'Tela' }), '', 'Fim.'].join('\n');
  expect(registrosDoTexto(txt)).toEqual({ decisoes: [expect.objectContaining({ titulo: DECISAO.titulo, escolhida: 0 })], artefatos: [{ arquivo: 'docs/tela.html', titulo: 'Tela' }] });
  // Texto livre que fala em decisão não é registro, nem o JSON solto, nem o bloco de outra língua.
  expect(registrosDoTexto('Decidi guardar em docs/. A decisao foi minha.')).toBeNull();
  expect(registrosDoTexto(JSON.stringify(DECISAO))).toBeNull();
  expect(registrosDoTexto(bloco('json', DECISAO))).toBeNull();
  // Bloco que não fechou (mensagem pela metade) e bloco inválido ficam de fora.
  expect(registrosDoTexto(`\`\`\`decisao\n${JSON.stringify(DECISAO)}`)).toBeNull();
  expect(registrosDoTexto(bloco('decisao', '{"titulo": "x"}'))).toBeNull();
});

test('o exemplo do formato dentro de outro bloco de código não é registro', () => {
  const txt = ['O formato é este:', '````md', bloco('decisao', DECISAO), '````'].join('\n');
  expect(registrosDoTexto(txt)).toBeNull();
});

test('uma mensagem não registra mais do que o teto', () => {
  const muitos = Array.from({ length: 20 }, (_, i) => bloco('decisao', { ...DECISAO, titulo: `Decisão ${i}` })).join('\n\n');
  expect(registrosDoTexto(muitos)?.decisoes).toHaveLength(12);
});

test('o tipo do artefato sai da extensão, e só das da lista', () => {
  expect(tipoDoArtefato('a/b/tela.HTML')).toBe('html');
  expect(tipoDoArtefato('x.svg')).toBe('svg');
  expect(tipoDoArtefato('x.jpeg')).toBe('imagem');
  expect(tipoDoArtefato('LEIA.md')).toBe('markdown');
  expect(tipoDoArtefato('x.pdf')).toBe('pdf');
  for (const n of ['x.js', 'x.html.txt', '.env', 'x', 'x.', '.gitignore', 'pasta.html/arquivo']) expect(tipoDoArtefato(n), n).toBeNull();
});

test('a instrução das sessões traz os dois formatos, e os exemplos dela são registros válidos', () => {
  const r = registrosDoTexto(INSTRUCAO_DE_REGISTRO);
  expect(r?.decisoes).toHaveLength(1);
  expect(r?.artefatos).toHaveLength(1);
  // A instrução vai em toda sessão: continua curta, também com a pergunta registrada (`perguntaRegistrada.test.ts`).
  expect(INSTRUCAO_DE_REGISTRO.length).toBeLessThan(3200);
});

test('semRegistros: tira os blocos de registro, também o que não fechou, e deixa o resto do texto', () => {
  expect(semRegistros('Montei a tela:\n\n```artefato\n{"arquivo":"docs/tela.html"}\n```\n\nVeja lá.')).toBe('Montei a tela:\n\n\nVeja lá.');
  expect(semRegistros('Escolhi assim.\n```decisao\n{"titulo":"X"')).toBe('Escolhi assim.');
  expect(semRegistros('```decisao\n{}\n```')).toBe('');
  // O exemplo do formato dentro de outro bloco de código é texto da resposta.
  const exemplo = 'O formato:\n````\n```decisao\n{}\n```\n````';
  expect(semRegistros(exemplo)).toBe(exemplo);
});
