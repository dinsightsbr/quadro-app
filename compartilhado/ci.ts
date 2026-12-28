// O CI à vista. Só o contrato e funções puras: a contagem dos checks do commit da ponta de cada PR aberto dos assuntos
// (lida no mesmo lote de `servidor/prs.ts`), os runs em fila e em andamento de cada repositório com assunto vivo
// (`gh run list`, `servidor/ci/runs.ts`) e o texto que a tela mostra. Só leitura: nada aqui roda workflow de novo, cancela
// run, mexe em runner nem acorda sessão.
//
// Do GitHub só saem números, estados e datas. O nome de cada check não é pedido. O nome do workflow e a branch de um run
// são texto do repositório: aparecem como texto (cortados, sem caractere de controle) e nunca viram comando nem instrução.

import type { Assunto, ChecksPr } from './tipos.ts';

/** Quantos checks do commit da ponta passaram, rodam, falharam e esperam (na fila, ou esperando aprovação). */
export type ContagemDeChecks = { passaram: number; rodando: number; falharam: number; esperam: number };

/** A decisão de revisão do PR (`reviewDecision`): aprovada, mudanças pedidas ou pedida e ainda sem resposta. */
export type RevisaoPr = 'aprovada' | 'mudancas' | 'pedida';

/** Os checks do commit da ponta de um PR, como o lote os leu. */
export type ChecksDoCommit = {
  /** null: o GitHub só disse o resumo (ou o servidor é de versão anterior). */
  contagem: ContagemDeChecks | null;
  /** O commit tem mais checks do que os lidos: a contagem é "pelo menos". */
  cortada?: true;
  /** ISO: quando o primeiro check deste commit começou (ou, sem isso, quando o Quadro o viu rodando). */
  desde: string | null;
  /** ISO: quando o último check terminou; null enquanto algum roda ou espera. */
  ate: string | null;
};

/** O CI de um PR aberto de um assunto (`Assunto.ci`). */
export type CiDoPr = ChecksDoCommit & {
  repo: string;
  numero: number;
  url: string;
  checks: ChecksPr;
  /** O commit da ponta do PR (`headRefOid`): a espera de CI vale para ele. */
  commit: string | null;
  rascunho: boolean;
  revisao: RevisaoPr | null;
  /** ISO: desde quando a revisão está pedida (a abertura do PR, ou quando o Quadro a viu ficar pendente). */
  revisaoDesde: string | null;
};

const CONCLUSAO_RUIM = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);
const ESTADO_RUIM = new Set(['FAILURE', 'ERROR']);

const data = (v: unknown): number => (typeof v === 'string' ? Date.parse(v) : Number.NaN);

/**
 * Conta os checks de um commit pelos nós de `statusCheckRollup.contexts` (os `CheckRun` do Actions e os `StatusContext`
 * de CI de fora). `IN_PROGRESS` e o status `PENDING` de fora rodam; `QUEUED`, `WAITING`, `REQUESTED`, `PENDING` (do
 * check) e `EXPECTED` esperam. null: sem a lista (só o resumo).
 */
