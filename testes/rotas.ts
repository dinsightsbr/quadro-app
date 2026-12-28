// Apoio dos testes da política de rotas: as rotas da API que o código atende, na ordem do `despachar`, e a que atende
// um pedido. Usado por `servidor/politicaDeRotas.test.ts` e `servidor/rotas.propriedades.test.ts`.

import { ROTAS_DA_ENTRADA, ROTAS_DE_ANEXOS, ROTAS_DE_FLUXO, rotasDaTabela } from '../servidor/http.ts';
import { instanciar, type EntradaDaPolitica } from '../servidor/politicaDeRotas.ts';

export type RotaDoCodigo = { metodo: 'GET' | 'POST'; re: RegExp; local: boolean; zona: 'entrada' | 'api' | 'fluxo' };

/** As rotas da API que o código atende, na ordem em que são procuradas: a entrada, os fluxos e os bytes dos anexos (só locais) antes da tabela. */
export function rotasDaApi(): RotaDoCodigo[] {
  return [
    ...Object.values(ROTAS_DA_ENTRADA).map((r) => ({ metodo: r.metodo, re: r.re, local: true, zona: 'entrada' as const })),
    ...Object.values(ROTAS_DE_FLUXO).map((re) => ({ metodo: 'GET' as const, re, local: false, zona: 'fluxo' as const })),
    ...Object.values(ROTAS_DE_ANEXOS).map((r) => ({ metodo: r.metodo, re: r.re, local: true, zona: 'fluxo' as const })),
    ...rotasDaTabela().map((r) => ({ ...r, zona: 'api' as const })),
  ];
}

export const nome = (r: { metodo: string; re: RegExp }) => `${r.metodo} ${r.re.source}`;

/** A primeira rota do código que atende o pedido; `par`: sem as rotas `local` (para o par elas não existem). */
export function primeiraRota(rotas: RotaDoCodigo[], metodo: string, caminho: string, par = false): RotaDoCodigo | null {
  return rotas.find((r) => r.metodo === metodo && !(par && r.local) && r.re.test(caminho)) ?? null;
}

/** As rotas do código que nenhuma entrada da política alcança (pelo caminho canônico da entrada). */
export function rotasSemPolitica(rotas: RotaDoCodigo[], politica: readonly EntradaDaPolitica[]): string[] {
  const cobertas = new Set<RotaDoCodigo>();
  for (const e of politica) {
    if (e.zona === 'par') continue;
    const r = primeiraRota(rotas, e.metodo, instanciar(e.caminho));
    if (r) cobertas.add(r);
  }
  return rotas.filter((r) => !cobertas.has(r)).map(nome);
}

