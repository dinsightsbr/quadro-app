// O pedido em JSON das telas que leem uma máquina por vez (esta em `/api/…`, uma pareada pelo repasse `/api/m/<máquina>/…`):
// o erro leva o status, para a tela separar "a máquina não respondeu" de "o servidor recusou".

import { conferirSessao } from '../entrada/sessao.ts';
import { pedirApi } from './pedirApi.ts';
import type { ErroApi } from '../../../compartilhado/tipos.ts';

/** O servidor respondeu com erro (`status` > 0) ou não respondeu (`status` 0: rede, máquina fora do ar). */
export class ErroDaLeitura extends Error {
  status: number;
  constructor(mensagem: string, status: number) {
    super(mensagem);
    this.status = status;
  }
}

/** Erro que é de rede (o servidor local ou o repasse não chegou à máquina): a tela guarda a última leitura boa. */
export const semResposta = (e: unknown): boolean => !(e instanceof ErroDaLeitura) || e.status === 0 || e.status === 502 || e.status === 504;

/** GET sem cache (sem `corpo`) ou POST com o `corpo` em JSON. */
export async function pedirJson<T>(url: string, corpo?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await pedirApi(url, corpo === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  } catch (e) {
    throw new ErroDaLeitura(e instanceof Error ? e.message : String(e), 0);
  }
  const dados: unknown = await r.json().catch(() => null);
  conferirSessao(r.status, dados);
  if (!r.ok) throw new ErroDaLeitura((dados as ErroApi | null)?.erro ?? `o servidor respondeu ${r.status}`, r.status);
  return dados as T;
}
