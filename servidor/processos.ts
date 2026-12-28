import fs from 'node:fs/promises';
import path from 'node:path';
import type { Rodar } from './exec.ts';

export type ProcessoClaude = {
  pid: number;
  /** Sessão dada na linha de comando (`--resume`, `-r` ou `--session-id`), quando há. */
  sessionId: string | null;
  cwd: string | null;
  /** Rodando com `-p`/`--print`. */
  headless: boolean;
};

/** Uma sessão "parece ativa" quando a transcrição foi gravada dentro desta janela. */
export const JANELA_ATIVA_MS = 2 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ehUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v);
}

/**
 * Se a linha de comando é do Claude Code, devolve o trecho dos argumentos; senão, null.
 * O binário pode estar num caminho com espaço (`…/Application Support/Claude/claude-code/<versão>/claude`).
 * O invólucro `disclaimer -- …/claude …` do app não conta: o filho dele é o processo de verdade.
 */
function argumentosDoClaude(cmd: string): string | null {
  const npm = /^(?:\S*\/)?node\s+\S*claude-code\/cli\.js(?=\s|$)/.exec(cmd);
  if (npm) return cmd.slice(npm[0].length);
  const m = /(^|\/)claude(?=\s|$)/.exec(cmd);
  if (!m) return null;
  const antes = cmd.slice(0, m.index);
  if (antes !== '' && !antes.startsWith('/')) return null; // "cat notas/claude"
  if (/\s[-/]/.test(antes)) return null; // claude é argumento de outro programa
  return cmd.slice(m.index + m[0].length);
}

/** Lê a saída de `ps -axo pid=,command=` e devolve só os processos do Claude Code. */
export function analisarPs(saida: string): Omit<ProcessoClaude, 'cwd'>[] {
  const processos: Omit<ProcessoClaude, 'cwd'>[] = [];
  for (const linha of saida.split('\n')) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(linha);
    if (!m) continue;
    const args = argumentosDoClaude(m[2]!.trim());
    if (args === null) continue;
    const tokens = args.trim().split(/\s+/).filter(Boolean);
    // `--resume <a> --fork-session --session-id <b>` (filha bifurcada pelo SDK): a sessão deste processo é a
    // nova (b). A retomada (a) só emprestou o histórico e não está aberta aqui.
    let primeira: string | null = null;
    let propria: string | null = null;
    for (let i = 0; i < tokens.length; i += 1) {
      const t = tokens[i]!;
      const igual = /^--(resume|session-id)=(.+)$/.exec(t);
      const flag = igual ? `--${igual[1]}` : t === '--resume' || t === '-r' || t === '--session-id' ? t : null;
      const valor = igual ? igual[2] : tokens[i + 1];
      if (!flag || !ehUuid(valor)) continue;
      primeira ??= valor;
      if (flag === '--session-id') propria ??= valor;
    }
    const sessionId = tokens.includes('--fork-session') ? propria : primeira;
    processos.push({ pid: Number(m[1]), sessionId, headless: tokens.includes('-p') || tokens.includes('--print') });
  }
  return processos;
}

/**
 * A saída do `lsof` que vale, ou null. O código 1 vale (algum processo terminou ou é de outro usuário, e o lsof responde
 * pelos outros); o resto não. Saída que não termina em fim de linha está pela metade: o `rodar` devolve o que saiu até o
 * corte no prazo (código 124), e o último caminho chegaria cortado.
 */
export function saidaInteiraDoLsof(r: { codigo: number; saida: string }): string | null {
  if (r.codigo !== 0 && r.codigo !== 1) return null;
  return r.saida === '' || r.saida.endsWith('\n') ? r.saida : null;
}

/**
 * O ambiente acrescentado a todo `lsof`: com o locale C (servidor lançado sem `LANG`), o `lsof` escreve cada byte fora
 * do ASCII como `\xNN`, e a pasta com acento nunca bate com a do worktree. `LC_ALL` vale sobre `LANG` e `LC_CTYPE`;
 * `C.UTF-8` existe no macOS e no Linux.
 */
export const AMBIENTE_DO_LSOF: Readonly<Record<string, string>> = { LC_ALL: 'C.UTF-8' };

