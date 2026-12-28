// Os avisos: o que passou a precisar da pessoa, para ela saber sem abrir o Quadro.
//
// A cada passada, o servidor diz o que está pendente agora (assunto esperando a pessoa, conta API perto do teto); o que
// não estava na leitura anterior vira um aviso, uma vez só. A primeira leitura de cada fonte só marca o ponto de partida:
// reiniciar o servidor não avisa de novo o que já esperava. Os avisos vão para o evento SSE `aviso` (a aba do Quadro, com
// a Notification API) e para `<dados>/avisos.jsonl` (0600), que outro programa pode ler, como a rota
// `GET /api/avisos?desde=<seq>`. Os das máquinas pareadas chegam pelo par (`receber`).

import fs from 'node:fs/promises';
import path from 'node:path';
import { ehPerguntaRegistrada } from '../compartilhado/precisa.ts';
import type { Aviso, ListaAvisos, Quadro, TipoAviso } from '../compartilhado/tipos.ts';
import { comApi, textoDoGasto } from '../compartilhado/contaApi.ts';
import { acrescentarLinha, gravarAtomico } from './arquivos.ts';

export type Pendencia = { chave: string; tipo: TipoAviso; titulo: string; texto: string; assuntoId?: string };

/** Quantos avisos ficam na memória e no arquivo (o arquivo é reescrito curto quando passa do dobro). */
const MAX_PADRAO = 200;
const MAX_TEXTO = 500;
const TIPOS: readonly TipoAviso[] = ['assunto-esperando', 'conta-api'];

/**
 * Assunto que precisa da pessoa: pedido de permissão aberto, pergunta no fim do turno, limite da conta (`Assunto.precisa`).
 * O turno que só acabou ("Aguardando sua mensagem") não avisa ninguém.
 */
export function pendenciasDoQuadro(q: Quadro): Pendencia[] {
  return [...pendenciasDosAssuntos(q), ...pendenciasDasContasApi(q)];
}

/**
 * A conta API que passou de 80% do teto do mês, ou chegou a ele: um aviso por conta, mês e situação. Só as contas desta
 * máquina (as das outras têm o id com a máquina na frente).
 */
export function pendenciasDasContasApi(q: Quadro): Pendencia[] {
  return (q.contas ?? [])
    .filter((c) => c.api && c.gasto && !c.id.includes(':') && (c.gasto.estado === 'aviso' || c.gasto.estado === 'teto'))
    .map((c) => ({
      chave: `conta-api:${c.id}:${c.gasto!.mes}:${c.gasto!.estado}`,
      tipo: 'conta-api' as const,
      titulo: c.gasto!.estado === 'teto' ? `Conta ${comApi(c.nome)} no teto do mês` : `Conta ${comApi(c.nome)} acima de 80% do teto`,
      texto: c.gasto!.estado === 'teto' ? c.gasto!.motivo ?? textoDoGasto(c.gasto!) : `${textoDoGasto(c.gasto!)}. No teto, o Quadro não abre sessão nem manda mensagem nela.`,
    }));
}

function pendenciasDosAssuntos(q: Quadro): Pendencia[] {
  return q.assuntos
    .filter((a) => a.estado === 'esperando' || a.aprovacoes > 0)
    .map((a) => {
      // A pergunta que a sessão registrou leva só o título: o aviso diz que é uma decisão.
      const motivos = (a.precisa ?? []).map((m) => (ehPerguntaRegistrada(m) ? `decisão · ${m.texto}` : m.texto));
      return {
        chave: `assunto:${a.id}`,
        tipo: 'assunto-esperando' as const,
        titulo: a.aprovacoes > 0 ? `Pedido de permissão${a.aprovacoes > 1 ? ` (${a.aprovacoes})` : ''}` : 'Precisa de você',
        texto: motivos.length ? `${a.titulo}: ${motivos.join('; ')}` : a.titulo,
        assuntoId: a.id,
      };
    });
}

const corte = (v: unknown, max = MAX_TEXTO): string | null => (typeof v === 'string' ? v.slice(0, max) : null);

/** O que chegou do par, conferido campo a campo: aviso torto fica de fora. null: nem é uma lista de avisos. */
export function avisosRecebidos(dados: unknown): ListaAvisos | null {
  const d = dados as { seq?: unknown; avisos?: unknown } | null;
  if (!d || typeof d !== 'object' || typeof d.seq !== 'number' || !Number.isSafeInteger(d.seq) || !Array.isArray(d.avisos)) return null;
  const avisos: Aviso[] = [];
  for (const bruto of d.avisos as unknown[]) {
    const a = bruto as Record<string, unknown> | null;
    if (!a || typeof a !== 'object' || typeof a.seq !== 'number' || !Number.isSafeInteger(a.seq)) continue;
    const tipo = TIPOS.find((t) => t === a.tipo);
    const [em, maquina, chave, titulo, texto] = [corte(a.em, 40), corte(a.maquina, 60), corte(a.chave, 200), corte(a.titulo, 200), corte(a.texto)];
    if (!tipo || em === null || maquina === null || chave === null || titulo === null || texto === null) continue;
    const assuntoId = typeof a.assuntoId === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(a.assuntoId) ? a.assuntoId : undefined;
    avisos.push({ seq: a.seq, em, tipo, maquina, chave, titulo, texto, ...(assuntoId ? { assuntoId } : {}) });
  }
  return { seq: d.seq, avisos };
}

