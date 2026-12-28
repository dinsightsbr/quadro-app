// O elo assunto ↔ issue. Funções puras, usadas pelo servidor (o quadro, "Novo assunto") e
// pela interface (o campo "Issue" do cartão). `repo` é sempre `dono/nome`, como o GitHub e o `RepoRef.chave`.

export type RefIssue = { repo: string; numero: number };

/**
 * De onde veio o elo, da mais forte para a mais fraca: a pessoa escreveu no cartão (`manual`), o assunto nasceu da issue
 * (`origem`: "Abrir assunto" na aba Issues ou "Novo assunto" com uma issue), a branch `tipo/<n>-nome` (`branch`) ou o
 * `Closes #n` / `Refs #n` de um PR do assunto (`pr`).
 */
export type FonteElo = 'manual' | 'origem' | 'branch' | 'pr';

const MAX_NOME = 44;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** O título em palavras de branch: sem acento, minúsculas, só letras e números, palavras inteiras até 44 caracteres. */
export function nomeCurto(titulo: string): string {
  const palavras = titulo.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let nome = '';
  for (const p of palavras) {
    const proximo = nome ? `${nome}-${p}` : p;
    if (proximo.length > MAX_NOME) break;
    nome = proximo;
  }
  return nome || 'item';
}

/** A branch de trabalho de uma issue: `tipo/<n>-nome` (docs num repositório de documentos; fix ou feat, pelo título). */
export function nomeDaBranch(o: { titulo: string; numero: number; docs: boolean }): string {
  const defeito = /corrig|consert|bug|erro|falha|fix|quebra/i.test(o.titulo);
  return `${o.docs ? 'docs' : defeito ? 'fix' : 'feat'}/${o.numero}-${nomeCurto(o.titulo)}`;
}

/** O prefixo das branches que o Quadro cria sem issue. */
const NAO_SAO_DE_ISSUE = new Set(['assunto']);

/** O número da issue numa branch `tipo/<n>-nome`; null fora do padrão. */
export function issueDaBranch(branch: string | null | undefined): number | null {
  const m = /^([a-z]+)\/(\d{1,9})-[A-Za-z0-9]/.exec(branch ?? '');
  if (!m || NAO_SAO_DE_ISSUE.has(m[1]!)) return null;
  const n = Number(m[2]);
  return n > 0 ? n : null;
}

const donoDe = (repo: string) => repo.slice(0, repo.indexOf('/'));

/** `#12`, `nome#12` ou `dono/nome#12` (e o link da issue), a partir do repositório em que o texto está. */
function refDe(bruto: string, repoPadrao: string): RefIssue | null {
  const link = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/issues\/(\d+)\/?$/.exec(bruto);
  const m = link ? [bruto, link[1]!, link[2]!] : /^((?:[A-Za-z0-9_.-]+\/)?[A-Za-z0-9_.-]*)#(\d+)$/.exec(bruto);
  if (!m) return null;
  const numero = Number(m[2]);
  if (!Number.isSafeInteger(numero) || numero <= 0) return null;
  const nome = m[1]!;
  const repo = !nome ? repoPadrao : nome.includes('/') ? nome : REPO.test(repoPadrao) ? `${donoDe(repoPadrao)}/${nome}` : '';
  return REPO.test(repo) ? { repo, numero } : null;
}

/** Palavras que ligam um PR a uma issue (as do GitHub, mais Refs e as em português). `#n` solto não conta. */
const LISTA_DE_REFS =
  /\b(?:closes|closed|close|fixes|fixed|fix|resolves|resolved|resolve|refs?|fecha|fecham)\b\s*:?\s*((?:(?:https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+|(?:[\w.-]+\/)?[\w.-]*#\d+)[ \t]*(?:,|\be\b|\band\b|&)?[ \t]*)+)/gi;
const UMA_REF = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+|(?:[\w.-]+\/)?[\w.-]*#\d+/g;

/** As issues que o título e o corpo de um PR de `repoPadrao` dizem fechar ou referir, na ordem em que aparecem. */
export function issuesDoTextoDoPr(texto: string, repoPadrao: string): RefIssue[] {
  const achadas: RefIssue[] = [];
  for (const lista of texto.matchAll(LISTA_DE_REFS)) {
    for (const bruto of lista[1]!.matchAll(UMA_REF)) {
      const ref = refDe(bruto[0], repoPadrao);
      if (ref && !achadas.some((a) => a.repo === ref.repo && a.numero === ref.numero)) achadas.push(ref);
    }
  }
  return achadas;
}

/**
 * O que a pessoa escreveu no campo "Issue": `#12` ou `12` (no repositório do assunto), `dono/nome#12` ou o link da
 * issue. null quando não dá para ler (ou quando é só o número e o assunto não tem repositório do GitHub).
 */
export function lerRefIssue(texto: string, repoDoAssunto: string | null): RefIssue | null {
  const t = texto.trim();
  if (/^\d+$/.test(t)) return refDe(`#${t}`, repoDoAssunto ?? '');
  return refDe(t, repoDoAssunto ?? '');
}

export const urlDaIssue = (r: RefIssue): string => `https://github.com/${r.repo}/issues/${r.numero}`;

/**
 * A issue do assunto, pela precedência: o que a pessoa escreveu (`manual`; null é "sem issue", e vence o que se acharia
 * sozinho), a origem, a branch e por último o PR. `undefined` numa fonte: ela não disse nada.
 */
export function escolherElo(f: { manual?: RefIssue | null; origem?: RefIssue | null; branch?: RefIssue | null; pr?: RefIssue | null }): (RefIssue & { fonte: FonteElo }) | null {
  if (f.manual === null) return null;
  for (const fonte of ['manual', 'origem', 'branch', 'pr'] as const) {
    const r = f[fonte];
    if (r) return { repo: r.repo, numero: r.numero, fonte };
  }
  return null;
}
