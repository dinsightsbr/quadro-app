// Capítulos de um assunto: o primeiro, um a cada compactação da sessão (lidos da transcrição) e os que a pessoa abriu
// com "Novo capítulo" (guardados no estado, pela posição na transcrição).

import type { Capitulo } from '../compartilhado/tipos.ts';
import type { EstadoAssunto } from './estado.ts';
import type { ResumoSessao } from './transcricao.ts';

/** `inicio`: byte da transcrição em que o capítulo começa. */
export type CapituloInterno = Capitulo & { inicio: number };

export function capitulosDoAssunto(r: ResumoSessao | null, salvo: EstadoAssunto): CapituloInterno[] {
  const caps: Omit<CapituloInterno, 'indice'>[] = r
    ? r.capitulos.map((c, i) => ({ titulo: c.titulo ?? (i === 0 ? 'Início' : 'Depois da compactação'), inicioEm: c.em, mensagens: c.mensagens, compactado: i > 0, manual: false, inicio: c.inicio }))
    : salvo.sdk
      ? [{ titulo: 'Início', inicioEm: salvo.pendente?.criadoEm ?? null, mensagens: null, compactado: false, manual: false, inicio: 0 }]
      : [];
  if (caps.length === 0) return [];
  for (const marca of [...(salvo.capitulos ?? [])].sort((a, b) => a.pos - b.pos)) {
    if (marca.pos <= caps[0]!.inicio || caps.some((c) => c.inicio === marca.pos)) continue;
    // O capítulo que a marca parte: a contagem de mensagens dele não vale mais para nenhum dos dois lados.
    const onde = caps.findLastIndex((c) => c.inicio < marca.pos);
    caps[onde]!.mensagens = null;
    caps.splice(onde + 1, 0, { titulo: marca.titulo ?? 'Novo capítulo', inicioEm: marca.em, mensagens: null, compactado: false, manual: true, inicio: marca.pos });
  }
  return caps.map((c, indice) => ({ ...c, indice, titulo: salvo.titulosCapitulos?.[String(c.inicio)] ?? c.titulo }));
}

/** Faixa de bytes de um capítulo; `fim` é até onde a transcrição vai. null se o capítulo não existe. */
export function faixaDe(caps: CapituloInterno[], indice: number, fim: number): { inicio: number; fim: number } | null {
  const cap = Number.isInteger(indice) ? caps[indice] : undefined;
  if (!cap) return null;
  return { inicio: cap.inicio, fim: Math.max(cap.inicio, caps[indice + 1]?.inicio ?? fim) };
}
