// O que o cartão do Mapa mostra, sem React:
// - Uma coisa só quando o título repete o objetivo. O título automático de um assunto é o começo da primeira mensagem,
//   e a primeira mensagem do assunto criado pelo Quadro é o objetivo: os dois apareciam um em cima do outro.
// - O estado curto e sempre igual por estado ("Precisa de você", "Trabalhando", "Parada"): a frase inteira fica na
//   dica.
// - O lugar fixo de cada zona: quantas linhas a zona do "agora" tem em cada desenho, e como elas se dividem entre o que
//   a pessoa tem de responder e a última frase da sessão. Nada do que chega com a conversa muda a altura de uma zona.
// Nada aqui muda dado salvo: é só a regra de exibição.

import type { Espera } from '../../../compartilhado/esperas.ts';
import { textoDoLimite } from '../../../compartilhado/limiteDaConta.ts';
import type { MotivoDoDono } from '../../../compartilhado/precisa.ts';
import type { Assunto } from '../../../compartilhado/tipos.ts';
import { rotuloDoAssunto, soRetomar } from '../comum/formatos.ts';

/** O chip do limite da conta na cabeça do cartão: o texto curto e a frase inteira, na dica. */
export type AvisoDoLimite = { rotulo: string; texto: string };

/**
 * O limite da conta no cartão: o turno cortado ("Sem limite"), a janela que já zerou ("Limite voltou") e a espera marcada
 * ("Esperando o limite"). A dica diz quando zera.
 */
export function avisoDoLimite(a: Assunto, agora: number = Date.now()): AvisoDoLimite | null {
  const l = a.limite;
  if (!l) return null;
  const rotulo = l.fase === 'zerou' ? 'Limite voltou' : l.esperando ? 'Esperando o limite' : 'Sem limite';
  return { rotulo, texto: `${textoDoLimite(l, agora)}.` };
}

/** `ambos`: título em cima e objetivo embaixo. `objetivo`: só o objetivo. `titulo`: só o título. */
export type ModoDoCartao = 'ambos' | 'objetivo' | 'titulo';

export type TextoDoCartao = {
  modo: ModoDoCartao;
  /** O texto principal do cartão (o que aparece de longe e na dica curta). */
  principal: string;
  /** A linha de título, quando o cartão a mostra. */
  titulo: string | null;
  /** O objetivo, quando o cartão o mostra. */
  objetivo: string | null;
  /** O texto inteiro, para a dica. */
  dica: string;
};

const umaLinha = (t: string): string => t.replace(/\s+/g, ' ').trim();
const RETICENCIAS = /(?:…|\.{3})$/u;
const paraComparar = (t: string): string => umaLinha(t).replace(RETICENCIAS, '').trimEnd().toLocaleLowerCase('pt-BR');

/** O título é o objetivo de novo: igual, o começo dele (cortado pelo servidor) ou o objetivo inteiro com mais texto. */
export function tituloRepeteObjetivo(titulo: string, objetivo: string | null | undefined): boolean {
  const t = paraComparar(titulo);
  const o = paraComparar(objetivo ?? '');
  if (!t || !o) return false;
  return t === o || o.startsWith(t) || t.startsWith(o);
}

