import type { RepoIssues } from '../../../compartilhado/tipos.ts';

/** 't' mais itens, 'i' mais issues, 'p' mais PRs, 'a' mais antigos. */
export type ModoOrdem = 't' | 'i' | 'p' | 'a';

const maisAntigo = (r: RepoIssues) => Math.max(r.issueMaisAntiga ?? -1, r.prMaisAntigo ?? -1);

/** Ordena os repositórios sem alterar a lista recebida; o empate cai no nome. */
export function ordenarRepos(repos: RepoIssues[], modo: ModoOrdem): RepoIssues[] {
  const valor = (r: RepoIssues) => (modo === 'i' ? r.issues : modo === 'p' ? r.prs : modo === 'a' ? maisAntigo(r) : r.issues + r.prs);
  return [...repos].sort((a, b) => valor(b) - valor(a) || a.nomeCompleto.localeCompare(b.nomeCompleto));
}
