// Apoio dos testes: pastas temporárias, transcrições sintéticas e repositórios git temporários.
// Nada aqui lê dados reais. As linhas imitam a ordem das chaves das transcrições do Claude Code,
// porque o leitor usa essa ordem para classificar linhas grandes sem decodificá-las.

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach } from 'vitest';
import type { App } from '../servidor/app.ts';
import { abrirConfianca } from '../servidor/confianca.ts';
import type { Linha } from '../servidor/linhas.ts';

const execFileP = promisify(execFile);
const temporarias: string[] = [];

afterEach(async () => {
  for (const dir of temporarias.splice(0)) await apagarPasta(dir);
});

/**
 * Apaga a pasta. Com a máquina carregada, um processo filho que acabou de receber o sinal (ou uma gravação atrasada)
 * ainda pode criar um arquivo no meio do `rm`, que então falha com ENOTEMPTY: tenta de novo algumas vezes. Não
 * substitui esperar o trabalho em segundo plano terminar (`esperarAte`): só não deixa a sobra derrubar o teste seguinte.
 */
export async function apagarPasta(dir: string): Promise<void> {
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
}

/**
 * Um prazo de relógio de verdade, proporcional à carga da máquina na partida da suíte: `ms` com a máquina parada, e até
 * 4 vezes isso com ela carregada (o fator sai do `vitest.config.ts`, em `QUADRO_FOLGA_DE_PRAZO`; sem ele, 1). É para o
 * prazo que é teto de trabalho de verdade (um processo que sobe, um `git` que roda, centenas de gravações em disco), e
 * não para o prazo que o teste está ensaiando (esse fica fixo).
 */
export const comFolga = (ms: number): number => Math.round(ms * Math.min(4, Math.max(1, Number(process.env.QUADRO_FOLGA_DE_PRAZO) || 1)));

/**
 * Espera a condição, nunca o tempo: chama `condicao` até ela devolver um valor verdadeiro (e o devolve). Erro lançado
 * pela condição conta como "ainda não". Passado o prazo, falha com a descrição e o último erro: nunca segue em silêncio.
 * O prazo é largo de propósito (o teste não fica mais lento quando a condição chega cedo), e o padrão cresce com a
 * carga da máquina (`comFolga`); o prazo que o teste passa vale como ele passou.
 */
export async function esperarAte<T>(
  condicao: () => T | Promise<T>,
  o: { prazoMs?: number; intervaloMs?: number; descricao?: string } = {},
): Promise<NonNullable<T>> {
  const prazoMs = o.prazoMs ?? comFolga(10_000);
  const intervaloMs = o.intervaloMs ?? 20;
  const fim = Date.now() + prazoMs;
  let ultimoErro: unknown;
  for (;;) {
    try {
      const v = await condicao();
      if (v) return v as NonNullable<T>;
      ultimoErro = undefined;
    } catch (e) {
      ultimoErro = e;
    }
    if (Date.now() >= fim) {
      const motivo = ultimoErro instanceof Error ? `: ${ultimoErro.message}` : '';
      throw new Error(`esperei ${prazoMs} ms por ${o.descricao ?? 'a condição'} e não chegou${motivo}`, { cause: ultimoErro });
    }
    await new Promise((r) => setTimeout(r, intervaloMs));
  }
}

/** Pasta temporária, apagada no fim de cada teste. O caminho já vem resolvido (sem symlink). */
export async function pastaTemp(prefixo = 'quadro-teste-'): Promise<string> {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefixo)));
  temporarias.push(dir);
  return dir;
}

export type OrigemSintetica = 'humano' | 'sdk' | 'terminal' | 'tarefa' | 'sintetico' | 'par';

export type OpcoesSessao = {
  id?: string;
  cwd?: string;
  branch?: string;
  entrypoint?: string;
  /** Data da primeira linha; cada linha seguinte avança um segundo. */
  inicio?: string;
};

