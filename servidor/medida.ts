// A medida da execução: por assunto e por turno, o tempo com o modelo trabalhando, o tempo em "Esperando você", o uso
// (tokens) e o custo, tirados do que as sessões do Quadro já mandam pelo SDK. Cada assunto tem um arquivo
// `<dados>/medidas/<id>.jsonl`, só de acréscimo (nunca reescrito), fora do `estado.json`. O livro de custos
// (`custos.ts`) lê daqui.

import fs from 'node:fs/promises';
import path from 'node:path';
import type { MedidaAssunto, TokensMedida } from '../compartilhado/tipos.ts';
import type { MensagemSdk } from './sessoes/sdk.ts';
import { acrescentarLinha } from './arquivos.ts';
import { FUSO } from './fuso.ts';

/**
 * De onde saiu a base do custo do turno (o SDK manda o acumulado da consulta, e o turno é a diferença):
 * `zero` (primeira consulta do assunto), `consulta` (o turno anterior desta mesma consulta), `arquivo` (o último
 * acumulado gravado aqui: sessão retomada), `pai` (filha bifurcada: o último acumulado do pai), `recomecou` (o
 * acumulado veio menor que a base: o turno vale o acumulado inteiro). null: o turno não trouxe custo.
 */
export type BaseDoCusto = 'zero' | 'consulta' | 'arquivo' | 'pai' | 'recomecou';

export type LinhaTurno = {
  v: 1;
  tipo: 'turno';
  assunto: string;
  inicio: string;
  fim: string;
  /** Do começo ao fim do turno, sem o tempo com pedido de permissão aberto. */
  ativoMs: number;
  /** Dentro do turno, o tempo com pedido de permissão esperando a pessoa. */
  esperandoMs: number;
  /** O custo deste turno (diferença do acumulado); null quando o SDK não mandou `total_cost_usd`. */
  custoUsd: number | null;
  /** O `total_cost_usd` como veio (acumulado da consulta). */
  acumuladoUsd: number | null;
  /** O uso deste turno; null quando o SDK não mandou nenhum. */
  tokens: TokensMedida | null;
  /** O uso acumulado como veio (`modelUsage` somado entre os modelos); null sem `modelUsage`. */
  tokensAcumulados: TokensMedida | null;
  base: BaseDoCusto | null;
  modelo: string | null;
  /**
   * O esforço do turno, como o início do turno (o `effort` do `init`) informou; null quando não veio. Uma linha
   * antiga pode não ter o campo (lê-se como null).
   */
  esforco?: string | null;
  conta: string | null;
  /** O turno terminou sem erro. */
  ok: boolean;
  /** Só no turno que não terminou com um resultado: a sessão fechou no meio. */
  motivo?: 'sessao-encerrada';
};

export type LinhaEspera = {
  v: 1;
  tipo: 'espera';
  assunto: string;
  /** Do fim de um turno até a próxima mensagem da pessoa, ou até a sessão fechar. */
  inicio: string;
  fim: string;
  esperandoMs: number;
  ate: 'mensagem' | 'sessao-encerrada';
};

export type LinhaMedida = LinhaTurno | LinhaEspera;

export type Acumulado = { custoUsd: number | null; tokens: TokensMedida | null };

/** O que o gerente de sessões conta ao medidor. `em`: o relógio do servidor, em milissegundos. */
export type EventoMedida =
  | { tipo: 'abriu'; id: string; em: number; conta: string | null; bifurcadaDe?: string }
  /** Um turno começou (mensagem da pessoa com a sessão parada, ou a sessão voltou a trabalhar sozinha). */
  | { tipo: 'turno'; id: string; em: number }
  /** Quantos pedidos de permissão estão esperando a pessoa agora. */
  | { tipo: 'pedidos'; id: string; em: number; n: number }
  /** O resultado do turno, como veio do SDK. `continua`: havia mensagem na fila, e o turno seguinte começa já. */
  | { tipo: 'resultado'; id: string; em: number; msg: MensagemSdk; modelo: string | null; esforco?: string | null; continua: boolean }
  /** A consulta acabou (encerrada, ociosa ou caiu). */
  | { tipo: 'fim'; id: string; em: number };

