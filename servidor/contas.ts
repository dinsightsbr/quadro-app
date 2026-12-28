import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PREFIXO_DA_CONTA_API } from '../compartilhado/contaApi.ts';
import type { Conta } from '../compartilhado/tipos.ts';
import { expandirTil, type Config } from './config.ts';

/** Cores das contas, na ordem do cadastro (web/src/estilo/tokens.css). */
const CORES = ['azul', 'roxo', 'verde', 'laranja', 'rosa', 'lima'];

/** O id da conta da pasta que o Claude Code usa sem configuração (`~/.claude`), venha o nome dela de onde vier. */
export const CONTA_PADRAO = 'padrao';

export function siglaDe(nome: string): string {
  const limpo = nome.trim();
  if (!limpo) return '?';
  if (limpo.length <= 3 && limpo === limpo.toUpperCase()) return limpo;
  const letras = limpo.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2) || limpo.slice(0, 2);
  return letras.charAt(0).toUpperCase() + letras.slice(1).toLowerCase();
}

/** O que se lê de cada conta, venha de onde vier: só id, nome e pasta. */
type Item = { id?: unknown; nome?: unknown; pasta?: unknown };

/** `undefined` quando o arquivo não existe ou não é JSON. */
async function lerJson(arquivo: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(arquivo, 'utf8'));
  } catch {
    return undefined;
  }
}

/**
 * A última leitura boa do `accounts.json` de cada pasta do iSessions. O app grava o arquivo enquanto o Quadro lê a cada
 * 5 s: um arquivo que existe mas não é JSON (pela metade) não pode sumir com as contas por uma passada. Arquivo que não
 * existe continua sendo "sem iSessions".
 */
const ultimaBoaDoISessions = new Map<string, unknown>();

async function lerAccountsJson(arquivo: string): Promise<{ valor: unknown; aviso: string | null }> {
  const valor = await lerJson(arquivo);
  if (valor !== undefined) {
    ultimaBoaDoISessions.set(arquivo, valor);
    return { valor, aviso: null };
  }
  const existe = await fs.lstat(arquivo).then(
    () => true,
    () => false,
  );
  if (!existe) {
    ultimaBoaDoISessions.delete(arquivo);
    return { valor: undefined, aviso: null };
  }
  const ultima = ultimaBoaDoISessions.get(arquivo);
  return ultima === undefined ? { valor: undefined, aviso: null } : { valor: ultima, aviso: 'O accounts.json do iSessions não é JSON agora (gravando?): valem as contas da última leitura boa.' };
}

function objetos(lista: unknown): object[] {
  return Array.isArray(lista) ? lista.filter((i): i is object => Boolean(i) && typeof i === 'object') : [];
}

function itensDoISessions(bruto: unknown): Item[] {
  const lista = Array.isArray(bruto) ? bruto : (bruto as { accounts?: unknown } | null)?.accounts;
  return objetos(lista).map((item) => {
    const c = item as { id?: unknown; name?: unknown; source?: { local?: { configDir?: unknown } } };
    return { id: c.id, nome: c.name, pasta: c.source?.local?.configDir };
  });
}

/** Arquivo de contas do Quadro: `{ "contas": [{ "nome": "Trabalho", "pasta": "~/.claude-trabalho", "id": "opcional" }] }`. */
function itensDoArquivo(bruto: unknown): Item[] {
  return objetos((bruto as { contas?: unknown } | null | undefined)?.contas).map((item) => {
    const c = item as Item;
    return { id: c.id, nome: c.nome, pasta: c.pasta };
  });
}

/**
 * Arquivo ausente não é problema (máquina sem contas próprias). Arquivo que existe e não dá para usar vira
 * aviso: "não sei" nunca vira "esta máquina não tem contas".
 */
async function lerArquivoDeContas(arquivo: string): Promise<{ itens: Item[]; aviso?: string }> {
  const semContas = (motivo: string) => ({ itens: [], aviso: `Arquivo de contas ${arquivo}: ${motivo}. Nenhuma conta dele foi carregada.` });
  let texto: string;
  try {
    texto = await fs.readFile(arquivo, 'utf8');
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { itens: [] } : semContas('não consegui ler');
  }
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return semContas('não é JSON válido');
  }
  if (!Array.isArray((bruto as { contas?: unknown } | null)?.contas)) return semContas('falta a lista "contas"');
  return { itens: itensDoArquivo(bruto) };
}

/**
 * Id padrão de uma conta do arquivo escrito à mão: vem da pasta, nunca da posição. Assim, inserir ou tirar
 * uma conta da lista não faz os assuntos gravados com este id retomarem na pasta de outra conta.
 */
