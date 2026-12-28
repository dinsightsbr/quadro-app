// A linha do cartão com a issue do assunto (com o link) e o que foi medido. A linha tem lugar fixo: a issue à esquerda e
// a medida presa à direita.

import type { Assunto } from '../../../compartilhado/tipos.ts';
import { dicaDaMedida, linhaDaMedida, ROTULO_FONTE } from '../comum/medida.ts';
import { Ic } from '../comum/icones.tsx';
import { LinkDeFora } from '../comum/LinkDeFora.tsx';
import '../estilo/elo.css';

/** O cartão tem a linha? (com ela, a zona do "agora" tem uma linha a menos: quadro/cartao.ts). */
export const temEloOuMedida = (a: Assunto): boolean => Boolean(a.issue || a.medida);

export function EloNoCartao({ a }: { a: Assunto }) {
  const i = a.issue;
  const m = a.medida;
  return (
    <div className="nelo">
      <span className="nelo-chips">
        {i && (
          // Fora do arrasto: o clique abre a issue no GitHub e não chega ao cartão.
          <LinkDeFora className="nissue nodrag nopan" href={i.url} title={`${i.repo}#${i.numero} (${ROTULO_FONTE[i.fonte]})`} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
            <Ic n="issue" t={11} />
            <b>#{i.numero}</b>
          </LinkDeFora>
        )}
      </span>
      {m && (
        <span className="nmed" title={dicaDaMedida(m)}>
          <Ic n="relogio" t={11} />
          {linhaDaMedida(m)}
        </span>
      )}
    </div>
  );
}
