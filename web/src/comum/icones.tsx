import type { ReactNode } from 'react';

const DESENHOS = {
  busca: <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>,
  chev: <path d="m9 6 6 6-6 6" />,
  mais: <path d="M12 5v14M5 12h14" />,
  menos: <path d="M5 12h14" />,
  encaixar: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  ramo: <><circle cx="6" cy="5" r="2.5" /><circle cx="6" cy="19" r="2.5" /><circle cx="18" cy="8" r="2.5" /><path d="M6 7.5v9M18 10.5c0 4-6 3-10.5 6" /></>,
  pr: <><circle cx="6" cy="6" r="2.5" /><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M6 8.5v7M18 15.5V10a3 3 0 0 0-3-3h-3m0 0 2.5-2.5M12 7l2.5 2.5" /></>,
  issue: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="1.5" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  parar: <rect x="5.5" y="5.5" width="13" height="13" rx="2.5" />,
  terminal: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="m7 10 3 2.5L7 15M13 15h4" /></>,
  externo: <path d="M14 5h5v5M19 5l-8 8M11 6H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-4" />,
  alvo: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" /></>,
  relogio: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  alerta: <path d="M12 4 2.8 19.5h18.4L12 4zM12 10v4.5M12 17.2v.3" />,
  maquina: <><rect x="3" y="4.5" width="18" height="12" rx="2" /><path d="M8 20h8M12 16.5V20" /></>,
  atualizar: <path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4" />,
  lapis: <path d="m4 20 1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z" />,
  camadas: <path d="m12 3 9 5-9 5-9-5 9-5zM3 13l9 5 9-5" />,
  arquivo: <><rect x="3" y="4" width="18" height="5" rx="1.5" /><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" /></>,
  troca: <path d="M4 8h14m0 0-3.5-3.5M18 8l-3.5 3.5M20 16H6m0 0 3.5-3.5M6 16l3.5 3.5" />,
  ferramenta: <path d="M14.5 6.5a4 4 0 0 0-5.2 5.2L4 17l3 3 5.3-5.3a4 4 0 0 0 5.2-5.2L15 12l-3-3 2.5-2.5z" />,
  tema: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5" /></>,
  desligar: <path d="M9 15 6.5 17.5a3 3 0 0 1-4-4L5 11M15 9l2.5-2.5a3 3 0 0 1 4 4L19 13M8 4v2M4 8h2M16 20v-2M20 16h-2" />,
  documento: <path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM14 3v5h5" />,
  clipe: <path d="M20.5 11.5 12 20a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.8 17.6a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />,
  imagem: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M3.5 16.5 8 12l4 4 3-3 5.5 5.5M15.5 9.5h.01" /></>,
  app: <><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M8.5 15.5 12 8l3.5 7.5M9.8 13h4.4" /></>,
  microfone: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" /></>,
  lista: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  /** A pergunta ao lado: um balão com o ponto de interrogação. */
  aoLado: <path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-7.5L7 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5zM10 8.6a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6.9v.6M12 13.7h.01" />,
  denso: <path d="M4 5.5h16M4 9.8h16M4 14.2h16M4 18.5h16" />,
  teclado: <><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7.5 14h9" /></>,
  expandir: <path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />,
  recolher: <path d="M20 4l-6 6M14 5v5h5M4 20l6-6M10 19v-5H5" />,
  largo: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M9 4v16" /></>,
} satisfies Record<string, ReactNode>;

export type NomeIcone = keyof typeof DESENHOS;

/** Ícone de traço, na cor do texto. Decorativo: quem dá o nome acessível é o botão ou o texto ao lado. */
export function Ic({ n, t = 14, className }: { n: NomeIcone; t?: number; className?: string }) {
  return (
    <svg
      className={className ? `ic ${className}` : 'ic'}
      width={t}
      height={t}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {DESENHOS[n]}
    </svg>
  );
}
