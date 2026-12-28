// Paleta de cores que a pessoa pode dar a um assunto. O servidor guarda só o nome; os tons de cada tema ficam em
// web/src/estilo/tokens.css (--q-<cor> e --q-<cor>-bg).

export const CORES_ASSUNTO = ['vermelho', 'laranja', 'amarelo', 'verde', 'turquesa', 'azul', 'roxo', 'rosa'] as const;
export type CorAssunto = (typeof CORES_ASSUNTO)[number];

export const ROTULO_COR: Record<CorAssunto, string> = { vermelho: 'Vermelho', laranja: 'Laranja', amarelo: 'Amarelo', verde: 'Verde', turquesa: 'Turquesa', azul: 'Azul', roxo: 'Roxo', rosa: 'Rosa' };

/** A cor, se for uma da paleta. Qualquer outra coisa (arquivo editado à mão, versão mais nova) vira null. */
export function corValida(v: unknown): CorAssunto | null {
  return typeof v === 'string' && (CORES_ASSUNTO as readonly string[]).includes(v) ? (v as CorAssunto) : null;
}
