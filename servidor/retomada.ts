// Em que pasta retomar uma sessão. O `claude --resume <id>` procura a conversa na pasta de projeto do
// diretório em que roda: `projects/<caminho com tudo o que não é letra nem número trocado por "-">`.
// Uma sessão que nasceu em /repo e terminou em /repo/packages/api fica gravada na pasta de projeto de
// /repo, e é só a partir de /repo que o `--resume` a encontra.

import type { ResumoSessao } from './transcricao.ts';

/** Acima disto o Claude Code abrevia o nome da pasta de projeto, e o `resume` não acha a conversa copiada. */
export const LIMITE_NOME_DE_PROJETO = 200;

/** O nome que o Claude Code dá à pasta de projeto de um diretório. */
export function nomeDaPastaDeProjeto(cwd: string): string {
  return cwd.replace(/[^A-Za-z0-9]/g, '-');
}

/**
 * A pasta de onde retomar: a última, se a transcrição está na pasta de projeto dela; senão a primeira
 * (onde a sessão nasceu), se for a dela. Quando nenhuma das duas bate (caminho longo, que o Claude
 * Code abrevia, ou formato de outra versão), fica a última, como sempre foi.
 */
export function pastaDeRetomada(r: Pick<ResumoSessao, 'cwd' | 'cwdInicial' | 'pastaProjeto'>): string | null {
  if (r.cwd && nomeDaPastaDeProjeto(r.cwd) === r.pastaProjeto) return r.cwd;
  if (r.cwdInicial && nomeDaPastaDeProjeto(r.cwdInicial) === r.pastaProjeto) return r.cwdInicial;
  return r.cwd ?? r.cwdInicial;
}
