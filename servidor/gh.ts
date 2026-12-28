import { limitador, type ResultadoComando, type Rodar } from './exec.ts';

export type ResultadoGh<T> = { ok: true; dados: T } | { ok: false; erro: string };

/**
 * `fundo`: consulta automática (status de PR). Espera atrás das chamadas que a pessoa pediu (aba de issues, ações).
 * `timeoutMs`: outro tempo limite para esta chamada.
 */
export type OpcoesGh = { fundo?: boolean; timeoutMs?: number };

/** O `gh` da pessoa, já com o login dela. É a única rede do Quadro. */
export type Gh = {
  /** Roda o gh e lê a saída como JSON. Falha (sem login, sem rede, limite estourado) vira `ok: false`. */
  json<T>(args: string[], o?: OpcoesGh): Promise<ResultadoGh<T>>;
  rodar(args: string[], o?: OpcoesGh): Promise<ResultadoComando>;
};

const GH_SIMULTANEOS = 4;
const GH_TEMPO_PADRAO_MS = 30_000;

/** Sem pergunta interativa e sem a checagem de versão nova do próprio gh. */
const AMBIENTE = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' };

/** Cliente do gh com no máximo `max` chamadas ao mesmo tempo, somando todos os usos. */
export function criarGh(rodar: Rodar, bin = 'gh', max = GH_SIMULTANEOS): Gh {
  const limitar = limitador(max);
  const executar = (args: string[], o: OpcoesGh = {}) => limitar(() => rodar(bin, args, { timeoutMs: o.timeoutMs ?? GH_TEMPO_PADRAO_MS, env: AMBIENTE }), { fundo: o.fundo });
  return {
    rodar: executar,
    async json<T>(args: string[], o?: OpcoesGh): Promise<ResultadoGh<T>> {
      const r = await executar(args, o);
      // 124: o `rodar` matou o gh no tempo limite.
      if (r.codigo === 124) return { ok: false, erro: `o gh passou de ${Math.round((o?.timeoutMs ?? GH_TEMPO_PADRAO_MS) / 1000)} s sem responder` };
      if (r.codigo !== 0) {
        const primeira = (r.erro || r.saida).trim().split('\n')[0];
        return { ok: false, erro: primeira || `o gh saiu com o código ${r.codigo}` };
      }
      try {
        return { ok: true, dados: JSON.parse(r.saida) as T };
      } catch {
        return { ok: false, erro: 'a resposta do gh não é JSON' };
      }
    },
  };
}
