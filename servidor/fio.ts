// Fio da conversa de um assunto, só para leitura: pedidos, respostas do Claude, ações resumidas,
// notas e compactações. Raciocínio, resultados de ferramenta, anexos e metadados não entram. Do resultado de uma
// ferramenta de tarefa (`TaskCreate`, `TaskList`) sai só o id da tarefa criada ou a lista, para a ação que o pediu.

import fs from 'node:fs/promises';
import { loteNaCabeca, separarAnexos } from '../compartilhado/anexos.ts';
import type { EventoFio } from '../compartilhado/tipos.ts';
import { registrosDoTexto, type RegistrosDaMensagem } from '../compartilhado/abasDaConversa.ts';
import { completarTarefa, dadosDoResultado, extrasDaAcao, respostasDaPergunta, textoDoResultado, type ExtrasDaAcao } from './extrasDaAcao.ts';
import { varrerLinhas, type Linha } from './linhas.ts';
import { ehSoComando, limparTextoUsuario, resumirAcao } from './texto.ts';
import { classificarUsuario, textoDoUsuario } from './transcricao.ts';

/** Texto de mensagem acima disto é cortado (a interface avisa). */
export const MAX_TEXTO_FIO = 6000;
const JANELA_INICIAL = 1024 * 1024;

const PREFIXO_TIPO = /^\{"type":"([A-Za-z_-]+)"/;
const TIPOS_DO_FIO = new Set(['user', 'assistant', 'system']);

type Reg = Record<string, unknown>;
type Corpo =
  | { k: 'u'; txt: string; origem: 'humano' | 'sdk' | 'terminal'; cortado: boolean; lote?: string }
  | { k: 'a'; txt: string; cortado: boolean; registros?: RegistrosDaMensagem }
  | ({ k: 't'; txt: string; ferramenta: string; uso?: string } & ExtrasDaAcao)
  | { k: 'n'; txt: string }
  | { k: 'c'; txt: string };

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const obj = (v: unknown): Reg | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Reg) : null);

function cortar(txt: string, max = MAX_TEXTO_FIO): { txt: string; cortado: boolean } {
  return txt.length > max ? { txt: txt.slice(0, max), cortado: true } : { txt, cortado: false };
}

/** Os registros da mensagem (decisões e artefatos), lidos do texto inteiro: o corte do fio não os perde. */
export function registrosDe(txt: string): { registros?: RegistrosDaMensagem } {
  const registros = registrosDoTexto(txt);
  return registros ? { registros } : {};
}

/** Mensagem do Claude, no fio lido e ao vivo. */
export function cortarMensagem(txt: string): { txt: string; cortado: boolean } {
  return cortar(txt, MAX_TEXTO_FIO);
}

/** Linha `user` que não é pedido de ninguém: vira uma nota curta, sem o conteúdo interno. */
function nota(o: Reg): string | null {
  const marca = `${str(obj(o.origin)?.kind) ?? ''} ${str(o.turnOrigin) ?? ''}`.replaceAll('_', '-');
  if (marca.includes('task-notification')) return 'Aviso de tarefa em segundo plano';
  if (marca.includes('peer')) return 'Mensagem de outra sessão';
  if (marca.includes('scheduled')) return 'Tarefa agendada';
  return null;
}

function doUsuario(o: Reg): Corpo[] {
  const classe = classificarUsuario(o);
  if (classe === 'sintetico') {
    const txt = nota(o);
    return txt ? [{ k: 'n', txt }] : [];
  }
  if (classe !== 'humano' && classe !== 'sdk' && classe !== 'terminal') return [];
  // A mensagem com anexos começa pelo bloco dos caminhos: ele sai do texto, e fica a marca do lote, que o `fio` do
  // app.ts troca pelas fichas. Só anexos, sem texto, também é uma mensagem da pessoa.
  const { lote, texto: bruto } = separarAnexos(textoDoUsuario(o));
  if (lote) return [{ k: 'u', origem: classe, ...cortar(limparTextoUsuario(bruto)), lote }];
  if (ehSoComando(bruto)) return [];
  const limpo = limparTextoUsuario(bruto);
  return limpo ? [{ k: 'u', origem: classe, ...cortar(limpo) }] : [];
}

