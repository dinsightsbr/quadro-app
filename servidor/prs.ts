import fs from 'node:fs/promises';
import type { ChecksPr, RefPr, SituacaoPr, StatusPr, TomPr } from '../compartilhado/tipos.ts';
import { contarChecks, type RevisaoPr } from '../compartilhado/ci.ts';
import { issuesDoTextoDoPr } from '../compartilhado/elo.ts';
import { gravarAtomico } from './arquivos.ts';
import type { Gh } from './gh.ts';

/** Os campos de um PR com os nomes que o gh usa (`gh pr view --json` e o GraphQL do GitHub). */
export type GhPrView = {
  state?: string;
  isDraft?: boolean;
  mergedAt?: string | null;
  reviewDecision?: string | null;
  createdAt?: string | null;
  statusCheckRollup?: unknown[] | null;
  url?: string;
  title?: string;
  number?: number;
  headRefName?: string;
  headRefOid?: string;
  isCrossRepository?: boolean;
  body?: string;
  closingIssuesReferences?: { nodes?: ({ number?: unknown; repository?: { nameWithOwner?: unknown } | null } | null)[] | null } | null;
};

/** Um PR na consulta em lote: os mesmos campos, com os checks do último commit já resumidos pelo GitHub. */
type PrEmLote = Omit<GhPrView, 'statusCheckRollup'> & {
  commits?: { nodes?: ({ commit?: { statusCheckRollup?: { state?: unknown; contexts?: { totalCount?: unknown; nodes?: unknown } | null } | null } | null } | null)[] | null } | null;
};

/** Quantos checks do commit da ponta o lote lê de cada PR: acima disso a contagem sai como "ou mais". */
const MAX_CHECKS = 50;
/**
 * Dos checks só saem o estado e as datas: o nome de cada check não é pedido. `CheckRun` é o check do Actions;
 * `StatusContext`, o status que um CI de fora grava no commit.
 */
const CAMPOS_DOS_CHECKS = `contexts(first:${MAX_CHECKS}){totalCount nodes{__typename ... on CheckRun{status conclusion startedAt completedAt} ... on StatusContext{state createdAt}}}`;
const CAMPOS_LOTE = `number state isDraft mergedAt createdAt reviewDecision url title body headRefName headRefOid isCrossRepository commits(last:1){nodes{commit{statusCheckRollup{state ${CAMPOS_DOS_CHECKS}}}}} closingIssuesReferences(first:10){nodes{number repository{nameWithOwner}}}`;
/** PRs por chamada ao gh: um assunto com dezenas de PRs vira uma ou duas chamadas, e não uma por PR. */
const LOTE = 50;
const TTL_STATUS_MS = 3 * 60 * 1000;
const TTL_BRANCH_MS = 5 * 60 * 1000;
const TTL_FALHA_MS = 60 * 1000;
/** Mude ao alterar o que o status guarda: o cache em disco de outra versão é descartado. */
const VERSAO_CACHE = 4;

const CONCLUSAO_RUIM = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);
const ESTADO_RUIM = new Set(['FAILURE', 'ERROR']);
const ESTADO_RODANDO = new Set(['PENDING', 'EXPECTED']);
const BRANCHES_IGNORADAS = new Set(['', 'main', 'master', 'HEAD']);

/** Junta os checks de um PR: falhando ganha de rodando, que ganha de passando. */
export function resumirChecks(rollup: unknown[] | null | undefined): ChecksPr {
  if (!Array.isArray(rollup) || rollup.length === 0) return 'sem';
  let rodando = false;
  for (const bruto of rollup) {
    const c = (bruto ?? {}) as { status?: unknown; conclusion?: unknown; state?: unknown };
    if (CONCLUSAO_RUIM.has(String(c.conclusion)) || ESTADO_RUIM.has(String(c.state))) return 'falhando';
    if ((typeof c.status === 'string' && c.status !== 'COMPLETED') || ESTADO_RODANDO.has(String(c.state))) rodando = true;
  }
  return rodando ? 'rodando' : 'passando';
}

