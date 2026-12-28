// As tarefas em segundo plano que morreram com a sessão: o servidor reiniciou (o "Atualizar", por exemplo), a espera
// passou do teto ou a sessão foi encerrada. O fio do assunto ganha uma nota que fica, e a próxima mensagem da pessoa
// leva o aviso à sessão, para ela conferir o que as tarefas deixaram antes de seguir.

import type { Estado, NotaDoFio } from '../estado.ts';
import { FIM_DA_VEZ, type UltimoEvento } from '../transcricao.ts';

export const MOTIVO_REINICIO = 'o Quadro reiniciou';
export const MOTIVO_TETO = 'a espera passou do teto e o Quadro encerrou a sessão';
export const MOTIVO_ENCERRADA = 'a sessão foi encerrada';
/** A nota do fio quando o aviso sai porque a sessão continuou por fora do Quadro. */
export const NOTA_RETOMADA_POR_FORA = 'A sessão terminou um turno fora do Quadro depois da interrupção: o aviso saiu.';

const lista = (t: string[]) => {
  const q = t.map((d) => `«${d}»`);
  return q.length > 1 ? `${q.slice(0, -1).join(', ')} e ${q.at(-1)}` : (q[0] ?? '');
};

/** "o Quadro reiniciou; as tarefas em segundo plano «A» e «B» foram interrompidas; confira o que elas deixaram (logs, PRs) antes de seguir." */
export function avisoDasInterrompidas(motivo: string, tarefas: string[]): string {
  const uma = tarefas.length === 1;
  return `${motivo}; ${uma ? 'a tarefa em segundo plano' : 'as tarefas em segundo plano'} ${lista(tarefas)} ${uma ? 'foi interrompida' : 'foram interrompidas'}; confira o que ${uma ? 'ela deixou' : 'elas deixaram'} (logs, PRs) antes de seguir.`;
}

const maiuscula = (t: string) => (t ? t[0]!.toUpperCase() + t.slice(1) : t);

/** O começo da próxima mensagem da pessoa à sessão, quando há tarefas interrompidas esperando o aviso. */
export function prefixoDasInterrompidas(a: { motivo: string; tarefas: string[] } | undefined): string {
  return a?.tarefas.length ? `Aviso do Quadro: ${avisoDasInterrompidas(a.motivo, a.tarefas)}\n\n` : '';
}

/**
 * Grava a nota no fio e o aviso da próxima mensagem; tira a lista das vivas. `notaDoFio`: o texto da nota, quando não é o
 * aviso de sempre (o do teto). Devolve a nota gravada.
 */
export async function registrarInterrompidas(estado: Estado, id: string, o: { motivo: string; tarefas: string[]; em: string; notaDoFio?: string | null }): Promise<NotaDoFio | null> {
  const sdk = estado.obter(id).sdk;
  if (!sdk || !o.tarefas.length) {
    if (sdk?.segundoPlano) await estado.atualizarSessao(id, { segundoPlano: undefined });
    return null;
  }
  const nota = { em: o.em, txt: o.notaDoFio ?? maiuscula(avisoDasInterrompidas(o.motivo, o.tarefas)) };
  const antes = sdk.avisoInterrompidas;
  // Um aviso que ainda não foi (a sessão não recebeu mensagem desde então) junta as tarefas: nenhuma some.
  const tarefas = [...new Set([...(antes?.tarefas ?? []), ...o.tarefas])];
  // O aviso primeiro: quem vê a nota no fio e manda a mensagem já encontra o aviso gravado.
  await estado.atualizarSessao(id, { segundoPlano: undefined, avisoInterrompidas: { motivo: o.motivo, tarefas, em: o.em } });
  await estado.anotarNoFio(id, nota);
  return nota;
}

/** Na partida: as sessões que tinham tarefa em segundo plano viva quando o servidor parou. Devolve os ids e as notas. */
export async function interrompidasNaPartida(estado: Estado, em: string): Promise<{ id: string; nota: NotaDoFio }[]> {
  const feitas: { id: string; nota: NotaDoFio }[] = [];
  for (const [id, s] of Object.entries(estado.todos())) {
    const vivas = s.sdk?.segundoPlano;
    if (!vivas?.length) continue;
    const nota = await registrarInterrompidas(estado, id, { motivo: MOTIVO_REINICIO, tarefas: vivas.map((t) => t.descricao), em });
    if (nota) feitas.push({ id, nota });
  }
  return feitas;
}

/**
 * A sessão continuou por fora do Quadro depois da interrupção (outro programa a retomou com `claude -p --resume`, e as
 * mensagens não passaram pelo Quadro): alguma cópia da transcrição (`ultimos`, o último evento de cada uma) tem um
 * turno terminado depois da data do aviso. Aí o aviso já não vale, porque a sessão seguiu sem ele. O turno que começou e
 * não terminou não basta, e data que não se lê (do aviso ou da transcrição) não resolve nada: na dúvida, o aviso fica.
 */
export function retomadaPorFora(aviso: { em: string } | undefined, ultimos: readonly UltimoEvento[]): boolean {
  const desde = aviso ? Date.parse(aviso.em) : Number.NaN;
  if (!Number.isFinite(desde)) return false;
  return ultimos.some((u) => u.em !== null && FIM_DA_VEZ.has(u.stop ?? '') && Date.parse(u.em) > desde);
}
