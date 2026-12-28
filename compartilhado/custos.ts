// O livro de custos: o que o servidor e a tela dizem do mesmo jeito.

import type { PapelDeCusto } from './tipos.ts';

export const ROTULO_DO_PAPEL: Record<PapelDeCusto, string> = {
  sessao: 'Sessão do Quadro',
  filha: 'Filha',
  pergunta: 'Pergunta ao lado',
};

const FAMILIAS: Record<string, string> = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable' };

/**
 * O nome do modelo para somar e mostrar: `claude-opus-5-5` e `claude-opus-5-5-20261001` viram "Opus 5.5", o apelido
 * `opus` vira "Opus", e `[1m]` sai. O que não se reconhece fica como veio.
 */
export function nomeDoModelo(bruto: string | null | undefined): string | null {
  if (typeof bruto !== 'string' || !bruto.trim()) return null;
  const m = bruto.trim().toLowerCase().replace(/\[[^\]]*\]$/, '');
  if (FAMILIAS[m]) return FAMILIAS[m]!;
  const p = partesDoModelo(m);
  if (p) return `${FAMILIAS[p.familia]} ${p.maior}${p.menor !== null ? `.${p.menor}` : ''}`;
  return bruto.trim();
}

/**
 * A família e a versão de um id exato de modelo do Claude (`claude-opus-5-5`, `claude-haiku-4-5-20251001`,
 * `claude-3-5-sonnet-20241022`; o `[1m]` do fim não conta). null: não tem forma de id de modelo do Claude (o apelido
 * `opus` também não: ele não diz a versão).
 */
export function partesDoModelo(bruto: string | null | undefined): { familia: string; maior: number; menor: number | null } | null {
  if (typeof bruto !== 'string') return null;
  const m = bruto.trim().toLowerCase().replace(/\[[^\]]*\]$/, '');
  const novo = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(m);
  if (novo) return { familia: novo[1]!, maior: Number(novo[2]), menor: novo[3] ? Number(novo[3]) : null };
  const antigo = /^claude-(\d+)(?:-(\d))?-(opus|sonnet|haiku)(?:-\d{8})?$/.exec(m);
  if (antigo) return { familia: antigo[3]!, maior: Number(antigo[1]), menor: antigo[2] ? Number(antigo[2]) : null };
  return null;
}
