import type { Assunto } from '../../../compartilhado/tipos.ts';

/** Minúsculas e sem acento, para a busca não depender de como o texto foi digitado. */
function normalizar(txt: string): string {
  return txt
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/** O assunto casa com o termo? Procura em título, objetivo, repositório e branch. Termo vazio casa tudo. */
export function casa(a: Pick<Assunto, 'titulo' | 'objetivo' | 'repo' | 'branch'>, termo: string): boolean {
  const palavras = normalizar(termo).split(/\s+/).filter(Boolean);
  if (!palavras.length) return true;
  const onde = normalizar([a.titulo, a.objetivo ?? '', a.repo.nome, a.repo.chave, a.branch ?? ''].join('\n'));
  return palavras.every((p) => onde.includes(p));
}
