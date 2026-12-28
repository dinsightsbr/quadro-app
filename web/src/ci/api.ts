// A leitura do CI de cada máquina: os runs em fila e em andamento dos
// repositórios com assunto vivo, em `/api/ci` (o de uma pareada, pelo repasse `/api/m/<máquina>/ci`). Só GET, a cada
// minuto com a página à vista (o servidor guarda cada repositório por 2 min e meio). A leitura que falha fica "não sei"
// e mantém a última boa: nunca vira "nenhum run".

import { useEffect, useMemo, useState } from 'react';
import { ciValido, juntarRuns, type CiDaMaquina, type RunsDoRepo } from '../../../compartilhado/ci.ts';
import { ErroDaLeitura, pedirJson, semResposta } from '../comum/pedirJson.ts';
import { LOCAL } from '../quadro/juntar.ts';

export async function lerCi(maquina: string): Promise<CiDaMaquina> {
  const r = await pedirJson<unknown>(maquina === LOCAL ? '/api/ci' : `/api/m/${encodeURIComponent(maquina)}/ci`);
  if (!ciValido(r)) throw new Error('resposta de outra versão');
  return r;
}

function motivo(e: unknown): string {
  if (semResposta(e)) return 'a máquina não respondeu';
  if (e instanceof ErroDaLeitura && e.status === 404) return 'o Quadro de lá é de uma versão anterior, sem a leitura do CI';
  return e instanceof Error ? e.message : String(e);
}

export const INTERVALO_DO_CI_MS = 60_000;

export type LeituraDoCi = {
  /** Os runs de cada repositório, juntando as máquinas. */
  repos: RunsDoRepo[];
  /** As máquinas que não responderam, com o motivo. */
  falhas: { maquina: string; motivo: string }[];
  /** Nenhuma máquina respondeu ainda. */
  lendo: boolean;
};

/** Lê o CI das máquinas `ids` enquanto `ativo`, a cada minuto, e junta por repositório. */
export function useCi(ids: readonly string[], ativo: boolean, intervaloMs = INTERVALO_DO_CI_MS): LeituraDoCi {
  const [leituras, setLeituras] = useState<Record<string, { r: CiDaMaquina | null; falha: string | null }>>({});
  const chave = ids.join('|');
  useEffect(() => {
    if (!ativo || !chave) return;
    let vivo = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const passo = async () => {
      if (!document.hidden) {
        const lidas = await Promise.all(
          chave.split('|').map(async (id) => {
            try {
              return [id, { r: await lerCi(id), falha: null }] as const;
            } catch (e) {
              return [id, { r: null, falha: motivo(e) }] as const;
            }
          }),
        );
        if (!vivo) return;
        setLeituras((antes) => {
          const novo: typeof antes = {};
          for (const [id, l] of lidas) novo[id] = l.r ? l : { r: antes[id]?.r ?? null, falha: l.falha };
          return novo;
        });
      }
      if (vivo) t = setTimeout(() => void passo(), intervaloMs);
    };
    void passo();
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [ativo, chave, intervaloMs]);
  return useMemo(() => {
    const lidas = Object.entries(leituras);
    return {
      repos: juntarRuns(lidas.map(([, l]) => l.r)),
      falhas: lidas.flatMap(([maquina, l]) => (l.falha ? [{ maquina, motivo: l.falha }] : [])),
      lendo: lidas.length === 0,
    };
  }, [leituras]);
}
