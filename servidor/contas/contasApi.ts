// As contas API do Quadro: o registro (`<dados>/contas-api.json`, `0600`: id, nome, cor, teto do mês). A pasta de
// configuração de cada conta (`<dados>/contas-api/<id>`, `0700`) é do Quadro e nasce vazia, sem login: é o
// CLAUDE_CONFIG_DIR das sessões dela, para a chave valer e a conversa não se misturar com a de uma assinatura. A chave
// não passa por aqui: quem a guarda, confere e apaga é `chaveApi.ts`.

import { randomBytes } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ID_DE_CONTA_API, lerNomeDaConta, lerTeto, PREFIXO_DA_CONTA_API, TETO_PADRAO_USD } from '../../compartilhado/contaApi.ts';
import type { Conta } from '../../compartilhado/tipos.ts';
import { gravarAtomico } from '../arquivos.ts';
import { siglaDe } from '../contas.ts';

export type ContaApiGravada = { id: string; nome: string; cor: string; tetoUsd: number; criadaEm: string };

/** No máximo isto de contas API numa máquina: mais que isso é engano, e cada uma tem uma chave guardada. */
export const MAX_CONTAS_API = 8;
/** A cor do avatar da conta API (`--a-api`, em `web/src/estilo/tokens.css`): uma só, diferente das de assinatura. */
export const COR_DA_CONTA_API = 'api';

const codigo = (e: unknown): string => (e as NodeJS.ErrnoException | null)?.code ?? 'erro';

export class ErroContaApi extends Error {}

/**
 * A sigla do avatar: a do nome sem o "API" da frente (e sem o "de", "do", "da" que vier depois), para "API pessoal" não
 * ficar "Ap" em todas. "API pessoal" → "Pe"; "API do time" → "Ti"; só "API" → "API".
 */
export function siglaDaContaApi(nome: string): string {
  const resto = nome.trim().replace(/^api\b[\s·:._-]*/i, '').replace(/^d[aeo]s?\s+/i, '');
  return siglaDe(resto || nome);
}

function lerGravada(v: unknown): ContaApiGravada | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const c = v as Record<string, unknown>;
  const nome = lerNomeDaConta(c.nome);
  const teto = lerTeto(c.tetoUsd);
  if (typeof c.id !== 'string' || !ID_DE_CONTA_API.test(c.id) || !nome || teto === null) return null;
  return { id: c.id, nome, cor: COR_DA_CONTA_API, tetoUsd: teto, criadaEm: typeof c.criadaEm === 'string' ? c.criadaEm : new Date(0).toISOString() };
}

export class ContasApi {
  private lista: ContaApiGravada[] = [];
  /** O arquivo existe e não deu para ler: nada é gravado por cima dele, e o aviso diz por quê. */
  private ilegivel: string | null = null;
  private fila: Promise<unknown> = Promise.resolve();
  private readonly arquivo: string;
  private readonly pasta: string;
  private readonly agora: () => number;

  private constructor(o: { arquivo: string; pasta: string; agora?: () => number }) {
    this.arquivo = o.arquivo;
    this.pasta = o.pasta;
    this.agora = o.agora ?? Date.now;
  }

  /** `arquivo`: `<dados>/contas-api.json`. `pasta`: `<dados>/contas-api`, onde fica a pasta de configuração de cada conta. */
  static async abrir(o: { arquivo: string; pasta: string; agora?: () => number }): Promise<ContasApi> {
    const c = new ContasApi(o);
    let texto: string | null = null;
    try {
      texto = await fsp.readFile(o.arquivo, 'utf8');
    } catch (e) {
      if (codigo(e) !== 'ENOENT') c.ilegivel = `não consegui ler ${o.arquivo} (${codigo(e)})`;
    }
    if (texto !== null) {
      try {
        const bruto = JSON.parse(texto) as { contas?: unknown };
        if (!Array.isArray(bruto?.contas)) throw new Error('sem a lista');
        const vistas = new Set<string>();
        for (const item of bruto.contas) {
          const g = lerGravada(item);
          if (g && !vistas.has(g.id) && vistas.size < MAX_CONTAS_API) (vistas.add(g.id), c.lista.push(g));
        }
      } catch {
        c.ilegivel = `${o.arquivo} não é o JSON das contas API`;
      }
    }
    return c;
  }

