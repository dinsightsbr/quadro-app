// A versão do quadro, para o ETag de /api/quadro. O servidor avisa a tela a cada mudança em qualquer sessão,
// inclusive nas que o filtro dela esconde; a tela relê mandando a versão que tem, e se nada do que ela vê mudou
// o servidor responde 304, sem corpo: a tela não baixa nem compara de novo uns 2 MB de quadro.

import { createHash } from 'node:crypto';
import type { Quadro } from '../compartilhado/tipos.ts';

/**
 * Dois valores do quadro (objetos, listas, textos e números, como no JSON) são iguais? Para no primeiro que
 * difere e não monta texto nenhum: a passada de 5 s compara o quadro inteiro, com as headless de todos os dias,
 * e serializar tudo a cada passada custava mais que comparar.
 */
export function mesmoValor(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const lista = b as unknown[];
    if (a.length !== lista.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!mesmoValor(a[i], lista[i])) return false;
    return true;
  }
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const chaves = Object.keys(x);
  if (chaves.length !== Object.keys(y).length) return false;
  for (const k of chaves) if (!Object.hasOwn(y, k) || !mesmoValor(x[k], y[k])) return false;
  return true;
}

/**
 * Muda quando muda o que a resposta traz. Não contam a hora em que o quadro foi montado (`geradoEm`, a cada
 * leitura), nem a das outras máquinas, nem o `vistoEm` delas (a cada 5 s): a tela não mostra nenhum dos três.
 */
export function versaoDoQuadro(q: Quadro): string {
  const estavel = { ...q, geradoEm: '', maquinas: q.maquinas?.map((m) => ({ ...m, vistoEm: null, quadro: m.quadro ? { ...m.quadro, geradoEm: '' } : m.quadro })) };
  return `"${createHash('sha1').update(JSON.stringify(estavel)).digest('base64url')}"`;
}
