// A sessão interrompida no meio: as tarefas em segundo plano que ela esperava morreram com ela (o Quadro
// reiniciou, a espera passou do teto ou a sessão foi encerrada), e o aviso espera a próxima mensagem da pessoa
// (`servidor/sessoes/interrompidas.ts`). O Quadro nunca retoma sozinho: a pessoa pode ter fechado o Quadro de propósito.
// O que muda é que o caso aparece em "Espera você" e no painel, e se resolve com um clique em "Retomar", que manda a
// mensagem fixa abaixo pela rota de sempre da mensagem (o servidor põe o aviso na frente e o limpa).

/** Por que as tarefas morreram: `reinicio` e `teto` dependem da pessoa; `encerrada` foi ela que encerrou. */
export type MotivoDaInterrupcao = 'reinicio' | 'teto' | 'encerrada' | 'outro';

/** O que o cartão e o painel recebem (`Assunto.interrompida`), só com a sessão não viva e o aviso pendente. */
export type Interrompida = {
  motivo: MotivoDaInterrupcao;
  /** O motivo como o servidor o grava ("o Quadro reiniciou"). */
  texto: string;
  /** As descrições das tarefas interrompidas. */
  tarefas: string[];
  /** ISO: quando foram interrompidas. */
  em: string;
};

/** A mensagem do "Retomar": o servidor põe o "Aviso do Quadro: …" na frente. */
export const MENSAGEM_RETOMAR = 'Retome de onde parou.';

/** Só o reinício e o teto pedem a pessoa: o encerramento foi ela que fez. */
export const pedeRetomar = (i: Pick<Interrompida, 'motivo'> | null | undefined): boolean => i?.motivo === 'reinicio' || i?.motivo === 'teto';

/** «A», «B» e «C». */
export function listaDeTarefas(tarefas: string[]): string {
  const q = tarefas.map((t) => `«${t}»`);
  return q.length > 1 ? `${q.slice(0, -1).join(', ')} e ${q.at(-1)}` : (q[0] ?? '');
}

/** "o Quadro reiniciou e a espera «A» foi interrompida" (com mais de uma, "as esperas «A» e «B» foram interrompidas"). */
export function fraseDaInterrupcao(i: Pick<Interrompida, 'texto' | 'tarefas'>): string {
  const uma = i.tarefas.length === 1;
  return `${i.texto} e ${uma ? 'a espera' : 'as esperas'} ${listaDeTarefas(i.tarefas)} ${uma ? 'foi interrompida' : 'foram interrompidas'}`;
}
