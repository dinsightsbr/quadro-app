// A CSP do Quadro não aceita estilo inline: nem `style="…"` de HTML, nem `<style>`. O xterm cria três `<style>` (a
// barra de rolagem, o tamanho das células e o tema) com conteúdo que muda, e não aceita nonce; hash não serve, porque o
// texto muda. Enquanto ele monta (`new Terminal` e `open`, síncronos), o `<style>` que ele pede vira um elemento inerte
// (`<template>`) cujo `textContent` escreve numa folha construída (`adoptedStyleSheets`): CSSOM, que a CSP não barra. O
// xterm só usa desses elementos o `appendChild`, o `textContent =` e o `remove()` (conferido no 6.0; confira de novo ao
// trocar a versão dele).

/** `Folha: null` faz de conta que o navegador não tem folha construída (o teste). */
type Opcoes = { documento?: Document; Folha?: typeof CSSStyleSheet | null };

export function comEstiloSemInline<T>(fn: () => T, { documento = document, Folha = globalThis.CSSStyleSheet }: Opcoes = {}): T {
  if (!Folha || typeof Folha.prototype.replaceSync !== 'function' || !('adoptedStyleSheets' in documento)) return fn();
  const doDocumento = documento.createElement;
  const criar = function (this: Document, nome: string, opcoes?: ElementCreationOptions) {
    if (String(nome).toLowerCase() !== 'style') return doDocumento.call(this, nome, opcoes);
    return folhaComoElemento(documento, doDocumento.call(this, 'template'), new Folha());
  };
  Object.defineProperty(documento, 'createElement', { configurable: true, writable: true, value: criar });
  try {
    return fn();
  } finally {
    delete (documento as { createElement?: unknown }).createElement;
  }
}

/**
 * A cor RGB de 24 bits (e a ajustada pelo contraste mínimo) o renderizador DOM do xterm põe com
 * `span.setAttribute('style', …)` na célula, a cada quadro; a CSP barra esse atributo (`style-src-attr`) e a cor some
 * sem erro na tela (o `claude` pinta assim). Aqui o `setAttribute('style')` de um `<span>` vira `style.cssText`, CSSOM,
 * que a CSP não barra. Não abre brecha: o HTML injetado não passa por `setAttribute` (o parser põe o atributo direto, e
 * ele continua barrado), e quem chama `setAttribute` já é script da própria página. Só o `<span>` (a célula do xterm 6,
 * conferido no `DomRendererRowFactory`; confira de novo ao trocar a versão dele). Instala uma vez, quando o terminal é
 * baixado.
 */
export function estiloDaCelulaPeloCssom(janela: { HTMLSpanElement: typeof HTMLSpanElement; Element: typeof Element } = globalThis): void {
  const proto = janela.HTMLSpanElement.prototype;
  if (Object.prototype.hasOwnProperty.call(proto, 'setAttribute')) return;
  const doElemento = janela.Element.prototype.setAttribute;
  Object.defineProperty(proto, 'setAttribute', {
    configurable: true,
    writable: true,
    value: function setAttribute(this: HTMLSpanElement, nome: string, valor: string): void {
      if (String(nome).toLowerCase() === 'style') {
        this.style.cssText = String(valor);
        return;
      }
      doElemento.call(this, nome, valor);
    },
  });
}

function folhaComoElemento(documento: Document, elemento: HTMLElement, folha: CSSStyleSheet): HTMLElement {
  let texto = '';
  documento.adoptedStyleSheets = [...documento.adoptedStyleSheets, folha];
  Object.defineProperty(elemento, 'textContent', {
    configurable: true,
    get: () => texto,
    set: (v: unknown) => {
      texto = v == null ? '' : String(v);
      folha.replaceSync(texto);
    },
  });
  const tirar = elemento.remove.bind(elemento);
  elemento.remove = () => {
    documento.adoptedStyleSheets = documento.adoptedStyleSheets.filter((f) => f !== folha);
    tirar();
  };
  elemento.dataset.folhaConstruida = '';
  return elemento;
}