export function contarChecks(nos: unknown, total?: unknown): ChecksDoCommit | null {
  if (!Array.isArray(nos)) return null;
  const c: ContagemDeChecks = { passaram: 0, rodando: 0, falharam: 0, esperam: 0 };
  let desde = Number.POSITIVE_INFINITY;
  let ate = Number.NEGATIVE_INFINITY;
  let lidos = 0;
  for (const bruto of nos) {
    if (!bruto || typeof bruto !== 'object') continue;
    const n = bruto as { __typename?: unknown; status?: unknown; conclusion?: unknown; state?: unknown; startedAt?: unknown; completedAt?: unknown; createdAt?: unknown };
    lidos += 1;
    const comecou = data(n.startedAt ?? n.createdAt);
    if (Number.isFinite(comecou)) desde = Math.min(desde, comecou);
    if (typeof n.status === 'string') {
      // Um CheckRun.
      if (n.status === 'COMPLETED') {
        if (CONCLUSAO_RUIM.has(String(n.conclusion))) c.falharam += 1;
        else c.passaram += 1;
        const fim = data(n.completedAt);
        if (Number.isFinite(fim)) ate = Math.max(ate, fim);
      } else if (n.status === 'IN_PROGRESS') c.rodando += 1;
      else c.esperam += 1;
      continue;
    }
    // Um StatusContext (CI de fora do Actions).
    const estado = String(n.state);
    if (ESTADO_RUIM.has(estado)) c.falharam += 1;
    else if (estado === 'SUCCESS') c.passaram += 1;
    else if (estado === 'PENDING') c.rodando += 1;
    else c.esperam += 1;
    if (estado === 'SUCCESS' || ESTADO_RUIM.has(estado)) {
      const fim = data(n.createdAt);
      if (Number.isFinite(fim)) ate = Math.max(ate, fim);
    }
  }
  const andando = c.rodando + c.esperam > 0;
  const cortada = typeof total === 'number' && Number.isFinite(total) && total > lidos;
  return {
    contagem: c,
    ...(cortada ? { cortada: true as const } : {}),
    desde: Number.isFinite(desde) ? new Date(desde).toISOString() : null,
    ate: !andando && Number.isFinite(ate) ? new Date(ate).toISOString() : null,
  };
}

export const totalDeChecks = (c: ContagemDeChecks): number => c.passaram + c.rodando + c.falharam + c.esperam;

/** "3 passaram · 1 rodando · 1 falhou · 2 esperam": só o que não é zero; sem a contagem, o resumo do PR. */
export function textoDaContagem(ci: Pick<CiDoPr, 'checks' | 'contagem' | 'cortada'>): string {
  const c = ci.contagem;
  if (!c || totalDeChecks(c) === 0) return ci.checks === 'sem' ? 'sem checks' : ci.checks === 'rodando' ? 'checks rodando' : ci.checks === 'falhando' ? 'checks falhando' : 'checks passando';
  const partes = [
    c.falharam ? `${c.falharam} ${c.falharam === 1 ? 'falhou' : 'falharam'}` : '',
    c.rodando ? `${c.rodando} rodando` : '',
    c.esperam ? `${c.esperam} ${c.esperam === 1 ? 'espera' : 'esperam'}` : '',
    c.passaram ? `${c.passaram} ${c.passaram === 1 ? 'passou' : 'passaram'}` : '',
  ].filter(Boolean);
  return `${partes.join(' · ')}${ci.cortada ? ' (ou mais)' : ''}`;
}

/** "há 5 min", "há 2 h 10 min", "há 3 d"; "há menos de 1 min"; vazio sem data. */
export function haTanto(desde: string | null | undefined, agora: number): string {
  const t = data(desde);
  if (!Number.isFinite(t)) return '';
  const min = Math.max(0, Math.floor((agora - t) / 60_000));
  if (min < 1) return 'há menos de 1 min';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? `há ${h} h ${min % 60} min` : `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}

/** Há quanto tempo o CI roda ("há 8 min") ou terminou ("terminou há 3 min"); vazio sem data. */
export function tempoDoCi(ci: Pick<CiDoPr, 'checks' | 'desde' | 'ate'>, agora: number): string {
  if (ci.checks === 'rodando') return haTanto(ci.desde, agora);
  const ha = haTanto(ci.ate, agora);
  return ha ? `terminou ${ha}` : '';
}

/** "CI falhou no PR #12" (com mais de um, "… e em mais 1"); null: nenhum PR aberto do assunto com check falhando. */
export function ciQueFalhou(ci: readonly CiDoPr[] | undefined): { texto: string; curto: string; prs: CiDoPr[] } | null {
  const ruins = (ci ?? []).filter((p) => p.checks === 'falhando');
  if (!ruins.length) return null;
  const mais = ruins.length > 1 ? ` e em mais ${ruins.length - 1}` : '';
  return { texto: `CI falhou no PR #${ruins[0]!.numero}${mais}`, curto: `CI falhou #${ruins[0]!.numero}${ruins.length > 1 ? ` +${ruins.length - 1}` : ''}`, prs: ruins };
}

