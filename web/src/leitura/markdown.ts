// Markdown do fio, lido para uma árvore pequena que o React desenha (Markdown.tsx). Sem biblioteca e sem HTML:
// tudo vira texto, e o navegador nunca recebe marcação vinda da conversa. Cobre o que o Claude escreve: títulos,
// parágrafos, listas (com caixa de tarefa e aninhadas), citação, régua, código em bloco e em linha, tabelas,
// ênfase, riscado e links. Link só sai para http, https e mailto; imagem não é carregada, vira link.

export type Inline =
  | { t: 'texto'; v: string }
  | { t: 'codigo'; v: string }
  | { t: 'forte'; f: Inline[] }
  | { t: 'enfase'; f: Inline[] }
  | { t: 'riscado'; f: Inline[] }
  | { t: 'link'; href: string; f: Inline[] }
  | { t: 'quebra' };

export type Alinhamento = 'esq' | 'centro' | 'dir' | null;

export type Bloco =
  | { t: 'titulo'; nivel: number; f: Inline[] }
  | { t: 'paragrafo'; f: Inline[] }
  /** `aberto`: a cerca não fechou (o texto acabou antes): o bloco pode estar incompleto, e nada dele vai para o terminal. */
  | { t: 'codigo'; lang: string | null; v: string; aberto?: true }
  | { t: 'lista'; ordenada: boolean; inicio: number; itens: { marca: boolean | null; blocos: Bloco[] }[] }
  | { t: 'citacao'; blocos: Bloco[] }
  | { t: 'tabela'; cab: Inline[][]; alin: Alinhamento[]; linhas: Inline[][][] }
  | { t: 'regua' };

const CERCA = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/;
const TITULO = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/;
const REGUA = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const CITACAO = /^ {0,3}>\s?/;
const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])(\s+|$)(.*)$/;
const SEPARADOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const LIMITE_PROFUNDIDADE = 8;

const vazia = (l: string) => l.trim() === '';
const recuo = (l: string) => l.length - l.trimStart().length;

function comecaBloco(l: string): boolean {
  return CERCA.test(l) || TITULO.test(l) || REGUA.test(l) || CITACAO.test(l) || ITEM.test(l);
}

function celulas(l: string): string[] {
  let s = l.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const saida: string[] = [];
  let atual = '';
  let emCodigo = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i]!;
    if (c === '\\' && s[i + 1] === '|') {
      atual += '|';
      i += 1;
    } else if (c === '`') {
      emCodigo = !emCodigo;
      atual += c;
    } else if (c === '|' && !emCodigo) {
      saida.push(atual.trim());
      atual = '';
    } else atual += c;
  }
  saida.push(atual.trim());
  return saida;
}

function alinhamento(c: string): Alinhamento {
  const s = c.trim();
  const esq = s.startsWith(':');
  const dir = s.endsWith(':');
  return esq && dir ? 'centro' : dir ? 'dir' : esq ? 'esq' : null;
}

export function lerBlocos(texto: string, profundidade = 0): Bloco[] {
  const ls = texto.replace(/\r\n?/g, '\n').split('\n');
  const saida: Bloco[] = [];
  let i = 0;
  while (i < ls.length) {
    const l = ls[i]!;
    if (vazia(l)) {
      i += 1;
      continue;
    }
    const cerca = CERCA.exec(l);
    if (cerca) {
      const marca = cerca[1]!;
      const corpo: string[] = [];
      i += 1;
      while (i < ls.length && !new RegExp(`^ {0,3}${marca[0] === '`' ? '`' : '~'}{${marca.length},}\\s*$`).test(ls[i]!)) corpo.push(ls[i++]!);
      const aberto = i >= ls.length;
      i += 1; // a cerca de fechar (ou o fim do texto)
      saida.push({ t: 'codigo', lang: cerca[2] || null, v: corpo.join('\n'), ...(aberto ? { aberto: true as const } : {}) });
      continue;
    }
    const titulo = TITULO.exec(l);
    if (titulo) {
      saida.push({ t: 'titulo', nivel: titulo[1]!.length, f: lerInline(titulo[2] ?? '') });
      i += 1;
      continue;
    }
    if (REGUA.test(l)) {
      saida.push({ t: 'regua' });
      i += 1;
      continue;
    }
    if (CITACAO.test(l)) {
      const dentro: string[] = [];
      while (i < ls.length && CITACAO.test(ls[i]!)) dentro.push(ls[i++]!.replace(CITACAO, ''));
      saida.push({ t: 'citacao', blocos: profundidade < LIMITE_PROFUNDIDADE ? lerBlocos(dentro.join('\n'), profundidade + 1) : [{ t: 'paragrafo', f: lerInline(dentro.join('\n')) }] });
      continue;
    }
    const item = ITEM.exec(l);
    if (item) {
      const r = lerLista(ls, i, profundidade);
      saida.push(r.bloco);
      i = r.fim;
      continue;
    }
    if (l.includes('|') && i + 1 < ls.length && SEPARADOR.test(ls[i + 1]!) && ls[i + 1]!.includes('-')) {
      const cab = celulas(l);
      const alin = celulas(ls[i + 1]!).map(alinhamento);
      i += 2;
      const linhas: Inline[][][] = [];
      while (i < ls.length && !vazia(ls[i]!) && ls[i]!.includes('|')) {
        const cs = celulas(ls[i++]!);
        linhas.push(cab.map((_, n) => lerInline(cs[n] ?? '')));
      }
      saida.push({ t: 'tabela', cab: cab.map((c) => lerInline(c)), alin: cab.map((_, n) => alin[n] ?? null), linhas });
      continue;
    }
    const par: string[] = [];
    while (i < ls.length && !vazia(ls[i]!) && (par.length === 0 || !comecaBloco(ls[i]!))) par.push(ls[i++]!.trim());
    saida.push({ t: 'paragrafo', f: lerInline(par.join('\n')) });
  }
  return saida;
}

