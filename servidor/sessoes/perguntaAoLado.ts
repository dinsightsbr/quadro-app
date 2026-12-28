// A pergunta ao lado: a pessoa pergunta algo sobre a conversa de um assunto sem interromper a sessão e sem entrar no
// fio dela. É uma consulta do SDK à parte, que parte da sessão (`resume` com `forkSession`), não grava transcrição
// (`persistSession: false`), só tem ferramentas de leitura, nega todo pedido de permissão e sai assim que responde. Não
// passa pelo gerente de sessões: não muda o estado do cartão, não entra na fila da sessão, não vira assunto e não conta
// como sessão viva. Do que acontece aqui, só o custo fica (o livro de custos, "pergunta ao lado"); a pergunta e a
// resposta são conversa da pessoa e não vão para arquivo, log nem evento.

import type { TokensMedida } from '../../compartilhado/tipos.ts';
import { ambienteDaConta } from '../contas/ambiente.ts';
import { tokensDoModelUsage } from '../medida.ts';
import { encurtar } from '../texto.ts';
import { FERRAMENTAS_DE_ESCRITA } from './gerente.ts';
import type { AbrirConsulta, ConfigDoProjeto, Consulta, MensagemSdk } from './sdk.ts';

/** As únicas ferramentas da pergunta ao lado: ler arquivos e procurar, nada que escreva ou rode comando. */
export const FERRAMENTAS_AO_LADO = ['Read', 'Grep', 'Glob'];
/** Tiradas de novo por nome, além do `tools` (defesa em profundidade, caso uma versão do SDK ignore a lista). */
const NEGADAS_AO_LADO = [...FERRAMENTAS_DE_ESCRITA, 'Bash', 'PowerShell', 'Monitor', 'Agent', 'Task', 'WebFetch', 'WebSearch', 'Skill', 'TodoWrite', 'ExitPlanMode', 'AskUserQuestion'];
/** Poucos turnos: ler um ou dois arquivos e responder. */
export const MAX_TURNOS_AO_LADO = 4;
/** Teto de gasto de uma pergunta ao lado, em dólares: retomar uma conversa longa lê o contexto inteiro. */
export const TETO_USD_AO_LADO = 1;
/** Sem resposta neste prazo, a bifurcada sai e a pessoa vê o erro. */
export const PRAZO_AO_LADO_MS = 180_000;
export const MAX_PERGUNTA_AO_LADO = 20_000;
const MAX_RESPOSTA = 100_000;
/** No máximo estas perguntas ao lado ao mesmo tempo no servidor (cada uma é um processo do Claude Code). */
export const MAX_AO_LADO_NO_SERVIDOR = 3;

/** O aviso que vai antes da pergunta: a bifurcada sabe que é uma pergunta ao lado e não continua o trabalho. */
export function envelopeDaPergunta(pergunta: string): string {
  return [
    '[Pergunta ao lado, feita pela pessoa no Quadro enquanto a conversa principal segue sem ser interrompida.',
    'Responda só a esta pergunta, com o que você sabe desta conversa. Pode ler arquivos para conferir, mas não mude nada',
    'e não continue a tarefa: esta resposta não volta para a conversa principal.]',
    '',
    pergunta,
  ].join('\n');
}

export type PedidoAoLado = {
  /** O assunto (para a trava e o livro de custos). */
  assuntoId: string;
  /** A sessão a bifurcar (a transcrição mais nova do assunto). */
  sessao: string;
  /** Pasta da conta da transcrição (CLAUDE_CONFIG_DIR); null para a conta padrão (~/.claude). */
  pastaConta: string | null;
  contaId: string;
  /** A pasta de onde a sessão é retomada. */
  cwd: string;
  /** O que a consulta lê da configuração do projeto. Ausente: nada. */
  projeto?: ConfigDoProjeto;
  /** O modelo da sessão; sem ele, o da configuração da conta. */
  modelo?: string;
  pergunta: string;
};

export type RespostaAoLado = {
  ok: boolean;
  /** O texto da resposta (também o que veio antes de um erro, como o teto de turnos). */
  resposta: string | null;
  erro: string | null;
  custoUsd: number | null;
  modelo: string | null;
  tempoMs: number;
};

/** A linha do livro de custos: só números e nomes, nunca a pergunta nem a resposta. */
export type LinhaAoLado = {
  v: 1;
  tipo: 'pergunta-ao-lado';
  em: string;
  assunto: string;
  conta: string;
  modelo: string | null;
  custoUsd: number | null;
  tokens: TokensMedida | null;
  tempoMs: number;
  ok: boolean;
};

export type DepsAoLado = {
  abrir: AbrirConsulta;
  /** Ambiente do servidor; o da consulta sai dele, limpo (ambiente.ts), como o das sessões. */
  env: NodeJS.ProcessEnv;
  agora: () => number;
  claude?: string;
  prazoMs?: number;
  /** Grava a linha do custo. Falhar aqui não muda a resposta. */
  registrar: (l: LinhaAoLado) => void;
};

