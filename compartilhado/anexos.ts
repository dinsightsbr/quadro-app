// Anexos no chat: os limites, o tipo conferido pelos bytes e o bloco de texto que leva os caminhos à sessão. Puro: vale na
// tela e no servidor, que não confia na tela.

/** Teto de um arquivo anexado. */
export const MAX_BYTES_DO_ANEXO = 10 * 1024 * 1024;
/** Quantos arquivos uma mensagem leva. */
export const MAX_ANEXOS_POR_MENSAGEM = 5;
/**
 * Até onde uma imagem ou um PDF vai também dentro da mensagem (bloco de imagem ou de documento). Acima disto vai só o
 * caminho: a API da Anthropic recusa imagem acima de 5 MB (em base64, 4/3 do tamanho), e um bloco recusado ficaria na
 * conversa, falhando a cada turno.
 */
export const MAX_BYTES_NA_MENSAGEM = 3_500_000;
/** A API recusa imagem com um lado maior do que isto. */
export const MAX_LADO_DA_IMAGEM = 8000;
export const MAX_NOME_DO_ANEXO = 120;

export type ClasseDeAnexo = 'imagem' | 'pdf' | 'arquivo';

/** Um anexo como a tela o vê: na ficha acima do campo e na mensagem da pessoa no fio. Nunca o caminho no disco. */
export type AnexoDoFio = { id: string; nome: string; classe: ClasseDeAnexo; tipo: string; tamanho: number };

export type TipoConferido = { ext: 'png' | 'jpg' | 'gif' | 'webp' | 'pdf'; tipo: string; classe: 'imagem' | 'pdf' };

const ascii = (b: Uint8Array, de: number, texto: string): boolean => {
  if (b.length < de + texto.length) return false;
  for (let i = 0; i < texto.length; i += 1) if (b[de + i] !== texto.charCodeAt(i)) return false;
  return true;
};

/** O tipo pelos bytes iniciais (nunca pelo nome nem pelo que o navegador declarou): PNG, JPEG, GIF, WebP e PDF. */
export function tipoPelosBytes(b: Uint8Array): TipoConferido | null {
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 'PNG') && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return { ext: 'png', tipo: 'image/png', classe: 'imagem' };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', tipo: 'image/jpeg', classe: 'imagem' };
  if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a')) return { ext: 'gif', tipo: 'image/gif', classe: 'imagem' };
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return { ext: 'webp', tipo: 'image/webp', classe: 'imagem' };
  if (ascii(b, 0, '%PDF-')) return { ext: 'pdf', tipo: 'application/pdf', classe: 'pdf' };
  return null;
}

/** As extensões que prometem um tipo que os bytes têm de confirmar. */
const PROMETE: Record<string, TipoConferido['ext']> = { png: 'png', jpg: 'jpg', jpeg: 'jpg', gif: 'gif', webp: 'webp', pdf: 'pdf' };

/** A extensão do nome, em minúsculas, só letras e números (até 10); sem isso, `bin`. Nunca vira caminho sozinha. */
export function extensaoDoNome(nome: string): string {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(nome);
  return m ? m[1]!.toLowerCase() : 'bin';
}

/** Caractere de controle, de formato (as marcas de direção escondidas) e separador de linha ou de parágrafo do Unicode. */
const INVISIVEIS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/**
 * O nome do arquivo para mostrar e para a sessão ler: só o último pedaço do caminho, sem caractere de controle, sem marca
 * de direção escondida e sem quebra de linha, até 120 caracteres (a extensão fica). Nunca é usado como caminho.
 */
export function nomeSeguro(bruto: string): string {
  const base = bruto.normalize('NFC').split(/[\\/]/).pop() ?? '';
  const limpo = base.replace(INVISIVEIS, '').replace(/\s+/g, ' ').trim();
  if (!limpo || /^\.+$/.test(limpo)) return 'arquivo';
  if (limpo.length <= MAX_NOME_DO_ANEXO) return limpo;
  const ext = /\.[A-Za-z0-9]{1,10}$/.exec(limpo)?.[0] ?? '';
  return `${limpo.slice(0, MAX_NOME_DO_ANEXO - ext.length - 1)}…${ext}`;
}

