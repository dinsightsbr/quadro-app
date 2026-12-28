// As conversas em andamento: a lista que a faixa embaixo do topo e a seção "Em andamento" da barra lateral mostram, sem
// React. Sai do quadro que a tela já tem (o estado do cartão, `precisa`, `segundoPlano`): nenhuma rota nova.
// - `pede`: precisa da pessoa (pergunta, decisão, aprovação, retomar), em âmbar, na frente;
// - `trabalha`: o turno está vivo; `fundo`: o turno espera tarefa em segundo plano;
// - `novo`: a sessão do Quadro terminou há pouco e a pessoa ainda não a abriu.
// O "novo" é só deste navegador (`localStorage`: a data da última atividade que a pessoa viu em cada assunto). Só os
// ids e as datas ficam guardados, nunca o título nem o texto.

import { acabaSozinha, esperaQueAcabaSozinha, esperasDeFora, marcaDaEspera } from '../../../compartilhado/esperas.ts';
import { ehPerguntaRegistrada } from '../../../compartilhado/precisa.ts';
import { haQuantoTempo } from '../../../compartilhado/segundoPlano.ts';
import type { Assunto } from '../../../compartilhado/tipos.ts';
import { rotuloDoAssunto, soEsperaATarefa } from '../comum/formatos.ts';
import { textoDoCartao } from '../quadro/cartao.ts';

/**
 * `espera`: a conversa parada que só espera algo de fora que acaba sozinho (o CI de um PR dela, a janela da conta). Em
 * azul neutro, depois de quem trabalha; quando a espera acaba, vira "novo" se a pessoa ainda não a abriu. A que só
 * espera revisão não entra: ficaria na faixa por dias.
 */
export type SinalDoAndamento = 'pede' | 'trabalha' | 'fundo' | 'espera' | 'novo';

export type ItemDoAndamento = {
  /** O id do assunto no quadro juntado (`<máquina>:<id>` nas pareadas). */
  id: string;
  sinal: SinalDoAndamento;
  /** O título como o cartão o mostra (`textoDoCartao`). */
  titulo: string;
  /** O título inteiro, para a dica. */
  tituloInteiro: string;
  /** O sinal em uma ou duas palavras: "pergunta", "decisão", "aprovação", "retomar", "trabalhando", "2º plano", "novo". */
  marca: string;
  /** O estado por extenso. */
  estado: string;
  /** Desde quando (ISO): a espera pela pessoa, a última atividade, a tarefa em segundo plano ou o fim do turno. */
  desde: string | null;
  contaId: string;
  maquina: string;
};

/** "Há pouco": quanto tempo depois de terminar a conversa ainda aparece como nova. */
export const JANELA_DO_NOVO_MS = 12 * 60 * 60_000;

// ---------- os vistos ----------

/**
 * `base`: a primeira vez da pessoa neste navegador (o que terminou antes não é novo). `ids`: a última atividade vista
 * de cada assunto.
 */
export type Vistos = { base: string; ids: Record<string, string> };

export const CHAVE_VISTOS = 'quadro-andamento-vistos';

type Guardado = Pick<Storage, 'getItem' | 'setItem'>;

function armazem(): Guardado | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    // armazenamento bloqueado: vale só enquanto a página não recarrega
    return null;
  }
}

const tempo = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : Number.NaN);

/** Os vistos guardados; na primeira vez (ou com o guardado estragado), a base é agora e fica gravada. */
export function lerVistos(onde: Guardado | null = armazem(), agora = Date.now()): Vistos {
  try {
    const lido = JSON.parse(onde?.getItem(CHAVE_VISTOS) ?? 'null') as { base?: unknown; ids?: unknown } | null;
    if (lido && typeof lido.base === 'string' && Number.isFinite(tempo(lido.base)) && lido.ids && typeof lido.ids === 'object' && !Array.isArray(lido.ids)) {
      const ids: Record<string, string> = {};
      for (const [id, em] of Object.entries(lido.ids)) if (typeof em === 'string' && Number.isFinite(tempo(em))) ids[id] = em;
      return { base: lido.base, ids };
    }
  } catch {
    // guardado ilegível: começa de novo
  }
  const novo: Vistos = { base: new Date(agora).toISOString(), ids: {} };
  guardarVistos(novo, onde, agora);
  return novo;
}

/** Grava os vistos sem o que já saiu da janela: uma marca mais velha que ela não muda mais nada. */
export function guardarVistos(v: Vistos, onde: Guardado | null = armazem(), agora = Date.now()): void {
  const ids: Record<string, string> = {};
  for (const [id, em] of Object.entries(v.ids)) if (agora - tempo(em) < JANELA_DO_NOVO_MS) ids[id] = em;
  try {
    onde?.setItem(CHAVE_VISTOS, JSON.stringify({ base: v.base, ids }));
  } catch {
    // sem espaço ou bloqueado: só não lembra
  }
}

