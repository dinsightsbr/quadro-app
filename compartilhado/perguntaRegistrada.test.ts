// A pergunta que a sessão registra: o formato do bloco `pergunta`, quando ela está aberta, a resposta da pessoa pelos
// botões e o motivo que vai ao cartão.

import { expect, test } from 'vitest';
import {
  aplicarRegistros,
  INSTRUCAO_DE_REGISTRO,
  LEMBRETE_DE_REGISTRO,
  lerPerguntaRegistrada,
  MAX_PERGUNTAS_ABERTAS,
  opcaoRespondida,
  registrosDoTexto,
  respostaDaPergunta,
  type PerguntaAberta,
} from './abasDaConversa.ts';
import { ehPerguntaRegistrada, linhaDoMotivo, motivoDaPerguntaRegistrada, perguntaDoFim } from './precisa.ts';

const PERGUNTA = { titulo: 'Onde mostrar o aviso', opcoes: ['No Quadro', 'No iSessions', 'Os dois'], padrao: 'No Quadro', porque: 'É onde você já olha os cartões.' };
const bloco = (lingua: string, o: unknown) => `\`\`\`${lingua}\n${typeof o === 'string' ? o : JSON.stringify(o)}\n\`\`\``;
const aberta = (titulo: string, em = '2026-12-10T09:00:00.000Z'): PerguntaAberta => ({ titulo, opcoes: ['A', 'B'], padrao: null, porque: null, em });

test('a pergunta registrada sai com o padrão como índice; o padrão é opcional', () => {
  expect(lerPerguntaRegistrada(JSON.stringify(PERGUNTA))).toEqual({ titulo: PERGUNTA.titulo, opcoes: PERGUNTA.opcoes, padrao: 0, porque: PERGUNTA.porque });
  expect(lerPerguntaRegistrada(JSON.stringify({ ...PERGUNTA, padrao: 2, porque: undefined }))).toMatchObject({ padrao: 2, porque: null });
  expect(lerPerguntaRegistrada(JSON.stringify({ titulo: 'Aplico a migração?', opcoes: ['Aplicar agora', 'Não aplicar'] }))).toMatchObject({ padrao: null });
  // O padrão que não é uma das opções não derruba a pergunta: ela só fica sem recomendada.
  expect(lerPerguntaRegistrada(JSON.stringify({ ...PERGUNTA, padrao: 'Em lugar nenhum' }))).toMatchObject({ titulo: PERGUNTA.titulo, padrao: null });
  expect(lerPerguntaRegistrada(JSON.stringify({ ...PERGUNTA, padrao: 9 }))).toMatchObject({ padrao: null });
});

test('pergunta fora do formato não vira nada', () => {
  for (const ruim of ['não é json', '[]', '{"titulo": "x"}', JSON.stringify({ ...PERGUNTA, opcoes: ['Só uma'] }), JSON.stringify({ ...PERGUNTA, opcoes: ['A', 'a'] }), JSON.stringify({ ...PERGUNTA, titulo: '  ' }), JSON.stringify({ ...PERGUNTA, opcoes: Array.from({ length: 9 }, (_, i) => `op ${i}`) })]) {
    expect(lerPerguntaRegistrada(ruim), ruim).toBeNull();
  }
});

test('os registros da mensagem trazem as perguntas dos blocos que fecham; sem pergunta, o campo não vem', () => {
  const txt = `Olhei os dois lugares. Só começo com o seu ok.\n\n${bloco('pergunta', PERGUNTA)}`;
  expect(registrosDoTexto(txt)).toEqual({ decisoes: [], artefatos: [], perguntas: [expect.objectContaining({ titulo: PERGUNTA.titulo, padrao: 0 })] });
  expect(registrosDoTexto(bloco('decisao', { titulo: 'x', opcoes: ['a', 'b'], escolhida: 'a' }))).toEqual({ decisoes: [expect.anything()], artefatos: [] });
  // Nada é adivinhado: a pergunta só em texto, o bloco que não fechou e o exemplo dentro de outro bloco não registram.
  expect(registrosDoTexto('Preciso que você decida onde: 1. No Quadro 2. No iSessions 3. Os dois. Só começo com o seu ok.')).toBeNull();
  expect(registrosDoTexto(`\`\`\`pergunta\n${JSON.stringify(PERGUNTA)}`)).toBeNull();
  expect(registrosDoTexto(`\`\`\`\`markdown\n${bloco('pergunta', PERGUNTA)}\n\`\`\`\``)).toBeNull();
  expect(registrosDoTexto(bloco('pergunta', '{"titulo": "sem opções"}'))).toBeNull();
  // A mesma pergunta duas vezes na mensagem: vale a última.
  expect(registrosDoTexto(`${bloco('pergunta', PERGUNTA)}\n\n${bloco('pergunta', { ...PERGUNTA, padrao: 'Os dois' })}`)?.perguntas).toEqual([expect.objectContaining({ padrao: 2 })]);
});

