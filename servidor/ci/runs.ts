// Os runs em fila e em andamento de cada repositório com assunto vivo. Só leitura, por uma forma exata do gh:
//
//   gh run list --repo <dono/nome> --limit 40 --json databaseId,status,workflowName,headBranch,createdAt,startedAt
//
// Nada mais: nunca `gh run rerun`, `gh run cancel`, `gh workflow run`, `gh api` nem leitura de runner (que pede escopo
// de administração). Vai na fila de fundo do gh (atrás do que a pessoa pediu, no limite de 4 chamadas juntas), com cache
// de 2 min e meio por repositório, e só quando alguém pede (`GET /api/ci`): sem tela aberta, nada é lido. A leitura que
// falha é "não sei": fica o que já se sabia, com o erro, e nunca vira "nenhum run".

import { runsDoGh, type CiDaMaquina, type RunsDoRepo } from '../../compartilhado/ci.ts';
import type { Gh } from '../gh.ts';

/** Quantos runs a lista traz: os mais recentes. Com a lista cheia, pode haver run em fila mais antigo de fora. */
export const LIMITE_DE_RUNS = 40;
export const VALIDADE_DOS_RUNS_MS = 150_000;
const VALIDADE_DA_FALHA_MS = 60_000;
/** Quantos repositórios entram: os primeiros da lista (os com mais assuntos vivos). */
export const MAX_REPOS_DE_CI = 12;
/** Quantos runs de cada repositório vão para a tela. */
export const MAX_RUNS_NA_TELA = 12;
const PRAZO_MS = 20_000;
const CAMPOS = 'databaseId,status,workflowName,headBranch,createdAt,startedAt';

export const repoValido = (repo: unknown): repo is string => typeof repo === 'string' && /^[A-Za-z0-9][\w.-]{0,99}\/[A-Za-z0-9_.][\w.-]{0,99}$/.test(repo) && !repo.includes('..');

/** Os argumentos do gh para um repositório, e só estes. null: o nome não é `dono/nome`. */
export function argsDoRunList(repo: string): string[] | null {
  return repoValido(repo) ? ['run', 'list', '--repo', repo, '--limit', String(LIMITE_DE_RUNS), '--json', CAMPOS] : null;
}

export type DepsCi = {
  gh: Gh;
  agora: () => number;
  maquina: string;
  /** Os repositórios (`dono/nome`) com assunto vivo nesta máquina, do mais para o menos movimentado. */
  repos: () => string[];
  validadeMs?: number;
};

export function criarCi(d: DepsCi): { ler(): Promise<CiDaMaquina> } {
  const validade = d.validadeMs ?? VALIDADE_DOS_RUNS_MS;
  const guardados = new Map<string, { r: RunsDoRepo; ate: number }>();
  const emCurso = new Map<string, Promise<void>>();

  const vazio = (repo: string): RunsDoRepo => ({ repo, fila: 0, rodando: 0, runs: [], lidoEm: null, erro: null });

  async function lerUm(repo: string): Promise<void> {
    const antes = guardados.get(repo)?.r ?? vazio(repo);
    const args = argsDoRunList(repo);
    const resp = args ? await d.gh.json<unknown>(args, { fundo: true, timeoutMs: PRAZO_MS }).catch((e: unknown) => ({ ok: false as const, erro: e instanceof Error ? e.message : 'o gh falhou' })) : { ok: false as const, erro: 'nome de repositório inválido' };
    const runs = resp.ok ? runsDoGh(resp.dados, repo) : null;
    if (!runs) {
      // Do erro do gh fica só a primeira linha, curta: é texto de fora.
      const erro = (resp.ok ? 'a resposta do gh não é uma lista de runs' : resp.erro).split('\n')[0]!.slice(0, 200);
      guardados.set(repo, { r: { ...antes, erro }, ate: d.agora() + VALIDADE_DA_FALHA_MS });
      return;
    }
    const cheia = Array.isArray(resp.ok ? resp.dados : null) && (resp as { dados: unknown[] }).dados.length >= LIMITE_DE_RUNS;
    guardados.set(repo, {
      r: {
        repo,
        fila: runs.filter((x) => x.estado === 'fila').length,
        rodando: runs.filter((x) => x.estado === 'rodando').length,
        runs: runs.slice(0, MAX_RUNS_NA_TELA),
        ...(cheia ? { cortada: true as const } : {}),
        lidoEm: new Date(d.agora()).toISOString(),
        erro: null,
      },
      ate: d.agora() + validade,
    });
  }

  return {
    async ler() {
      const repos = [...new Set(d.repos().filter(repoValido))].slice(0, MAX_REPOS_DE_CI);
      // O repositório que não tem mais assunto vivo sai do cache: nada continua sendo lido por ele.
      for (const repo of guardados.keys()) if (!repos.includes(repo)) guardados.delete(repo);
      const esperas: Promise<void>[] = [];
      for (const repo of repos) {
        const g = guardados.get(repo);
        if (g && d.agora() < g.ate) continue;
        let p = emCurso.get(repo);
        if (!p) {
          p = lerUm(repo).finally(() => emCurso.delete(repo));
          emCurso.set(repo, p);
        }
        esperas.push(p);
      }
      await Promise.all(esperas);
      return { maquina: d.maquina, lidoEm: new Date(d.agora()).toISOString(), repos: repos.map((repo) => guardados.get(repo)?.r ?? vazio(repo)) };
    },
  };
}
