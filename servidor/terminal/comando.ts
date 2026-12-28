// O que o terminal do cartão roda: `claude --resume <sessão>` na conta, na pasta e no modelo do assunto ou, em modo
// simular e na demonstração, o programa inofensivo do repositório (eco.ts). Nada passa por shell: o programa e cada
// argumento vão direto ao `exec` do ajudante.

import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { ModoPermissao } from '../../compartilhado/tipos.ts';
import { MODOS_DO_QUADRO, modoNaLeitura } from '../../compartilhado/modos.ts';
import { SEM_O_PROJETO } from '../acoes/terminal.ts';
import { ehUuid } from '../processos.ts';
import { ambienteDaConta, type ContaDoAmbiente } from '../contas/ambiente.ts';
import { FERRAMENTAS_DE_ESCRITA } from '../sessoes/gerente.ts';

export type ProgramaDoTerminal = { comando: string; args: string[] };

const MODELO = /^[\w.:[\]-]{1,80}$/;
const MODOS: readonly ModoPermissao[] = MODOS_DO_QUADRO;

/**
 * `claude --resume <id>`, no mesmo modelo e no mesmo modo de permissão da sessão do Quadro. O modo é sempre um dos
 * que o Quadro oferece (nunca `bypassPermissions` nem `dontAsk`). A filha de leitura continua sem as ferramentas de
 * escrita e sem "aceitar edições": ela roda na pasta do pai. O automático vira "pedir permissão": a guarda do Quadro
 * (a sessão não escreve nos próprios settings) é um gancho do SDK e não existe no `claude` interativo; no terminal, a
 * pessoa liga o automático ela mesma (Shift+Tab), à vista. `semProjeto`: a pasta não é de confiança, e nada dela é lido
 * (`SEM_O_PROJETO`).
 */
export function comandoDoClaude(o: { claude: string; sessionId: string; modelo?: string | null; modo?: ModoPermissao; leitura?: boolean; semProjeto?: boolean }): ProgramaDoTerminal {
  if (!ehUuid(o.sessionId)) throw new Error('o id da sessão não é um UUID');
  const args = [...(o.semProjeto ? SEM_O_PROJETO : []), '--resume', o.sessionId];
  if (o.modelo) {
    if (!MODELO.test(o.modelo)) throw new Error('nome de modelo inválido');
    args.push('--model', o.modelo);
  }
  const modo = o.modo && MODOS.includes(o.modo) ? o.modo : 'default';
  args.push('--permission-mode', modo === 'auto' ? 'default' : o.leitura ? modoNaLeitura(modo) : modo);
  if (o.leitura) args.push('--disallowedTools', FERRAMENTAS_DE_ESCRITA.join(','));
  return { comando: o.claude, args };
}

/**
 * O binário do Claude Code que vem no pacote do SDK para esta plataforma (o mesmo das sessões do fio); null: não achei.
 * É a última saída do terminal, quando a busca do `claude` da pessoa (`acharClaude`, em acoes/binario.ts) não acha nenhum.
 */
export function claudeDoSdk(): string | null {
  const requerer = createRequire(import.meta.url);
  const plataformas = process.platform === 'linux' ? [`linux-${process.arch}`, `linux-${process.arch}-musl`] : [`${process.platform}-${process.arch}`];
  for (const plataforma of plataformas) {
    try {
      const binario = path.join(path.dirname(requerer.resolve(`@anthropic-ai/claude-agent-sdk-${plataforma}/package.json`)), 'claude');
      if (existsSync(binario)) return binario;
    } catch {
      // o pacote desta plataforma não está instalado
    }
  }
  return null;
}

/** O programa do terminal simulado: o Node deste servidor rodando `eco.ts`. */
export function comandoSimulado(): ProgramaDoTerminal {
  return { comando: process.execPath, args: [path.join(import.meta.dirname, 'eco.ts')] };
}

/**
 * O ambiente do programa: o do servidor sem nenhuma variável de credencial ou de rota do Claude, com o
 * `CLAUDE_CONFIG_DIR` da conta (ou sem ele, para a pasta padrão) e um terminal que o xterm.js entende.
 */
export function ambienteDoTerminal(base: NodeJS.ProcessEnv, conta: ContaDoAmbiente): Record<string, string> {
  return { ...ambienteDaConta(conta, base), TERM: 'xterm-256color', COLORTERM: 'truecolor' };
}
