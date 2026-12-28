// Quem entra na API desta máquina, sempre com o token local ligado. Duas credenciais:
// - o **token local** (`Authorization: Bearer`): um arquivo 0600 da pasta de dados, sorteado a cada partida. É dos scripts
//   desta máquina (`npm run entrar`, `scripts/parear.ts`) e nunca vai para o navegador;
// - a **sessão do navegador**: nasce de um link com uma chave de 256 bits, de um uso só, que vale 10 minutos. A chave vai
//   no fragmento do endereço, que o navegador não manda a servidor nenhum. A sessão são dois segredos, e em disco fica só o
//   hash de cada um: o identificador, num cookie `HttpOnly`, e o segredo da página, que ela guarda no `localStorage` e
//   manda no cabeçalho `X-Quadro-Segredo` de todo pedido.
//
// Por que dois: o navegador não separa cookies por porta. O cookie vai em todo pedido que o navegador fizer a 127.0.0.1,
// também para outro programa que escute noutra porta, e sozinho não abre nada. O `localStorage` é separado por porta: esse
// programa não lê o segredo. Dura 30 dias e se revoga com "Sair" ou `npm run entrar -- --sair-de-todos`.
//
// Imagem, `<iframe>` e link não mandam cabeçalho. Para eles a página pede um **bilhete**: vai no endereço, só vale com o
// cookie da sessão que o pediu, para um `GET` naquele caminho exato, por 60 segundos.
//
// Limites conhecidos: para o navegador, quem tomar a porta do próprio Quadro enquanto ele está parado é a mesma origem, e uma
// aba que ficou aberta manda os dois segredos a esse programa. E um script que rode na própria página lê o `localStorage`:
// quem o impede é a política da página (servidor/csp.ts) e a das respostas da API.

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';
import { gravarAtomico, naFilaDoArquivo } from './arquivos.ts';
import { gravarTokenLocal, sortearTokenLocal, tokenLocalConfere } from './maquinas/acessoLocal.ts';
import { iguais } from './maquinas/pareamento.ts';

export const COOKIE_DA_SESSAO = 'quadro_app_token';
/** Em minúsculas, como o Node entrega. A página o escreve `X-Quadro-Segredo` (web/src/comum/pedirApi.ts). */
export const CABECALHO_DO_SEGREDO = 'x-quadro-segredo';
export const VALIDADE_DA_CHAVE_MS = 10 * 60_000;
export const VALIDADE_DA_SESSAO_MS = 30 * 24 * 60 * 60_000;
export const MAX_SESSOES = 10;
export const VALIDADE_DO_BILHETE_MS = 60_000;
/** Bilhetes que uma sessão tem ao mesmo tempo: o mais antigo sai, e a tela pede outro se ainda precisar dele. */
export const MAX_BILHETES = 200;
/** Chaves de link que esperam ser usadas: a mais antiga sai. */
const MAX_CHAVES = 5;
/** Chaves erradas por minuto; passando disso, a próxima errada leva 429 até o minuto virar. A chave boa entra sempre. */
export const MAX_TENTATIVAS = 10;
const JANELA_DAS_TENTATIVAS_MS = 60_000;
/** No máximo tantos valores do cookie por pedido: o resto é ignorado. */
const MAX_COOKIES = 4;

/** Em `ligacoes`, o que um script abriu com o token local. Um hash de sessão nunca é este texto. */
const POR_TOKEN = 'token';

const SEGREDO = /^[A-Za-z0-9_-]{43}$/;
/** A forma de uma chave de entrada: o script confere antes de montar o link. */
export const ehChaveDeEntrada = (v: unknown): v is string => typeof v === 'string' && SEGREDO.test(v);
const HASH = /^[0-9a-f]{64}$/;
const sortear = (): string => crypto.randomBytes(32).toString('base64url');
const hashDe = (segredo: string): string => crypto.createHash('sha256').update(segredo).digest('hex');

/** Uma sessão do navegador, como fica em disco: só o hash do identificador (`hash`) e o do segredo da página (`segredo`). */
export type SessaoDoNavegador = { hash: string; segredo: string; criadaEm: string; expiraEm: string };

