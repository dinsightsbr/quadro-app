// Quem abre o Quadro pela primeira vez, sem assunto nenhum: o que ele é e o que fazer. Em Espera você e no Mapa.

import type { Quadro } from '../../../compartilhado/tipos.ts';
import { Ic } from '../comum/icones.tsx';
import '../estilo/espera.css';

/** Nenhum assunto nesta máquina nem nas pareadas: nem à vista, nem escondido pelos filtros, nem fechado. */
export const ehPrimeiraVez = (q: Quadro): boolean => q.varredura.concluida && q.assuntos.length === 0 && q.fechados === 0 && q.ocultos.headless + q.ocultos.antigas + q.ocultos.arquivadas === 0;

export function PrimeiraVez({ aoCriar }: { aoCriar: () => void }) {
  return (
    <div className="primeira" data-primeira-vez>
      <b>Comece por um assunto</b>
      <p>O Quadro mostra e conduz as suas sessões do Claude Code: cada assunto é uma conversa sobre uma tarefa, com a pasta, a conta e o modelo que você escolher.</p>
      <button type="button" className="btn pri" onClick={aoCriar} data-primeiro-assunto>
        <Ic n="mais" t={13} />
        Novo assunto
      </button>
      <small>As sessões que você abrir no terminal também aparecem aqui sozinhas.</small>
    </div>
  );
}
