// A página aberta é mais antiga do que a que o servidor serve agora? Depois de "Atualizar" o Quadro, a janela que já
// estava aberta continua com o código de antes até ser recarregada, com os defeitos que a versão nova já corrigiu.
//
// A marca de um build são os arquivos que o `index.html` dele carrega (`/assets/index-<hash>.js` e o CSS): o nome muda
// quando o conteúdo muda. A página lê a própria marca do documento, ao nascer, e de tempos em tempos lê o `index.html`
// que o servidor serve agora (um arquivo estático deste servidor: nenhuma rota nova, nada de fora). Marca diferente: há
// um build mais novo. Nada recarrega sozinho: a tela só avisa, e quem recarrega é a pessoa.

const ASSET = /\/assets\/[^"'\s>]+\.(?:js|css)/;
const limpo = (alvo: string): string => alvo.replace(/^\.?\/?/, '/').replace(/[?#].*$/, '');

/** Os arquivos de `/assets/` que um `index.html` carrega (o script de entrada e as folhas de estilo), em ordem fixa. */
export function marcaDoHtml(html: string): string | null {
  const achados = new Set<string>();
  for (const m of html.matchAll(/<(script|link)\b([^>]*)>/gi)) {
    const atributos = m[2] ?? '';
    if (m[1]!.toLowerCase() === 'link' && !/\brel\s*=\s*["']?stylesheet/i.test(atributos)) continue;
    const alvo = /\b(?:src|href)\s*=\s*["']?([^"'\s>]+)/i.exec(atributos)?.[1];
    if (alvo && ASSET.test(alvo)) achados.add(limpo(alvo));
  }
  return achados.size ? [...achados].sort().join('|') : null;
}

/** A marca da página aberta, como o `index.html` dela a escreveu. Lida ao nascer, antes de qualquer carga sob demanda. */
export function marcaDoDocumento(doc: Pick<Document, 'querySelectorAll'>): string | null {
  const achados = new Set<string>();
  for (const el of doc.querySelectorAll('script[src], link[rel="stylesheet"][href]')) {
    const alvo = el.getAttribute('src') ?? el.getAttribute('href');
    if (alvo && ASSET.test(alvo)) achados.add(limpo(alvo));
  }
  return achados.size ? [...achados].sort().join('|') : null;
}

/**
 * Há um build mais novo? Só quando as duas marcas existem e diferem: sem marca (o servidor de desenvolvimento do Vite,
 * o `index.html` que não veio, uma resposta que não é a página), "não sei" nunca vira aviso.
 */
export const haBuildNovo = (daPagina: string | null, doServidor: string | null): boolean => daPagina !== null && doServidor !== null && daPagina !== doServidor;

/** De quanto em quanto tempo a página confere (e também quando a janela volta a ficar à vista). */
export const CONFERIR_A_CADA_MS = 60_000;