/** Um bilhete que veio no endereço, e o caminho que ele tem de abrir (com a consulta, sem o próprio bilhete). */
export type BilheteDoPedido = { bilhete: string; alvo: string };

/** Por onde o pedido entrou: `token`, um script desta máquina; `cookie`, o navegador, com o hash da sessão dele. */
export type Acesso = { por: 'token' } | { por: 'cookie'; sessao: string };

export type Entrada = {
  /** Quem é, pelo cabeçalho `Authorization` ou pelo cookie com o segredo da página (ou com um bilhete); null: ninguém. */
  acesso(cabecalhos: IncomingHttpHeaders, bilhete?: BilheteDoPedido | null): Acesso | null;
  /** Uma chave nova para o link de entrada. */
  novaChave(): { chave: string; expiraEm: string };
  /** Troca a chave por uma sessão: devolve o `Set-Cookie` e o segredo da página, ou a recusa. */
  entrar(chave: string): Promise<{ cookie: string; segredo: string } | { status: number; erro: string }>;
  /** Um bilhete para a sessão abrir `alvo` (o caminho com a consulta) uma vez ou mais, por 60 s. */
  novoBilhete(sessao: string, alvo: string): string;
  /** Encerra uma sessão e devolve o `Set-Cookie` que apaga o cookie. */
  sair(sessao: string): Promise<{ cookie: string }>;
  /** Encerra todas as sessões; devolve quantas eram. As chaves que esperavam e o token local também deixam de valer. */
  sairDeTodos(): Promise<number>;
  /** O fluxo de eventos aberto por uma sessão, ou pelo token local, cai junto com a credencial. */
  ligar(acesso: Acesso | null, res: ServerResponse): void;
};

/** Os valores do cookie `nome` num cabeçalho `Cookie`, na ordem (o navegador pode mandar mais de um). */
export function valoresDoCookie(cabecalho: string | undefined, nome: string): string[] {
  if (!cabecalho) return [];
  const achados: string[] = [];
  for (const parte of cabecalho.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0 || parte.slice(0, i).trim() !== nome) continue;
    achados.push(parte.slice(i + 1).trim());
    if (achados.length >= MAX_COOKIES) break;
  }
  return achados;
}

const NO_FIM = /^(.*?)[?&]bilhete=([A-Za-z0-9_-]{43})$/;
/** Tira o bilhete do fim da consulta de `url`: daí em diante ninguém o vê, nem a outra máquina, num repasse. */
export function tirarBilhete(url: URL): BilheteDoPedido | null {
  const m = NO_FIM.exec(url.search);
  if (!m) return null;
  url.search = m[1]!;
  return { bilhete: m[2]!, alvo: `${url.pathname}${url.search}` };
}
export const comBilhete = (alvo: string, bilhete: string): string => `${alvo}${alvo.includes('?') ? '&' : '?'}bilhete=${bilhete}`;

export type OpcoesDaEntrada = {
  tokenLocal: string;
  sessoes?: SessaoDoNavegador[];
  /** Guarda a lista de sessões; lança se não conseguiu (e aí a entrada não vale). */
  gravar?: (sessoes: SessaoDoNavegador[]) => Promise<void>;
  /** Guarda o token local novo, para os scripts o acharem. Sem isto, o novo só existe na memória e script nenhum entra. */
  gravarToken?: (token: string) => Promise<void>;
  agora?: () => number;
  /** O nome do cookie. A demonstração usa outro: ela não pode derrubar a sessão do Quadro de verdade, noutra porta. */
  nomeDoCookie?: string;
};

