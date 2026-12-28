// Aba Issues e PRs: tudo o que está aberto nos repositórios com checkout nesta máquina, buscado pelo `gh` (a única rede
// do Quadro), com a idade calculada aqui.

import type { Faixas, IssueParaAssunto, ItemGh, PainelIssues, RepoIssues } from '../compartilhado/tipos.ts';
import { repoValido } from './ci/runs.ts';
import type { Gh } from './gh.ts';

export type ItemBruto = {
  tipo: 'issue' | 'pr';
  numero: number;
  titulo: string;
  url: string;
  criadoEm: string;
  /** dono/nome */
  repo: string;
  rascunho: boolean;
  rotulos?: string[];
};

const DIA_MS = 24 * 3_600_000;
const TTL_ISSUES_MS = 5 * 60_000;

/** Faixa de idade: 0 até 7 dias, 1 de 8 a 30, 2 de 31 a 90, 3 mais de 90. */
export function faixaDeIdade(dias: number): 0 | 1 | 2 | 3 {
  if (dias <= 7) return 0;
  if (dias <= 30) return 1;
  if (dias <= 90) return 2;
  return 3;
}

/** Dias inteiros desde a criação (nunca negativo). */
export function diasDesde(criadoEm: string, agora: number): number {
  const t = Date.parse(criadoEm);
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.floor((agora - t) / DIA_MS));
}

/** Junta os itens por repositório, com contagens, faixas de idade e os mais antigos. */
export function agregarIssues(itens: ItemBruto[], agora: number, loginPessoal: string): Pick<PainelIssues, 'totais' | 'repos'> {
  const repos = new Map<string, RepoIssues>();
  const todos: (ItemGh & { repo: string })[] = [];
  for (const b of itens) {
    const [dono = '', nome = b.repo] = b.repo.split('/');
    let r = repos.get(b.repo);
    if (!r) {
      r = {
        nome,
        nomeCompleto: b.repo,
        dono,
        pessoal: dono.toLowerCase() === loginPessoal.toLowerCase(),
        issues: 0,
        prs: 0,
        faixasIssues: [0, 0, 0, 0],
        faixasPrs: [0, 0, 0, 0],
        issueMaisAntiga: null,
        prMaisAntigo: null,
        itens: [],
        temCheckout: false,
      };
      repos.set(b.repo, r);
    }
    const dias = diasDesde(b.criadoEm, agora);
    const item: ItemGh = { tipo: b.tipo, numero: b.numero, titulo: b.titulo, url: b.url, criadoEm: b.criadoEm, dias, rascunho: b.rascunho, ...(b.rotulos?.length ? { rotulos: b.rotulos } : {}) };
    r.itens.push(item);
    todos.push({ ...item, repo: b.repo });
    const faixas: Faixas = b.tipo === 'issue' ? r.faixasIssues : r.faixasPrs;
    faixas[faixaDeIdade(dias)] += 1;
    if (b.tipo === 'issue') {
      r.issues += 1;
      r.issueMaisAntiga = Math.max(r.issueMaisAntiga ?? 0, dias);
    } else {
      r.prs += 1;
      r.prMaisAntigo = Math.max(r.prMaisAntigo ?? 0, dias);
    }
  }
  const maisVelhoPrimeiro = (a: ItemGh, b: ItemGh) => a.criadoEm.localeCompare(b.criadoEm) || a.numero - b.numero;
  const lista = [...repos.values()];
  for (const r of lista) r.itens.sort(maisVelhoPrimeiro);
  lista.sort((a, b) => b.issues + b.prs - (a.issues + a.prs) || a.nomeCompleto.localeCompare(b.nomeCompleto));
  const issues = todos.filter((i) => i.tipo === 'issue').sort(maisVelhoPrimeiro);
  const prs = todos.filter((i) => i.tipo === 'pr').sort(maisVelhoPrimeiro);
  return {
    totais: {
      issues: issues.length,
      prs: prs.length,
      issues30: issues.filter((i) => i.dias > 30).length,
      prs30: prs.filter((i) => i.dias > 30).length,
      issueMaisAntiga: issues[0] ?? null,
      prMaisAntigo: prs[0] ?? null,
    },
    repos: lista,
  };
}

type ItemDoGh = { number?: number; title?: string; url?: string; createdAt?: string; isDraft?: boolean; labels?: { name?: unknown }[] };

function converter(tipo: 'issue' | 'pr', repo: string, i: ItemDoGh): ItemBruto | null {
  if (typeof i.number !== 'number' || !i.url || !i.createdAt) return null;
  const rotulos = Array.isArray(i.labels) ? i.labels.flatMap((l) => (typeof l?.name === 'string' && l.name ? [l.name] : [])) : [];
  return { tipo, numero: i.number, titulo: i.title ?? '', url: i.url, criadoEm: i.createdAt, repo, rascunho: i.isDraft === true, ...(rotulos.length ? { rotulos } : {}) };
}