// ---------- o bloco "CI" da Lista e da Mesa ----------

export type LinhaDeCi = {
  pr: CiDoPr;
  /** Os assuntos que têm este PR (o id é o do quadro juntado). */
  assuntos: { id: string; titulo: string; maquinaId?: string }[];
};

const ORDEM_DOS_CHECKS: Record<ChecksPr, number> = { falhando: 0, rodando: 1, passando: 2, sem: 3 };

/** Uma linha por PR aberto dos assuntos à vista: os que falharam na frente, depois os que rodam (o mais antigo antes). */
export function linhasDeCi(assuntos: readonly Pick<Assunto, 'id' | 'titulo' | 'ci' | 'maquinaId' | 'foraDoAr'>[]): LinhaDeCi[] {
  const porUrl = new Map<string, LinhaDeCi>();
  for (const a of assuntos) {
    for (const pr of a.ci ?? []) {
      const l = porUrl.get(pr.url) ?? { pr, assuntos: [] };
      l.assuntos.push({ id: a.id, titulo: a.titulo, ...(a.maquinaId ? { maquinaId: a.maquinaId } : {}) });
      porUrl.set(pr.url, l);
    }
  }
  const t = (iso: string | null) => (Number.isFinite(data(iso)) ? data(iso) : Number.MAX_SAFE_INTEGER);
  return [...porUrl.values()].sort((x, y) => ORDEM_DOS_CHECKS[x.pr.checks] - ORDEM_DOS_CHECKS[y.pr.checks] || t(x.pr.desde) - t(y.pr.desde) || x.pr.repo.localeCompare(y.pr.repo) || x.pr.numero - y.pr.numero);
}

/** "2 rodando · 1 falhou · 3 passando": o resumo do bloco, pelos PRs. */
export function resumoDoCi(linhas: readonly LinhaDeCi[]): string {
  const n = (c: ChecksPr) => linhas.filter((l) => l.pr.checks === c).length;
  const partes = [n('falhando') ? `${n('falhando')} com falha` : '', n('rodando') ? `${n('rodando')} rodando` : '', n('passando') ? `${n('passando')} passando` : '', n('sem') ? `${n('sem')} sem checks` : ''].filter(Boolean);
  return partes.join(' · ');
}

// ---------- os runs de cada repositório (`gh run list`) ----------

export type RunDeCi = {
  id: number;
  /** O nome do workflow e a branch: texto do repositório, cortado. */
  workflow: string;
  ramo: string | null;
  estado: 'fila' | 'rodando';
  /** ISO: quando entrou na fila (`createdAt`) ou começou (`startedAt`). */
  desde: string | null;
  url: string | null;
};

export type RunsDoRepo = {
  repo: string;
  fila: number;
  rodando: number;
  runs: RunDeCi[];
  /** A lista veio cheia (o `--limit`): pode haver run em fila mais antigo que não entrou. */
  cortada?: true;
  /** ISO da última leitura boa; null: nunca se leu. */
  lidoEm: string | null;
  /** A última leitura falhou: `runs` é o que já se sabia ("não sei" não vira "nenhum run"). */
  erro: string | null;
};

/** `GET /api/ci`: os runs em fila e em andamento dos repositórios com assunto vivo nesta máquina. */
export type CiDaMaquina = { maquina: string; lidoEm: string; repos: RunsDoRepo[] };

const MAX_TEXTO = 80;
/** Uma linha de texto de fora: sem caractere de controle nem marca de direção, espaços juntos, cortada. */
export function textoDeFora(v: unknown, max = MAX_TEXTO): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const limpo = v.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
  return limpo.length > max ? `${limpo.slice(0, max - 1)}…` : limpo;
}