export type DepsMedidor = {
  gravar: (l: LinhaMedida) => void;
  /** O último acumulado gravado para o assunto (a base da primeira conta de uma consulta). */
  ultimo: (id: string) => Acumulado | null;
};

type Relogio = {
  conta: string | null;
  bifurcadaDe: string | null;
  acumulado: Acumulado | null;
  turno: { inicio: number; esperandoMs: number; pedidosDesde: number | null } | null;
  espera: number | null;
};

const iso = (ms: number) => new Date(ms).toISOString();
const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const arredondar = (v: number) => Math.round(v * 1e6) / 1e6;
const ZERO: TokensMedida = { entrada: 0, saida: 0, cacheLida: 0, cacheCriada: 0 };
const CAMPOS = ['entrada', 'saida', 'cacheLida', 'cacheCriada'] as const;

/** `modelUsage` (acumulado da consulta, todos os modelos) somado. null quando não veio. */
export function tokensDoModelUsage(v: unknown): TokensMedida | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const t = { ...ZERO };
  let algum = false;
  for (const u of Object.values(v as Record<string, Record<string, unknown>>)) {
    if (!u || typeof u !== 'object') continue;
    algum = true;
    t.entrada += numero(u.inputTokens) ?? 0;
    t.saida += numero(u.outputTokens) ?? 0;
    t.cacheLida += numero(u.cacheReadInputTokens) ?? 0;
    t.cacheCriada += numero(u.cacheCreationInputTokens) ?? 0;
  }
  return algum ? t : null;
}

/** `usage` (só o laço principal, deste turno). */
function tokensDoUsage(v: unknown): TokensMedida | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const u = v as Record<string, unknown>;
  const t = { entrada: numero(u.input_tokens) ?? 0, saida: numero(u.output_tokens) ?? 0, cacheLida: numero(u.cache_read_input_tokens) ?? 0, cacheCriada: numero(u.cache_creation_input_tokens) ?? 0 };
  return CAMPOS.some((c) => t[c] > 0) ? t : null;
}

/**
 * O relógio de cada assunto com sessão viva. Não grava nada sozinho: monta as linhas e as entrega a `gravar`. Puro e
 * com o relógio de quem chama (os testes usam um falso).
 */
export class Medidor {
  private readonly d: DepsMedidor;
  private readonly relogios = new Map<string, Relogio>();

  constructor(d: DepsMedidor) {
    this.d = d;
  }

  registrar(e: EventoMedida): void {
    if (e.tipo === 'abriu') {
      this.relogios.set(e.id, { conta: e.conta, bifurcadaDe: e.bifurcadaDe ?? null, acumulado: null, turno: null, espera: null });
      return;
    }
    const r = this.relogios.get(e.id);
    if (!r) return;
    if (e.tipo === 'turno') this.comecar(e.id, r, e.em);
    else if (e.tipo === 'pedidos') this.pedidos(r, e.em, e.n);
    else if (e.tipo === 'resultado') this.resultado(e.id, r, e);
    else {
      if (r.turno) this.fecharTurno(e.id, r, e.em, null, null, false, 'sessao-encerrada');
      this.fecharEspera(e.id, r, e.em, 'sessao-encerrada');
      this.relogios.delete(e.id);
    }
  }

  private comecar(id: string, r: Relogio, em: number): void {
    if (r.turno) return;
    this.fecharEspera(id, r, em, 'mensagem');
    r.turno = { inicio: em, esperandoMs: 0, pedidosDesde: null };
  }

  private pedidos(r: Relogio, em: number, n: number): void {
    const t = r.turno;
    if (!t) return;
    if (n > 0 && t.pedidosDesde === null) t.pedidosDesde = em;
    else if (n === 0 && t.pedidosDesde !== null) {
      t.esperandoMs += Math.max(0, em - t.pedidosDesde);
      t.pedidosDesde = null;
    }
  }

