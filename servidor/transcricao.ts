// O que o quadro extrai de cada transcrição. O formato é interno do Claude Code e muda entre
// versões: tudo aqui é defensivo, e linha que não se entende é ignorada.

import { aplicarEsperas, aplicarRegistros, falaDoCartao, registrosDoTexto, type EsperaAberta, type PerguntaAberta } from '../compartilhado/abasDaConversa.ts';
import { perguntaDoFim } from '../compartilhado/precisa.ts';
import type { Linha } from './linhas.ts';
import { separarAnexos } from '../compartilhado/anexos.ts';
import { ehSoComando, encurtar, limparTextoUsuario, resumirAcao } from './texto.ts';

/** Mude ao alterar o que o resumo guarda: o cache em disco de outra versão é descartado. */
export const VERSAO_RESUMO = 3;

export type PrSessao = { numero: number; repo: string; url: string; em: string | null };
export type ArtefatoSessao = { titulo: string; url: string; em: string | null };
export type CapituloSessao = { inicio: number; em: string | null; titulo: string | null; mensagens: number };
export type UltimoEvento = {
  tipo: 'usuario' | 'claude' | 'acao' | null;
  texto: string;
  em: string | null;
  /**
   * stop_reason da última linha do Claude: 'end_turn' quer dizer que ele terminou a vez.
   * 'interrompido' quando a pessoa parou o pedido no meio.
   */
  stop: string | null;
  /** Só na mensagem do Claude: a pergunta à pessoa com que ela termina (`compartilhado/precisa.ts`). */
  pergunta?: { texto: string } | null;
};

/** stop_reason (ou a marca de interrupção) que fecha a vez do Claude. */
export const FIM_DA_VEZ: ReadonlySet<string> = new Set(['end_turn', 'stop_sequence', 'max_tokens', 'refusal', 'interrompido']);

export type ResumoSessao = {
  v: number;
  arquivo: string;
  sessionId: string;
  contaId: string;
  /** Subpasta de projects/ onde o arquivo está. */
  pastaProjeto: string;
  tamanho: number;
  mtimeMs: number;
  ino: number;
  /** Até onde o arquivo já foi lido. */
  consumido: number;
  /** A última pasta de trabalho da sessão. */
  cwd: string | null;
  /** A pasta em que a sessão nasceu: é a dela a pasta de projeto em que a transcrição fica (ver retomada.ts). */
  cwdInicial: string | null;
  gitBranch: string | null;
  entrypoint: string | null;
  primeiraData: string | null;
  ultimaData: string | null;
  tituloCustom: string | null;
  nomeAgente: string | null;
  primeiraMensagem: string | null;
  prs: PrSessao[];
  artefatos: ArtefatoSessao[];
  /** Pedidos mais respostas do Claude com texto. */
  mensagens: number;
  /** Blocos tool_use. */
  acoes: number;
  prompts: { humano: number; sdk: number; terminal: number };
  capitulos: CapituloSessao[];
  ultimo: UltimoEvento;
  /**
   * As perguntas que a sessão registrou e que ainda esperam a pessoa (o bloco `pergunta` de
   * `compartilhado/abasDaConversa.ts`): a mensagem da pessoa fecha todas, e a `decisao` de mesmo título fecha a dela.
   * Ausente sem nenhuma.
   */
  perguntas?: PerguntaAberta[];
  /** As esperas que a sessão registrou (bloco `espera`) depois da última mensagem recebida. */
  esperas?: EsperaAberta[];
};

export type ClasseUsuario = 'humano' | 'sdk' | 'terminal' | 'sintetico' | 'resultado' | 'meta';

type Reg = Record<string, unknown>;

