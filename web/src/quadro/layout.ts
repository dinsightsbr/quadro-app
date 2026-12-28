import type { Assunto } from '../../../compartilhado/tipos.ts';

// Cada zona do cartão tem lugar fixo (estilo/cartao.css).
export const LARGURA = { assunto: 320, filha: 252 };
// A filha tem rodapé (a branch dela, ou "Só lê" com "Promover a escrever").
export const ALTURA = { assunto: 276, filha: 132 };
const VAO_H = 64; // entre o pai e a coluna das filhas
const VAO_V = 16; // entre filhas
const VAO_BLOCO = 36; // entre assuntos da mesma região
const VAO_REGIAO = 56;
const MARGEM = 30;
const MARGEM_TOPO = 58; // espaço do rótulo da região
/** Com mais colunas que isto a área não cabe inteira na tela a um zoom que dê para ler. */
const COLUNAS_MAX = 7;
/** Largura ÷ altura que o quadro inteiro procura ter: a de uma tela larga. */
const PROPORCAO = 1.8;
const DIA_MS = 24 * 3_600_000;

export type Regiao = { chave: string; nome: string; x: number; y: number; w: number; h: number; assuntos: number; filhas: number };
export type Layout = { posicoes: Map<string, { x: number; y: number }>; regioes: Regiao[] };

const porData = (a: Assunto, b: Assunto) => (a.primeiraData ?? '').localeCompare(b.primeiraData ?? '') || a.id.localeCompare(b.id);

/** O dia, no fuso de quem olha, da última atividade do assunto. */
function diaDaAtividade(a: Assunto): number {
  const t = Date.parse(a.ultimaData ?? a.primeiraData ?? '');
  return Number.isFinite(t) ? Math.floor((t - new Date(t).getTimezoneOffset() * 60_000) / DIA_MS) : -Infinity;
}

/**
 * Atividade mais recente primeiro. A comparação é por dia: dentro do mesmo dia vale a ordem de
 * criação (o assunto mais novo antes), para os cartões não trocarem de lugar a cada mensagem.
 */
const porAtividade = (a: Assunto, b: Assunto) => diaDaAtividade(b) - diaDaAtividade(a) || (b.primeiraData ?? '').localeCompare(a.primeiraData ?? '') || a.id.localeCompare(b.id);

/** Tamanho do cartão: assunto (raiz) ou filha. */
export function tamanhoDe(a: Pick<Assunto, 'pai'>, existePai: boolean): { w: number; h: number } {
  return a.pai && existePai ? { w: LARGURA.filha, h: ALTURA.filha } : { w: LARGURA.assunto, h: ALTURA.assunto };
}

type Canto = { x: number; y: number };

/** Uma tentativa de arranjo: linhas de até `larguraMax`, com as áreas já da mais alta para a mais baixa. */
function emLinhas(areas: { chave: string; w: number; h: number }[], larguraMax: number): { cantos: Map<string, Canto>; w: number; h: number } {
  const linhas: { y: number; h: number; colunas: { x: number; w: number; usado: number }[] }[] = [];
  const cantos = new Map<string, Canto>();
  for (const a of areas) {
    let posta = false;
    for (const linha of linhas) {
      // Primeiro tenta empilhar numa coluna que já existe e ainda tem altura sobrando.
      const coluna = linha.colunas.find((c) => a.w <= c.w && c.usado + VAO_REGIAO + a.h <= linha.h);
      if (coluna) {
        cantos.set(a.chave, { x: coluna.x, y: linha.y + coluna.usado + VAO_REGIAO });
        coluna.usado += VAO_REGIAO + a.h;
        posta = true;
        break;
      }
      // Depois, uma coluna nova ao lado, se a linha ainda tem largura.
      const ultima = linha.colunas[linha.colunas.length - 1]!;
      const x = ultima.x + ultima.w + VAO_REGIAO;
      if (a.h <= linha.h && x + a.w <= larguraMax) {
        linha.colunas.push({ x, w: a.w, usado: a.h });
        cantos.set(a.chave, { x, y: linha.y });
        posta = true;
        break;
      }
    }
    if (posta) continue;
    const anterior = linhas[linhas.length - 1];
    const y = anterior ? anterior.y + anterior.h + VAO_REGIAO : 0;
    linhas.push({ y, h: a.h, colunas: [{ x: 0, w: a.w, usado: a.h }] });
    cantos.set(a.chave, { x: 0, y });
  }
  const ultimaLinha = linhas[linhas.length - 1];
  return {
    cantos,
    w: Math.max(0, ...linhas.map((l) => l.colunas[l.colunas.length - 1]!.x + l.colunas[l.colunas.length - 1]!.w)),
    h: ultimaLinha ? ultimaLinha.y + ultimaLinha.h : 0,
  };
}

