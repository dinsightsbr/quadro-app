// O palco do quadro tem tamanho que o React Flow já conhece? Só aí um movimento pode ser animado.
//
// O React Flow guarda o tamanho do palco pelo ResizeObserver, para a animação de zoom. Com o quadro escondido
// (aba Issues e PRs) esse tamanho vira 0 × 0, e o aviso do tamanho novo só chega depois do primeiro quadro de
// animação com o palco de volta. Um movimento animado pedido nesse intervalo (o atalho "N cartões") interpola
// com largura zero, a vista vira NaN e a interface inteira cai. Sem animação não há interpolação: o quadro
// pula direto para o lugar, e é o que se faz enquanto `podeAnimar` diz que não.

type Janela = { ResizeObserver?: typeof ResizeObserver; requestAnimationFrame: (f: () => void) => unknown };

export function vigiarPalco(palco: Element, janela: Janela = window): { podeAnimar: () => boolean; parar: () => void } {
  if (!janela.ResizeObserver) return { podeAnimar: () => true, parar: () => {} };
  const temTamanho = (c: { width: number; height: number }) => c.width > 0 && c.height > 0;
  let aVista = temTamanho(palco.getBoundingClientRect());
  let pode = aVista;
  const observador = new janela.ResizeObserver((entradas) => {
    const caixa = entradas[0]?.contentRect;
    if (!caixa) return;
    aVista = temTamanho(caixa);
    if (!aVista) {
      pode = false;
      return;
    }
    // O aviso do React Flow vem neste mesmo lote: no quadro de animação seguinte ele já tem o tamanho novo.
    janela.requestAnimationFrame(() => {
      if (aVista) pode = true;
    });
  });
  observador.observe(palco);
  return { podeAnimar: () => pode, parar: () => observador.disconnect() };
}
