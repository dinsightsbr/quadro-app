// O ambiente de todo `claude` que o Quadro lança com a conta de alguém: o do servidor sem nenhuma credencial
// (sessoes/ambiente.ts), mais o CLAUDE_CONFIG_DIR da conta. A conta de assinatura vale pelo login que já está na pasta
// dela: o Quadro não lê nem passa credencial nenhuma.
//
// A conta API é a exceção: a chave dela (`<id>.chave`, contas/chaveApi.ts) só sai daqui, como ANTHROPIC_API_KEY no
// ambiente do processo da sessão daquela conta, que roda numa CLAUDE_CONFIG_DIR do Quadro, sem login. O valor nunca vai
// para log, mensagem de erro, resposta da API, evento nem outro arquivo. Conta API sem chave boa não abre sessão.

import { ambienteLimpo } from '../sessoes/ambiente.ts';
import { lerChave } from './chaveApi.ts';

/** A conta, como os lançadores a conhecem. null: a conta padrão (`~/.claude`). `api`: a credencial é a chave da API. */
export type ContaDoAmbiente = { id: string; pasta: string; api?: boolean } | null;

/** O ambiente para rodar o `claude` da conta: o do servidor sem credencial nem rota do Claude e o CLAUDE_CONFIG_DIR dela. */
export function ambienteDaConta(conta: ContaDoAmbiente, base: NodeJS.ProcessEnv): Record<string, string> {
  return conta?.api ? ambienteDaContaApi(conta, base) : ambienteLimpo(base, conta?.pasta ?? null);
}

/** A sessão de uma conta API sem a chave não abre: sem ela, o Claude Code procuraria outro login. */
export class ErroSemChave extends Error {}

/**
 * O ambiente da sessão de uma conta API: o do servidor sem credencial nem rota do Claude, a pasta de configuração própria
 * da conta (do Quadro, vazia de login), a chave em `ANTHROPIC_API_KEY` e o `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`, com que o
 * Claude Code tira a chave do ambiente do que a sessão roda (Bash, hooks, MCP): um `env` pedido pelo modelo não a traz
 * para a conversa. Nenhuma outra `ANTHROPIC_*` nem `CLAUDE*`. Sem a chave (arquivo ausente ou recusado), lança
 * `ErroSemChave`, sem o valor.
 */
function ambienteDaContaApi(conta: { id: string; pasta: string }, base: NodeJS.ProcessEnv): Record<string, string> {
  const chave = lerChave(conta.id, base);
  if (chave.estado !== 'ok') throw new ErroSemChave(`a conta API ${conta.id} está sem chave${chave.estado === 'recusado' ? `: ${chave.motivo}` : ''}`);
  const env = ambienteLimpo(base, conta.pasta);
  env.ANTHROPIC_API_KEY = chave.valor;
  env.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB = '1';
  return env;
}

/** A chave da API que a sessão leva no ambiente (só a de conta API leva); null nas outras. Só para tirá-la do que a sessão emite. */
export const chaveDoAmbiente = (env: Record<string, string | undefined>): string | null => env.ANTHROPIC_API_KEY || null;

/**
 * Tira de um texto (mensagem de erro, saída de erro do processo) a chave da API que está no ambiente dado. Defesa a mais:
 * o `claude` não a imprime, mas um erro que viesse com ela não chega à tela nem ao log.
 */
export function semSegredo(texto: string, env: Record<string, string | undefined>): string {
  return env.ANTHROPIC_API_KEY ? texto.replaceAll(env.ANTHROPIC_API_KEY, '[chave]') : texto;
}
