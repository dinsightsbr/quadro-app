// A sessão deste navegador no Quadro (servidor/entrada.ts), do lado da página: a chave que veio no endereço, a troca dela
// pela sessão e o aviso de que a sessão acabou. O cookie fica com o navegador; o segredo que vem no corpo, no `localStorage`.

import { guardarSegredo, pedirApi } from '../comum/pedirApi.ts';

/** Quem quer saber que o servidor disse "você não entrou" (a tela da entrada). */
let aoSair: (() => void) | null = null;
export const ouvirSaida = (fn: () => void): (() => void) => {
  aoSair = fn;
  return () => {
    if (aoSair === fn) aoSair = null;
  };
};

/**
 * Toda resposta da API passa por aqui: o 401 do servidor desta máquina leva a página à tela de entrada. O 401 que vem de
 * outra máquina, pelo repasse, não traz `entrar`: é do pareamento, não desta sessão.
 */
export function conferirSessao(status: number, dados: unknown): void {
  if (status === 401 && (dados as { entrar?: unknown } | null)?.entrar === true) aoSair?.();
}

const CHAVE = /^#entrar=([A-Za-z0-9_-]{1,200})$/;

/** A chave do link, tirada do endereço na hora: ela não fica no histórico, num favorito nem num endereço copiado. */
export function tirarChaveDoEndereco(): string | null {
  const m = CHAVE.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return m[1]!;
}

/** Troca a chave pela sessão. null: entrou; senão, por que não. */
export async function entrarComChave(chave: string): Promise<string | null> {
  try {
    const r = await pedirApi('/api/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chave }) });
    const dados = (await r.json().catch(() => null)) as { erro?: string; segredo?: unknown } | null;
    if (r.ok) {
      guardarSegredo(dados?.segredo);
      return null;
    }
    return dados?.erro ?? `O servidor respondeu ${r.status}.`;
  } catch {
    return 'O Quadro não respondeu. Ele está ligado? Suba com npm start.';
  }
}

/** Este navegador já entrou? Uma pergunta só. Sem resposta do servidor, a tela de sempre é quem diz que ele está fora do ar. */
export async function jaEntrou(): Promise<boolean> {
  try {
    return (await pedirApi('/api/saude', { cache: 'no-store' })).status !== 401;
  } catch {
    return true;
  }
}

/** Encerra a sessão deste navegador: o servidor apaga o cookie, e a página, o segredo. */
export async function sair(): Promise<void> {
  await pedirApi('/api/sair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
  guardarSegredo(null);
  aoSair?.();
}
