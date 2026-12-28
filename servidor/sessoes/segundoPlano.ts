// As tarefas em segundo plano de uma sessão viva (o `Bash` com `run_in_background`, o `Agent` em segundo plano, o
// `Monitor`), lidas das mensagens `system` do SDK. Enquanto houver uma viva, a sessão não é fechada por ociosidade: o
// fim dela vira uma notificação que acorda a sessão, como no Claude Code. Função pura; o gerente guarda o mapa.
//
// O SDK avisa de dois jeitos (sdk.d.ts): as bordas (`task_started`, `task_updated`, `task_notification`) e o nível
// (`background_tasks_changed`, o conjunto inteiro, que troca o que havia). As duas valem: o nível corrige uma borda
// perdida, e a borda dá a descrição e o fim com o resultado.

import type { TarefaEmAndamento, TipoDeTarefa } from '../../compartilhado/segundoPlano.ts';
import type { MensagemSdk } from './sdk.ts';

/** `fundo`: segura a sessão. Uma tarefa em primeiro plano é conhecida (para a descrição), mas o turno já espera por ela. */
export type TarefaConhecida = {
  descricao: string;
  desde: number;
  fundo: boolean;
  /** O que mais o SDK disse dela: só fica em memória, para a lista "em segundo plano" do painel. */
  tipo?: TipoDeTarefa;
  /** O que foi pedido à tarefa (o `prompt` do `task_started`), quando difere da descrição. */
  pedido?: string;
  /** A linha de andamento que o SDK manda (`task_progress.summary`). */
  resumo?: string;
  /** A última ferramenta que um subagente usou, e quantas vezes usou ferramenta. */
  ferramenta?: string;
  usos?: number;
};
export type TarefaEmSegundoPlano = { id: string; descricao: string; desde: number };
export type MudancaDeTarefa = { mudou: boolean; terminou?: { descricao: string; status: string } };

const MAX_DESCRICAO = 200;
type Reg = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const descricao = (v: unknown): string => {
  const d = (str(v) ?? 'tarefa sem descrição').replace(/\s+/g, ' ');
  return d.length > MAX_DESCRICAO ? `${d.slice(0, MAX_DESCRICAO - 1)}…` : d;
};
const STATUS_DE_FIM = new Set(['completed', 'failed', 'killed', 'stopped']);
const MAX_PEDIDO = 2000;
const MAX_RESUMO = 300;
const cortar = (t: string, max: number): string => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
/** O `task_type` do SDK como a tela o mostra; o que o Quadro não conhece é "outro". */
function tipoDaTarefa(v: unknown): TipoDeTarefa {
  const t = str(v) ?? '';
  if (t.includes('bash') || t.includes('shell')) return 'comando';
  if (t.includes('agent')) return 'agente';
  if (t.includes('monitor')) return 'monitor';
  if (t.includes('workflow')) return 'workflow';
  return 'outro';
}

/**
 * Aplica ao mapa uma mensagem do SDK. null: não é mensagem de tarefa. `mudou`: o conjunto das que seguram a sessão (ou a
 * descrição de uma delas) mudou. `terminou`: uma tarefa de fundo que o Quadro conhecia acabou (o fio conta).
 */
