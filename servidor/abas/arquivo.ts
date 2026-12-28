// Os bytes de um artefato da conversa, para o visor da aba Artefatos.
//
// O conteúdo é feito pelo modelo: dado de fora. Por isso:
// - só sai arquivo comum que fica DENTRO da pasta do assunto depois de resolver os links (`realpath` dos dois lados),
//   com extensão da lista (a do caminho pedido e a do arquivo de verdade) e até o limite de tamanho do tipo;
// - a resposta leva uma Content-Security-Policy própria, com `sandbox` (o documento fica numa origem opaca, sem
//   scripts, formulários, popups nem navegação do topo, também quando aberto numa aba à parte) e `default-src 'none'`
//   (nenhuma rede: só o estilo e a imagem embutidos no próprio arquivo), mais `X-Content-Type-Options: nosniff`.
// Nada do conteúdo vai para log, erro ou evento.

import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tipoDoArtefato, type TipoDeArtefato } from '../../compartilhado/abasDaConversa.ts';

const MB = 1024 * 1024;
/** O teto de cada tipo: texto que o navegador desenha (2 MB), imagem (20 MB) e PDF (30 MB). */
export const MAX_BYTES_DO_ARTEFATO: Record<TipoDeArtefato, number> = { html: 2 * MB, svg: 2 * MB, markdown: 2 * MB, imagem: 20 * MB, pdf: 30 * MB };

const TIPOS_MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  // O Markdown sai como texto puro: quem o desenha é a tela, com o renderizador do fio (sem HTML).
  md: 'text/plain; charset=utf-8',
  pdf: 'application/pdf',
};

/** O tipo e o `Content-Type` de um artefato pela extensão do caminho; null: extensão fora da lista. */
export function mimeDoArtefato(caminho: string): { tipo: TipoDeArtefato; mime: string } | null {
  const tipo = tipoDoArtefato(caminho);
  const mime = TIPOS_MIME[caminho.slice(caminho.lastIndexOf('.') + 1).toLowerCase()];
  return tipo && mime ? { tipo, mime } : null;
}

/**
 * A política do documento servido. `sandbox` sem nenhuma permissão: origem opaca (o cookie e o token do Quadro não
 * existem para ele), sem script, formulário, popup nem navegação do topo. `default-src 'none'`: nenhuma rede. O mínimo
 * para o arquivo se desenhar: estilo dentro do próprio arquivo e imagem, fonte e mídia embutidas (`data:`).
 * `frame-ancestors 'self'`: só a tela do Quadro o põe num quadro. O PDF vai sem `sandbox` (o leitor de PDF do navegador
 * não abre em sandbox); ele é declarado `application/pdf` com `nosniff`, e nunca é desenhado como página.
 */
export function cspDoArtefato(tipo: TipoDeArtefato): string {
  const diretivas = ["default-src 'none'", "style-src 'unsafe-inline'", 'img-src data:', 'font-src data:', 'media-src data:', "form-action 'none'", "base-uri 'none'", "frame-ancestors 'self'"];
  return (tipo === 'pdf' ? diretivas : ['sandbox', ...diretivas]).join('; ');
}

export type ArtefatoLido = { tipo: TipoDeArtefato; mime: string; dados: Buffer };
/** `fora`: o caminho sai da pasta (ou a pasta não existe). `tipo`: extensão fora da lista. `falta`: não há arquivo comum ali. `grande`: passa do teto. */
export type RecusaDoArtefato = { erro: 'fora' | 'tipo' | 'falta' | 'grande' };

const dentro = (raiz: string, alvo: string) => alvo.startsWith(raiz.endsWith(path.sep) ? raiz : raiz + path.sep);

/**
 * Lê o artefato `relativo` da pasta `raiz`. O caminho é relativo, sem `..`, sem barra invertida e sem caractere de
 * controle; o arquivo de verdade (depois dos links) tem de estar dentro da raiz de verdade, ser um arquivo comum e ter
 * extensão da lista. O arquivo é aberto sem seguir link (`O_NOFOLLOW`) e conferido pelo descritor: o que foi conferido é
 * o que é lido.
 */
export async function lerArtefato(raiz: string, relativo: string): Promise<ArtefatoLido | RecusaDoArtefato> {
  if (!relativo || relativo.length > 1000 || path.isAbsolute(relativo) || /[\u0000-\u001f\u007f\\]/.test(relativo)) return { erro: 'fora' };
  const partes = relativo.split('/');
  if (partes.some((p) => p === '' || p === '.' || p === '..' || p === '.git')) return { erro: 'fora' };
  if (!tipoDoArtefato(relativo)) return { erro: 'tipo' };
  let raizReal: string;
  let real: string;
  try {
    raizReal = await fs.realpath(raiz);
  } catch {
    return { erro: 'fora' };
  }
  try {
    real = await fs.realpath(path.join(raizReal, ...partes));
  } catch {
    return { erro: 'falta' };
  }
  if (!dentro(raizReal, real) || real.split(path.sep).includes('.git')) return { erro: 'fora' };
  // O link `tela.html` que aponta para um arquivo de outro tipo da mesma pasta (um `.env`) não sai.
  const tipo = tipoDoArtefato(real);
  if (!tipo || tipo !== tipoDoArtefato(relativo)) return { erro: 'tipo' };
  let fh: fs.FileHandle;
  try {
    fh = await fs.open(real, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return { erro: 'falta' };
  }
  try {
    const info = await fh.stat();
    if (!info.isFile()) return { erro: 'falta' };
    if (info.size > MAX_BYTES_DO_ARTEFATO[tipo]) return { erro: 'grande' };
    const dados = await fh.readFile();
    // O arquivo cresceu entre a conferência e a leitura: o teto vale para o que sai.
    if (dados.length > MAX_BYTES_DO_ARTEFATO[tipo]) return { erro: 'grande' };
    const ext = real.slice(real.lastIndexOf('.') + 1).toLowerCase();
    return { tipo, mime: TIPOS_MIME[ext] ?? 'application/octet-stream', dados };
  } finally {
    await fh.close();
  }
}
