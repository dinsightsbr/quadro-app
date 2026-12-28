// "Rodar no terminal": o que, de um bloco de código de uma mensagem do Claude, pode ser escrito no terminal de comandos
// do assunto. O texto vem do modelo: é dado de fora. O Quadro só o escreve na linha do shell, sem Enter, e quem aperta
// Enter é a pessoa. Por isso só serve um comando de uma linha, sem caractere de controle: uma quebra de linha seria um
// Enter, e um Tab, um Esc ou um Ctrl+C agiriam no terminal. A conferência (`recusaDoComando`) é a mesma na tela, que
// decide se oferece o botão, e no servidor, que não confia na tela.

import { CONTROLE, DIRECAO, SEM_DESENHO } from './invisiveis.ts';

/** As linguagens de bloco que valem como shell. */
export const LINGUAGENS_DE_SHELL: readonly string[] = ['sh', 'bash', 'zsh', 'shell', 'console'];
/** O maior comando que o Quadro escreve no terminal. */
export const MAX_COMANDO = 4000;

export const ehBlocoDeShell = (lang: string | null | undefined): boolean => typeof lang === 'string' && LINGUAGENS_DE_SHELL.includes(lang.trim().toLowerCase());

/** Por que este texto não pode ser escrito no terminal (null: pode). */
export function recusaDoComando(comando: unknown): string | null {
  if (typeof comando !== 'string' || comando.trim() === '') return 'o comando está vazio';
  if (/[\n\r]/.test(comando)) return 'o comando tem mais de uma linha, e o Quadro só escreve uma, sem Enter';
  if (CONTROLE.test(comando)) return 'o comando tem caractere de controle (Tab, Esc ou outro) e não pode ir para o terminal';
  if (DIRECAO.test(comando)) return 'o comando tem marca de direção de texto escondida e não pode ir para o terminal';
  if (SEM_DESENHO.test(comando)) return 'o comando tem caractere invisível e não pode ir para o terminal';
  if (comando.length > MAX_COMANDO) return `o comando passa de ${MAX_COMANDO.toLocaleString('pt-BR')} caracteres`;
  return null;
}

export type ComandoDoBloco = { comando: string; motivo?: undefined } | { comando?: undefined; motivo: string };

/** O prompt de exemplo no começo da linha (`$ npm test`, `% npm test`): não faz parte do comando. */
const PROMPT = /^\s*[$%]\s+(?=\S)/;
/** O que o leitor simples de aspas não acompanha: com isto no bloco, nada é juntado nem tirado. */
const COMPLICADO = /\$\(|`|\$'|<</;

/**
 * As linhas lógicas de um texto de shell simples: a linha quebrada com `\` no fim é juntada (fora de aspas simples e de
 * comentário, como o shell faz) e o comentário sai (o zsh interativo, o shell do macOS, não trata `#` como comentário: o
 * texto dele viraria argumento do comando). null: há uma quebra de linha dentro de aspas, e o comando não cabe numa linha.
 */
function linhasLogicas(texto: string): string[] | null {
  const linhas: string[] = [];
  let atual = '';
  let aspas: "'" | '"' | null = null;
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i]!;
    const proximo = texto[i + 1];
    if (aspas === "'") {
      if (c === '\n') return null;
      if (c === "'") aspas = null;
      atual += c;
    } else if (c === '\\' && proximo === '\n') {
      // Continuação: a barra e a quebra somem, dentro e fora das aspas duplas.
      i += 1;
    } else if (c === '\\' && proximo !== undefined) {
      atual += c + proximo;
      i += 1;
    } else if (aspas === '"') {
      if (c === '\n') return null;
      if (c === '"') aspas = null;
      atual += c;
    } else if (c === '\n') {
      linhas.push(atual);
      atual = '';
    } else if (c === '#' && (atual === '' || /\s$/.test(atual))) {
      // Comentário até o fim da linha (a barra no fim dele não continua nada).
      while (i + 1 < texto.length && texto[i + 1] !== '\n') i += 1;
    } else {
      if (c === "'" || c === '"') aspas = c;
      atual += c;
    }
  }
  if (aspas) return null;
  linhas.push(atual);
  return linhas.map((l) => l.trim()).filter(Boolean);
}

const VARIOS = (n: number) => `O bloco tem ${n} comandos, e o Quadro só escreve um, sem Enter. Copie o bloco e cole no terminal.`;

/**
 * O comando de um bloco de código de shell de uma mensagem do Claude: a única linha de comando do bloco. Linhas vazias
 * e comentários saem; o prompt de exemplo (`$ `) sai; no bloco `console` com prompt, o que não tem prompt é a saída do
 * comando. Com mais de um comando (ou um que não cabe numa linha), o bloco fica só com "Copiar", e `motivo` diz por quê.
 */
export function comandoDoBloco(texto: string, lang: string | null): ComandoDoBloco {
  if (!ehBlocoDeShell(lang)) return { motivo: 'Só blocos de shell (sh, bash, zsh, shell ou console) vão para o terminal.' };
  let linhas = texto.replace(/\r\n?/g, '\n').split('\n');
  const comPrompt = linhas.some((l) => PROMPT.test(l));
  if (comPrompt && lang!.trim().toLowerCase() === 'console') {
    // Sessão de terminal copiada: só as linhas com prompt são comandos (e as que continuam uma linha com `\`).
    const comandos: string[] = [];
    let continua = false;
    for (const l of linhas) {
      if (PROMPT.test(l)) comandos.push(l.replace(PROMPT, ''));
      else if (continua) comandos.push(l.replace(/^\s*>\s?/, ''));
      else continue;
      continua = /(^|[^\\])(\\\\)*\\$/.test(l);
    }
    linhas = comandos;
  } else linhas = linhas.map((l) => l.replace(PROMPT, ''));
  const junto = linhas.join('\n');
  let logicas: string[];
  if (COMPLICADO.test(junto)) {
    // Substituição de comando, heredoc ou aspas `$'…'`: o texto vai como está, e só se for uma linha.
    logicas = linhas.map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    if (logicas.length > 1) return { motivo: 'O bloco não cabe numa linha (tem mais de um comando, ou um comando de várias linhas). Copie o bloco e cole no terminal.' };
  } else {
    const lidas = linhasLogicas(junto);
    if (lidas === null) return { motivo: 'O comando tem uma quebra de linha dentro de aspas e não cabe numa linha. Copie o bloco e cole no terminal.' };
    logicas = lidas;
  }
  if (logicas.length === 0) return { motivo: 'O bloco não tem comando (só comentário ou saída).' };
  if (logicas.length > 1) return { motivo: VARIOS(logicas.length) };
  const comando = logicas[0]!;
  const recusa = recusaDoComando(comando);
  return recusa ? { motivo: `Não vai para o terminal: ${recusa}.` } : { comando };
}