  private fecharEspera(id: string, r: Relogio, em: number, ate: LinhaEspera['ate']): void {
    if (r.espera === null) return;
    this.d.gravar({ v: 1, tipo: 'espera', assunto: id, inicio: iso(r.espera), fim: iso(em), esperandoMs: Math.max(0, em - r.espera), ate });
    r.espera = null;
  }

  /** A base da conta do turno: o acumulado anterior desta consulta, o gravado do assunto, o do pai, ou zero. */
  private base(id: string, r: Relogio): { a: Acumulado; base: BaseDoCusto } {
    if (r.acumulado) return { a: r.acumulado, base: 'consulta' };
    const gravado = this.d.ultimo(id);
    if (gravado) return { a: gravado, base: 'arquivo' };
    const doPai = r.bifurcadaDe ? this.d.ultimo(r.bifurcadaDe) : null;
    if (doPai) return { a: doPai, base: 'pai' };
    return { a: { custoUsd: 0, tokens: { ...ZERO } }, base: 'zero' };
  }

  private resultado(id: string, r: Relogio, e: Extract<EventoMedida, { tipo: 'resultado' }>): void {
    if (!r.turno) r.turno = { inicio: e.em, esperandoMs: 0, pedidosDesde: null };
    const acumuladoUsd = numero(e.msg.total_cost_usd);
    const tokensAcumulados = tokensDoModelUsage(e.msg.modelUsage);
    const { a, base } = this.base(id, r);
    let custoUsd: number | null = null;
    let qualBase: BaseDoCusto | null = null;
    if (acumuladoUsd !== null) {
      const anterior = a.custoUsd ?? 0;
      qualBase = acumuladoUsd >= anterior ? base : 'recomecou';
      custoUsd = arredondar(acumuladoUsd >= anterior ? acumuladoUsd - anterior : acumuladoUsd);
    }
    let tokens: TokensMedida | null = null;
    if (tokensAcumulados) {
      const anterior = a.tokens ?? ZERO;
      const recomecou = CAMPOS.some((c) => tokensAcumulados[c] < anterior[c]);
      tokens = recomecou ? { ...tokensAcumulados } : { entrada: tokensAcumulados.entrada - anterior.entrada, saida: tokensAcumulados.saida - anterior.saida, cacheLida: tokensAcumulados.cacheLida - anterior.cacheLida, cacheCriada: tokensAcumulados.cacheCriada - anterior.cacheCriada };
    } else tokens = tokensDoUsage(e.msg.usage);
    const ok = e.msg.subtype === 'success' && e.msg.is_error !== true;
    this.fecharTurno(id, r, e.em, { custoUsd, acumuladoUsd, tokens, tokensAcumulados, base: qualBase }, e.modelo, ok, undefined, e.esforco ?? null);
    r.acumulado = { custoUsd: acumuladoUsd ?? r.acumulado?.custoUsd ?? null, tokens: tokensAcumulados ?? r.acumulado?.tokens ?? null };
    if (e.continua) r.turno = { inicio: e.em, esperandoMs: 0, pedidosDesde: null };
    else r.espera = e.em;
  }

  private fecharTurno(
    id: string,
    r: Relogio,
    em: number,
    uso: Pick<LinhaTurno, 'custoUsd' | 'acumuladoUsd' | 'tokens' | 'tokensAcumulados' | 'base'> | null,
    modelo: string | null,
    ok: boolean,
    motivo?: LinhaTurno['motivo'],
    esforco: string | null = null,
  ): void {
    const t = r.turno!;
    this.pedidos(r, em, 0);
    const total = Math.max(0, em - t.inicio);
    this.d.gravar({
      v: 1,
      tipo: 'turno',
      assunto: id,
      inicio: iso(t.inicio),
      fim: iso(em),
      ativoMs: Math.max(0, total - t.esperandoMs),
      esperandoMs: t.esperandoMs,
      ...(uso ?? { custoUsd: null, acumuladoUsd: null, tokens: null, tokensAcumulados: null, base: null }),
      modelo,
      esforco,
      conta: r.conta,
      ok,
      ...(motivo ? { motivo } : {}),
    });
    r.turno = null;
  }
}

