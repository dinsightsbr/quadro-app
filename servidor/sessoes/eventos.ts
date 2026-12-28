// Mensagens do SDK viram alterações do fio: mensagem do Claude, ação resumida, resultado da ação e
// fim do turno. Função pura; o gerente dá id e data aos eventos. Raciocínio, conteúdo de resultado de
// ferramenta e mensagens de subagente não entram, como no fio lido da transcrição.

import type { EventoFio } from '../../compartilhado/tipos.ts';
import { dadosDoResultado, extrasDaAcao, textoDoResultado, type DadosDoResultado } from '../extrasDaAcao.ts';
import { cortarMensagem, registrosDe } from '../fio.ts';
import { encurtar, resumirAcao } from '../texto.ts';
import type { MensagemSdk } from './sdk.ts';

type SemBase<T> = T extends unknown ? Omit<T, 'id' | 'pos' | 'em'> : never;
/** Corpo de um evento ao vivo; `toolUseId` liga a ação ao resultado dela. */
export type CorpoVivo = SemBase<EventoFio> & { toolUseId?: string };

export type Traducao = {
  novos: CorpoVivo[];
  /** `dados`: o id da tarefa criada ou a lista do `TaskList`, quando o resultado traz (o gerente só aplica à ação de tarefa). */
  resultados: { toolUseId: string; erro: boolean; dados?: DadosDoResultado }[];
  /** A sessão abriu um turno: modelo, modo e esforço em uso (o esforço só quando o Claude Code manda). */
  inicio?: { modelo: string | null; modo: string | null; esforco: string | null };
  /** O modo de permissão mudou no meio da sessão. */
  modo?: string;
  fimDoTurno?: true;
  compactou?: true;
  /** A sessão está trabalhando neste momento. */
  atividade: boolean;
};

type Reg = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const obj = (v: unknown): Reg | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Reg) : null);
const blocos = (m: MensagemSdk): Reg[] => {
  const conteudo = obj(m.message)?.content;
  if (!Array.isArray(conteudo)) return [];
  return (conteudo as unknown[]).flatMap((b): Reg[] => {
    const o = obj(b);
    return o ? [o] : [];
  });
};

function duracao(ms: unknown): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
  const s = Math.round(ms / 1000);
  return s < 60 ? ` em ${s} s` : ` em ${Math.round(s / 60)} min`;
}

const MOTIVOS: Record<string, string> = {
  error_max_turns: 'O turno parou: chegou ao limite de turnos',
  error_max_budget_usd: 'O turno parou: chegou ao limite de gasto',
  error_max_structured_output_retries: 'O turno parou: a resposta não saiu no formato pedido',
};

function fimDoTurno(m: MensagemSdk): CorpoVivo {
  if (m.subtype === 'success' && m.is_error !== true) return { k: 'r', txt: `Turno concluído${duracao(m.duration_ms)}`, ok: true };
  if (m.subtype === 'success') return { k: 'r', txt: `O turno terminou com erro: ${encurtar(str(m.result) ?? 'sem detalhe', 400)}`, ok: false };
  const erros = Array.isArray(m.errors) ? m.errors.flatMap((e) => str(e) ?? []) : [];
  const base = MOTIVOS[m.subtype ?? ''] ?? 'O turno parou com erro';
  return { k: 'r', txt: erros[0] ? `${base}: ${encurtar(erros[0], 400)}` : base, ok: false };
}

export function traduzir(m: MensagemSdk): Traducao {
  const t: Traducao = { novos: [], resultados: [], atividade: false };
  if (m.type === 'system') {
    if (m.subtype === 'init') {
      t.inicio = { modelo: str(m.model), modo: str(m.permissionMode), esforco: str(m.effort) };
      t.atividade = true;
    } else if (m.subtype === 'compact_boundary') t.compactou = true;
    else if (m.subtype === 'status' && str(m.permissionMode)) t.modo = str(m.permissionMode)!;
    return t;
  }
  if (m.type === 'result') {
    t.fimDoTurno = true;
    t.novos.push(fimDoTurno(m));
    return t;
  }
  if ((m.type !== 'assistant' && m.type !== 'user') || m.parent_tool_use_id) return t;
  if (m.type === 'assistant') {
    t.atividade = true;
    for (const b of blocos(m)) {
      if (b.type === 'text') {
        const txt = str(b.text)?.trim();
        if (txt) t.novos.push({ k: 'a', ...cortarMensagem(txt), ...registrosDe(txt) });
      } else if (b.type === 'tool_use') {
        const nome = str(b.name) ?? 'Ferramenta';
        t.novos.push({ k: 't', txt: resumirAcao(nome, b.input), ferramenta: nome, ...extrasDaAcao(nome, b.input), ...(str(b.id) ? { toolUseId: str(b.id)! } : {}) });
      }
    }
    return t;
  }
  const resultados = blocos(m).filter((b) => b.type === 'tool_result' && str(b.tool_use_id));
  for (const b of resultados) {
    // O `tool_use_result` é da mensagem: só vale quando ela traz um resultado só.
    const dados = dadosDoResultado(resultados.length === 1 ? m.tool_use_result : undefined, textoDoResultado(b.content));
    t.resultados.push({ toolUseId: str(b.tool_use_id)!, erro: b.is_error === true, ...(dados ? { dados } : {}) });
  }
  return t;
}