const SO_ENDERECO = /^https?:\/\/(?:www\.)?(\S+?)((?:…|\.{3})?)$/iu;
const MARCAS_DO_COMECO = /^(?:#{1,6}\s+|[-*+>]\s+|\d+[.)]\s+)+/u;

/** O texto que é só um endereço, sem o esquema, o `www.`, a consulta, a âncora e a barra do fim; null se não é. */
function semEsquema(linha: string): string | null {
  const m = SO_ENDERECO.exec(linha);
  if (!m) return null;
  const cortado = m[2] ?? '';
  const corpo = (m[1] ?? '').replace(/[?#].*$/u, '').replace(/\/+$/u, '');
  return corpo ? `${corpo}${cortado}` : null;
}

/**
 * O título como o cartão o mostra. O automático é a primeira mensagem crua: sai a marcação do começo (`## `, `- `), os
 * espaços viram um só, e o que é só um endereço aparece sem o esquema. O título gravado não muda.
 */
export function tituloParaMostrar(titulo: string): string {
  const linha = umaLinha(titulo);
  if (!linha) return 'Sem título';
  return semEsquema(linha) ?? (linha.replace(MARCAS_DO_COMECO, '') || linha);
}

/** O que o cartão mostra de título e de objetivo. A filha mostra só o título: o objetivo é o da raiz. */
export function textoDoCartao(a: Pick<Assunto, 'titulo' | 'objetivo'>, filha: boolean): TextoDoCartao {
  const titulo = tituloParaMostrar(a.titulo);
  const objetivo = a.objetivo?.trim() ? a.objetivo.trim() : null;
  if (filha || !objetivo) return { modo: 'titulo', principal: titulo, titulo, objetivo: null, dica: umaLinha(a.titulo) || titulo };
  if (!tituloRepeteObjetivo(a.titulo, objetivo)) return { modo: 'ambos', principal: titulo, titulo, objetivo, dica: umaLinha(a.titulo) || titulo };
  // O título que contém o objetivo inteiro, com mais texto: o objetivo não acrescenta nada.
  if (paraComparar(a.titulo).length > paraComparar(objetivo).length) return { modo: 'titulo', principal: titulo, titulo, objetivo: null, dica: umaLinha(a.titulo) };
  return { modo: 'objetivo', principal: semEsquema(umaLinha(objetivo)) ?? objetivo, titulo: null, objetivo, dica: objetivo };
}

export type EstadoCurto = {
  texto: string;
  classe: string;
  /** A frase inteira do estado ("Precisa de você: 1 aprovação", "Parada: a próxima mensagem retoma"). */
  dica: string;
  /** O assunto só anda com a pessoa (pergunta, aprovação, decisão, retomar): o cartão ganha o destaque âmbar. */
  pede: boolean;
};

/** A primeira linha do cartão: curta e sempre igual por estado. A classe (a marca) é a de `rotuloDoAssunto`. */
const CURTO: Record<string, string> = {
  run: 'Trabalhando',
  fundo: 'Em segundo plano',
  wait: 'Precisa de você',
  idle: 'Aguardando sua mensagem',
  espera: 'Esperando',
  parada: 'Parada',
  queue: 'Aguardando começar',
};

export function estadoCurto(a: Pick<Assunto, 'estado' | 'segundoPlano' | 'precisa' | 'aprovacoes' | 'esperas' | 'foraDoAr'>): EstadoCurto {
  const inteiro = rotuloDoAssunto(a);
  const pede = inteiro.classe === 'wait';
  const interrompida = pede && !a.segundoPlano && soRetomar(a.precisa, a.aprovacoes);
  return { texto: interrompida ? 'Interrompida' : (CURTO[inteiro.classe] ?? inteiro.texto), classe: inteiro.classe, dica: inteiro.texto, pede };
}

/**
 * Quantas linhas a zona do "agora" tem. O assunto tem altura para o título ou o objetivo (um bloco de tamanho fixo), a
 * zona, a linha das etiquetas (issue, áreas e medida, quando o assunto as tem) e o rodapé; o cartão só com título dá à
 * zona a altura que a caixa do objetivo ocuparia. A filha tem duas linhas, ou uma quando tem rodapé.
 */
export function linhasDaZona(c: { modo: ModoDoCartao; filha: boolean; comElo: boolean; comRodape: boolean }): number {
  if (c.filha) return c.comRodape ? 1 : 2;
  const base = c.modo === 'titulo' ? 4 : 2;
  return c.comElo ? base : base + 1;
}

/** No máximo dois motivos à vista: o resto é contado na última linha. */
const MAX_MOTIVOS = 2;

/**
 * Como as linhas da zona se dividem: os motivos da pessoa primeiro, depois uma linha para as esperas por algo de fora
 * ("Esperando: CI do PR #12, há 8 min"), e a frase do agora no que sobrar. A linha das esperas só tira a última linha
 * da frase do agora quando o assunto só espera (`soEspera`): com o turno andando, ela precisa de sobra. O total não
 * muda: o que chega com a conversa troca o texto de uma zona, nunca a altura dela.
 */
export function dividirZona(linhas: number, motivos: readonly MotivoDoDono[], esperas: { tem: boolean; soEspera: boolean } = { tem: false, soEspera: false }): { motivos: MotivoDoDono[]; mais: number; esperas: 0 | 1; agora: number } {
  const n = Math.min(motivos.length, MAX_MOTIVOS, Math.max(0, linhas));
  const sobra = Math.max(0, linhas - n);
  const comEsperas = esperas.tem && sobra >= (esperas.soEspera ? 1 : 2) ? 1 : 0;
  return { motivos: motivos.slice(0, n), mais: motivos.length - n, esperas: comEsperas, agora: sobra - comEsperas };
}

/**
 * As esperas que a linha do cartão mostra: as de fora, sem a tarefa em segundo plano (a linha do agora já diz qual é e
 * há quanto tempo).
 */
export function esperasNoCartao(a: Pick<Assunto, 'esperas' | 'segundoPlano'>): Espera[] {
  return (a.esperas ?? []).filter((e) => e.tipo !== 'dono' && !(e.tipo === 'segundo-plano' && a.segundoPlano));
}

/** O texto de longe (o cartão leve) não precisa do objetivo inteiro: são centenas de cartões montados. */
export const MAX_PRINCIPAL_DE_LONGE = 220;