/** Do JSON do gh para o status que a interface mostra. */
export function mapearStatusPr(v: GhPrView): { situacao: SituacaoPr; checks: ChecksPr; rotulo: string; tom: TomPr } {
  const checks = resumirChecks(v.statusCheckRollup);
  if (v.state === 'MERGED' || v.mergedAt) return { situacao: 'mergeado', checks, rotulo: 'mergeado', tom: 'feito' };
  if (v.state === 'CLOSED') return { situacao: 'fechado', checks, rotulo: 'fechado', tom: 'neutro' };
  if (v.state !== 'OPEN') return { situacao: 'desconhecido', checks, rotulo: 'status desconhecido', tom: 'neutro' };
  const falhando = checks === 'falhando';
  if (v.isDraft) return { situacao: 'rascunho', checks, rotulo: falhando ? 'rascunho · checks falhando' : 'rascunho', tom: falhando ? 'ruim' : 'neutro' };
  const aprovado = v.reviewDecision === 'APPROVED';
  if (falhando) return { situacao: aprovado ? 'aprovado' : 'aberto', checks, rotulo: aprovado ? 'aprovado · checks falhando' : 'checks falhando', tom: 'ruim' };
  if (aprovado) return { situacao: 'aprovado', checks, rotulo: 'aprovado', tom: 'ok' };
  if (v.reviewDecision === 'CHANGES_REQUESTED') return { situacao: 'aberto', checks, rotulo: 'mudanças pedidas', tom: 'aviso' };
  if (checks === 'rodando') return { situacao: 'aberto', checks, rotulo: 'checks rodando', tom: 'aviso' };
  if (checks === 'passando') return { situacao: 'aberto', checks, rotulo: 'checks passando', tom: 'ok' };
  return { situacao: 'aberto', checks, rotulo: 'aberto', tom: 'neutro' };
}

/**
 * As issues de um PR: primeiro as que o GitHub diz que ele fecha, depois as que o título e o corpo citam com
 * Closes/Fixes/Refs. Do corpo só sai isto: ele não é guardado.
 */
function issuesDoPr(repo: string, v: PrEmLote): { repo: string; numero: number }[] {
  const lista: { repo: string; numero: number }[] = [];
  const por = (r: { repo: string; numero: number }) => {
    if (!lista.some((x) => x.repo === r.repo && x.numero === r.numero)) lista.push(r);
  };
  for (const n of v.closingIssuesReferences?.nodes ?? []) {
    const nome = n?.repository?.nameWithOwner;
    if (typeof n?.number === 'number' && Number.isSafeInteger(n.number) && n.number > 0 && typeof nome === 'string' && /^[\w.-]+\/[\w.-]+$/.test(nome)) por({ repo: nome, numero: n.number });
  }
  for (const r of issuesDoTextoDoPr(`${v.title ?? ''}\n${typeof v.body === 'string' ? v.body : ''}`, repo)) por(r);
  return lista;
}

/** A decisão de revisão do GitHub (`reviewDecision`); null: o repositório não pede revisão, ou o gh não informou. */
export function revisaoDoPr(v: Pick<GhPrView, 'reviewDecision'>): RevisaoPr | null {
  return v.reviewDecision === 'APPROVED' ? 'aprovada' : v.reviewDecision === 'CHANGES_REQUESTED' ? 'mudancas' : v.reviewDecision === 'REVIEW_REQUIRED' ? 'pedida' : null;
}

const dataIso = (v: unknown): string | null => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null);

/** Só o merge não volta atrás: PR fechado pode ser reaberto, então continua sendo consultado. */
const definitivo = (s: StatusPr) => s.situacao === 'mergeado';

/** Os PRs de uma branch. `falhou`: a última busca não respondeu, e `refs` é só o que já se sabia. */
export type PrsDaBranch = { refs: RefPr[]; falhou: boolean };

export type OpcoesPrs = {
  gh: Gh;
  ttlMs?: number;
  ttlBranchMs?: number;
  /** Onde guardar os status entre uma abertura e outra. */
  arquivoCache?: string | null;
  agora?: () => number;
  /**
   * A ponta de um PR aberto mudou (um push) e, na última leitura, os checks do commit anterior ainda rodavam. Só avisa
   * quem pediu (o fio ganha "junte os commits"); nada é segurado.
   */
  aoEmpurrar?: (ref: RefPr) => void;
};

