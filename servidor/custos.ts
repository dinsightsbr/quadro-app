// O livro de custos: uma linha por execução, lida das fontes que já existem, sem gravar nada nelas.
//
// - os turnos das sessões do Quadro: `<dados>/medidas/<id>.jsonl`, linhas `turno`;
// - as perguntas ao lado: `<dados>/perguntas-ao-lado/livro.jsonl`.
//
// A soma (por issue, conta, modelo, papel e modelo, dia e semana) e o CSV saem daqui. Custo desconhecido fica null,
// nunca 0.

import fs from 'node:fs/promises';
import path from 'node:path';
import { nomeDoModelo, ROTULO_DO_PAPEL } from '../compartilhado/custos.ts';
import type { FonteLidaDeCusto, LinhaDeCusto, LivroDeCustos, SomaDeCusto, TokensMedida } from '../compartilhado/tipos.ts';
import { decodificarJsonl } from './arquivos.ts';
import { lerLinhasDeMedida, type LinhaMedida } from './medida.ts';
import { FUSO } from './fuso.ts';

const DIA_MS = 24 * 3_600_000;
const MAX_LINHAS_NA_TELA = 200;
const MAX_LIVRO = 64 * 1024 * 1024;

export type AssuntoDeCusto = { titulo: string; pai: string | null; issue: { repo: string; numero: number; url: string | null } | null };

export type ContextoDeCusto = {
  maquina: string;
  agora: number;
  /** O nome da conta pelo id (o das medidas). */
  nomeDaConta: (id: string) => string;
  /** O título, o pai e a issue (o elo de agora) do assunto; null quando o quadro não o conhece mais. */
  assunto: (id: string) => AssuntoDeCusto | null;
};

const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const ESFORCOS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);
/** Um dos cinco nomes de esforço; qualquer outra coisa (sem campo, número, texto estranho) é "não se sabe". */
const esforco = (v: unknown): string | null => (typeof v === 'string' && ESFORCOS.has(v) ? v : null);
const arredondar = (v: number) => Math.round(v * 1e6) / 1e6;
const ZERO: TokensMedida = { entrada: 0, saida: 0, cacheLida: 0, cacheCriada: 0 };
const CAMPOS = ['entrada', 'saida', 'cacheLida', 'cacheCriada'] as const;

// ---------- o elo com a issue ----------

const repoCurto = (repo: string): string => repo.slice(repo.lastIndexOf('/') + 1);
const chaveDaIssue = (repo: string, n: number) => `${repo.toLowerCase()}#${n}`;

function urlDaIssue(repo: string, n: number): string | null {
  return /^[\w.-]+\/[\w.-]+$/.test(repo) ? `https://github.com/${repo}/issues/${n}` : null;
}

// ---------- fonte 1: os turnos das sessões do Quadro ----------

function linhasDasMedidas(porAssunto: Map<string, LinhaMedida[]>, ctx: ContextoDeCusto): LinhaDeCusto[] {
  const saida: LinhaDeCusto[] = [];
  for (const [id, linhas] of porAssunto) {
    const a = ctx.assunto(id);
    for (const l of linhas) {
      if (l.tipo !== 'turno') continue;
      const issue = a?.issue ? { repo: a.issue.repo, numero: a.issue.numero, url: a.issue.url ?? urlDaIssue(a.issue.repo, a.issue.numero) } : null;
      saida.push({
        fonte: 'sessao',
        em: texto(l.fim) ?? texto(l.inicio) ?? new Date(0).toISOString(),
        maquina: ctx.maquina,
        conta: texto(l.conta) ? ctx.nomeDaConta(l.conta!) : null,
        modelo: texto(l.modelo),
        esforco: esforco(l.tipo === 'turno' ? l.esforco : null),
        papel: a?.pai ? 'filha' : 'sessao',
        issue,
        assunto: id,
        execucao: null,
        titulo: a?.titulo ?? `assunto ${id.slice(0, 8)}`,
        custoUsd: numero(l.custoUsd),
        tokens: l.tokens ? { entrada: numero(l.tokens.entrada) ?? 0, saida: numero(l.tokens.saida) ?? 0, cacheLida: numero(l.tokens.cacheLida) ?? 0, cacheCriada: numero(l.tokens.cacheCriada) ?? 0 } : null,
        tempoMs: numero(l.ativoMs),
        ok: typeof l.ok === 'boolean' ? l.ok : null,
      });
    }
  }
  return saida;
}

