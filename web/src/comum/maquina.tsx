// O estado de uma máquina como a tela mostra: ligada, fora do ar e simulada, com o mesmo texto, o mesmo
// ícone e a mesma cor (as classes `.mq-*` de estilo/estado-maquina.css) no painel do assunto, na Lista e na tela Máquinas.

import type { EstadoMaquina } from '../../../compartilhado/tipos.ts';
import { Ic } from './icones.tsx';
import '../estilo/estado-maquina.css';

export type ChaveDoEstado = 'ligada' | 'fora' | 'simulada';
export type EstadoVisivel = { chave: ChaveDoEstado; texto: string; icone: 'maquina' | 'desligar' };

type Entrada = { estado?: EstadoMaquina; local?: boolean; foraDoAr?: boolean };

/** Esta máquina está sempre ligada para ela mesma. */
export function estadoDaMaquina({ estado, local, foraDoAr }: Entrada): EstadoVisivel {
  if (local) return { chave: 'ligada', texto: 'esta máquina', icone: 'maquina' };
  if (estado === 'fora do ar' || foraDoAr) return { chave: 'fora', texto: 'fora do ar', icone: 'desligar' };
  if (estado === 'simulada') return { chave: 'simulada', texto: 'simulada', icone: 'maquina' };
  return { chave: 'ligada', texto: 'ligada', icone: 'maquina' };
}

/** O ponto na cor do estado, para ficar ao lado do nome (o nome continua sendo o texto). */
export function PontoDaMaquina({ e }: { e: EstadoVisivel }) {
  return <i className={`mq-ponto ${e.chave}`} aria-hidden="true" />;
}

/** O selo com ícone e texto: aparece quando o estado é o que importa (fora do ar, simulada). */
export function SeloDaMaquina({ e }: { e: EstadoVisivel }) {
  return (
    <span className={`mq-est ${e.chave}`}>
      <Ic n={e.icone} t={11} />
      {e.texto}
    </span>
  );
}
