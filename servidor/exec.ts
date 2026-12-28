import { execFile } from 'node:child_process';

export type ResultadoComando = { codigo: number; saida: string; erro: string };

export type OpcoesRodar = {
  cwd?: string;
  timeoutMs?: number;
  /** Variáveis acrescentadas às do processo. */
  env?: Record<string, string>;
  /** O ambiente inteiro do comando, sem herdar nada do servidor (vale sobre `env`). */
  envExato?: Record<string, string>;
  /** Chamado com o pid logo que o processo nasce (a produção grava, para achá-lo se o servidor cair no meio). */
  aoIniciar?: (pid: number) => void;
};

export type Rodar = (cmd: string, args: string[], o?: OpcoesRodar) => Promise<ResultadoComando>;

const TEMPO_PADRAO_MS = 30_000;
const SAIDA_MAXIMA = 64 * 1024 * 1024;

/**
 * Roda um comando sem shell (os argumentos chegam literais, sem interpretação). Nunca lança:
 * falha vira código diferente de zero (127 quando o comando não existe).
 */
export const rodar: Rodar = (cmd, args, o = {}) =>
  new Promise((resolve) => {
    const filho = execFile(
      cmd,
      args,
      {
        cwd: o.cwd,
        timeout: o.timeoutMs ?? TEMPO_PADRAO_MS,
        maxBuffer: SAIDA_MAXIMA,
        encoding: 'utf8',
        env: o.envExato ?? (o.env ? { ...process.env, ...o.env } : process.env),
      },
      (falha, saida, erro) => {
        if (!falha) {
          resolve({ codigo: 0, saida, erro });
          return;
        }
        const f = falha as NodeJS.ErrnoException & { code?: unknown; killed?: boolean };
        let codigo = 1;
        if (typeof f.code === 'number') codigo = f.code;
        else if (f.code === 'ENOENT' || f.code === 'EACCES') codigo = 127;
        else if (f.killed) codigo = 124;
        resolve({ codigo, saida: saida ?? '', erro: erro || f.message });
      },
    );
    if (filho.pid !== undefined && o.aoIniciar) {
      try {
        o.aoIniciar(filho.pid);
      } catch {
        // quem ouve não derruba o comando
      }
    }
  });

/**
 * Devolve uma função que roda tarefas com no máximo `max` ao mesmo tempo, na ordem de chegada.
 * Tarefa marcada como `fundo` só roda quando não há outra esperando: uma leva de consultas automáticas não segura o que
 * a pessoa pediu.
 */
export function limitador(max: number): <T>(fn: () => Promise<T>, o?: { fundo?: boolean }) => Promise<T> {
  let ativos = 0;
  const frente: (() => void)[] = [];
  const fundo: (() => void)[] = [];
  const proximo = () => {
    if (ativos >= max) return;
    const liberar = frente.shift() ?? fundo.shift();
    if (liberar) {
      ativos += 1;
      liberar();
    }
  };
  return <T>(fn: () => Promise<T>, o: { fundo?: boolean } = {}) =>
    new Promise<T>((resolve, reject) => {
      (o.fundo ? fundo : frente).push(() => {
        fn()
          .then(resolve, reject)
          .finally(() => {
            ativos -= 1;
            proximo();
          });
      });
      proximo();
    });
}

/** Cache em memória com validade. */
export class CacheTtl<T> {
  private readonly dados = new Map<string, { valor: T; ate: number }>();
  private readonly ttlMs: number;
  private readonly agora: () => number;

  constructor(ttlMs: number, agora: () => number = Date.now) {
    this.ttlMs = ttlMs;
    this.agora = agora;
  }

  obter(chave: string): T | undefined {
    const item = this.dados.get(chave);
    if (!item) return undefined;
    if (this.agora() > item.ate) {
      this.dados.delete(chave);
      return undefined;
    }
    return item.valor;
  }

  definir(chave: string, valor: T, ttlMs: number = this.ttlMs): void {
    this.dados.set(chave, { valor, ate: this.agora() + ttlMs });
  }

  apagar(chave: string): void {
    this.dados.delete(chave);
  }

  limpar(): void {
    this.dados.clear();
  }
}
