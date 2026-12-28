// A base do ambiente de todo `claude` que o Quadro lança: o do servidor, sem nenhuma variável de credencial ou de rota do
// Claude, mais o CLAUDE_CONFIG_DIR da conta escolhida. Quem lança usa `ambienteDaConta` (contas/ambiente.ts); o login é o
// que já está na pasta da conta.

/** Tudo o que começa assim sai: chaves de API, tokens, endereço de proxy, provedores de nuvem e o CLAUDE_CONFIG_DIR do próprio servidor. */
const PROIBIDAS = /^(ANTHROPIC_|CLAUDE)/i;
const OUTRAS = new Set(['AWS_BEARER_TOKEN_BEDROCK']);

/** `pastaConta` null é a conta padrão (~/.claude): o Claude Code a usa quando não há CLAUDE_CONFIG_DIR. */
export function ambienteLimpo(base: NodeJS.ProcessEnv, pastaConta: string | null): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [nome, valor] of Object.entries(base)) {
    if (valor === undefined || PROIBIDAS.test(nome) || OUTRAS.has(nome)) continue;
    env[nome] = valor;
  }
  if (pastaConta) env.CLAUDE_CONFIG_DIR = pastaConta;
  return env;
}