/** Ids de sessão viram nome de arquivo: só o que não sai da pasta. */
const ID_VALIDO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

type Soma = MedidaAssunto & { ultimo: Acumulado | null };

const formatoDoDia = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' });
/** `AAAA-MM-DD` do instante, no fuso desta máquina; null sem data. */
function diaDe(ms: number): string | null {
  return Number.isFinite(ms) ? formatoDoDia.format(new Date(ms)) : null;
}

function somar(s: Soma, l: LinhaMedida): void {
  if (l.tipo === 'espera') {
    s.esperandoMs += numero(l.esperandoMs) ?? 0;
    return;
  }
  s.turnos += 1;
  s.ativoMs += numero(l.ativoMs) ?? 0;
  s.esperandoMs += numero(l.esperandoMs) ?? 0;
  const custo = numero(l.custoUsd);
  if (custo === null) s.semCusto += 1;
  else s.custoUsd = arredondar((s.custoUsd ?? 0) + custo);
  if (l.tokens) for (const c of CAMPOS) s.tokens[c] += numero(l.tokens[c]) ?? 0;
  if (numero(l.acumuladoUsd) !== null || l.tokensAcumulados) {
    s.ultimo = { custoUsd: numero(l.acumuladoUsd) ?? s.ultimo?.custoUsd ?? null, tokens: l.tokensAcumulados ?? s.ultimo?.tokens ?? null };
  }
}

/** O gasto de uma conta num mês-calendário (`AAAA-MM`, fuso desta máquina), pelos turnos gravados com a conta. */
export type GastoDoMes = { mes: string; custoUsd: number; turnos: number; semCusto: number };

/** `AAAA-MM` do instante, no fuso desta máquina. */
export function mesDe(ms: number): string {
  return (diaDe(ms) ?? '0000-00-00').slice(0, 7);
}

const novaSoma = (): Soma => ({ turnos: 0, ativoMs: 0, esperandoMs: 0, custoUsd: null, semCusto: 0, tokens: { ...ZERO }, ultimo: null });

/** As linhas inteiras de um arquivo de medida (a pela metade fica de fora). O livro de custos lê por aqui. */
export function lerLinhasDeMedida(texto: string): LinhaMedida[] {
  return lerLinhas(texto);
}

function lerLinhas(texto: string): LinhaMedida[] {
  const linhas: LinhaMedida[] = [];
  for (const bruta of texto.split('\n')) {
    if (!bruta.trim()) continue;
    try {
      const l = JSON.parse(bruta) as LinhaMedida;
      if (l && l.v === 1 && (l.tipo === 'turno' || l.tipo === 'espera')) linhas.push(l);
    } catch {
      // linha pela metade (o servidor caiu gravando): fica de fora da soma
    }
  }
  return linhas;
}

/**
 * Os arquivos de medida (`<pasta>/<id>.jsonl`, `0600`, numa pasta `0700`) e as somas em memória. Só este servidor
 * escreve neles, e só acrescentando: as somas são lidas uma vez na abertura e seguem cada linha gravada.
 */
export class LivroDeMedidas implements DepsMedidor {
  private readonly pasta: string;
  private readonly somas = new Map<string, Soma>();
  private fila: Promise<unknown> = Promise.resolve();
  /** Por conta e por mês, o custo dos turnos: é daqui que sai o gasto da conta API. */
  private readonly porConta = new Map<string, Map<string, GastoDoMes>>();
  /** Arquivos de medida que não deu para ler na abertura: com algum, a soma por conta é "não sei". */
  private ilegiveis = 0;
  /** Contas com linha que não chegou ao disco (disco cheio, por exemplo): daí em diante o gasto delas é "não sei". */
  private readonly semGravar = new Set<string>();

  private constructor(pasta: string) {
    this.pasta = pasta;
  }

