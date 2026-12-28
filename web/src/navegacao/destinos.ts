// Os destinos que os atalhos (G e a letra) e a paleta pedem pelo nome, e o lugar de cada um.

import type { Lugar } from './rotas.ts';

export type Destino = 'espera' | 'quadro' | 'lista' | 'issues' | 'maquinas' | 'contas' | 'custos';

const LUGAR: Readonly<Record<Destino, Lugar>> = {
  espera: { tela: 'espera' },
  quadro: { tela: 'assuntos', vista: 'mapa' },
  lista: { tela: 'assuntos', vista: 'lista' },
  issues: { tela: 'issues' },
  maquinas: { tela: 'maquinas' },
  contas: { tela: 'contas' },
  custos: { tela: 'contas', parte: 'custos' },
};

export const lugarDe = (d: Destino): Lugar => ({ ...LUGAR[d] });