function doAssistente(o: Reg): Corpo[] {
  const conteudo = obj(o.message)?.content;
  if (!Array.isArray(conteudo)) return [];
  const corpos: Corpo[] = [];
  for (const bruto of conteudo) {
    const b = obj(bruto);
    if (!b) continue;
    if (b.type === 'text') {
      const t = str(b.text)?.trim();
      if (t) corpos.push({ k: 'a', ...cortarMensagem(t), ...registrosDe(t) });
    } else if (b.type === 'tool_use') {
      const nome = str(b.name) ?? 'Ferramenta';
      const extras = extrasDaAcao(nome, b.input);
      // O resultado interessa a três ações: a de tarefa (o id), a pergunta (a resposta) e a que grava (se falhou).
      const uso = extras.tarefa || extras.pergunta || extras.gravou ? str(b.id) : null;
      corpos.push({ k: 't', txt: resumirAcao(nome, b.input), ferramenta: nome, ...extras, ...(uso ? { uso } : {}) });
    }
  }
  return corpos;
}

/** Linha grande demais para decodificar: classifica pela cabeça e pela cauda, como o resumo da sessão. */
function daLinhaGigante(l: Linha): { corpos: Corpo[]; em: string | null } {
  const cabeca = l.cabeca();
  const cauda = l.cauda();
  const datas = [...cauda.matchAll(/"timestamp":"([^"\\]+)"/g)];
  const em = datas.length ? datas[datas.length - 1]![1]! : null;
  const nada = { corpos: [], em };
  if (cabeca.includes('"isSidechain":true')) return nada;
  if (!cabeca.includes('"type":"user"')) {
    if (!cauda.includes('"type":"assistant"')) return nada;
    return { corpos: [{ k: 't', txt: 'Ação com conteúdo longo', ferramenta: '' }], em };
  }
  if (cabeca.includes('"tool_use_id"') || cabeca.includes('"type":"tool_result"')) return nada;
  if (cauda.includes('"isMeta":true') || cauda.includes('"isCompactSummary":true')) return nada;
  let origem: 'humano' | 'sdk' | 'terminal';
  if (cauda.includes('"turnOrigin":"human"') || cauda.includes('"origin":{"kind":"human"')) origem = 'humano';
  else if (cauda.includes('"origin":{"kind":')) return nada;
  else if (cauda.includes('"turnOrigin":"sdk"')) origem = 'sdk';
  else if (cauda.includes('"turnOrigin":')) return nada;
  else origem = cauda.includes('"promptSource":"sdk"') ? 'sdk' : 'terminal';
  // A mensagem com imagem ou PDF dentro é uma linha grande: a marca dos anexos está no começo do texto, que é o
  // primeiro bloco do conteúdo, e o `fio` do app.ts traz o texto e as fichas pelo lote.
  const lote = loteNaCabeca(cabeca);
  return { corpos: [{ k: 'u', txt: 'Mensagem longa (o conteúdo não é carregado no quadro)', origem, cortado: true, ...(lote ? { lote } : {}) }], em };
}

/** Um resultado de ferramenta da linha, ainda bruto: só é lido se a ação dele mexeu na lista de tarefas. */
type Resultado = { id: string; erro: boolean; conteudo: unknown; estruturado: unknown };

function resultadosDe(o: Reg): Resultado[] {
  const conteudo = obj(o.message)?.content;
  if (!Array.isArray(conteudo)) return [];
  const blocos = conteudo.flatMap((b): Reg[] => {
    const x = obj(b);
    return x && x.type === 'tool_result' && str(x.tool_use_id) ? [x] : [];
  });
  // O `toolUseResult` é da linha: só vale quando ela traz um resultado só.
  return blocos.map((b) => ({ id: str(b.tool_use_id)!, erro: b.is_error === true, conteudo: b.content, estruturado: blocos.length === 1 ? o.toolUseResult : undefined }));
}

type Lida = { eventos: EventoFio[]; usos: [EventoFio, string][]; resultados: Resultado[] };
const NADA: Lida = { eventos: [], usos: [], resultados: [] };