/**
 * A pessoa abriu o assunto com a última atividade em `ultimaData`. O mesmo objeto quando nada muda (a data só anda para
 * a frente).
 */
export function marcarVisto(v: Vistos, id: string, ultimaData: string): Vistos {
  const antes = v.ids[id];
  if (antes !== undefined && !(tempo(ultimaData) > tempo(antes))) return v;
  if (!Number.isFinite(tempo(ultimaData))) return v;
  return { base: v.base, ids: { ...v.ids, [id]: ultimaData } };
}

// ---------- quem entra ----------

type DoAssunto = Pick<Assunto, 'id' | 'titulo' | 'objetivo' | 'pai' | 'estado' | 'aprovacoes' | 'precisa' | 'segundoPlano' | 'quadro' | 'origem' | 'foraDoAr' | 'primeiraData' | 'ultimaData' | 'contaId' | 'maquina' | 'esperas'>;

/**
 * O motivo de quem precisa da pessoa em uma palavra. A ordem é a do que trava mais: a aprovação (o turno está parado no
 * meio), a decisão registrada, a pergunta, o terminal de fora e a sessão a retomar. Com mais de um tipo, o primeiro e
 * "+N".
 */
export function motivoCurto(a: Pick<Assunto, 'aprovacoes' | 'precisa'>): string {
  const m = a.precisa ?? [];
  const partes: string[] = [];
  const permissoes = m.filter((x) => x.tipo === 'permissao');
  if (a.aprovacoes > 0) partes.push(a.aprovacoes === 1 ? 'aprovação' : `${a.aprovacoes} aprovações`);
  else if (permissoes.some((x) => x.texto.startsWith('aprovar'))) partes.push('aprovação');
  const decisoes = m.filter(ehPerguntaRegistrada).length;
  if (decisoes) partes.push(decisoes === 1 ? 'decisão' : `${decisoes} decisões`);
  const perguntas = m.filter((x) => x.tipo === 'pergunta').length - decisoes;
  if (perguntas) partes.push(perguntas === 1 ? 'pergunta' : `${perguntas} perguntas`);
  // A sessão de fora do Quadro parada há mais de 1 h: quem responde é a pessoa, no terminal dela.
  if (a.aprovacoes === 0 && permissoes.some((x) => !x.texto.startsWith('aprovar'))) partes.push('terminal');
  if (m.some((x) => x.tipo === 'retomar')) partes.push('retomar');
  // O turno cortado pelo limite da conta.
  if (m.some((x) => x.tipo === 'limite')) partes.push('limite');
  // A espera armada terminou e o Quadro não acordou a sessão.
  if (m.some((x) => x.tipo === 'acordar')) partes.push('não acordou');
  if (!partes.length) return 'você';
  return partes.length === 1 ? partes[0]! : `${partes[0]} +${partes.length - 1}`;
}

function ehNovo(a: DoAssunto, vistos: Vistos, agora: number, aberto: string | null): boolean {
  // Só a sessão do Quadro: a de fora (terminal, app) responde onde a pessoa conversa, e o Quadro não sabe se ela leu.
  if (!a.quadro || a.id === aberto) return false;
  if (a.estado !== 'aguardando-mensagem' && a.estado !== 'parada') return false;
  const fim = tempo(a.ultimaData);
  if (!Number.isFinite(fim) || agora - fim >= JANELA_DO_NOVO_MS) return false;
  return fim > tempo(vistos.ids[a.id] ?? vistos.base);
}

const minusculaNoComeco = (t: string): string => (t ? `${t[0]!.toLocaleLowerCase('pt-BR')}${t.slice(1)}` : t);

/** null: o assunto não está em andamento. */
function sinalDe(a: DoAssunto, vistos: Vistos, agora: number, aberto: string | null): SinalDoAndamento | null {
  // A máquina fora do ar só tem o último estado conhecido, e a sessão headless não é conversa.
  if (a.foraDoAr || a.origem === 'headless') return null;
  // A espera por tarefa em segundo plano vem antes, como no cartão (`rotuloDoAssunto`); com a pergunta registrada, o
  // assunto pede a pessoa mesmo com a tarefa viva.
  if (soEsperaATarefa(a)) return 'fundo';
  if (a.estado === 'esperando' || a.aprovacoes > 0) return 'pede';
  if (a.estado === 'trabalhando') return 'trabalha';
  // Parada, esperando algo de fora que acaba sozinho: diz o que espera, e não "novo".
  if (esperaQueAcabaSozinha(a)) return 'espera';
  return ehNovo(a, vistos, agora, aberto) ? 'novo' : null;
}