/**
 * Status dos PRs pelo gh, com cache. As consultas vão em lote, uma chamada por repositório (GraphQL com vários
 * números), e na fila de fundo do gh: não seguram as buscas que a pessoa pediu.
 * PR mergeado não é consultado de novo.
 */
export class Prs {
  private readonly gh: Gh;
  private readonly ttlMs: number;
  private readonly ttlBranchMs: number;
  private readonly agora: () => number;
  private readonly arquivoCache: string | null;
  private readonly aoEmpurrar: ((ref: RefPr) => void) | null;
  private readonly guardados = new Map<string, { status: StatusPr; ate: number }>();
  private readonly emCurso = new Map<string, Promise<boolean>>();
  private readonly porBranchCache = new Map<string, PrsDaBranch & { ate: number }>();
  private sujo = false;

  constructor(o: OpcoesPrs) {
    this.gh = o.gh;
    this.ttlMs = o.ttlMs ?? TTL_STATUS_MS;
    this.ttlBranchMs = o.ttlBranchMs ?? TTL_BRANCH_MS;
    this.agora = o.agora ?? Date.now;
    this.arquivoCache = o.arquivoCache ?? null;
    this.aoEmpurrar = o.aoEmpurrar ?? null;
  }

  /** O status em cache, mesmo que já esteja vencido. */
  status(ref: RefPr): StatusPr | undefined {
    return this.guardados.get(ref.url)?.status;
  }

  private vencido(ref: RefPr): boolean {
    const g = this.guardados.get(ref.url);
    if (!g) return true;
    if (definitivo(g.status)) return false;
    return this.agora() > g.ate;
  }

  /** Os PRs que ainda precisam de uma consulta ao gh. */
  pendentes(refs: RefPr[]): RefPr[] {
    const vistos = new Set<string>();
    return refs.filter((r) => {
      if (vistos.has(r.url)) return false;
      vistos.add(r.url);
      return this.vencido(r);
    });
  }

  /**
   * Consulta o que falta ou venceu. Devolve true se algum status mudou.
   * Com `forcar`, consulta de novo tudo o que não está mergeado, na frente da fila: é o que se usa
   * antes de uma ação que depende do status de agora (fechar um assunto).
   */
  async garantir(refs: RefPr[], o: { forcar?: boolean } = {}): Promise<boolean> {
    const vistos = new Set<string>();
    const alvo = refs.filter((r) => {
      if (vistos.has(r.url)) return false;
      vistos.add(r.url);
      const g = this.guardados.get(r.url);
      return o.forcar ? !g || !definitivo(g.status) : this.vencido(r);
    });
    const esperas: Promise<boolean>[] = [];
    const novos = new Map<string, RefPr[]>();
    for (const ref of alvo) {
      const p = this.emCurso.get(ref.url);
      if (p) esperas.push(p);
      else novos.set(ref.repo, [...(novos.get(ref.repo) ?? []), ref]);
    }
    for (const [repo, lista] of novos) {
      for (let i = 0; i < lista.length; i += LOTE) {
        const pedaco = lista.slice(i, i + LOTE);
        const lote = this.consultarLote(repo, pedaco, !o.forcar);
        for (const ref of pedaco) {
          const p = lote.then((mudou) => mudou.has(ref.url)).finally(() => this.emCurso.delete(ref.url));
          this.emCurso.set(ref.url, p);
          esperas.push(p);
        }
      }
    }
    return (await Promise.all(esperas)).some(Boolean);
  }

