// Os modos de permissão que o Quadro oferece às sessões dele, num lugar só (servidor, terminal, passagem e tela).
// Nunca `bypassPermissions` nem `dontAsk`. O `auto` é o modo automático do Claude Code: um classificador aprova ou nega cada
// chamada e, quando não decide, pergunta à pessoa. Só vale quando ela o escolhe. A guarda do Quadro (o gancho
// `PreToolUse` de `servidor/sessoes/sdk.ts`) vale antes dele.

import type { ModoPermissao } from './tipos.ts';

export const MODOS_DO_QUADRO: readonly ModoPermissao[] = ['default', 'acceptEdits', 'plan', 'auto'];

/** O modo dos assuntos novos (e das filhas que escrevem): pede permissão para comandos e escritas. */
export const MODO_PADRAO: ModoPermissao = 'default';

export const ehModoDoQuadro = (v: unknown): v is ModoPermissao => typeof v === 'string' && (MODOS_DO_QUADRO as readonly string[]).includes(v);

/** A filha de leitura roda na pasta do pai: nem aceitar edições nem o automático (que aprovaria um `Bash` que grava). */
export const modoNaLeitura = (m: ModoPermissao): ModoPermissao => (m === 'acceptEdits' || m === 'auto' ? 'default' : m);
