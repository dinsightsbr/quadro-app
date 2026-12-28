// O `POST /api/bilhete` de mentira dos testes de tela: devolve o caminho pedido com um bilhete no fim, como o servidor.

export const comBilhete = (caminho: string, bilhete = 'b'.repeat(43)): string => `${caminho}${caminho.includes('?') ? '&' : '?'}bilhete=${bilhete}`;

/** A resposta ao pedido de bilhete; null: o pedido é outro. */
export function respostaDoBilhete(url: string, init?: { body?: unknown }): Response | null {
  if (url !== '/api/bilhete') return null;
  const { caminho } = JSON.parse(String(init?.body)) as { caminho: string };
  return new Response(JSON.stringify({ endereco: comBilhete(caminho), valeMs: 60_000 }), { status: 200, headers: { 'content-type': 'application/json' } });
}