/** Nome que o `lsof` escreveu com `\xNN`: o locale pedido faltou ou o caminho não é UTF-8. Não dá para saber a pasta. */
export const nomeEscapadoPeloLsof = (nome: string): boolean => /\\x[0-9a-fA-F]{2}/.test(nome);

/**
 * Lê a saída de `lsof -a -d cwd -p <pids> -Fpn`: a pasta de trabalho de cada processo. A pasta escapada (`\xNN`) fica de
 * fora: o processo sem pasta é "não sei", nunca uma pasta que não bate com nada.
 */
export function analisarLsof(saida: string): Map<number, string> {
  const pastas = new Map<number, string>();
  let pid: number | null = null;
  for (const linha of saida.split('\n')) {
    if (linha.startsWith('p')) pid = Number(linha.slice(1)) || null;
    else if (linha.startsWith('n') && pid !== null && !pastas.has(pid)) {
      if (!nomeEscapadoPeloLsof(linha)) pastas.set(pid, linha.slice(1));
      pid = null;
    }
  }
  return pastas;
}

/**
 * Processos do Claude Code em execução, com a pasta de trabalho de cada um.
 * Usa só `ps` (linha de comando) e `lsof` (pasta) ou, no Linux, o mesmo pelo `/proc` (`cmdline` e `cwd`): o
 * ambiente dos processos nunca é lido.
 */
export async function listarProcessos(rodar: Rodar, bin: { ps: string; lsof: string } = { ps: 'ps', lsof: 'lsof' }, proc: string | null = null): Promise<ProcessoClaude[]> {
  return (await lerProcessos(rodar, bin, proc)).processos;
}

export type LeituraProcessos = {
  processos: ProcessoClaude[];
  /**
   * false quando o `ps` falhou ou algum processo vivo ficou sem pasta conhecida (o `lsof` falhou ou
   * passou do tempo). Quem decide algo destrutivo pela ausência de processo não pode confiar na lista.
   */
  confiavel: boolean;
};

/** O `ps` não respondeu: a lista está vazia por isso, e não porque não há processo. */
export const psFalhou = (l: LeituraProcessos): boolean => !l.confiavel && l.processos.length === 0;

/** O `/proc` do Linux, onde a linha de comando e a pasta de cada processo estão sem depender de `ps` nem de `lsof`. */
export const PROC_DO_LINUX = '/proc';

/**
 * Linux sem o `ps`: a linha de comando de cada processo está em `<proc>/<pid>/cmdline`, com os argumentos
 * separados por NUL. null quando o `/proc` não dá para listar ("não sei"). O ambiente (`environ`) nunca é lido.
 */
async function listarPeloProc(proc: string): Promise<Omit<ProcessoClaude, 'cwd'>[] | null> {
  let nomes: string[];
  try {
    nomes = await fs.readdir(proc);
  } catch {
    return null;
  }
  const linhas: string[] = [];
  for (const nome of nomes) {
    if (!/^\d+$/.test(nome)) continue;
    // Processo que terminou no meio da leitura, ou thread do kernel (sem linha de comando): fica de fora.
    const bruto = await fs.readFile(path.join(proc, nome, 'cmdline'), 'utf8').catch(() => '');
    const comando = bruto.replace(/\0+$/, '').replace(/[\0\r\n]/g, ' ');
    if (comando) linhas.push(`${nome} ${comando}`);
  }
  return analisarPs(linhas.join('\n'));
}

/**
 * A pasta de trabalho pelo link `<proc>/<pid>/cwd`. null quando o processo já saiu ou é de outro usuário.
 * Pasta apagada com o processo dentro vem do kernel com " (deleted)" no fim: sai sem ele, a não ser que exista
 * mesmo uma pasta com esse nome.
 */
async function pastaPeloProc(proc: string, pid: number): Promise<string | null> {
  let alvo: string;
  try {
    alvo = await fs.readlink(path.join(proc, String(pid), 'cwd'));
  } catch {
    return null;
  }
  const APAGADA = ' (deleted)';
  if (!alvo.endsWith(APAGADA)) return alvo;
  return (await fs.stat(alvo).then(() => true, () => false)) ? alvo : alvo.slice(0, -APAGADA.length);
}