function lerLista(ls: string[], inicio: number, profundidade: number): { bloco: Bloco; fim: number } {
  const primeiro = ITEM.exec(ls[inicio]!)!;
  const base = primeiro[1]!.length;
  const ordenada = /\d/.test(primeiro[2]!);
  const itens: { marca: boolean | null; linhas: string[] }[] = [];
  let i = inicio;
  let conteudo = 0;
  while (i < ls.length) {
    const l = ls[i]!;
    const m = ITEM.exec(l);
    if (m && m[1]!.length === base && /\d/.test(m[2]!) === ordenada) {
      conteudo = base + m[2]!.length + Math.max(1, m[3]!.length);
      let resto = m[4]!;
      let marca: boolean | null = null;
      const caixa = /^\[([ xX])\]\s+/.exec(resto);
      if (caixa) {
        marca = caixa[1] !== ' ';
        resto = resto.slice(caixa[0].length);
      }
      itens.push({ marca, linhas: [resto] });
      i += 1;
      continue;
    }
    if (vazia(l)) {
      // Linha em branco: a lista continua só se o que vem depois é recuado ou é outro item dela.
      const prox = ls.slice(i + 1).find((x) => !vazia(x));
      const pm = prox === undefined ? null : ITEM.exec(prox);
      const segue = prox !== undefined && (recuo(prox) >= Math.min(conteudo, base + 2) || (pm !== null && pm[1]!.length === base && /\d/.test(pm[2]!) === ordenada));
      if (!segue) break;
      itens.at(-1)!.linhas.push('');
      i += 1;
      continue;
    }
    if (recuo(l) >= Math.min(conteudo, base + 2)) {
      itens.at(-1)!.linhas.push(l.slice(Math.min(recuo(l), conteudo)));
      i += 1;
      continue;
    }
    // Continuação preguiçosa de um parágrafo do item; outro bloco encerra a lista.
    if (!comecaBloco(l) && itens.at(-1)!.linhas.at(-1) !== '') {
      itens.at(-1)!.linhas.push(l.trim());
      i += 1;
      continue;
    }
    break;
  }
  const inicioNum = ordenada ? Number.parseInt(primeiro[2]!, 10) : 1;
  return {
    bloco: {
      t: 'lista',
      ordenada,
      inicio: inicioNum,
      itens: itens.map((it) => ({
        marca: it.marca,
        blocos: profundidade < LIMITE_PROFUNDIDADE ? lerBlocos(it.linhas.join('\n'), profundidade + 1) : [{ t: 'paragrafo', f: lerInline(it.linhas.join('\n')) }],
      })),
    },
    fim: i,
  };
}

const LINK_SEGURO = /^(https?:\/\/|mailto:)/i;
const URL_SOLTA = /^https?:\/\/[^\s<>"'`]+/i;
const PONTUACAO_FINAL = /[.,;:!?)\]}'"]+$/;
const alfanum = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

function juntarTexto(f: Inline[]): Inline[] {
  const saida: Inline[] = [];
  for (const x of f) {
    const ultimo = saida.at(-1);
    if (x.t === 'texto' && ultimo?.t === 'texto') ultimo.v += x.v;
    else if (x.t !== 'texto' || x.v !== '') saida.push(x.t === 'texto' ? { ...x } : x);
  }
  return saida;
}

