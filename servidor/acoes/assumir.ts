// "Continuar aqui": a conversa aberta por fora do Quadro (um terminal, o app do Claude) passa a ser conduzida pelo Quadro,
// e a pessoa escreve nela pelo campo de mensagem. Assumir é só gravar o vínculo `sdk` da sessão e reabri-la com `resume`:
// nada é copiado, e a transcrição continua onde está, na conta e na pasta de projeto de antes.
//
// A regra que manda aqui: nunca dois escritores na mesma transcrição. A conversa só é assumida quando nenhum processo do
// Claude Code está com ela (o `ps` relido na hora) e a transcrição está parada há mais de 2 minutos (a data lida na
// hora). "Não sei" nunca vira "está livre": sem o `ps` ou sem a data, a resposta é a recusa.
//
// Este arquivo só decide e explica; quem grava e abre a sessão é o `assumir` do `app.ts`, dentro da trava do assunto.
//
// Dá também para seguir por aqui **noutra conta que a pessoa escolhe**: a transcrição é copiada para ela com a cópia de
// "Continuar em outra conta", e é a cópia que o Quadro passa a conduzir.

import path from 'node:path';
import type { Conta } from '../../compartilhado/tipos.ts';
import { ehUuid, JANELA_ATIVA_MS, psFalhou, type LeituraProcessos } from '../processos.ts';

/** Há quanto tempo a transcrição precisa estar parada para a conversa poder ser assumida. */
export const PARADA_PARA_ASSUMIR_MS = JANELA_ATIVA_MS;

export type EntradaAssumir = {
  /** A conversa já tem o vínculo `sdk`: é do Quadro. */
  doQuadro: boolean;
  /** A transcrição que o Quadro lê (a cópia principal); null: a sessão ainda não gravou nada. */
  sessao: { sessionId: string; arquivo: string; pastaProjeto: string } | null;
  /** O motivo da trava de passagem entre máquinas, quando há. */
  passagem: string | null;
  /** A conta em que a transcrição está; undefined: saiu da lista de contas. */
  conta: Conta | undefined;
  /** A pasta de onde o `resume` acha a conversa (`pastaDeRetomada`), e se ela existe nesta máquina. */
  pasta: string | null;
  pastaExiste: boolean;
  /**
   * "Continuar aqui" numa conta que a pessoa escolheu: a conversa é copiada para ela e segue de lá. `pedido`: o pedido
   * trouxe uma conta de destino; `conta`: ela, quando está na lista.
   */
  destino?: { pedido: true; conta: Conta | undefined };
};

export type ConferenciaDeAssumir =
  /** `copiarDe`: a conta de onde a transcrição é copiada antes (a conversa segue em `conta`, a que a pessoa escolheu). */
  | { pode: true; pasta: string; conta: Conta; copiarDe?: Conta }
  | { pode: false; motivo: string };

/**
 * As conferências que não dependem de processo, sem efeito nenhum: a conversa é de fora, tem transcrição que o Quadro
 * sabe retomar, a conta serve e a pasta de retomada existe. O uso da sessão (`usoQueImpedeAssumir`) vem depois, na hora
 * do clique.
 */
export function conferirAssumir(e: EntradaAssumir): ConferenciaDeAssumir {
  if (e.doQuadro) return { pode: false, motivo: JA_E_DO_QUADRO };
  if (!e.sessao) return { pode: false, motivo: 'A sessão deste assunto ainda não começou: não há conversa para assumir.' };
  if (e.passagem) return { pode: false, motivo: e.passagem };
  if (!ehUuid(e.sessao.sessionId) || path.basename(e.sessao.arquivo) !== `${e.sessao.sessionId}.jsonl`) {
    return { pode: false, motivo: 'Esta sessão não tem um id que o Quadro saiba retomar.' };
  }
  if (!e.sessao.pastaProjeto || e.sessao.pastaProjeto === '.' || e.sessao.pastaProjeto === '..' || /[/\\]/.test(e.sessao.pastaProjeto)) {
    return { pode: false, motivo: 'A pasta da transcrição tem um nome que o Quadro não reconhece.' };
  }
  if (!e.conta) return { pode: false, motivo: 'A conta desta conversa não está mais na lista de contas desta máquina.' };
  // A pessoa escolheu outra conta: a conversa é copiada para ela e segue de lá (a mesma conta é o caso de sempre, no
  // lugar).
  if (e.destino && e.destino.conta?.id !== e.conta.id) {
    const d = e.destino.conta;
    if (!d) return { pode: false, motivo: 'A conta escolhida não está na lista de contas desta máquina.' };
    if (d.api || e.conta.api) return { pode: false, motivo: `A conta ${(d.api ? d : e.conta).nome} é uma conta API: nela o Quadro só conduz as sessões que ele mesmo abriu, e nenhuma conversa é copiada para ela ou dela.` };
    if (!e.pasta || !e.pastaExiste) return { pode: false, motivo: semPasta(e.pasta) };
    return { pode: true, pasta: e.pasta, conta: d, copiarDe: e.conta };
  }
  if (e.conta.api) return { pode: false, motivo: `A conta ${e.conta.nome} é uma conta API: nela o Quadro só conduz as sessões que ele mesmo abriu.` };
  if (!e.pasta || !e.pastaExiste) return { pode: false, motivo: semPasta(e.pasta) };
  return { pode: true, pasta: e.pasta, conta: e.conta };
}

