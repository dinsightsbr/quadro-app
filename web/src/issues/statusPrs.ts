// O status dos PRs (CI e revisão) que a tela de Issues e PRs usa nos contadores "CI vermelho", "Esperando revisão" e
// "Esperando você". O painel do gh (`/api/issues`) não traz CI nem revisão; quem traz é o detalhe do assunto (o mesmo
// status do cartão e do painel, `AssuntoDetalhe.prs`). Por isso a tela lê o detalhe só dos assuntos raiz que têm PR
// aberto, no máximo MAX_ASSUNTOS, três por vez, ao abrir e a cada "Atualizar". PR sem assunto no quadro fica sem status
// (a tela diz "CI: não sei").

import { useEffect, useMemo, useState } from 'react';
import type { Assunto, Quadro, StatusPr } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';

export const MAX_ASSUNTOS = 24;
const AO_MESMO_TEMPO = 3;

/** Os assuntos raiz com PR aberto (o `prs` do assunto já soma as filhas), do mais recente para o mais antigo. */
export function assuntosComPrAberto(assuntos: Assunto[]): Assunto[] {
  return assuntos
    .filter((a) => a.pai === null && a.prs.total > a.prs.mergeados)
    .sort((a, b) => (b.ultimaData ?? '').localeCompare(a.ultimaData ?? ''))
    .slice(0, MAX_ASSUNTOS);
}

export type StatusDosPrs = { prs: StatusPr[]; lidos: number; total: number };

/** `vez` muda a cada "Atualizar": lê de novo. */
export function useStatusDosPrs(quadro: Quadro | null, vez: number): StatusDosPrs {
  const alvo = useMemo(() => assuntosComPrAberto(quadro?.assuntos ?? []).map((a) => a.id), [quadro]);
  const chave = alvo.join('|');
  const [estado, setEstado] = useState<StatusDosPrs>({ prs: [], lidos: 0, total: 0 });
  useEffect(() => {
    let vivo = true;
    const fila = [...alvo];
    const porUrl = new Map<string, StatusPr>();
    let lidos = 0;
    setEstado((e) => ({ ...e, total: alvo.length }));
    const trabalhador = async () => {
      while (vivo && fila.length) {
        const id = fila.shift()!;
        try {
          const d = await api.detalhe(id);
          for (const p of d.prs) if (p.situacao !== 'mergeado' && p.situacao !== 'fechado') porUrl.set(p.url, p);
        } catch {
          // Sem o detalhe, os PRs desse assunto ficam sem status ("não sei").
        }
        lidos++;
        if (vivo) setEstado({ prs: [...porUrl.values()], lidos, total: alvo.length });
      }
    };
    void Promise.all(Array.from({ length: Math.min(AO_MESMO_TEMPO, fila.length) }, trabalhador));
    return () => {
      vivo = false;
    };
  }, [chave, vez]); // eslint-disable-line react-hooks/exhaustive-deps
  return estado;
}
