// A pergunta registrada com tarefa em segundo plano viva. A sessão registra o bloco `pergunta` no fim do turno enquanto
// espera uma tarefa: a pergunta é um pedido explícito à pessoa, e o cartão mostra os botões da resposta, em vez de ficar em
// "Esperando 1 tarefa em segundo plano". Sessão de mentira (`sdkFalso`).

import { expect, test } from 'vitest';
import { UUID_A } from '../../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso, tarefaComecou, tarefaTerminou } from '../../testes/sdkFalso.ts';
import { GerenteSessoes, type Abertura, type AvisoSessao } from './gerente.ts';

const passo = (ms = 0) => new Promise((ok) => setTimeout(ok, ms));
const PERGUNTA = { titulo: 'Mergeio os dois PRs', opcoes: ['Mergear os dois', 'Só o do frete', 'Esperar'], padrao: 'Mergear os dois', porque: 'Os dois passaram no CI.' };
const bloco = (lingua: string, o: unknown) => `\`\`\`${lingua}\n${JSON.stringify(o)}\n\`\`\``;
const TEXTO = `Os testes seguem rodando. Enquanto isso, preciso de uma decisão sua.\n\n${bloco('pergunta', PERGUNTA)}`;
const MOTIVO = { tipo: 'pergunta', texto: PERGUNTA.titulo, padrao: 'Mergear os dois', opcoes: PERGUNTA.opcoes, porque: PERGUNTA.porque };
const DESCRICAO = 'Testes da loja e do painel';

function montar() {
  const sdk = sdkFalso();
  const avisos: AvisoSessao[] = [];
  const gerente = new GerenteSessoes({ abrir: sdk.abrir, env: { PATH: '/usr/bin' }, agora: () => Date.now(), ociosaMs: 0, avisar: (a) => avisos.push(a) });
  const base: Abertura = { assuntoId: UUID_A, pastaConta: '/contas/a', cwd: '/r/loja', modo: 'default', tipo: 'nova' };
  gerente.abrir(base);
  return { sdk, avisos, gerente };
}

/** Um turno que lança a tarefa em segundo plano, pergunta com o bloco e termina. */
async function turnoQuePergunta(m: ReturnType<typeof montar>, o: { comTarefa: boolean; texto?: string }) {
  m.gerente.enviar(UUID_A, 'rode os testes em segundo plano e me avise');
  const c = m.sdk.consultas[0]!;
  c.emitir(inicio());
  if (o.comTarefa) c.emitir(tarefaComecou('b1', DESCRICAO));
  c.emitir(assistente([{ type: 'text', text: o.texto ?? TEXTO }]));
  await passo();
  return c;
}

test('pergunta registrada com tarefa em segundo plano viva: "Precisa de você", com as opções, e a espera continua à vista', async () => {
  const m = montar();
  const c = await turnoQuePergunta(m, { comTarefa: true });
  // No meio do turno, nada: a sessão ainda trabalha.
  expect(m.gerente.viva(UUID_A)).toMatchObject({ estado: 'trabalhando', emTurno: true, precisa: [] });
  c.emitir(resultado());
  await passo();
  const v = m.gerente.viva(UUID_A)!;
  expect(v).toMatchObject({ estado: 'esperando', emTurno: false, aprovacoes: 0, precisa: [MOTIVO] });
  expect(v.precisa[0]!.desde).toBeTruthy();
  // A espera da tarefa continua à vista: a lista e o texto do "agora".
  expect(v.segundoPlano).toEqual([{ id: 'b1', descricao: DESCRICAO, desde: expect.any(String) }]);
  expect(v.agora).toBe(`Esperando 1 tarefa em segundo plano: ${DESCRICAO}`);
  // O fim do turno avisou a mudança de estado (é dela que sai o aviso "assunto-esperando").
  expect(m.avisos.some((a) => a.tipo === 'estado')).toBe(true);
});