export function aplicarTarefa(mapa: Map<string, TarefaConhecida>, m: MensagemSdk, agora: number): MudancaDeTarefa | null {
  if (m.type !== 'system') return null;
  const id = str(m.task_id);
  switch (m.subtype) {
    case 'task_started': {
      if (!id || m.ambient === true || m.skip_transcript === true) return { mudou: false };
      const fundo = m.is_backgrounded !== false;
      const antes = mapa.get(id);
      const d = descricao(m.description);
      // O pedido de uma retomada vem vazio: vale o que o primeiro `task_started` deu.
      const pedido = str(m.prompt) ?? antes?.pedido;
      mapa.set(id, { descricao: d, desde: antes?.desde ?? agora, fundo, tipo: tipoDaTarefa(m.task_type), ...(pedido && pedido !== d ? { pedido: cortar(pedido, MAX_PEDIDO) } : {}) });
      return { mudou: fundo };
    }
    case 'task_updated': {
      const t = id ? mapa.get(id) : undefined;
      const patch = m.patch && typeof m.patch === 'object' ? (m.patch as Reg) : {};
      if (!id || !t) {
        if (id && patch.is_backgrounded === true && !STATUS_DE_FIM.has(String(patch.status))) {
          mapa.set(id, { descricao: descricao(patch.description), desde: agora, fundo: true });
          return { mudou: true };
        }
        return { mudou: false };
      }
      if (typeof patch.status === 'string' && STATUS_DE_FIM.has(patch.status)) {
        mapa.delete(id);
        return { mudou: t.fundo, ...(t.fundo ? { terminou: { descricao: t.descricao, status: patch.status } } : {}) };
      }
      let mudou = false;
      if (patch.is_backgrounded === true && !t.fundo) (t.fundo = true), (mudou = true);
      if (str(patch.description) && descricao(patch.description) !== t.descricao) (t.descricao = descricao(patch.description)), (mudou ||= t.fundo);
      return { mudou };
    }
    case 'task_progress': {
      // O andamento não muda quem segura a sessão: só o que a lista do painel mostra da tarefa.
      const t = id ? mapa.get(id) : undefined;
      if (!t) return { mudou: false };
      const resumo = str(m.summary);
      if (resumo) t.resumo = cortar(resumo.replace(/\s+/g, ' '), MAX_RESUMO);
      const ferramenta = str(m.last_tool_name);
      if (ferramenta) t.ferramenta = cortar(ferramenta, 80);
      const uso = m.usage && typeof m.usage === 'object' ? (m.usage as Reg) : {};
      if (typeof uso.tool_uses === 'number' && Number.isFinite(uso.tool_uses)) t.usos = Math.max(0, Math.floor(uso.tool_uses));
      return { mudou: false };
    }
    case 'task_notification': {
      const t = id ? mapa.get(id) : undefined;
      if (!id || !t) return { mudou: false };
      mapa.delete(id);
      return { mudou: t.fundo, ...(t.fundo ? { terminou: { descricao: t.descricao, status: str(m.status) ?? 'completed' } } : {}) };
    }
    case 'background_tasks_changed': {
      if (!Array.isArray(m.tasks)) return { mudou: false };
      const vivas = new Map<string, string>();
      for (const x of m.tasks as unknown[]) {
        const t = x && typeof x === 'object' ? (x as Reg) : null;
        const tid = t ? str(t.task_id) : null;
        if (t && tid && t.ambient !== true) vivas.set(tid, descricao(t.description));
      }
      let mudou = false;
      for (const [tid, t] of mapa) {
        if (t.fundo && !vivas.has(tid)) {
          mapa.delete(tid);
          mudou = true;
        }
      }
      for (const [tid, d] of vivas) {
        const t = mapa.get(tid);
        if (!t) {
          mapa.set(tid, { descricao: d, desde: agora, fundo: true });
          mudou = true;
        } else if (!t.fundo) {
          t.fundo = true;
          mudou = true;
        }
      }
      return { mudou };
    }
    default:
      return null;
  }
}

/** As tarefas que seguram a sessão, da mais antiga para a mais nova. */
export function emSegundoPlano(mapa: Map<string, TarefaConhecida>): TarefaEmSegundoPlano[] {
  return [...mapa]
    .filter(([, t]) => t.fundo)
    .map(([id, t]) => ({ id, descricao: t.descricao, desde: t.desde }))
    .sort((a, b) => a.desde - b.desde);
}

/** As mesmas, com o que o SDK disse de cada uma: a lista "em segundo plano" do painel (só em memória, nunca gravada). */
export function detalhesEmSegundoPlano(mapa: Map<string, TarefaConhecida>): TarefaEmAndamento[] {
  return [...mapa]
    .filter(([, t]) => t.fundo)
    .sort(([, a], [, b]) => a.desde - b.desde)
    .map(([id, t]) => ({
      id,
      descricao: t.descricao,
      desde: new Date(t.desde).toISOString(),
      tipo: t.tipo ?? 'outro',
      ...(t.pedido ? { pedido: t.pedido } : {}),
      ...(t.resumo ? { resumo: t.resumo } : {}),
      ...(t.ferramenta ? { ferramenta: t.ferramenta } : {}),
      ...(t.usos !== undefined ? { usos: t.usos } : {}),
    }));
}

/** "24 h", "90 min", "60 ms": o teto como a pessoa o configurou. */
export function textoDaDuracao(ms: number): string {
  if (ms >= 3_600_000 && ms % 3_600_000 === 0) return `${ms / 3_600_000} h`;
  if (ms >= 60_000 && ms % 60_000 === 0) return `${ms / 60_000} min`;
  if (ms >= 1000 && ms % 1000 === 0) return `${ms / 1000} s`;
  return `${ms} ms`;
}

/** Como o fim da tarefa aparece no fio. */
export const STATUS_DO_FIM: Record<string, string> = { completed: 'concluída', failed: 'falhou', stopped: 'parada', killed: 'parada' };