// ---------- fonte 2: as perguntas ao lado ----------

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const txt = (v: unknown, max = 80): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/**
 * Uma linha por pergunta ao lado de `<dados>/perguntas-ao-lado/livro.jsonl` (o papel `pergunta`, com o assunto). O livro
 * só tem números e nomes (`servidor/sessoes/perguntaAoLado.ts`): nem a pergunta nem a resposta.
 */
function linhasDasPerguntas(livro: unknown[], ctx: ContextoDeCusto): LinhaDeCusto[] {
  const saida: LinhaDeCusto[] = [];
  for (const bruto of livro) {
    const l = bruto as Record<string, unknown> | null;
    if (!l || typeof l !== 'object' || l.tipo !== 'pergunta-ao-lado' || typeof l.em !== 'string' || !Number.isFinite(Date.parse(l.em))) continue;
    const id = typeof l.assunto === 'string' && ID_DE_MEDIDA.test(l.assunto) ? l.assunto : null;
    if (!id) continue;
    const a = ctx.assunto(id);
    const conta = txt(l.conta);
    const t = l.tokens as Record<string, unknown> | null;
    const tokens = t && typeof t === 'object' ? { entrada: num(t.entrada) ?? 0, saida: num(t.saida) ?? 0, cacheLida: num(t.cacheLida) ?? 0, cacheCriada: num(t.cacheCriada) ?? 0 } : null;
    const issue = a?.issue ? { repo: a.issue.repo, numero: a.issue.numero, url: a.issue.url ?? urlDaIssue(a.issue.repo, a.issue.numero) } : null;
    saida.push({
      fonte: 'pergunta',
      em: l.em,
      maquina: ctx.maquina,
      conta: conta ? ctx.nomeDaConta(conta) : null,
      modelo: txt(l.modelo),
      esforco: null,
      papel: 'pergunta',
      issue,
      assunto: id,
      execucao: null,
      titulo: `Pergunta ao lado: ${a?.titulo ?? `assunto ${id.slice(0, 8)}`}`,
      custoUsd: num(l.custoUsd),
      tokens,
      tempoMs: num(l.tempoMs),
      ok: typeof l.ok === 'boolean' ? l.ok : null,
    });
  }
  return saida;
}


// ---------- a leitura, com cache por arquivo ----------

type Marca = string;
const marcaDe = (st: { mtimeMs: number; size: number }): Marca => `${st.mtimeMs}:${st.size}`;

/** Um livro só de acréscimo já lido: até onde (`posicao`, o fim da última linha inteira) e de que arquivo (`ino`). */
type LivroLido = { marca: Marca; ino: number; posicao: number; linhas: unknown[]; cortado: boolean };

/**
 * Lê um livro só de acréscimo. Com a leitura anterior do mesmo arquivo (mesmo inode, não encolheu), lê só os bytes que
 * entraram, até a última linha inteira. Arquivo trocado, que encolheu ou maior que `max` (só o fim dele vale) é lido de
 * novo.
 */
async function lerLivro(arquivo: string, max: number, st: { mtimeMs: number; size: number; ino: number }, anterior: LivroLido | undefined | null): Promise<LivroLido> {
  const marca = marcaDe(st);
  if (anterior && !anterior.cortado && anterior.ino === st.ino && st.size >= anterior.posicao && st.size <= max) {
    if (st.size === anterior.posicao) return { ...anterior, marca };
    const fh = await fs.open(arquivo, 'r');
    try {
      const buf = Buffer.alloc(st.size - anterior.posicao);
      const { bytesRead } = await fh.read(buf, 0, buf.length, anterior.posicao);
      const fim = buf.subarray(0, bytesRead).lastIndexOf(0x0a);
      if (fim < 0) return { ...anterior, marca };
      return { marca, ino: st.ino, posicao: anterior.posicao + fim + 1, linhas: anterior.linhas.concat(decodificarJsonl(buf.subarray(0, fim).toString('utf8'))), cortado: false };
    } finally {
      await fh.close();
    }
  }
  if (st.size > max) return { marca, ino: st.ino, posicao: st.size, ...(await lerJsonl(arquivo, max)) };
  const bruto = await fs.readFile(arquivo);
  const fim = bruto.lastIndexOf(0x0a);
  // A linha do fim sem a quebra está pela metade (quem grava acrescenta a linha inteira): entra na leitura seguinte.
  return { marca, ino: st.ino, posicao: fim + 1, linhas: fim < 0 ? [] : decodificarJsonl(bruto.subarray(0, fim).toString('utf8')), cortado: false };
}

