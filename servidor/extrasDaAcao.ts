// O que algumas ações trazem a mais para o fio, além do resumo em uma linha: a lista de tarefas (`TodoWrite`),
// a mudança de uma tarefa (`TaskCreate`, `TaskUpdate`, `TaskList`, as ferramentas
// novas do Claude Code) e a pergunta com opções (`AskUserQuestion`). Funções puras, usadas pelo fio lido da
// transcrição (fio.ts) e pelo fio ao vivo (sessoes/eventos.ts). Entrada fora do formato não vira nada.

import type { ItemTarefa, MudancaTarefa, PerguntaComOpcoes } from '../compartilhado/tipos.ts';

export const MAX_ITENS_TAREFA = 60;
export const MAX_TEXTO_TAREFA = 300;
const MAX_ID = 64;
const MAX_PERGUNTAS = 4;
const MAX_OPCOES = 8;
const MAX_TEXTO_PERGUNTA = 1000;
const MAX_ROTULO = 200;
const MAX_DESCRICAO = 400;

export type ExtrasDaAcao = { tarefas?: ItemTarefa[]; tarefa?: MudancaTarefa; pergunta?: PerguntaComOpcoes; gravou?: string };

/** As ferramentas que gravam um arquivo com o caminho em `file_path` (a aba Artefatos). */
export const FERRAMENTAS_QUE_GRAVAM = new Set(['Write', 'Edit', 'MultiEdit']);
const MAX_CAMINHO = 1000;
const MAX_RESPOSTA = 1000;

type Reg = Record<string, unknown>;
const obj = (v: unknown): Reg | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Reg) : null);
const texto = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};

const ESTADOS: Record<string, ItemTarefa['estado']> = { completed: 'feita', in_progress: 'andamento', pending: 'pendente' };

function lista(itens: unknown, campo: 'content' | 'step'): ItemTarefa[] | null {
  if (!Array.isArray(itens)) return null;
  const saida: ItemTarefa[] = [];
  for (const bruto of itens) {
    const o = obj(bruto);
    const t = o ? texto(o[campo], MAX_TEXTO_TAREFA) : null;
    if (!o || !t) continue;
    saida.push({ texto: t, estado: ESTADOS[typeof o.status === 'string' ? o.status : ''] ?? 'pendente' });
    if (saida.length >= MAX_ITENS_TAREFA) break;
  }
  return saida;
}

function pergunta(entrada: Reg): PerguntaComOpcoes | null {
  if (!Array.isArray(entrada.questions)) return null;
  const perguntas: PerguntaComOpcoes['perguntas'] = [];
  for (const bruto of entrada.questions.slice(0, MAX_PERGUNTAS)) {
    const q = obj(bruto);
    const t = q ? texto(q.question, MAX_TEXTO_PERGUNTA) : null;
    if (!q || !t || !Array.isArray(q.options)) continue;
    const opcoes = q.options
      .slice(0, MAX_OPCOES)
      .flatMap((b) => {
        const o = obj(b);
        const rotulo = o ? texto(o.label, MAX_ROTULO) : null;
        return o && rotulo ? [{ rotulo, descricao: texto(o.description, MAX_DESCRICAO) }] : [];
      });
    if (opcoes.length === 0) continue;
    perguntas.push({ texto: t, titulo: texto(q.header, MAX_ROTULO), varias: q.multiSelect === true, opcoes });
  }
  return perguntas.length ? { perguntas } : null;
}

const ESTADOS_TASK: Record<string, ItemTarefa['estado'] | 'apagar'> = { ...ESTADOS, deleted: 'apagar' };

/** As ferramentas de tarefa novas (`sdk-tools.d.ts`: `TaskCreateInput`, `TaskUpdateInput`, `TaskListInput`). */
function mudancaDaTarefa(nome: string, e: Reg): MudancaTarefa | null {
  if (nome === 'TaskCreate') {
    const t = texto(e.subject, MAX_TEXTO_TAREFA);
    return t ? { op: 'criar', id: null, texto: t } : null;
  }
  if (nome === 'TaskUpdate') {
    const id = texto(e.taskId, MAX_ID);
    if (!id) return null;
    const status = typeof e.status === 'string' ? e.status : null;
    const estado = status === null ? null : ESTADOS_TASK[status];
    if (estado === undefined) return null;
    const t = texto(e.subject, MAX_TEXTO_TAREFA);
    if (estado === null && !t) return null;
    return { op: 'mudar', id, texto: t, estado: estado === 'apagar' ? null : estado, apagar: estado === 'apagar' };
  }
  if (nome === 'TaskList') return { op: 'lista', itens: null };
  return null;
}