  static async abrir(pasta: string): Promise<LivroDeMedidas> {
    await fs.mkdir(pasta, { recursive: true, mode: 0o700 });
    await fs.chmod(pasta, 0o700).catch(() => {});
    const livro = new LivroDeMedidas(pasta);
    const nomes = await fs.readdir(pasta).catch(() => {
      livro.ilegiveis += 1;
      return [] as string[];
    });
    for (const nome of nomes) {
      const id = nome.endsWith('.jsonl') ? nome.slice(0, -6) : '';
      if (!ID_VALIDO.test(id)) continue;
      const texto = await fs.readFile(path.join(pasta, nome), 'utf8').catch(() => {
        livro.ilegiveis += 1;
        return '';
      });
      const soma = novaSoma();
      for (const l of lerLinhas(texto)) {
        somar(soma, l);
        livro.somarNaConta(l);
      }
      livro.somas.set(id, soma);
    }
    return livro;
  }

  private somarNaConta(l: LinhaMedida): void {
    if (l.tipo !== 'turno' || !l.conta) return;
    const fim = Date.parse(l.fim);
    if (!Number.isFinite(fim)) return;
    const mes = mesDe(fim);
    const meses = this.porConta.get(l.conta) ?? new Map<string, GastoDoMes>();
    const g = meses.get(mes) ?? { mes, custoUsd: 0, turnos: 0, semCusto: 0 };
    g.turnos += 1;
    const custo = numero(l.custoUsd);
    if (custo === null) g.semCusto += 1;
    else g.custoUsd = arredondar(g.custoUsd + custo);
    meses.set(mes, g);
    this.porConta.set(l.conta, meses);
  }

  /**
   * Quanto a conta gastou no mês de `agora` (a soma do custo dos turnos gravados com ela). null: não sei (um arquivo de
   * medida não deu para ler na abertura, ou uma linha desta conta não chegou ao disco). "Não sei" nunca vira zero:
   * quem pergunta para saber se pode gastar não gasta.
   */
  gastoDaConta(conta: string, agora: number = Date.now()): GastoDoMes | null {
    if (this.ilegiveis > 0 || this.semGravar.has(conta)) return null;
    const mes = mesDe(agora);
    const g = this.porConta.get(conta)?.get(mes);
    return g ? { ...g } : { mes, custoUsd: 0, turnos: 0, semCusto: 0 };
  }

  gravar(l: LinhaMedida): void {
    if (!ID_VALIDO.test(l.assunto)) return;
    const soma = this.somas.get(l.assunto) ?? novaSoma();
    somar(soma, l);
    this.somarNaConta(l);
    this.somas.set(l.assunto, soma);
    const arquivo = path.join(this.pasta, `${l.assunto}.jsonl`);
    // Uma gravação de cada vez: as linhas entram na ordem em que aconteceram. Falha ao gravar não derruba a sessão.
    this.fila = this.fila
      .then(() => acrescentarLinha(arquivo, `${JSON.stringify(l)}\n`))
      .catch(() => {
        if (l.tipo === 'turno' && l.conta) this.semGravar.add(l.conta);
      });
  }

  ultimo(id: string): Acumulado | null {
    return this.somas.get(id)?.ultimo ?? null;
  }

  /** O total do assunto, para o cartão; null sem nenhuma linha. */
  totais(id: string): MedidaAssunto | null {
    const s = this.somas.get(id);
    if (!s) return null;
    const { ultimo: _u, ...total } = s;
    return { ...total, tokens: { ...total.tokens } };
  }

  /** As linhas do assunto, como estão no arquivo (para o livro de custos e os testes). */
  async linhas(id: string): Promise<LinhaMedida[]> {
    if (!ID_VALIDO.test(id)) return [];
    await this.esperar();
    return lerLinhas(await fs.readFile(path.join(this.pasta, `${id}.jsonl`), 'utf8').catch(() => ''));
  }

  /** Espera as gravações em curso. */
  async esperar(): Promise<void> {
    await this.fila;
  }
}
