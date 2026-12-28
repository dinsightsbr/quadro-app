// Os textos da aba "Custos": custo conhecido em US$, desconhecido como desconhecido (nunca 0), a média por execução e a
// semana contra a anterior.

import type { LinhaDeCusto, LivroDeCustos, SomaDeCusto } from '../../../compartilhado/tipos.ts';
import { usd } from '../comum/numeros.ts';

/** "US$ 1,23", "US$ 1,23 + 2 sem custo", "desconhecido" (só execuções sem custo) ou "—" (nenhuma execução). */
export function custoDaSoma(s: SomaDeCusto): string {
  if (s.execucoes === 0) return '—';
  if (s.custoUsd === null) return 'desconhecido';
  return s.semCusto > 0 ? `${usd(s.custoUsd)} + ${s.semCusto} sem custo` : usd(s.custoUsd);
}

export const custoDaLinha = (l: LinhaDeCusto): string => (l.custoUsd === null ? 'desconhecido' : usd(l.custoUsd));

/** A média só das execuções com custo conhecido; null quando não há nenhuma. */
export function mediaPorExecucao(s: SomaDeCusto): number | null {
  const com = s.execucoes - s.semCusto;
  return s.custoUsd === null || com <= 0 ? null : s.custoUsd / com;
}

/** A semana até agora contra a anterior até o mesmo ponto: "+25%", "−10%", "igual" ou null (sem base para comparar). */
export function variacaoDaSemana(l: LivroDeCustos): string | null {
  const antes = l.semana.anteriorAteAgora.custoUsd;
  const agora = l.semana.atual.custoUsd ?? 0;
  if (antes === null || antes <= 0) return null;
  const v = Math.round(((agora - antes) / antes) * 100);
  return v === 0 ? 'igual' : v > 0 ? `+${v}%` : `−${Math.abs(v)}%`;
}

const MIL = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

/** Tokens somados (entrada, saída e cache), em mil ou milhão. */
export function tokens(s: { entrada: number; saida: number; cacheLida: number; cacheCriada: number } | null): string {
  if (!s) return '—';
  const n = s.entrada + s.saida + s.cacheLida + s.cacheCriada;
  if (n === 0) return '—';
  if (n >= 1e6) return `${MIL.format(n / 1e6)} mi`;
  if (n >= 1e3) return `${MIL.format(n / 1e3)} mil`;
  return String(n);
}

/** "seg 30/11" a partir de AAAA-MM-DD. */
export function diaCurto(dia: string): string {
  const [a, m, d] = dia.split('-').map(Number);
  const semana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(Date.UTC(a!, m! - 1, d!)).getUTCDay()];
  return `${semana} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

export const ROTULO_DA_FONTE: Partial<Record<LinhaDeCusto['fonte'], string>> = { sessao: 'Sessões do Quadro', pergunta: 'Perguntas ao lado' };