function lerLinha(l: Linha): Lida {
  const m = PREFIXO_TIPO.exec(l.prefixo);
  if (m && !TIPOS_DO_FIO.has(m[1]!)) return NADA;
  if (!m && l.prefixo.includes('"attachment":')) return NADA;
  let corpos: Corpo[] = [];
  let resultados: Resultado[] = [];
  let em: string | null = null;
  const txt = l.texto();
  if (txt === null) {
    ({ corpos, em } = daLinhaGigante(l));
  } else {
    let o: Reg | null;
    try {
      o = obj(JSON.parse(txt));
    } catch {
      return NADA;
    }
    if (!o || o.isSidechain === true) return NADA;
    em = str(o.timestamp);
    if (o.type === 'user') {
      corpos = doUsuario(o);
      resultados = resultadosDe(o);
    } else if (o.type === 'assistant') corpos = doAssistente(o);
    else if (o.type === 'system' && o.subtype === 'compact_boundary') corpos = [{ k: 'c', txt: 'Conversa compactada' }];
  }
  const usos: [EventoFio, string][] = [];
  const eventos = corpos.map((c, i): EventoFio => {
    const { uso, ...corpo } = c as Corpo & { uso?: string };
    const e = { ...corpo, id: `${l.inicio}:${i}`, pos: l.inicio, em } as EventoFio;
    if (uso) usos.push([e, uso]);
    return e;
  });
  return { eventos, usos, resultados };
}

/**
 * Lê as linhas em ordem e devolve os eventos do fio de cada uma (nenhum, na maioria). Guarda as ações de tarefa
 * até o resultado delas: o `TaskCreate` ganha o id que o resultado deu, o `TaskList` a lista, e a ação que falhou
 * perde a mudança (ela não aconteceu).
 */
export function leitorDoFio(): ((l: Linha) => EventoFio[]) & { esperando: (e: EventoFio) => boolean } {
  const esperando = new Map<string, EventoFio>();
  const ler = (l: Linha): EventoFio[] => {
    const lida = lerLinha(l);
    for (const [e, uso] of lida.usos) esperando.set(uso, e);
    for (const r of lida.resultados) {
      const e = esperando.get(r.id);
      if (!e) continue;
      esperando.delete(r.id);
      if (e.k !== 't') continue;
      // A gravação que falhou (ou que a pessoa negou) não aconteceu: não é artefato.
      if (r.erro) delete e.gravou;
      if (e.pergunta && !r.erro) {
        const respostas = respostasDaPergunta(r.estruturado);
        if (respostas) e.respostas = respostas;
      }
      if (!e.tarefa) continue;
      if (r.erro) delete e.tarefa;
      else e.tarefa = completarTarefa(e.tarefa, dadosDoResultado(r.estruturado, textoDoResultado(r.conteudo)));
    }
    return lida.eventos;
  };
  /** O evento ainda espera o resultado da ação dele (as abas da conversa só o leem depois). */
  const aindaEspera = (e: EventoFio): boolean => [...esperando.values()].includes(e);
  return Object.assign(ler, { esperando: aindaEspera });
}

async function comecaEmLinha(arquivo: string, pos: number): Promise<boolean> {
  if (pos <= 0) return true;
  const fh = await fs.open(arquivo, 'r');
  try {
    const b = Buffer.alloc(1);
    const { bytesRead } = await fh.read(b, 0, 1, pos - 1);
    return bytesRead === 1 && b[0] === 10;
  } finally {
    await fh.close();
  }
}

/** O que o Claude fez: texto, ação ou pedido de permissão. É o que conta como novidade depois da mensagem da pessoa. */
export const ehDoClaude = (e: EventoFio): boolean => e.k === 'a' || e.k === 't' || e.k === 'p';

/** Quantos eventos do Claude há numa lista, e quantos deles são mensagens (texto). */
export function contarDoClaude(eventos: EventoFio[]): { depois: number; mensagens: number } {
  let depois = 0;
  let mensagens = 0;
  for (const e of eventos) {
    if (!ehDoClaude(e)) continue;
    depois += 1;
    if (e.k === 'a') mensagens += 1;
  }
  return { depois, mensagens };
}

/** Até quantos eventos do fim a âncora pode estar: além disso a página seria grande demais, e o fio abre no fim. */
export const MAX_ATE_A_ANCORA = 1500;

export type PaginaFio = {
  eventos: EventoFio[];
  haAnteriores: boolean;
  proximoAntes: number | null;
  /**
   * Só com `ancora` no pedido: o evento que ela aceitou por último (a última mensagem da pessoa), que é onde a página
   * passa a começar quando ele ficou para trás do limite, com o que o Claude fez depois dele. null: não há, ou está
   * longe demais; aí `lidos`, `depois` e `mensagens` contam o que foi lido (quem procura no capítulo anterior desconta).
   */
  ancora?: { id: string; depois: number; mensagens: number } | null;
  lidos?: number;
  depois?: number;
  mensagens?: number;
};

