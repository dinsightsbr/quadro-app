/**
 * A Content-Security-Policy da página (o `index.html` e os arquivos servidos pelo `estatico` do `http.ts`). As respostas da
 * API têm a delas, mais fechada (`CABECALHOS_DA_API`). Tudo vem só do próprio servidor: uma injeção de
 * HTML (num título de issue, num nome de arquivo) não carrega script, imagem, estilo nem fonte de fora, e não manda dado
 * para fora.
 */
export const DIRETIVAS_CSP: Readonly<Record<string, readonly string[]>> = {
  'default-src': ["'self'"],
  // O build do Vite gera só `<script type="module" src="/assets/…">`, sem script inline e sem eval.
  'script-src': ["'self'"],
  // Folhas de estilo e `<style>` só do próprio servidor.
  'style-src': ["'self'"],
  'style-src-elem': ["'self'"],
  'img-src': ["'self'", 'data:', 'blob:'],
  'font-src': ["'self'"],
  // A API, o SSE e o terminal: só a mesma origem.
  'connect-src': ["'self'"],
  'worker-src': ["'self'"],
  'manifest-src': ["'self'"],
  // Só o visor da aba Artefatos põe algo num quadro: a rota do artefato, do próprio servidor, que responde com a política
  // dela (`sandbox`, sem rede; `servidor/abas/arquivo.ts`). Nada de fora.
  'frame-src': ["'self'"],
  'frame-ancestors': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'self'"],
  'object-src': ["'none'"],
};

export const POLITICA_CSP = Object.entries(DIRETIVAS_CSP)
  .map(([nome, valores]) => `${nome} ${valores.join(' ')}`)
  .join('; ');

/** Os cabeçalhos da página e dos arquivos dela. */
export const CABECALHOS_DE_SEGURANCA = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': POLITICA_CSP,
} as const;

/**
 * Os cabeçalhos de toda resposta de `/api` e `/par`. São dados, nunca página: se o navegador abrir um como documento, ele
 * fica numa origem opaca, sem script nem rede. O artefato troca a política pela dele (`servidor/abas/arquivo.ts`).
 */
export const CABECALHOS_DA_API = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} as const;
