// Testes de propriedade sem biblioteca: um gerador de casos com semente fixa e o laço que roda milhares deles.
// Cada caso tem a própria semente (a da rodada misturada com o número do caso): quando um falha, a mensagem traz a
// semente do caso, e `QUADRO_CASO=<semente>` roda só ele de novo, igual. `QUADRO_SEMENTE` troca a semente da rodada
// (o padrão é fixo: a mesma rodada sempre gera os mesmos casos) e `QUADRO_CASOS` multiplica o número de casos.

/** A semente padrão da rodada: fixa, para o `npm test` ver sempre os mesmos casos. */
export const SEMENTE_PADRAO = 20_261_202;

/** Mistura dois inteiros em uma semente de 32 bits (o passo do splitmix32). */
export function misturar(a: number, b: number): number {
  let z = (Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(b + 0x6d2b79f5, 0xc2b2ae35)) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  return (z ^ (z >>> 16)) >>> 0;
}

/** O gerador de um caso (mulberry32): a mesma semente dá a mesma sequência, em qualquer máquina. */
export class Gerador {
  private s: number;
  readonly semente: number;
  constructor(semente: number) {
    this.semente = semente >>> 0;
    this.s = this.semente;
  }

  /** Um número em [0, 1). */
  numero(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  }

  /** Um inteiro de `min` a `max`, os dois inclusive. */
  inteiro(min: number, max: number): number {
    return min + Math.floor(this.numero() * (max - min + 1));
  }

  /** Um real em [min, max). */
  real(min: number, max: number): number {
    return min + this.numero() * (max - min);
  }

  /** Verdadeiro com a probabilidade `p`. */
  sim(p = 0.5): boolean {
    return this.numero() < p;
  }

  um<T>(lista: readonly T[]): T {
    if (!lista.length) throw new Error('gerar: lista vazia');
    return lista[this.inteiro(0, lista.length - 1)]!;
  }

  /** Uma cópia embaralhada (Fisher–Yates). */
  embaralhar<T>(lista: readonly T[]): T[] {
    const l = [...lista];
    for (let i = l.length - 1; i > 0; i -= 1) {
      const j = this.inteiro(0, i);
      [l[i], l[j]] = [l[j]!, l[i]!];
    }
    return l;
  }

  /** Uma parte da lista, na ordem dela, com `min` a `max` itens. */
  alguns<T>(lista: readonly T[], min = 0, max = lista.length): T[] {
    const n = this.inteiro(Math.min(min, lista.length), Math.min(max, lista.length));
    const escolhidos = new Set(this.embaralhar(lista.map((_, i) => i)).slice(0, n));
    return lista.filter((_, i) => escolhidos.has(i));
  }

  /** Uma lista de `min` a `max` itens feitos por `f`. */
  lista<T>(min: number, max: number, f: (i: number) => T): T[] {
    return Array.from({ length: this.inteiro(min, max) }, (_, i) => f(i));
  }

  /** Um texto com letras do alfabeto. */
  texto(min = 1, max = 12, alfabeto = 'abcdefghijklmnopqrstuvwxyz0123456789'): string {
    return Array.from({ length: this.inteiro(min, max) }, () => alfabeto[this.inteiro(0, alfabeto.length - 1)]).join('');
  }

  /** Um nome de branch como os que aparecem num repositório (`feat/12-nome`, `assunto/x`, `main`), às vezes estranho. */
  branch(): string {
    if (this.sim(0.1)) return this.um(['main', 'master', 'HEAD', 'develop']);
    const tipo = this.um(['feat', 'fix', 'chore', 'docs', 'assunto', 'wip']);
    const resto = this.sim(0.8) ? `${this.inteiro(1, 999)}-${this.texto(1, 10, 'abcdefghij-')}` : this.texto(1, 20, 'abcxyz._-/ çã');
    return `${tipo}/${resto}`;
  }

  /** Um pedaço de caminho (às vezes com espaço, acento, `..` ou ponto no começo). */
  nome(): string {
    if (this.sim(0.05)) return this.um(['..', '.', '.oculta', 'a b', 'ação', '-traço']);
    return this.texto(1, 10, 'abcdefghijklmnopqrstuvwxyz0123456789-_.');
  }

  /**
   * Um instante entre `de` e `ate` (ms). Metade das vezes cai perto de uma das bordas dadas (± 2 min), onde os erros
   * de "<" contra "<=" moram.
   */
  instante(de: number, ate: number, bordas: number[] = []): number {
    if (bordas.length && this.sim(0.5)) return this.um(bordas) + this.inteiro(-120, 120) * 1000;
    return Math.floor(this.real(de, ate));
  }
}