/**
 * Lê os últimos `limite` eventos de uma faixa da transcrição (ou os que vêm antes de `antes`).
 * Anda do fim para o começo em janelas que dobram, para não ler um capítulo de centenas de MB
 * só para mostrar as últimas mensagens. O corte nunca separa os eventos de uma mesma linha.
 * Com `ancora` (o fio abre na última mensagem da pessoa), a página cresce até o último evento que ela aceita, se ele
 * estiver a no máximo `maxAncora` eventos do fim; com `antes`, a âncora não vale.
 */
export async function lerFio(
  arquivo: string,
  faixa: { inicio: number; fim: number },
  o: { limite: number; antes?: number; janela?: number; ancora?: (e: EventoFio) => boolean; maxAncora?: number },
): Promise<PaginaFio> {
  const fim = Math.max(faixa.inicio, Math.min(o.antes ?? faixa.fim, faixa.fim));
  const limite = Math.max(1, o.limite);
  const ancora = o.antes === undefined ? o.ancora : undefined;
  const maxAncora = Math.max(1, o.maxAncora ?? MAX_ATE_A_ANCORA);
  let janela = Math.max(1, o.janela ?? JANELA_INICIAL);
  for (;;) {
    const inicio = Math.max(faixa.inicio, fim - janela);
    // Janela que começa no meio de uma linha: o primeiro pedaço não é uma linha inteira e é descartado.
    const descartarPrimeira = inicio > faixa.inicio && !(await comecaEmLinha(arquivo, inicio));
    const eventos: EventoFio[] = [];
    const ler = leitorDoFio();
    await varrerLinhas(arquivo, { inicio, fim }, (l) => {
      if (descartarPrimeira && l.inicio === inicio) return;
      eventos.push(...ler(l));
    });
    const onde = ancora ? eventos.findLastIndex(ancora) : -1;
    // A âncora ainda não apareceu e ainda cabe procurar: a janela cresce, como quando faltam eventos para o limite.
    const procurando = ancora !== undefined && onde < 0 && eventos.length < maxAncora;
    if ((eventos.length < limite || procurando) && inicio > faixa.inicio) {
      janela *= 2;
      continue;
    }
    let corte = Math.max(0, eventos.length - limite);
    const naAncora = onde >= 0 && eventos.length - onde <= maxAncora;
    if (naAncora) corte = Math.min(corte, onde);
    while (corte > 0 && eventos[corte - 1]!.pos === eventos[corte]!.pos) corte -= 1;
    const pagina = eventos.slice(corte);
    const haAnteriores = pagina.length > 0 && (corte > 0 || inicio > faixa.inicio);
    const base = { eventos: pagina, haAnteriores, proximoAntes: haAnteriores ? pagina[0]!.pos : null };
    if (!ancora) return base;
    if (naAncora) return { ...base, ancora: { id: eventos[onde]!.id, ...contarDoClaude(eventos.slice(onde + 1)) } };
    return { ...base, ancora: null, lidos: eventos.length, ...contarDoClaude(eventos) };
  }
}

/**
 * Como `lerFio`, mas só com o que é anterior a `desde`. Numa sessão viva do Quadro, o que veio depois
 * está no fio ao vivo (em memória); ler os dois lados da transcrição repetiria os eventos.
 */
export async function lerHistoria(
  arquivo: string,
  faixa: { inicio: number; fim: number },
  o: { limite: number; antes?: number; desde: string; ancora?: (e: EventoFio) => boolean; maxAncora?: number },
): Promise<PaginaFio> {
  let fim = Math.max(faixa.inicio, Math.min(o.antes ?? faixa.fim, faixa.fim));
  for (let volta = 0; volta < 500; volta += 1) {
    const p = await lerFio(arquivo, { inicio: faixa.inicio, fim }, { limite: o.limite });
    const corte = p.eventos.findIndex((e) => (e.em ?? '') >= o.desde);
    // Achado onde a história acaba, a página é relida com a âncora (só quando ela foi pedida, e sem `antes`).
    if (corte < 0 && o.ancora && o.antes === undefined) return lerFio(arquivo, { inicio: faixa.inicio, fim }, { limite: o.limite, ancora: o.ancora, ...(o.maxAncora ? { maxAncora: o.maxAncora } : {}) });
    if (corte < 0) return p;
    if (corte > 0) fim = p.eventos[corte]!.pos;
    else if (p.proximoAntes !== null) fim = p.proximoAntes;
    else break;
  }
  return { eventos: [], haAnteriores: false, proximoAntes: null };
}