/** Construtores de linhas de uma sessão sintética. */
export function sessaoSintetica(o: OpcoesSessao = {}) {
  const id = o.id ?? randomUUID();
  const ctx = {
    cwd: o.cwd ?? '/tmp/projeto',
    branch: o.branch ?? 'main',
    entrypoint: o.entrypoint ?? 'claude-desktop',
  };
  let relogio = Date.parse(o.inicio ?? '2026-11-20T12:00:00.000Z');
  let anterior: string | null = null;
  const agora = (em?: string) => {
    if (em) {
      relogio = Date.parse(em);
      return em;
    }
    relogio += 1000;
    return new Date(relogio).toISOString();
  };
  const cauda = () => ({
    userType: 'external',
    entrypoint: ctx.entrypoint,
    cwd: ctx.cwd,
    sessionId: id,
    version: '2.1.330',
    gitBranch: ctx.branch,
  });
  const elo = () => {
    const pai = anterior;
    anterior = randomUUID();
    return { parentUuid: pai, uuid: anterior };
  };

  return {
    id,
    ctx,
    cabecalho: () => ({ type: 'session-owner', accountUuid: 'conta-uuid', organizationUuid: 'org-uuid', sessionId: id }),
    fila: (texto: string) => ({
      type: 'queue-operation',
      operation: 'enqueue',
      timestamp: agora(),
      sessionId: id,
      content: texto,
    }),
    titulo: (t: string) => ({ type: 'custom-title', customTitle: t, sessionId: id }),
    agente: (n: string) => ({ type: 'agent-name', agentName: n, sessionId: id }),
    pr: (numero: number, repo = 'acme/loja') => ({
      type: 'pr-link',
      sessionId: id,
      prNumber: numero,
      prUrl: `https://github.com/${repo}/pull/${numero}`,
      prRepository: repo,
      timestamp: agora(),
    }),
    artefato: (titulo: string, url: string) => ({
      type: 'frame-link',
      sessionId: id,
      path: '/tmp/artefato.html',
      frameUrl: url,
      title: titulo,
      artifactCount: 1,
      timestamp: agora(),
    }),
    artefatoVazio: () => ({ type: 'frame-link', artifactCount: 0, sessionId: id, timestamp: agora() }),
    apiRequest: () => ({ type: 'api-request', sessionId: id, id: randomUUID(), timestamp: agora(), params: { model: 'x' } }),
    ultimoPedido: (texto: string) => ({ type: 'last-prompt', lastPrompt: texto, leafUuid: randomUUID(), sessionId: id }),

    usuario: (texto: string, op: { origem?: OrigemSintetica; em?: string; meta?: boolean; blocos?: boolean } = {}) => {
      const origem = op.origem ?? 'humano';
      const { parentUuid, uuid } = elo();
      const marcas: Record<string, unknown> = {};
      if (origem === 'humano') Object.assign(marcas, { origin: { kind: 'human' }, promptSource: 'system', turnOrigin: 'human' });
      if (origem === 'sdk') Object.assign(marcas, { promptSource: 'sdk', turnOrigin: 'sdk' });
      if (origem === 'tarefa')
        Object.assign(marcas, { origin: { kind: 'task-notification' }, promptSource: 'system', turnOrigin: 'task_notification' });
      if (origem === 'sintetico') Object.assign(marcas, { promptSource: 'system', turnOrigin: 'host_synthetic' });
      if (origem === 'par') Object.assign(marcas, { origin: { kind: 'peer' }, turnOrigin: 'peer' });
      return {
        parentUuid,
        isSidechain: false,
        promptId: randomUUID(),
        type: 'user',
        message: { role: 'user', content: op.blocos ? [{ type: 'text', text: texto }] : texto },
        uuid,
        timestamp: agora(op.em),
        ...(op.meta ? { isMeta: true } : {}),
        ...(origem === 'terminal' ? {} : { permissionMode: 'auto' }),
        ...marcas,
        ...cauda(),
      };
    },

    /** `id` liga à ação (`ferramenta.id`); `estruturado` é o `toolUseResult` da ferramenta (o padrão é o do Bash). */
    resultado: (conteudo = 'ok', op: { em?: string; id?: string; estruturado?: unknown; erro?: boolean } = {}) => {
      const { parentUuid, uuid } = elo();
      return {
        parentUuid,
        isSidechain: false,
        promptId: randomUUID(),
        type: 'user',
        message: { role: 'user', content: [{ tool_use_id: op.id ?? 'toolu_01', type: 'tool_result', content: conteudo, ...(op.erro ? { is_error: true } : {}) }] },
        uuid,
        timestamp: agora(op.em),
        toolUseResult: op.estruturado !== undefined ? op.estruturado : { stdout: conteudo, stderr: '', interrupted: false },
        sourceToolAssistantUUID: randomUUID(),
        ...cauda(),
      };
    },

    assistente: (
      op: { texto?: string; pensamento?: string; ferramenta?: { nome: string; input?: unknown; id?: string }; stop?: string; em?: string } = {},
    ) => {
      const { parentUuid, uuid } = elo();
      const content: unknown[] = [];
      if (op.pensamento !== undefined) content.push({ type: 'thinking', thinking: op.pensamento, signature: 'sig' });
      if (op.texto !== undefined) content.push({ type: 'text', text: op.texto });
      if (op.ferramenta) content.push({ type: 'tool_use', id: op.ferramenta.id ?? 'toolu_01', name: op.ferramenta.nome, input: op.ferramenta.input ?? {} });
      return {
        parentUuid,
        isSidechain: false,
        message: {
          model: 'claude-sintetico',
          id: `msg_${uuid.slice(0, 8)}`,
          type: 'message',
          role: 'assistant',
          content,
          stop_reason: op.stop ?? (op.ferramenta ? 'tool_use' : 'end_turn'),
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        },
        requestId: 'req_1',
        type: 'assistant',
        uuid,
        timestamp: agora(op.em),
        ...cauda(),
      };
    },

    compactacao: (op: { em?: string } = {}) => {
      const { uuid } = elo();
      return {
        parentUuid: null,
        logicalParentUuid: randomUUID(),
        isSidechain: false,
        type: 'system',
        subtype: 'compact_boundary',
        content: 'Conversation compacted',
        level: 'info',
        compactMetadata: { trigger: 'auto', preTokens: 100, postTokens: 10 },
        uuid,
        timestamp: agora(op.em),
        ...cauda(),
      };
    },

    resumoCompactacao: (texto = 'Resumo da conversa até aqui.') => {
      const { parentUuid, uuid } = elo();
      return {
        parentUuid,
        isSidechain: false,
        promptId: randomUUID(),
        type: 'user',
        message: { role: 'user', content: texto },
        uuid,
        timestamp: agora(),
        isVisibleInTranscriptOnly: true,
        isCompactSummary: true,
        turnOrigin: 'human',
        ...cauda(),
      };
    },
  };
}

