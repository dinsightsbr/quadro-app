// O "+" e a cor do cartão escondem com visibility (app.css): de longe são centenas de cartões à vista, e uma
// opacidade por controle vira um efeito à parte que o Chrome divide em camadas a cada quadro. Escondido com
// visibility, o controle não recebe foco: ele só aparece (e entra no Tab) com o foco no cartão. Para a frente isso
// basta, porque o cartão recebe o foco antes dos controles dele; para trás, o Shift+Tab a partir do cartão seguinte
// pulava os dois e parava no cartão. Aqui, o foco que chega a um cartão por Shift+Tab, vindo de fora dele, segue para
// o último controle do cartão (que já apareceu, com o foco nele): o mesmo caminho de quando tudo estava à vista.

const FOCAVEIS = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** Liga o Shift+Tab que para nos controles do cartão. Devolve a função que desliga. */
export function voltarPeloTab(raiz: HTMLElement): () => void {
  const doc = raiz.ownerDocument;
  // O foco só é desviado no meio de um Shift+Tab: a tecla desceu e ainda não subiu. Clique e foco posto pelo código
  // ficam onde foram postos.
  let voltando = false;
  const desceu = (e: KeyboardEvent) => {
    voltando = e.key === 'Tab' && e.shiftKey;
  };
  const subiu = () => {
    voltando = false;
  };
  const chegou = (e: FocusEvent) => {
    if (!voltando || !(e.target instanceof Element)) return;
    const no = e.target.closest<HTMLElement>('.react-flow__node');
    if (!no || !raiz.contains(no)) return;
    if (e.relatedTarget instanceof Node && no.contains(e.relatedTarget)) return;
    // O último que aceita o foco: o "+" e a cor já apareceram, porque o foco está no cartão.
    for (const c of [...no.querySelectorAll<HTMLElement>(FOCAVEIS)].reverse()) {
      if (c === e.target) return;
      c.focus();
      if (doc.activeElement === c) return;
    }
  };
  doc.addEventListener('keydown', desceu, true);
  doc.addEventListener('keyup', subiu, true);
  raiz.addEventListener('focus', chegou, true);
  return () => {
    doc.removeEventListener('keydown', desceu, true);
    doc.removeEventListener('keyup', subiu, true);
    raiz.removeEventListener('focus', chegou, true);
  };
}
