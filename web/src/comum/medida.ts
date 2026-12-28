// Textos da medida e do elo com a issue: duração, dinheiro e tokens.

import type { FonteElo } from '../../../compartilhado/elo.ts';
import type { MedidaAssunto } from '../../../compartilhado/tipos.ts';

export function duracao(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const resto = min % 60;
  return resto ? `${h} h ${resto} min` : `${h} h`;
}

export function dinheiro(usd: number): string {
  if (usd > 0 && usd < 0.005) return '< US$ 0,01';
  return `US$ ${usd.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function milhares(n: number): string {
  const um = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  if (n >= 1_000_000) return `${um(n / 1_000_000)} mi`;
  if (n >= 1000) return `${um(n / 1000)} mil`;
  return String(n);
}

/** "1 h 20 min · US$ 0,42": o tempo ativo e o custo, para o cartão. */
export function linhaDaMedida(m: MedidaAssunto): string {
  return `${duracao(m.ativoMs)} · ${m.custoUsd === null ? 'sem custo' : dinheiro(m.custoUsd)}`;
}

/** A dica com tudo o que foi medido. */
export function dicaDaMedida(m: MedidaAssunto): string {
  const t = m.tokens;
  return [
    `${m.turnos} ${m.turnos === 1 ? 'turno medido' : 'turnos medidos'} pelo Quadro`,
    `Trabalhando: ${duracao(m.ativoMs)}`,
    `Esperando você: ${duracao(m.esperandoMs)}`,
    `Custo: ${m.custoUsd === null ? 'a sessão não informou' : dinheiro(m.custoUsd)}${m.semCusto ? ` (${m.semCusto} sem custo)` : ''}`,
    `Tokens: ${milhares(t.entrada)} de entrada, ${milhares(t.saida)} de saída, ${milhares(t.cacheLida)} lidos do cache, ${milhares(t.cacheCriada)} gravados no cache`,
  ].join('\n');
}

export const ROTULO_FONTE: Record<FonteElo, string> = {
  manual: 'você escreveu',
  origem: 'o assunto nasceu dela',
  branch: 'pela branch',
  pr: 'pelo PR (Closes/Refs)',
};