/**
 * Transforma objetos em linhas como as que o leitor entrega (mesmos deslocamentos, prefixo, cabeça e
 * cauda), sem passar pelo disco. Com `limite`, linhas maiores vêm sem texto, como as gigantes.
 */
export function linhasDe(itens: (object | string)[], limite = 262_144): Linha[] {
  let pos = 0;
  return itens.map((item) => {
    const bytes = Buffer.from(typeof item === 'string' ? item : JSON.stringify(item), 'utf8');
    const inicio = pos;
    pos += bytes.length + 1;
    return {
      inicio,
      fim: pos,
      tamanho: bytes.length,
      prefixo: bytes.toString('latin1', 0, Math.min(bytes.length, 96)),
      texto: () => (bytes.length <= limite ? bytes.toString('utf8') : null),
      cabeca: () => bytes.toString('utf8', 0, Math.min(bytes.length, 2048)),
      cauda: () => bytes.toString('utf8', Math.max(0, bytes.length - 4096)),
    };
  });
}

export function emLinhas(linhas: (object | string)[]): string {
  return linhas.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n';
}

/** Grava `<pastaConta>/projects/<sub>/<id>.jsonl` e devolve o caminho. */
export async function escreverSessao(
  pastaConta: string,
  o: { sub?: string; id: string; linhas: (object | string)[]; mtime?: Date },
): Promise<string> {
  const dir = path.join(pastaConta, 'projects', o.sub ?? '-tmp-projeto');
  await fs.mkdir(dir, { recursive: true });
  const arquivo = path.join(dir, `${o.id}.jsonl`);
  await fs.writeFile(arquivo, emLinhas(o.linhas));
  if (o.mtime) await fs.utimes(arquivo, o.mtime, o.mtime);
  return arquivo;
}