test('sem tarefa em segundo plano, como antes; e sem pergunta, a espera da tarefa continua "trabalhando"', async () => {
  const semTarefa = montar();
  (await turnoQuePergunta(semTarefa, { comTarefa: false })).emitir(resultado());
  await passo();
  expect(semTarefa.gerente.viva(UUID_A)).toMatchObject({ estado: 'esperando', precisa: [MOTIVO], segundoPlano: [] });
  const semPergunta = montar();
  (await turnoQuePergunta(semPergunta, { comTarefa: true, texto: 'Lancei; um vigia me avisa quando terminarem.' })).emitir(resultado());
  await passo();
  expect(semPergunta.gerente.viva(UUID_A)).toMatchObject({ estado: 'trabalhando', emTurno: false, precisa: [] });
});

test('a pergunta só em texto (sem o bloco) continua escondida pela espera da tarefa', async () => {
  const m = montar();
  (await turnoQuePergunta(m, { comTarefa: true, texto: 'Lancei os dois. Mergeio quando terminarem?' })).emitir(resultado());
  await passo();
  expect(m.gerente.viva(UUID_A)).toMatchObject({ estado: 'trabalhando', pergunta: null, precisa: [] });
});

test('o fim da tarefa acorda a sessão, e a pergunta continua aberta até a mensagem da pessoa', async () => {
  const m = montar();
  const c = await turnoQuePergunta(m, { comTarefa: true });
  c.emitir(resultado());
  await passo();
  // A tarefa termina: o Claude Code abre sozinho o turno do aviso. No meio dele, nada espera a pessoa.
  c.emitir(tarefaTerminou('b1', 'completed'));
  c.emitir(inicio());
  c.emitir(assistente([{ type: 'text', text: 'Os dois terminaram. Sigo esperando a sua escolha.' }]));
  await passo();
  expect(m.gerente.viva(UUID_A)).toMatchObject({ estado: 'trabalhando', emTurno: true, precisa: [] });
  c.emitir(resultado());
  await passo();
  expect(m.gerente.viva(UUID_A)).toMatchObject({ estado: 'esperando', precisa: [MOTIVO], segundoPlano: [] });
  // A resposta da pessoa (uma mensagem comum) fecha a pergunta.
  m.gerente.enviar(UUID_A, 'Mergeio os dois PRs → Esperar');
  expect(m.gerente.viva(UUID_A)).toMatchObject({ estado: 'trabalhando', precisa: [] });
  c.emitir(inicio());
  c.emitir(assistente([{ type: 'text', text: 'Combinado: espero.' }]));
  c.emitir(resultado());
  await passo();
  expect(m.gerente.viva(UUID_A)).toMatchObject({ estado: 'aguardando-mensagem', precisa: [] });
});

test('com a tarefa ainda viva, a mensagem da pessoa fecha a pergunta e a `decisao` de mesmo título também', async () => {
  const m = montar();
  const c = await turnoQuePergunta(m, { comTarefa: true });
  c.emitir(resultado());
  await passo();
  m.gerente.enviar(UUID_A, 'Mergeio os dois PRs → Só o do frete');
  c.emitir(inicio());
  c.emitir(assistente([{ type: 'text', text: 'Combinado.' }]));
  c.emitir(resultado());
  await passo();
  // Respondida: volta a esperar só a tarefa.
  expect(m.gerente.viva(UUID_A)).toMatchObject({ estado: 'trabalhando', emTurno: false, precisa: [], segundoPlano: [{ id: 'b1' }] });

  const d = montar();
  const cd = await turnoQuePergunta(d, { comTarefa: true });
  cd.emitir(assistente([{ type: 'text', text: `Segui a recomendada.\n\n${bloco('decisao', { titulo: PERGUNTA.titulo, opcoes: PERGUNTA.opcoes, escolhida: 'Mergear os dois' })}` }]));
  cd.emitir(resultado());
  await passo();
  expect(d.gerente.viva(UUID_A)).toMatchObject({ estado: 'trabalhando', emTurno: false, precisa: [] });
});

test('o cartão da conversa viva mostra a mensagem sem o bloco de registro', async () => {
  const m = montar();
  const c = await turnoQuePergunta(m, { comTarefa: false });
  c.emitir(assistente([{ type: 'text', text: `Segui a recomendada.\n\n${bloco('decisao', { titulo: PERGUNTA.titulo, opcoes: PERGUNTA.opcoes, escolhida: 'Mergear os dois' })}` }]));
  await passo();
  expect(m.gerente.viva(UUID_A)!.agora).toBe('Segui a recomendada.');
});