const ORDEM: Record<SinalDoAndamento, number> = { pede: 0, trabalha: 1, fundo: 1, espera: 2, novo: 3 };

/**
 * As conversas em andamento, na ordem da faixa. Dentro de cada grupo a ordem não muda a cada mensagem: quem precisa da
 * pessoa pelo tempo de espera (o mais antigo na frente), quem trabalha pela idade da conversa, e os novos pelo fim do
 * turno (o mais recente na frente).
 */
export function montarAndamento(assuntos: readonly DoAssunto[], o: { vistos: Vistos; agora: number; aberto: string | null }): ItemDoAndamento[] {
  const itens: (ItemDoAndamento & { chave: number })[] = [];
  for (const a of assuntos) {
    const sinal = sinalDe(a, o.vistos, o.agora, o.aberto);
    if (!sinal) continue;
    const texto = textoDoCartao(a, a.pai !== null);
    const rotulo = rotuloDoAssunto(a);
    const esperaDesde = (a.precisa ?? []).map((m) => m.desde).filter((d): d is string => Number.isFinite(tempo(d))).sort()[0] ?? a.ultimaData;
    const fora = sinal === 'espera' ? esperasDeFora(a).filter(acabaSozinha) : [];
    const desde = sinal === 'pede' ? esperaDesde : sinal === 'fundo' ? a.segundoPlano!.desde : sinal === 'espera' ? (fora[0]!.desde ?? a.ultimaData) : a.ultimaData;
    const chave = sinal === 'novo' ? -(tempo(desde) || 0) : sinal === 'pede' || sinal === 'espera' ? tempo(desde) || 0 : tempo(a.primeiraData) || 0;
    itens.push({
      id: a.id,
      sinal,
      titulo: texto.principal,
      tituloInteiro: texto.dica,
      marca: sinal === 'pede' ? motivoCurto(a) : sinal === 'trabalha' ? 'trabalhando' : sinal === 'fundo' ? '2º plano' : sinal === 'espera' ? `${marcaDaEspera(fora[0]!)}${fora.length > 1 ? ` +${fora.length - 1}` : ''}` : 'novo',
      estado: sinal === 'novo' ? `Terminou, e você ainda não abriu (${minusculaNoComeco(rotulo.texto)})` : rotulo.texto,
      desde,
      contaId: a.contaId,
      maquina: a.maquina,
      chave,
    });
  }
  itens.sort((x, y) => ORDEM[x.sinal] - ORDEM[y.sinal] || x.chave - y.chave || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return itens.map(({ chave: _chave, ...i }) => i);
}

// ---------- o que cada item diz ----------

function estadoComTempo(i: ItemDoAndamento, agora: number): string {
  const ha = i.desde ? haQuantoTempo(i.desde, agora) : '';
  if (!ha) return i.estado;
  return i.sinal === 'trabalha' ? `${i.estado}, última atividade ${ha}` : `${i.estado}, ${ha}`;
}

const contaEMaquina = (i: ItemDoAndamento, conta: string | null): string => (conta ? `Conta ${conta} · ${i.maquina}` : i.maquina);

/** A dica da ficha, em três linhas: o título inteiro, o estado por extenso com há quanto tempo, e a conta e a máquina. */
export function dicaDoItem(i: ItemDoAndamento, agora: number, conta: string | null): string {
  return `${i.tituloInteiro}\n${estadoComTempo(i, agora)}\n${contaEMaquina(i, conta)}`;
}

/** O que o leitor de tela ouve na ficha. */
export function rotuloDoItem(i: ItemDoAndamento, agora: number, conta: string | null): string {
  return `${i.tituloInteiro}: ${estadoComTempo(i, agora)}. ${contaEMaquina(i, conta)}`;
}

/** O título de cada grupo na lista inteira (o "+N"). */
export const GRUPOS_DO_ANDAMENTO: { sinais: SinalDoAndamento[]; nome: string }[] = [
  { sinais: ['pede'], nome: 'Precisam de você' },
  { sinais: ['trabalha', 'fundo'], nome: 'Trabalhando' },
  { sinais: ['espera'], nome: 'Esperando algo de fora' },
  { sinais: ['novo'], nome: 'Terminaram, e você ainda não abriu' },
];

/** Quantas fichas não estão inteiras à vista na faixa (o "+N"). Meio pixel de arredondamento não conta. */
export function contarForaDaVista(fichas: readonly { esq: number; dir: number }[], janela: { esq: number; dir: number }): number {
  return fichas.filter((f) => f.esq < janela.esq - 0.5 || f.dir > janela.dir + 0.5).length;
}
