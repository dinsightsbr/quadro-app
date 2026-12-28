// O foco dos diálogos. `ref={prenderFoco}` no elemento do diálogo: ao abrir, o foco entra nele (fica no campo com
// autoFocus, se já foi para lá, ou vai ao primeiro controle); o Tab e o Shift+Tab ficam dentro; ao fechar, o foco volta
// para quem estava com ele antes de abrir, se ninguém o levou para outro lugar no meio. O Esc de cada diálogo continua
// com ele. É uma ref de função (com a limpeza do React 19), e não um hook: entra no JSX de qualquer diálogo sem mexer
// na ordem dos hooks do componente.

const FOCAVEL = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable="true"]';
const DIALOGO = '[role="dialog"], [role="alertdialog"]';

/** O último elemento com foco fora de um diálogo: o autoFocus de dentro leva o foco antes de a ref ser ligada. */
let focoFora: HTMLElement | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', (e) => {
    const alvo = e.target instanceof HTMLElement ? e.target : null;
    if (alvo && !alvo.closest(DIALOGO)) focoFora = alvo;
  });
}

/** Os controles que o Tab alcança dentro de `raiz`, na ordem do documento. Sem medir a página (vale no jsdom também). */
export function focaveis(raiz: HTMLElement): HTMLElement[] {
  return [...raiz.querySelectorAll<HTMLElement>(FOCAVEL)].filter((e) => {
    if (e.tabIndex < 0 || (e as HTMLButtonElement).disabled) return false;
    if (e.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    return e.style.visibility !== 'hidden' && e.style.display !== 'none';
  });
}

export function prenderFoco(raiz: HTMLElement | null): (() => void) | undefined {
  if (!raiz) return undefined;
  const ativo = document.activeElement as HTMLElement | null;
  const antes = ativo && ativo !== document.body && !raiz.contains(ativo) ? ativo : focoFora;
  if (!raiz.contains(document.activeElement)) (raiz.querySelector<HTMLElement>('[autofocus], [data-foco-inicial]') ?? focaveis(raiz)[0] ?? raiz).focus({ preventScroll: true });
  const tecla = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || e.defaultPrevented) return;
    const lista = focaveis(raiz);
    const agora = document.activeElement;
    if (lista.length === 0) {
      e.preventDefault();
      return;
    }
    const primeiro = lista[0]!;
    const ultimo = lista[lista.length - 1]!;
    if (e.shiftKey && (agora === primeiro || !raiz.contains(agora))) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && (agora === ultimo || !raiz.contains(agora))) {
      e.preventDefault();
      primeiro.focus();
    }
  };
  raiz.addEventListener('keydown', tecla);
  return () => {
    raiz.removeEventListener('keydown', tecla);
    // Só devolve se o foco ficou sem dono (o diálogo saiu com ele) ou ainda está dentro: o clique que levou o foco a
    // outro lugar vale. A volta espera o React terminar de tirar o diálogo da página.
    queueMicrotask(() => {
      const depois = document.activeElement;
      if (antes && antes.isConnected && (!depois || depois === document.body || raiz.contains(depois))) antes.focus({ preventScroll: true });
    });
  };
}
