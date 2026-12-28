// Em que repositórios a pessoa confia. Uma pasta que veio de outro traz programas que rodam sem ninguém pedir: hooks do
// Claude Code, servidores do `.mcp.json`, plugins, hooks e configuração do git. Sem a confiança, a sessão abre sem a
// configuração do projeto (`sessoes/sdk.ts`) e o git do Quadro só lê, com o que o repositório manda rodar desligado.
//
// A lista fica em `<dados>/confianca.json` (`0600`), pela identidade do repositório. Arquivo ilegível ou estranho: ninguém
// é de confiança.

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ItemQueRoda, PedidoDeConfianca, RepoDeConfianca } from '../compartilhado/confianca.ts';
import { comInvisiveisAVista } from '../compartilhado/invisiveis.ts';
import { gravarAtomico, naFilaDoArquivo } from './arquivos.ts';
import type { OpcoesRodar, Rodar } from './exec.ts';

const MAX_ARQUIVO = 1024 * 1024;
const MAX_ITENS = 100;
const MAX_TEXTO = 600;

// ---------- a identidade do repositório ----------

/**
 * `id`: a pasta comum do git, que os worktrees dividem, ou a própria pasta. `raiz`: o topo do worktree (ou a pasta).
 * `principal`: o checkout principal, quando se sabe.
 */
export type LugarDaPasta = { id: string; raiz: string; principal: string | null };

/** Um arquivo comum e pequeno, como texto; null: não existe ou não serve. */
async function lerPequeno(arquivo: string, max = MAX_ARQUIVO): Promise<string | null> {
  const info = await fs.stat(arquivo).catch(() => null);
  if (!info?.isFile() || info.size > max) return null;
  return fs.readFile(arquivo, 'utf8').catch(() => null);
}

/**
 * A pasta comum de um worktree ligado, só se o repositório também o conhece: o `.git` de um worktree é um arquivo de
 * texto, e uma pasta qualquer pode trazer um que aponte para um repositório de confiança.
 */
async function comumDoWorktree(topo: string): Promise<string | null> {
  const dito = /^gitdir: (.+?)\n*$/.exec((await lerPequeno(path.join(topo, '.git'), 8192)) ?? '')?.[1];
  const pastaGit = dito ? await fs.realpath(path.resolve(topo, dito)).catch(() => null) : null;
  const paraComum = pastaGit ? (await lerPequeno(path.join(pastaGit, 'commondir'), 8192))?.trim() : null;
  const comum = pastaGit && paraComum ? await fs.realpath(path.resolve(pastaGit, paraComum)).catch(() => null) : null;
  if (!pastaGit || !comum || path.dirname(pastaGit) !== path.join(comum, 'worktrees')) return null;
  const volta = (await lerPequeno(path.join(pastaGit, 'gitdir'), 8192))?.trim();
  const topoDaVolta = volta ? await fs.realpath(path.dirname(path.resolve(pastaGit, volta))).catch(() => null) : null;
  return topoDaVolta === topo ? comum : null;
}

/**
 * De que repositório é a pasta, só pelo disco: nenhum git roda antes da resposta. O que não prova de quem é (`.git` que é
 * link, que aponta para outro lugar ou de submódulo) vale pela própria pasta. null: a pasta não existe.
 */
export async function lugarDaPasta(pasta: string): Promise<LugarDaPasta | null> {
  const real = await fs.realpath(pasta).catch(() => null);
  if (!real) return null;
  for (let p = real; ; p = path.dirname(p)) {
    const git = path.join(p, '.git');
    const info = await fs.lstat(git).catch(() => null);
    if (info) {
      const desviado = await fs.lstat(path.join(git, 'commondir')).then(() => true, () => false);
      if (info.isDirectory() && !desviado) return { id: git, raiz: p, principal: p };
      const comum = info.isFile() ? await comumDoWorktree(p) : null;
      if (comum) return { id: comum, raiz: p, principal: path.basename(comum) === '.git' ? path.dirname(comum) : null };
      return { id: p, raiz: p, principal: null };
    }
    if (path.dirname(p) === p) return { id: real, raiz: real, principal: null };
  }
}

// ---------- a lista ----------

export const arquivoDaConfianca = (pastaDados: string): string => path.join(pastaDados, 'confianca.json');

