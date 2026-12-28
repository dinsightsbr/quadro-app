// As esperas de um assunto: o que ele espera, montado só com o que o servidor já sabe, sem adivinhar texto livre. Tipos:
// - `dono`: a resposta da pessoa (o `precisa`: permissão, pergunta, retomar);
// - `ci`: os checks do commit da ponta de um PR aberto do assunto ainda rodam;
// - `revisao`: o GitHub diz que o PR precisa de revisão e ela ainda não veio (`reviewDecision`);
// - `janela`: o turno foi cortado pelo limite da conta e a janela ainda não zerou;
// - `segundo-plano`: a sessão viva, entre turnos, espera tarefa em segundo plano;
// - `horario`: a pessoa marcou um horário para o Quadro acordar a sessão (`compartilhado/acordar.ts`).
// Só leitura e tela: nada aqui acorda sessão, manda mensagem nem troca de conta. Quem arma é o clique da pessoa, e quem
// confere e acorda é `servidor/acordar/`, nunca este módulo.

import { haTanto, type CiDoPr } from './ci.ts';
import type { LimiteDoAssunto } from './limiteDaConta.ts';
import { fimDoLimite } from './limiteDaConta.ts';
import { quando } from './hora.ts';
import type { MotivoDoDono } from './precisa.ts';
import type { SegundoPlano } from './segundoPlano.ts';
import type { Assunto } from './tipos.ts';

export type TipoDeEspera = 'dono' | 'ci' | 'revisao' | 'janela' | 'segundo-plano' | 'horario';

export type Espera = {
  tipo: TipoDeEspera;
  /** O que se espera, curto: "CI do PR #12", "revisão do PR #12", "limite da conta Trabalho", "1 tarefa em segundo plano". */
  alvo: string;
  /** ISO: desde quando; null: não sei. */
  desde: string | null;
  /** ISO: até quando, quando a espera tem hora para acabar (a janela que zera). */
  ate: string | null;
  /** O que destrava, numa frase. */
  destrava: string;
  /** O PR da espera de CI e de revisão. */
  pr?: { repo: string; numero: number; url: string };
  /** Na espera de CI: o commit da ponta que os checks estão conferindo. */
  commit?: string | null;
  /**
   * A sessão registrou esta espera (bloco `espera`). Aparece como as outras, com o botão de acordar; **nada acorda
   * sozinho por ela**.
   */
  registrada?: true;
  /** Na espera `horario` que a sessão registrou e a pessoa ainda não armou: a hora (`HH:MM`) do botão "Acordar às". */
  hora?: string;
};

/** Uma espera que a sessão registrou, com a hora do registro (`EsperaAberta`, em `abasDaConversa.ts`). */
export type EsperaDaSessao = ({ tipo: 'ci' | 'revisao'; pr: number } | { tipo: 'horario'; hora: string }) & { em: string | null };

const ALVO_DO_DONO: Record<MotivoDoDono['tipo'], string> = {
  permissao: 'sua aprovação',
  pergunta: 'sua resposta',
  retomar: 'você retomar a sessão',
  limite: 'sua mensagem para continuar',
  acordar: 'sua mensagem (o Quadro não acordou a sessão)',
};

const curto = (oid: string | null | undefined): string => (oid && /^[0-9a-f]{7,40}$/i.test(oid) ? oid.slice(0, 7) : '');

export type EntradaDasEsperas = {
  precisa?: readonly MotivoDoDono[];
  aprovacoes?: number;
  limite?: Pick<LimiteDoAssunto, 'fase' | 'conta' | 'janela' | 'ate' | 'desde' | 'esperando'>;
  segundoPlano?: SegundoPlano;
  /** Os PRs abertos do próprio assunto, com os checks e a revisão. */
  ci?: readonly CiDoPr[];
  /** O horário que a pessoa marcou para acordar a sessão: o instante (ISO) e quando ela armou. */
  horario?: { quando: string; desde: string } | null;
  /** As esperas que a sessão registrou e ainda valem (bloco `espera`). */
  registradas?: readonly EsperaDaSessao[];
};

/**
 * As esperas de um assunto, na ordem em que a tela as mostra: primeiro o que depende da pessoa, depois o que tem hora
 * para acabar (a janela), a tarefa em segundo plano, o CI e a revisão. Puro.
 */
