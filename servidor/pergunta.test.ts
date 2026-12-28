// A pergunta registrada, sem aplicação: o que o resumo da transcrição guarda, o estado e o motivo do cartão (sessão de
// fora com processo, sessão do Quadro parada, sessão viva) e a passagem para "Você decidiu" na aba Decisões.
// Transcrições sintéticas.

import { expect, test } from 'vitest';
import type { EventoFio, Quadro } from '../compartilhado/tipos.ts';
import { linhasDe, sessaoSintetica, UUID_A } from '../testes/apoio.ts';
import { decisoesDosMarcos, extrator, type Marco } from './abas/montar.ts';
import { pendenciasDoQuadro } from './avisos.ts';
import { registrosDe } from './fio.ts';
import { estadoDoCartao, montarQuadro, type EntradaQuadro } from './quadro.ts';
import type { RepoInfo } from './repositorio.ts';
import { aplicarLinha, novoResumo, type ResumoSessao } from './transcricao.ts';

const AGORA = Date.parse('2026-12-10T12:00:00.000Z');
const PERGUNTA = { titulo: 'Onde mostrar o aviso', opcoes: ['No Quadro', 'No iSessions', 'Os dois'], padrao: 'No Quadro', porque: 'É onde você já olha os cartões.' };
const bloco = (lingua: string, o: unknown) => `\`\`\`${lingua}\n${JSON.stringify(o)}\n\`\`\``;
const TEXTO = `Olhei os dois lugares. A minha recomendação é a 1. Só começo com o seu ok.\n\n${bloco('pergunta', PERGUNTA)}`;
const DECISAO = { titulo: PERGUNTA.titulo, opcoes: PERGUNTA.opcoes, escolhida: 'No Quadro', porque: 'Segui a recomendada.' };

// ---------- o resumo da transcrição ----------

function resumir(itens: (object | string)[]): ResumoSessao {
  const r = novoResumo({ arquivo: `/c/app/projects/-p/${UUID_A}.jsonl`, sessionId: UUID_A, contaId: 'app', pastaProjeto: '-p' });
  for (const l of linhasDe(itens)) aplicarLinha(r, l);
  return r;
}

test('o resumo guarda a pergunta registrada, que não depende de ser a última coisa do turno', () => {
  const s = sessaoSintetica();
  const r = resumir([s.usuario('veja onde cabe o aviso'), s.assistente({ texto: TEXTO }), s.assistente({ texto: 'Aguardo a sua escolha.' })]);
  expect(r.perguntas).toEqual([expect.objectContaining({ titulo: PERGUNTA.titulo, opcoes: PERGUNTA.opcoes, padrao: 0, porque: PERGUNTA.porque })]);
  expect(r.perguntas![0]!.em).toBeTruthy();
  // O texto não termina com "?": a regra do fim do texto não vê pergunta nenhuma.
  expect(r.ultimo.pergunta).toBeUndefined();
});

test('a mensagem da pessoa fecha a pergunta; a decisão de mesmo título também; a pergunta só em texto não registra', () => {
  const s = sessaoSintetica();
  expect(resumir([s.usuario('veja'), s.assistente({ texto: TEXTO }), s.usuario('Onde mostrar o aviso → No Quadro')]).perguntas).toBeUndefined();
  expect(resumir([s.usuario('veja'), s.assistente({ texto: TEXTO }), s.assistente({ texto: `Segui sozinho.\n\n${bloco('decisao', DECISAO)}` })]).perguntas).toBeUndefined();
  expect(resumir([s.usuario('veja'), s.assistente({ texto: 'Preciso que você decida onde: 1. No Quadro 2. No iSessions. Só começo com o seu ok.' })]).perguntas).toBeUndefined();
  // Resultado de ferramenta não é mensagem da pessoa: a pergunta continua aberta.
  const comAcao = resumir([s.usuario('veja'), s.assistente({ texto: TEXTO }), s.assistente({ ferramenta: { id: 't1', nome: 'TodoWrite', input: { todos: [] } } }), s.resultado('ok', { id: 't1' })]);
  expect(comAcao.perguntas).toHaveLength(1);
});

// ---------- o cartão ----------

