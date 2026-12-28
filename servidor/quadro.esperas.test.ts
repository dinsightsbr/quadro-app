// O registro de esperas e o CI de cada assunto no quadro (`esperasDoAssunto`, em quadro.ts).
import { expect, test } from 'vitest';
import type { ContaComUso, RefPr, StatusPr } from '../compartilhado/tipos.ts';
import { UUID_A, UUID_B } from '../testes/apoio.ts';
import type { EstadoAssunto } from './estado.ts';
import type { ProcessoClaude } from './processos.ts';
import { montarQuadro, type EntradaQuadro } from './quadro.ts';
import type { RepoInfo } from './repositorio.ts';
import { novoResumo, type ResumoSessao } from './transcricao.ts';

const AGORA = Date.parse('2026-12-11T15:00:00.000Z');
const HORA = 3_600_000;

const contas: ContaComUso[] = [{ id: 'c2', nome: 'Trabalho', sigla: 'Tr', cor: 'roxo', pasta: '/c/.claude-outra', app: false, uso: null }];

type Opc = Partial<ResumoSessao> & { id: string; tipo?: 'interativa' | 'headless'; haMs?: number };

function sessao(o: Opc): ResumoSessao {
  const { id, tipo = 'interativa', haMs = HORA, ...resto } = o;
  const r = novoResumo({ arquivo: `/c/c2/projects/-p/${id}.jsonl`, sessionId: id, contaId: 'c2', pastaProjeto: '-p' });
  const em = new Date(AGORA - haMs).toISOString();
  Object.assign(r, {
    cwd: '/r/loja',
    gitBranch: 'fix/12-frete',
    entrypoint: 'claude-desktop',
    tamanho: 1000,
    mtimeMs: AGORA - haMs,
    primeiraData: em,
    ultimaData: em,
    primeiraMensagem: `Pedido de ${id.slice(0, 4)}`,
    mensagens: 2,
    ultimo: { tipo: 'claude', texto: 'Terminei.', em, stop: 'end_turn' },
    prompts: tipo === 'interativa' ? { humano: 1, sdk: 0, terminal: 0 } : { humano: 0, sdk: 1, terminal: 0 },
    ...resto,
  });
  return r;
}