const AMBIENTE_GIT = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Teste',
  GIT_AUTHOR_EMAIL: 'teste@exemplo.invalid',
  GIT_COMMITTER_NAME: 'Teste',
  GIT_COMMITTER_EMAIL: 'teste@exemplo.invalid',
};

export type RepoTeste = { raiz: string; git: (...args: string[]) => Promise<string> };

/** Repositório git temporário, com um commit na branch main. */
export async function repoGit(o: { remoto?: string; nome?: string } = {}): Promise<RepoTeste> {
  const base = await pastaTemp('quadro-git-');
  const raiz = path.join(base, o.nome ?? 'repo');
  await fs.mkdir(raiz, { recursive: true });
  const git = async (...args: string[]) => {
    const { stdout } = await execFileP('git', args, { cwd: raiz, env: AMBIENTE_GIT });
    return stdout;
  };
  await git('init', '-q', '-b', 'main');
  await git('config', 'user.name', 'Teste');
  await git('config', 'user.email', 'teste@exemplo.invalid');
  await git('config', 'commit.gpgsign', 'false');
  await fs.writeFile(path.join(raiz, 'LEIA.md'), 'início\n');
  await git('add', '.');
  await git('commit', '-q', '-m', 'início');
  if (o.remoto) await git('remote', 'add', 'origin', o.remoto);
  return { raiz, git };
}

/** Marca as pastas como de confiança na pasta de dados de um Quadro que ainda não abriu. */
export async function confiarEm(pastaDados: string, ...pastas: string[]): Promise<void> {
  const c = await abrirConfianca({ arquivo: path.join(pastaDados, 'confianca.json'), agora: Date.now });
  for (const p of pastas) if (!(await c.confiar(p))) throw new Error(`a pasta ${p} não existe`);
}

/** Responde "Confiar" num Quadro já aberto, com a marca do que ele mostrou, como a tela faz. */
export async function confiarNo(app: App, pasta: string): Promise<void> {
  const pergunta = (await app.criarAssunto({ objetivo: 'x', repo: pasta, contaId: '' })).confianca;
  if (!pergunta) throw new Error(`o Quadro não perguntou sobre ${pasta}`);
  const r = await app.confianca.confiar(pergunta.pasta, pergunta.versao);
  if (!r.ok) throw new Error(r.mensagem);
}

/** Cria um worktree ligado em `<raiz>/.claude/worktrees/<nome>` com a branch dada. */
export async function criarWorktree(repo: RepoTeste, nome: string, branch = nome): Promise<string> {
  const caminho = path.join(repo.raiz, '.claude', 'worktrees', nome);
  await repo.git('worktree', 'add', '-q', '-b', branch, caminho);
  return caminho;
}

export const UUID_A = '11111111-1111-4111-8111-111111111111';
export const UUID_B = '22222222-2222-4222-8222-222222222222';
export const UUID_C = '33333333-3333-4333-8333-333333333333';