/**
 * Põe as áreas lado a lado, em linhas. Cada linha tem a altura da primeira área (a mais alta que
 * faltava); as seguintes entram em colunas ao lado e, quando sobra altura, empilhadas na mesma coluna.
 * Entre algumas larguras de linha, fica a que deixa o quadro inteiro mais perto de uma tela larga.
 */
function arrumarAreas(areas: { chave: string; w: number; h: number }[]): Map<string, Canto> {
  const soma = areas.reduce((s, a) => s + (a.w + VAO_REGIAO) * (a.h + VAO_REGIAO), 0);
  const base = Math.max(Math.sqrt(PROPORCAO * soma), ...areas.map((a) => a.w));
  let melhor: { cantos: Map<string, Canto>; nota: number } | null = null;
  for (const fator of [1, 0.85, 1.15, 1.3, 1.5]) {
    const tentativa = emLinhas(areas, base * fator);
    // A nota é o zoom com que o quadro inteiro caberia numa tela da proporção procurada.
    const nota = Math.min(PROPORCAO / Math.max(1, tentativa.w), 1 / Math.max(1, tentativa.h));
    if (!melhor || nota > melhor.nota * 1.0001) melhor = { cantos: tentativa.cantos, nota };
  }
  return melhor?.cantos ?? new Map<string, Canto>();
}

/**
 * Posição de cada cartão e a caixa de cada repositório. Uma região por repositório; dentro dela, os assuntos pela
 * atividade mais recente, com as filhas em coluna à direita do pai. Região grande ganha mais colunas, e as regiões
 * ficam lado a lado, da maior para a menor, em linhas de tela larga. A posição salva pela pessoa vale sobre a
 * automática, e as filhas sem posição salva acompanham o pai.
 */