async function lerJsonl(arquivo: string, max: number): Promise<{ linhas: unknown[]; cortado: boolean }> {
  const st = await fs.stat(arquivo);
  if (st.size > max) {
    // Grande demais para ler inteiro: só o fim (as execuções mais novas).
    const fh = await fs.open(arquivo, 'r');
    try {
      const buf = Buffer.alloc(max);
      await fh.read(buf, 0, max, st.size - max);
      const t = buf.toString('utf8');
      return { linhas: decodificarJsonl(t.slice(t.indexOf('\n') + 1)), cortado: true };
    } finally {
      await fh.close();
    }
  }
  return { linhas: decodificarJsonl(await fs.readFile(arquivo, 'utf8')), cortado: false };
}

const ID_DE_MEDIDA = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

/**
 * Uma fonte já lida do disco, ainda sem o contexto: `fonte` sem a contagem e o que vira linhas com ele. Separar as duas
 * etapas deixa o `livroMontado` saber, antes de converter, se alguma coisa mudou.
 */
type FonteLida = { fonte: Omit<FonteLidaDeCusto, 'linhas'>; linhas: (ctx: ContextoDeCusto) => LinhaDeCusto[] };

const semLinhas = (): LinhaDeCusto[] => [];
const comContagem = (f: Omit<FonteLidaDeCusto, 'linhas'>, n: number): FonteLidaDeCusto => ({ fonte: f.fonte, estado: f.estado, linhas: n, origem: f.origem, ...(f.aviso !== undefined ? { aviso: f.aviso } : {}) });

/** O livro montado guardado, com a chave dele e as linhas da semana anterior (para o "até este ponto", que anda com a hora). */
type LivroGuardado = { chave: string; livro: LivroDeCustos; daSemanaAnterior: LinhaDeCusto[] };

export class LeitorDeCustos {
  private readonly pastaDados: string;
  private readonly medidas = new Map<string, { marca: Marca; linhas: LinhaMedida[]; contas: string[] }>();
  private ordemDasMedidas = '';
  private perguntas: LivroLido | null = null;
  /** Anda a cada mudança no que foi lido do disco (arquivo novo, mudado, que saiu ou com erro). */
  private versao = 0;
  private guardado: LivroGuardado | null = null;
  private linhas: { chave: string; linhas: LinhaDeCusto[]; fontes: FonteLidaDeCusto[] } | null = null;
  /** Quantas vezes o livro foi montado de fato (o teste confere que o cache não monta à toa). */
  montagens = 0;

  constructor(o: { pastaDados: string }) {
    this.pastaDados = o.pastaDados;
  }

  async ler(ctx: ContextoDeCusto): Promise<{ linhas: LinhaDeCusto[]; fontes: FonteLidaDeCusto[] }> {
    return converter(await this.lerFontes(), ctx);
  }

  /**
   * O livro montado (`montarLivro`), guardado até uma fonte mudar (data, tamanho e inode de cada arquivo), o contexto
   * mudar (o nome das contas e os assuntos das medidas) ou o dia virar. Com a hora andando no mesmo dia, só a hora do
   * livro e a "semana anterior até este ponto" são refeitas. O resultado é o mesmo de montar do zero (custos.test.ts
   * confere).
   */
  async livroMontado(ctx: ContextoDeCusto): Promise<LivroDeCustos> {
    const lidas = await this.linhasGuardadas(ctx);
    const chave = `${lidas.chave}\n${diaNoFuso(ctx.agora)}`;
    let g = this.guardado;
    if (!g || g.chave !== chave) {
      const r = montarLivroComSemanaAnterior(lidas.linhas, lidas.fontes, ctx);
      this.montagens += 1;
      this.guardado = g = { chave, livro: r.livro, daSemanaAnterior: r.daSemanaAnterior };
      return r.livro;
    }
    return { ...g.livro, geradoEm: new Date(ctx.agora).toISOString(), semana: { ...g.livro.semana, anteriorAteAgora: anteriorAteAgora(g.daSemanaAnterior, g.livro.semana.inicioAnterior, ctx.agora) } };
  }

