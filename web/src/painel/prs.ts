// O bloco de PRs do painel: com muitos PRs, a lista inteira não cabe (um assunto longo passa de setenta). Entra um
// resumo por status e só os PRs que ainda pedem atenção; os outros ficam atrás de "ver todos".

import type { SituacaoPr, StatusPr } from '../../../compartilhado/tipos.ts';
import { plural } from '../comum/formatos.ts';

/** Acima disto a lista inteira dá lugar ao resumo. */
const MUITOS_PRS = 6;

/** Na ordem em que aparecem: primeiro o que ainda está em aberto. */
const GRUPOS: { situacao: SituacaoPr; um: string; varios: string; tom: string }[] = [
  { situacao: 'aberto', um: 'aberto', varios: 'abertos', tom: 'aviso' },
  { situacao: 'aprovado', um: 'aprovado', varios: 'aprovados', tom: 'ok' },
  { situacao: 'rascunho', um: 'rascunho', varios: 'rascunhos', tom: 'neutro' },
  { situacao: 'desconhecido', um: 'sem status', varios: 'sem status', tom: 'neutro' },
  { situacao: 'mergeado', um: 'mergeado', varios: 'mergeados', tom: 'feito' },
  { situacao: 'fechado', um: 'fechado', varios: 'fechados', tom: 'neutro' },
];

export type ResumoPrs = {
  /** Há PRs demais para listar todos: mostre os grupos e só os pendentes. */
  resumido: boolean;
  grupos: { situacao: SituacaoPr; texto: string; tom: string }[];
  /** Os que não estão mergeados nem fechados: abertos, aprovados, rascunhos e os de status desconhecido. */
  pendentes: StatusPr[];
};

/** `carregando`: o GitHub ainda está sendo consultado. Aí os PRs sem status não entram nos pendentes: logo terão um. */
export function resumirPrs(prs: StatusPr[], carregando = false): ResumoPrs {
  const grupos = GRUPOS.map((g) => ({ ...g, n: prs.filter((p) => p.situacao === g.situacao).length }))
    .filter((g) => g.n > 0)
    .map((g) => ({ situacao: g.situacao, texto: plural(g.n, g.um, g.varios), tom: g.tom }));
  const pendentes = prs.filter((p) => p.situacao !== 'mergeado' && p.situacao !== 'fechado' && !(carregando && p.situacao === 'desconhecido'));
  return { resumido: prs.length > MUITOS_PRS, grupos, pendentes };
}