/** O que o resultado de uma ação de tarefa traz: o id da criada ou a lista inteira. Null quando não traz nada disso. */
export type DadosDoResultado = { id?: string; itens?: (ItemTarefa & { id: string })[] };

const CRIADA = /^Task #([^\s:]{1,64}) created\b/;

/**
 * Lê o resultado de uma ferramenta de tarefa: o estruturado (`tool_use_result` do SDK, `toolUseResult` da
 * transcrição: `TaskCreateOutput` e `TaskListOutput`) ou, sem ele, o texto "Task #<id> created successfully: …".
 */
export function dadosDoResultado(estruturado: unknown, textoDoResultado: string | null): DadosDoResultado | null {
  const o = obj(estruturado);
  const id = o ? texto(obj(o.task)?.id, MAX_ID) : null;
  if (id) return { id };
  if (o && Array.isArray(o.tasks)) {
    const itens: (ItemTarefa & { id: string })[] = [];
    for (const bruto of o.tasks) {
      const x = obj(bruto);
      const xid = x ? texto(x.id, MAX_ID) : null;
      const t = x ? texto(x.subject, MAX_TEXTO_TAREFA) : null;
      if (!x || !xid || !t) continue;
      itens.push({ id: xid, texto: t, estado: ESTADOS[typeof x.status === 'string' ? x.status : ''] ?? 'pendente' });
      if (itens.length >= MAX_ITENS_TAREFA) break;
    }
    return { itens };
  }
  const m = textoDoResultado ? CRIADA.exec(textoDoResultado.trim()) : null;
  return m ? { id: m[1]! } : null;
}

/** A mudança com o que o resultado trouxe: o id vai só para `criar`, a lista só para `lista`. */
export function completarTarefa(m: MudancaTarefa, dados: DadosDoResultado | null): MudancaTarefa {
  if (m.op === 'criar' && dados?.id) return { ...m, id: dados.id };
  if (m.op === 'lista' && dados?.itens) return { ...m, itens: dados.itens };
  return m;
}

/** O texto de um `tool_result`: string, ou blocos `{ type: 'text', text }`. */
export function textoDoResultado(conteudo: unknown): string | null {
  if (typeof conteudo === 'string') return conteudo;
  if (!Array.isArray(conteudo)) return null;
  const partes = conteudo.flatMap((b) => {
    const o = obj(b);
    return o && o.type === 'text' && typeof o.text === 'string' ? [o.text] : [];
  });
  return partes.length ? partes.join('\n') : null;
}

export function extrasDaAcao(nome: string, entrada: unknown): ExtrasDaAcao {
  const e = obj(entrada);
  if (!e) return {};
  const tarefa = mudancaDaTarefa(nome, e);
  if (tarefa) return { tarefa };
  if (nome === 'TodoWrite') {
    const tarefas = lista(e.todos, 'content');
    return tarefas ? { tarefas } : {};
  }
  if (nome === 'AskUserQuestion') {
    const p = pergunta(e);
    return p ? { pergunta: p } : {};
  }
  if (FERRAMENTAS_QUE_GRAVAM.has(nome)) {
    // Só o caminho, como a sessão o escreveu: quem confere se ele fica na pasta do assunto é a aba (servidor/abas).
    const caminho = typeof e.file_path === 'string' ? e.file_path.trim() : '';
    return caminho && caminho.length <= MAX_CAMINHO && !/[\u0000-\u001f\u007f]/.test(caminho) ? { gravou: caminho } : {};
  }
  return {};
}

/**
 * As respostas da pessoa a um `AskUserQuestion` (`AskUserQuestionOutput.answers`, no `toolUseResult` da transcrição): o
 * texto de cada pergunta e a resposta. null quando o resultado não as traz.
 */
export function respostasDaPergunta(estruturado: unknown): Record<string, string> | null {
  const respostas = obj(obj(estruturado)?.answers);
  if (!respostas) return null;
  const saida: Record<string, string> = {};
  for (const [pergunta, resposta] of Object.entries(respostas).slice(0, MAX_PERGUNTAS)) {
    const t = texto(resposta, MAX_RESPOSTA);
    if (pergunta.trim() && t) saida[pergunta.trim().slice(0, MAX_TEXTO_PERGUNTA)] = t;
  }
  return Object.keys(saida).length ? saida : null;
}