const ERROS_DO_RESULTADO: Record<string, string> = {
  error_max_turns: `a pergunta ao lado chegou ao teto de ${MAX_TURNOS_AO_LADO} turnos`,
  error_max_budget_usd: `a pergunta ao lado chegou ao teto de US$ ${TETO_USD_AO_LADO.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
  error_during_execution: 'a pergunta ao lado falhou no meio',
};

const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const textoDoErro = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Os blocos de texto de uma mensagem do assistente (o resto, como `tool_use`, não é resposta). */
function textoDoAssistente(m: MensagemSdk): string {
  const conteudo = (m.message as { content?: unknown } | undefined)?.content;
  if (typeof conteudo === 'string') return conteudo;
  if (!Array.isArray(conteudo)) return '';
  return conteudo
    .flatMap((b) => (b && typeof b === 'object' && (b as { type?: unknown }).type === 'text' && typeof (b as { text?: unknown }).text === 'string' ? [(b as { text: string }).text] : []))
    .join('\n\n');
}

export class PerguntasAoLado {
  private readonly d: DepsAoLado;
  private readonly vivas = new Map<string, Consulta>();

  constructor(d: DepsAoLado) {
    this.d = d;
  }

  /** O assunto já tem uma pergunta ao lado esperando resposta. */
  emCurso(assuntoId: string): boolean {
    return this.vivas.has(assuntoId);
  }

  ativas(): number {
    return this.vivas.size;
  }

  /**
   * Abre a bifurcada, manda a pergunta, espera o resultado (ou o prazo) e encerra. Lança erro só antes de abrir (a trava
   * do assunto e o teto do servidor); depois disso, o que der errado vem em `erro`.
   */
  async perguntar(p: PedidoAoLado): Promise<RespostaAoLado> {
    if (this.vivas.has(p.assuntoId)) throw new Error('já há uma pergunta ao lado deste assunto esperando resposta');
    if (this.vivas.size >= MAX_AO_LADO_NO_SERVIDOR) throw new Error(`já há ${MAX_AO_LADO_NO_SERVIDOR} perguntas ao lado esperando resposta neste servidor`);
    const inicio = this.d.agora();
    const consulta = this.d.abrir({
      cwd: p.cwd,
      projeto: p.projeto ?? { confia: false },
      env: ambienteDaConta(p.pastaConta ? { id: p.contaId, pasta: p.pastaConta } : null, this.d.env),
      resume: p.sessao,
      bifurcar: true,
      efemera: true,
      modo: 'plan',
      ferramentas: [...FERRAMENTAS_AO_LADO],
      negadas: [...NEGADAS_AO_LADO],
      maxTurnos: MAX_TURNOS_AO_LADO,
      tetoUsd: TETO_USD_AO_LADO,
      // Ninguém aprova nada de uma pergunta ao lado: o que não roda sem pedir (ler fora da pasta, por exemplo) é negado.
      pedirPermissao: async () => false,
      ...(p.modelo ? { modelo: p.modelo } : {}),
      ...(this.d.claude ? { claude: this.d.claude } : {}),
    });
    this.vivas.set(p.assuntoId, consulta);
    let textos: string[] = [];
    let resultado: MensagemSdk | null = null;
    let modelo: string | null = p.modelo ?? null;
    let erro: string | null = null;
    let prazo: NodeJS.Timeout | undefined;
    const venceu = new Promise<'prazo'>((ok) => (prazo = setTimeout(() => ok('prazo'), this.d.prazoMs ?? PRAZO_AO_LADO_MS)));
    const ler = (async (): Promise<'fim'> => {
      consulta.enviar(envelopeDaPergunta(p.pergunta));
      for await (const m of consulta.mensagens) {
        if (m.type === 'system' && m.subtype === 'init' && typeof m.model === 'string') modelo = m.model;
        // Só o texto da última mensagem do assistente com texto: o que veio antes de ler um arquivo é passo, não resposta.
        if (m.type === 'assistant') {
          const t = textoDoAssistente(m).trim();
          if (t) textos = [t];
        }
        if (m.type === 'result') {
          resultado = m;
          break;
        }
      }
      return 'fim';
    })();
    try {
      const como = await Promise.race([ler, venceu]);
      if (como === 'prazo') erro = `a pergunta ao lado passou do prazo de ${Math.round((this.d.prazoMs ?? PRAZO_AO_LADO_MS) / 1000)} s sem resposta`;
    } catch (e) {
      erro = encurtar(textoDoErro(e), 500);
    } finally {
      clearTimeout(prazo);
      // Descartada: a bifurcada sai já (não grava nada; não há o que retomar depois).
      await consulta.encerrar().catch(() => false);
      this.vivas.delete(p.assuntoId);
      void ler.catch(() => {});
    }
    const r = resultado as MensagemSdk | null;
    const comErro = r !== null && (r.is_error === true || r.subtype !== 'success');
    if (!erro && !r) erro = 'a pergunta ao lado terminou sem resposta';
    if (!erro && comErro) erro = ERROS_DO_RESULTADO[String(r!.subtype)] ?? `a pergunta ao lado terminou com erro (${String(r!.subtype ?? 'sem tipo')})`;
    const final = r && !comErro && typeof r.result === 'string' && r.result.trim() ? r.result.trim() : (textos[0] ?? null);
    const resposta = final ? (final.length > MAX_RESPOSTA ? `${final.slice(0, MAX_RESPOSTA)}…` : final) : null;
    const custoUsd = r ? numero(r.total_cost_usd) : null;
    const tempoMs = Math.max(0, this.d.agora() - inicio);
    try {
      this.d.registrar({ v: 1, tipo: 'pergunta-ao-lado', em: new Date(this.d.agora()).toISOString(), assunto: p.assuntoId, conta: p.contaId, modelo, custoUsd, tokens: r ? tokensDoModelUsage(r.modelUsage) : null, tempoMs, ok: !erro });
    } catch {
      // o custo é só registro
    }
    return { ok: !erro, resposta, erro, custoUsd, modelo, tempoMs };
  }

  /** O servidor parando: as bifurcadas em curso saem (quem perguntou recebe o erro). */
  async encerrarTodas(): Promise<void> {
    await Promise.all([...this.vivas.values()].map((c) => c.encerrar().catch(() => false)));
  }
}