const NA_FILA = new Set(['queued', 'waiting', 'requested', 'pending']);

/** Do JSON do `gh run list --json …` aos runs que não terminaram. null: a resposta não é uma lista. */
export function runsDoGh(dados: unknown, repo: string): RunDeCi[] | null {
  if (!Array.isArray(dados)) return null;
  const runs: RunDeCi[] = [];
  for (const bruto of dados) {
    if (!bruto || typeof bruto !== 'object') continue;
    const r = bruto as { databaseId?: unknown; status?: unknown; workflowName?: unknown; headBranch?: unknown; createdAt?: unknown; startedAt?: unknown };
    const status = typeof r.status === 'string' ? r.status.toLowerCase() : '';
    const estado = status === 'in_progress' ? 'rodando' : NA_FILA.has(status) ? 'fila' : null;
    if (!estado || typeof r.databaseId !== 'number' || !Number.isSafeInteger(r.databaseId) || r.databaseId <= 0) continue;
    const desde = estado === 'rodando' ? (r.startedAt ?? r.createdAt) : r.createdAt;
    runs.push({
      id: r.databaseId,
      workflow: textoDeFora(r.workflowName) || 'workflow',
      ramo: textoDeFora(r.headBranch) || null,
      estado,
      desde: Number.isFinite(data(desde)) ? new Date(data(desde)).toISOString() : null,
      // O endereço é montado aqui, do repositório conferido e do número: nada do que o gh devolve vira link.
      url: /^[\w.-]+\/[\w.-]+$/.test(repo) ? `https://github.com/${repo}/actions/runs/${r.databaseId}` : null,
    });
  }
  // Os que rodam primeiro, e dentro de cada grupo o mais antigo na frente.
  const t = (x: RunDeCi) => (x.desde ? Date.parse(x.desde) : Number.MAX_SAFE_INTEGER);
  return runs.sort((a, b) => (a.estado === b.estado ? t(a) - t(b) : a.estado === 'rodando' ? -1 : 1));
}

/** "2 rodando · 3 na fila", "nenhum run em andamento" ou "não sei". */
export function textoDosRuns(r: Pick<RunsDoRepo, 'fila' | 'rodando' | 'lidoEm' | 'erro' | 'cortada'>): string {
  if (!r.lidoEm) return r.erro ? 'não sei (o gh não respondeu)' : 'lendo…';
  const partes = [r.rodando ? `${r.rodando} rodando` : '', r.fila ? `${r.fila} na fila` : ''].filter(Boolean);
  const base = partes.length ? partes.join(' · ') : 'nenhum run em andamento';
  return `${base}${r.cortada ? ' (ou mais)' : ''}${r.erro ? ' (a última leitura falhou)' : ''}`;
}

/** A resposta tem a forma do contrato? (o Quadro de uma versão anterior, pelo repasse, responde outra coisa). */
export function ciValido(v: unknown): v is CiDaMaquina {
  const c = v as CiDaMaquina | null;
  return !!c && typeof c === 'object' && typeof c.maquina === 'string' && Array.isArray(c.repos);
}

/** Junta os runs que cada máquina leu: de cada repositório, a leitura boa mais recente. */
export function juntarRuns(respostas: readonly (CiDaMaquina | null)[]): RunsDoRepo[] {
  const porRepo = new Map<string, RunsDoRepo>();
  for (const r of respostas) {
    for (const repo of r?.repos ?? []) {
      const chave = repo.repo.toLowerCase();
      const atual = porRepo.get(chave);
      const melhor = !atual || (!atual.lidoEm && repo.lidoEm) || (repo.lidoEm && atual.lidoEm && !repo.erro && (atual.erro || repo.lidoEm > atual.lidoEm));
      if (melhor) porRepo.set(chave, repo);
    }
  }
  return [...porRepo.values()].sort((a, b) => b.rodando + b.fila - (a.rodando + a.fila) || a.repo.localeCompare(b.repo));
}