const repoLoja: RepoInfo = { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja', topo: '/r/loja', ehWorktree: false };

function montar(o: Partial<EntradaQuadro> & { sessoes: ResumoSessao[] }) {
  return montarQuadro({ estado: {}, contas, repoDe: () => repoLoja, processos: [], statusPr: () => undefined, agora: AGORA, filtros: { headless: false, dias: 14 }, simular: true, maquina: 'Notebook', varredura: { total: 1, lidos: 1, concluida: true }, ...o });
}

const refPr = (numero: number): RefPr & { em: string | null } => ({ numero, repo: 'acme/loja', url: `https://github.com/acme/loja/pull/${numero}`, em: null });
const PONTA = 'abc1234'.padEnd(40, '0');
const statusDoPr = (numero: number, o: Partial<StatusPr>): StatusPr => ({ numero, repo: 'acme/loja', url: `https://github.com/acme/loja/pull/${numero}`, titulo: 'PR', situacao: 'aberto', checks: 'sem', rotulo: 'aberto', tom: 'neutro', branch: 'fix/x', deFork: false, ponta: PONTA, sessoes: [], ...o });

test('o assunto com o CI de um PR rodando e a revisão pedida diz o que espera, sem mudar o estado nem pedir a pessoa', () => {
  const desde = new Date(AGORA - 8 * 60_000).toISOString();
  const q = montar({
    sessoes: [sessao({ id: UUID_A, prs: [refPr(12), refPr(13), refPr(14)] }), sessao({ id: UUID_B })],
    processos: [{ pid: 1, sessionId: UUID_A, cwd: '/r/loja' } as ProcessoClaude],
    statusPr: (r) =>
      r.numero === 12
        ? statusDoPr(12, { checks: 'rodando', ci: { contagem: { passaram: 2, rodando: 1, falharam: 0, esperam: 1 }, desde, ate: null }, revisao: 'pedida', revisaoDesde: desde })
        : r.numero === 13
          ? statusDoPr(13, { situacao: 'mergeado', checks: 'rodando', revisao: 'pedida' })
          : undefined,
  });
  const a = q.assuntos.find((x) => x.id === UUID_A)!;
  expect(a.estado).toBe('aguardando-mensagem');
  expect(a.precisa).toBeUndefined();
  // Só o PR aberto entra: o mergeado e o que ainda não se leu, não.
  expect(a.ci).toEqual([{ repo: 'acme/loja', numero: 12, url: 'https://github.com/acme/loja/pull/12', checks: 'rodando', contagem: { passaram: 2, rodando: 1, falharam: 0, esperam: 1 }, desde, ate: null, commit: PONTA, rascunho: false, revisao: 'pedida', revisaoDesde: desde }]);
  expect(a.esperas!.map((e) => [e.tipo, e.alvo, e.desde])).toEqual([
    ['ci', 'CI do PR #12', desde],
    ['revisao', 'revisão do PR #12', desde],
  ]);
  expect(a.esperas![0]).toMatchObject({ commit: PONTA, destrava: 'os checks do commit abc1234 passarem ou falharem' });
  const b = q.assuntos.find((x) => x.id === UUID_B)!;
  expect(b.esperas).toBeUndefined();
  expect(b.ci).toBeUndefined();
});

test('o CI vermelho aparece em `ci` e não vira "Precisa de você" nem espera', () => {
  const q = montar({ sessoes: [sessao({ id: UUID_A, prs: [refPr(12)] })], statusPr: () => statusDoPr(12, { checks: 'falhando', rotulo: 'checks falhando', tom: 'ruim' }) });
  const a = q.assuntos[0]!;
  expect(a.ci![0]).toMatchObject({ numero: 12, checks: 'falhando' });
  expect(a.estado).toBe('parada');
  expect(a.precisa).toBeUndefined();
  expect(a.esperas).toBeUndefined();
});

test('a filha tem as esperas dela; o pai não repete o PR da filha', () => {
  const q = montar({
    sessoes: [sessao({ id: UUID_A }), sessao({ id: UUID_B, prs: [refPr(5)] })],
    estado: { [UUID_B]: { pai: UUID_A } },
    statusPr: () => statusDoPr(5, { checks: 'rodando' }),
  });
  expect(q.assuntos.find((x) => x.id === UUID_A)!.esperas).toBeUndefined();
  expect(q.assuntos.find((x) => x.id === UUID_B)!.esperas!.map((e) => e.alvo)).toEqual(['CI do PR #5']);
});

test('a resposta da pessoa (a pergunta do fim do turno) é uma espera', () => {
  const desde = new Date(AGORA - 2 * HORA).toISOString();
  const q = montar({
    sessoes: [
      sessao({ id: UUID_A, haMs: 2 * HORA, ultimo: { tipo: 'claude', texto: 'Uso o Stripe?', em: desde, stop: 'end_turn', pergunta: { texto: 'Uso o Stripe?' } } }),
      sessao({ id: UUID_B, cwd: '/r/loja/.claude/worktrees/fix-12', tipo: 'headless' }),
    ],
    processos: [{ pid: 1, sessionId: UUID_A, cwd: '/r/loja' } as ProcessoClaude],
    filtros: { headless: true, dias: 14 },
  });
  const a = q.assuntos.find((x) => x.id === UUID_A)!;
  expect(a.estado).toBe('esperando');
  expect(a.esperas).toEqual([{ tipo: 'dono', alvo: 'sua resposta', desde, ate: null, destrava: 'sua mensagem ou o seu clique' }]);
});

test('o assunto que passou para outra máquina não leva espera nem CI (quem diz é o cartão de lá)', () => {
  const q = montar({
    sessoes: [sessao({ id: UUID_A, prs: [refPr(12)] })],
    estado: { [UUID_A]: { passado: { maquina: 'Servidor', em: new Date(AGORA).toISOString() } } as EstadoAssunto },
    statusPr: () => statusDoPr(12, { checks: 'rodando' }),
  });
  expect(q.assuntos[0]!.esperas).toBeUndefined();
  expect(q.assuntos[0]!.ci).toBeUndefined();
});