  /** Uma chamada ao gh para vários PRs do mesmo repositório. Devolve as URLs cujo status mudou. */
  private async consultarLote(repo: string, refs: RefPr[], fundo: boolean): Promise<Set<string>> {
    const [dono = '', nome = ''] = repo.split('/');
    const validos = refs.filter((r) => Number.isInteger(r.numero) && r.numero > 0);
    let nos: Record<string, PrEmLote | null> | null = null;
    if (validos.length && dono && nome) {
      // O dono e o nome vão como variáveis: do que vem de fora, só números entram no texto da consulta.
      const campos = validos.map((r) => `p${r.numero}:pullRequest(number:${r.numero}){${CAMPOS_LOTE}}`).join(' ');
      const query = `query($dono:String!,$nome:String!){repository(owner:$dono,name:$nome){${campos}}}`;
      const r = await this.gh.rodar(['api', 'graphql', '-f', `query=${query}`, '-f', `dono=${dono}`, '-f', `nome=${nome}`], { fundo });
      // PR que não existe faz o gh sair com código 1, mas a resposta ainda traz os outros: vale o JSON.
      try {
        nos = (JSON.parse(r.saida) as { data?: { repository?: Record<string, PrEmLote | null> | null } | null } | null)?.data?.repository ?? null;
      } catch {
        nos = null;
      }
    }
    const mudou = new Set<string>();
    for (const ref of refs) {
      if (this.aplicar(ref, nos?.[`p${ref.numero}`] ?? null)) mudou.add(ref.url);
    }
    return mudou;
  }

  /** Guarda a resposta de um PR (null: o gh não respondeu por ele). Devolve true se o status mudou. */
  private aplicar(ref: RefPr, v: PrEmLote | null): boolean {
    const anterior = this.guardados.get(ref.url);
    if (!v) {
      // Sem resposta: mantém o que já se sabia e tenta de novo em um minuto.
      const status: StatusPr = anterior?.status ?? {
        ...ref,
        titulo: null,
        situacao: 'desconhecido',
        checks: 'sem',
        rotulo: 'status desconhecido',
        tom: 'neutro',
        branch: null,
        deFork: false,
        ponta: null,
        sessoes: [],
      };
      this.guardados.set(ref.url, { status, ate: this.agora() + TTL_FALHA_MS });
      return !anterior;
    }
    const rollup = v.commits?.nodes?.[0]?.commit?.statusCheckRollup;
    const checks = rollup?.state;
    const issues = issuesDoPr(ref.repo, v);
    const a = anterior?.status;
    const mapeado = mapearStatusPr({ ...v, statusCheckRollup: typeof checks === 'string' ? [{ state: checks }] : [] });
    const ponta = typeof v.headRefOid === 'string' ? v.headRefOid : null;
    const agoraIso = new Date(this.agora()).toISOString();
    // Os checks do commit da ponta. Rodando e sem a hora de nenhum check: vale a de quando o Quadro viu este commit
    // rodando pela primeira vez (a mesma ponta mantém a hora de antes).
    const contados = contarChecks(rollup?.contexts?.nodes, rollup?.contexts?.totalCount) ?? { contagem: null, desde: null, ate: null };
    const desdeDeAntes = a && a.checks === 'rodando' && a.ponta === ponta ? (a.ci?.desde ?? null) : null;
    const ci = { ...contados, desde: contados.desde ?? (mapeado.checks === 'rodando' ? (desdeDeAntes ?? agoraIso) : null) };
    // A revisão pedida: desde a abertura do PR, na primeira vez que o Quadro o vê; depois, desde que a viu ficar pendente.
    const revisao = revisaoDoPr(v);
    const criadoEm = dataIso(v.createdAt);
    const revisaoDesde = revisao === 'pedida' ? (a?.revisao === 'pedida' ? (a.revisaoDesde ?? null) : a && a.situacao !== 'desconhecido' ? agoraIso : (criadoEm ?? agoraIso)) : null;
    const status: StatusPr = {
      ...ref,
      titulo: typeof v.title === 'string' ? v.title : null,
      ...mapeado,
      branch: typeof v.headRefName === 'string' ? v.headRefName : null,
      deFork: v.isCrossRepository === true,
      ponta,
      sessoes: [],
      ...(issues.length ? { issues } : {}),
      // Só o que o gh informou: o status de um PR sem checks lidos nem revisão fica como sempre foi.
      ...(ci.contagem || ci.desde || ci.ate ? { ci } : {}),
      ...(revisao ? { revisao } : {}),
      ...(revisaoDesde ? { revisaoDesde } : {}),
    };
    this.guardados.set(ref.url, { status, ate: this.agora() + this.ttlMs });
    this.sujo = true;
    // Push novo com o CI do commit anterior ainda rodando (como o Quadro o viu por último) num PR que continua aberto.
    if (a && a.checks === 'rodando' && a.ponta && ponta && a.ponta !== ponta && v.state === 'OPEN') {
      try {
        this.aoEmpurrar?.({ numero: ref.numero, repo: ref.repo, url: ref.url });
      } catch {
        // o aviso nunca atrapalha a leitura dos PRs
      }
    }
    return (
      !a ||
      a.rotulo !== status.rotulo ||
      a.titulo !== status.titulo ||
      a.branch !== status.branch ||
      a.ponta !== status.ponta ||
      (a.revisao ?? null) !== revisao ||
      JSON.stringify(a.ci?.contagem ?? null) !== JSON.stringify(ci.contagem) ||
      (a.ci?.ate ?? null) !== ci.ate ||
      JSON.stringify(a.issues ?? []) !== JSON.stringify(status.issues ?? [])
    );
  }

