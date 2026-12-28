import path from 'node:path';
import { limitador, type Rodar } from './exec.ts';

export type RepoInfo = {
  /** 'dono/nome' com remoto origin; 'local:<raiz>' sem remoto; 'pasta:<cwd>' fora do git; 'sem-pasta'. */
  chave: string;
  nome: string;
  dono: string | null;
  /** Checkout principal do repositório. */
  raiz: string | null;
  /** Raiz do worktree em que o cwd está (null quando a pasta já não existe). */
  topo: string | null;
  /** O cwd fica num worktree ligado, e não no checkout principal. */
  ehWorktree: boolean;
};

const SEM_PASTA: RepoInfo = { chave: 'sem-pasta', nome: 'Sem pasta', dono: null, raiz: null, topo: null, ehWorktree: false };
const MARCA_WORKTREES = '/.claude/worktrees/';
const TTL_PADRAO_MS = 10 * 60 * 1000;
const GIT_SIMULTANEOS = 8;

/** `dono/nome` a partir da URL do remoto, em https, ssh ou no formato scp (`git@host:dono/nome.git`). */
export function analisarRemoto(url: string): { dono: string; nome: string } | null {
  const u = url.trim();
  const m =
    /^(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?[^/\s]+\/(?:.*\/)?([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(u) ??
    /^[^@\s/]+@[^:\s/]+:(?:.*\/)?([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(u);
  return m ? { dono: m[1]!, nome: m[2]! } : null;
}

/** O repositório principal de um worktree do Claude Code, só pelo caminho: `/x/repo/.claude/worktrees/y` → `/x/repo`. */
export function raizPorCaminho(cwd: string): string | null {
  const i = cwd.indexOf(MARCA_WORKTREES);
  return i > 0 ? cwd.slice(0, i) : null;
}

/** Descobre e guarda em cache o repositório de cada pasta de sessão. Só lê (`git rev-parse` e `git remote get-url`). */
export class Repositorios {
  private readonly cache = new Map<string, { info: RepoInfo; ate: number }>();
  private readonly emCurso = new Map<string, Promise<RepoInfo>>();
  private readonly limitar = limitador(GIT_SIMULTANEOS);
  private readonly rodar: Rodar;
  private readonly git: string;
  private readonly ttlMs: number;
  private readonly agora: () => number;

  constructor(rodar: Rodar, git = 'git', ttlMs = TTL_PADRAO_MS, agora: () => number = Date.now) {
    this.rodar = rodar;
    this.git = git;
    this.ttlMs = ttlMs;
    this.agora = agora;
  }

  /** O que já se sabe do cwd, sem chamar o git (mesmo que o prazo do cache tenha vencido). */
  emCache(cwd: string | null): RepoInfo | undefined {
    if (!cwd) return SEM_PASTA;
    return this.cache.get(cwd)?.info;
  }

  detectar(cwd: string | null): Promise<RepoInfo> {
    if (!cwd) return Promise.resolve(SEM_PASTA);
    const guardado = this.cache.get(cwd);
    if (guardado && this.agora() <= guardado.ate) return Promise.resolve(guardado.info);
    let p = this.emCurso.get(cwd);
    if (!p) {
      p = this.limitar(() => this.descobrir(cwd))
        .then((info) => {
          this.cache.set(cwd, { info, ate: this.agora() + this.ttlMs });
          return info;
        })
        .finally(() => this.emCurso.delete(cwd));
      this.emCurso.set(cwd, p);
    }
    return p;
  }

  async detectarVarios(cwds: (string | null)[]): Promise<void> {
    await Promise.all([...new Set(cwds)].map((c) => this.detectar(c)));
  }

  /** Checkouts principais já vistos de um repositório `dono/nome`. */
  checkouts(chave: string): string[] {
    const raizes = new Set<string>();
    for (const { info } of this.cache.values()) {
      if (info.chave === chave && info.raiz) raizes.add(info.raiz);
    }
    return [...raizes];
  }

  private async topoERaiz(pasta: string): Promise<{ topo: string; raiz: string } | null> {
    const r = await this.rodar(this.git, ['-C', pasta, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'], { timeoutMs: 10_000 });
    if (r.codigo !== 0) return null;
    const [topo, comum] = r.saida.split('\n').map((l) => l.trim());
    if (!topo || !comum) return null;
    return { topo, raiz: path.basename(comum) === '.git' ? path.dirname(comum) : topo };
  }

  private async descobrir(cwd: string): Promise<RepoInfo> {
    let topo: string | null = null;
    let raiz: string | null = null;
    const direto = await this.topoERaiz(cwd);
    if (direto) {
      topo = direto.topo;
      raiz = direto.raiz;
    } else {
      // A pasta sumiu (worktree removido) ou não é git: tenta o repositório principal pelo caminho.
      const candidata = raizPorCaminho(cwd);
      const principal = candidata ? await this.topoERaiz(candidata) : null;
      if (principal) raiz = principal.raiz;
    }
    if (!raiz) return { chave: `pasta:${cwd}`, nome: path.basename(cwd) || cwd, dono: null, raiz: null, topo: null, ehWorktree: false };

    const remoto = await this.rodar(this.git, ['-C', raiz, 'remote', 'get-url', 'origin'], { timeoutMs: 10_000 });
    const origem = remoto.codigo === 0 ? analisarRemoto(remoto.saida) : null;
    return {
      chave: origem ? `${origem.dono}/${origem.nome}` : `local:${raiz}`,
      nome: origem ? origem.nome : path.basename(raiz),
      dono: origem ? origem.dono : null,
      raiz,
      topo,
      ehWorktree: topo !== raiz,
    };
  }
}
