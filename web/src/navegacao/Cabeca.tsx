// O título de uma tela dentro da navegação. A tela tem um cabeçalho só (CabecalhoDaTela: o título e a frase), e o
// conteúdo entra nela de dois jeitos:
// - 'fora': é a tela inteira (Contas): o título é o da navegação, e o conteúdo não põe o dele.
// - 'secao': é uma parte de uma tela que junta duas (os Custos embaixo das Contas): o título dela vira o da seção (h2).
// 'proprio': quem o monta sozinho.
// Fora do 'proprio', o conteúdo não rola sozinho: quem rola é a tela (a classe `embutida`).

import type { ReactNode } from 'react';

export type ModoCabeca = 'proprio' | 'secao' | 'fora';

export function Titulo({ modo = 'proprio', children }: { modo?: ModoCabeca; children: ReactNode }) {
  if (modo === 'fora') return null;
  return modo === 'secao' ? <h2 className="ih-secao">{children}</h2> : <h1>{children}</h1>;
}

/** A classe da raiz do conteúdo (`iv`, o que rola sozinho; `iv embutida` dentro da tela da navegação). */
export const classeDaVista = (modo: ModoCabeca | undefined, extra: string): string => (modo && modo !== 'proprio' ? `iv embutida ${extra}` : `iv ${extra}`);
