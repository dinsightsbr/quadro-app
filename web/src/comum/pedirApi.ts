// O único lugar da página que fala com a rede. Todo pedido a `/api` leva o segredo da sessão (servidor/entrada.ts): o cookie
// sozinho não abre nada, porque o navegador o manda também a outra porta desta máquina. `testes/fonteDaPagina.test.ts`
// reprova pedido feito por fora daqui.

const CHAVE = 'quadro.segredo';
const FORMATO = /^[A-Za-z0-9_-]{43}$/;
/** Só quando o navegador não deixa guardar (navegação privada, armazenamento bloqueado): vale até a página fechar. */
let soNaMemoria: string | null = null;

function lerSegredo(): string | null {
  try {
    const lido = localStorage.getItem(CHAVE);
    if (lido !== null && FORMATO.test(lido)) return lido;
  } catch {
    // sem armazenamento
  }
  return soNaMemoria;
}

/** Guarda o segredo que veio na entrada; null apaga. O `localStorage` é separado por porta, ao contrário do cookie. */
export function guardarSegredo(segredo: unknown): void {
  const valido = typeof segredo === 'string' && FORMATO.test(segredo) ? segredo : null;
  soNaMemoria = null;
  try {
    if (valido) localStorage.setItem(CHAVE, valido);
    else localStorage.removeItem(CHAVE);
  } catch {
    soNaMemoria = valido;
  }
}

export type OpcoesDoPedido = Omit<RequestInit, 'headers'> & { headers?: Record<string, string> };

/** Um pedido a `/api/…` deste servidor. O segredo não vai a mais lugar nenhum. */
export async function pedirApi(caminho: string, o?: OpcoesDoPedido): Promise<Response> {
  if (!caminho.startsWith('/api/')) throw new Error('pedirApi só fala com /api/ deste servidor');
  const segredo = lerSegredo();
  return fetch(caminho, segredo ? { ...o, headers: { ...o?.headers, 'X-Quadro-Segredo': segredo } } : o);
}

/** O `index.html` que o servidor serve agora: um arquivo, sem credencial. */
export const pedirPagina = (): Promise<Response> => fetch('/', { cache: 'no-store', headers: { accept: 'text/html' } });
