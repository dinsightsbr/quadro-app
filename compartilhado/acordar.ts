// Acordar a conversa quando a espera termina. Só o contrato e funções puras. É a exceção, estreita, à regra "o Quadro
// nunca manda mensagem sozinho":
// - só acorda a espera que **a pessoa armou com um clique** (o CI ou a revisão de um PR do assunto, a janela da conta que
//   cortou o turno, ou um horário que ela marcou). Espera que a sessão registra não arma nada;
// - "acordar" é mandar à sessão **uma mensagem de texto fixo**, das formas de `mensagemDaAcordada`, com o prefixo fixo
//   que diz que ela não é da pessoa. Leva só o número do PR, o estado e a hora que a pessoa marcou: nunca título de PR, nome
//   de check, comentário nem outro texto de terceiros;
// - o Quadro não aprova permissão, não responde pergunta, não segue opção recomendada, não acorda sessão com pedido de
//   permissão ou pergunta pendente, não acorda sessão que ele não abriu e não troca de conta.
// O que decide (as recusas, os tetos, a retomada) fica em `servidor/acordar/`; aqui, o que é comum à tela.

import type { CiDoPr } from './ci.ts';
import type { Espera } from './esperas.ts';
import type { JanelaDoLimite } from './limiteDaConta.ts';
import type { MotivoDoDono } from './precisa.ts';

/** O que se pode armar: o CI e a revisão de um PR do assunto, a janela da conta que cortou o turno e um horário. */
export type TipoDeAcordada = 'ci' | 'revisao' | 'janela' | 'horario';

/** Uma acordada armada, como fica no `estado.json` do assunto (`acordar.armadas`): sobrevive ao reinício do servidor. */
export type AcordadaArmada = {
  tipo: TipoDeAcordada;
  /** `ci` e `revisao`: o PR (do próprio assunto, conferido ao armar). */
  repo?: string;
  numero?: number;
  /** `janela`: a conta do corte. */
  conta?: string;
  /** `horario`: o instante (ISO) e a hora como a pessoa marcou (`HH:MM`, no fuso das regras). */
  quando?: string;
  hora?: string;
  /** ISO: quando a pessoa armou. */
  armadaEm: string;
  /** `ci`: quantas vezes seguidas o Quadro já acordou a sessão para corrigir o CI vermelho deste PR. */
  rodadas?: number;
  /** `ci`: o commit cujo resultado já foi entregue à sessão (o mesmo resultado não acorda duas vezes). */
  entregue?: string | null;
  /** Por que a acordada espera, quando a espera já terminou (o turno andando, a máquina apertada): texto fixo do Quadro. */
  segurada?: string;
  };

/** O que o assunto guarda (`EstadoAssunto.acordar`). */
export type AcordarGravado = {
  armadas?: AcordadaArmada[];
  /** As acordadas do dia (`AAAA-MM-DD`, no fuso das regras) e quantas foram. */
  dia?: string;
  n?: number;
  /** A pessoa desligou o acordar neste assunto. */
  desligado?: true;
  /** A espera terminou e o Quadro **não** acordou: o texto fixo do motivo e desde quando. Sai com a mensagem da pessoa. */
  precisa?: { texto: string; desde: string };
};

/** Uma acordada armada, como a tela a recebe. */
export type AcordadaNaTela = {
  chave: string;
  tipo: TipoDeAcordada;
  /** "CI do PR #12", "revisão do PR #12", "limite da conta", "21:00". */
  alvo: string;
  /** ISO: quando acorda, quando há hora (o horário marcado, a janela que zera). */
  quando: string | null;
  armadaEm: string;
  /** `ci`: as rodadas de correção já gastas. */
  rodadas?: number;
  segurada?: string;
};

/** O acordar de um assunto (`Assunto.acordar`): só nas sessões do Quadro, e só nesta máquina decide-se algo. */
export type AcordarDoAssunto = {
  /** false: desligado nas regras da máquina ou neste assunto; nada é armado nem acordado. */
  ligado: boolean;
  /** A pessoa desligou neste assunto. */
  desligadoAqui?: true;
  /** Desligado nas regras (ou o arquivo delas não se leu): por quê. */
  motivo?: string;
  armadas: AcordadaNaTela[];
  /** Quantas vezes o Quadro acordou este assunto hoje, e o teto das regras. */
  hoje: number;
  teto: number;
  /** As rodadas de correção do CI vermelho por PR (as regras). */
  correcoesMax: number;
};

