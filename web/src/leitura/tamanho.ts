// O tamanho do painel do assunto (lateral, largo ou tela cheia), a largura escolhida pela alça e se os detalhes estão
// abertos. As escolhas ficam guardadas neste navegador, como a largura do terminal.

export type Tamanho = 'painel' | 'largo' | 'cheio';

export const CHAVE_TAMANHO = 'quadro.painel.tamanho';
export const CHAVE_DETALHES = 'quadro.painel.detalhes';

function ler(chave: string): string | null {
  try {
    return globalThis.localStorage?.getItem(chave) ?? null;
  } catch {
    return null;
  }
}
function gravar(chave: string, valor: string): void {
  try {
    globalThis.localStorage?.setItem(chave, valor);
  } catch {
    // Sem armazenamento (navegação privada): a escolha vale só até recarregar.
  }
}

export function lerTamanho(): Tamanho {
  const v = ler(CHAVE_TAMANHO);
  return v === 'largo' || v === 'cheio' ? v : 'painel';
}
export const guardarTamanho = (t: Tamanho) => gravar(CHAVE_TAMANHO, t);

/** Os detalhes do assunto (objetivo inteiro, conta, sessão, passagem, família) nascem fechados. */
export const lerDetalhes = (): boolean => ler(CHAVE_DETALHES) === '1';
export const guardarDetalhes = (aberto: boolean) => gravar(CHAVE_DETALHES, aberto ? '1' : '0');

/**
 * A largura que a pessoa escolheu pela alça da borda esquerda, uma por tamanho (o lateral e o largo; a tela cheia não
 * tem alça). Sem escolha, vale a largura de sempre do CSS.
 */
export const CHAVE_LARGURA = 'quadro.painel.largura';
export const LARGURA_MINIMA = 360;
/** As larguras de sempre (leitura.css e app.css), de onde a alça parte quando ainda não há escolha. */
export const LARGURA_PADRAO: Record<Exclude<Tamanho, 'cheio'>, number> = { painel: 492, largo: 1000 };

/** Entre o mínimo e a janela (com a margem de 12 px de cada lado), em pixels inteiros. */
export function limitarLargura(px: number, janela: number): number {
  return Math.round(Math.max(LARGURA_MINIMA, Math.min(px, janela - 24)));
}
export function lerLarguraDoPainel(t: Tamanho): number | null {
  if (t === 'cheio') return null;
  const v = Number(ler(`${CHAVE_LARGURA}.${t}`));
  return Number.isFinite(v) && v >= LARGURA_MINIMA ? Math.round(v) : null;
}
export function guardarLarguraDoPainel(t: Tamanho, px: number | null): void {
  if (t === 'cheio') return;
  if (px === null) {
    try {
      globalThis.localStorage?.removeItem(`${CHAVE_LARGURA}.${t}`);
    } catch {
      // sem armazenamento: nada a tirar
    }
    return;
  }
  gravar(`${CHAVE_LARGURA}.${t}`, String(Math.round(px)));
}

/** O atalho que alterna a tela cheia: F, sem modificador e fora de campo de texto (e do terminal). */
export function ehAtalhoTelaCheia(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; target: EventTarget | null }): boolean {
  if (e.key !== 'f' && e.key !== 'F') return false;
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const alvo = e.target as (HTMLElement & { isContentEditable?: boolean }) | null;
  if (!alvo || typeof alvo.closest !== 'function') return true;
  if (alvo.isContentEditable) return false;
  return !alvo.closest('input, textarea, select, [contenteditable="true"], .xterm');
}