export function calcularLayout(assuntos: Assunto[]): Layout {
  const porId = new Map(assuntos.map((a) => [a.id, a]));
  const ehRaiz = (a: Assunto) => !a.pai || !porId.has(a.pai);
  const visitados = new Set<string>();
  const filhasDe = (a: Assunto) =>
    a.filhas
      .map((id) => porId.get(id))
      .filter((f): f is Assunto => f !== undefined && f.pai === a.id)
      .sort(porData);

  type Bloco = { a: Assunto; w: number; h: number; filhas: Bloco[] };
  const montar = (a: Assunto, prof: number): Bloco => {
    visitados.add(a.id);
    const filhas = filhasDe(a)
      .filter((f) => !visitados.has(f.id))
      .map((f) => montar(f, prof + 1));
    const propria = prof === 0 ? { w: LARGURA.assunto, h: ALTURA.assunto } : { w: LARGURA.filha, h: ALTURA.filha };
    const alturaFilhas = filhas.reduce((s, f) => s + f.h, 0) + VAO_V * Math.max(0, filhas.length - 1);
    const larguraFilhas = Math.max(0, ...filhas.map((f) => f.w));
    return { a, w: propria.w + (filhas.length ? VAO_H + larguraFilhas : 0), h: Math.max(propria.h, alturaFilhas), filhas };
  };

  const posicoes = new Map<string, { x: number; y: number }>();
  const caixas = new Map<string, { x1: number; y1: number; x2: number; y2: number; assuntos: number; filhas: number }>();
  const ampliar = (regiao: string, p: { x: number; y: number }, w: number, h: number) => {
    const c = caixas.get(regiao) ?? { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity, assuntos: 0, filhas: 0 };
    c.x1 = Math.min(c.x1, p.x);
    c.y1 = Math.min(c.y1, p.y);
    c.x2 = Math.max(c.x2, p.x + w);
    c.y2 = Math.max(c.y2, p.y + h);
    caixas.set(regiao, c);
    return c;
  };
  const colocar = (b: Bloco, prof: number, x: number, topo: number, regiao: string) => {
    const propria = prof === 0 ? { w: LARGURA.assunto, h: ALTURA.assunto } : { w: LARGURA.filha, h: ALTURA.filha };
    const auto = { x, y: topo + (b.h - propria.h) / 2 };
    const p = b.a.pos ?? auto;
    posicoes.set(b.a.id, { x: Math.round(p.x), y: Math.round(p.y) });
    const c = ampliar(regiao, p, propria.w, propria.h);
    if (prof === 0) c.assuntos += 1;
    else c.filhas += 1;
    // As filhas ficam relativas à posição real do pai (a salva, se houver).
    const alturaFilhas = b.filhas.reduce((s, f) => s + f.h, 0) + VAO_V * Math.max(0, b.filhas.length - 1);
    let y = topo + (p.y - auto.y) + (b.h - alturaFilhas) / 2;
    const xFilhas = p.x + propria.w + VAO_H;
    for (const f of b.filhas) {
      colocar(f, prof + 1, xFilhas, y, regiao);
      y += f.h + VAO_V;
    }
  };

  const grupos = new Map<string, { nome: string; raizes: Assunto[] }>();
  for (const a of assuntos.filter(ehRaiz)) {
    const g = grupos.get(a.repo.chave) ?? { nome: a.repo.nome, raizes: [] };
    g.raizes.push(a);
    grupos.set(a.repo.chave, g);
  }

  // O arranjo de dentro de cada área, pelo automático (as posições salvas não mudam o lugar dos outros).
  const areas: { chave: string; nome: string; lugares: { b: Bloco; x: number; y: number }[]; w: number; h: number }[] = [];
  for (const [chave, g] of [...grupos].sort(([a], [b]) => a.localeCompare(b))) {
    const blocos = g.raizes.sort(porAtividade).map((a) => montar(a, 0));
    // Área grande, mais colunas: ela cresce para os dois lados, e não numa coluna alta.
    const colunas = Math.min(COLUNAS_MAX, Math.max(1, Math.round(Math.sqrt(1.5 * blocos.length))));
    const larguraMax = colunas * LARGURA.assunto + (colunas - 1) * VAO_BLOCO;
    const lugares: { b: Bloco; x: number; y: number }[] = [];
    let x = 0;
    let y = 0;
    let alturaDaLinha = 0;
    let largura = 0;
    for (const b of blocos) {
      if (x > 0 && x + b.w > larguraMax) {
        x = 0;
        y += alturaDaLinha + VAO_BLOCO;
        alturaDaLinha = 0;
      }
      lugares.push({ b, x, y });
      x += b.w + VAO_BLOCO;
      largura = Math.max(largura, x - VAO_BLOCO);
      alturaDaLinha = Math.max(alturaDaLinha, b.h);
    }
    areas.push({ chave, nome: g.nome, lugares, w: largura + 2 * MARGEM, h: y + alturaDaLinha + MARGEM_TOPO + MARGEM });
  }

  // Da mais alta para a mais baixa: cada linha do quadro começa pela maior área que faltava.
  areas.sort((a, b) => b.h - a.h || b.w - a.w || a.nome.localeCompare(b.nome, 'pt-BR') || a.chave.localeCompare(b.chave));
  const cantos = arrumarAreas(areas);
  const regioes: Regiao[] = [];
  for (const area of areas) {
    const canto = cantos.get(area.chave) ?? { x: 0, y: 0 };
    for (const l of area.lugares) colocar(l.b, 0, canto.x + MARGEM + l.x, canto.y + MARGEM_TOPO + l.y, area.chave);
    const c = caixas.get(area.chave)!;
    regioes.push({
      chave: area.chave,
      nome: area.nome,
      x: Math.round(c.x1 - MARGEM),
      y: Math.round(c.y1 - MARGEM_TOPO),
      w: Math.round(c.x2 - c.x1 + 2 * MARGEM),
      h: Math.round(c.y2 - c.y1 + MARGEM_TOPO + MARGEM),
      assuntos: c.assuntos,
      filhas: c.filhas,
    });
  }
  return { posicoes, regioes };
}

/** O assunto e todas as descendentes dele. */
export function descendentes(assuntos: Map<string, Assunto>, id: string): string[] {
  const lista: string[] = [];
  const fila = [...(assuntos.get(id)?.filhas ?? [])];
  const vistos = new Set([id]);
  while (fila.length) {
    const f = fila.shift()!;
    if (vistos.has(f) || !assuntos.has(f)) continue;
    vistos.add(f);
    lista.push(f);
    fila.push(...assuntos.get(f)!.filhas);
  }
  return lista;
}
