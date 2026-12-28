// Issues e PRs, sem tela: a lista única (todos os repositórios, do item mais antigo para o mais novo) e os
// cinco contadores do topo. Só com o que a tela já lê: o painel do gh (`/api/issues`) e o status dos PRs que os assuntos
// do quadro trazem (`Assunto.prs`, o mesmo do cartão). O gh do painel não diz CI nem revisão; por isso:
// - CI vermelho: PR cujo status conhecido tem os checks falhando;
// - Esperando revisão: PR fora de rascunho, sem CI vermelho nem rodando conhecido, e ainda não aprovado;
// - Esperando você: PR aprovado e verde, que só falta o merge.

import type { ItemGh, PainelIssues, RepoIssues, StatusPr } from '../../../compartilhado/tipos.ts';

export type IdContador = 'issues' | 'prs' | 'revisao' | 'ci' | 'voce';
export type ItemDaLista = ItemGh & { repo: string; repoNome: string; temCheckout: boolean; status: StatusPr | null };

export const CONTADORES: { id: IdContador; nome: string; explica: string; cor: string }[] = [
  { id: 'issues', nome: 'Issues abertas', explica: 'tarefas escritas no GitHub que ainda não acabaram', cor: 'var(--iss)' },
  { id: 'prs', nome: 'PRs abertos', explica: 'código esperando merge', cor: 'var(--pr)' },
  { id: 'revisao', nome: 'Esperando revisão', explica: 'PR fora de rascunho, sem CI vermelho e sem aprovação conhecida', cor: 'var(--accent)' },
  { id: 'ci', nome: 'CI vermelho', explica: 'PR com teste ou lint falhando (dos que o quadro acompanha)', cor: 'var(--bad)' },
  { id: 'voce', nome: 'Esperando você', explica: 'PR aprovado e verde, que só falta o merge', cor: 'var(--warn)' },
];

const chave = (repo: string, numero: number) => `${repo.toLowerCase()}#${numero}`;

export function montarLista(painel: PainelIssues | null, statusPrs: StatusPr[]): ItemDaLista[] {
  const porUrl = new Map<string, StatusPr>();
  const porNumero = new Map<string, StatusPr>();
  for (const s of statusPrs) {
    porUrl.set(s.url, s);
    porNumero.set(chave(s.repo, s.numero), s);
  }
  const l: ItemDaLista[] = [];
  for (const r of painel?.repos ?? [])
    for (const i of r.itens)
      l.push({ ...i, repo: r.nomeCompleto, repoNome: r.nome, temCheckout: r.temCheckout, status: i.tipo === 'pr' ? (porUrl.get(i.url) ?? porNumero.get(chave(r.nomeCompleto, i.numero)) ?? null) : null });
  return l.sort((a, b) => b.dias - a.dias || a.repo.localeCompare(b.repo) || a.numero - b.numero);
}

/** Por que o PR espera a pessoa; null quando não espera (a issue nunca espera por si). */
export function esperaVoce(i: ItemDaLista): string | null {
  return i.tipo === 'pr' && i.status?.situacao === 'aprovado' && i.status.checks !== 'falhando' && i.status.checks !== 'rodando' ? 'aprovado e verde: falta o merge' : null;
}

const NO_FILTRO: Record<IdContador, (i: ItemDaLista) => boolean> = {
  issues: (i) => i.tipo === 'issue',
  prs: (i) => i.tipo === 'pr',
  revisao: (i) => i.tipo === 'pr' && !i.rascunho && i.status?.checks !== 'falhando' && i.status?.checks !== 'rodando' && i.status?.situacao !== 'aprovado',
  ci: (i) => i.tipo === 'pr' && i.status?.checks === 'falhando',
  voce: (i) => esperaVoce(i) !== null,
};

export const filtrar = (l: ItemDaLista[], c: IdContador | null) => (c ? l.filter(NO_FILTRO[c]) : l);

export function contar(l: ItemDaLista[]): Record<IdContador, number> {
  return { issues: filtrar(l, 'issues').length, prs: filtrar(l, 'prs').length, revisao: filtrar(l, 'revisao').length, ci: filtrar(l, 'ci').length, voce: filtrar(l, 'voce').length };
}

/** Quantos de cada repositório há na lista (a do filtro atual), na ordem do painel. */
export function porRepo(l: ItemDaLista[], repos: RepoIssues[]): { repo: string; nome: string; n: number }[] {
  return repos.map((r) => ({ repo: r.nomeCompleto, nome: r.nome, n: l.filter((i) => i.repo === r.nomeCompleto).length }));
}

/** O estado da linha em palavras: o que se sabe do PR, ou só que a issue está aberta. */
export function estadoDaLinha(i: ItemDaLista): { texto: string; tom: 'ok' | 'aviso' | 'ruim' | 'neutro' } {
  const voce = esperaVoce(i);
  if (i.tipo === 'issue') return { texto: 'Aberta', tom: 'neutro' };
  if (i.rascunho) return { texto: 'Rascunho', tom: 'neutro' };
  if (i.status?.checks === 'falhando') return { texto: 'CI vermelho', tom: 'ruim' };
  if (i.status?.checks === 'rodando') return { texto: 'CI rodando', tom: 'neutro' };
  if (voce) return { texto: 'Aprovado: falta o merge', tom: 'aviso' };
  if (i.status?.checks === 'passando') return { texto: 'CI verde · esperando revisão', tom: 'ok' };
  return { texto: 'Esperando revisão', tom: 'neutro' };
}
