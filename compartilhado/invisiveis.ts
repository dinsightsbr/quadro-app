// O que um texto de fora pode esconder de quem lê: controles, marcas de direção e caracteres sem desenho. Uma lista só,
// para "Rodar no terminal" (que recusa), o pedido de permissão e a caixa de confiança (que mostram).

// Controles C0 (com Tab, Enter e Esc), DEL e C1 (o CSI de 8 bits), e os separadores de linha do Unicode.
// eslint-disable-next-line no-control-regex
export const CONTROLE = /[\u0000-\u001f\u007f-\u009f\u{2028}\u{2029}]/u;
// Marcas de direção de texto: escondidas, fazem o texto ler de um jeito na tela e chegar de outro a quem o executa.
export const DIRECAO = /[\u{61c}\u{200e}\u{200f}\u{202a}-\u{202e}\u{2066}-\u{2069}]/u;
// Sem desenho nenhum: hífen opcional, espaços de largura zero, preenchimentos e as "tags" do Unicode.
export const SEM_DESENHO = /[\u{ad}\u{34f}\u{115f}\u{1160}\u{17b4}\u{17b5}\u{180e}\u{200b}-\u{200d}\u{2060}-\u{2065}\u{206a}-\u{206f}\u{3164}\u{feff}\u{ffa0}\u{fff9}-\u{fffb}\u{e0000}-\u{e0fff}]/u;

const TODOS = new RegExp(`${CONTROLE.source}|${DIRECAO.source}|${SEM_DESENHO.source}`, 'gu');

/** O texto com cada caractere escondido trocado pelo código dele (`⟨U+202E⟩`). A quebra de linha e o Tab ficam como estão. */
export function comInvisiveisAVista(texto: string): string {
  return texto.replace(TODOS, (c) => (c === '\n' || c === '\t' ? c : `⟨U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}⟩`));
}
