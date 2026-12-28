import { useId } from 'react';

// A marca do Quadro: um ícone de app no estilo do macOS 26. Num quadrado de cantos contínuos com degradê turquesa, azul
// e anil, um assunto se abre em duas filhas. Esta é a variante pequena, feita para 16 a 32 px: sem as linhas de texto
// dentro dos cartões, que somem nesse tamanho. Tem cores próprias e não muda com o tema.

export function Logo({ t = 20 }: { t?: number }) {
  // Um id por instância: dois logos na mesma página não podem dividir o degradê.
  const id = `logo-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg className="logo" width={t} height={t} viewBox="100 100 824 824" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="300" y1="100" x2="724" y2="924" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#6FE6CF" />
          <stop offset="0.5" stopColor="#3F86F7" />
          <stop offset="1" stopColor="#5146E0" />
        </linearGradient>
      </defs>
      <path
        d="M304.8 100H719.2C872.8 100 924 151.2 924 304.8V719.2C924 872.8 872.8 924 719.2 924H304.8C151.2 924 100 872.8 100 719.2V304.8C100 151.2 151.2 100 304.8 100Z"
        fill={`url(#${id})`}
      />
      <path
        d="M452 512C530 512 512 336 590 336M452 512C530 512 512 688 590 688"
        fill="none"
        stroke="#fff"
        strokeWidth="40"
        strokeLinecap="round"
      />
      <rect x="176" y="378" width="276" height="268" rx="64" fill="#fff" fillOpacity="0.62" />
      <rect x="590" y="236" width="270" height="200" rx="56" fill="#fff" />
      <rect x="590" y="588" width="270" height="200" rx="56" fill="#fff" fillOpacity="0.62" />
    </svg>
  );
}