export type OpcoesDaPropriedade<T> = {
  /** Quantos casos (padrão 2000; `QUADRO_CASOS` multiplica). */
  casos?: number;
  /** A semente da rodada (padrão: `QUADRO_SEMENTE` ou `SEMENTE_PADRAO`). */
  semente?: number;
  /** Quantos casos assíncronos rodam ao mesmo tempo (padrão 1). */
  lote?: number;
  /** Como mostrar o caso na falha (padrão: JSON, cortado). */
  mostrar?: (caso: T) => string;
  /**
   * Casos menores que o que falhou, para achar o mínimo: o laço tenta cada um e fica com o primeiro que ainda falha,
   * até nenhum falhar (no máximo 200 passos).
   */
  encolher?: (caso: T) => T[];
};

const lerInteiro = (v: string | undefined): number | null => (v && /^\d+$/.test(v.trim()) ? Number(v.trim()) : null);

/** A semente da rodada: `QUADRO_SEMENTE` ou a padrão. */
export function sementeDaRodada(): number {
  return lerInteiro(process.env.QUADRO_SEMENTE) ?? SEMENTE_PADRAO;
}

function mostrarPadrao(caso: unknown): string {
  const t = JSON.stringify(caso, (_, v: unknown) => (v instanceof Set ? [...v] : v instanceof Map ? Object.fromEntries(v) : v), 1);
  return t && t.length > 4000 ? `${t.slice(0, 4000)}…` : String(t);
}

/** Uma falha de propriedade: o texto já traz a semente do caso e como repetir. */
export class FalhaDePropriedade extends Error {}

/**
 * Roda a propriedade em `casos` casos gerados. `conferir` lança (ou um `expect` falha) quando a propriedade não vale.
 * Na falha, tenta achar um caso menor (`encolher`) e lança `FalhaDePropriedade` com a semente do caso e o caso.
 * Devolve quantos casos rodaram.
 */
export async function propriedade<T>(nome: string, gerar: (g: Gerador) => T, conferir: (caso: T, g: Gerador) => void | Promise<void>, o: OpcoesDaPropriedade<T> = {}): Promise<number> {
  const so = lerInteiro(process.env.QUADRO_CASO);
  const base = o.semente ?? sementeDaRodada();
  const vezes = lerInteiro(process.env.QUADRO_CASOS) ?? 1;
  const total = so !== null ? 1 : (o.casos ?? 2000) * Math.max(1, vezes);
  const lote = Math.max(1, o.lote ?? 1);
  const mostrar = o.mostrar ?? mostrarPadrao;

  const rodarUm = async (sementeDoCaso: number): Promise<{ caso: T; erro: unknown } | null> => {
    const g = new Gerador(sementeDoCaso);
    const caso = gerar(g);
    try {
      await conferir(caso, new Gerador(misturar(sementeDoCaso, 1)));
      return null;
    } catch (erro) {
      return { caso, erro };
    }
  };

  const falhar = async (i: number, sementeDoCaso: number, f: { caso: T; erro: unknown }): Promise<never> => {
    let menor = f;
    let passos = 0;
    if (o.encolher) {
      for (let mudou = true; mudou && passos < 200; ) {
        mudou = false;
        for (const candidato of o.encolher(menor.caso)) {
          passos += 1;
          try {
            await conferir(candidato, new Gerador(misturar(sementeDoCaso, 1)));
          } catch (erro) {
            menor = { caso: candidato, erro };
            mudou = true;
            break;
          }
          if (passos >= 200) break;
        }
      }
    }
    const msg = menor.erro instanceof Error ? menor.erro.message : String(menor.erro);
    throw new FalhaDePropriedade(
      [
        `propriedade "${nome}" falhou no caso ${i + 1} de ${total} (semente da rodada ${base}, semente do caso ${sementeDoCaso}).`,
        `Para repetir só este caso: QUADRO_CASO=${sementeDoCaso} npx vitest run <arquivo>`,
        o.encolher ? `Caso ${menor === f ? 'gerado (nada menor falhou)' : `encolhido em ${passos} passos`}: ${mostrar(menor.caso)}` : `Caso: ${mostrar(menor.caso)}`,
        `Erro: ${msg}`,
      ].join('\n'),
      { cause: menor.erro },
    );
  };

  for (let i = 0; i < total; i += lote) {
    const sementes = Array.from({ length: Math.min(lote, total - i) }, (_, k) => (so !== null ? so : misturar(base, i + k)));
    const resultados = await Promise.all(sementes.map((s) => rodarUm(s)));
    for (const [k, r] of resultados.entries()) if (r) await falhar(i + k, sementes[k]!, r);
  }
  return total;
}

/** Os candidatos menores de uma lista: sem cada item (do fim para o começo) e pela metade. */
export function listasMenores<T>(lista: readonly T[]): T[][] {
  const menores: T[][] = [];
  if (lista.length > 1) menores.push(lista.slice(0, Math.ceil(lista.length / 2)), lista.slice(Math.ceil(lista.length / 2)));
  for (let i = lista.length - 1; i >= 0; i -= 1) menores.push([...lista.slice(0, i), ...lista.slice(i + 1)]);
  return menores;
}
