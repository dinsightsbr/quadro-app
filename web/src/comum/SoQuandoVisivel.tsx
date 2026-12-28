import { memo, type ReactNode } from 'react';

/**
 * Com `escondido`, o que está dentro não redesenha quando quem o monta redesenha: fica montado (com o estado de dentro:
 * a posição e o zoom do quadro, a seleção) e com o último desenho. Ao voltar à vista, desenha uma vez, com as props de
 * agora. O quadro atrás da Lista refazia os cartões a cada atualização. O que muda por
 * dentro (estado próprio, efeitos) continua valendo.
 */
export const SoQuandoVisivel = memo(
  function SoQuandoVisivel({ children }: { escondido: boolean; children: ReactNode }) {
    return <>{children}</>;
  },
  (_antes, depois) => depois.escondido,
);