/** A conversa já tem o vínculo: não há o que fazer, e o campo de mensagem já vale. */
export const JA_E_DO_QUADRO = 'Esta conversa já é conduzida pelo Quadro: escreva no campo de mensagem.';

const semPasta = (pasta: string | null): string =>
  `A pasta de onde retomar esta conversa não existe nesta máquina${pasta ? ` (${pasta})` : ''}. Sem ela, o Quadro não tem como reabrir a sessão.`;

const segundos = (ms: number): number => Math.max(1, Math.ceil(ms / 1000));

/**
 * Por que a conversa não pode ser assumida agora, pela leitura de processos feita na hora e pela data da transcrição
 * lida na hora; null: ninguém a usa. A trava por pasta (outro `claude` na mesma pasta de trabalho) é do `app.ts`, que já
 * a tem para toda sessão que o Quadro abre.
 */
export function usoQueImpedeAssumir(e: { sessionId: string; leitura: LeituraProcessos; mtimeMs: number | null; agora: number }): string | null {
  if (psFalhou(e.leitura)) {
    return 'Não consegui conferir os processos do Claude Code (o ps não respondeu). Sem saber se a conversa está aberta em outro lugar, o Quadro não passa a conduzi-la: "não sei" não é "livre". Tente de novo.';
  }
  const p = e.leitura.processos.find((x) => x.sessionId === e.sessionId);
  if (p) {
    const quem = p.headless ? 'sem tela: outro programa no meio de um turno' : 'no app do Claude ou num terminal';
    return `O processo ${p.pid} do Claude Code está com esta conversa aberta (${quem}). Espere ele terminar, ou feche-o, e tente de novo: o Quadro nunca escreve numa conversa que outro processo está usando.`;
  }
  if (e.mtimeMs === null) {
    return 'Não consegui ler a data da transcrição desta conversa. Sem saber há quanto tempo ela está parada, o Quadro não passa a conduzi-la. Tente de novo.';
  }
  const parada = e.agora - e.mtimeMs;
  if (parada < PARADA_PARA_ASSUMIR_MS) {
    const falta = segundos(PARADA_PARA_ASSUMIR_MS - Math.max(0, parada));
    return `A transcrição foi gravada há menos de 2 minutos: alguém acabou de usar esta conversa, ou está no meio de um turno. Ela precisa estar parada há mais de 2 minutos para continuar aqui. Tente de novo em ${falta} s.`;
  }
  return null;
}

/**
 * Com a sessão assumida viva no Quadro: outro processo retomou a mesma conversa por fora? O processo do próprio Quadro
 * aparece no `ps` com o id da sessão, então um só é o esperado; dois ou mais, alguém de fora entrou. null: só o Quadro
 * (ou o `ps` não mostrou nenhum). Sem o `ps`, "não sei": a mensagem não vai.
 */
export function intrusoNaAssumida(e: { sessionId: string; leitura: LeituraProcessos }): string | null {
  if (psFalhou(e.leitura)) {
    return 'Não consegui conferir os processos do Claude Code (o ps não respondeu). Esta conversa veio de fora do Quadro e pode ser retomada por fora: sem saber se alguém a reabriu, o Quadro não manda a mensagem. Tente de novo.';
  }
  const com = e.leitura.processos.filter((x) => x.sessionId === e.sessionId);
  if (com.length < 2) return null;
  return `Outro processo do Claude Code retomou esta conversa por fora enquanto o Quadro a conduzia (processos ${com.map((x) => x.pid).join(' e ')}). Dois escritores na mesma conversa se atropelam: a mensagem não foi enviada. Espere o de fora terminar, ou encerre a sessão aqui, e mande de novo.`;
}

/**
 * Com a sessão assumida viva no Quadro, a lista de processos mostra mais alguém com a mesma conversa (dois ou mais
 * processos com a sessão)? É o que a passada olha para o Quadro sair da frente quando está parado entre turnos.
 */
export const retomadaPorForaNaViva = (e: { sessionId: string; processos: { sessionId: string | null }[] }): boolean =>
  e.processos.filter((x) => x.sessionId === e.sessionId).length >= 2;

/** A nota do fio quando o Quadro sai da frente de quem retomou a conversa por fora. */
export const NOTA_SAIU_DA_FRENTE =
  'Outro processo do Claude Code retomou esta conversa por fora com a sessão do Quadro parada. O Quadro encerrou a sessão dele para não haver dois escritores na mesma conversa. A sua próxima mensagem a reabre, já com o que foi gravado por fora, depois que o outro processo terminar.';

/** A nota que fica no fio do assunto. `copiadaDe`: a conta de onde a conversa foi copiada ("Continuar aqui" em outra conta). */
export const notaDeAssumida = (conta: string, copiadaDe?: string): string =>
  copiadaDe
    ? `Você trouxe esta conversa para o Quadro: antes ela era conduzida por fora, na conta ${copiadaDe}. A conversa foi copiada para a conta ${conta}, e a partir daqui o Quadro conduz a cópia, na mesma pasta. O que for escrito por fora na conta ${copiadaDe} depois disto não chega aqui.`
    : `Você trouxe esta conversa para o Quadro: antes ela era conduzida por fora (o app do Claude, um terminal ou outro programa). A partir daqui o Quadro a retoma na conta ${conta}, na mesma pasta. Quem a retomar por fora precisa esperar a sessão do Quadro sair.`;