/**
 * Como `listarProcessos`, mas dizendo se a leitura está completa. `proc` é o `/proc` do Linux (`PROC_DO_LINUX`;
 * null fora dele): lá a pasta de cada processo vem de `/proc/<pid>/cwd`, e o `lsof`, que falta em instalação
 * mínima do Ubuntu, só é chamado para o que o `/proc` não respondeu; se o `ps` falha, a lista vem de
 * `/proc/<pid>/cmdline`. No macOS nada muda: `ps` e `lsof`.
 */
export async function lerProcessos(rodar: Rodar, bin: { ps: string; lsof: string } = { ps: 'ps', lsof: 'lsof' }, proc: string | null = null): Promise<LeituraProcessos> {
  const listar = async (): Promise<Omit<ProcessoClaude, 'cwd'>[] | null> => {
    const ps = await rodar(bin.ps, ['-axo', 'pid=,command='], { timeoutMs: 10_000 });
    if (ps.codigo === 0) return analisarPs(ps.saida);
    return proc ? listarPeloProc(proc) : null;
  };
  const achados = await listar();
  if (achados === null) return { processos: [], confiavel: false };
  if (achados.length === 0) return { processos: [], confiavel: true };
  const pastas = new Map<number, string>();
  if (proc) {
    for (const p of achados) {
      const pasta = await pastaPeloProc(proc, p.pid);
      if (pasta !== null) pastas.set(p.pid, pasta);
    }
  }
  const faltam = achados.filter((p) => !pastas.has(p.pid));
  if (faltam.length > 0) {
    // O lsof sai com código 1 quando um dos pids já terminou, mesmo respondendo pelos outros: vale a saída. A saída
    // cortada no prazo não vale (`saidaInteiraDoLsof`): aí os processos ficam sem pasta, e a leitura, "não sei".
    const lsof = await rodar(bin.lsof, ['-a', '-d', 'cwd', '-p', faltam.map((p) => p.pid).join(','), '-Fpn'], { timeoutMs: 10_000, env: { ...AMBIENTE_DO_LSOF } });
    for (const [pid, pasta] of analisarLsof(saidaInteiraDoLsof(lsof) ?? '')) if (!pastas.has(pid)) pastas.set(pid, pasta);
  }
  const processos = achados.map((p) => ({ ...p, cwd: pastas.get(p.pid) ?? null }));
  const semPasta = processos.filter((p) => p.cwd === null);
  if (semPasta.length === 0) return { processos, confiavel: true };
  // Processo sem pasta: ou terminou entre as duas leituras (não conta), ou nem o /proc nem o lsof responderam por ele.
  const depois = await listar();
  if (depois === null) return { processos, confiavel: false };
  const vivos = new Set(depois.map((p) => p.pid));
  return { processos: processos.filter((p) => p.cwd !== null || vivos.has(p.pid)), confiavel: !semPasta.some((p) => vivos.has(p.pid)) };
}

export type UsoDaSessao = { emUso: boolean; motivo: string | null };

/**
 * A sessão está em uso? É uma aproximação: pelo id na linha de comando, pela gravação recente da transcrição ou por um
 * processo sem id aberto na mesma pasta.
 */
export function sessaoEmUso(
  s: { sessionId: string; cwd: string | null; mtimeMs: number; maisRecenteDoCwd: boolean },
  processos: ProcessoClaude[],
  agora: number,
): UsoDaSessao {
  const explicito = processos.find((p) => p.sessionId === s.sessionId);
  if (explicito) return { emUso: true, motivo: `o processo ${explicito.pid} do Claude Code está com esta sessão aberta` };
  if (agora - s.mtimeMs < JANELA_ATIVA_MS) return { emUso: true, motivo: 'a transcrição foi gravada há menos de 2 minutos' };
  if (s.cwd && s.maisRecenteDoCwd) {
    const naPasta = processos.find((p) => !p.sessionId && p.cwd === s.cwd);
    if (naPasta) {
      return { emUso: true, motivo: `o processo ${naPasta.pid} do Claude Code está aberto na mesma pasta e esta é a conversa mais recente dela` };
    }
  }
  return { emUso: false, motivo: null };
}

/** Processos cuja pasta de trabalho é o caminho dado ou fica dentro dele. */
export function processosDentro(processos: ProcessoClaude[], caminho: string): ProcessoClaude[] {
  const base = caminho.replace(/\/+$/, '');
  return processos.filter((p) => p.cwd !== null && (p.cwd === base || p.cwd.startsWith(`${base}/`)));
}