const repoLoja: RepoInfo = { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja', topo: '/r/loja', ehWorktree: false };
const contas = [{ id: 'app', nome: 'App do Claude', sigla: 'Ap', cor: 'lima', pasta: '/c/.claude', app: true, uso: null }];
function montar(o: Partial<EntradaQuadro> & { sessoes: ResumoSessao[] }) {
  return montarQuadro({ estado: {}, contas, repoDe: () => repoLoja, processos: [], statusPr: () => undefined, agora: AGORA, filtros: { headless: false, dias: 14 }, simular: true, maquina: 'Notebook', varredura: { total: 1, lidos: 1, concluida: true }, ...o } as EntradaQuadro);
}
function sessaoComPergunta(haMs = 10 * 60_000): ResumoSessao {
  const s = sessaoSintetica({ id: UUID_A, inicio: new Date(AGORA - haMs).toISOString() });
  const r = resumir([s.usuario('veja onde cabe o aviso'), s.assistente({ texto: TEXTO })]);
  Object.assign(r, { cwd: '/r/loja', tamanho: 1000, mtimeMs: AGORA - haMs });
  return r;
}
const MOTIVO = { tipo: 'pergunta', texto: PERGUNTA.titulo, padrao: 'No Quadro', opcoes: PERGUNTA.opcoes, porque: PERGUNTA.porque };

test('sessão de fora com o processo vivo: a pergunta registrada põe o cartão em "Precisa de você", com as opções', () => {
  const r = sessaoComPergunta();
  expect(estadoDoCartao({ mtimeMs: r.mtimeMs, temProcesso: true, headless: false, ultimo: r.ultimo, perguntas: r.perguntas }, AGORA)).toBe('esperando');
  const a = montar({ sessoes: [r], processos: [{ pid: 1, sessionId: UUID_A, cwd: '/r/loja', headless: false }] }).assuntos[0]!;
  expect(a).toMatchObject({ estado: 'esperando', precisa: [MOTIVO] });
  // Sem o processo, a sessão de fora continua "parada", como antes: ninguém responde a ela pelo Quadro.
  expect(montar({ sessoes: [r] }).assuntos[0]).toMatchObject({ estado: 'parada' });
  expect(montar({ sessoes: [r] }).assuntos[0]!.precisa).toBeUndefined();
});

test('sessão do Quadro que fechou com a pergunta sem resposta continua em "Precisa de você"; respondida, volta a "parada"', () => {
  const estado = { [UUID_A]: { sdk: { cwd: '/r/loja' } } };
  const a = montar({ sessoes: [sessaoComPergunta(3 * 3_600_000)], estado }).assuntos[0]!;
  expect(a).toMatchObject({ estado: 'esperando', processo: false, precisa: [MOTIVO] });
  const s = sessaoSintetica({ id: UUID_A, inicio: new Date(AGORA - 3_600_000).toISOString() });
  const respondida = resumir([s.usuario('veja'), s.assistente({ texto: TEXTO }), s.usuario('Onde mostrar o aviso → Os dois'), s.assistente({ texto: 'Combinado.' })]);
  Object.assign(respondida, { cwd: '/r/loja', tamanho: 1000, mtimeMs: AGORA - 3_600_000 });
  const b = montar({ sessoes: [respondida], estado }).assuntos[0]!;
  expect(b.estado).toBe('parada');
  expect(b.precisa).toBeUndefined();
});

test('sessão viva do Quadro: vale o que o gerente diz, e não o resumo da transcrição (que anda atrás)', () => {
  const estado = { [UUID_A]: { sdk: { cwd: '/r/loja' } } };
  const viva = { estado: 'trabalhando' as const, aprovacoes: 0, agora: null, emTurno: true, precisa: [] };
  const a = montar({ sessoes: [sessaoComPergunta()], estado, vivas: () => viva }).assuntos[0]!;
  expect(a.estado).toBe('trabalhando');
  expect(a.precisa).toBeUndefined();
});

test('sessão viva com tarefa em segundo plano e pergunta registrada: "Precisa de você", a espera à vista e o aviso', () => {
  const estado = { [UUID_A]: { sdk: { cwd: '/r/loja' } } };
  const desde = new Date(AGORA - 5 * 60_000).toISOString();
  const viva = { estado: 'esperando' as const, aprovacoes: 0, agora: 'Esperando 1 tarefa em segundo plano: Testes da loja', emTurno: false, segundoPlano: [{ descricao: 'Testes da loja', desde }], precisa: [{ ...MOTIVO, tipo: 'pergunta' as const, desde }] };
  const q = montar({ sessoes: [sessaoComPergunta()], estado, vivas: () => viva });
  const a = q.assuntos[0]!;
  expect(a).toMatchObject({ estado: 'esperando', precisa: [MOTIVO], segundoPlano: { n: 1, descricao: 'Testes da loja', desde } });
  // As duas esperas: a da pessoa na frente, e a da tarefa (que o Claude Code acorda) continua na lista.
  expect(a.esperas!.map((e) => [e.tipo, e.alvo])).toEqual([['dono', 'sua resposta'], ['segundo-plano', '1 tarefa em segundo plano']]);
  // O aviso "assunto-esperando" sai do estado: com a pergunta, a sessão que espera a tarefa passa a avisar.
  expect(pendenciasDoQuadro(q as Quadro)).toEqual([expect.objectContaining({ tipo: 'assunto-esperando', assuntoId: UUID_A, texto: expect.stringContaining(`decisão · ${PERGUNTA.titulo}`) })]);
  // Só a tarefa, sem pergunta: continua "trabalhando", sem aviso.
  const soTarefa = montar({ sessoes: [sessaoComPergunta()], estado, vivas: () => ({ ...viva, estado: 'trabalhando' as const, precisa: [] }) });
  expect(soTarefa.assuntos[0]).toMatchObject({ estado: 'trabalhando', segundoPlano: { n: 1 } });
  expect(pendenciasDoQuadro(soTarefa as Quadro)).toEqual([]);
});

// ---------- a aba Decisões ----------

let n = 0;
const ev = (corpo: object): EventoFio => ({ id: `e${n++}`, pos: n, em: `2026-12-10T09:${String(10 + n).padStart(2, '0')}:00.000Z`, ...corpo }) as EventoFio;
const doClaude = (txt: string) => ev({ k: 'a', txt, cortado: false, ...registrosDe(txt) });
const doDono = (txt: string) => ev({ k: 'u', txt, origem: 'humano', cortado: false });
const marcosDe = (eventos: EventoFio[], o: { registradas?: boolean } = {}): Marco[] => eventos.flatMap(extrator({ doDono: (e) => e.k === 'u', ...o }));

test('respondida pelo botão, a pergunta registrada passa para "Você decidiu" com a opção marcada', () => {
  const abas = decisoesDosMarcos(marcosDe([doClaude(TEXTO), doDono('Onde mostrar o aviso → Os dois')]));
  expect(abas.doDono).toEqual([expect.objectContaining({ id: 'resposta:onde mostrar o aviso', origem: 'pergunta', titulo: PERGUNTA.titulo, opcoes: PERGUNTA.opcoes, escolhida: 2, porque: PERGUNTA.porque, mutavel: true })]);
  expect(abas.doDono[0]).not.toHaveProperty('resposta');
  expect(abas.doClaude).toEqual([]);
});

test('o Claude seguir não fecha a pergunta registrada; a resposta em texto livre fica como "você respondeu"', () => {
  const abas = decisoesDosMarcos(marcosDe([doClaude(TEXTO), doClaude('Aguardo a sua escolha.'), doDono('Nenhum dos dois por enquanto.\nVolto nisso amanhã.')]));
  expect(abas.doDono).toEqual([expect.objectContaining({ titulo: PERGUNTA.titulo, escolhida: null, resposta: 'Nenhum dos dois por enquanto. Volto nisso amanhã.' })]);
  // Só o texto de uma opção, com uma pergunta só aberta: é a opção.
  expect(decisoesDosMarcos(marcosDe([doClaude(TEXTO), doDono('no isessions')])).doDono[0]).toMatchObject({ escolhida: 1 });
  // Sem resposta ainda, nada entra no histórico (a pendente sai dos motivos do assunto).
  expect(decisoesDosMarcos(marcosDe([doClaude(TEXTO)]))).toEqual({ doClaude: [], doDono: [] });
});

test('duas perguntas respondidas numa mensagem: uma linha para cada', () => {
  const outra = { titulo: 'Aviso também por som', opcoes: ['Sim', 'Não'], padrao: 'Não' };
  const abas = decisoesDosMarcos(marcosDe([doClaude(`${TEXTO}\n\n${bloco('pergunta', outra)}`), doDono('Onde mostrar o aviso → No Quadro\nAviso também por som → Sim')]));
  expect(abas.doDono.map((d) => [d.titulo, d.escolhida])).toEqual(expect.arrayContaining([[PERGUNTA.titulo, 0], [outra.titulo, 0]]));
  expect(abas.doDono).toHaveLength(2);
});

test('a decisão de mesmo título depois da resposta é da pessoa e não repete a linha; sem resposta, é do Claude', () => {
  const comResposta = decisoesDosMarcos(marcosDe([doClaude(TEXTO), doDono('Onde mostrar o aviso → No Quadro'), doClaude(`Combinado.\n\n${bloco('decisao', DECISAO)}`)]));
  expect(comResposta.doClaude).toEqual([]);
  expect(comResposta.doDono).toEqual([expect.objectContaining({ id: 'registro:onde mostrar o aviso', origem: 'registro', escolhida: 0, porque: DECISAO.porque })]);
  // A sessão rodando sozinha seguiu a recomendada e registrou: a pergunta fecha, e a decisão é dela.
  const sozinha = decisoesDosMarcos(marcosDe([doClaude(TEXTO), doClaude(`Segui.\n\n${bloco('decisao', DECISAO)}`), doDono('ok')]));
  expect(sozinha.doClaude).toEqual([expect.objectContaining({ titulo: PERGUNTA.titulo, escolhida: 0 })]);
  expect(sozinha.doDono).toEqual([]);
});

test('a pergunta que a transcrição deixou aberta é fechada pela mensagem da pessoa ao vivo', () => {
  const daTranscricao = marcosDe([doClaude(TEXTO)]);
  const aoVivo = marcosDe([doDono('Onde mostrar o aviso → No iSessions')], { registradas: true });
  expect(decisoesDosMarcos([...daTranscricao, ...aoVivo]).doDono).toEqual([expect.objectContaining({ escolhida: 1 })]);
  // Sem pergunta aberta antes, a mensagem da pessoa não vira nada.
  expect(decisoesDosMarcos(marcosDe([doDono('bom dia')], { registradas: true }))).toEqual({ doClaude: [], doDono: [] });
});
