// O limite da conta nas sessões do Quadro: o que as mensagens do SDK dizem do limite, lido com cuidado (o formato muda
// entre versões). Função pura; o gerente decide o que fazer.
//
// Visto no pacote `@anthropic-ai/claude-agent-sdk` 0.3.332 (os tipos e o binário do Claude Code que vem com ele), sem
// conferir com uma conta de verdade:
// - o `query()` entrega `{ type: 'rate_limit_event', rate_limit_info }` na mesma lista das outras mensagens
//   (`SDKRateLimitEvent`, "emitted when rate limit info changes"). O `rate_limit_info` traz `status` (`allowed`,
//   `allowed_warning` ou `rejected`), `resetsAt` (segundos desde 1970), `rateLimitType` (`five_hour`, `seven_day`,
//   `seven_day_opus`…), `utilization` e, fora dos tipos publicados, `unifiedWindows` (as janelas de 5 h e da semana, que
//   é o que `contas/usoPorEvento.ts` grava no `uso.jsonl`);
// - o turno cortado pelo limite traz uma mensagem do Claude com `error: 'rate_limit'` e um texto que começa com um dos
//   prefixos de `USAGE_LIMIT_ERROR_PREFIXES` ("You've hit your session limit · resets 3pm"), e termina num `result` com erro.
// Qualquer um dos três sinais (o evento `rejected`, o `error` da mensagem, o texto do resultado) conta como corte; a
// hora de zerar só vem do evento. Sem ela, "não sei" (a hora do texto não é lida: vem sem fuso).

import type { JanelaDoLimite } from '../../compartilhado/limiteDaConta.ts';
import type { MensagemSdk } from './sdk.ts';

/** Os começos de mensagem que querem dizer "o limite de uso acabou" (a lista `USAGE_LIMIT_ERROR_PREFIXES` do SDK 0.3.332). */
export const PREFIXOS_DE_LIMITE: readonly string[] = [
  "You've hit your",
  "You've reached your",
  "You're out of usage credits",
  'Your org is out of usage',
  "Your seat type doesn't include usage",
  'Your usage allocation has been disabled by your admin',
  "Your group's usage limit is set to $0",
  "You're out of extra usage",
  "Your seat type doesn't include extra usage",
];

export const ehTextoDeLimite = (t: unknown): boolean => typeof t === 'string' && PREFIXOS_DE_LIMITE.some((p) => t.trimStart().startsWith(p));

type Reg = Record<string, unknown>;
const obj = (v: unknown): Reg | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Reg) : null);

export type EventoDeLimite = {
  /** `rejected`: o limite acabou. Os outros dois: a conta ainda roda. */
  situacao: 'livre' | 'aviso' | 'cortado';
  janela: JanelaDoLimite;
  /** ISO: quando a janela zera; null sem a hora. */
  zeraEm: string | null;
};

function janelaDe(tipo: unknown): JanelaDoLimite {
  if (tipo === 'five_hour') return '5h';
  return typeof tipo === 'string' && tipo.startsWith('seven_day') ? '7d' : 'outra';
}

/** O `rate_limit_event` de uma sessão; null se a mensagem não é um (ou veio sem `status`). */
export function eventoDeLimite(m: MensagemSdk): EventoDeLimite | null {
  if (m.type !== 'rate_limit_event') return null;
  const info = obj(m.rate_limit_info);
  const status = info?.status;
  if (status !== 'allowed' && status !== 'allowed_warning' && status !== 'rejected') return null;
  const zera = info!.resetsAt;
  // Segundos desde 1970; hora absurda (antes de 2020 ou depois de 2100) não é hora.
  const zeraEm = typeof zera === 'number' && Number.isFinite(zera) && zera > 1_577_836_800 && zera < 4_102_444_800 ? new Date(zera * 1000).toISOString() : null;
  return { situacao: status === 'rejected' ? 'cortado' : status === 'allowed_warning' ? 'aviso' : 'livre', janela: janelaDe(info!.rateLimitType), zeraEm };
}

/** A mensagem do Claude (não a de um subagente) veio com o erro de limite. */
export const ehFalaDeLimite = (m: MensagemSdk): boolean => m.type === 'assistant' && !m.parent_tool_use_id && m.error === 'rate_limit';

/** O `result` com erro cujo texto é o do limite de uso. */
export function ehResultadoDeLimite(m: MensagemSdk): boolean {
  if (m.type !== 'result') return false;
  if (ehTextoDeLimite(m.result)) return true;
  return Array.isArray(m.errors) && m.errors.some(ehTextoDeLimite);
}
