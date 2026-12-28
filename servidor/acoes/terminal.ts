// Comandos que o Quadro manda para o Terminal. Tudo o que vem de fora (pasta, id da sessão, texto de
// issue) entra entre aspas simples ou num arquivo: nada é interpretado pelo shell nem pelo AppleScript.

import type { Rodar } from '../exec.ts';
import { hostValido } from '../maquinas/tunel.ts';
import { ehUuid } from '../processos.ts';

/** Erro de uma ação que a pessoa precisa ler (vira a mensagem da resposta). */
export class ErroAcao extends Error {}

export type Terminal = 'Terminal' | 'iTerm';

/** Aspas simples do shell: dentro delas nada é expandido, nem `$`, nem crase, nem quebra de linha. */
export function aspasShell(s: string): string {
  return `'${s.replaceAll("'", `'\\''`)}'`;
}

/** O texto vai ser "digitado" na janela do terminal: um caractere de controle (Ctrl-C, Esc, quebra de linha) agiria lá, por fora das aspas. */
function semControle(rotulo: string, texto: string): void {
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(texto)) throw new ErroAcao(`${rotulo} tem caractere de controle e não pode ir para o Terminal`);
}

function conferirCaminho(rotulo: string, caminho: string): void {
  if (!caminho.startsWith('/')) throw new ErroAcao(`${rotulo} precisa ser um caminho absoluto`);
  semControle(rotulo, caminho);
}

function conferirSessao(sessionId: string): void {
  if (!ehUuid(sessionId)) throw new ErroAcao('o id da sessão não é um UUID');
}

/** Um binário no comando: o nome simples vai como está; qualquer outro caminho, entre aspas. */
function binario(rotulo: string, padrao: string, caminho: string | undefined): string {
  if (!caminho || caminho === padrao) return padrao;
  semControle(rotulo, caminho);
  return aspasShell(caminho);
}

/** A conta e o lugar da linha. */
type Lugar = { cwd: string; pastaConta: string | null; claude?: string };

function prefixo(o: Lugar): string {
  conferirCaminho('a pasta do assunto', o.cwd);
  if (o.pastaConta !== null) conferirCaminho('a pasta da conta', o.pastaConta);
  // Sem conta (pasta padrão do app), a variável é retirada: defini-la muda onde o Claude Code procura o login.
  const ambiente = o.pastaConta === null ? 'env -u CLAUDE_CONFIG_DIR ' : `CLAUDE_CONFIG_DIR=${aspasShell(o.pastaConta)} `;
  return `cd ${aspasShell(o.cwd)} && ${ambiente}${binario('o caminho do claude', 'claude', o.claude)}`;
}

/** O `claude` sem a configuração da pasta, na linha de comando: o mesmo que as sessões do SDK levam sem confiança. */
export const SEM_O_PROJETO: readonly string[] = ['--setting-sources', 'user', '--strict-mcp-config'];

/**
 * `cd <cwd> && CLAUDE_CONFIG_DIR=<conta> claude --resume <id>` (com `--desktop`, passa a sessão ao app do Claude).
 * `semProjeto`: a pasta não é de confiança. O app não recebe opções: lá quem pergunta é ele.
 */
export function comandoRetomar(o: Lugar & { sessionId: string; desktop?: boolean; semProjeto?: boolean }): string {
  conferirSessao(o.sessionId);
  return `${prefixo(o)} ${o.desktop ? '--desktop ' : o.semProjeto ? `${SEM_O_PROJETO.join(' ')} ` : ''}--resume ${o.sessionId}`;
}

// ---------- o terminal daqui na conversa de outra máquina, por ssh ----------

/**
 * O que a máquina do assunto devolve para outra máquina (a que tem o Terminal) abrir a conversa por ssh. São
 * dados, nunca uma linha de shell pronta: quem abre a janela monta o comando com o mesmo `comandoRetomar`.
 */
export type DadosDeRetomada = {
  /** A pasta de onde retomar, na máquina do assunto. */
  pasta: string;
  /** A pasta da conta lá; null é a pasta padrão do Claude Code (`~/.claude`). */
  pastaConta: string | null;
  sessionId: string;
  /** Caminho absoluto do `claude` de lá: o `ssh` sem shell de login não tem o PATH da pessoa (`~/.local/bin`). */
  claude: string;
  /** A pasta é de confiança lá. Sem um sim (também na máquina de versão anterior), o comando não lê a configuração do projeto. */
  confia?: boolean;
};

/**
 * Confere o que veio da outra máquina antes de virar comando. Só os cinco campos passam, com a forma certa:
 * caminhos absolutos, sem caractere de controle, e a sessão que foi pedida. O resto da resposta (um `host`, um
 * `comando` pronto) é ignorado: o host do ssh vem só do pareamento desta máquina. A barra invertida é recusada
 * porque o shell de login de lá pode não ser POSIX (no fish ela escapa dentro das aspas simples).
 */
export function lerDadosDeRetomada(bruto: unknown, sessaoPedida: string): DadosDeRetomada {
  const o = (bruto && typeof bruto === 'object' ? bruto : {}) as Record<string, unknown>;
  const { pasta, pastaConta, sessionId, claude } = o;
  if (typeof pasta !== 'string' || typeof sessionId !== 'string' || typeof claude !== 'string' || (pastaConta !== null && typeof pastaConta !== 'string')) {
    throw new ErroAcao('a resposta não traz a pasta, a conta, a sessão e o caminho do claude');
  }
  conferirSessao(sessaoPedida);
  if (sessionId !== sessaoPedida) throw new ErroAcao('a resposta é de outra sessão');
  const caminhos: [string, string | null][] = [['a pasta do assunto', pasta], ['a pasta da conta', pastaConta], ['o caminho do claude', claude]];
  for (const [rotulo, caminho] of caminhos) {
    if (caminho === null) continue;
    conferirCaminho(rotulo, caminho);
    if (caminho.includes('\\')) throw new ErroAcao(`${rotulo} tem barra invertida e não pode ir para o shell de outra máquina`);
  }
  return { pasta, pastaConta, sessionId, claude, ...(o.confia === true ? { confia: true } : {}) };
}

/**
 * A linha que abre, num terminal daqui, a conversa que está em outra máquina: `ssh -t -- <host> '<comando de lá>'`.
 * O host é o do pareamento, conferido de novo aqui (`hostValido`: nada que o ssh leia como opção nem que o shell
 * interprete) e posto depois de `--`. O comando de lá vai inteiro entre aspas simples: o shell daqui não expande
 * nada dele, e o ssh o entrega como está ao shell de lá.
 */
export function comandoSsh(o: { ssh?: string; host: string; comando: string }): string {
  if (!hostValido(o.host)) throw new ErroAcao('o nome de host SSH da máquina é inválido');
  return `${binario('o caminho do ssh', 'ssh', o.ssh)} -t -- ${o.host} ${aspasShell(o.comando)}`;
}

/**
 * Argumentos do `osascript` para abrir uma janela do terminal e rodar o comando. O comando vai como
 * argumento do script (`item 1 of argv`), e não colado no texto do AppleScript: não há o que escapar.
 */
export function argsOsascript(terminal: Terminal, comando: string): string[] {
  const corpo =
    terminal === 'iTerm'
      ? [
          'tell application "iTerm"',
          'activate',
          'set janela to (create window with default profile)',
          'tell current session of janela to write text (item 1 of argv)',
          'end tell',
        ]
      : ['tell application "Terminal"', 'activate', 'do script (item 1 of argv)', 'end tell'];
  return [...['on run argv', ...corpo, 'end run'].flatMap((linha) => ['-e', linha]), comando];
}

export type AbrirTerminal = (comando: string) => Promise<{ simulado: boolean; comando: string }>;

/** Abre o terminal com o comando. Em modo simular, só devolve o comando que rodaria. */
export async function abrirTerminal(
  d: { rodar: Rodar; simular: boolean; terminal: Terminal; osascript: string },
  comando: string,
): Promise<{ simulado: boolean; comando: string }> {
  if (d.simular) return { simulado: true, comando };
  const r = await d.rodar(d.osascript, argsOsascript(d.terminal, comando), { timeoutMs: 20_000 });
  if (r.codigo !== 0) {
    const motivo = (r.erro || r.saida).trim().split('\n')[0] || `código ${r.codigo}`;
    throw new ErroAcao(`não consegui abrir o ${d.terminal}: ${motivo}`);
  }
  return { simulado: false, comando };
}
