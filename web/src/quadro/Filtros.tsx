// Os filtros do que o quadro carrega (Headless, Arquivadas e o período), na faixa do topo de Assuntos.
// Valem nas duas vistas: o Mapa e a Lista leem o mesmo quadro, pedido ao servidor com estes filtros. Os rótulos
// são curtos ("Arquivadas · 1", "14 dias"); a dica de cada um continua dizendo tudo.

import type { Quadro as DadosQuadro } from '../../../compartilhado/tipos.ts';
import type { FiltrosQuadro } from '../api.ts';
import { plural } from '../comum/formatos.ts';

/** A dica do filtro Headless: o número do botão é o das sessões escondidas, e não o das carregadas. */
export function dicaHeadless(ligado: boolean, ocultas: number): string {
  if (ligado) return 'Mostrando as sessões headless (-p e SDK). Clique para escondê-las.';
  if (ocultas === 0) return 'Mostrar as sessões headless (-p e SDK)';
  const quantas = ocultas.toLocaleString('pt-BR');
  return `${ocultas === 1 ? `1 sessão headless (-p e SDK) está escondida` : `${quantas} sessões headless (-p e SDK) estão escondidas`} e não são carregadas no quadro. Clique para mostrá-las.`;
}

/** A dica do filtro das conversas arquivadas no app do Claude. */
export function dicaArquivadas(ligado: boolean, ocultas: number): string {
  if (ligado) return 'Mostrando as conversas arquivadas no app do Claude. Clique para esconder.';
  if (ocultas > 0) return `${plural(ocultas, 'conversa arquivada no app do Claude está escondida', 'conversas arquivadas no app do Claude estão escondidas')}. Clique para mostrar.`;
  return 'Mostrar as conversas arquivadas no app do Claude';
}

/** A dica do período: o rótulo inteiro ("Últimos 14 dias") e quantos assuntos ele esconde. */
export function dicaPeriodo(dias: FiltrosQuadro['dias'], antigas: number): string {
  const periodo = dias === 'todas' ? 'Período: tudo' : `Período: últimos ${dias} dias`;
  return antigas > 0 ? `${periodo}. ${plural(antigas, 'assunto antigo escondido', 'assuntos antigos escondidos')}` : periodo;
}

const PERIODOS = [7, 14, 30, 90] as const;
const numero = (n: number) => n.toLocaleString('pt-BR');

type Props = {
  ocultos: DadosQuadro['ocultos'];
  filtros: FiltrosQuadro;
  aoFiltrar: (f: FiltrosQuadro) => void;
};

export function FiltrosDoQuadro({ ocultos, filtros, aoFiltrar }: Props) {
  return (
    <div className="tb tb-filtros" role="group" aria-label="Filtros dos assuntos">
      <button className="btn sm tog" aria-pressed={filtros.headless} title={dicaHeadless(filtros.headless, ocultos.headless)} onClick={() => aoFiltrar({ ...filtros, headless: !filtros.headless })} data-filtro="headless">
        {/* O número é o das sessões escondidas, que não vêm para o quadro; ligado, nada fica escondido por ele. */}
        Headless{!filtros.headless && ocultos.headless > 0 && ` · ${numero(ocultos.headless)}`}
      </button>
      <button className="btn sm tog" aria-pressed={filtros.arquivadas} title={dicaArquivadas(filtros.arquivadas, ocultos.arquivadas)} onClick={() => aoFiltrar({ ...filtros, arquivadas: !filtros.arquivadas })} data-filtro="arquivadas">
        Arquivadas{!filtros.arquivadas && ocultos.arquivadas > 0 && ` · ${numero(ocultos.arquivadas)}`}
      </button>
      <select
        aria-label="Período: esconder assuntos sem atividade há mais tempo"
        title={dicaPeriodo(filtros.dias, ocultos.antigas)}
        value={String(filtros.dias)}
        onChange={(e) => aoFiltrar({ ...filtros, dias: e.target.value === 'todas' ? 'todas' : Number(e.target.value) })}
        data-filtro="periodo"
      >
        {PERIODOS.map((d) => (
          <option key={d} value={d}>
            {d} dias
          </option>
        ))}
        <option value="todas">Tudo</option>
      </select>
    </div>
  );
}
