// O esqueleto comum: o lugar do conteúdo enquanto a primeira resposta não chega. Os blocos têm a forma do que vai
// aparecer (linhas de texto, cartão, linha de lista, linha de tabela, o pontinho de estado), para o que chega entrar no
// mesmo lugar sem empurrar a tela. A região leva aria-busy e um texto só para o leitor de tela ("Lendo as contas…"); os
// blocos ficam fora da árvore de acessibilidade. Só para a primeira carga: com dados à vista, a recarga não volta ao
// esqueleto (pisca).

import type { CSSProperties, ReactNode } from 'react';
import '../estilo/esqueleto.css';

export type FormaDoEsqueleto = 'linhas' | 'cartoes' | 'lista' | 'tabela';

/** Larguras que variam um pouco, para as linhas não parecerem uma grade. */
const LARGURAS = ['86%', '64%', '74%', '52%', '80%', '58%'];

export function Esqueleto({
  rotulo,
  forma = 'lista',
  n = 3,
  colunas = 4,
  className,
  style,
  children,
  ...resto
}: {
  /** O que o leitor de tela ouve, com as reticências: "Lendo as contas…". */
  rotulo: string;
  forma?: FormaDoEsqueleto;
  /** Quantas peças da forma (linhas, cartões, itens, ou linhas da tabela). */
  n?: number;
  /** Na tabela: as colunas. */
  colunas?: number;
  className?: string;
  style?: CSSProperties;
  /** A forma própria, com as peças soltas (EsqLinha, EsqCartao…); sem ela, vale a `forma`. */
  children?: ReactNode;
  [dado: `data-${string}`]: string | number | boolean | undefined;
}) {
  const pecas = Array.from({ length: n }, (_, i) => i);
  return (
    <div className={`esq${children ? '' : ' esq-pilha'}${className ? ` ${className}` : ''}`} aria-busy="true" style={style} {...resto}>
      <span className="esq-sr">{rotulo}</span>
      {children ??
        (forma === 'linhas'
          ? pecas.map((i) => <EsqLinha key={i} largura={LARGURAS[i % LARGURAS.length]} />)
          : forma === 'cartoes'
            ? pecas.map((i) => <EsqCartao key={i} />)
            : forma === 'tabela'
              ? <EsqTabela linhas={n} colunas={colunas} />
              : pecas.map((i) => <EsqItem key={i} />))}
    </div>
  );
}

/** Uma linha de texto. `alta`: a de um título. */
export function EsqLinha({ largura, alta, className }: { largura?: string; alta?: boolean; className?: string }) {
  const c = `esq-b esq-linha${alta ? ' alta' : ''}${className ? ` ${className}` : ''}`;
  return <span className={c} style={largura ? { width: largura } : undefined} aria-hidden="true" />;
}

/** O pontinho de estado. */
export function EsqPonto({ className }: { className?: string }) {
  return <span className={className ? `esq-b esq-ponto ${className}` : 'esq-b esq-ponto'} aria-hidden="true" />;
}

/** Um cartão: o estado e o título no alto, duas linhas de detalhe. */
export function EsqCartao({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <div className={className ? `esq-cartao ${className}` : 'esq-cartao'} style={style} aria-hidden="true">
      <span className="esq-cab">
        <EsqPonto />
        <EsqLinha largura="46%" alta />
      </span>
      <EsqLinha largura="88%" />
      <EsqLinha largura="62%" />
    </div>
  );
}

/** Uma linha de lista: o pontinho, o texto e um rótulo curto à direita. */
export function EsqItem({ className, sem }: { className?: string; sem?: 'ponto' }) {
  return (
    <div className={className ? `esq-item ${className}` : 'esq-item'} aria-hidden="true">
      {sem !== 'ponto' && <EsqPonto />}
      <EsqLinha className="esq-texto" />
      <EsqLinha className="esq-fim" />
    </div>
  );
}

/** Linhas de uma tabela: a primeira coluna mais larga. */
export function EsqTabela({ linhas = 4, colunas = 4, className }: { linhas?: number; colunas?: number; className?: string }) {
  return (
    <div className={className ? `esq-tabela ${className}` : 'esq-tabela'} aria-hidden="true">
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} className="esq-tr">
          {Array.from({ length: colunas }, (_, j) => (
            <EsqLinha key={j} largura={j === 0 ? LARGURAS[i % LARGURAS.length] : '60%'} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** O quadro (o Mapa) antes do primeiro cartão: cartões espalhados no palco, por baixo de tudo e sem receber ponteiro. */
export function EsqueletoDoMapa({ rotulo, n = 8 }: { rotulo: string; n?: number }) {
  return (
    <Esqueleto rotulo={rotulo} className="esq-mapa esq-grade" data-esq-mapa>
      {Array.from({ length: n }, (_, i) => (
        <EsqCartao key={i} />
      ))}
    </Esqueleto>
  );
}
