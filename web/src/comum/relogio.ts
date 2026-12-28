// O relógio de minuto. Quem mostra tempo relativo ("há 5 min") lê a hora daqui e é refeito a cada minuto.
// Sem ele o texto só mudava quando o quadro mudava: desde que o cartão que não mudou deixou de ser refeito
// (reaproveitar.ts), um agente trabalhando há meia hora continuava "há 1 min".

import { useSyncExternalStore } from 'react';

/** Um temporizador só para todos os que assinam, e nenhum quando ninguém assina. */
export function criarRelogio(passoMs = 60_000) {
  let hora = Date.now();
  let temporizador: ReturnType<typeof setInterval> | undefined;
  const ouvintes = new Set<() => void>();
  const bater = () => {
    hora = Date.now();
    for (const ouvinte of ouvintes) ouvinte();
  };
  return {
    /** A hora do último aviso. Sem ninguém assinando, anda sozinha, mas só de passo em passo: a leitura repetida dá o mesmo valor. */
    agora(): number {
      if (ouvintes.size === 0 && Date.now() - hora >= passoMs) hora = Date.now();
      return hora;
    },
    assinar(ouvinte: () => void): () => void {
      if (ouvintes.size === 0) {
        hora = Date.now();
        temporizador = setInterval(bater, passoMs);
      }
      ouvintes.add(ouvinte);
      return () => {
        ouvintes.delete(ouvinte);
        if (ouvintes.size === 0) clearInterval(temporizador);
      };
    },
  };
}

const relogio = criarRelogio();

/** A hora de agora, que anda de minuto em minuto, para o tempo relativo na tela não congelar. */
export const useAgora = (): number => useSyncExternalStore(relogio.assinar, relogio.agora);