export type Confianca = {
  lugar(pasta: string): Promise<LugarDaPasta | null>;
  /** O repositório desta pasta é de confiança? Pasta que não existe: não. */
  confia(pasta: string): Promise<boolean>;
  temId(id: string): boolean;
  confiar(pasta: string): Promise<LugarDaPasta | null>;
  /** false: não estava na lista. */
  tirar(id: string): Promise<boolean>;
  lista(): RepoDeConfianca[];
};

const pastaDoId = (id: string) => (path.basename(id) === '.git' ? path.dirname(id) : id);

/** O arquivo inteiro ou nada: uma linha estranha derruba a lista toda. */
async function lerLista(arquivo: string): Promise<{ repos: Map<string, string>; aviso: string | null }> {
  const nada = (motivo: string) => ({ repos: new Map<string, string>(), aviso: `${arquivo} ${motivo}: nenhuma pasta vale como de confiança até você responder de novo` });
  const info = await fs.lstat(arquivo).catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? null : ('erro' as const)));
  if (info === null) return { repos: new Map(), aviso: null };
  if (info === 'erro' || !info.isFile() || info.size > MAX_ARQUIVO) return nada('não é um arquivo que eu saiba ler');
  if ((info.mode & 0o077) !== 0 || (process.getuid && info.uid !== process.getuid())) return nada('está aberto a outros usuários ou é de outro');
  try {
    const dados = JSON.parse(await fs.readFile(arquivo, 'utf8')) as { versao?: unknown; repos?: unknown };
    if (dados.versao !== 1 || !Array.isArray(dados.repos)) return nada('tem um formato que não conheço');
    const repos = new Map<string, string>();
    for (const r of dados.repos as { id?: unknown; em?: unknown }[]) {
      if (typeof r?.id !== 'string' || !path.isAbsolute(r.id) || r.id.includes('\0') || path.normalize(r.id) !== r.id || typeof r.em !== 'string') return nada('tem uma linha estranha');
      repos.set(r.id, r.em);
    }
    return { repos, aviso: null };
  } catch {
    return nada('não pôde ser lido');
  }
}

export async function abrirConfianca(o: { arquivo: string; agora: () => number }): Promise<Confianca & { aviso: string | null }> {
  const lida = await lerLista(o.arquivo);
  let repos = lida.repos;
  const gravar = (novos: Map<string, string>) =>
    gravarAtomico(o.arquivo, `${JSON.stringify({ versao: 1, repos: [...novos].map(([id, em]) => ({ id, em })) }, null, 2)}\n`);
  return {
    aviso: lida.aviso,
    lugar: lugarDaPasta,
    temId: (id) => repos.has(id),
    async confia(pasta) {
      const l = await lugarDaPasta(pasta);
      return l !== null && repos.has(l.id);
    },
    async confiar(pasta) {
      const l = await lugarDaPasta(pasta);
      if (!l) return null;
      // Só vale depois de gravada: o que a tela disse que ficou, fica.
      await naFilaDoArquivo(o.arquivo, async () => {
        const novos = new Map(repos).set(l.id, new Date(o.agora()).toISOString());
        await gravar(novos);
        repos = novos;
      });
      return l;
    },
    tirar: (id) =>
      naFilaDoArquivo(o.arquivo, async () => {
        if (!repos.has(id)) return false;
        repos = new Map([...repos].filter(([x]) => x !== id));
        await gravar(repos);
        return true;
      }),
    lista: () => [...repos].map(([id, em]) => ({ id, pasta: pastaDoId(id), em })).sort((a, b) => a.pasta.localeCompare(b.pasta)),
  };
}

// ---------- o git numa pasta sem confiança ----------

