// A espera por tarefa em segundo plano, com o tempo que anda de minuto em minuto. Só os cartões que esperam montam
// isto, e só eles assinam o relógio.

import { haQuantoTempo, type SegundoPlano } from '../../../compartilhado/segundoPlano.ts';
import { dependeDoDono, dicaDasEsperas, resumoDasEsperas, type Espera } from '../../../compartilhado/esperas.ts';
import { useAgora } from './relogio.ts';

/**
 * As esperas de um assunto numa linha: "Esperando: CI do PR #12, há 8 min", em azul neutro, com o que destrava cada uma
 * na dica. O tempo anda de minuto em minuto. Só leitura: nada aqui acorda a sessão. `curta`: sem o "Esperando:" (quando
 * o rótulo de cima já o diz).
 */
export function LinhaDasEsperas({ esperas, classe = '', curta = false }: { esperas: readonly Espera[]; classe?: string; curta?: boolean }) {
  const agora = useAgora();
  if (!esperas.length) return null;
  const doDono = esperas.every(dependeDoDono);
  const resumo = resumoDasEsperas(esperas, agora);
  return (
    <span className={`esp${doDono ? ' dono' : ''}${classe ? ` ${classe}` : ''}`} data-esperas={esperas.map((e) => e.tipo).join(' ')} title={dicaDasEsperas(esperas, agora)}>
      {curta ? `${resumo[0]!.toLocaleUpperCase('pt-BR')}${resumo.slice(1)}` : `Esperando: ${resumo}`}
    </span>
  );
}

/**
 * A linha de baixo do cartão: o rótulo já diz "Esperando 1 tarefa em segundo plano"; aqui vai qual e há quanto tempo
 * ("npm run test:e2e · há 6 min", com "e mais N" quando há outras).
 */
export function TarefaEmSegundoPlano({ sp }: { sp: SegundoPlano }) {
  const agora = useAgora();
  const ha = haQuantoTempo(sp.desde, agora);
  const mais = sp.n > 1 ? ` e mais ${sp.n - 1}` : '';
  return <>{ha ? `${sp.descricao}${mais} · ${ha}` : `${sp.descricao}${mais}`}</>;
}

/** O rótulo do estado do cartão que espera tarefa em segundo plano (o mesmo de `rotuloDoAssunto`). */
export const rotuloDoSegundoPlano = (sp: Pick<SegundoPlano, 'n'>) => ({ texto: `Esperando ${sp.n} ${sp.n === 1 ? 'tarefa' : 'tarefas'} em segundo plano`, classe: 'fundo' });
