// A mensagem que parou na pergunta "Você confia nesta pasta?". Ela pode ter saído do campo, de uma opção de resposta ou do
// "Retomar": seja de onde for, a caixa aparece no mesmo lugar, acima do campo de escrever da conversa.

import { useSyncExternalStore } from 'react';
import type { PedidoDeConfianca } from '../../../compartilhado/confianca.ts';

export type MensagemParada = { id: string; texto: string; anexos: string[]; pedido: PedidoDeConfianca };

let parada: MensagemParada | null = null;
const ouvintes = new Set<() => void>();

export function guardarParada(nova: MensagemParada | null): void {
  parada = nova;
  for (const fn of [...ouvintes]) fn();
}

/** A mensagem parada desta conversa, ou null. */
export function useParada(id: string): MensagemParada | null {
  const atual = useSyncExternalStore(
    (fn) => {
      ouvintes.add(fn);
      return () => ouvintes.delete(fn);
    },
    () => parada,
  );
  return atual?.id === id ? atual : null;
}
