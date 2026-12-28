// O único arquivo que importa o xterm.js. Os imports são sob demanda (`import()`): o código e o estilo do terminal só
// são baixados e ficam na memória quando a pessoa abre um terminal.

import { comEstiloSemInline, estiloDaCelulaPeloCssom } from './estiloSemInline.ts';
import type { CriarTela } from './terminal.ts';

/** O terminal é sempre escuro, nos dois temas do quadro: as cores ANSI dos programas contam com isso. */
const TEMA = { background: '#15171c', foreground: '#e7e8ea', cursor: '#e7e8ea', cursorAccent: '#15171c', selectionBackground: '#3a4050' };

export async function carregarXterm(): Promise<CriarTela> {
  const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit'), import('@xterm/xterm/css/xterm.css')]);
  // A cor RGB das células vai num `style` que a CSP recusa: pelo CSSOM (estiloSemInline.ts).
  estiloDaCelulaPeloCssom();
  return (caixa) => {
    // O xterm cria `<style>`, que a CSP recusa: enquanto ele monta, eles viram folhas construídas (estiloSemInline.ts).
    const { terminal, ajuste } = comEstiloSemInline(() => {
      const terminal = new Terminal({
        fontFamily: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 12.5,
        lineHeight: 1.15,
        scrollback: 3000,
        cursorBlink: false,
        theme: TEMA,
      });
      const ajuste = new FitAddon();
      terminal.loadAddon(ajuste);
      terminal.open(caixa);
      return { terminal, ajuste };
    });
    return {
      escrever: (dados, depois) => terminal.write(dados, depois),
      reiniciar: () => terminal.reset(),
      ajustar: () => {
        try {
          ajuste.fit();
        } catch {
          // caixa ainda sem tamanho: fica o que o terminal tem
        }
        return { cols: terminal.cols, rows: terminal.rows };
      },
      aoDigitar: (fn) => {
        terminal.onData(fn);
        // Dados binários (relatos de mouse em alguns modos) seguem como texto de um byte por caractere.
        terminal.onBinary(fn);
      },
      focar: () => terminal.focus(),
      destruir: () => terminal.dispose(),
    };
  };
}