test('a pergunta fica aberta até a decisão de mesmo título; a de mesmo título troca a anterior', () => {
  const em = '2026-12-10T10:00:00.000Z';
  const uma = aplicarRegistros([], registrosDoTexto(bloco('pergunta', PERGUNTA)), em);
  expect(uma).toEqual([{ titulo: PERGUNTA.titulo, opcoes: PERGUNTA.opcoes, padrao: 0, porque: PERGUNTA.porque, em }]);
  // Mensagem sem registro, ou com registro de outra coisa: a mesma lista, sem cópia.
  expect(aplicarRegistros(uma, null, em)).toBe(uma);
  expect(aplicarRegistros(uma, registrosDoTexto(bloco('decisao', { titulo: 'Outra coisa', opcoes: ['a', 'b'], escolhida: 'a' })), em)).toBe(uma);
  // A decisão de mesmo título (sem contar caixa nem espaços) fecha a pergunta.
  expect(aplicarRegistros(uma, registrosDoTexto(bloco('decisao', { titulo: 'onde  mostrar o AVISO', opcoes: ['No Quadro', 'Os dois'], escolhida: 'No Quadro', por: 'dono' })), em)).toEqual([]);
  // Feita de novo, troca a anterior (e a hora).
  const depois = aplicarRegistros(uma, registrosDoTexto(bloco('pergunta', { ...PERGUNTA, padrao: 'Os dois' })), '2026-12-10T11:00:00.000Z');
  expect(depois).toEqual([expect.objectContaining({ padrao: 2, em: '2026-12-10T11:00:00.000Z' })]);
  // No máximo um punhado de perguntas abertas: as mais antigas saem.
  const muitas = ['a', 'b', 'c', 'd', 'e', 'f'].reduce<readonly PerguntaAberta[]>((l, t) => aplicarRegistros(l, { decisoes: [], artefatos: [], perguntas: [{ titulo: t, opcoes: ['x', 'y'], padrao: null, porque: null }] }, em), []);
  expect(muitas.map((p) => p.titulo)).toEqual(['c', 'd', 'e', 'f']);
  expect(muitas).toHaveLength(MAX_PERGUNTAS_ABERTAS);
});

test('a resposta pelos botões é "<título> → <opção>", e é assim que a escolha é lida de volta', () => {
  const p = { titulo: PERGUNTA.titulo, opcoes: PERGUNTA.opcoes };
  expect(respostaDaPergunta(p.titulo, 'Os dois')).toBe('Onde mostrar o aviso → Os dois');
  expect(opcaoRespondida(p, respostaDaPergunta(p.titulo, 'Os dois'), true)).toBe(2);
  // Várias perguntas respondidas numa mensagem: uma linha para cada.
  expect(opcaoRespondida(p, 'Outra pergunta → Sim\nonde mostrar o aviso → no isessions', false)).toBe(1);
  // A única pergunta aberta respondida só com o texto de uma opção.
  expect(opcaoRespondida(p, 'no quadro', true)).toBe(0);
  expect(opcaoRespondida(p, 'no quadro', false)).toBeNull();
  // Outra coisa: não é uma das opções.
  expect(opcaoRespondida(p, 'Nenhum dos dois, deixa para depois.', true)).toBeNull();
  expect(opcaoRespondida(p, 'Onde mostrar o aviso → Em outro lugar', true)).toBeNull();
});

test('o motivo da pergunta registrada leva o título, as opções e a recomendada; a linha diz "decisão"', () => {
  const m = motivoDaPerguntaRegistrada({ titulo: PERGUNTA.titulo, opcoes: PERGUNTA.opcoes, padrao: 0, porque: PERGUNTA.porque, em: '2026-12-10T10:00:00.000Z' });
  expect(m).toEqual({ tipo: 'pergunta', texto: PERGUNTA.titulo, desde: '2026-12-10T10:00:00.000Z', padrao: 'No Quadro', opcoes: PERGUNTA.opcoes, porque: PERGUNTA.porque });
  expect(ehPerguntaRegistrada(m)).toBe(true);
  expect(linhaDoMotivo(m)).toBe('Precisa de você: decisão · Onde mostrar o aviso');
  expect(motivoDaPerguntaRegistrada({ ...aberta('Aplico?'), padrao: null })).toMatchObject({ padrao: null });
  // A pergunta lida do fim do texto não é registrada, e a linha dela não muda.
  const emTexto = { tipo: 'pergunta' as const, texto: 'Sigo com a A?', desde: null };
  expect(ehPerguntaRegistrada(emTexto)).toBe(false);
  expect(ehPerguntaRegistrada({ ...emTexto, opcoes: ['só uma'] })).toBe(false);
  expect(linhaDoMotivo(emTexto)).toBe('Precisa de você: Sigo com a A?');
});

test('o texto que termina em "só começo com o seu ok" não é pergunta para a regra do texto', () => {
  // É por isso que a pergunta precisa do registro: a regra do fim do texto só vê o "?" no fim.
  expect(perguntaDoFim('Preciso que você decida onde:\n1. No Quadro\n2. No iSessions\n3. Os dois\n\nA minha recomendação é a 1. Só começo com o seu ok.')).toBeNull();
});

test('a instrução das sessões traz os três formatos, e os exemplos dela são registros válidos', () => {
  const r = registrosDoTexto(INSTRUCAO_DE_REGISTRO);
  expect(r?.decisoes).toHaveLength(1);
  expect(r?.artefatos).toHaveLength(1);
  expect(r?.perguntas).toEqual([expect.objectContaining({ padrao: 0 })]);
  expect(INSTRUCAO_DE_REGISTRO).toContain('não pergunte só em texto');
  expect(INSTRUCAO_DE_REGISTRO.length).toBeLessThan(3200);
});

test('o lembrete para a sessão que já existia é a instrução inteira, como nota do Quadro, e termina antes da mensagem da pessoa', () => {
  expect(LEMBRETE_DE_REGISTRO.startsWith('<system-reminder>\n')).toBe(true);
  expect(LEMBRETE_DE_REGISTRO.endsWith('</system-reminder>\n\n')).toBe(true);
  expect(LEMBRETE_DE_REGISTRO).toContain(INSTRUCAO_DE_REGISTRO);
  expect(LEMBRETE_DE_REGISTRO).toContain('e não da pessoa');
  // Um lembrete só: o texto da instrução não fecha a marca no meio.
  expect(LEMBRETE_DE_REGISTRO.match(/<\/system-reminder>/g)).toHaveLength(1);
});