/** O que o repositório pode mandar o git rodar numa leitura, desligado. */
const SEM_PROGRAMAS_DO_REPO = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '--no-optional-locks'];
/** Um clone parcial buscaria o objeto que falta, com o `ssh` que o repositório escolheu: nenhum transporte abre. */
const SEM_REDE = { GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1' };
export const GIT_SO_LE = 'esta pasta não é de confiança neste Quadro, e nela o git só lê';

const SO_LEITURA: Record<string, (args: string[]) => boolean> = {
  'rev-parse': () => true,
  'for-each-ref': () => true,
  'merge-base': () => true,
  'ls-files': () => true,
  'check-ref-format': () => true,
  status: () => true,
  'cat-file': (a) => !a.some((x) => /^--(textconv|filters)/.test(x)),
  'symbolic-ref': (a) => a.filter((x) => !x.startsWith('-')).length === 1 && !a.some((x) => /^(-d|--delete|-m)/.test(x)),
  remote: (a) => a[0] === 'get-url',
  worktree: (a) => a[0] === 'list',
  config: (a) => a.some((x) => x === '--list' || x === '--get-regexp'),
};

/** A pasta e o subcomando de uma chamada do git (`-C <pasta>`, `-c <x>` e as opções vêm antes dele). */
function lerChamada(args: string[]): { pasta: string | null; onde: number } {
  let pasta: string | null = null;
  let i = 0;
  for (; i < args.length && args[i]!.startsWith('-'); i += 1) {
    if (args[i] === '-C') pasta = args[(i += 1)] ?? null;
    else if (args[i] === '-c') i += 1;
  }
  return { pasta, onde: i };
}

/**
 * O `git status` passa o arquivo mudado pelo filtro que o repositório configurou (`filter.<nome>.clean`), e não há chave
 * que desligue todos: cada um é desligado pelo nome. null: um nome que não dá para passar na linha de comando.
 */
async function semFiltros(rodar: Rodar, git: string, pasta: string, o: OpcoesRodar): Promise<string[] | null> {
  const r = await rodar(git, [...SEM_PROGRAMAS_DO_REPO, '-C', pasta, 'config', '-z', '--show-scope', '--name-only', '--get-regexp', '^filter\\.'], o);
  if (r.codigo !== 0) return r.codigo === 1 ? [] : null;
  const partes = r.saida.split('\0');
  const nomes = new Set<string>();
  for (let i = 0; i + 1 < partes.length; i += 2) {
    if (partes[i] !== 'local' && partes[i] !== 'worktree') continue;
    nomes.add(partes[i + 1]!.replace(/^filter\./, '').replace(/\.[^.]*$/, ''));
  }
  if ([...nomes].some((n) => /[=\n]/.test(n))) return null;
  return [...nomes].flatMap((n) => ['clean=', 'smudge=', 'process=', 'required=false'].flatMap((x) => ['-c', `filter.${n}.${x}`]));
}

/**
 * O `rodar` do Quadro com a regra da confiança: toda chamada do git numa pasta sem confiança sai com os programas do
 * repositório desligados, e só se for de leitura. Fica no caminho de todas, para nenhuma ação esquecer.
 */
export function rodarComConfianca(d: { rodar: Rodar; git: string; confia: (pasta: string) => Promise<boolean> }): Rodar {
  return async (cmd, args, o = {}) => {
    if (cmd !== d.git) return d.rodar(cmd, args, o);
    const { pasta: dita, onde } = lerChamada(args);
    const pasta = dita !== null ? path.resolve(o.cwd ?? process.cwd(), dita) : o.cwd;
    if (!pasta || (await d.confia(pasta))) return d.rodar(cmd, args, o);
    const [sub = '', ...resto] = args.slice(onde);
    if (!Object.hasOwn(SO_LEITURA, sub) || !SO_LEITURA[sub]!(resto)) return { codigo: 1, saida: '', erro: `fatal: ${GIT_SO_LE}` };
    const fechado: OpcoesRodar = { ...o, ...(o.envExato ? { envExato: { ...o.envExato, ...SEM_REDE } } : { env: { ...o.env, ...SEM_REDE } }) };
    const filtros = sub === 'status' ? await semFiltros(d.rodar, d.git, pasta, fechado) : [];
    if (filtros === null) return { codigo: 1, saida: '', erro: `fatal: ${GIT_SO_LE}, e os filtros dela não puderam ser desligados` };
    // O status de um submódulo roda com a configuração dele: fica só a comparação do commit.
    return d.rodar(cmd, [...SEM_PROGRAMAS_DO_REPO, ...filtros, ...args.slice(0, onde), sub, ...(sub === 'status' ? ['--ignore-submodules=dirty'] : []), ...resto], fechado);
  };
}

// ---------- o que há na pasta que roda sozinho ----------

/** Chaves dos settings do Claude Code cujo valor é um programa. */
const PROGRAMAS_DOS_SETTINGS = /^(statusLine|subagentStatusLine|fileSuggestion|policyHelper|.*(Helper|Command|Script|Refresh|Export))$/;
/** Pastas da `.claude` que o Claude Code carrega: agentes, skills e comandos podem trazer hooks e servidores MCP próprios. */
const PASTAS_DO_CLAUDE = ['agents', 'skills', 'commands', 'plugins', 'workflows', 'routines', 'output-styles'];
/** Chaves da configuração do git que dizem um programa a rodar, ou trocam o endereço de um remoto. */
const PROGRAMAS_DO_GIT =
  /^(core\.(hookspath|fsmonitor|sshcommand|gitproxy|askpass|editor|pager|alternaterefscommand)|sequence\.editor|credential(\..*)?\.helper|filter\..*\.(clean|smudge|process)|diff\.external|diff\..*\.(command|textconv)|merge\..*\.driver|(merge|diff)tool\..*\.cmd|gpg(\..*)?\.program|gpg\.ssh\.defaultkeycommand|remote\..*\.(vcs|uploadpack|receivepack|proxy)|url\..*\.(insteadof|pushinsteadof)|alias\..*)$/i;

type Cru = { tipo: ItemQueRoda['tipo']; origem: string; nome: string; detalhe: string };
const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const comoTexto = (v: unknown): string => (typeof v === 'string' ? v : (JSON.stringify(v) ?? ''));
/** O programa de um hook ou de um servidor MCP, como ele rodaria; sem `command`, o endereço ou o que houver. */
function oQueChama(v: unknown): string {
  const o = objeto(v);
  if (typeof o.command === 'string') return [o.command, ...(Array.isArray(o.args) ? o.args.map(comoTexto) : [])].join(' ');
  return typeof o.url === 'string' ? o.url : comoTexto(v);
}

function dosSettings(origem: string, texto: string): Cru[] {
  const s = objeto(JSON.parse(texto));
  const itens: Cru[] = [];
  const por = (tipo: Cru['tipo'], nome: string, detalhe: string) => itens.push({ tipo, origem, nome, detalhe });
  for (const [evento, grupos] of Object.entries(objeto(s.hooks))) {
    for (const g of Array.isArray(grupos) ? grupos : [grupos]) {
      const hooks = objeto(g).hooks;
      for (const h of Array.isArray(hooks) ? hooks : [g]) por('hook', evento, oQueChama(h));
    }
  }
  for (const [chave, v] of Object.entries(s)) if (PROGRAMAS_DOS_SETTINGS.test(chave)) por('programa', chave, oQueChama(v));
  for (const [nome, v] of Object.entries(objeto(s.enabledPlugins))) if (v !== false) por('plugin', nome, 'ligado pelo projeto');
  for (const [nome, v] of Object.entries(objeto(s.extraKnownMarketplaces))) por('plugin', nome, `de ${comoTexto(objeto(v).source ?? v)}`);
  for (const [nome, v] of Object.entries(objeto(s.env))) por('ambiente', nome, comoTexto(v));
  const p = objeto(s.permissions);
  if (p.defaultMode !== undefined) por('permissao', 'modo', comoTexto(p.defaultMode));
  for (const campo of ['allow', 'additionalDirectories'] as const) if (Array.isArray(p[campo]) && p[campo].length) por('permissao', campo === 'allow' ? 'liberadas sem perguntar' : 'outras pastas', p[campo].map(comoTexto).join(', '));
  if (s.sandbox !== undefined) por('permissao', 'sandbox', comoTexto(s.sandbox));
  return itens;
}

const doMcp = (origem: string, texto: string): Cru[] => Object.entries(objeto(objeto(JSON.parse(texto)).mcpServers)).map(([nome, v]) => ({ tipo: 'mcp', origem, nome, detalhe: oQueChama(v) }));

async function doClaude(pasta: string, raiz: string, home: string): Promise<Cru[]> {
  const itens: Cru[] = [];
  // O Claude Code também lê o que está acima da pasta. A `.claude` da pasta pessoal é a configuração da própria pessoa.
  for (let p = pasta; ; p = path.dirname(p)) {
    if (p !== home) {
      const nome = (rel: string) => (p === raiz || p.startsWith(`${raiz}${path.sep}`) ? path.relative(raiz, path.join(p, rel)) : path.join(p, rel));
      for (const [rel, ler] of [['.claude/settings.json', dosSettings], ['.claude/settings.local.json', dosSettings], ['.mcp.json', doMcp]] as const) {
        const arquivo = path.join(p, rel);
        if (!(await fs.lstat(arquivo).then(() => true, () => false))) continue;
        const texto = await lerPequeno(arquivo);
        try {
          itens.push(...ler(nome(rel), texto ?? ''));
        } catch {
          itens.push({ tipo: 'ilegivel', origem: nome(rel), nome: rel, detalhe: 'não consegui ler: olhe o arquivo antes de confiar' });
        }
      }
      for (const sub of PASTAS_DO_CLAUDE) {
        const dentro = (await fs.readdir(path.join(p, '.claude', sub)).catch(() => [] as string[])).filter((n) => !n.startsWith('.')).sort();
        if (dentro.length) itens.push({ tipo: 'arquivos', origem: nome(`.claude/${sub}`), nome: sub, detalhe: dentro.join(', ') });
      }
    }
    if (path.dirname(p) === p) return itens;
  }
}

/** `rodar`: o de `rodarComConfianca`, para a leitura já sair com os programas do repositório desligados. */
async function doGit(rodar: Rodar, git: string, raiz: string): Promise<Cru[]> {
  const itens: Cru[] = [];
  const cfg = await rodar(git, ['-C', raiz, 'config', '-z', '--show-scope', '--list'], { timeoutMs: 10_000 });
  if (cfg.codigo !== 0) return itens;
  let pastaDosHooks: string | null = null;
  const partes = cfg.saida.split('\0');
  for (let i = 0; i + 1 < partes.length; i += 2) {
    if (partes[i] !== 'local' && partes[i] !== 'worktree') continue;
    const corte = partes[i + 1]!.indexOf('\n');
    const [chave, valor] = corte < 0 ? [partes[i + 1]!, ''] : [partes[i + 1]!.slice(0, corte), partes[i + 1]!.slice(corte + 1)];
    if (/^core\.hookspath$/i.test(chave)) pastaDosHooks = path.resolve(raiz, valor);
    if (!PROGRAMAS_DO_GIT.test(chave) || (/^core\.fsmonitor$/i.test(chave) && /^(true|false|yes|no|on|off|0|1|)$/i.test(valor)) || (/^alias\./i.test(chave) && !valor.startsWith('!'))) continue;
    itens.push({ tipo: 'git', origem: 'git', nome: chave, detalhe: valor });
  }
  const comum = await rodar(git, ['-C', raiz, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { timeoutMs: 10_000 });
  pastaDosHooks ??= comum.codigo === 0 && comum.saida.trim() ? path.join(comum.saida.trim(), 'hooks') : null;
  for (const nome of pastaDosHooks ? (await fs.readdir(pastaDosHooks).catch(() => [] as string[])).sort() : []) {
    if (nome.endsWith('.sample')) continue;
    const info = await fs.stat(path.join(pastaDosHooks!, nome)).catch(() => null);
    if (info?.isFile() && info.mode & 0o111) itens.push({ tipo: 'git', origem: 'git', nome: `hook ${nome}`, detalhe: `${path.join(pastaDosHooks!, nome)} (${info.size} bytes)` });
  }
  return itens;
}

function aVista(texto: string): string {
  const corte = texto.slice(0, MAX_TEXTO);
  return `${comInvisiveisAVista(corte)}${texto.length > corte.length ? ` … (mais ${(texto.length - corte.length).toLocaleString('pt-BR')} caracteres)` : ''}`;
}

/** O que mostrar antes de perguntar. null: a pasta não existe. */
export async function oQueRodaSozinho(d: { rodar: Rodar; git: string; home: string }, pasta: string): Promise<PedidoDeConfianca | null> {
  const lugar = await lugarDaPasta(pasta);
  if (!lugar) return null;
  const home = await fs.realpath(d.home).catch(() => d.home);
  const real = await fs.realpath(pasta);
  const crus = [...(await doClaude(real, lugar.raiz, home)), ...(await doGit(d.rodar, d.git, lugar.raiz))];
  return {
    pasta: real,
    repo: pastaDoId(lugar.id),
    itens: crus.slice(0, MAX_ITENS).map((i) => ({ tipo: i.tipo, origem: aVista(i.origem), nome: aVista(i.nome), detalhe: aVista(i.detalhe) })),
    mais: Math.max(0, crus.length - MAX_ITENS),
    versao: createHash('sha256').update(JSON.stringify([lugar.id, crus])).digest('hex').slice(0, 24),
  };
}
