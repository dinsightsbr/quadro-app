// Quem fica em destaque no quadro: com um assunto aberto, a família dele; o resto esmaece.

import type { Assunto } from '../../../compartilhado/tipos.ts';
import { descendentes } from './layout.ts';

/** A família do assunto aberto: a raiz dele e todas as descendentes dela. Vazio quando nada está aberto. */
export function familiaDe(porId: Map<string, Assunto>, selecionado: string | null): Set<string> {
  if (!selecionado || !porId.has(selecionado)) return new Set();
  let raiz = selecionado;
  for (let n = 0; n < 1000; n += 1) {
    const pai = porId.get(raiz)?.pai;
    if (!pai || !porId.has(pai)) break;
    raiz = pai;
  }
  return new Set([raiz, ...descendentes(porId, raiz)]);
}

/** O cartão esmaece quando não casa com a busca ou quando há um assunto aberto e ele não é da família. */
export function esmaecido(id: string, casamComABusca: Set<string>, familia: Set<string>): boolean {
  return !casamComABusca.has(id) || (familia.size > 0 && !familia.has(id));
}