  /**
   * PRs abertos a partir de uma branch (`gh pr list --head`). `main`, `master` e `HEAD` não são
   * consultadas. Busca que falha não vira "nenhum PR": fica marcada como falha, com o que já se sabia,
   * e é tentada de novo em um minuto.
   */
  async porBranch(repo: string, branch: string, o: { forcar?: boolean } = {}): Promise<PrsDaBranch> {
    if (BRANCHES_IGNORADAS.has(branch.trim())) return { refs: [], falhou: false };
    const chave = `${repo}\n${branch}`;
    const guardado = this.porBranchCache.get(chave);
    if (guardado && !o.forcar && this.agora() <= guardado.ate) return { refs: guardado.refs, falhou: guardado.falhou };
    const r = await this.gh.json<{ number?: unknown; url?: unknown }[]>(['pr', 'list', '--head', branch, '--repo', repo, '--state', 'all', '--json', 'number,url'], { fundo: !o.forcar });
    if (!r.ok || !Array.isArray(r.dados)) {
      const falha: PrsDaBranch = { refs: guardado?.refs ?? [], falhou: true };
      this.porBranchCache.set(chave, { ...falha, ate: this.agora() + TTL_FALHA_MS });
      return falha;
    }
    const refs: RefPr[] = [];
    for (const item of r.dados) {
      if (typeof item?.number === 'number' && typeof item.url === 'string') refs.push({ numero: item.number, repo, url: item.url });
    }
    this.porBranchCache.set(chave, { refs, falhou: false, ate: this.agora() + this.ttlBranchMs });
    return { refs, falhou: false };
  }

  /** O que `porBranch` já sabe, sem chamar o gh. `vencido` pede uma busca nova; o que se sabia continua valendo até ela chegar. */
  porBranchEmCache(repo: string, branch: string): (PrsDaBranch & { vencido: boolean }) | undefined {
    if (BRANCHES_IGNORADAS.has(branch.trim())) return { refs: [], falhou: false, vencido: false };
    const g = this.porBranchCache.get(`${repo}\n${branch}`);
    return g ? { refs: g.refs, falhou: g.falhou, vencido: this.agora() > g.ate } : undefined;
  }

  async carregar(): Promise<void> {
    if (!this.arquivoCache) return;
    try {
      const dados = JSON.parse(await fs.readFile(this.arquivoCache, 'utf8')) as { v?: unknown; prs?: StatusPr[] };
      if (dados?.v !== VERSAO_CACHE || !Array.isArray(dados.prs)) return;
      for (const status of dados.prs) {
        if (status && typeof status.url === 'string' && typeof status.situacao === 'string') {
          // Vem vencido: aparece na hora e é atualizado na primeira consulta (menos os mergeados).
          this.guardados.set(status.url, { status: { ...status, sessoes: [] }, ate: 0 });
        }
      }
    } catch {
      // sem cache ou cache ilegível: começa do zero
    }
  }

  async salvar(): Promise<void> {
    if (!this.arquivoCache || !this.sujo) return;
    this.sujo = false;
    const prs = [...this.guardados.values()].map((g) => g.status).filter((s) => s.situacao !== 'desconhecido');
    await gravarAtomico(this.arquivoCache, JSON.stringify({ v: VERSAO_CACHE, prs }));
  }
}
