// Os pedidos da paleta às telas: a paleta não refaz nenhuma ação, ela só leva a pessoa até a tela certa e pede ao
// componente de lá que abra o que ele já tem ("Novo assunto", a confirmação de "Atualizar", o formulário do "Passar").
// Assim a confirmação continua a mesma, no mesmo lugar.
// Um pedido vale 30 s: o que ninguém tomou nesse tempo (a tela não abriu, a máquina não respondeu) some sozinho.

import { useSyncExternalStore } from 'react';

export type Pedido =
  /** `issue`: o "Abrir assunto" da tela Issues e PRs, com o formulário já preenchido. */
  | { tipo: 'novo-assunto'; issue?: { repo: string; numero: number; titulo: string } }
  | { tipo: 'passar'; id: string }
  | { tipo: 'atualizar'; maquina: string };

export type PedidoVivo = Pedido & { n: number; em: number };

const VALIDADE_MS = 30_000;
let seq = 0;
let pendentes: readonly PedidoVivo[] = [];
const ouvintes = new Set<() => void>();
const avisar = () => {
  for (const f of ouvintes) f();
};

/** Faz um pedido; um do mesmo tipo que ainda esperava é trocado por este. */
export function pedir(p: Pedido, agora = Date.now()): void {
  seq += 1;
  pendentes = [...pendentes.filter((x) => x.tipo !== p.tipo && agora - x.em < VALIDADE_MS), { ...p, n: seq, em: agora }];
  avisar();
}

/** Tira o pedido da fila (quem o atendeu, ou quem viu que não dá e avisou). */
export function tomar(n: number): void {
  if (!pendentes.some((p) => p.n === n)) return;
  pendentes = pendentes.filter((p) => p.n !== n);
  avisar();
}

/** O pedido vivo deste tipo, se houver (o que passou da validade não conta). */
export function pedidoDe<T extends Pedido['tipo']>(lista: readonly PedidoVivo[], tipo: T, agora = Date.now()): (Extract<Pedido, { tipo: T }> & { n: number; em: number }) | null {
  const p = lista.find((x) => x.tipo === tipo && agora - x.em < VALIDADE_MS);
  return (p as (Extract<Pedido, { tipo: T }> & { n: number; em: number }) | undefined) ?? null;
}

const assinar = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};
/** Os pedidos pendentes agora (fora do React). */
export const lerPedidos = (): readonly PedidoVivo[] => pendentes;

/** Os pedidos pendentes; o componente relê quando chega ou sai um. */
export const usePedidos = (): readonly PedidoVivo[] => useSyncExternalStore(assinar, lerPedidos, lerPedidos);

/** Só para os testes: esvazia a fila. */
export function limparPedidos(): void {
  pendentes = [];
  avisar();
}
