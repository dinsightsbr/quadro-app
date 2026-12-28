// Os ícones da navegação. Os que o resto do Quadro usa (PR, máquina, busca, tema, teclado, denso) vêm de
// comum/icones.tsx.

import type { ReactNode } from 'react';
import { Ic } from '../comum/icones.tsx';
import type { IconeNav } from './rotas.ts';

const DESENHOS = {
  caixa: (
    <>
      <path d="M3 13h5l1.5 3h5L16 13h5" />
      <path d="M5.5 5h13L21 13v6H3v-6z" />
    </>
  ),
  assuntos: (
    <>
      <rect x="3" y="4" width="8" height="7" rx="2" />
      <rect x="13" y="4" width="8" height="7" rx="2" />
      <rect x="3" y="13" width="8" height="7" rx="2" />
      <path d="M15 16.5h4M17 14.5v4" />
    </>
  ),
  contas: (
    <>
      <path d="M4 17a8 8 0 1 1 16 0" />
      <path d="m12 17 3.5-5" />
      <path d="M4 20h16" />
    </>
  ),
  sino: (
    <>
      <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </>
  ),
  trilho: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M9 4v16" />
    </>
  ),
  alfinete: (
    <>
      <path d="M8 4h8" />
      <path d="M9.5 4v5.5L7 13.5h10l-2.5-4V4" />
      <path d="M12 13.5V20" />
    </>
  ),
  chev: <path d="m9 6 6 6-6 6" />,
} satisfies Record<string, ReactNode>;

export type NomeIconeNav = keyof typeof DESENHOS;

/** Ícone de traço da navegação, na cor do texto. Decorativo: quem dá o nome é o texto ao lado ou o `aria-label`. */
export function IcNav({ n, t = 18 }: { n: NomeIconeNav | IconeNav; t?: number }) {
  if (n === 'pr') return <Ic n="pr" t={t} />;
  if (n === 'maquina') return <Ic n="maquina" t={t} />;
  return (
    <svg className="ic" width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {DESENHOS[n]}
    </svg>
  );
}
