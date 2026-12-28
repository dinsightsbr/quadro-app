// O fluxo de eventos de mentira dos testes de tela, no lugar de `comum/fluxo.ts` (que tem os testes dele). Cada arquivo põe no
// topo `vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'))`. Sem `fingirFluxo`, nenhum evento chega.

import type { FonteDeEventos } from '../comum/fluxo.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Fonte = new (url: string) => { addEventListener(tipo: string, fn: (e: any) => void): void; close(): void };
class Muda {
  addEventListener(): void {}
  close(): void {}
}
let Classe: Fonte = Muda;

/** A classe que faz as fontes daqui em diante. O teste a guarda para mandar eventos à tela. */
export const fingirFluxo = (c: Fonte = Muda): void => void (Classe = c);
export const abrirFluxo = (url: string): FonteDeEventos => new Classe(url) as unknown as FonteDeEventos;