  /** O aviso do arquivo que não deu para ler; null quando está tudo certo. */
  aviso(): string | null {
    return this.ilegivel ? `Contas API: ${this.ilegivel}. Nenhuma conta API foi carregada, e nada é gravado por cima do arquivo.` : null;
  }

  todas(): ContaApiGravada[] {
    return this.lista.map((c) => ({ ...c }));
  }

  obter(id: string): ContaApiGravada | null {
    const c = this.lista.find((x) => x.id === id);
    return c ? { ...c } : null;
  }

  pastaDe(id: string): string {
    return path.join(this.pasta, id);
  }

  /** As contas como o resto do servidor as conhece: com a pasta de configuração do Quadro e a marca `api`. */
  contas(): Conta[] {
    return this.lista.map((c) => ({ id: c.id, nome: c.nome, sigla: siglaDaContaApi(c.nome), cor: c.cor, pasta: this.pastaDe(c.id), app: false, api: true as const }));
  }

  private gravar(nova: ContaApiGravada[]): Promise<void> {
    const r = this.fila.then(async () => {
      if (this.ilegivel) throw new ErroContaApi(this.aviso()!);
      await gravarAtomico(this.arquivo, `${JSON.stringify({ contas: nova }, null, 2)}\n`, 0o600);
      this.lista = nova;
    });
    this.fila = r.catch(() => {});
    return r;
  }

  private conferirNome(nome: unknown, menos?: string): string {
    const n = lerNomeDaConta(nome);
    if (!n) throw new ErroContaApi('o nome da conta precisa de 1 a 40 caracteres, numa linha');
    if (this.lista.some((c) => c.id !== menos && c.nome.toLowerCase() === n.toLowerCase())) throw new ErroContaApi(`já há uma conta API chamada ${n}`);
    return n;
  }

  /** Cria a conta e a pasta de configuração dela (vazia, `0700`). O teto é obrigatório: sem um, vale o padrão. */
  async criar(o: { nome: unknown; tetoUsd?: unknown }): Promise<ContaApiGravada> {
    if (this.lista.length >= MAX_CONTAS_API) throw new ErroContaApi(`já há ${MAX_CONTAS_API} contas API nesta máquina, que é o limite`);
    const nome = this.conferirNome(o.nome);
    const teto = o.tetoUsd === undefined || o.tetoUsd === null || o.tetoUsd === '' ? TETO_PADRAO_USD : lerTeto(o.tetoUsd);
    if (teto === null) throw new ErroContaApi('o teto precisa ser um valor em dólares acima de zero (até 10.000)');
    let id = '';
    do id = `${PREFIXO_DA_CONTA_API}${randomBytes(4).toString('hex')}`;
    while (this.lista.some((c) => c.id === id));
    const pasta = this.pastaDe(id);
    await fsp.mkdir(pasta, { recursive: true, mode: 0o700 });
    await fsp.chmod(pasta, 0o700);
    const conta: ContaApiGravada = { id, nome, cor: COR_DA_CONTA_API, tetoUsd: teto, criadaEm: new Date(this.agora()).toISOString() };
    try {
      await this.gravar([...this.lista, conta]);
    } catch (e) {
      await fsp.rmdir(pasta).catch(() => {});
      throw e;
    }
    return { ...conta };
  }

  async alterar(id: string, o: { nome?: unknown; tetoUsd?: unknown }): Promise<ContaApiGravada> {
    const atual = this.lista.find((c) => c.id === id);
    if (!atual) throw new ErroContaApi('conta API desconhecida');
    const nome = o.nome === undefined ? atual.nome : this.conferirNome(o.nome, id);
    const teto = o.tetoUsd === undefined ? atual.tetoUsd : lerTeto(o.tetoUsd);
    if (teto === null) throw new ErroContaApi('o teto precisa ser um valor em dólares acima de zero (até 10.000)');
    const nova = { ...atual, nome, tetoUsd: teto };
    await this.gravar(this.lista.map((c) => (c.id === id ? nova : c)));
    return { ...nova };
  }

  /** Tira a conta do registro. A pasta de configuração só sai se estiver vazia (`rmdir`): conversa nunca é apagada. */
  async remover(id: string): Promise<void> {
    if (!this.lista.some((c) => c.id === id)) throw new ErroContaApi('conta API desconhecida');
    await this.gravar(this.lista.filter((c) => c.id !== id));
    await fsp.rmdir(this.pastaDe(id)).catch(() => {});
  }
}