  /**
   * As linhas e as fontes, como `ler` devolve, guardadas pela mesma chave do livro (sem o dia). Quem recebe não pode mudar
   * as listas (são as guardadas).
   */
  async linhasGuardadas(ctx: ContextoDeCusto): Promise<{ chave: string; linhas: LinhaDeCusto[]; fontes: FonteLidaDeCusto[] }> {
    const lidas = await this.lerFontes();
    const chave = `${this.versao}\n${this.assinaturaDoContexto(ctx)}`;
    if (this.linhas?.chave !== chave) this.linhas = { chave, ...converter(lidas, ctx) };
    return this.linhas;
  }

  /** O que do contexto entra nas linhas: a máquina, o nome das contas e os assuntos das medidas. */
  private assinaturaDoContexto(ctx: ContextoDeCusto): string {
    const contas = new Set<string>();
    const assuntos: unknown[] = [];
    for (const [id, m] of this.medidas) {
      for (const c of m.contas) contas.add(c);
      assuntos.push(ctx.assunto(id));
    }
    // As perguntas ao lado também levam o nome da conta e o título do assunto.
    for (const l of this.perguntas?.linhas ?? []) {
      const x = l as { assunto?: unknown; conta?: unknown } | null;
      if (typeof x?.conta === 'string') contas.add(x.conta);
      if (typeof x?.assunto === 'string') assuntos.push(ctx.assunto(x.assunto));
    }
    return JSON.stringify([ctx.maquina, [...contas].map((c) => ctx.nomeDaConta(c)), assuntos]);
  }

  private async lerFontes(): Promise<FonteLida[]> {
    const [s, q] = await Promise.all([this.lerMedidas(), this.lerPerguntas()]);
    // As perguntas ao lado só entram quando esta máquina já fez alguma.
    return [s, ...(q ? [q] : [])];
  }

  /** Uma fonte com erro: anda a versão (nada fica guardado enquanto ela falha). */
  private erro(f: Omit<FonteLidaDeCusto, 'linhas'>): FonteLida {
    this.versao += 1;
    return { fonte: f, linhas: semLinhas };
  }

  private async lerPerguntas(): Promise<FonteLida | null> {
    const fonte = 'pergunta';
    const arquivo = path.join(this.pastaDados, 'perguntas-ao-lado', 'livro.jsonl');
    const st = await fs.lstat(arquivo).catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? null : e));
    if (st === null) {
      if (this.perguntas) this.versao += 1;
      this.perguntas = null;
      return null;
    }
    if (st instanceof Error || !st.isFile()) return this.erro({ fonte, estado: 'erro', origem: arquivo, aviso: st instanceof Error ? st.message : 'não é um arquivo comum' });
    if (this.perguntas?.marca !== marcaDe(st)) {
      try {
        this.perguntas = await lerLivro(arquivo, MAX_LIVRO, st, this.perguntas);
      } catch (e) {
        return this.erro({ fonte, estado: 'erro', origem: arquivo, aviso: (e as Error).message });
      }
      this.versao += 1;
    }
    const livro = this.perguntas!.linhas;
    return { fonte: { fonte, estado: 'lida', origem: arquivo }, linhas: (ctx) => linhasDasPerguntas(livro, ctx) };
  }

  private async lerMedidas(): Promise<FonteLida> {
    const pasta = path.join(this.pastaDados, 'medidas');
    const origem = pasta;
    let nomes: string[];
    try {
      nomes = await fs.readdir(pasta);
    } catch (e) {
      const ausente = (e as NodeJS.ErrnoException).code === 'ENOENT';
      if (this.medidas.size) {
        this.medidas.clear();
        this.versao += 1;
      }
      this.ordemDasMedidas = '';
      const f: Omit<FonteLidaDeCusto, 'linhas'> = { fonte: 'sessao', estado: ausente ? 'ausente' : 'erro', origem, ...(ausente ? {} : { aviso: (e as Error).message }) };
      return ausente ? { fonte: f, linhas: semLinhas } : this.erro(f);
    }
    const porAssunto = new Map<string, LinhaMedida[]>();
    for (const nome of nomes) {
      const id = nome.endsWith('.jsonl') ? nome.slice(0, -6) : '';
      if (!ID_DE_MEDIDA.test(id)) continue;
      const arquivo = path.join(pasta, nome);
      const st = await fs.stat(arquivo).catch(() => null);
      if (!st?.isFile()) continue;
      const marca = marcaDe(st);
      let c = this.medidas.get(id);
      if (!c || c.marca !== marca) {
        const linhas = lerLinhasDeMedida(await fs.readFile(arquivo, 'utf8').catch(() => ''));
        const contas = [...new Set(linhas.flatMap((l) => (l.tipo === 'turno' && texto(l.conta) ? [l.conta!] : [])))];
        c = { marca, linhas, contas };
        this.medidas.set(id, c);
        this.versao += 1;
      }
      porAssunto.set(id, c.linhas);
    }
    for (const id of this.medidas.keys()) if (!porAssunto.has(id)) this.medidas.delete(id);
    // A ordem da pasta é a ordem das linhas (e, no empate, das somas): ela também faz parte do que foi lido.
    const ordem = [...porAssunto.keys()].join('\n');
    if (ordem !== this.ordemDasMedidas) {
      this.ordemDasMedidas = ordem;
      this.versao += 1;
    }
    return { fonte: { fonte: 'sessao', estado: 'lida', origem }, linhas: (ctx) => linhasDasMedidas(porAssunto, ctx) };
  }

}

