import { expect, test } from 'vitest';
import type { ContaComUso, RefPr, StatusPr } from '../compartilhado/tipos.ts';
import { linhasDe, sessaoSintetica, UUID_A, UUID_B, UUID_C } from '../testes/apoio.ts';
import type { EstadoAssunto } from './estado.ts';
import type { ProcessoClaude } from './processos.ts';
import { estadoDoCartao, montarQuadro, type EntradaQuadro } from './quadro.ts';
import type { RepoInfo } from './repositorio.ts';
import { aplicarLinha, novoResumo, type ResumoSessao } from './transcricao.ts';

const AGORA = Date.parse('2026-11-25T12:00:00.000Z');
const HORA = 3_600_000;
const DIA = 24 * HORA;

const contas: ContaComUso[] = [
  { id: 'app', nome: 'App do Claude', sigla: 'Ap', cor: 'lima', pasta: '/c/.claude', app: true, uso: null },
  { id: 'c2', nome: 'Trabalho', sigla: 'Tr', cor: 'roxo', pasta: '/c/.claude-outra', app: false, uso: null },
];

type Opc = Partial<ResumoSessao> & { id: string; conta?: string; tipo?: 'interativa' | 'headless' | 'vazia'; haMs?: number };

function sessao(o: Opc): ResumoSessao {
  const { id, conta = 'app', tipo = 'interativa', haMs = HORA, ...resto } = o;
  const r = novoResumo({ arquivo: `/c/${conta}/projects/-p/${id}.jsonl`, sessionId: id, contaId: conta, pastaProjeto: '-p' });
  const em = new Date(AGORA - haMs).toISOString();
  Object.assign(r, {
    cwd: '/r/loja',
    gitBranch: 'main',
    entrypoint: 'claude-desktop',
    tamanho: 1000,
    mtimeMs: AGORA - haMs,
    primeiraData: em,
    ultimaData: em,
    primeiraMensagem: `Pedido de ${id.slice(0, 4)}`,
    mensagens: 2,
    ultimo: { tipo: 'claude', texto: 'Terminei.', em, stop: 'end_turn' },
    prompts: tipo === 'interativa' ? { humano: 1, sdk: 0, terminal: 0 } : tipo === 'headless' ? { humano: 0, sdk: 1, terminal: 0 } : { humano: 0, sdk: 0, terminal: 0 },
    ...resto,
  });
  return r;
}

