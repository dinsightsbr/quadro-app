// O que o repasse (`/api/m/<máquina>/…`) deixa passar da resposta da outra máquina. Ela pode ter sido tomada, e a resposta
// chega ao navegador na origem do Quadro: um `text/html` ou um script dela mandaria nesta máquina. Por isso passam só JSON e
// eventos e, nas rotas dos bytes, os tipos que este servidor também entrega nelas. Os cabeçalhos são sempre os daqui: do que
// veio, só valem o status, o gzip e um ETag bem formado.

import type { IncomingHttpHeaders } from 'node:http';
import { cspDoArtefato, mimeDoArtefato } from './abas/arquivo.ts';
import { CABECALHOS_DA_API } from './csp.ts';

const ANEXO = /^\/assuntos\/[A-Za-z0-9-]{1,64}\/anexos\/[0-9a-f-]{36}$/;
const ARTEFATO = /^\/assuntos\/[A-Za-z0-9-]{1,64}\/artefato$/;
/** As imagens que a rota do anexo entrega como imagem; o resto sai como download. */
const IMAGENS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const ETAG = /^(?:W\/)?"[\x21\x23-\x7e]{1,200}"$/;

const essencia = (tipo: string | undefined): string => (tipo ?? '').split(';')[0]!.trim().toLowerCase();

/** Os cabeçalhos da resposta ao navegador; null: a resposta não passa. */
export function cabecalhosDoRepasse(pedido: { metodo: string | undefined; caminho: string }, resposta: { status: number; headers: IncomingHttpHeaders }): Record<string, string> | null {
  const { status, headers } = resposta;
  const codificacao = headers['content-encoding'];
  if (codificacao !== undefined && codificacao !== 'gzip') return null;
  const etag: Record<string, string> = typeof headers.etag === 'string' && ETAG.test(headers.etag) ? { ETag: headers.etag } : {};
  const base: Record<string, string> = { ...CABECALHOS_DA_API, 'Cache-Control': 'no-store' };
  if (status === 304) return { ...base, ...etag };
  if (status < 200 || (status >= 300 && status < 400) || status > 599) return null;

  const tipo = essencia(headers['content-type']);
  if (tipo === 'application/json') return { ...base, ...etag, 'Content-Type': 'application/json; charset=utf-8', ...(codificacao ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}) };
  if (codificacao || status !== 200 || pedido.metodo !== 'GET') return null;
  if (tipo === 'text/event-stream') return { ...base, 'Content-Type': 'text/event-stream; charset=utf-8' };

  const url = new URL(`http://127.0.0.1${pedido.caminho}`);
  if (ANEXO.test(url.pathname)) {
    if (tipo === 'application/octet-stream') return { ...base, 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="anexo"' };
    return Object.hasOwn(IMAGENS, tipo) ? { ...base, 'Content-Type': tipo, 'Content-Disposition': `inline; filename="anexo.${IMAGENS[tipo]}"` } : null;
  }
  if (ARTEFATO.test(url.pathname)) {
    // O tipo sai da extensão pedida, como na rota daqui; o que a outra máquina diz tem de ser o mesmo.
    const artefato = mimeDoArtefato(url.searchParams.get('c') ?? '');
    if (artefato && essencia(artefato.mime) === tipo) return { ...base, 'Content-Type': artefato.mime, 'Content-Security-Policy': cspDoArtefato(artefato.tipo) };
  }
  return null;
}

const semMaquina = (caminho: string): string => caminho.replace(/^\/m\/[A-Za-z0-9._-]{1,63}(?=\/)/, '');

/** É uma das rotas dos bytes (artefato e anexo), as únicas que a tela abre por endereço, com um bilhete? */
export const ehRotaDeBytes = (caminho: string): boolean => ARTEFATO.test(semMaquina(caminho)) || ANEXO.test(semMaquina(caminho));

/**
 * Para onde o navegador pode levar cada rota de `/api` (`Sec-Fetch-Dest`; `caminho` é o de depois de `/api`). JSON e eventos
 * só se leem por `fetch`: nada deles vira página, quadro, script, estilo ou worker. Os bytes de artefato e de anexo também
 * abrem na tela. Sem o cabeçalho (script, navegador antigo), quem segura é a credencial e a política da resposta.
 */
export function destinoPermitido(destino: string | string[] | undefined, caminho: string): boolean {
  if (destino === undefined || destino === 'empty') return true;
  const daqui = semMaquina(caminho);
  if (ARTEFATO.test(daqui)) return destino === 'document' || destino === 'iframe' || destino === 'image';
  return ANEXO.test(daqui) && (destino === 'document' || destino === 'image');
}
