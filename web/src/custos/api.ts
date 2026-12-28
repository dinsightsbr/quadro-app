// As chamadas dos Custos. O livro desta máquina vai direto (`/api/custos`); o de uma máquina pareada,
// pelo repasse (`/api/m/<máquina>/custos`): cada máquina tem os próprios dados. Exportar grava o CSV na máquina que tem
// os dados e devolve o caminho; nada é baixado.

import type { CustosExportados, LivroDeCustos } from '../../../compartilhado/tipos.ts';
import { pedirJson } from '../comum/pedirJson.ts';
import { LOCAL } from '../quadro/juntar.ts';

export { ErroDaLeitura, semResposta } from '../comum/pedirJson.ts';

const base = (maquina: string) => (maquina === LOCAL ? '/api/custos' : `/api/m/${encodeURIComponent(maquina)}/custos`);

async function pedir<T>(caminho: string, postar: boolean): Promise<T> {
  return pedirJson<T>(caminho, postar ? {} : undefined);
}

export const lerCustos = (maquina: string) => pedir<LivroDeCustos>(base(maquina), false);
export const exportarCustos = (maquina: string) => pedir<CustosExportados>(`${base(maquina)}/exportar`, true);
