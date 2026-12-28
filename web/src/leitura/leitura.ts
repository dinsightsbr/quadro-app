// O que a leitura do assunto tira dos eventos do fio: a lista de tarefas atual e a pergunta que espera a pessoa.

import { ehPerguntaRegistrada, type MotivoDoDono } from '../../../compartilhado/precisa.ts';
import type { EventoFio, ItemTarefa, PerguntaComOpcoes } from '../../../compartilhado/tipos.ts';

const MAX_ITENS = 100;
const chave = (t: string) => t.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * A lista de tarefas como ficou depois dos eventos carregados, das duas famílias de ferramentas:
 * - `TodoWrite` e `update_plan` mandam a lista inteira, que troca a anterior da mesma família;
 * - `TaskCreate`, `TaskUpdate` e `TaskList` mexem num item por vez, pelo id (o `TaskList` troca as tarefas pelas
 *   que o resultado trouxe).
 * As duas juntas não duplicam: a tarefa de mesmo texto (sem diferença de espaço nem de maiúscula) é uma só, com o
 * estado da ação mais recente. As tarefas por id vêm primeiro, na ordem em que foram criadas. Ação que falhou (ao
 * vivo) não conta. Null quando nenhuma ação mexeu na lista.
 */
export function listaDeTarefas(eventos: EventoFio[]): ItemTarefa[] | null {
  let porId: (ItemTarefa & { id: string | null })[] = [];
  let inteira: ItemTarefa[] = [];
  let viu = false;
  for (const e of eventos) {
    if (e.k !== 't' || e.resultado === 'erro') continue;
    if (Array.isArray(e.tarefas)) {
      viu = true;
      const novas: ItemTarefa[] = [];
      for (const item of e.tarefas) {
        const igual = porId.find((t) => chave(t.texto) === chave(item.texto));
        if (igual) igual.estado = item.estado;
        else novas.push({ texto: item.texto, estado: item.estado });
      }
      inteira = novas;
    }
    const m = e.tarefa;
    if (!m) continue;
    if (m.op === 'criar') {
      viu = true;
      if (m.id !== null && porId.some((t) => t.id === m.id)) continue;
      inteira = inteira.filter((t) => chave(t.texto) !== chave(m.texto));
      porId.push({ id: m.id, texto: m.texto, estado: 'pendente' });
    } else if (m.op === 'mudar') {
      const t = porId.find((x) => x.id === m.id);
      if (!t) continue;
      if (m.apagar) porId = porId.filter((x) => x !== t);
      else {
        if (m.texto) t.texto = m.texto;
        if (m.estado) t.estado = m.estado;
      }
    } else if (m.itens) {
      viu = true;
      porId = m.itens.map((x) => ({ ...x }));
      const textos = new Set(porId.map((x) => chave(x.texto)));
      inteira = inteira.filter((t) => !textos.has(chave(t.texto)));
    }
  }
  if (!viu) return null;
  return [...porId.map(({ texto, estado }) => ({ texto, estado })), ...inteira].slice(0, MAX_ITENS);
}

export type PerguntaPendente =
  | { tipo: 'opcoes'; id: string; pergunta: PerguntaComOpcoes }
  /** As perguntas que a sessão registrou (o bloco `pergunta`): `padrao` é o índice da recomendada. */
  | { tipo: 'registro'; id: string; perguntas: { titulo: string; opcoes: string[]; padrao: number | null; porque: string | null }[] };

/**
 * As perguntas registradas que esperam a pessoa, tiradas dos motivos do assunto (`Assunto.precisa`, que o servidor
 * monta da sessão viva ou da transcrição): é a mesma fonte do cartão, e por isso a tela e o cartão dizem a mesma coisa.
 */
export function perguntaRegistradaPendente(precisa: readonly MotivoDoDono[] | undefined): PerguntaPendente | null {
  const registradas = (precisa ?? []).filter(ehPerguntaRegistrada);
  if (!registradas.length) return null;
  const perguntas = registradas.map((m) => {
    const padrao = m.padrao ? m.opcoes.indexOf(m.padrao) : -1;
    return { titulo: m.texto, opcoes: m.opcoes, padrao: padrao >= 0 ? padrao : null, porque: m.porque ?? null };
  });
  return { tipo: 'registro', id: `registro:${registradas.map((m) => `${m.desde ?? ''}|${m.texto}`).join('\n')}`, perguntas };
}

/** O que não conta como "a sessão seguiu": o fim do turno, notas e a troca de conta. */
const NEUTROS = new Set<EventoFio['k']>(['r', 'n', 'x', 'c']);

/**
 * A pergunta com opções da última ação, que espera resposta. Qualquer outra coisa depois dela (uma mensagem da pessoa,
 * outra do Claude, outra ação) quer dizer que ela já foi respondida ou deixada para trás.
 */
export function perguntaPendente(eventos: EventoFio[]): PerguntaPendente | null {
  for (let i = eventos.length - 1; i >= 0; i -= 1) {
    const e = eventos[i]!;
    if (NEUTROS.has(e.k)) continue;
    if (e.k === 't' && e.pergunta) return { tipo: 'opcoes', id: e.id, pergunta: e.pergunta };
    return null;
  }
  return null;
}

/** A mensagem que responde a uma ou mais perguntas: com uma só, a resposta; com várias, "pergunta: resposta" por linha. */
export function linhas(respostas: { pergunta: string; respostas: string[] }[]): string {
  if (respostas.length === 1) return respostas[0]!.respostas.join(', ');
  return respostas.map((r) => `${r.pergunta}: ${r.respostas.join(', ')}`).join('\n');
}
