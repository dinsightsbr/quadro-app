// O esforço de raciocínio que a pessoa escolhe para uma sessão do Quadro, num lugar só (servidor e tela). A lista é a
// que o Claude Agent SDK aceita (`EffortLevel`: a opção `effort` do `query()`, ao abrir e ao retomar, e o `effortLevel`
// do `applyFlagSettings`, com a sessão viva): `servidor/sessoes/sdk.ts` confere, na compilação, que as duas são iguais.
// Sem escolha vale o padrão da conta (o `effortLevel` da configuração do Claude Code dela, ou o do modelo).

import type { Esforco } from './tipos.ts';

export const ESFORCOS_DO_QUADRO: readonly Esforco[] = ['low', 'medium', 'high', 'xhigh', 'max'];

export const ehEsforco = (v: unknown): v is Esforco => typeof v === 'string' && (ESFORCOS_DO_QUADRO as readonly string[]).includes(v);

/** O nome de cada nível na tela ("esforço alto"). */
export const ROTULO_ESFORCO: Record<Esforco, string> = { low: 'baixo', medium: 'médio', high: 'alto', xhigh: 'muito alto', max: 'máximo' };