export function montarEsperas(e: EntradaDasEsperas): Espera[] {
  const out: Espera[] = [];
  const l = e.limite;
  const cortado = l?.fase === 'cortado';
  for (const m of e.precisa ?? []) {
    // O turno cortado pelo limite é a espera `janela`, abaixo: não entra duas vezes.
    if (m.tipo === 'limite' && cortado) continue;
    out.push({ tipo: 'dono', alvo: ALVO_DO_DONO[m.tipo] ?? 'você', desde: m.desde, ate: null, destrava: 'sua mensagem ou o seu clique' });
  }
  // Servidor que só mandou a contagem de pedidos (versão anterior), sem o motivo.
  if ((e.aprovacoes ?? 0) > 0 && !out.some((x) => x.tipo === 'dono')) out.push({ tipo: 'dono', alvo: ALVO_DO_DONO.permissao, desde: null, ate: null, destrava: 'sua mensagem ou o seu clique' });
  if (l && cortado) {
    const fim = fimDoLimite({ ate: l.ate, janela: l.janela, em: l.desde ?? '' });
    out.push({
      tipo: 'janela',
      alvo: `limite da conta ${l.conta}`,
      desde: l.desde,
      ate: fim === null ? null : new Date(fim).toISOString(),
      destrava: l.esperando ? 'a janela zerar (você marcou esperar); aí a sua mensagem continua' : 'a janela zerar',
    });
  }
  if (e.horario) out.push({ tipo: 'horario', alvo: 'o horário marcado', desde: e.horario.desde, ate: e.horario.quando, destrava: 'o relógio: o Quadro acorda a sessão na hora que você marcou' });
  if (e.segundoPlano) {
    const n = e.segundoPlano.n;
    out.push({ tipo: 'segundo-plano', alvo: `${n} ${n === 1 ? 'tarefa' : 'tarefas'} em segundo plano`, desde: e.segundoPlano.desde, ate: null, destrava: 'o fim da tarefa (quem acorda a sessão é o Claude Code)' });
  }
  for (const p of e.ci ?? []) {
    if (p.checks !== 'rodando') continue;
    const c = curto(p.commit);
    out.push({ tipo: 'ci', alvo: `CI do PR #${p.numero}`, desde: p.desde, ate: null, destrava: `os checks ${c ? `do commit ${c} ` : ''}passarem ou falharem`, pr: { repo: p.repo, numero: p.numero, url: p.url }, commit: p.commit });
  }
  for (const p of e.ci ?? []) {
    if (p.rascunho || p.revisao !== 'pedida') continue;
    out.push({ tipo: 'revisao', alvo: `revisão do PR #${p.numero}`, desde: p.revisaoDesde, ate: null, destrava: 'a aprovação ou o pedido de mudanças', pr: { repo: p.repo, numero: p.numero, url: p.url } });
  }
  for (const r of e.registradas ?? []) {
    if (r.tipo === 'horario') {
      // O horário que a pessoa já armou é a espera de cima: a registrada não entra duas vezes.
      if (!e.horario) out.push({ tipo: 'horario', alvo: `${r.hora} (a sessão registrou)`, desde: r.em, ate: null, destrava: 'o relógio; a sessão só é acordada se você armar "Acordar às"', registrada: true, hora: r.hora });
      continue;
    }
    const ja = out.find((x) => x.tipo === r.tipo && x.pr?.numero === r.pr);
    if (ja) {
      ja.registrada = true;
      continue;
    }
    const alvo = r.tipo === 'ci' ? `CI do PR #${r.pr}` : `revisão do PR #${r.pr}`;
    const p = (e.ci ?? []).find((x) => x.numero === r.pr);
    // O PR que o Quadro não acha entre os abertos do assunto aparece, sem botão: não há o que ele confira.
    if (!p) {
      out.push({ tipo: r.tipo, alvo, desde: r.em, ate: null, destrava: `a sessão registrou esta espera, mas o PR #${r.pr} não está entre os PRs abertos deste assunto que o Quadro conhece`, registrada: true });
      continue;
    }
    const pr = { repo: p.repo, numero: p.numero, url: p.url };
    if (r.tipo === 'revisao') {
      // A revisão que já chegou não é mais espera.
      if (p.revisao !== 'aprovada' && p.revisao !== 'mudancas') out.push({ tipo: 'revisao', alvo, desde: r.em, ate: null, destrava: 'a aprovação ou o pedido de mudanças', pr, registrada: true });
      continue;
    }
    // O CI já com resultado: se terminou depois do registro, a espera acabou; se o resultado é de antes (o do commit
    // anterior, com o push ainda por ler), a espera vale, e é o resultado do commit seguinte que a encerra.
    const final = p.checks === 'passando' || p.checks === 'falhando';
    if (final && r.em && p.ate && Date.parse(p.ate) > Date.parse(r.em)) continue;
    out.push({ tipo: 'ci', alvo, desde: r.em, ate: null, destrava: final ? 'os checks do próximo commit passarem ou falharem (o resultado de agora é de antes do registro)' : 'os checks passarem ou falharem', pr, commit: p.commit, registrada: true });
  }
  return out;
}