const PREFIXO_TIPO = /^\{"type":"([A-Za-z_-]+)"/;
/** Tipos que valem o custo de decodificar. O resto (api-request, snapshots…) é pulado. */
const TIPOS_LIDOS = new Set(['custom-title', 'agent-name', 'pr-link', 'frame-link', 'user', 'assistant', 'system']);

const MAX_PRIMEIRA = 200;
const MAX_TITULO_CAPITULO = 80;
const MAX_ULTIMO = 240;

export function novoResumo(base: Pick<ResumoSessao, 'arquivo' | 'sessionId' | 'contaId' | 'pastaProjeto'>): ResumoSessao {
  return {
    v: VERSAO_RESUMO,
    ...base,
    tamanho: 0,
    mtimeMs: 0,
    ino: 0,
    consumido: 0,
    cwd: null,
    cwdInicial: null,
    gitBranch: null,
    entrypoint: null,
    primeiraData: null,
    ultimaData: null,
    tituloCustom: null,
    nomeAgente: null,
    primeiraMensagem: null,
    prs: [],
    artefatos: [],
    mensagens: 0,
    acoes: 0,
    prompts: { humano: 0, sdk: 0, terminal: 0 },
    capitulos: [{ inicio: 0, em: null, titulo: null, mensagens: 0 }],
    ultimo: { tipo: null, texto: '', em: null, stop: null },
  };
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const obj = (v: unknown): Reg | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Reg) : null);

/** De que tipo é uma linha `user`: pedido de gente, do SDK, do terminal, sintética, resultado ou meta. */
export function classificarUsuario(o: Reg): ClasseUsuario {
  if (o.isMeta === true || o.isCompactSummary === true) return 'meta';
  const conteudo = obj(o.message)?.content;
  if (Array.isArray(conteudo) && conteudo.some((b) => obj(b)?.type === 'tool_result')) return 'resultado';
  if (o.toolUseResult !== undefined) return 'resultado';
  const origem = str(obj(o.origin)?.kind);
  const turno = str(o.turnOrigin);
  if (origem === 'human' || turno === 'human') return 'humano';
  if (origem) return 'sintetico';
  if (turno === 'sdk') return 'sdk';
  if (turno) return 'sintetico';
  if (o.promptSource === 'sdk') return 'sdk';
  return 'terminal';
}

/** Texto de uma mensagem do usuário: a string ou os blocos de texto juntos. */
export function textoDoUsuario(o: Reg): string {
  const conteudo = obj(o.message)?.content;
  if (typeof conteudo === 'string') return conteudo;
  if (!Array.isArray(conteudo)) return '';
  return conteudo
    .map((b) => (obj(b)?.type === 'text' ? (str(obj(b)?.text) ?? '') : ''))
    .filter(Boolean)
    .join('\n');
}

function capituloAtual(r: ResumoSessao): CapituloSessao {
  return r.capitulos[r.capitulos.length - 1]!;
}

function marcarData(r: ResumoSessao, em: string | null): void {
  if (!em) return;
  if (!r.primeiraData) r.primeiraData = em;
  r.ultimaData = em;
  const cap = capituloAtual(r);
  if (!cap.em) cap.em = em;
}

function contarPedido(r: ResumoSessao, classe: 'humano' | 'sdk' | 'terminal', texto: string, em: string | null): void {
  r.prompts[classe] += 1;
  r.mensagens += 1;
  // Qualquer mensagem da pessoa depois da pergunta registrada a fecha: ela respondeu, ou seguiu por outro caminho.
  delete r.perguntas;
  delete r.esperas;
  const cap = capituloAtual(r);
  cap.mensagens += 1;
  if (!r.primeiraMensagem) r.primeiraMensagem = encurtar(texto, MAX_PRIMEIRA);
  if (!cap.titulo) cap.titulo = encurtar(texto, MAX_TITULO_CAPITULO);
  r.ultimo = { tipo: 'usuario', texto: encurtar(texto, MAX_ULTIMO), em, stop: null };
}

