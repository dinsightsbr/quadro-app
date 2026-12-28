// O modo denso: listas e cartões mais compactos em todas as abas (estilo/paleta.css, `:root[data-denso]`). A escolha é
// deste navegador (localStorage) e entra antes da primeira pintura (main.tsx), como o tema.

const CHAVE = 'quadro-denso';

export function lerDenso(): boolean {
  try {
    return localStorage.getItem(CHAVE) === '1';
  } catch {
    return false;
  }
}

export function aplicarDenso(ligado: boolean, raiz: HTMLElement = document.documentElement): void {
  if (ligado) raiz.dataset.denso = '1';
  else delete raiz.dataset.denso;
}

export function gravarDenso(ligado: boolean): void {
  try {
    localStorage.setItem(CHAVE, ligado ? '1' : '0');
  } catch {
    // sem localStorage (modo privado): vale só nesta página
  }
}