export function criarEntrada(o: OpcoesDaEntrada): Entrada {
  if (!SEGREDO.test(o.tokenLocal)) throw new Error('O token local não tem a forma esperada: o servidor não sobe sem ele.');
  const agora = o.agora ?? Date.now;
  const nome = o.nomeDoCookie ?? COOKIE_DA_SESSAO;
  let tokenLocal = o.tokenLocal;
  let sessoes = [...(o.sessoes ?? [])];
  /** O hash de cada chave que espera e quando ela vence. */
  const chaves = new Map<string, number>();
  let tentativas = { desde: 0, erradas: 0 };
  /** Pelo hash do bilhete, na ordem em que saíram. Só em memória. */
  const bilhetes = new Map<string, { sessao: string; alvo: string; vence: number }>();
  /** O que está aberto, pelo hash da sessão ou por `POR_TOKEN`. */
  const ligacoes = new Map<string, Set<ServerResponse>>();
  const derrubar = (dono: string): void => {
    const abertas = ligacoes.get(dono);
    ligacoes.delete(dono);
    for (const res of abertas ?? []) res.destroy();
  };

  const valida = (s: SessaoDoNavegador): boolean => Date.parse(s.expiraEm) > agora();
  const cookie = (valor: string, segundos: number): string => `${nome}=${valor}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${segundos}`;
  let fila: Promise<unknown> = Promise.resolve();
  /** Uma mudança por vez, sobre a lista de agora: duas entradas ao mesmo tempo não se atropelam. Só vale depois de gravada. */
  const naVez = (fn: () => Promise<void>): Promise<void> => {
    const vez = fila.then(fn);
    fila = vez.catch(() => {});
    return vez;
  };
  const mudar = (fn: (atuais: SessaoDoNavegador[]) => SessaoDoNavegador[]): Promise<void> => naVez(() => trocarPor(fn(sessoes)));
  const trocarPor = async (novas: SessaoDoNavegador[]): Promise<void> => {
    await o.gravar?.(novas);
    const ficam = new Set(novas.map((s) => s.hash));
    for (const dono of [...ligacoes.keys()]) if (dono !== POR_TOKEN && !ficam.has(dono)) derrubar(dono);
    sessoes = novas;
  };

  return {
    acesso(cabecalhos, pedido) {
      if (tokenLocalConfere(cabecalhos.authorization, tokenLocal)) return { por: 'token' };
      const daPagina = cabecalhos[CABECALHO_DO_SEGREDO];
      const segredo = typeof daPagina === 'string' && SEGREDO.test(daPagina) ? hashDe(daPagina) : null;
      const b = pedido ? bilhetes.get(hashDe(pedido.bilhete)) : undefined;
      const doBilhete = b && b.alvo === pedido!.alvo && b.vence > agora() ? b.sessao : null;
      // Todos os candidatos são comparados com todas as sessões, em tempo constante e sem parar no primeiro. O cookie é
      // só metade: falta o segredo daquela mesma sessão, ou um bilhete dela.
      let achada: string | null = null;
      for (const valor of valoresDoCookie(cabecalhos.cookie, nome)) {
        if (!SEGREDO.test(valor)) continue;
        const hash = hashDe(valor);
        for (const s of sessoes) if (iguais(hash, s.hash) && valida(s) && ((segredo !== null && iguais(segredo, s.segredo)) || doBilhete === s.hash)) achada = s.hash;
      }
      return achada === null ? null : { por: 'cookie', sessao: achada };
    },

    novaChave() {
      const chave = sortear();
      const vence = agora() + VALIDADE_DA_CHAVE_MS;
      chaves.set(hashDe(chave), vence);
      while (chaves.size > MAX_CHAVES) chaves.delete(chaves.keys().next().value!);
      return { chave, expiraEm: new Date(vence).toISOString() };
    },

    async entrar(chave) {
      const hash = SEGREDO.test(chave) ? hashDe(chave) : '';
      const vence = chaves.get(hash);
      // Um uso só: a chave deixa de valer antes de qualquer espera.
      chaves.delete(hash);
      if (vence === undefined || vence <= agora()) {
        // O limite é só da chave errada: qualquer programa desta máquina pode errar de propósito, e a boa tem de entrar.
        if (agora() - tentativas.desde >= JANELA_DAS_TENTATIVAS_MS) tentativas = { desde: agora(), erradas: 0 };
        if (tentativas.erradas >= MAX_TENTATIVAS) return { status: 429, erro: 'Muitas tentativas. Espere um minuto e abra um link novo: npm run entrar.' };
        tentativas.erradas += 1;
        return { status: 403, erro: 'Este link já foi usado ou venceu. Peça outro: npm run entrar.' };
      }
      const [id, segredo] = [sortear(), sortear()];
      const nova: SessaoDoNavegador = { hash: hashDe(id), segredo: hashDe(segredo), criadaEm: new Date(agora()).toISOString(), expiraEm: new Date(agora() + VALIDADE_DA_SESSAO_MS).toISOString() };
      await mudar((atuais) => [...atuais.filter(valida), nova].slice(-MAX_SESSOES));
      return { cookie: cookie(id, VALIDADE_DA_SESSAO_MS / 1000), segredo };
    },

    novoBilhete(sessao, alvo) {
      const dela: string[] = [];
      for (const [hash, b] of bilhetes) {
        if (b.vence <= agora()) bilhetes.delete(hash);
        else if (b.sessao === sessao) dela.push(hash);
      }
      for (const hash of dela.slice(0, Math.max(0, dela.length - MAX_BILHETES + 1))) bilhetes.delete(hash);
      const bilhete = sortear();
      bilhetes.set(hashDe(bilhete), { sessao, alvo, vence: agora() + VALIDADE_DO_BILHETE_MS });
      return bilhete;
    },

    async sair(sessao) {
      await mudar((atuais) => atuais.filter((s) => s.hash !== sessao));
      return { cookie: cookie('', 0) };
    },

    async sairDeTodos() {
      const n = sessoes.filter(valida).length;
      chaves.clear();
      await mudar(() => []);
      await naVez(async () => {
        const novo = sortearTokenLocal();
        await o.gravarToken?.(novo);
        tokenLocal = novo;
        derrubar(POR_TOKEN);
      });
      return n;
    },

    ligar(acesso, res) {
      if (!acesso) return;
      const dono = acesso.por === 'cookie' ? acesso.sessao : POR_TOKEN;
      const abertas = ligacoes.get(dono) ?? new Set();
      abertas.add(res);
      ligacoes.set(dono, abertas);
      res.once('close', () => abertas.delete(res));
    },
  };
}