/** A espera depende da pessoa. */
export const dependeDoDono = (e: Pick<Espera, 'tipo'>): boolean => e.tipo === 'dono';

/** As esperas por algo de fora: o CI, a revisão, a janela, a tarefa em segundo plano e o horário. */
export const esperasDeFora = (a: Pick<Assunto, 'esperas'>): Espera[] => (a.esperas ?? []).filter((e) => !dependeDoDono(e));

/** As que acabam sozinhas (o CI termina, a janela zera, a tarefa acaba): a revisão depende de alguém aprovar. */
export const acabaSozinha = (e: Pick<Espera, 'tipo'>): boolean => !dependeDoDono(e) && e.tipo !== 'revisao';

type DoEstado = Pick<Assunto, 'estado' | 'aprovacoes' | 'esperas' | 'foraDoAr'>;

/**
 * O assunto parado que só espera algo de fora: nada depende da pessoa agora (não é "Precisa de você") e o turno não está
 * andando. É ele que deixa de parecer "Aguardando sua mensagem" ou "Parada" e passa a dizer "Esperando: <alvo>".
 */
export function soEsperaDeFora(a: DoEstado): boolean {
  if (a.foraDoAr || a.aprovacoes > 0) return false;
  if (a.estado !== 'aguardando-mensagem' && a.estado !== 'parada') return false;
  return esperasDeFora(a).length > 0;
}

/** O grupo "Esperando algo de fora" da Lista: como acima, mas só com espera que acaba sozinha (o PR que só espera revisão continua em "Pronto para revisar"). */
export function esperaQueAcabaSozinha(a: DoEstado): boolean {
  return soEsperaDeFora(a) && esperasDeFora(a).some(acabaSozinha);
}

/** "CI do PR #12, há 8 min", "limite da conta Trabalho, até 14:20", "revisão do PR #12, há 2 d". */
export function textoDaEspera(e: Pick<Espera, 'alvo' | 'desde' | 'ate'>, agora: number): string {
  const ate = e.ate ? quando(e.ate, agora) : '';
  if (ate) return `${e.alvo}, até ${ate}`;
  const ha = haTanto(e.desde, agora);
  return ha ? `${e.alvo}, ${ha}` : e.alvo;
}

/** "CI do PR #12, há 8 min e mais 1": a primeira espera e quantas mais; vazio sem espera. */
export function resumoDasEsperas(esperas: readonly Espera[], agora: number): string {
  if (!esperas.length) return '';
  return `${textoDaEspera(esperas[0]!, agora)}${esperas.length > 1 ? ` e mais ${esperas.length - 1}` : ''}`;
}

/** A dica: uma linha por espera, com o que destrava. */
export function dicaDasEsperas(esperas: readonly Espera[], agora: number): string {
  return esperas.map((e) => `${textoDaEspera(e, agora)}. Destrava: ${e.destrava}.`).join('\n');
}

/** A marca curta da faixa de conversas em andamento: "CI", "revisão", "limite", "2º plano". */
export function marcaDaEspera(e: Pick<Espera, 'tipo'>): string {
  return e.tipo === 'ci' ? 'CI' : e.tipo === 'revisao' ? 'revisão' : e.tipo === 'janela' ? 'limite' : e.tipo === 'segundo-plano' ? '2º plano' : e.tipo === 'horario' ? 'horário' : 'você';
}