function converter(lidas: FonteLida[], ctx: ContextoDeCusto): { linhas: LinhaDeCusto[]; fontes: FonteLidaDeCusto[] } {
  const linhas: LinhaDeCusto[] = [];
  const fontes: FonteLidaDeCusto[] = [];
  for (const f of lidas) {
    const l = f.linhas(ctx);
    for (const x of l) linhas.push(x);
    fontes.push(comContagem(f.fonte, l.length));
  }
  return { linhas, fontes };
}

// ---------- a soma ----------

const novaSoma = (chave: string, rotulo: string, link: string | null = null): SomaDeCusto => ({ chave, rotulo, link, execucoes: 0, custoUsd: null, semCusto: 0, tokens: { ...ZERO }, tempoMs: 0 });

function somar(s: SomaDeCusto, l: LinhaDeCusto): void {
  s.execucoes += 1;
  if (l.custoUsd === null) s.semCusto += 1;
  else s.custoUsd = arredondar((s.custoUsd ?? 0) + l.custoUsd);
  if (l.tokens) for (const c of CAMPOS) s.tokens[c] += l.tokens[c];
  s.tempoMs += l.tempoMs ?? 0;
}

/** Do mais caro ao mais barato; o desconhecido depois de todo custo conhecido, e o "sem" sempre por último. */
const ordemDeCusto = (a: SomaDeCusto, b: SomaDeCusto) => Number(a.chave === '') - Number(b.chave === '') || (b.custoUsd ?? -1) - (a.custoUsd ?? -1) || b.execucoes - a.execucoes || a.rotulo.localeCompare(b.rotulo);

function agrupar(linhas: LinhaDeCusto[], chaves: (l: LinhaDeCusto) => { chave: string; rotulo: string; link?: string | null }[]): SomaDeCusto[] {
  const mapa = new Map<string, SomaDeCusto>();
  for (const l of linhas) {
    for (const k of chaves(l)) {
      let s = mapa.get(k.chave);
      if (!s) mapa.set(k.chave, (s = novaSoma(k.chave, k.rotulo, k.link ?? null)));
      somar(s, l);
    }
  }
  return [...mapa.values()].sort(ordemDeCusto);
}