/** `1,2 MB`, `340 KB`, `12 B`: o tamanho como a pessoa lê. */
export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/** Por que um arquivo não pode ser anexado, pelo tamanho (o que a tela sabe antes de enviar); null: pode. */
export function recusaPeloTamanho(tamanho: number): string | null {
  if (tamanho <= 0) return 'O arquivo está vazio (ou é uma pasta).';
  if (tamanho > MAX_BYTES_DO_ANEXO) return `Passa de ${tamanhoLegivel(MAX_BYTES_DO_ANEXO)} (tem ${tamanhoLegivel(tamanho)}).`;
  return null;
}

/**
 * O tipo e a extensão com que o arquivo é guardado, pelos bytes. O nome que promete um tipo (`.png`, `.pdf`…) e traz
 * outro conteúdo é recusado; o resto é "arquivo", com a extensão do nome já conferida.
 */
export function conferirTipo(nome: string, bytes: Uint8Array): { ext: string; tipo: string; classe: ClasseDeAnexo } | { erro: string } {
  const achado = tipoPelosBytes(bytes);
  if (achado) return achado;
  const ext = extensaoDoNome(nome);
  if (PROMETE[ext]) return { erro: `O nome diz .${ext}, mas o conteúdo não é ${PROMETE[ext]!.toUpperCase()}.` };
  return { ext, tipo: 'application/octet-stream', classe: 'arquivo' };
}

// ---------- o bloco de texto que vai à sessão ----------

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ABRE = new RegExp(`\\[anexos-do-quadro:(${UUID})\\]`);
const SO_UUID = new RegExp(`^${UUID}$`);
const FECHA = '[fim dos anexos]';

export type ItemDoBloco = { caminho: string; nome: string; tipo: string; tamanho: number; naMensagem: boolean };

/**
 * O começo da mensagem com anexos: a marca do lote (é por ela que o fio acha os anexos, também numa linha da
 * transcrição grande demais para ler inteira) e o caminho de cada arquivo, para a sessão abrir com as ferramentas dela.
 */
export function blocoDosAnexos(lote: string, itens: ItemDoBloco[]): string {
  const quantos = itens.length === 1 ? '1 arquivo' : `${itens.length} arquivos`;
  const linhas = itens.map((i) => `- ${i.caminho} — «${i.nome}» (${i.tipo}, ${tamanhoLegivel(i.tamanho)}${i.naMensagem ? '; vai também dentro desta mensagem' : ''})`);
  return [
    `[anexos-do-quadro:${lote}] A pessoa anexou ${quantos} a esta mensagem pelo Quadro. Estão gravados fora do repositório, numa pasta que esta sessão pode ler: abra pelo caminho com as suas ferramentas quando precisar.`,
    ...linhas,
    FECHA,
  ].join('\n');
}

/** A mensagem que vai à sessão: o bloco dos anexos e, depois, o que a pessoa escreveu (pode ser nada). */
export const comBlocoDosAnexos = (bloco: string, texto: string): string => (texto.trim() ? `${bloco}\n\n${texto}` : bloco);

/** Separa o bloco dos anexos do texto da pessoa. Sem bloco inteiro (a marca e o fim), o texto volta como veio. */
export function separarAnexos(txt: string): { lote: string | null; texto: string } {
  const m = ABRE.exec(txt);
  if (!m) return { lote: null, texto: txt };
  const fim = txt.indexOf(`\n${FECHA}`, m.index);
  if (fim < 0) return { lote: null, texto: txt };
  const resto = `${txt.slice(0, m.index)}${txt.slice(fim + FECHA.length + 1)}`;
  return { lote: m[1]!, texto: resto.trim() };
}

/** A marca do lote no começo de uma linha da transcrição que não foi lida inteira (a mensagem com imagem dentro). */
export const loteNaCabeca = (cabeca: string): string | null => ABRE.exec(cabeca)?.[1] ?? null;

export const ehIdDeAnexo = (v: unknown): v is string => typeof v === 'string' && SO_UUID.test(v);