/** O fim de `[texto](url)` a partir do `[` em `i`, ou null. Aceita parênteses equilibrados na url. */
function lerLink(s: string, i: number): { texto: string; url: string; fim: number } | null {
  let nivel = 0;
  let j = i;
  for (; j < s.length; j += 1) {
    if (s[j] === '\\') j += 1;
    else if (s[j] === '[') nivel += 1;
    else if (s[j] === ']' && --nivel === 0) break;
  }
  if (j >= s.length || s[j + 1] !== '(') return null;
  let k = j + 2;
  let p = 1;
  for (; k < s.length; k += 1) {
    if (s[k] === '(') p += 1;
    else if (s[k] === ')' && --p === 0) break;
    else if (s[k] === '\n') return null;
  }
  if (k >= s.length) return null;
  const url = s.slice(j + 2, k).trim().split(/\s+/)[0] ?? '';
  return { texto: s.slice(i + 1, j), url, fim: k + 1 };
}

/** Onde fecha a ênfase que abre em `i` com `d` (`*`, `_`, `**`, `__` ou `~~`), ou -1. */
function fechamento(s: string, i: number, d: string): number {
  const inicio = i + d.length;
  if (inicio >= s.length || /\s/.test(s[inicio]!)) return -1;
  if (d[0] === '_' && alfanum(s[i - 1])) return -1;
  for (let j = inicio + 1; j <= s.length - d.length; j += 1) {
    if (s[j] === '`') {
      const fimCodigo = s.indexOf('`', j + 1);
      if (fimCodigo < 0) return -1;
      j = fimCodigo;
      continue;
    }
    if (s.startsWith(d, j) && !/\s/.test(s[j - 1]!)) {
      if (d.length === 1 && (s[j + 1] === d || s[j - 1] === d)) continue;
      if (d[0] === '_' && alfanum(s[j + d.length])) continue;
      return j;
    }
  }
  return -1;
}

export function lerInline(s: string, profundidade = 0): Inline[] {
  const f: Inline[] = [];
  let texto = '';
  const soltar = () => {
    if (texto) f.push({ t: 'texto', v: texto });
    texto = '';
  };
  const dentro = (v: string) => (profundidade < LIMITE_PROFUNDIDADE ? lerInline(v, profundidade + 1) : [{ t: 'texto' as const, v }]);
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c === '\\' && i + 1 < s.length && /[!-/:-@[-`{-~]/.test(s[i + 1]!)) {
      texto += s[i + 1];
      i += 2;
      continue;
    }
    if (c === '\n') {
      soltar();
      f.push({ t: 'quebra' });
      i += 1;
      continue;
    }
    if (c === '`') {
      const run = /^`+/.exec(s.slice(i))![0];
      const fim = s.indexOf(run, i + run.length);
      if (fim > 0) {
        soltar();
        const v = s.slice(i + run.length, fim);
        f.push({ t: 'codigo', v: v.length > 2 && v.startsWith(' ') && v.endsWith(' ') ? v.slice(1, -1) : v });
        i = fim + run.length;
        continue;
      }
      texto += run;
      i += run.length;
      continue;
    }
    if (c === '[' || (c === '!' && s[i + 1] === '[')) {
      const l = lerLink(s, c === '!' ? i + 1 : i);
      if (l) {
        soltar();
        const rotulo = dentro(l.texto);
        if (LINK_SEGURO.test(l.url)) f.push({ t: 'link', href: l.url, f: rotulo.length ? rotulo : [{ t: 'texto', v: l.url }] });
        else f.push(...rotulo);
        i = l.fim;
        continue;
      }
    }
    if (c === '<') {
      const m = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i.exec(s.slice(i));
      if (m) {
        soltar();
        f.push({ t: 'link', href: m[1]!, f: [{ t: 'texto', v: m[1]! }] });
        i += m[0].length;
        continue;
      }
    }
    if ((c === 'h' || c === 'H') && !alfanum(s[i - 1])) {
      const m = URL_SOLTA.exec(s.slice(i));
      if (m) {
        const url = m[0].replace(PONTUACAO_FINAL, '');
        if (url.length > 8) {
          soltar();
          f.push({ t: 'link', href: url, f: [{ t: 'texto', v: url }] });
          i += url.length;
          continue;
        }
      }
    }
    const d = s.startsWith('**', i) ? '**' : s.startsWith('__', i) ? '__' : s.startsWith('~~', i) ? '~~' : c === '*' || c === '_' ? c : null;
    if (d) {
      const fim = fechamento(s, i, d);
      if (fim > 0) {
        soltar();
        const filhos = dentro(s.slice(i + d.length, fim));
        f.push(d === '~~' ? { t: 'riscado', f: filhos } : d.length === 2 ? { t: 'forte', f: filhos } : { t: 'enfase', f: filhos });
        i = fim + d.length;
        continue;
      }
      texto += d;
      i += d.length;
      continue;
    }
    texto += c;
    i += 1;
  }
  soltar();
  return juntarTexto(f);
}
