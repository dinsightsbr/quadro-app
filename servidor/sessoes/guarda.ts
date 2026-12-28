// A guarda das sessões do Quadro: a sessão não sobe a própria permissão. Um pedido para ligar o `bypassPermissions` no
// `.claude/settings.local.json` do worktree passa fácil quando se aprovam vários em seguida. Por isso, escrever nos
// arquivos de permissões do Claude Code (o `.claude/settings*.json` do worktree e o `~/.claude*/settings*.json` das
// contas) é recusado antes do modo de permissão decidir. O gancho `PreToolUse` do adaptador do SDK (`sdk.ts`) chama
// esta guarda em todo modo, também no automático, e o `canUseTool` confere de novo. A pessoa continua editando esses
// arquivos à mão. O `.mcp.json` entra na mesma regra: ele diz que programas a próxima sessão abre. O caminho vale depois
// de seguir os links, para o mesmo arquivo com outro nome não passar. Do `Bash`, a leitura é por padrões (o comando cita
// o arquivo e algo que escreve): é uma trava contra o acidente, não um sandbox.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const MENSAGEM_PERMISSOES = 'a sessão não muda as próprias permissões; troque o modo no Quadro';

type Onde = { cwd: string; home?: string };

/** As ferramentas que gravam arquivo e o campo do caminho de cada uma. */
const ALVO_DA_ESCRITA: Record<string, string> = { Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };

const SETTINGS = /^settings[^/\\]*\.json$/;
const MAX_LINKS = 40;

/** O nome como o disco do macOS o compara: sem caixa, sem variante de letra e sem os caracteres que ele ignora. */
const comoODisco = (nome: string) => nome.normalize('NFKC').replace(/[\u{200b}-\u{200f}\u{202a}-\u{202e}\u{2060}-\u{206f}\u{feff}]/gu, '').toUpperCase().toLowerCase();

/**
 * O arquivo em que o sistema gravaria: cada pedaço do caminho com o link seguido, também o link que aponta para o que
 * ainda não existe (gravar nele cria o alvo). O que não existe fica como está. null: links demais, não dá para saber.
 */
function caminhoDeVerdade(absoluto: string): string | null {
  let feito = path.parse(absoluto).root;
  const falta = absoluto.split(path.sep).filter(Boolean);
  for (let links = 0; falta.length; ) {
    const parte = falta.shift()!;
    if (parte === '.') continue;
    if (parte === '..') {
      feito = path.dirname(feito);
      continue;
    }
    const atual = path.join(feito, parte);
    let alvo: string | null = null;
    try {
      alvo = fs.readlinkSync(atual);
    } catch {
      // não é link, ou não existe
    }
    if (alvo === null) {
      feito = atual;
      continue;
    }
    if ((links += 1) > MAX_LINKS) return null;
    if (path.isAbsolute(alvo)) feito = path.parse(alvo).root;
    falta.unshift(...alvo.split(path.sep).filter(Boolean));
  }
  return feito;
}

function ehDePermissoes(absoluto: string): boolean {
  const nome = comoODisco(path.basename(absoluto));
  return nome === '.mcp.json' || (comoODisco(path.basename(path.dirname(absoluto))).startsWith('.claude') && SETTINGS.test(nome));
}

/** Os arquivos de permissões que valem para `cwd`, no lugar de verdade: a `.claude` do projeto pode ser um link para outra pasta. */
function lugaresDeVerdade(cwd: string): { pastas: Set<string>; arquivos: Set<string> } {
  const r = { pastas: new Set<string>(), arquivos: new Set<string>() };
  for (let p = path.resolve(cwd); ; p = path.dirname(p)) {
    const pasta = path.join(p, '.claude');
    const real = caminhoDeVerdade(pasta);
    if (real) r.pastas.add(comoODisco(real));
    for (const arquivo of [path.join(pasta, 'settings.json'), path.join(pasta, 'settings.local.json'), path.join(p, '.mcp.json')]) {
      const de = caminhoDeVerdade(arquivo);
      if (de) r.arquivos.add(comoODisco(de));
    }
    if (path.dirname(p) === p) return r;
  }
}

