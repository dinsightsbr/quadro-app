// Um checkout do Quadro de mentira para "Atualizar": `git`, `npm` e `systemctl` que só respondem o que a cena pede e
// anotam cada chamada. Nada roda de verdade.

import type { OpcoesRodar, ResultadoComando, Rodar } from '../servidor/exec.ts';

export const COMMIT_A = 'a'.repeat(40);
export const COMMIT_B = 'b'.repeat(40);

export type Cena = {
  branch?: string | null;
  status?: string;
  head?: string;
  origem?: string;
  /** O HEAD é ancestral da origin/main (fast-forward). */
  ancestral?: boolean;
  arquivos?: string[];
  semOrigin?: boolean;
  fetchFalha?: boolean;
  ciFalha?: boolean;
  buildFalha?: string;
  /** O build falha só na primeira vez (a volta para a versão de antes compila). */
  buildFalhaUmaVez?: boolean;
  systemctlFalha?: boolean;
};

export type Chamada = { cmd: string; args: string[]; cwd?: string; env?: Record<string, string> };

/** `bin`: os nomes com que o git, o npm e o systemctl chegam (no app, os de `QUADRO_GIT`, `QUADRO_NPM` e `QUADRO_SYSTEMCTL`). */
export function cenaDeAtualizar(c: Cena = {}, bin = { git: 'git', npm: 'npm', systemctl: 'systemctl' }) {
  const chamadas: Chamada[] = [];
  let head = c.head ?? COMMIT_A;
  const origem = c.origem ?? COMMIT_B;
  let builds = 0;
  const ok = (saida = ''): ResultadoComando => ({ codigo: 0, saida, erro: '' });
  const falha = (erro: string, codigo = 1): ResultadoComando => ({ codigo, saida: '', erro });
  const rodar: Rodar = async (cmd: string, args: string[], o: OpcoesRodar = {}) => {
    const nome = cmd === bin.git ? 'git' : cmd === bin.npm ? 'npm' : cmd === bin.systemctl ? 'systemctl' : cmd;
    chamadas.push({ cmd: nome, args, ...(o.cwd ? { cwd: o.cwd } : {}), ...(o.env ? { env: o.env } : {}) });
    if (nome === 'git') {
      const [a0, a1, a2] = args;
      if (a0 === 'rev-parse' && a1 === 'HEAD') return ok(`${head}\n`);
      if (a0 === 'rev-parse' && a2 === 'origin/main^{commit}') return c.semOrigin ? falha('') : ok(`${origem}\n`);
      if (a0 === 'symbolic-ref') return c.branch === null ? falha('', 1) : ok(`${c.branch ?? 'main'}\n`);
      if (a0 === 'status') return ok(c.status ?? '');
      if (a0 === 'remote') return ok(c.semOrigin ? '' : 'origin\n');
      if (a0 === 'log') return ok('2026-12-01T10:00:00-03:00\n');
      if (a0 === 'rev-list') return ok(head === origem ? '0\n' : '3\n');
      if (a0 === 'fetch') return c.fetchFalha ? falha('fatal: unable to access the remote\nmais uma linha') : ok();
      if (a0 === 'merge-base') return c.ancestral === false ? falha('', 1) : ok();
      if (a0 === 'diff') return ok((c.arquivos ?? ['web/src/App.tsx']).join('\n'));
      if (a0 === 'merge' || a0 === 'reset') {
        head = args.at(-1)!;
        return ok();
      }
      return falha(`git de mentira: ${args.join(' ')}`, 128);
    }
    if (nome === 'npm' && args[0] === 'ci') return c.ciFalha ? falha('npm ERR! code E404') : ok();
    if (nome === 'npm' && args[0] === 'run') {
      builds += 1;
      const falhou = c.buildFalha && (!c.buildFalhaUmaVez || builds === 1);
      return falhou ? { codigo: 2, saida: c.buildFalha!, erro: '' } : ok();
    }
    if (nome === 'systemctl') return c.systemctlFalha ? falha('Failed to connect to bus') : ok();
    return falha(`comando inesperado: ${cmd} ${args.join(' ')}`, 127);
  };
  const linhas = () => chamadas.map((x) => `${x.cmd} ${x.args.join(' ')}`);
  return { rodar, chamadas, linhas, head: () => head };
}