/** A linha que o Claude Code grava quando a pessoa interrompe o pedido (Esc). */
const INTERRUPCAO = /^\[Request interrupted by user/;

function aplicarUsuario(r: ResumoSessao, o: Reg, em: string | null): void {
  // O bloco dos anexos (os caminhos que o Quadro põe no começo da mensagem) não é o pedido da pessoa: sai do resumo.
  const { lote, texto: bruto } = separarAnexos(textoDoUsuario(o));
  if (INTERRUPCAO.test(bruto.trimStart())) {
    // Não é um pedido: só marca que a vez acabou ali, para o cartão não ficar "trabalhando".
    r.ultimo = { ...r.ultimo, stop: 'interrompido' };
    return;
  }
  const classe = classificarUsuario(o);
  if (classe !== 'humano' && classe !== 'sdk' && classe !== 'terminal') return;
  if (!lote && ehSoComando(bruto)) return;
  contarPedido(r, classe, limparTextoUsuario(bruto) || 'Mensagem com anexos', em);
}

function aplicarAssistente(r: ResumoSessao, o: Reg, em: string | null): void {
  const msg = obj(o.message);
  const conteudo = msg?.content;
  if (!Array.isArray(conteudo)) return;
  const stop = str(msg?.stop_reason);
  let temTexto = false;
  for (const bruto of conteudo) {
    const b = obj(bruto);
    if (!b) continue;
    if (b.type === 'text') {
      const t = str(b.text)?.trim();
      if (!t) continue;
      temTexto = true;
      const p = perguntaDoFim(t);
      r.ultimo = { tipo: 'claude', texto: encurtar(falaDoCartao(t), MAX_ULTIMO), em, stop, ...(p ? { pergunta: { texto: p.texto } } : {}) };
      const registros = registrosDoTexto(t);
      const abertas = aplicarRegistros(r.perguntas ?? [], registros, em);
      if (abertas.length) r.perguntas = [...abertas];
      else delete r.perguntas;
      if (registros?.esperas?.length) r.esperas = [...aplicarEsperas(r.esperas ?? [], registros, em)];
    } else if (b.type === 'tool_use') {
      r.acoes += 1;
      r.ultimo = { tipo: 'acao', texto: resumirAcao(str(b.name) ?? 'Ferramenta', b.input), em, stop };
    }
  }
  if (temTexto) {
    r.mensagens += 1;
    capituloAtual(r).mensagens += 1;
  }
}

function aplicarContexto(r: ResumoSessao, o: Reg): string | null {
  const cwd = str(o.cwd);
  if (cwd) {
    r.cwdInicial ??= cwd;
    r.cwd = cwd;
  }
  const branch = str(o.gitBranch);
  if (branch) r.gitBranch = branch;
  const entrada = str(o.entrypoint);
  if (entrada) r.entrypoint = entrada;
  return str(o.timestamp);
}

function aplicarObjeto(r: ResumoSessao, o: Reg, l: Linha): void {
  switch (o.type) {
    case 'custom-title': {
      const t = str(o.customTitle)?.trim();
      if (t) r.tituloCustom = t;
      return;
    }
    case 'agent-name': {
      const t = str(o.agentName)?.trim();
      if (t) r.nomeAgente = t;
      return;
    }
    case 'pr-link': {
      const url = str(o.prUrl);
      const repo = str(o.prRepository);
      const numero = typeof o.prNumber === 'number' && Number.isFinite(o.prNumber) ? o.prNumber : null;
      if (!url || !repo || numero === null) return;
      if (!r.prs.some((p) => p.url === url)) r.prs.push({ numero, repo, url, em: str(o.timestamp) });
      return;
    }
    case 'frame-link': {
      const url = str(o.frameUrl);
      if (!url) return;
      const titulo = str(o.title)?.trim() || 'Artefato';
      const existente = r.artefatos.find((a) => a.url === url);
      if (existente) existente.titulo = titulo;
      else r.artefatos.push({ titulo, url, em: str(o.timestamp) });
      return;
    }
    case 'user':
    case 'assistant':
    case 'system': {
      if (o.isSidechain === true) return;
      const em = aplicarContexto(r, o);
      if (o.type === 'system') {
        if (o.subtype === 'compact_boundary') r.capitulos.push({ inicio: l.inicio, em, titulo: null, mensagens: 0 });
        marcarData(r, em);
        return;
      }
      marcarData(r, em);
      if (o.type === 'user') aplicarUsuario(r, o, em);
      else aplicarAssistente(r, o, em);
      return;
    }
    default:
  }
}

const RE_CAMPO: Record<string, RegExp> = {};
/** Último valor de `"chave":"…"` num pedaço de linha. Serve para a cauda das linhas gigantes. */
function ultimoCampo(txt: string, chave: string): string | null {
  const re = (RE_CAMPO[chave] ??= new RegExp(`"${chave}":"((?:[^"\\\\]|\\\\.)*)"`, 'g'));
  re.lastIndex = 0;
  let ultimo: string | null = null;
  for (let m = re.exec(txt); m; m = re.exec(txt)) ultimo = m[1]!;
  if (ultimo === null) return null;
  try {
    return str(JSON.parse(`"${ultimo}"`));
  } catch {
    return null;
  }
}

/**
 * Linha grande demais para decodificar (resultado de ferramenta, imagem colada, arquivo escrito):
 * classifica pela cabeça e pela cauda. As chaves de contexto ficam sempre no fim da linha.
 */
function aplicarGigante(r: ResumoSessao, l: Linha): void {
  const cabeca = l.cabeca();
  const cauda = l.cauda();
  const tipo = cabeca.includes('"type":"user"') ? 'user' : cauda.includes('"type":"assistant"') ? 'assistant' : null;
  if (!tipo) return;
  if (cabeca.includes('"isSidechain":true')) return;
  const cwd = ultimoCampo(cauda, 'cwd');
  if (cwd) {
    r.cwdInicial ??= cwd;
    r.cwd = cwd;
  }
  const branch = ultimoCampo(cauda, 'gitBranch');
  if (branch) r.gitBranch = branch;
  const entrada = ultimoCampo(cauda, 'entrypoint');
  if (entrada) r.entrypoint = entrada;

  if (tipo === 'assistant') {
    const em = ultimoCampo(cauda, 'timestamp');
    marcarData(r, em);
    r.acoes += 1;
    r.ultimo = { tipo: 'acao', texto: 'Ação com conteúdo longo', em, stop: 'tool_use' };
    return;
  }
  // Resultado de ferramenta: a data fica antes do resultado, fora da cauda; as linhas vizinhas dão a data.
  if (cabeca.includes('"tool_use_id"') || cabeca.includes('"type":"tool_result"')) return;
  if (cauda.includes('"isMeta":true') || cauda.includes('"isCompactSummary":true')) return;
  const turno = ultimoCampo(cauda, 'turnOrigin');
  const humano = turno === 'human' || cauda.includes('"origin":{"kind":"human"');
  let classe: 'humano' | 'sdk' | 'terminal';
  if (humano) classe = 'humano';
  else if (cauda.includes('"origin":{"kind":')) return;
  else if (turno === 'sdk' || (!turno && cauda.includes('"promptSource":"sdk"'))) classe = 'sdk';
  else if (turno) return;
  else classe = 'terminal';
  const em = ultimoCampo(cauda, 'timestamp');
  marcarData(r, em);
  contarPedido(r, classe, 'Mensagem longa', em);
}

/** Acrescenta ao resumo o que a linha traz. */
export function aplicarLinha(r: ResumoSessao, l: Linha): void {
  const m = PREFIXO_TIPO.exec(l.prefixo);
  if (m && !TIPOS_LIDOS.has(m[1]!)) return;
  if (!m && l.prefixo.includes('"attachment":')) return;
  const txt = l.texto();
  if (txt === null) {
    aplicarGigante(r, l);
    return;
  }
  let o: unknown;
  try {
    o = JSON.parse(txt);
  } catch {
    return;
  }
  const reg = obj(o);
  if (reg) aplicarObjeto(r, reg, l);
}

/**
 * Sessão interativa, sem tela (headless) ou vazia. O `entrypoint` sozinho não basta: um `claude -p` disparado de dentro
 * de uma sessão do app herda `claude-desktop`. O que distingue é o título que o app grava e a origem dos pedidos.
 */
export function origemDe(r: ResumoSessao): 'interativa' | 'headless' | 'vazia' {
  const temTitulo = Boolean(r.tituloCustom || r.nomeAgente);
  const pedidos = r.prompts.humano + r.prompts.sdk + r.prompts.terminal;
  if (r.entrypoint?.startsWith('sdk') && !temTitulo && r.prompts.humano === 0) return pedidos > 0 ? 'headless' : 'vazia';
  if (temTitulo || r.prompts.humano > 0 || r.prompts.terminal > 0) return 'interativa';
  return r.prompts.sdk > 0 ? 'headless' : 'vazia';
}

export function tituloDe(r: ResumoSessao): string {
  return r.tituloCustom ?? r.nomeAgente ?? (r.primeiraMensagem ? encurtar(r.primeiraMensagem, 80) : 'Sessão sem título');
}