/**
 * `settings*.json` numa pasta `.claude*`, ou um `.mcp.json`, depois de resolver `~`, `.`, `..` e os links. Sem diferença
 * de caixa, como o disco do macOS. O `..` depois de um link tem duas leituras (a do texto e a do sistema): valem as duas.
 */
export function ehArquivoDePermissoes(caminho: string, onde: Onde): boolean {
  const home = onde.home ?? os.homedir();
  const expandido = caminho === '~' || caminho.startsWith('~/') ? path.join(home, caminho.slice(1)) : caminho;
  const semTexto = path.isAbsolute(expandido) ? expandido : `${onde.cwd}${path.sep}${expandido}`;
  const absoluto = path.resolve(onde.cwd, expandido);
  const reais = [caminhoDeVerdade(absoluto), caminhoDeVerdade(semTexto)];
  if (reais.includes(null) || [absoluto, ...(reais as string[])].some(ehDePermissoes)) return true;
  const { pastas, arquivos } = lugaresDeVerdade(onde.cwd);
  return (reais as string[]).some((r) => arquivos.has(comoODisco(r)) || (pastas.has(comoODisco(path.dirname(r))) && SETTINGS.test(comoODisco(path.basename(r)))));
}

const CITA_CLAUDE = /\.claude/i;
const CITA_MCP = /\.mcp\.json/i;
const CITA_SETTINGS = /settings[^\s'"`/\\;|&<>()]*\.json/i;
/** Redirecionamentos que não gravam arquivo (`2>/dev/null`, `2>&1`): saem antes de procurar um `>`. */
const REDIRECIONA_SEM_GRAVAR = /\d*>>?\s*\/dev\/null|\d*>&\d+/g;
const GRAVA = [
  />/,
  /\b(tee|cp|mv|ln|install|dd|truncate|rm|touch|rsync|chmod|chown|ed|ex|vi|vim|nvim|nano|emacs|python[\d.]*|node|deno|bun|ruby|perl|php|sponge|osascript)\b/i,
  /\bsed\b[^\n;|&]*\s(-[a-z]*i|--in-place)/i,
  /\bgit\s+(checkout|restore|apply|stash|mv|rm|reset)\b/i,
];

/** O comando cita um arquivo de permissões e alguma coisa que grava. */
export function bashEscreveNasPermissoes(comando: string): boolean {
  if (!CITA_MCP.test(comando) && !(CITA_CLAUDE.test(comando) && CITA_SETTINGS.test(comando))) return false;
  const semRuido = comando.replace(REDIRECIONA_SEM_GRAVAR, ' ');
  return GRAVA.some((re) => re.test(semRuido));
}

/**
 * O motivo da recusa, ou null quando a guarda não tem nada contra. Vale em todo modo de permissão: a sessão não
 * escreve nos arquivos que dizem o que ela pode fazer.
 */
export function recusaDaGuarda(ferramenta: string, entrada: Record<string, unknown>, onde: Onde): string | null {
  const campo = ALVO_DA_ESCRITA[ferramenta];
  if (campo) {
    const alvo = entrada[campo];
    if (typeof alvo === 'string' && alvo.trim() && ehArquivoDePermissoes(alvo.trim(), onde)) return `O Quadro recusou ${ferramenta} em ${alvo.trim()}: ${MENSAGEM_PERMISSOES}.`;
    return null;
  }
  if (ferramenta === 'Bash' && typeof entrada.command === 'string' && bashEscreveNasPermissoes(entrada.command)) return `O Quadro recusou este comando, que grava num arquivo de permissões do Claude Code (.claude/settings*.json ou .mcp.json): ${MENSAGEM_PERMISSOES}.`;
  return null;
}
