// A busca aproximada da paleta (Cmd+K), sem biblioteca: cada palavra da consulta tem de aparecer no texto do item,
// sem acento e sem caixa, em qualquer ordem. O pedaço inteiro vale mais (e mais ainda no começo de uma palavra); senão,
// valem as letras na ordem, salteadas, com menos pontos. O título do item pesa mais que o resto (issue, máquina,
// conta). Com 1600 assuntos, uma busca é uma passada só pelos textos já normalizados.

export const normalizar = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const SEPARADOR = /[\s#:·\-/()[\].,_]/;

/** Letras da palavra na ordem, salteadas: as seguidas valem mais. null quando falta alguma. */
function salteadas(palavra: string, texto: string): number | null {
  let de = 0;
  let anterior = -2;
  let pontos = 0;
  for (const c of palavra) {
    const k = texto.indexOf(c, de);
    if (k < 0) return null;
    pontos += k === anterior + 1 ? 2 : k === 0 || SEPARADOR.test(texto[k - 1]!) ? 1.5 : 0.5;
    anterior = k;
    de = k + 1;
  }
  return pontos;
}

/** A pontuação de um texto já normalizado para uma consulta já normalizada; null quando não bate. */
function pontuarNormalizado(consulta: string, texto: string): number | null {
  let total = 0;
  for (const palavra of consulta.split(/\s+/)) {
    if (!palavra) continue;
    const i = texto.indexOf(palavra);
    if (i >= 0) {
      total += 10 + palavra.length * 2 + (i === 0 ? 8 : SEPARADOR.test(texto[i - 1]!) ? 5 : 0);
      continue;
    }
    // "loja21" acha "LOJA-21": a palavra sem separador contra o texto sem separador.
    const junto = texto.replace(/[\s#:·\-/()[\].,_]+/g, '');
    if (palavra.length >= 3 && junto.includes(palavra)) {
      total += 8 + palavra.length * 2;
      continue;
    }
    const s = salteadas(palavra, texto);
    if (s === null) return null;
    total += s;
  }
  return total;
}

/** A pontuação de `texto` para `consulta`: 0 com a consulta vazia, null quando alguma palavra não bate. */
export function pontuar(consulta: string, texto: string): number | null {
  const q = normalizar(consulta).trim();
  if (!q) return 0;
  return pontuarNormalizado(q, normalizar(texto));
}

export type Buscavel = { chave: string; titulo: string; busca: string; peso?: number };

const cacheNormal = new WeakMap<object, { titulo: string; tudo: string }>();
const normalDe = (i: Buscavel) => {
  let n = cacheNormal.get(i);
  if (!n) {
    n = { titulo: normalizar(i.titulo), tudo: normalizar(`${i.titulo} ${i.busca}`) };
    cacheNormal.set(i, n);
  }
  return n;
};

/** Os itens que batem com a consulta, do melhor para o pior (o título vale 1,5 vez; `peso` desempata), até `limite`. */
export function buscar<T extends Buscavel>(itens: readonly T[], consulta: string, limite = 60): T[] {
  const q = normalizar(consulta).trim();
  if (!q) return itens.slice(0, limite);
  const achados: { item: T; pontos: number; ordem: number }[] = [];
  itens.forEach((item, ordem) => {
    const n = normalDe(item);
    const noTitulo = pontuarNormalizado(q, n.titulo);
    const emTudo = noTitulo === null ? pontuarNormalizado(q, n.tudo) : null;
    if (noTitulo === null && emTudo === null) return;
    achados.push({ item, pontos: (noTitulo !== null ? noTitulo * 1.5 : emTudo!) + (item.peso ?? 0), ordem });
  });
  achados.sort((a, b) => b.pontos - a.pontos || a.ordem - b.ordem);
  return achados.slice(0, limite).map((a) => a.item);
}
