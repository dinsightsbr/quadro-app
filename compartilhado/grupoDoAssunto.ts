// O grupo de um assunto por estado: o mesmo na vista Por estado, na paleta e no mapa.

import type { Assunto } from './tipos.ts';

export type GrupoDoAssunto = 'precisa' | 'pronto' | 'rodando' | 'parado';

/**
 * Precisa de você: há pergunta ou pedido de permissão. Rodando: trabalhando. Pronto para revisar: parado com PR que ainda
 * não foi mergeado. O resto, parado. A máquina fora do ar só tem o último estado conhecido: não diz que precisa de você.
 */
export function grupoDoAssunto(a: Pick<Assunto, 'foraDoAr' | 'estado' | 'aprovacoes' | 'prs'>): GrupoDoAssunto {
  if (a.foraDoAr) return 'parado';
  if (a.estado === 'esperando' || a.aprovacoes > 0) return 'precisa';
  if (a.estado === 'trabalhando') return 'rodando';
  if (a.prs.total > a.prs.mergeados) return 'pronto';
  return 'parado';
}