/** As regras (`regras/acordar.yml`). */
export type RegrasDeAcordar = {
  ligado: boolean;
  /** Acordadas por assunto por dia. */
  tetoPorDia: number;
  /** Rodadas seguidas de correção do CI vermelho no mesmo PR. */
  correcoesMax: number;
  /** O aviso no fio do push feito com o CI do commit anterior ainda rodando. */
  avisoDePush: boolean;
};

/** Os padrões: os do arquivo do repositório. Sem o arquivo, ou com erro nele, o acordar fica **desligado**. */
export const REGRAS_DE_ACORDAR_PADRAO: RegrasDeAcordar = { ligado: true, tetoPorDia: 6, correcoesMax: 2, avisoDePush: true };

export const MAX_ARMADAS = 8;

const REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
export const horaValida = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const numeroDePr = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v < 1e9;
const iso = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));

/** A chave de uma acordada: uma por espera. `ci:dono/nome#12`, `revisao:dono/nome#12`, `janela` e `horario`. */
export function chaveDaAcordada(a: Pick<AcordadaArmada, 'tipo' | 'repo' | 'numero'>): string {
  return a.tipo === 'ci' || a.tipo === 'revisao' ? `${a.tipo}:${a.repo ?? ''}#${a.numero ?? 0}` : a.tipo;
}

/** A chave com que se arma a acordada de uma espera do assunto; null: a espera não se arma (a da pessoa, a tarefa). */
export function chaveDaEspera(e: Pick<Espera, 'tipo' | 'pr' | 'registrada' | 'hora'>): string | null {
  if ((e.tipo === 'ci' || e.tipo === 'revisao') && e.pr) return chaveDaAcordada({ tipo: e.tipo, repo: e.pr.repo, numero: e.pr.numero });
  // O horário que a sessão registrou se arma como o "Acordar às HH:MM" da pessoa.
  if (e.tipo === 'horario' && e.registrada && horaValida(e.hora)) return 'horario';
  return e.tipo === 'janela' ? 'janela' : null;
}

