// O arquivo das máquinas pareadas (`maquinas.json`), sempre com permissão 0600. Guarda os tokens entre
// servidores: nunca vai para o navegador, para o log nem para o contrato da API.

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/** Máquina a que este servidor se liga: o Host do ~/.ssh/config, o soquete Unix de lá e o token. */
export type MaquinaPareada = { id: string; nome: string; host: string; soquete: string; token: string };
/** Servidor que pode chamar este. O token dele vale para tudo o que o par faz. */
export type Par = { nome: string; token: string; desde: string };
export type Cofre = { maquinas: MaquinaPareada[]; pares: Par[] };

const texto = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
/**
 * Todo par vale para tudo. Um registro que diz outra coisa (`escopo` presente e diferente de `completo`) foi dado com menos
 * poder do que isso: é descartado, e nunca vira completo.
 */
const valeParaTudo = (r: Record<string, unknown>): boolean => r.escopo === undefined || r.escopo === 'completo';
const lista = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((i): i is Record<string, unknown> => Boolean(i) && typeof i === 'object') : [];

/**
 * Arquivo ausente é cofre vazio. Registro sem `soquete` ou com `escopo` restrito é ignorado: é preciso parear de novo.
 * Arquivo que não dá para ler é erro: "não sei" nunca vira "ninguém pareado".
 * Toda leitura confere a permissão: cofre aberto para outros usuários (um backup restaurado com 0644) volta
 * para 0600 antes de ser usado, e é recusado se não der para fechar.
 */
export async function lerCofre(arquivo: string, fechar: (arquivo: string, modo: number) => Promise<void> = fs.chmod): Promise<Cofre> {
  let modo: number;
  try {
    modo = (await fs.stat(arquivo)).mode;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { maquinas: [], pares: [] };
    throw new Error('Não consegui ler o arquivo das máquinas pareadas.');
  }
  if ((modo & 0o077) !== 0) {
    try {
      await fechar(arquivo, 0o600);
    } catch {
      throw new Error('O arquivo das máquinas pareadas está com permissão aberta para outros usuários e não consegui fechar em 0600.');
    }
  }
  let bruto: unknown;
  try {
    bruto = JSON.parse(await fs.readFile(arquivo, 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { maquinas: [], pares: [] };
    throw new Error('Não consegui ler o arquivo das máquinas pareadas.');
  }
  const o = (bruto && typeof bruto === 'object' ? bruto : {}) as { maquinas?: unknown; pares?: unknown };
  return {
    maquinas: lista(o.maquinas)
      .filter((m) => texto(m.id) && texto(m.nome) && texto(m.host) && texto(m.soquete) && texto(m.token) && valeParaTudo(m))
      .map((m) => ({ id: m.id as string, nome: m.nome as string, host: m.host as string, soquete: m.soquete as string, token: m.token as string })),
    pares: lista(o.pares)
      .filter((p) => texto(p.nome) && texto(p.token) && valeParaTudo(p))
      .map((p) => ({ nome: p.nome as string, token: p.token as string, desde: texto(p.desde) ? p.desde : '' })),
  };
}

/** Grava num arquivo novo, já com 0600, e troca pelo antigo: o cofre nunca fica legível por outros. */
export async function gravarCofre(arquivo: string, cofre: Cofre): Promise<void> {
  await fs.mkdir(path.dirname(arquivo), { recursive: true });
  const novo = `${arquivo}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    await fs.writeFile(novo, `${JSON.stringify(cofre, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await fs.chmod(novo, 0o600);
    await fs.rename(novo, arquivo);
  } catch (e) {
    await fs.rm(novo, { force: true });
    throw e;
  }
}