/** As sessões gravadas. Arquivo que não existe, ilegível ou aberto para outros usuários: ninguém está dentro. */
async function lerSessoes(arquivo: string): Promise<SessaoDoNavegador[]> {
  try {
    const info = await fs.lstat(arquivo);
    if (!info.isFile() || (info.mode & 0o077) !== 0) return [];
    const dados = JSON.parse(await fs.readFile(arquivo, 'utf8')) as { sessoes?: unknown };
    if (!Array.isArray(dados.sessoes)) return [];
    return dados.sessoes
      // Sem o hash do segredo (gravada por uma versão que só tinha o cookie), a sessão não vale: a pessoa entra de novo.
      .filter((s): s is SessaoDoNavegador => Boolean(s) && HASH.test(s.hash) && HASH.test(s.segredo) && Number.isFinite(Date.parse(s.criadaEm)) && Number.isFinite(Date.parse(s.expiraEm)))
      .map((s) => ({ hash: s.hash, segredo: s.segredo, criadaEm: s.criadaEm, expiraEm: s.expiraEm }))
      .slice(-MAX_SESSOES);
  } catch {
    return [];
  }
}

/** A entrada desta máquina, com as sessões no arquivo dela (`0600`). `arquivoToken`: onde o token local novo fica guardado. */
export async function abrirEntrada(o: { tokenLocal: string; arquivo: string; arquivoToken?: string | null; nomeDoCookie?: string }): Promise<Entrada> {
  const { arquivoToken } = o;
  return criarEntrada({
    tokenLocal: o.tokenLocal,
    ...(arquivoToken ? { gravarToken: (token: string) => gravarTokenLocal(arquivoToken, token) } : {}),
    sessoes: await lerSessoes(o.arquivo),
    gravar: (sessoes) => naFilaDoArquivo(o.arquivo, () => gravarAtomico(o.arquivo, `${JSON.stringify({ sessoes }, null, 2)}\n`)),
    ...(o.nomeDoCookie ? { nomeDoCookie: o.nomeDoCookie } : {}),
  });
}

/** O link que abre a página já com a chave, no fragmento. */
export const linkDeEntrada = (porta: number, chave: string): string => `http://127.0.0.1:${porta}/#entrar=${chave}`;