/** A chave que veio de um pedido tem a forma de uma chave (o servidor ainda a procura entre as armadas do assunto). */
export const chaveValida = (v: unknown): v is string => typeof v === 'string' && v.length <= 240 && (v === 'janela' || v === 'horario' || /^(ci|revisao):[\w.-]{1,100}\/[\w.-]{1,100}#\d{1,9}$/.test(v));

/** Confere o que veio do arquivo (`acordar`, no `estado.json`): editado à mão ou de outra versão, o que não fecha fica de fora. */
export function lerAcordarGravado(v: unknown): AcordarGravado {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const g = v as Record<string, unknown>;
  const armadas: AcordadaArmada[] = [];
  const vistas = new Set<string>();
  for (const bruto of Array.isArray(g.armadas) ? g.armadas : []) {
    if (!bruto || typeof bruto !== 'object') continue;
    const a = bruto as Record<string, unknown>;
    if (!iso(a.armadaEm)) continue;
    let lida: AcordadaArmada | null = null;
    if ((a.tipo === 'ci' || a.tipo === 'revisao') && typeof a.repo === 'string' && REPO.test(a.repo) && numeroDePr(a.numero)) {
      lida = { tipo: a.tipo, repo: a.repo, numero: a.numero, armadaEm: a.armadaEm };
      if (a.tipo === 'ci') {
        if (typeof a.rodadas === 'number' && Number.isSafeInteger(a.rodadas) && a.rodadas > 0 && a.rodadas < 100) lida.rodadas = a.rodadas;
        if (typeof a.entregue === 'string' && /^[0-9a-f]{7,64}$/i.test(a.entregue)) lida.entregue = a.entregue;
      }
    } else if (a.tipo === 'janela' && typeof a.conta === 'string' && a.conta && a.conta.length <= 200) lida = { tipo: 'janela', conta: a.conta, armadaEm: a.armadaEm };
    else if (a.tipo === 'horario' && iso(a.quando) && horaValida(a.hora)) lida = { tipo: 'horario', quando: a.quando, hora: a.hora, armadaEm: a.armadaEm };
    if (!lida) continue;
    const chave = chaveDaAcordada(lida);
    if (vistas.has(chave) || armadas.length >= MAX_ARMADAS) continue;
    vistas.add(chave);
    if (typeof a.segurada === 'string' && a.segurada) lida.segurada = a.segurada.slice(0, 300);
    armadas.push(lida);
  }
  const out: AcordarGravado = {};
  if (armadas.length) out.armadas = armadas;
  if (typeof g.dia === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(g.dia) && typeof g.n === 'number' && Number.isSafeInteger(g.n) && g.n > 0) {
    out.dia = g.dia;
    out.n = g.n;
  }
  if (g.desligado === true) out.desligado = true;
  const p = g.precisa as Record<string, unknown> | null | undefined;
  if (p && typeof p === 'object' && typeof p.texto === 'string' && p.texto && iso(p.desde)) out.precisa = { texto: p.texto.slice(0, 400), desde: p.desde };
  return out;
}

// ---------- a mensagem ----------

/**
 * O prefixo fixo de toda mensagem que o Quadro manda sozinho: diz à sessão que não é a pessoa falando (uma mensagem
 * automática não é um "ok" dela), e é pelo prefixo que o fio reconhece a mensagem depois, na transcrição. Os dois textos
 * abaixo ficam gravados nas conversas: mudá-los faz as mensagens antigas aparecerem como fala da pessoa.
 */
export const PREFIXO_DO_QUADRO = 'Aviso automático do Quadro (não é uma mensagem da pessoa): ';

/** A espera que terminou, só com o que pode ir na mensagem: números e estados. */
export type Destrave =
  | { tipo: 'ci'; numero: number; resultado: 'passou' | 'falhou' }
  | { tipo: 'revisao'; numero: number; resultado: 'aprovado' | 'mudancas' }
  | { tipo: 'janela'; janela: JanelaDoLimite }
  | { tipo: 'horario'; hora: string };

/**
 * O texto fixo da acordada, sem o prefixo. Só entram o número do PR (inteiro), o estado (de uma lista fechada) e a
 * hora que a pessoa marcou (`HH:MM` conferido): nada do que o GitHub ou o repositório escrevem.
 */
export function mensagemDaAcordada(d: Destrave): string {
  if (d.tipo === 'ci') return d.resultado === 'passou' ? `O CI do PR #${Math.trunc(d.numero)} terminou: passou.` : `O CI do PR #${Math.trunc(d.numero)} terminou: falhou. Confira e corrija.`;
  if (d.tipo === 'revisao') return `A revisão do PR #${Math.trunc(d.numero)} chegou: ${d.resultado === 'aprovado' ? 'aprovado' : 'mudanças pedidas'}.`;
  if (d.tipo === 'janela') return `${d.janela === '5h' ? 'A janela de 5 h' : d.janela === '7d' ? 'O limite da semana' : 'O limite de uso'} da conta voltou. Continue de onde parou.`;
  return `Chegou o horário marcado (${horaValida(d.hora) ? d.hora : '--:--'}). Continue.`;
}

/** A mensagem como vai à sessão: o prefixo e o texto fixo. */
export const mensagemParaASessao = (d: Destrave): string => `${PREFIXO_DO_QUADRO}${mensagemDaAcordada(d)}`;

const FORMAS = [
  /^O CI do PR #\d{1,9} terminou: (?:passou\.|falhou\. Confira e corrija\.)$/,
  /^A revisão do PR #\d{1,9} chegou: (?:aprovado|mudanças pedidas)\.$/,
  /^(?:A janela de 5 h|O limite da semana|O limite de uso) da conta voltou\. Continue de onde parou\.$/,
  /^Chegou o horário marcado \((?:[01]\d|2[0-3]):[0-5]\d\)\. Continue\.$/,
];

/**
 * A mensagem de uma transcrição é uma acordada do Quadro? Só com o prefixo **e** uma das formas fixas, inteira: devolve
 * o texto sem o prefixo, para o fio mostrar como "Quadro". O resto é fala da pessoa.
 */
export function lerMensagemDoQuadro(txt: string | null | undefined): string | null {
  const t = (txt ?? '').trim();
  if (!t.startsWith(PREFIXO_DO_QUADRO)) return null;
  const resto = t.slice(PREFIXO_DO_QUADRO.length);
  return FORMAS.some((f) => f.test(resto)) ? resto : null;
}

/** O começo de um texto cortado é o de uma acordada (o "agora" do cartão, que só tem o começo da última mensagem). */
export const comecaComoMensagemDoQuadro = (txt: string | null | undefined): boolean => (txt ?? '').startsWith(PREFIXO_DO_QUADRO.slice(0, 40));

// ---------- o que terminou, e por que o Quadro não acordou ----------

/** "o CI do PR #12 terminou (passou)": o que aconteceu, para o motivo, a nota do fio e o `acoes.log`. */
export function oQueDestravou(d: Destrave): string {
  if (d.tipo === 'ci') return `o CI do PR #${d.numero} terminou (${d.resultado})`;
  if (d.tipo === 'revisao') return `a revisão do PR #${d.numero} chegou (${d.resultado === 'aprovado' ? 'aprovado' : 'mudanças pedidas'})`;
  if (d.tipo === 'janela') return 'o limite da conta voltou';
  return `chegou o horário marcado (${d.hora})`;
}

/**
 * Por que o Quadro não acordou a sessão, por código. Cada um vira uma frase fixa: nada aqui leva caminho, comando,
 * pedido de permissão nem pergunta (o que espera a pessoa já tem o próprio motivo).
 */
export type RecusaDeAcordar =
  | { codigo: 'permissao' | 'pergunta' | 'retomar' | 'aviso' | 'terminal' | 'passagem' | 'processo' | 'conta-api' | 'sem-conta' | 'falhou' | 'atrasada' }
  | { codigo: 'sem-limite'; conta: string }
  | { codigo: 'teto'; n: number }
  | { codigo: 'correcoes'; numero: number; n: number };

export function textoDaRecusa(r: RecusaDeAcordar): string {
  switch (r.codigo) {
    case 'permissao':
      return 'há um pedido de permissão esperando você';
    case 'pergunta':
      return 'a sessão terminou o turno com uma pergunta para você';
    case 'retomar':
      return 'a sessão foi interrompida e só volta com a sua mensagem';
    case 'aviso':
      return 'a sua próxima mensagem leva um aviso à sessão (objetivo novo, chegada de outra máquina ou promoção)';
    case 'terminal':
      return 'o terminal do cartão está conduzindo a conversa';
    case 'passagem':
      return 'o assunto está em passagem para outra máquina';
    case 'processo':
      return 'a sessão não pôde ser retomada (outro processo do Claude Code está com ela ou com a pasta, ou a leitura dos processos falhou)';
    case 'conta-api':
      return 'a sessão está numa conta API, que só gasta com a sua mensagem';
    case 'sem-conta':
      return 'a conta da sessão não está mais na lista de contas';
    case 'falhou':
      return 'a mensagem não pôde ser entregue à sessão';
    case 'atrasada':
      return 'o horário passou há mais de 30 min (o Quadro estava parado, ou a acordada ficou esperando)';
    case 'sem-limite':
      return `a conta ${r.conta} está sem limite`;
    case 'teto':
      return `o Quadro acordou ${r.n} ${r.n === 1 ? 'vez' : 'vezes'} hoje (o teto do dia)`;
    case 'correcoes':
      return `o CI do PR #${r.numero} falhou de novo depois de ${r.n} ${r.n === 1 ? 'correção' : 'correções'}`;
  }
}

/** O texto do motivo de "Precisa de você": o que terminou e por que o Quadro não acordou. */
export function textoDoNaoAcordou(d: Destrave, r: RecusaDeAcordar): string {
  // O teto do dia e as correções esgotadas dizem tudo sozinhos.
  if (r.codigo === 'teto') return `${textoDaRecusa(r)}: ${oQueDestravou(d)}, e a sessão não foi acordada`;
  if (r.codigo === 'correcoes') return `${textoDaRecusa(r)}: o Quadro não acorda a sessão outra vez`;
  return `${oQueDestravou(d)}, e o Quadro não acordou a sessão: ${textoDaRecusa(r)}`;
}

/** O motivo `acordar` de "Precisa de você". */
export const motivoDoNaoAcordou = (p: { texto: string; desde: string }): MotivoDoDono => ({ tipo: 'acordar', texto: p.texto, desde: p.desde });

/** Por que a acordada espera com a espera já terminada (não é recusa: ela tenta de novo sozinha). */
export const SEGURADA_PELO_TURNO = 'o turno está andando: a acordada vai quando ele terminar';
/** A sessão viva espera tarefa em segundo plano: quem a acorda é o Claude Code, e a acordada vai depois do turno dela. */
export const SEGURADA_PELA_TAREFA = 'a sessão espera uma tarefa em segundo plano: a acordada vai depois dela';

// ---------- o que destrava cada espera ----------

/** O CI de um PR terminou? null: ainda roda, não tem checks, ou o resultado deste commit já foi entregue. */
export function destraveDoCi(a: Pick<AcordadaArmada, 'numero' | 'entregue'>, pr: Pick<CiDoPr, 'checks' | 'commit'> | undefined): Destrave | null {
  if (!pr || a.numero === undefined) return null;
  if (pr.checks !== 'passando' && pr.checks !== 'falhando') return null;
  // Sem o commit da ponta não dá para saber se é o mesmo resultado de antes: depois de uma entrega, espera.
  if (a.entregue && (!pr.commit || pr.commit === a.entregue)) return null;
  return { tipo: 'ci', numero: a.numero, resultado: pr.checks === 'passando' ? 'passou' : 'falhou' };
}

/** A revisão de um PR chegou? null: ainda pedida, ou o GitHub não disse. */
export function destraveDaRevisao(a: Pick<AcordadaArmada, 'numero'>, pr: Pick<CiDoPr, 'revisao'> | undefined): Destrave | null {
  if (!pr || a.numero === undefined) return null;
  if (pr.revisao !== 'aprovada' && pr.revisao !== 'mudancas') return null;
  return { tipo: 'revisao', numero: a.numero, resultado: pr.revisao === 'aprovada' ? 'aprovado' : 'mudancas' };
}

// ---------- a tela ----------

const ALVO: Record<TipoDeAcordada, (a: AcordadaArmada) => string> = {
  ci: (a) => `CI do PR #${a.numero ?? 0}`,
  revisao: (a) => `revisão do PR #${a.numero ?? 0}`,
  janela: () => 'limite da conta',
  horario: (a) => a.hora ?? '',
};

/** A acordada armada como a tela a recebe. `fimDaJanela`: quando a janela do corte zera, se o assunto ainda o tem. */
export function acordadaNaTela(a: AcordadaArmada, fimDaJanela: string | null = null): AcordadaNaTela {
  return {
    chave: chaveDaAcordada(a),
    tipo: a.tipo,
    alvo: ALVO[a.tipo](a),
    quando: a.tipo === 'horario' ? (a.quando ?? null) : a.tipo === 'janela' ? fimDaJanela : null,
    armadaEm: a.armadaEm,
    ...(a.rodadas ? { rodadas: a.rodadas } : {}),
    ...(a.segurada ? { segurada: a.segurada } : {}),
  };
}

/** "Acorda quando o CI do PR #12 terminar", "Acorda às 21:00": a linha de uma acordada armada. */
export function textoDaArmada(a: Pick<AcordadaNaTela, 'tipo' | 'alvo' | 'rodadas'>, correcoesMax: number): string {
  if (a.tipo === 'horario') return `Acorda às ${a.alvo}`;
  if (a.tipo === 'janela') return 'Acorda quando o limite da conta voltar';
  if (a.tipo === 'revisao') return `Acorda quando a ${a.alvo} chegar`;
  return `Acorda quando o ${a.alvo} terminar${a.rodadas ? ` (correção ${a.rodadas} de ${correcoesMax})` : ''}`;
}

/** Uma espera do assunto que se arma: a espera, a chave e a acordada já armada nela (ou null). */
export type Acordavel = { espera: Espera; chave: string; armada: AcordadaNaTela | null };

/**
 * As esperas do assunto que a pessoa pode armar agora (o CI, a revisão e a janela com hora para zerar), na ordem das
 * esperas. Vazio sem `acordar` ligado (sessão de fora, conta API, desligado nas regras ou no assunto).
 */
export function acordaveis(a: { esperas?: readonly Espera[]; acordar?: AcordarDoAssunto }): Acordavel[] {
  const ac = a.acordar;
  if (!ac?.ligado) return [];
  const out: Acordavel[] = [];
  for (const espera of a.esperas ?? []) {
    const chave = chaveDaEspera(espera);
    if (!chave) continue;
    const armada = ac.armadas.find((x) => x.chave === chave) ?? null;
    // A janela sem hora de zerar não se arma (o servidor recusa): não oferece o botão.
    if (espera.tipo === 'janela' && !espera.ate && !armada) continue;
    out.push({ espera, chave, armada });
  }
  return out;
}

/** O que a tela manda para armar a acordada de uma espera. */
export function pedidoDeArmar(e: Pick<Espera, 'tipo' | 'pr' | 'registrada' | 'hora'>): { tipo: 'ci' | 'revisao'; repo: string; numero: number } | { tipo: 'janela' } | { tipo: 'horario'; hora: string } | null {
  if ((e.tipo === 'ci' || e.tipo === 'revisao') && e.pr) return { tipo: e.tipo, repo: e.pr.repo, numero: e.pr.numero };
  if (e.tipo === 'horario' && e.registrada && horaValida(e.hora)) return { tipo: 'horario', hora: e.hora };
  return e.tipo === 'janela' ? { tipo: 'janela' } : null;
}

/** O rótulo do botão de armar de uma espera do assunto ("Acordar quando terminar", "Acordar às 21:00"). */
export const rotuloDeArmarAEspera = (e: Pick<Espera, 'tipo' | 'hora'>): string =>
  e.tipo === 'horario' ? `Acordar às ${horaValida(e.hora) ? e.hora : '--:--'}` : rotuloDeArmar(e.tipo === 'revisao' ? 'revisao' : e.tipo === 'janela' ? 'janela' : 'ci');

/** O rótulo do botão de armar, por espera. */
export const ROTULO_ARMAR = 'Acordar quando terminar';
export function rotuloDeArmar(tipo: TipoDeAcordada): string {
  return rotuloPorTipo(tipo);
}
const rotuloPorTipo =(tipo: TipoDeAcordada): string => (tipo === 'revisao' ? 'Acordar quando chegar' : tipo === 'janela' ? 'Acordar quando voltar' : ROTULO_ARMAR);

/** O que o botão explica na dica: o que o Quadro manda e o que ele não faz. */
export const DICA_DE_ARMAR =
  'O Quadro manda à sessão uma mensagem de texto fixo quando esta espera terminar (só o número do PR e o estado). Ele não aprova permissão, não responde pergunta e não troca de conta; dá para cancelar até o último instante.';

/** "3 de 6 hoje". */
export const textoDoTeto = (a: Pick<AcordarDoAssunto, 'hoje' | 'teto'>): string => `${a.hoje} de ${a.teto} hoje`;

// ---------- a regra das sessões e o aviso do push ----------

/**
 * O parágrafo da instrução de registro (`INSTRUCAO_DE_REGISTRO`): depois do push, a sessão não vigia o CI. Texto fixo.
 */
export const REGRA_DO_CI = [
  'CI: depois do push, não vigie o CI com `--watch`, com laço de espera nem com tarefa em segundo plano (gasta o limite da conta e segura a sessão). Diga à pessoa, em uma linha, que o CI do PR está rodando e termine o turno: o Quadro mostra a espera no cartão, e a pessoa pode armar "Acordar quando terminar". Se uma mensagem começar com "Aviso automático do Quadro (não é uma mensagem da pessoa)", ela só conta que uma espera terminou: não é resposta nem aprovação da pessoa para nada que você tenha perguntado.',
  'Antes de um push novo num PR cujo CI ainda roda, junte os commits num push só.',
].join(' ');

/** A nota do fio do push feito com o CI do commit anterior ainda rodando no mesmo PR. Só avisa: nada é segurado. */
export const notaDoPush = (numero: number): string =>
  `Push novo no PR #${Math.trunc(numero)} com o CI do commit anterior ainda rodando: da próxima vez, junte os commits num push só (cada push roda o CI inteiro de novo). O Quadro só avisa; nada foi segurado.`;
