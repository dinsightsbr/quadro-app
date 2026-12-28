// O gesto do ponteiro no quadro (arrastar um cartão, andar com o fundo) que não fica preso.
//
// O React Flow entrega o arraste ao d3-drag e o pan ao d3-zoom. Os dois começam o gesto no `mousedown`,
// põem os ouvintes de `mousemove` e `mouseup` na janela e só terminam no `mouseup`: ninguém olha
// `buttons`, o teclado ou o foco. Se o `mouseup` não chega (o botão subiu durante um menu de contexto,
// fora da janela, numa troca de foco, ou a janela que hospeda a página não repassou o evento), o cartão
// ou o quadro fica preso ao ponteiro. O vigia abaixo encerra o gesto nesses casos, entregando ao d3 o
// `mouseup` que faltou.

export type FimDoGesto = 'soltar' | 'cancelar';

/** Até esta distância do `mousedown`, em pixels, o ponteiro não arrastou nada: é o `nodeDragThreshold` padrão do React Flow. */
const LIMIAR_DE_ARRASTE = 1;

/** Onde o gesto começou, o último ponto em que o botão estava apertado e se o ponteiro já passou do limiar. */
type Gesto = { alvo: Node; x0: number; y0: number; x: number; y: number; andou: boolean };

/** Os "puxar e soltar" à espera do ponteiro (o "+" do cartão). Cancelar o gesto cancela a espera. */
const esperas = new Set<AbortController>();

/**
 * Vigia os gestos que começam dentro do `palco` (a área do React Flow) e garante que eles terminem. Gesto é
 * o que o React Flow aceita: `mousedown` do botão esquerdo (arraste do cartão e pan) ou do meio (pan). O
 * botão direito e o que nasce fora do palco (barra de busca, formulários) não são gestos: nada a encerrar.
 * - movimento do ponteiro sem botão apertado (`buttons` 0): `soltar`, como se o botão tivesse sido solto;
 * - Esc, janela sem foco, página escondida ou menu de contexto: `cancelar` (quem arrasta desfaz o que fez);
 * - arraste nativo do navegador (imagem, link, texto selecionado) não começa dentro do palco.
 * `aoEncerrar` é chamado antes de o gesto terminar. Devolve a função que desliga o vigia.
 */
export function vigiarArraste(palco: HTMLElement, aoEncerrar: (como: FimDoGesto) => void = () => {}): () => void {
  const doc = palco.ownerDocument;
  const janela = doc.defaultView!;
  const fim = new AbortController();
  const naCaptura = { capture: true, signal: fim.signal };
  /** null sem gesto em andamento. */
  let gesto: Gesto | null = null;
  let entregando = false;
  let engolirClique = false;

  const encerrar = (como: FimDoGesto): boolean => {
    const g = gesto;
    if (!g) return false;
    gesto = null;
    // O gesto acabou aqui. Se o `mouseup` de verdade ainda vier, o clique dele não vale depois de um arraste ou de
    // um cancelamento. Sem arraste, vale: foi um clique em que um movimento chegou sem botão antes do `mouseup`.
    engolirClique = como === 'cancelar' || g.andou;
    if (como === 'cancelar') {
      for (const espera of esperas) espera.abort();
      esperas.clear();
    }
    aoEncerrar(como);
    // O `mouseup` que faltou. O d3 procura os ouvintes dele em `view` (a janela) e lê a posição. `view` vai
    // por fora do construtor, que no jsdom dos testes recusa a janela. Ele sai de onde o gesto começou, como
    // o de verdade sairia de baixo do ponteiro: o React Flow engole o clique seguinte a um `mouseup` de fora do cartão.
    const mouseup = new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: g.x, clientY: g.y, button: 0, buttons: 0 });
    Object.defineProperty(mouseup, 'view', { value: janela });
    entregando = true;
    try {
      (g.alvo.isConnected && palco.contains(g.alvo) ? g.alvo : palco).dispatchEvent(mouseup);
    } finally {
      entregando = false;
    }
    return true;
  };

  // Na captura e na janela, postos antes dos ouvintes do d3: rodam primeiro, mesmo com o d3 parando o evento.
  janela.addEventListener(
    'mousedown',
    (e) => {
      engolirClique = false;
      const alvo = e.target;
      gesto = e.button <= 1 && alvo instanceof Node && palco.contains(alvo) ? { alvo, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, andou: false } : null;
    },
    naCaptura,
  );
  janela.addEventListener(
    'mousemove',
    (e) => {
      if (!gesto) return;
      if (e.buttons === 0) return void encerrar('soltar');
      gesto.x = e.clientX;
      gesto.y = e.clientY;
      gesto.andou ||= Math.hypot(e.clientX - gesto.x0, e.clientY - gesto.y0) > LIMIAR_DE_ARRASTE;
    },
    naCaptura,
  );
  janela.addEventListener(
    'mouseup',
    () => {
      if (entregando) return;
      gesto = null;
      if (engolirClique) janela.setTimeout(() => (engolirClique = false), 0);
    },
    naCaptura,
  );
  janela.addEventListener(
    'click',
    (e) => {
      // Só clique de mouse: o do teclado (`detail` 0) não vem de `mouseup` nenhum.
      if (!engolirClique || e.detail === 0) return;
      engolirClique = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    naCaptura,
  );
  janela.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !encerrar('cancelar')) return;
      // Este Esc cancelou o gesto: não fecha o painel nem limpa a busca.
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    naCaptura,
  );
  // O menu de contexto consome o `mouseup`. No macOS, Ctrl + clique abre o menu e chega como botão esquerdo:
  // o React Flow começa o arraste do cartão e ele ficaria à espera, engolindo o próximo Esc.
  janela.addEventListener('contextmenu', () => void encerrar('cancelar'), naCaptura);
  // Sem captura: o `blur` de um campo não borbulha até a janela; aqui só chega o da própria janela.
  janela.addEventListener('blur', () => void encerrar('cancelar'), { signal: fim.signal });
  doc.addEventListener('visibilitychange', () => void (doc.visibilityState === 'hidden' && encerrar('cancelar')), { signal: fim.signal });
  palco.addEventListener(
    'dragstart',
    (e) => {
      // O alvo pode ser o nó de texto da seleção arrastada.
      const no = e.target as Node | null;
      const alvo = no?.nodeType === 1 ? (no as Element) : no?.parentElement;
      if (!alvo?.closest('input, textarea, [contenteditable]')) e.preventDefault();
    },
    naCaptura,
  );
  return () => fim.abort();
}

/**
 * "Puxar e soltar" a partir de um `pointerdown` (o "+" do cartão): chama `feito` uma vez quando o ponteiro
 * é solto, mesmo que o `pointerup` não chegue (vale o primeiro movimento sem botão). Se o vigia cancelar o
 * gesto (Esc, janela sem foco, página escondida) ou o menu de contexto abrir (no macOS, Ctrl + clique chega
 * como botão principal e o menu consome o `pointerup`), `feito` não é chamado.
 */
export function aoSoltarPonteiro(feito: () => void, janela: Window = document.defaultView ?? window): void {
  const espera = new AbortController();
  esperas.add(espera);
  const desistir = () => {
    espera.abort();
    esperas.delete(espera);
  };
  const soltar = () => {
    desistir();
    feito();
  };
  const opcoes = { capture: true, signal: espera.signal };
  janela.addEventListener('pointerup', soltar, opcoes);
  janela.addEventListener('pointermove', (e) => void (e.buttons === 0 && soltar()), opcoes);
  janela.addEventListener('pointercancel', desistir, opcoes);
  janela.addEventListener('contextmenu', desistir, opcoes);
}