function idDaPasta(pasta: string): string {
  const nome = path.basename(pasta).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'pasta';
  return `conta-${nome}-${crypto.createHash('sha256').update(pasta).digest('hex').slice(0, 6)}`;
}

type FonteDeContas = Pick<Config, 'pastaApp' | 'pastasISessions'> & { arquivoContas?: string };

/** A pasta de verdade: dois caminhos que levam à mesma (um link, por exemplo) são uma conta só. */
const pastaReal = (pasta: string): Promise<string> => fs.realpath(pasta).catch(() => pasta);

/**
 * As pastas do Claude Code desta máquina, uma conta para cada: as do `accounts.json` de cada iSessions e, junto, as do
 * arquivo de contas do Quadro. A mesma pasta entra uma vez só, com o nome que veio primeiro. A pasta que o Claude Code usa
 * sem configuração (`~/.claude`) entra sempre: com o nome que o cadastro der ou, sem ele, "Padrão". Ela é uma conta como
 * as outras. Lê só nome, id e pasta; nenhuma credencial. Os avisos dizem o que ficou de fora e por quê.
 *
 * `apelidos`: os outros ids da mesma pasta (o do iSessions para a conta padrão, por exemplo), para achar as leituras de uso.
 */
export async function lerContasComAvisos(cfg: FonteDeContas, home: string): Promise<{ contas: Conta[]; avisos: string[]; apelidos: Map<string, string> }> {
  const contas: Conta[] = [];
  const avisos: string[] = [];
  const apelidos = new Map<string, string>();
  const itens: (Item & { doArquivo: boolean })[] = [];
  for (const pasta of cfg.pastasISessions) {
    const lido = await lerAccountsJson(path.join(pasta, 'accounts.json'));
    if (lido.aviso) avisos.push(lido.aviso);
    itens.push(...itensDoISessions(lido.valor).map((i) => ({ ...i, doArquivo: false })));
  }
  if (cfg.arquivoContas) {
    const lido = await lerArquivoDeContas(cfg.arquivoContas);
    if (lido.aviso) avisos.push(lido.aviso);
    itens.push(...lido.itens.map((i) => ({ ...i, doArquivo: true })));
  }
  const pastaPadrao = path.resolve(cfg.pastaApp);
  const realPadrao = await pastaReal(pastaPadrao);
  const porPasta = new Map<string, Conta>();
  const entrar = (real: string, conta: Omit<Conta, 'sigla' | 'cor'>) => {
    const nova: Conta = { ...conta, sigla: siglaDe(conta.nome), cor: CORES[contas.length % CORES.length]! };
    contas.push(nova);
    porPasta.set(real, nova);
  };
  if (!(await Promise.all(itens.map(async (i) => typeof i.pasta === 'string' && i.pasta !== '' && (await pastaReal(path.resolve(expandirTil(i.pasta, home)))) === realPadrao))).includes(true)) {
    entrar(realPadrao, { id: CONTA_PADRAO, nome: 'Padrão', pasta: pastaPadrao, app: true });
  }
  for (const item of itens) {
    if (typeof item.pasta !== 'string' || !item.pasta) continue;
    const pasta = path.resolve(expandirTil(item.pasta, home));
    const real = await pastaReal(pasta);
    const proprio = typeof item.id === 'string' && item.id ? item.id : null;
    const repetida = porPasta.get(real);
    if (repetida) {
      if (proprio && proprio !== repetida.id && !contas.some((x) => x.id === proprio)) apelidos.set(proprio, repetida.id);
      continue;
    }
    const nome = typeof item.nome === 'string' && item.nome.trim() ? item.nome.trim() : path.basename(pasta);
    if (real === realPadrao) {
      entrar(real, { id: CONTA_PADRAO, nome, pasta: pastaPadrao, app: true });
      if (proprio && proprio !== CONTA_PADRAO) apelidos.set(proprio, CONTA_PADRAO);
      continue;
    }
    const id = proprio ?? idDaPasta(pasta);
    // `api-…` é das contas API do Quadro (o arquivo desse nome na pasta de chaves é uma chave da API).
    if (id.startsWith(PREFIXO_DA_CONTA_API)) {
      avisos.push(`Conta "${nome}" recusada: ids que começam com "${PREFIXO_DA_CONTA_API}" são das contas API do Quadro.`);
      continue;
    }
    if (id === CONTA_PADRAO || contas.some((x) => x.id === id)) {
      avisos.push(`Conta "${nome}" recusada: o id "${id}" ${id === CONTA_PADRAO ? 'é o da pasta ~/.claude' : 'já é de outra conta'}.`);
      continue;
    }
    entrar(real, { id, nome, pasta, app: false });
  }
  return { contas, avisos, apelidos };
}
