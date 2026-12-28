// O limite da conta à vista na sessão. Só funções puras e o contrato: o servidor monta `Assunto.limite` com elas, e a
// tela mostra. Duas fases:
// - `cortado`: o turno da sessão do Quadro foi cortado pelo limite da conta, e a janela ainda não zerou;
// - `zerou`: foi cortado, e a janela já zerou (dá para continuar).
// O aviso só diz quando volta e oferece esperar: nada aqui troca de conta, sugere outra nem manda mensagem.

import { quando } from './hora.ts';
import type { MotivoDoDono } from './precisa.ts';

/** A janela que cortou o turno: a de 5 h, a da semana (geral ou de um modelo) ou outra (uso extra, limite de gasto). */
export type JanelaDoLimite = '5h' | '7d' | 'outra';

export type LimiteDoAssunto = {
  fase: 'cortado' | 'zerou';
  contaId: string;
  /** O nome da conta, para a frase. */
  conta: string;
  janela: JanelaDoLimite;
  /** ISO: quando a janela zera. null: o Claude Code não disse (não sei). */
  ate: string | null;
  /** ISO: quando o turno foi cortado. */
  desde: string | null;
  /** A pessoa clicou "Esperar até HH:MM": o assunto sai de "Precisa de você" até a janela zerar. Só no `cortado`. */
  esperando: boolean;
};

/** O que fica no `estado.json` quando o turno é cortado (`sdk.semLimite`), até a próxima mensagem da pessoa ou a troca. */
export type LimiteGravado = { conta: string; ate: string | null; janela: JanelaDoLimite; em: string; esperar?: boolean };

/** O que a tela põe no campo de mensagem, como rascunho, quando o limite volta. Quem envia é a pessoa. */
export const MENSAGEM_CONTINUAR = 'Continue de onde parou.';

const CINCO_HORAS_MS = 5 * 3_600_000;

const tempo = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : Number.NaN);

/**
 * Quando o limite volta, em milissegundos: a hora que o Claude Code disse ou, sem ela e na janela de 5 h, cinco horas
 * depois do corte (a janela de 5 h não dura mais que isso). null: não sei.
 */
export function fimDoLimite(g: Pick<LimiteGravado, 'ate' | 'janela' | 'em'>): number | null {
  const ate = tempo(g.ate);
  if (Number.isFinite(ate)) return ate;
  const em = tempo(g.em);
  return g.janela === '5h' && Number.isFinite(em) ? em + CINCO_HORAS_MS : null;
}

/** O corte gravado vira a fase do assunto. null: a sessão já está em outra conta (o corte era da anterior). */
export function limiteDoCorte(g: LimiteGravado, o: { contaAtual: string; nome: string; agora: number }): LimiteDoAssunto | null {
  if (g.conta !== o.contaAtual) return null;
  const fim = fimDoLimite(g);
  const zerou = fim !== null && fim <= o.agora;
  return { fase: zerou ? 'zerou' : 'cortado', contaId: g.conta, conta: o.nome, janela: g.janela, ate: g.ate, desde: g.em, esperando: !zerou && g.esperar === true };
}

const NOME_DA_JANELA: Record<JanelaDoLimite, string> = { '5h': 'janela de 5 h', '7d': 'semana', outra: 'limite de uso' };
export const nomeDaJanela = (j: JanelaDoLimite): string => NOME_DA_JANELA[j];

/** "14:20" no mesmo dia; "qui 03/12 10:00" em outro; vazio sem hora. */
export const horaDoLimite = (ate: string | null, agora: number): string => quando(ate, agora);

type DoTexto = Pick<LimiteDoAssunto, 'fase' | 'conta' | 'ate' | 'esperando'>;

/**
 * A frase do limite: "Sem limite na conta Trabalho até 14:20", "Esperando o limite da conta Trabalho voltar às 14:20" e
 * "O limite da conta Trabalho voltou às 14:20: dá para continuar".
 */
export function textoDoLimite(l: DoTexto, agora: number): string {
  const hora = horaDoLimite(l.ate, agora);
  if (l.fase === 'zerou') return hora ? `O limite da conta ${l.conta} voltou às ${hora}: dá para continuar` : `O limite da conta ${l.conta} já deve ter voltado (o corte foi há mais de 5 h): dá para continuar`;
  if (l.esperando) return hora ? `Esperando o limite da conta ${l.conta} voltar às ${hora}` : `Esperando o limite da conta ${l.conta} voltar`;
  return hora ? `Sem limite na conta ${l.conta} até ${hora}` : `Sem limite na conta ${l.conta} (o Claude Code não disse até quando)`;
}

/** O limite põe o assunto em "Precisa de você": o turno cortado (sem o "Esperar até") e a janela que já zerou. */
export const limitePedeODono = (l: Pick<LimiteDoAssunto, 'fase' | 'esperando'>): boolean => l.fase === 'zerou' || (l.fase === 'cortado' && !l.esperando);

/** O motivo de "Precisa de você" do limite: a frase, com a inicial minúscula como os outros motivos. */
export function motivoDoLimite(l: DoTexto & Pick<LimiteDoAssunto, 'desde'>, agora: number): MotivoDoDono {
  const t = textoDoLimite(l, agora);
  // "Sem limite…" vira "sem limite…"; "O limite da conta…" vira "o limite da conta…" (o nome da conta não é mexido).
  return { tipo: 'limite', texto: `${t[0]!.toLocaleLowerCase('pt-BR')}${t.slice(1)}`, desde: l.desde };
}

/** O rótulo do botão da espera. */
export function rotuloDaEspera(l: Pick<LimiteDoAssunto, 'ate'>, agora: number): string {
  const hora = horaDoLimite(l.ate, agora);
  return hora ? `Esperar até ${hora}` : 'Esperar o limite voltar';
}

/** Confere o que veio do arquivo (`sdk.semLimite`): editado à mão ou de outra versão, fica de fora. */
export function lerLimiteGravado(v: unknown): LimiteGravado | null {
  if (!v || typeof v !== 'object') return null;
  const g = v as Partial<LimiteGravado>;
  if (typeof g.conta !== 'string' || !g.conta || typeof g.em !== 'string' || !Number.isFinite(tempo(g.em))) return null;
  const janela: JanelaDoLimite = g.janela === '5h' || g.janela === '7d' ? g.janela : 'outra';
  const ate = typeof g.ate === 'string' && Number.isFinite(tempo(g.ate)) ? g.ate : null;
  return { conta: g.conta, ate, janela, em: g.em, ...(g.esperar === true ? { esperar: true } : {}) };
}
