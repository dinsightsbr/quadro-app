/**
 * Copia um texto para a área de transferência, a pedido de um clique. Tenta a API do navegador e, onde ela não existe
 * ou é recusada, o jeito antigo (selecionar num campo escondido e pedir a cópia ao documento). Devolve false quando
 * nenhum dos dois copiou: aí quem chamou avisa a pessoa para copiar à mão.
 */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // sem permissão ou página sem foco: tenta o jeito antigo
  }
  if (typeof document.execCommand !== 'function') return false;
  const campo = document.createElement('textarea');
  campo.value = texto;
  campo.setAttribute('readonly', '');
  campo.setAttribute('aria-hidden', 'true');
  campo.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0';
  document.body.append(campo);
  try {
    campo.focus();
    campo.select();
    return document.execCommand('copy') === true;
  } catch {
    return false;
  } finally {
    campo.remove();
  }
}
