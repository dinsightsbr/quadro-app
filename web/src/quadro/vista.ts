// Para onde o quadro olha: ao abrir (os assuntos mais recentes, a um zoom que dá para ler) e ao abrir
// um cartão (perto dele, na parte do quadro que o painel não cobre). Aqui ficam só as contas; quem
// move o quadro é o Quadro.tsx.

export type Caixa = { x: number; y: number; w: number; h: number };
/** O mesmo que o viewport do React Flow: tela = mundo × zoom + (x, y). */
export type Vista = { x: number; y: number; zoom: number };

/** Abaixo disto o texto dos cartões não dá para ler: o quadro não abre mais longe do que isto se não couber tudo. */
const ZOOM_LEGIVEL = 0.6;
const ZOOM_MINIMO_AO_ABRIR = 0.5;
/** O zoom a que o quadro chega quando um cartão é aberto. */
const ZOOM_DO_CARTAO = 0.85;
/** Abaixo disto os cartões mostram só o estado e o título, em letra grande. */
export const ZOOM_DE_LONGE = 0.45;
/**
 * Abaixo disto o cartão vira um bloco sem texto: a cor do estado numa marca grande e a barra da conta. A 20% a letra
 * do título (36 px) tem 7 px na tela; mais longe que isso ela não se lê, e pintá-la em centenas de cartões é o que
 * ainda pesava ao andar pelo quadro inteiro.
 */
export const ZOOM_DE_MUITO_LONGE = 0.2;
/** Quantos assuntos recentes o quadro tenta pôr na tela ao abrir. */
export const RECENTES_AO_ABRIR = 8;
const LARGURA_DO_PAINEL = 492;
/** A folga entre o que o quadro enquadra e as bordas do palco. */
const MARGEM = { topo: 24, lado: 24, baixo: 24 };

/** A menor caixa que contém todas; null se não há nenhuma. */
export function envolver(caixas: Caixa[]): Caixa | null {
  if (caixas.length === 0) return null;
  const x = Math.min(...caixas.map((c) => c.x));
  const y = Math.min(...caixas.map((c) => c.y));
  return { x, y, w: Math.max(...caixas.map((c) => c.x + c.w)) - x, h: Math.max(...caixas.map((c) => c.y + c.h)) - y };
}

/** A largura do quadro que continua à vista com o painel do assunto aberto (em tela estreita o painel cobre tudo). */
function larguraVisivel(larguraDoPalco: number, comPainel: boolean): number {
  if (!comPainel || larguraDoPalco <= 760) return larguraDoPalco;
  return Math.max(0, larguraDoPalco - Math.min(LARGURA_DO_PAINEL, larguraDoPalco - 24) - 24);
}

/** Ao abrir um cartão: chega perto (85%, ou o zoom atual se já estava mais perto) e o deixa no meio da parte visível. */
export function vistaDoCartao(cartao: Caixa, palco: { w: number; h: number }, zoomAtual: number, comPainel = true): Vista {
  const zoom = Math.min(1, Math.max(zoomAtual, ZOOM_DO_CARTAO));
  const largura = larguraVisivel(palco.w, comPainel);
  return { x: largura / 2 - (cartao.x + cartao.w / 2) * zoom, y: palco.h / 2 - (cartao.y + cartao.h / 2) * zoom, zoom };
}

/** "Ver tudo": o quadro inteiro na parte da tela que o painel, se aberto, deixa livre, sem passar de 100%. */
export function vistaDeTudo(tudo: Caixa, palco: { w: number; h: number }, comPainel = false): Vista {
  const util = { w: Math.max(1, larguraVisivel(palco.w, comPainel) - 2 * MARGEM.lado), h: Math.max(1, palco.h - MARGEM.topo - MARGEM.baixo) };
  const zoom = Math.min(1, util.w / Math.max(1, tudo.w), util.h / Math.max(1, tudo.h));
  return { x: MARGEM.lado + util.w / 2 - (tudo.x + tudo.w / 2) * zoom, y: MARGEM.topo + util.h / 2 - (tudo.y + tudo.h / 2) * zoom, zoom };
}

/**
 * Ao abrir o quadro. Se tudo cabe a um zoom legível, mostra tudo (sem passar de 100%). Senão, enquadra
 * os assuntos mais recentes (`recentes`, do mais novo para o mais antigo: tantos quantos couberem a
 * pelo menos 50%), por volta de 60%, sem mostrar o vazio além das bordas do quadro.
 */
export function vistaInicial(tudo: Caixa, recentes: Caixa[], palco: { w: number; h: number }): Vista {
  const util = { w: Math.max(1, palco.w - 2 * MARGEM.lado), h: Math.max(1, palco.h - MARGEM.topo - MARGEM.baixo) };
  const cabe = (c: Caixa) => Math.min(util.w / Math.max(1, c.w), util.h / Math.max(1, c.h));
  const centrada = (c: Caixa, zoom: number): Vista => ({
    x: MARGEM.lado + util.w / 2 - (c.x + c.w / 2) * zoom,
    y: MARGEM.topo + util.h / 2 - (c.y + c.h / 2) * zoom,
    zoom,
  });
  if (cabe(tudo) >= ZOOM_LEGIVEL || recentes.length === 0) return vistaDeTudo(tudo, palco);

  let alvo = recentes[0]!;
  for (let k = recentes.length; k > 1; k -= 1) {
    const grupo = envolver(recentes.slice(0, k))!;
    if (cabe(grupo) >= ZOOM_MINIMO_AO_ABRIR) {
      alvo = grupo;
      break;
    }
  }
  const zoom = Math.min(ZOOM_LEGIVEL, Math.max(ZOOM_MINIMO_AO_ABRIR, cabe(alvo)));
  const v = centrada(alvo, zoom);
  // Numa direção em que o quadro é maior que a tela, a tela não passa da borda dele; na outra, ele fica centrado.
  const dentro = (pos: number, inicio: number, tamanho: number, margem: number, espaco: number) =>
    tamanho * zoom <= espaco ? margem + (espaco - tamanho * zoom) / 2 - inicio * zoom : Math.min(margem - inicio * zoom, Math.max(margem + espaco - (inicio + tamanho) * zoom, pos));
  return { x: dentro(v.x, tudo.x, tudo.w, MARGEM.lado, util.w), y: dentro(v.y, tudo.y, tudo.h, MARGEM.topo, util.h), zoom };
}
