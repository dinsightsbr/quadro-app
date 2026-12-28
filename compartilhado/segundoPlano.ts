// A espera por tarefa em segundo plano: a sessão do Quadro, parada entre turnos, esperando o `Bash` com
// `run_in_background`, o `Agent` em segundo plano ou o `Monitor` que ela lançou. O cartão, a Lista e a Mesa mostram o
// mesmo texto, com o tempo de espera que anda na tela.

/** O que a tela recebe: quantas tarefas, a descrição da mais antiga e desde quando (ISO). */
export type SegundoPlano = { n: number; descricao: string; desde: string };

/** "Esperando 1 tarefa em segundo plano: <descrição>" (com mais de uma, "… e mais N"). */
export function textoDaEspera(sp: Pick<SegundoPlano, 'n' | 'descricao'>): string {
  const mais = sp.n > 1 ? ` e mais ${sp.n - 1}` : '';
  return `Esperando ${sp.n} ${sp.n === 1 ? 'tarefa' : 'tarefas'} em segundo plano: ${sp.descricao}${mais}`;
}

/** "há 5 min", "há 2 h 10 min", "há menos de 1 min"; vazio com data inválida. */
export function haQuantoTempo(desde: string, agora: number): string {
  const t = Date.parse(desde);
  if (!Number.isFinite(t)) return '';
  const min = Math.max(0, Math.floor((agora - t) / 60_000));
  if (min < 1) return 'há menos de 1 min';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  const resto = min % 60;
  return resto ? `há ${h} h ${resto} min` : `há ${h} h`;
}

/** O texto inteiro: "Esperando 1 tarefa em segundo plano: <descrição>, há N min". */
export function textoDaEsperaComTempo(sp: SegundoPlano, agora: number): string {
  const ha = haQuantoTempo(sp.desde, agora);
  return ha ? `${textoDaEspera(sp)}, ${ha}` : textoDaEspera(sp);
}

// ---------- a lista do painel: ver o que roda em segundo plano, e "Não precisa mais" ----------

export type TipoDeTarefa = 'comando' | 'agente' | 'monitor' | 'workflow' | 'outro';

/**
 * Uma tarefa em segundo plano de uma sessão viva, como o painel a lista. Tudo aqui é o que o Claude Agent SDK disse
 * dela nas mensagens da sessão (`task_started`, `task_progress`): o Quadro não lê processo nem arquivo de saída. A
 * descrição, o pedido e o resumo são texto do modelo: aparecem como texto, nunca viram comando nem instrução.
 */
export type TarefaEmAndamento = {
  /** O `task_id` do SDK: é com ele que "Não precisa mais" pede ao SDK para parar a tarefa. */
  id: string;
  descricao: string;
  /** Desde quando roda (ISO). */
  desde: string;
  tipo: TipoDeTarefa;
  /** O que foi pedido à tarefa (o comando ou o pedido ao subagente), quando o SDK informa e difere da descrição. */
  pedido?: string;
  /** A linha de andamento mais recente, quando o SDK manda. */
  resumo?: string;
  /** A última ferramenta que o subagente usou, e quantas vezes usou ferramenta. */
  ferramenta?: string;
  usos?: number;
};

export const ROTULO_DO_TIPO: Record<TipoDeTarefa, string> = { comando: 'Comando', agente: 'Subagente', monitor: 'Monitor', workflow: 'Workflow', outro: 'Tarefa' };

/** O id de tarefa que a rota de parar aceita (o `task_id` do SDK): curto, sem barra nem espaço. */
export const ehIdDeTarefa = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,120}$/.test(v);

/** "2 tarefas em segundo plano": o rótulo do sinal do painel. */
export const quantasEmSegundoPlano = (n: number): string => `${n} ${n === 1 ? 'tarefa' : 'tarefas'} em segundo plano`;

/**
 * A mensagem comum da pessoa que pede à sessão para encerrar uma tarefa: o caminho de reserva de "Não precisa mais",
 * quando o SDK não parou a tarefa (ou o Quadro daquela máquina ainda não sabe parar). Vai pela rota de mensagem.
 */
export const mensagemNaoPrecisaMais = (t: Pick<TarefaEmAndamento, 'descricao'>): string => `Não preciso mais da tarefa em segundo plano «${t.descricao}». Encerre essa tarefa agora e siga sem o resultado dela.`;
