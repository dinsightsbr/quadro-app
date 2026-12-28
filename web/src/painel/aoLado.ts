// A pergunta ao lado, a parte sem tela: o `/btw` do compositor (o mesmo nome do Claude Code), a tecla B do painel e as
// trocas (pergunta e resposta) que o painel ao lado mostra. Nada disso entra no fio.

import type { ResultadoAoLado } from '../../../compartilhado/tipos.ts';

/** Uma pergunta ao lado e o que voltou dela. */
export type TrocaAoLado = {
  n: number;
  pergunta: string;
  estado: 'respondendo' | 'respondida' | 'erro' | 'simulada';
  resposta: string | null;
  /** O motivo do erro, ou o que a simulação descreveu. */
  nota: string | null;
  custoUsd: number | null;
};

/** `/btw <pergunta>` no campo de mensagem vira pergunta ao lado; o resto é mensagem. null: não é pergunta ao lado. */
export function perguntaDoBtw(texto: string): string | null {
  const m = /^\s*\/btw(?:\s+([\s\S]*))?$/i.exec(texto);
  if (!m) return null;
  return (m[1] ?? '').trim();
}

/** A tecla B abre a pergunta ao lado: sem modificador e fora de campo de texto, do terminal e de diálogo modal. */
export function ehAtalhoPerguntaAoLado(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; target: EventTarget | null }): boolean {
  if (e.key !== 'b' && e.key !== 'B') return false;
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const alvo = e.target as (HTMLElement & { isContentEditable?: boolean }) | null;
  if (!alvo || typeof alvo.closest !== 'function') return true;
  if (alvo.isContentEditable) return false;
  return !alvo.closest('input, textarea, select, [contenteditable="true"], .xterm, [aria-modal="true"]');
}

/** O que a resposta do servidor faz com a troca que esperava. */
export function trocaRespondida(t: TrocaAoLado, r: ResultadoAoLado): TrocaAoLado {
  if (r.simulado) return { ...t, estado: 'simulada', resposta: null, nota: [r.mensagem, ...r.passos].join('\n'), custoUsd: null };
  if (!r.ok) return { ...t, estado: 'erro', resposta: r.resposta, nota: r.mensagem, custoUsd: r.custoUsd };
  return { ...t, estado: 'respondida', resposta: r.resposta ?? '(sem texto na resposta)', nota: null, custoUsd: r.custoUsd };
}

/** A troca que falhou antes de chegar ao servidor (rede, 403, 404). */
export const trocaComErro = (t: TrocaAoLado, motivo: string): TrocaAoLado => ({ ...t, estado: 'erro', resposta: null, nota: motivo, custoUsd: null });
