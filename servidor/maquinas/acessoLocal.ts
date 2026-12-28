// O token local: um arquivo 0600 da pasta de dados. Qualquer processo desta máquina alcança 127.0.0.1; só quem roda como a
// pessoa lê o arquivo. É com ele que os scripts daqui falam com `/api`. O navegador nunca o recebe: ele entra por uma
// sessão própria (servidor/entrada.ts). As outras máquinas chegam pelas rotas `/par/*`, com o token do par.
//
// O token é sorteado a cada partida e em `npm run entrar -- --sair-de-todos`: o que vazou deixa de valer. Só os scripts
// (scripts/pedirAoQuadro.ts) leem o arquivo, e a cada pedido.

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { iguais } from './pareamento.ts';

const FORMATO = /^[A-Za-z0-9_-]{43}$/;

export const sortearTokenLocal = (): string => crypto.randomBytes(32).toString('base64url');

/** Grava o token no lugar do anterior, com o arquivo nascendo 0600 (o modo do antigo, ou um link no lugar dele, não importa). */
export async function gravarTokenLocal(arquivo: string, token: string): Promise<void> {
  await fs.mkdir(path.dirname(arquivo), { recursive: true, mode: 0o700 });
  const novo = `${arquivo}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    await fs.writeFile(novo, `${token}\n`, { mode: 0o600, flag: 'wx' });
    await fs.chmod(novo, 0o600);
    await fs.rename(novo, arquivo);
  } catch (e) {
    await fs.rm(novo, { force: true });
    throw e;
  }
}

/** O token de um cabeçalho `Authorization: Bearer <token>`; vazio quando não há. */
export function bearer(cabecalho: string | string[] | undefined): string {
  const m = typeof cabecalho === 'string' ? /^Bearer ([A-Za-z0-9_-]{1,200})$/.exec(cabecalho) : null;
  return m ? m[1]! : '';
}

export function tokenLocalConfere(cabecalho: string | string[] | undefined, token: string): boolean {
  const apresentado = bearer(cabecalho);
  return apresentado !== '' && iguais(apresentado, token);
}

/** O token local para um script desta máquina falar com o Quadro dela; vazio quando o servidor nunca subiu aqui. Só lê. */
export async function tokenLocalParaPedido(cfg: { arquivoTokenLocal: string }): Promise<string> {
  const lido = (await fs.readFile(cfg.arquivoTokenLocal, 'utf8').catch(() => '')).trim();
  return FORMATO.test(lido) ? lido : '';
}
