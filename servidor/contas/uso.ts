// As contas com o uso lido de cada uma (as janelas de 5 h e da semana e quando zeram). Só leitura: quem escolhe a conta é
// sempre a pessoa, e a ordem é a do cadastro.

import type { Conta, ContaComUso } from '../../compartilhado/tipos.ts';
import { usoDaConta, type AmostraUso } from '../limites.ts';

/** `temFonte` false: nenhum arquivo de leituras nesta máquina ("sem dados"). */
export function comUso(contas: readonly Conta[], amostras: ReadonlyMap<string, AmostraUso>, o: { temFonte: boolean; agora: number }): ContaComUso[] {
  return contas.map((c) => ({ ...c, uso: usoDaConta(c.id, amostras.get(c.id), o.agora, o.temFonte) }));
}
