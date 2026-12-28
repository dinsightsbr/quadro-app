// O visor de anexos: o que dá para mostrar de cada arquivo que a pessoa anexou, sem executar nada. Puro. A imagem
// (conferida pelos bytes no servidor) aparece como imagem; o arquivo de texto ou de código aparece como texto, lido dos
// bytes que a rota de anexos entrega como download (nunca como página, HTML ou SVG vivo); o resto (PDF, planilha,
// pacote) fica com o nome, o tipo, o tamanho e "Baixar".

import { extensaoDoNome, type AnexoDoFio } from '../../../compartilhado/anexos.ts';

/** Um anexo que o visor abre: o que a tela já sabe dele e o caminho da rota de leitura, sem bilhete (nunca o caminho no disco). */
export type ItemDoVisor = AnexoDoFio & { url: string };

/** Quanto de um arquivo de texto o visor mostra. */
export const MAX_TEXTO_NO_VISOR = 200_000;

/** Extensões que nunca são texto: o visor nem baixa o arquivo para olhar. */
const BINARIAS = new Set([
  'zip', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'tar', 'jar', 'dmg', 'pkg', 'iso', 'exe', 'dll', 'so', 'dylib', 'bin', 'class', 'wasm', 'o', 'a',
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'pages', 'numbers', 'key', 'epub',
  'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm',
  'heic', 'heif', 'tif', 'tiff', 'bmp', 'ico', 'psd', 'ai', 'sketch', 'fig', 'ttf', 'otf', 'woff', 'woff2', 'sqlite', 'db', 'parquet', 'pdf',
]);

/** Vale a pena ler o arquivo para mostrar como texto? (A resposta final é dos bytes: `textoDosBytes`.) */
export function podeSerTexto(a: Pick<AnexoDoFio, 'nome' | 'classe'>): boolean {
  if (a.classe !== 'arquivo') return false;
  const temExtensao = /\.[A-Za-z0-9]{1,10}$/.test(a.nome);
  return !temExtensao || !BINARIAS.has(extensaoDoNome(a.nome));
}

const NOMES_DE_IMAGEM: Record<string, string> = { 'image/png': 'Imagem PNG', 'image/jpeg': 'Imagem JPEG', 'image/gif': 'Imagem GIF', 'image/webp': 'Imagem WebP' };

/** O tipo como a pessoa lê: "Imagem PNG", "PDF", "Arquivo .csv". */
export function tipoLegivel(a: Pick<AnexoDoFio, 'nome' | 'classe' | 'tipo'>): string {
  if (a.classe === 'imagem') return NOMES_DE_IMAGEM[a.tipo] ?? 'Imagem';
  if (a.classe === 'pdf') return 'PDF';
  return /\.[A-Za-z0-9]{1,10}$/.test(a.nome) ? `Arquivo .${extensaoDoNome(a.nome)}` : 'Arquivo';
}

/**
 * Os bytes como texto, se forem texto: UTF-8 (com ou sem BOM), sem byte nulo e quase sem caractere inválido. Devolve o
 * começo (até `MAX_TEXTO_NO_VISOR` bytes) e se cortou; null: não é texto, e o visor mostra só a ficha.
 */
export function textoDosBytes(bytes: Uint8Array, maximo = MAX_TEXTO_NO_VISOR): { texto: string; cortado: boolean } | null {
  if (bytes.length === 0) return { texto: '', cortado: false };
  const cortado = bytes.length > maximo;
  const parte = cortado ? bytes.subarray(0, maximo) : bytes;
  for (let i = 0; i < Math.min(parte.length, 8192); i += 1) if (parte[i] === 0) return null;
  const texto = new TextDecoder('utf-8').decode(parte);
  let invalidos = 0;
  for (let i = 0; i < texto.length; i += 1) if (texto.charCodeAt(i) === 0xfffd) invalidos += 1;
  // O corte pode partir um caractere no fim (até 3 inválidos); mais do que isso, ou 1% do texto, não é UTF-8.
  if (invalidos > Math.max(3, texto.length / 100)) return null;
  return { texto: texto.replace(/^﻿/, ''), cortado };
}

/** O vizinho no visor: -1 e +1 andam pela lista da mensagem, sem dar a volta. */
export const vizinho = (indice: number, passo: number, total: number): number => Math.min(Math.max(indice + passo, 0), Math.max(total - 1, 0));