type DepsCaixa = { arquivo: string; maquina: string; agora: () => number; emitir: (a: Aviso) => void; max?: number };

export class CaixaDeAvisos {
  private avisos: Aviso[];
  private seq: number;
  private linhasNoArquivo: number;
  /** O que estava pendente na última leitura de cada fonte; ausente: a fonte ainda não leu (a próxima só marca o ponto). */
  private readonly ultimas = new Map<string, Set<string>>();
  /** Até onde já vieram os avisos de cada máquina pareada (o seq de lá). */
  private readonly cursores = new Map<string, number>();
  private fila: Promise<void> = Promise.resolve();
  private readonly max: number;
  private readonly d: DepsCaixa;

  private constructor(d: DepsCaixa, avisos: Aviso[], linhas: number) {
    this.d = d;
    this.max = d.max ?? MAX_PADRAO;
    this.avisos = avisos.slice(-this.max);
    this.seq = avisos.reduce((m, a) => Math.max(m, a.seq), 0);
    this.linhasNoArquivo = linhas;
  }

  /** Lê o arquivo (linha ruim é ignorada) para continuar a contagem de onde parou. */
  static async abrir(d: DepsCaixa): Promise<CaixaDeAvisos> {
    const texto = await fs.readFile(d.arquivo, 'utf8').catch(() => '');
    const linhas = texto.split('\n').filter((l) => l.trim() !== '');
    const avisos = linhas.flatMap((l) => {
      let bruto: unknown;
      try {
        bruto = JSON.parse(l);
      } catch {
        return [];
      }
      const [a] = avisosRecebidos({ seq: 0, avisos: [bruto] })?.avisos ?? [];
      if (!a) return [];
      // Os vindos de outra máquina guardam o id dela.
      const maquinaId = (bruto as { maquinaId?: unknown }).maquinaId;
      return [typeof maquinaId === 'string' && /^[A-Za-z0-9._-]{1,63}$/.test(maquinaId) ? { ...a, maquinaId } : a];
    });
    return new CaixaDeAvisos(d, avisos, linhas.length);
  }

  /** O que está pendente agora na fonte `fonte`; devolve os avisos novos (o que não estava na leitura anterior). */
  observar(fonte: string, pendencias: Pendencia[]): Aviso[] {
    const antes = this.ultimas.get(fonte);
    this.ultimas.set(fonte, new Set(pendencias.map((p) => p.chave)));
    if (!antes) return [];
    return this.guardar(pendencias.filter((p) => !antes.has(p.chave)).map((p) => ({ ...p, maquina: this.d.maquina })));
  }

  /** Os avisos de uma máquina pareada (`GET /par/api/avisos`): a primeira resposta só marca o ponto. */
  receber(maquinaId: string, lista: ListaAvisos): Aviso[] {
    const cursor = this.cursores.get(maquinaId);
    this.cursores.set(maquinaId, lista.seq);
    // Primeira vez, ou a máquina de lá recomeçou a contar: só marca o ponto, sem repetir o que já foi.
    if (cursor === undefined || lista.seq < cursor) return [];
    return this.guardar(
      lista.avisos
        .filter((a) => a.seq > cursor)
        .sort((a, b) => a.seq - b.seq)
        .map(({ seq: _seq, em: _em, ...a }) => ({ ...a, maquinaId })),
    );
  }

  /** O seq em que a máquina pareada está, para pedir só o que falta. */
  cursorDe(maquinaId: string): number | undefined {
    return this.cursores.get(maquinaId);
  }

  /** `soDestaMaquina`: o que vai para o par (sem os que vieram de outras pareadas, que voltariam em laço). */
  desde(seq: number, o: { soDestaMaquina?: boolean } = {}): ListaAvisos {
    const avisos = this.avisos.filter((a) => a.seq > seq && !(o.soDestaMaquina && a.maquinaId));
    return { seq: this.seq, avisos };
  }

  /** Espera as gravações pendentes (testes e parada). */
  gravado(): Promise<void> {
    return this.fila;
  }

  private guardar(novos: Omit<Aviso, 'seq' | 'em'>[]): Aviso[] {
    if (!novos.length) return [];
    const em = new Date(this.d.agora()).toISOString();
    const avisos = novos.map((n) => ({ seq: (this.seq += 1), em, ...n }));
    this.avisos = [...this.avisos, ...avisos].slice(-this.max);
    this.gravar(avisos);
    for (const a of avisos) {
      try {
        this.d.emitir(a);
      } catch {
        // um ouvinte quebrado não segura os avisos
      }
    }
    return avisos;
  }

  /** Acrescenta ao arquivo; passou do dobro do máximo, reescreve só os últimos (de uma vez, sem arquivo pela metade). */
  private gravar(avisos: Aviso[]): void {
    this.linhasNoArquivo += avisos.length;
    const curto = this.linhasNoArquivo > this.max * 2;
    if (curto) this.linhasNoArquivo = this.avisos.length;
    const retrato = curto ? this.avisos.slice() : avisos;
    this.fila = this.fila
      .then(async () => {
        await fs.mkdir(path.dirname(this.d.arquivo), { recursive: true });
        const texto = retrato.map((a) => `${JSON.stringify(a)}\n`).join('');
        if (curto) await gravarAtomico(this.d.arquivo, texto);
        else await acrescentarLinha(this.d.arquivo, texto);
      })
      .catch((e: unknown) => console.error(`[quadro] não consegui gravar os avisos: ${e instanceof Error ? e.message : String(e)}`));
  }
}