const repoLoja: RepoInfo = { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja', topo: '/r/loja', ehWorktree: false };

function montar(o: Partial<EntradaQuadro> & { sessoes: ResumoSessao[] }) {
  return montarQuadro({
    estado: {},
    contas,
    repoDe: () => repoLoja,
    processos: [],
    statusPr: () => undefined,
    agora: AGORA,
    filtros: { headless: false, dias: 14 },
    simular: true,
    maquina: 'Notebook',
    varredura: { total: 1, lidos: 1, concluida: true },
    ...o,
  });
}

const refPr = (numero: number): RefPr & { em: string | null } => ({ numero, repo: 'acme/loja', url: `https://github.com/acme/loja/pull/${numero}`, em: null });
const D = '44444444-4444-4444-8444-444444444444';

test('cada sessão interativa vira um assunto com os dados da sessão', () => {
  const q = montar({ sessoes: [sessao({ id: UUID_A, tituloCustom: 'Pix parcelado', gitBranch: 'feat/pix' }), sessao({ id: UUID_B })] });
  expect(q.assuntos.map((a) => a.id).sort()).toEqual([UUID_A, UUID_B]);
  const a = q.assuntos.find((x) => x.id === UUID_A)!;
  expect(a).toMatchObject({
    sessionId: UUID_A,
    titulo: 'Pix parcelado',
    tituloEditado: false,
    objetivo: null,
    estado: 'parada',
    contaId: 'app',
    contas: ['app'],
    repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' },
    cwd: '/r/loja',
    branch: 'feat/pix',
    maquina: 'Notebook',
    pai: null,
    filhas: [],
    pos: null,
    agora: 'Terminei.',
    mensagens: 2,
    origem: 'interativa',
    prs: { total: 0, mergeados: 0 },
    antiga: false,
  });
  expect(q).toMatchObject({ simular: true, maquina: 'Notebook', dias: 14, fechados: 0, ocultos: { headless: 0, antigas: 0 } });
});

test('a mesma sessão em duas contas vira um cartão só, na conta da cópia mais nova', () => {
  const q = montar({
    sessoes: [sessao({ id: UUID_A, conta: 'app', haMs: 5 * HORA, mensagens: 4 }), sessao({ id: UUID_A, conta: 'c2', haMs: HORA, mensagens: 9 })],
  });
  expect(q.assuntos).toHaveLength(1);
  expect(q.assuntos[0]).toMatchObject({ contaId: 'c2', mensagens: 9 });
  expect(q.assuntos[0]!.contas.sort()).toEqual(['app', 'c2']);
});

test('contaAtual do estado só desempata cópias iguais: a cópia mais nova em outra conta vale mais', () => {
  // Logo depois de "Continuar em outra conta" as duas cópias são iguais: vale a conta registrada na troca.
  const iguais = [sessao({ id: UUID_A, conta: 'app', haMs: HORA }), sessao({ id: UUID_A, conta: 'c2', haMs: HORA })];
  expect(montar({ sessoes: iguais, estado: { [UUID_A]: { contaAtual: 'c2' } } }).assuntos[0]!.contaId).toBe('c2');
  expect(montar({ sessoes: iguais }).assuntos[0]!.contaId).toBe('app');
  // A cópia guarda a data só até o milissegundo: diferença menor que isso não diz qual é a mais nova.
  const quaseIguais = [sessao({ id: UUID_A, conta: 'app', mtimeMs: AGORA - HORA + 0.6 }), sessao({ id: UUID_A, conta: 'c2', mtimeMs: AGORA - HORA })];
  expect(montar({ sessoes: quaseIguais, estado: { [UUID_A]: { contaAtual: 'c2' } } }).assuntos[0]!.contaId).toBe('c2');
  // A sessão foi retomada à mão na conta de origem: a cópia de lá é a mais nova, e é ela (e a conta dela) que o quadro mostra.
  const retomada = [sessao({ id: UUID_A, conta: 'app', haMs: HORA, mensagens: 9 }), sessao({ id: UUID_A, conta: 'c2', haMs: 5 * HORA })];
  expect(montar({ sessoes: retomada, estado: { [UUID_A]: { contaAtual: 'c2' } } }).assuntos[0]).toMatchObject({ contaId: 'app', mensagens: 9 });
  expect(montar({ sessoes: retomada, estado: { [UUID_A]: { contaAtual: 'conta-que-nao-tem-copia' } } }).assuntos[0]!.contaId).toBe('app');
});

test('com processo vivo, pedido sem resposta ou ação sem fim de vez é "trabalhando", mesmo sem gravação recente', () => {
  const ha10min = { mtimeMs: AGORA - 10 * 60_000, temProcesso: true, headless: false };
  expect(estadoDoCartao({ ...ha10min, ultimo: { tipo: 'acao', stop: 'tool_use' } }, AGORA)).toBe('trabalhando'); // suíte de testes longa
  expect(estadoDoCartao({ ...ha10min, ultimo: { tipo: 'usuario', stop: null } }, AGORA)).toBe('trabalhando'); // pedido ainda sem resposta
  expect(estadoDoCartao({ ...ha10min, ultimo: { tipo: 'claude', stop: 'end_turn' } }, AGORA)).toBe('aguardando-mensagem'); // terminou a vez, sem pergunta
  expect(estadoDoCartao({ ...ha10min, ultimo: { tipo: 'claude', stop: 'end_turn', pergunta: { texto: 'Sigo?' } } }, AGORA)).toBe('esperando'); // terminou perguntando
  expect(estadoDoCartao({ ...ha10min, ultimo: { tipo: 'acao', stop: 'interrompido' } }, AGORA)).toBe('aguardando-mensagem'); // a pessoa interrompeu
  expect(estadoDoCartao({ ...ha10min, temProcesso: false, ultimo: { tipo: 'acao', stop: 'tool_use' } }, AGORA)).toBe('parada');
  // Uma hora sem gravar nada: o mais provável é que esteja esperando a pessoa (uma permissão, por exemplo).
  expect(estadoDoCartao({ mtimeMs: AGORA - 61 * 60_000, temProcesso: true, headless: false, ultimo: { tipo: 'acao', stop: 'tool_use' } }, AGORA)).toBe('esperando');
  // No quadro: sessão com processo e uma ação em andamento há 10 minutos aparece trabalhando.
  const emAcao = sessao({ id: UUID_A, haMs: 10 * 60_000, ultimo: { tipo: 'acao', texto: 'Bash: npm test', em: null, stop: 'tool_use' } });
  const q = montar({ sessoes: [emAcao], processos: [{ pid: 1, sessionId: UUID_A, cwd: '/r/loja', headless: false }] });
  expect(q.assuntos[0]).toMatchObject({ estado: 'trabalhando', processo: true });
});

test('pedido interrompido pela pessoa fecha a vez: com processo vivo, o cartão fica "aguardando sua mensagem"', () => {
  const s = sessaoSintetica();
  const r = novoResumo({ arquivo: `/c/app/projects/-p/${s.id}.jsonl`, sessionId: s.id, contaId: 'app', pastaProjeto: '-p' });
  const linhas = [
    s.usuario('rode a suíte'),
    s.assistente({ ferramenta: { nome: 'Bash', input: { command: 'npm test' } } }),
    s.usuario('[Request interrupted by user for tool use]', { origem: 'terminal', blocos: true }),
  ];
  for (const l of linhasDe(linhas)) aplicarLinha(r, l);
  expect(r.ultimo).toMatchObject({ tipo: 'acao', stop: 'interrompido' });
  expect(r.prompts).toEqual({ humano: 1, sdk: 0, terminal: 0 }); // a interrupção não é um pedido
  expect(estadoDoCartao({ mtimeMs: AGORA - 10 * 60_000, temProcesso: true, headless: false, ultimo: r.ultimo }, AGORA)).toBe('aguardando-mensagem');
});

test('sessão de terminal: o turno que termina perguntando é "Precisa de você" com a pergunta; o que só acabou, não', () => {
  const s = sessaoSintetica();
  const r = novoResumo({ arquivo: `/c/app/projects/-p/${s.id}.jsonl`, sessionId: s.id, contaId: 'app', pastaProjeto: '-p' });
  for (const l of linhasDe([s.usuario('migre'), s.assistente({ texto: 'Migrei na loja de teste. Aplico em produção também?' })])) aplicarLinha(r, l);
  expect(r.ultimo.pergunta).toEqual({ texto: 'Aplico em produção também?' });
  const proc = [{ pid: 1, sessionId: UUID_A, cwd: '/r/loja', headless: false }];
  const pergunta = sessao({ id: UUID_A, haMs: 10 * 60_000, ultimo: { tipo: 'claude', texto: 'x', em: null, stop: 'end_turn', pergunta: { texto: 'Aplico em produção também?' } } });
  expect(montar({ sessoes: [pergunta], processos: proc }).assuntos[0]).toMatchObject({ estado: 'esperando', precisa: [{ tipo: 'pergunta', texto: 'Aplico em produção também?' }] });
  const semPergunta = sessao({ id: UUID_A, haMs: 10 * 60_000, ultimo: { tipo: 'claude', texto: 'Turno concluído.', em: null, stop: 'end_turn' } });
  const a = montar({ sessoes: [semPergunta], processos: proc }).assuntos[0]!;
  expect(a.estado).toBe('aguardando-mensagem');
  expect(a.precisa).toBeUndefined();
  // A vez aberta há mais de 1 h: o mais provável é um pedido no terminal, e o cartão diz que não tem certeza.
  const presa = sessao({ id: UUID_A, haMs: 61 * 60_000, ultimo: { tipo: 'acao', texto: 'Bash: git push', em: null, stop: 'tool_use' } });
  expect(montar({ sessoes: [presa], processos: proc }).assuntos[0]).toMatchObject({ estado: 'esperando', precisa: [{ tipo: 'permissao', texto: 'responder no terminal (parado há mais de 1 h em Bash: git push; talvez um pedido de permissão)' }] });
});

test('sessão do Quadro: o motivo vem da sessão viva', () => {
  const D = '44444444-4444-4444-8444-444444444444';
  const estado = { [D]: { sdk: { cwd: '/r/loja' }, issue: { repo: 'acme/loja', numero: 7 } } };
  const viva = { estado: 'esperando' as const, aprovacoes: 1, agora: null, precisa: [{ tipo: 'permissao' as const, texto: 'aprovar 1 comando: Bash · ls', desde: null }] };
  expect(montar({ sessoes: [sessao({ id: D })], estado, vivas: () => viva }).assuntos[0]).toMatchObject({ estado: 'esperando', precisa: [{ tipo: 'permissao', texto: 'aprovar 1 comando: Bash · ls' }] });
  const livre = { estado: 'aguardando-mensagem' as const, aprovacoes: 0, agora: null, precisa: [] };
  expect(montar({ sessoes: [sessao({ id: D })], estado, vivas: () => livre }).assuntos[0]!.estado).toBe('aguardando-mensagem');
});

test('headless somem por padrão e são contadas; vazias somem sem contar', () => {
  const q = montar({
    sessoes: [sessao({ id: UUID_A }), sessao({ id: UUID_B, tipo: 'headless' }), sessao({ id: UUID_C, tipo: 'headless', conta: 'c2' }), sessao({ id: D, tipo: 'vazia' })],
  });
  expect(q.assuntos.map((a) => a.id)).toEqual([UUID_A]);
  expect(q.ocultos.headless).toBe(2);
});

test('o filtro headless mostra as sessões sem tela, mas não as vazias', () => {
  const q = montar({
    sessoes: [sessao({ id: UUID_A }), sessao({ id: UUID_B, tipo: 'headless' }), sessao({ id: D, tipo: 'vazia' })],
    filtros: { headless: true, dias: 14 },
  });
  expect(q.assuntos.map((a) => [a.id, a.origem]).sort()).toEqual([
    [UUID_A, 'interativa'],
    [UUID_B, 'headless'],
  ]);
  expect(q.ocultos.headless).toBe(0);
});

test('sessão antiga some e é contada; com dias nulo aparecem todas', () => {
  const sessoes = [sessao({ id: UUID_A }), sessao({ id: UUID_B, haMs: 15 * DIA })];
  const q = montar({ sessoes });
  expect(q.assuntos.map((a) => a.id)).toEqual([UUID_A]);
  expect(q.ocultos.antigas).toBe(1);
  const todas = montar({ sessoes, filtros: { headless: false, dias: null } });
  expect(todas.assuntos).toHaveLength(2);
  expect(todas.dias).toBeNull();
  expect(todas.assuntos.find((a) => a.id === UUID_B)!.antiga).toBe(false);
});

test('a idade vem da última mensagem, não da data do arquivo', () => {
  const tocadaPorBackup = sessao({ id: UUID_A, haMs: HORA, ultimaData: new Date(AGORA - 40 * DIA).toISOString() });
  expect(montar({ sessoes: [tocadaPorBackup] }).assuntos).toHaveLength(0);
});

test('sessão antiga continua à vista se a pessoa tocou nela ou se há processo', () => {
  const velha = (id: string) => sessao({ id, haMs: 30 * DIA });
  const sessoes = [velha(UUID_A), velha(UUID_B), velha(UUID_C), velha(D)];
  const q = montar({
    sessoes,
    estado: { [UUID_A]: { objetivo: 'Fechar o Pix', objetivoEm: '2026-11-01T00:00:00.000Z' }, [UUID_B]: { pos: { x: 1, y: 2 } } },
    processos: [{ pid: 9, sessionId: UUID_C, cwd: '/outro', headless: false }],
  });
  expect(q.assuntos.map((a) => a.id).sort()).toEqual([UUID_A, UUID_B, UUID_C]);
  expect(q.assuntos.find((a) => a.id === UUID_A)!.antiga).toBe(true);
  expect(q.ocultos.antigas).toBe(1);
});

test('sessão sem tela ligada como filha continua à vista, e o pai lista a filha', () => {
  const q = montar({
    sessoes: [sessao({ id: UUID_A }), sessao({ id: UUID_B, tipo: 'headless', haMs: 20 * DIA })],
    estado: { [UUID_B]: { pai: UUID_A } },
  });
  expect(q.assuntos.map((a) => a.id).sort()).toEqual([UUID_A, UUID_B]);
  expect(q.assuntos.find((a) => a.id === UUID_A)!.filhas).toEqual([UUID_B]);
  expect(q.assuntos.find((a) => a.id === UUID_B)!.pai).toBe(UUID_A);
  expect(q.ocultos.headless).toBe(0);
});

test('pai antigo continua à vista enquanto tem filha', () => {
  const q = montar({
    sessoes: [sessao({ id: UUID_A, haMs: 60 * DIA }), sessao({ id: UUID_B })],
    estado: { [UUID_B]: { pai: UUID_A } },
  });
  expect(q.assuntos.map((a) => a.id).sort()).toEqual([UUID_A, UUID_B]);
});

test('estadoDoCartao', () => {
  expect(estadoDoCartao({ mtimeMs: AGORA - 121_000, temProcesso: true, headless: false }, AGORA)).toBe('aguardando-mensagem');
  expect(estadoDoCartao({ mtimeMs: AGORA - 121_000, temProcesso: false, headless: false }, AGORA)).toBe('parada');
});

test('"trabalhando" só com prova de atividade: turno aberto com processo vivo, ou a transcrição andando no meio do turno', () => {
  const aberta = { tipo: 'acao' as const, stop: 'tool_use' };
  const fechada = { tipo: 'claude' as const, stop: 'end_turn' };
  // Transcrição gravada há 1 min, mas o turno já fechou e não há processo: acabou, não trabalha.
  expect(estadoDoCartao({ mtimeMs: AGORA - 60_000, temProcesso: false, headless: false, ultimo: fechada }, AGORA)).toBe('parada');
  // Sem saber o último evento e sem processo: parada (antes: "trabalhando" só pela data do arquivo).
  expect(estadoDoCartao({ mtimeMs: AGORA - 60_000, temProcesso: false, headless: false }, AGORA)).toBe('parada');
  // Com o turno aberto e a transcrição andando agora, vale mesmo sem o processo à vista (o ps pode não ter respondido).
  expect(estadoDoCartao({ mtimeMs: AGORA - 60_000, temProcesso: false, headless: false, ultimo: aberta }, AGORA)).toBe('trabalhando');
  // Com processo e o turno fechado há 1 min: o turno acabou, nada trabalha.
  expect(estadoDoCartao({ mtimeMs: AGORA - 60_000, temProcesso: true, headless: false, ultimo: fechada }, AGORA)).toBe('aguardando-mensagem');
  // A sessão sem tela (`claude -p`) com processo vivo segue as mesmas regras: turno aberto trabalha; parado há 10 h, não.
  expect(estadoDoCartao({ mtimeMs: AGORA - 5 * 60_000, temProcesso: true, headless: true, ultimo: aberta }, AGORA)).toBe('trabalhando');
  expect(estadoDoCartao({ mtimeMs: AGORA - 10 * HORA, temProcesso: true, headless: true }, AGORA)).toBe('aguardando-mensagem');
  expect(estadoDoCartao({ mtimeMs: AGORA - 10 * HORA, temProcesso: true, headless: true, ultimo: aberta }, AGORA)).toBe('esperando');
});

test('a sessão sem tela parada há mais de 1 h com o processo vivo pede que a pessoa confira, sem falar em terminal', () => {
  const s = sessao({ id: UUID_A, tipo: 'headless', haMs: 2 * HORA, ultimo: { tipo: 'acao', texto: 'Bash: npm test', em: null, stop: 'tool_use' } });
  const q = montar({ sessoes: [s], processos: [{ pid: 1, sessionId: UUID_A, cwd: '/r/loja', headless: true }], filtros: { headless: true, dias: null } });
  const a = q.assuntos.find((x) => x.id === UUID_A)!;
  expect(a.estado).toBe('esperando');
  expect(a.precisa?.[0]?.texto).toMatch(/^conferir a sessão sem tela/);
  expect(a.precisa?.[0]?.texto).not.toMatch(/terminal/);
});

test('processo por id explícito ou pela pasta da sessão mais recente daquela pasta', () => {
  const sessoes = [
    sessao({ id: UUID_A, cwd: '/r/loja', haMs: 2 * HORA }),
    sessao({ id: UUID_B, cwd: '/r/loja', haMs: HORA }),
    sessao({ id: UUID_C, cwd: '/r/site', haMs: 3 * HORA }),
  ];
  const processos: ProcessoClaude[] = [
    { pid: 1, sessionId: null, cwd: '/r/loja', headless: false },
    { pid: 2, sessionId: UUID_C, cwd: '/qualquer', headless: false },
  ];
  const q = montar({ sessoes, processos });
  const por = Object.fromEntries(q.assuntos.map((a) => [a.id, [a.estado, a.processo]]));
  expect(por).toEqual({ [UUID_A]: ['parada', false], [UUID_B]: ['aguardando-mensagem', true], [UUID_C]: ['aguardando-mensagem', true] });
});

test('assunto fechado não aparece e é contado', () => {
  const q = montar({ sessoes: [sessao({ id: UUID_A }), sessao({ id: UUID_B })], estado: { [UUID_B]: { fechadoEm: '2026-11-24T00:00:00.000Z' } } });
  expect(q.assuntos.map((a) => a.id)).toEqual([UUID_A]);
  expect(q.fechados).toBe(1);
});

test('filha de pai fechado ou que não existe aparece como raiz', () => {
  const estado: Record<string, EstadoAssunto> = {
    [UUID_A]: { fechadoEm: '2026-11-24T00:00:00.000Z' },
    [UUID_B]: { pai: UUID_A },
    [UUID_C]: { pai: 'sessao-que-sumiu' },
  };
  const q = montar({ sessoes: [sessao({ id: UUID_A }), sessao({ id: UUID_B }), sessao({ id: UUID_C })], estado });
  expect(q.assuntos.map((a) => [a.id, a.pai]).sort()).toEqual([
    [UUID_B, null],
    [UUID_C, null],
  ]);
});

test('a raiz soma os PRs das filhas e conta os mergeados; a filha mostra só os dela', () => {
  const status = (situacao: StatusPr['situacao']) => ({ situacao }) as StatusPr;
  const q = montar({
    sessoes: [sessao({ id: UUID_A, prs: [refPr(1), refPr(2)] }), sessao({ id: UUID_B, prs: [refPr(2), refPr(3)] })],
    estado: { [UUID_B]: { pai: UUID_A } },
    statusPr: (r) => (r.numero === 1 || r.numero === 3 ? status('mergeado') : r.numero === 2 ? status('aberto') : undefined),
  });
  expect(q.assuntos.find((a) => a.id === UUID_A)!.prs).toEqual({ total: 3, mergeados: 2 });
  expect(q.assuntos.find((a) => a.id === UUID_B)!.prs).toEqual({ total: 2, mergeados: 1 });
});

test('elo assunto ↔ issue: pela branch tipo/<n>-nome, pelo Closes/Refs do PR e à mão, nessa precedência ao contrário', () => {
  const comIssues = (issues: { repo: string; numero: number }[]) => ({ situacao: 'aberto', issues }) as StatusPr;
  const q = montar({
    sessoes: [
      sessao({ id: UUID_A, gitBranch: 'fix/12-boleto' }),
      sessao({ id: UUID_B, gitBranch: 'assunto/coisa-ab12', prs: [refPr(40)] }),
      sessao({ id: UUID_C, gitBranch: 'fix/12-boleto', prs: [refPr(41)] }),
      sessao({ id: D, gitBranch: 'feat/7-x' }),
    ],
    estado: { [UUID_C]: { issue: { repo: 'acme/api', numero: 3 }, objetivo: 'x' }, [D]: { issue: null, objetivo: 'y' } },
    statusPr: (r) => (r.numero === 40 ? comIssues([{ repo: 'acme/loja', numero: 9 }]) : r.numero === 41 ? comIssues([{ repo: 'acme/loja', numero: 5 }]) : undefined),
  });
  const por = new Map(q.assuntos.map((a) => [a.id, a.issue ?? null]));
  expect(por.get(UUID_A)).toEqual({
    repo: 'acme/loja',
    numero: 12,
    url: 'https://github.com/acme/loja/issues/12',
    fonte: 'branch',
  });
  expect(por.get(UUID_B)).toMatchObject({ repo: 'acme/loja', numero: 9, fonte: 'pr' });
  // À mão ganha da branch e do PR.
  expect(por.get(UUID_C)).toMatchObject({ repo: 'acme/api', numero: 3, fonte: 'manual' });
  // A pessoa tirou a issue: a branch não a traz de volta.
  expect(por.get(D)).toBeNull();
});

test('elo: a branch só vale em repositório do GitHub, e a origem (assunto aberto de uma issue) ganha da branch', () => {
  const q = montar({
    sessoes: [sessao({ id: UUID_A, gitBranch: 'fix/12-boleto' }), sessao({ id: UUID_B, gitBranch: 'fix/12-boleto' })],
    estado: { [UUID_B]: { origem: { tipo: 'issue', repo: 'acme/loja', numero: 30, url: 'https://github.com/acme/loja/issues/30' } } },
    repoDe: (cwd) => (cwd === '/r/local' ? { chave: 'local:/r/local', nome: 'local', dono: null, raiz: '/r/local', topo: '/r/local', ehWorktree: false } : repoLoja),
  });
  expect(q.assuntos.find((a) => a.id === UUID_B)!.issue).toMatchObject({ numero: 30, fonte: 'origem' });
  const local = montar({ sessoes: [sessao({ id: UUID_A, gitBranch: 'fix/12-boleto', cwd: '/r/local' })], repoDe: () => ({ chave: 'local:/r/local', nome: 'local', dono: null, raiz: '/r/local', topo: '/r/local', ehWorktree: false }) });
  expect(local.assuntos[0]!.issue ?? null).toBeNull();
});

test('o total medido do assunto vai para o cartão', () => {
  const medida = { turnos: 2, ativoMs: 90_000, esperandoMs: 30_000, custoUsd: 0.4, semCusto: 0, tokens: { entrada: 10, saida: 2, cacheLida: 0, cacheCriada: 0 } };
  const q = montar({ sessoes: [sessao({ id: UUID_A }), sessao({ id: UUID_B })], medida: (id) => (id === UUID_A ? medida : null) });
  expect(q.assuntos.find((a) => a.id === UUID_A)!.medida).toEqual(medida);
  expect(q.assuntos.find((a) => a.id === UUID_B)!.medida ?? null).toBeNull();
});

test('título editado, objetivo e posição vêm do estado', () => {
  const q = montar({
    sessoes: [sessao({ id: UUID_A, tituloCustom: 'Original' })],
    estado: { [UUID_A]: { titulo: 'Meu título', objetivo: 'Entregar as telas', objetivoEm: '2026-11-25T08:54:00.000Z', pos: { x: 10, y: 20 } } },
  });
  expect(q.assuntos[0]).toMatchObject({
    titulo: 'Meu título',
    tituloEditado: true,
    objetivo: 'Entregar as telas',
    objetivoEm: '2026-11-25T08:54:00.000Z',
    pos: { x: 10, y: 20 },
  });
});

test('a cor vem do estado, as filhas mostram a da raiz e cor desconhecida vira "sem cor"', () => {
  const estado = { [UUID_A]: { cor: 'verde' }, [UUID_B]: { pai: UUID_A, cor: 'rosa' }, [UUID_C]: { cor: 'fucsia' } } as unknown as Record<string, EstadoAssunto>;
  const q = montar({ sessoes: [sessao({ id: UUID_A }), sessao({ id: UUID_B }), sessao({ id: UUID_C }), sessao({ id: D })], estado });
  expect(Object.fromEntries(q.assuntos.map((a) => [a.id, a.cor]))).toEqual({ [UUID_A]: 'verde', [UUID_B]: 'verde', [UUID_C]: null, [D]: null });
});

test('sessão antiga com cor continua à vista: o que a pessoa tocou nunca some', () => {
  const q = montar({ sessoes: [sessao({ id: UUID_A, haMs: 30 * DIA }), sessao({ id: UUID_B, haMs: 30 * DIA })], estado: { [UUID_A]: { cor: 'azul' } } });
  expect(q.assuntos.map((a) => a.id)).toEqual([UUID_A]);
});

test('assunto pendente (criado por issue, sem transcrição ainda) aparece como aguardando', () => {
  const estado: Record<string, EstadoAssunto> = {
    [UUID_A]: {
      objetivo: 'Resolver a issue #12: Login',
      objetivoEm: '2026-11-25T11:00:00.000Z',
      contaAtual: 'c2',
      origem: { tipo: 'issue', repo: 'acme/loja', numero: 12, url: 'https://github.com/acme/loja/issues/12' },
      pendente: { cwd: '/r/loja/.claude/worktrees/issue-12', repo: 'acme/loja', branch: 'issue-12', contaId: 'c2', criadoEm: '2026-11-25T11:00:00.000Z' },
    },
  };
  const q = montar({ sessoes: [], estado });
  expect(q.assuntos).toHaveLength(1);
  expect(q.assuntos[0]).toMatchObject({
    id: UUID_A,
    estado: 'aguardando',
    origem: 'pendente',
    titulo: 'Issue #12',
    objetivo: 'Resolver a issue #12: Login',
    contaId: 'c2',
    branch: 'issue-12',
    cwd: '/r/loja/.claude/worktrees/issue-12',
    agora: 'Aguardando a sessão começar no Terminal',
  });
});

test('quando a transcrição do assunto pendente aparece, o cartão passa a ser a sessão', () => {
  const estado: Record<string, EstadoAssunto> = {
    [UUID_A]: { objetivo: 'Resolver a issue #12: Login', pendente: { cwd: '/x', repo: 'acme/loja', branch: 'issue-12', contaId: 'c2', criadoEm: '2026-11-25T11:00:00.000Z' } },
  };
  // A sessão começou agora: o turno está aberto e a transcrição anda (a prova de atividade que o "trabalhando" pede).
  const q = montar({ sessoes: [sessao({ id: UUID_A, conta: 'c2', tipo: 'headless', haMs: 30_000, ultimo: { tipo: 'acao', texto: 'Read: x.ts', em: null, stop: 'tool_use' } })], estado });
  expect(q.assuntos[0]).toMatchObject({ id: UUID_A, estado: 'trabalhando', objetivo: 'Resolver a issue #12: Login', contaId: 'c2' });
  expect(q.assuntos[0]!.origem).not.toBe('pendente');
});

test('título automático do assunto criado pelo Quadro: sai do objetivo, não do começo cru da primeira mensagem', () => {
  const pendente = { cwd: '/x', repo: 'acme/loja', branch: 'assunto/x', contaId: 'c2', criadoEm: '2026-11-25T11:00:00.000Z' };
  const papel = '<aviso> Um texto que o Quadro põe na frente da primeira mensagem';
  const titulo = (salvo: EstadoAssunto, extra: Partial<ResumoSessao> = {}) => montar({ sessoes: [sessao({ id: UUID_A, conta: 'c2', primeiraMensagem: papel, ...extra })], estado: { [UUID_A]: salvo } }).assuntos[0]!;
  const doQuadro = titulo({ objetivo: 'Validar o número pelo WhatsApp antes de criar a conta', pendente });
  expect(doQuadro.titulo).toBe('Validar o número pelo WhatsApp antes de criar a conta');
  expect(doQuadro.tituloEditado).toBe(false);
  expect(doQuadro.objetivo).toBe('Validar o número pelo WhatsApp antes de criar a conta');
  // O objetivo longo é cortado na palavra, como o título de sempre.
  expect(titulo({ objetivo: `Validar o número ${'pelo WhatsApp '.repeat(12)}`, pendente }).titulo).toMatch(/^Validar o número pelo WhatsApp .*…$/);
  expect(titulo({ objetivo: `Validar o número ${'pelo WhatsApp '.repeat(12)}`, pendente }).titulo.length).toBeLessThanOrEqual(80);
  // O título que a pessoa escreveu, o que o Claude Code gravou e o nome do agente continuam valendo.
  expect(titulo({ titulo: 'Onboarding', objetivo: 'Validar o número', pendente }).titulo).toBe('Onboarding');
  expect(titulo({ objetivo: 'Validar o número', pendente }, { tituloCustom: 'Onboarding com WhatsApp' }).titulo).toBe('Onboarding com WhatsApp');
  // Sessão aberta por fora (sem `pendente`), com o objetivo fixado depois: o título continua sendo a primeira mensagem.
  expect(titulo({ objetivo: 'Validar o número' }, { primeiraMensagem: 'arruma o erro 500 do login' }).titulo).toBe('arruma o erro 500 do login');
  // A filha não tem objetivo próprio: o título dela é o foco que a pessoa escreveu.
  expect(titulo({ pai: UUID_B, pendente }, { primeiraMensagem: 'Só os testes do login' }).titulo).toBe('Só os testes do login');
});

test('o que aconteceu por último: resposta, ação, pedido ou nada', () => {
  const com = (ultimo: ResumoSessao['ultimo']) => montar({ sessoes: [sessao({ id: UUID_A, ultimo })] }).assuntos[0]!.agora;
  expect(com({ tipo: 'acao', texto: 'Bash: Roda os testes', em: null, stop: 'tool_use' })).toBe('Bash: Roda os testes');
  expect(com({ tipo: 'usuario', texto: 'rode os testes', em: null, stop: null })).toBe('Você: rode os testes');
  expect(com({ tipo: null, texto: '', em: null, stop: null })).toBe('Sem mensagens ainda');
});

// ---------- conversas arquivadas no app do Claude ----------

const E = '55555555-5555-4555-8555-555555555555';

test('a conversa arquivada no app some por padrão e é contada; com o filtro ligado aparece marcada', () => {
  const sessoes = [sessao({ id: UUID_A }), sessao({ id: UUID_B }), sessao({ id: UUID_C })];
  const arquivada = (id: string) => id === UUID_A || id === UUID_B;
  const q = montar({ sessoes, arquivada });
  expect(q.assuntos.map((a) => a.id)).toEqual([UUID_C]);
  expect(q.assuntos[0]!.arquivada).toBeUndefined();
  expect(q.ocultos).toEqual({ headless: 0, antigas: 0, arquivadas: 2 });

  const todas = montar({ sessoes, arquivada, filtros: { headless: false, dias: 14, arquivadas: true } });
  expect(todas.assuntos.map((a) => [a.id, a.arquivada ?? false]).sort()).toEqual([[UUID_A, true], [UUID_B, true], [UUID_C, false]]);
  expect(todas.ocultos.arquivadas).toBe(0);
  // Sem o registro do app (Linux, ou pasta ausente) nada muda.
  expect(montar({ sessoes }).ocultos).toEqual({ headless: 0, antigas: 0, arquivadas: 0 });
  expect(montar({ sessoes }).assuntos).toHaveLength(3);
});

test('arquivada com processo vivo, trabalhando ou esperando a pessoa continua no quadro: nada que está rodando some', () => {
  const sessoes = [
    sessao({ id: UUID_A }), // parada: some
    sessao({ id: UUID_B }), // processo vivo com a vez fechada: esperando a pessoa
    sessao({ id: UUID_C, haMs: 30_000, ultimo: { tipo: 'acao', texto: 'Bash: npm test', em: null, stop: 'tool_use' } }), // turno aberto e a transcrição andando: trabalhando
    sessao({ id: D }), // sessão do Quadro viva, com um pedido de permissão esperando
    sessao({ id: E, cwd: '/r/outra' }), // processo sem id na linha de comando, na pasta dela
  ];
  const q = montar({
    sessoes,
    arquivada: () => true,
    estado: { [D]: { sdk: { cwd: '/r/loja' } } },
    vivas: (id) => (id === D ? { estado: 'esperando', aprovacoes: 1, agora: null } : undefined),
    processos: [
      { pid: 1, sessionId: UUID_B, cwd: '/r/loja', headless: false },
      { pid: 2, sessionId: null, cwd: '/r/outra', headless: false },
    ],
  });
  expect(q.assuntos.map((a) => [a.id, a.estado, a.arquivada]).sort()).toEqual(
    [
      [UUID_B, 'aguardando-mensagem', true],
      [UUID_C, 'trabalhando', true],
      [D, 'esperando', true],
      [E, 'aguardando-mensagem', true],
    ].sort(),
  );
  expect(q.ocultos.arquivadas).toBe(1);
});

test('a sessão viva esperando tarefa em segundo plano: trabalhando, com a espera no cartão; a que morreu com tarefas avisa no "agora"', () => {
  const desde = '2026-12-03T22:00:00.000Z';
  const sessoes = [sessao({ id: UUID_A }), sessao({ id: UUID_B }), sessao({ id: UUID_C })];
  const q = montar({
    sessoes,
    estado: {
      [UUID_A]: { sdk: { cwd: '/r/loja' } },
      [UUID_B]: { sdk: { cwd: '/r/loja' } },
      [UUID_C]: { sdk: { cwd: '/r/loja', avisoInterrompidas: { motivo: 'o Quadro reiniciou', tarefas: ['Vigia'], em: desde } } },
    },
    vivas: (id) =>
      id === UUID_A
        ? { estado: 'trabalhando', aprovacoes: 0, emTurno: false, agora: 'Esperando 2 tarefas em segundo plano: Vigia e mais 1', segundoPlano: [{ descricao: 'Vigia', desde }, { descricao: 'Build', desde }] }
        : id === UUID_B
          ? // No meio de um turno, o cartão mostra o turno, não a espera.
            { estado: 'trabalhando', aprovacoes: 0, emTurno: true, agora: 'Revisando o PR', segundoPlano: [{ descricao: 'Vigia', desde }] }
          : undefined,
  });
  const por = new Map(q.assuntos.map((a) => [a.id, a]));
  expect(por.get(UUID_A)).toMatchObject({ estado: 'trabalhando', agora: 'Esperando 2 tarefas em segundo plano: Vigia e mais 1', segundoPlano: { n: 2, descricao: 'Vigia', desde } });
  expect(por.get(UUID_B)).toMatchObject({ estado: 'trabalhando', agora: 'Revisando o PR' });
  expect(por.get(UUID_B)!.segundoPlano).toBeUndefined();
  // A interrompida pelo reinício depende da pessoa: "esperando", com o motivo `retomar`; o "agora" continua.
  expect(por.get(UUID_C)).toMatchObject({ estado: 'esperando', agora: 'O Quadro reiniciou: 1 tarefa em segundo plano foi interrompida. A próxima mensagem avisa a sessão.' });
  expect(por.get(UUID_C)!.segundoPlano).toBeUndefined();
});

test('a sessão interrompida: o campo estruturado e o estado "esperando" com o motivo retomar, só no reinício e no teto', () => {
  const em = '2026-12-04T17:52:00.000Z';
  const E = '55555555-5555-4555-8555-555555555555';
  const sessoes = [sessao({ id: UUID_A }), sessao({ id: UUID_B }), sessao({ id: UUID_C }), sessao({ id: D }), sessao({ id: E })];
  const q = montar({
    sessoes,
    estado: {
      [UUID_A]: { sdk: { cwd: '/r/loja', avisoInterrompidas: { motivo: 'o Quadro reiniciou', tarefas: ['Wait until both test suites finish'], em } } },
      [UUID_B]: { sdk: { cwd: '/r/loja', avisoInterrompidas: { motivo: 'a espera passou do teto e o Quadro encerrou a sessão', tarefas: ['Vigia', 'Build'], em } } },
      // Foi a pessoa que encerrou: o aviso fica para a próxima mensagem, mas nada depende dela.
      [UUID_C]: { sdk: { cwd: '/r/loja', avisoInterrompidas: { motivo: 'a sessão foi encerrada', tarefas: ['Vigia'], em } } },
      // Viva de novo (o aviso ainda não foi): o estado é o da sessão viva.
      [D]: { sdk: { cwd: '/r/loja', avisoInterrompidas: { motivo: 'o Quadro reiniciou', tarefas: ['Vigia'], em } } },
      // O claude do terminal está com ela: quem conduz é o terminal.
      [E]: { sdk: { cwd: '/r/loja', avisoInterrompidas: { motivo: 'o Quadro reiniciou', tarefas: ['Vigia'], em } } },
    },
    vivas: (id) => (id === D ? { estado: 'aguardando-mensagem', aprovacoes: 0, agora: 'Pronto.' } : undefined),
    processos: [{ pid: 9, sessionId: E, cwd: '/r/loja', headless: false }],
  });
  const por = new Map(q.assuntos.map((a) => [a.id, a]));
  expect(por.get(UUID_A)).toMatchObject({
    estado: 'esperando',
    interrompida: { motivo: 'reinicio', texto: 'o Quadro reiniciou', tarefas: ['Wait until both test suites finish'], em },
    precisa: [{ tipo: 'retomar', texto: 'retomar a sessão: o Quadro reiniciou e a espera «Wait until both test suites finish» foi interrompida', desde: em }],
    agora: 'O Quadro reiniciou: 1 tarefa em segundo plano foi interrompida. A próxima mensagem avisa a sessão.',
  });
  expect(por.get(UUID_B)).toMatchObject({ estado: 'esperando', interrompida: { motivo: 'teto', tarefas: ['Vigia', 'Build'] }, precisa: [{ tipo: 'retomar' }] });
  expect(por.get(UUID_C)).toMatchObject({ estado: 'parada', interrompida: { motivo: 'encerrada', tarefas: ['Vigia'] } });
  expect(por.get(UUID_C)!.precisa).toBeUndefined();
  expect(por.get(D)).toMatchObject({ estado: 'aguardando-mensagem', agora: 'Pronto.' });
  expect(por.get(D)!.interrompida).toBeUndefined();
  expect(por.get(E)!.estado).not.toBe('esperando');
  expect(por.get(E)!.precisa ?? []).not.toContainEqual(expect.objectContaining({ tipo: 'retomar' }));
});

test('a interrompida que continuou por fora do Quadro (claude -p --resume): o turno terminado depois do aviso o resolve', () => {
  const em = '2026-11-24T21:16:56.145Z';
  const aviso = { motivo: 'o Quadro reiniciou', tarefas: ['Wait until both test suites finish'], em };
  // A transcrição que não se lê: o resumo fica sem último evento.
  const ilegivel = novoResumo({ arquivo: `/c/app/projects/-p/${UUID_C}.jsonl`, sessionId: UUID_C, contaId: 'app', pastaProjeto: '-p' });
  for (const l of linhasDe(['{"type":"assistant","message":{"stop_reason":"end_tu', 'lixo'])) aplicarLinha(ilegivel, l);
  Object.assign(ilegivel, { cwd: '/r/loja', tamanho: 80, mtimeMs: AGORA - HORA, prompts: { humano: 1, sdk: 0, terminal: 0 }, primeiraData: em, ultimaData: em });
  const q = montar({
    sessoes: [
      // Conduzida por fora: terminou o turno uma hora antes de agora, bem depois do aviso.
      sessao({ id: UUID_A, ultimo: { tipo: 'claude', texto: 'TUDO PRONTO', em: new Date(AGORA - HORA).toISOString(), stop: 'end_turn' } }),
      // Nenhum turno terminado depois do aviso.
      sessao({ id: UUID_B, ultimo: { tipo: 'claude', texto: 'Rodando os testes.', em: '2026-11-24T21:00:00.000Z', stop: 'end_turn' } }),
      ilegivel,
    ],
    estado: Object.fromEntries([UUID_A, UUID_B, UUID_C].map((id) => [id, { sdk: { cwd: '/r/loja', avisoInterrompidas: aviso } }])),
  });
  const por = new Map(q.assuntos.map((a) => [a.id, a]));
  // Sem faixa, sem rótulo e fora do "Espera você": o cartão volta a ser o de uma sessão parada, com a última frase dela.
  expect(por.get(UUID_A)!.interrompida).toBeUndefined();
  expect(por.get(UUID_A)!.precisa).toBeUndefined();
  expect(por.get(UUID_A)).toMatchObject({ estado: 'parada', agora: 'TUDO PRONTO' });
  for (const id of [UUID_B, UUID_C]) {
    expect(por.get(id), id).toMatchObject({ estado: 'esperando', interrompida: { motivo: 'reinicio', em }, precisa: [{ tipo: 'retomar' }] });
  }
});

test('arquivar no app vale também para o que a pessoa tocou no quadro, e a filha de um pai arquivado continua à vista', () => {
  const sessoes = [sessao({ id: UUID_A }), sessao({ id: UUID_B }), sessao({ id: UUID_C })];
  const estado: Record<string, EstadoAssunto> = {
    [UUID_A]: { objetivo: 'Login sem erro 500', titulo: 'Arrumar o login', pos: { x: 10, y: 20 }, cor: 'azul' },
    [UUID_B]: { pai: UUID_A },
  };
  const q = montar({ sessoes, estado, arquivada: (id) => id === UUID_A });
  // O pai sai; a filha (que não está arquivada) fica, e a interface a mostra como raiz enquanto o pai não está à vista.
  expect(q.assuntos.map((a) => [a.id, a.pai])).toEqual([[UUID_B, UUID_A], [UUID_C, null]]);
  expect(q.ocultos.arquivadas).toBe(1);
  // Filha arquivada de um pai aberto: só ela sai.
  const outra = montar({ sessoes, estado, arquivada: (id) => id === UUID_B });
  expect(outra.assuntos.map((a) => a.id)).toEqual([UUID_A, UUID_C]);
  // Fechado no Quadro continua fora, com ou sem o filtro.
  const fechado = montar({ sessoes, estado: { [UUID_A]: { fechadoEm: '2026-11-24T10:00:00.000Z' } }, arquivada: (id) => id === UUID_A, filtros: { headless: false, dias: 14, arquivadas: true } });
  expect(fechado.assuntos.map((a) => a.id)).toEqual([UUID_B, UUID_C]);
  expect([fechado.fechados, fechado.ocultos.arquivadas]).toEqual([1, 0]);
});

test('a contagem das arquivadas é o que o filtro traz de volta: a que também é antiga ou headless conta lá', () => {
  const sessoes = [sessao({ id: UUID_A }), sessao({ id: UUID_B, haMs: 20 * DIA }), sessao({ id: UUID_C, tipo: 'headless' }), sessao({ id: D, tipo: 'vazia' })];
  const arquivada = () => true;
  expect(montar({ sessoes, arquivada }).ocultos).toEqual({ headless: 1, antigas: 1, arquivadas: 1 });
  const comArquivadas = montar({ sessoes, arquivada, filtros: { headless: false, dias: 14, arquivadas: true } });
  expect(comArquivadas.assuntos.map((a) => a.id)).toEqual([UUID_A]);
  expect(comArquivadas.ocultos).toEqual({ headless: 1, antigas: 1, arquivadas: 0 });
  // Com os outros dois filtros abertos, as três passam a depender só deste.
  expect(montar({ sessoes, arquivada, filtros: { headless: true, dias: null } }).ocultos).toEqual({ headless: 0, antigas: 0, arquivadas: 3 });
  expect(montar({ sessoes, arquivada, filtros: { headless: true, dias: null, arquivadas: true } }).assuntos).toHaveLength(3);
});