const VAZIO = (agora: number, erro: string | null): PainelIssues => ({
  geradoEm: new Date(agora).toISOString(),
  ...agregarIssues([], agora, ''),
  erro,
});

/** As issues abertas de um repositório para "Novo assunto", da mais nova para a mais velha. */
export function issuesParaNovoAssunto(painel: PainelIssues | null, repo: string): IssueParaAssunto[] {
  const itens = painel?.repos.find((r) => r.nomeCompleto.toLowerCase() === repo.toLowerCase())?.itens ?? [];
  return itens
    .filter((x) => x.tipo === 'issue')
    .map((x) => ({ numero: x.numero, titulo: x.titulo }))
    .sort((a, b) => b.numero - a.numero)
    .slice(0, 300);
}

/** Busca as issues e os PRs abertos de cada repositório conhecido, com cache de 5 minutos. */
export class Issues {
  private readonly gh: Gh;
  private readonly ttlMs: number;
  private readonly agora: () => number;
  private readonly repos: () => string[];
  private cache: { em: number; chave: string; painel: PainelIssues } | null = null;
  private emCurso: Promise<PainelIssues> | null = null;

  /** `repos`: os `dono/nome` com checkout nesta máquina, na hora do pedido. */
  constructor(o: { gh: Gh; repos: () => string[]; ttlMs?: number; agora?: () => number }) {
    this.gh = o.gh;
    this.repos = o.repos;
    this.ttlMs = o.ttlMs ?? TTL_ISSUES_MS;
    this.agora = o.agora ?? Date.now;
  }

  /** O painel em cache, sem consultar o gh. */
  atual(): PainelIssues | null {
    return this.cache?.painel ?? null;
  }

  obter(forcar = false): Promise<PainelIssues> {
    const repos = [...new Set(this.repos().filter(repoValido))].sort();
    // Um checkout novo entra na hora: o cache só vale para a mesma lista de repositórios.
    if (!forcar && this.cache?.chave === repos.join('\n') && this.agora() - this.cache.em < this.ttlMs) return Promise.resolve(this.cache.painel);
    this.emCurso ??= this.buscar(repos).finally(() => {
      this.emCurso = null;
    });
    return this.emCurso;
  }

  private async buscar(repos: string[]): Promise<PainelIssues> {
    const agora = this.agora();
    const falha = (erro: string): PainelIssues => (this.cache ? { ...this.cache.painel, erro } : VAZIO(agora, erro));
    if (!repos.length) return VAZIO(agora, null);
    const usuario = await this.gh.json<{ login?: string }>(['api', 'user']);
    if (!usuario.ok || !usuario.dados.login) return falha(usuario.ok ? 'o gh não disse quem é o usuário' : usuario.erro);
    const login = usuario.dados.login;

    const campos = 'number,title,createdAt,url,labels';
    const buscas = repos.flatMap((repo) => [
      { tipo: 'issue' as const, repo, args: ['issue', 'list', '--repo', repo, '--state', 'open', '--limit', '1000', '--json', campos] },
      { tipo: 'pr' as const, repo, args: ['pr', 'list', '--repo', repo, '--state', 'open', '--limit', '1000', '--json', `${campos},isDraft`] },
    ]);
    const respostas = await Promise.all(buscas.map(async (b) => ({ ...b, r: await this.gh.json<ItemDoGh[]>(b.args) })));
    const brutos = new Map<string, ItemBruto>();
    /** Um repositório que não se leu não apaga os outros: o motivo aparece com o nome dele. */
    const falhas = new Map<string, string>();
    for (const { tipo, repo, r } of respostas) {
      if (!r.ok) {
        if (!/has disabled issues/i.test(r.erro)) falhas.set(repo, r.erro.split('\n')[0]!.slice(0, 200));
        continue;
      }
      if (!Array.isArray(r.dados)) {
        falhas.set(repo, 'a resposta do gh não é uma lista');
        continue;
      }
      for (const i of r.dados) {
        const item = converter(tipo, repo, i);
        if (item) brutos.set(item.url, item);
      }
    }
    const erro = falhas.size ? `Não li ${[...falhas].map(([repo, motivo]) => `${repo} (${motivo})`).join('; ')}` : null;
    if (erro && falhas.size === repos.length) return falha(erro);
    const painel: PainelIssues = { geradoEm: new Date(agora).toISOString(), ...agregarIssues([...brutos.values()], agora, login), erro };
    this.cache = { em: agora, chave: repos.join('\n'), painel };
    return painel;
  }
}