/** AAAA-MM-DD no fuso desta máquina. */
function diaNoFuso(ms: number, fuso = FUSO): string {
  let f = formatos.get(fuso);
  if (!f) formatos.set(fuso, (f = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' })));
  return f.format(ms);
}
/** Um formatador por fuso: criar um a cada linha era a maior parte do tempo de montar o livro. */
const formatos = new Map<string, Intl.DateTimeFormat>();

const somarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00.000Z`) + n * DIA_MS).toISOString().slice(0, 10);

/** A segunda-feira da semana do dia (AAAA-MM-DD). */
function segundaDe(dia: string): string {
  const semana = new Date(`${dia}T00:00:00.000Z`).getUTCDay();
  return somarDias(dia, -((semana + 6) % 7));
}

const rotuloDaIssue = (l: LinhaDeCusto): string => `${repoCurto(l.issue!.repo)}#${l.issue!.numero}`;

export function montarLivro(linhas: LinhaDeCusto[], fontes: FonteLidaDeCusto[], ctx: ContextoDeCusto): LivroDeCustos {
  return montarLivroComSemanaAnterior(linhas, fontes, ctx).livro;
}

/** A semana anterior até a mesma hora de agora (a única soma que anda com o relógio dentro do dia). */
function anteriorAteAgora(daSemanaAnterior: LinhaDeCusto[], inicioAnterior: string, agora: number): SomaDeCusto {
  const limite = agora - 7 * DIA_MS;
  const s = novaSoma(inicioAnterior, 'Semana anterior até este ponto');
  for (const l of daSemanaAnterior) if (Date.parse(l.em) <= limite) somar(s, l);
  return s;
}

function montarLivroComSemanaAnterior(linhas: LinhaDeCusto[], fontes: FonteLidaDeCusto[], ctx: ContextoDeCusto): { livro: LivroDeCustos; daSemanaAnterior: LinhaDeCusto[] } {
  const hoje = diaNoFuso(ctx.agora);
  const inicio = segundaDe(hoje);
  const inicioAnterior = somarDias(inicio, -7);
  const diaDe = new Map<LinhaDeCusto, string>();
  for (const l of linhas) diaDe.set(l, diaNoFuso(Date.parse(l.em)));
  const semanaDe = (l: LinhaDeCusto) => segundaDe(diaDe.get(l)!);
  const so = (f: (l: LinhaDeCusto) => boolean, chave: string, rotulo: string) => {
    const s = novaSoma(chave, rotulo);
    for (const l of linhas) if (f(l)) somar(s, l);
    return s;
  };
  const daSemanaAnterior = linhas.filter((l) => semanaDe(l) === inicioAnterior);

  const issueKey = (l: LinhaDeCusto) => (l.issue ? chaveDaIssue(l.issue.repo, l.issue.numero) : '');
  const porIssue = agrupar(linhas, (l) => [l.issue ? { chave: issueKey(l), rotulo: rotuloDaIssue(l), link: l.issue.url } : { chave: '', rotulo: '(sem issue)' }]);
  const porConta = agrupar(linhas, (l) => [l.conta ? { chave: l.conta, rotulo: l.conta } : { chave: '', rotulo: '(conta desconhecida)' }]);
  const porModelo = agrupar(linhas, (l) => {
    const m = nomeDoModelo(l.modelo);
    return [m ? { chave: m, rotulo: m } : { chave: '', rotulo: '(modelo desconhecido)' }];
  });
  const porPapelEModelo = agrupar(linhas, (l) => {
    const m = nomeDoModelo(l.modelo) ?? '(modelo desconhecido)';
    return [{ chave: `${l.papel}|${m}|${l.esforco ?? ''}`, rotulo: `${ROTULO_DO_PAPEL[l.papel]} · ${m} · ${l.esforco ? `esforço ${l.esforco}` : 'esforço ?'}` }];
  });

  const dias = Array.from({ length: 14 }, (_, i) => somarDias(hoje, i - 13));
  const porDiaMapa = new Map(dias.map((d) => [d, novaSoma(d, d)]));
  const semanas = Array.from({ length: 8 }, (_, i) => somarDias(inicio, (i - 7) * 7));
  const porSemanaMapa = new Map(semanas.map((d) => [d, novaSoma(d, `semana de ${d}`)]));
  for (const l of linhas) {
    const d = porDiaMapa.get(diaDe.get(l)!);
    if (d) somar(d, l);
    const s = porSemanaMapa.get(semanaDe(l));
    if (s) somar(s, l);
  }

  const maisCaros = agrupar(linhas, (l) => {
    if (l.issue) return [{ chave: `issue:${issueKey(l)}`, rotulo: rotuloDaIssue(l), link: l.issue.url }];
    if (l.assunto) return [{ chave: `assunto:${l.assunto}`, rotulo: l.titulo }];
    return [{ chave: `execucao:${l.fonte}:${l.execucao ?? l.em}`, rotulo: l.titulo }];
  })
    .filter((s) => s.custoUsd !== null)
    .slice(0, 10);

  const livro: LivroDeCustos = {
    versao: 1,
    maquina: ctx.maquina,
    geradoEm: new Date(ctx.agora).toISOString(),
    fuso: FUSO,
    fontes,
    total: so(() => true, 'total', 'Total'),
    semana: {
      inicio,
      inicioAnterior,
      atual: so((l) => semanaDe(l) === inicio, inicio, 'Esta semana'),
      anterior: so((l) => semanaDe(l) === inicioAnterior, inicioAnterior, 'Semana anterior'),
      anteriorAteAgora: anteriorAteAgora(daSemanaAnterior, inicioAnterior, ctx.agora),
    },
    porIssue,
    porConta,
    porModelo,
    porPapelEModelo,
    porDia: dias.map((d) => porDiaMapa.get(d)!),
    porSemana: semanas.map((d) => porSemanaMapa.get(d)!),
    maisCaros,
    linhas: [...linhas].sort((a, b) => Date.parse(b.em) - Date.parse(a.em)).slice(0, MAX_LINHAS_NA_TELA),
    totalDeLinhas: linhas.length,
  };
  return { livro, daSemanaAnterior };
}

// ---------- o CSV ----------

const COLUNAS = ['data', 'maquina', 'fonte', 'conta', 'modelo', 'esforco', 'papel', 'repo', 'issue', 'assunto', 'execucao', 'titulo', 'custo_usd', 'tokens_entrada', 'tokens_saida', 'tokens_cache_lida', 'tokens_cache_criada', 'tempo_s', 'ok'];

/** Um campo do CSV: texto que começa como fórmula ganha um apóstrofo (a planilha não executa), e aspas quando precisa. */
function campo(v: string | number | null): string {
  if (v === null) return '';
  if (typeof v === 'number') return String(v);
  const t = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(t) || t !== v ? `"${t.replace(/"/g, '""')}"` : t;
}

export function paraCsv(linhas: LinhaDeCusto[]): string {
  const corpo = [...linhas]
    .sort((a, b) => Date.parse(a.em) - Date.parse(b.em))
    .map((l) =>
      [
        l.em,
        l.maquina,
        l.fonte,
        l.conta,
        l.modelo,
        l.esforco,
        l.papel,
        l.issue?.repo ?? null,
        l.issue?.numero ?? null,
        l.assunto,
        l.execucao,
        l.titulo,
        l.custoUsd,
        l.tokens?.entrada ?? null,
        l.tokens?.saida ?? null,
        l.tokens?.cacheLida ?? null,
        l.tokens?.cacheCriada ?? null,
        l.tempoMs === null ? null : Math.round(l.tempoMs / 1000),
        l.ok === null ? null : l.ok ? 'sim' : 'nao',
      ]
        .map(campo)
        .join(','),
    );
  return `${[COLUNAS.join(','), ...corpo].join('\n')}\n`;
}

/**
 * Grava o CSV em `<dados>/custos/custos-AAAA-MM-DD-HHMMSS.csv` (na hora desta máquina; pasta `0700`, arquivo `0600`), com
 * criação exclusiva: nunca sobrescreve. Devolve o caminho. Nada vai para a pasta de downloads.
 */
export async function exportarCsv(pastaDados: string, linhas: LinhaDeCusto[], agora: number): Promise<string> {
  const pasta = path.join(pastaDados, 'custos');
  await fs.mkdir(pasta, { recursive: true, mode: 0o700 });
  await fs.chmod(pasta, 0o700).catch(() => {});
  const hora = new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(agora)).replace(/:/g, '');
  const nome = `custos-${diaNoFuso(agora)}-${hora}`;
  const conteudo = paraCsv(linhas);
  for (let n = 1; n < 100; n += 1) {
    const arquivo = path.join(pasta, `${nome}${n === 1 ? '' : `-${n}`}.csv`);
    try {
      await fs.writeFile(arquivo, conteudo, { flag: 'wx', mode: 0o600 });
      return arquivo;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
  throw new Error('não achei um nome livre para o CSV na pasta custos');
}
