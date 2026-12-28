// O arquivo de credencial que a pessoa guarda para o Quadro (a chave de uma conta API):
// onde fica e as conferências antes de ler. Um arquivo por conta numa pasta `0700`, cada um `0600`, arquivo comum do
// mesmo usuário, sem link. O valor só existe no retorno `ok`, e só quem monta o ambiente do processo o usa
// (contas/ambiente.ts e contas/chaveApi.ts): nada daqui o põe em log, erro ou outro arquivo.

import fs from 'node:fs';
import path from 'node:path';

/** O que uma credencial pode ter: caracteres visíveis, sem espaço. */
export const FORMA = /^[\x21-\x7e]+$/;
export const TAMANHO_MAXIMO = 4096;

/**
 * A pasta das chaves: `QUADRO_CHAVES` (caminho absoluto ou começando com `~/`; `0` desliga) ou `chaves`, na pasta de
 * configuração do Quadro (`~/.config/quadro-app`). Sem HOME nem QUADRO_CHAVES no ambiente, não há pasta (e nenhuma chave).
 */
export function pastaDeChaves(base: NodeJS.ProcessEnv): string | null {
  const home = base.HOME?.trim() || null;
  const v = base.QUADRO_CHAVES?.trim();
  if (v === '0') return null;
  if (v) {
    if (v.startsWith('~/')) return home ? path.join(home, v.slice(2)) : null;
    return path.isAbsolute(v) ? v : null;
  }
  const xdg = base.XDG_CONFIG_HOME;
  if (xdg && path.isAbsolute(xdg)) return path.join(xdg, 'quadro-app', 'chaves');
  return home ? path.join(home, '.config', 'quadro-app', 'chaves') : null;
}

export type Guardado = { estado: 'nenhum' } | { estado: 'recusado'; arquivo: string; motivo: string } | { estado: 'ok'; arquivo: string; valor: string; gravadoEm: Date };

export const NENHUM: Guardado = { estado: 'nenhum' };
export const meuUid = (): number | null => (typeof process.getuid === 'function' ? process.getuid() : null);
export const codigo = (e: unknown): string | undefined => (e as NodeJS.ErrnoException | null)?.code;

/** A pasta das chaves passa nas conferências? Devolve o motivo da recusa, `ausente`, ou null (serve). */
export function recusaDaPasta(pasta: string): string | 'ausente' | null {
  const uid = meuUid();
  let p: fs.Stats;
  try {
    p = fs.lstatSync(pasta);
  } catch (e) {
    return codigo(e) === 'ENOENT' || codigo(e) === 'ENOTDIR' ? 'ausente' : `não consegui ler a pasta de chaves (${codigo(e) ?? 'erro'})`;
  }
  if (!p.isDirectory()) return 'a pasta de chaves não é uma pasta (link não vale)';
  if (uid !== null && p.uid !== uid) return 'a pasta de chaves não é do usuário do Quadro';
  if (p.mode & 0o077) return `a pasta de chaves tem permissão além de 0700 (${(p.mode & 0o777).toString(8)})`;
  return null;
}

/**
 * Lê e confere o arquivo `nome` da pasta de chaves. `oQue`: como os motivos chamam o conteúdo ("do token", "da chave").
 * `semValor`: só as conferências, sem ler o conteúdo (o `valor` volta vazio): para dizer "configurada" sem tocar no segredo.
 */
export function lerGuardado(pasta: string | null, nome: string, oQue: { de: string; um: string }, o: { semValor?: boolean } = {}): Guardado {
  if (!pasta) return NENHUM;
  const arquivo = path.join(pasta, nome);
  const recusa = (motivo: string): Guardado => ({ estado: 'recusado', arquivo, motivo });
  const uid = meuUid();

  const daPasta = recusaDaPasta(pasta);
  if (daPasta === 'ausente') return NENHUM;
  if (daPasta) return recusa(daPasta);

  let fd: number;
  try {
    // Sem seguir link e sem travar num FIFO.
    fd = fs.openSync(arquivo, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  } catch (e) {
    if (codigo(e) === 'ENOENT') return NENHUM;
    if (codigo(e) === 'ELOOP' || codigo(e) === 'EMLINK') return recusa(`o arquivo ${oQue.de} é um link; precisa ser um arquivo comum`);
    return recusa(`não consegui abrir o arquivo ${oQue.de} (${codigo(e) ?? 'erro'})`);
  }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return recusa(`o arquivo ${oQue.de} não é um arquivo comum`);
    if (uid !== null && st.uid !== uid) return recusa(`o arquivo ${oQue.de} não é do usuário do Quadro`);
    if (st.mode & 0o177) return recusa(`o arquivo ${oQue.de} tem permissão além de 0600 (${(st.mode & 0o777).toString(8)})`);
    if (st.size > TAMANHO_MAXIMO) return recusa(`o arquivo ${oQue.de} é grande demais para ser ${oQue.um}`);
    if (st.size === 0) return recusa(`o arquivo ${oQue.de} está vazio`);
    if (o.semValor) return { estado: 'ok', arquivo, valor: '', gravadoEm: st.mtime };
    const valor = fs.readFileSync(fd, 'utf8').trim();
    if (!valor) return recusa(`o arquivo ${oQue.de} está vazio`);
    if (!FORMA.test(valor)) return recusa(`o conteúdo do arquivo não parece ${oQue.um} (tem espaço ou caractere de controle no meio)`);
    return { estado: 'ok', arquivo, valor, gravadoEm: st.mtime };
  } catch (e) {
    return recusa(`não consegui ler o arquivo ${oQue.de} (${codigo(e) ?? 'erro'})`);
  } finally {
    fs.closeSync(fd);
  }
}
