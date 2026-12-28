// Anexos no chat: o que a pessoa anexa a uma mensagem fica em `<dados>/anexos/<assunto>/<id>.<ext>`, fora do
// repositório e do worktree (pasta `0700`, arquivo `0600`). O nome do arquivo no disco é gerado aqui (um UUID e a
// extensão conferida): o nome que veio de fora nunca vira caminho. A pasta do assunto é a única coisa da pasta de dados
// que a sessão pode ler (`additionalDirectories`); o índice (`<dados>/anexos/<assunto>.json`: nomes, tamanhos, o lote
// de cada mensagem) fica ao lado, fora do alcance dela.
//
// Nada daqui vai para log, evento ou mensagem de erro: o `acoes.log` leva só a contagem e os tamanhos.

import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  blocoDosAnexos,
  conferirTipo,
  ehIdDeAnexo,
  MAX_ANEXOS_POR_MENSAGEM,
  MAX_BYTES_DO_ANEXO,
  MAX_BYTES_NA_MENSAGEM,
  MAX_LADO_DA_IMAGEM,
  nomeSeguro,
  recusaPeloTamanho,
  tipoPelosBytes,
  type AnexoDoFio,
  type ClasseDeAnexo,
} from '../compartilhado/anexos.ts';
import { gravarAtomico, naFilaDoArquivo } from './arquivos.ts';
import { MAX_TEXTO_FIO } from './fio.ts';

const ID_DO_ASSUNTO = /^[A-Za-z0-9-]{1,64}$/;
const EXT = /^[a-z0-9]{1,10}$/;
/** O tipo com que uma imagem volta para a tela, pela extensão conferida na gravação (e pelos bytes, de novo, na leitura). */
const TIPO_DA_IMAGEM: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

type Registro = { id: string; nome: string; ext: string; tipo: string; classe: ClasseDeAnexo; tamanho: number; em: string; lote: string | null };
type Lote = { id: string; em: string; texto: string; cortado: boolean };
type Indice = { versao: 1; anexos: Registro[]; lotes: Lote[] };

/** O que vai dentro da mensagem, além do caminho: a imagem ou o PDF, para o adaptador do SDK montar o bloco. */
export type BlocoDeAnexo = { classe: 'imagem' | 'pdf'; tipo: string; nome: string; dados: Buffer };

export type Preparo = { lote: string; anexos: AnexoDoFio[]; blocos: BlocoDeAnexo[]; bloco: string };
export type Recusa = { status: number; erro: string };

const be16 = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const le16 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const le24 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
const be32 = (b: Uint8Array, i: number) => b[i]! * 0x1000000 + ((b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!);

/** A largura e a altura de uma imagem, lidas do cabeçalho dela. null: não deu para saber (e aí ela vai só por caminho). */
export function ladosDaImagem(b: Uint8Array, ext: string): { largura: number; altura: number } | null {
  if (ext === 'png') return b.length >= 24 && String.fromCharCode(...b.subarray(12, 16)) === 'IHDR' ? { largura: be32(b, 16), altura: be32(b, 20) } : null;
  if (ext === 'gif') return b.length >= 10 ? { largura: le16(b, 6), altura: le16(b, 8) } : null;
  if (ext === 'webp') {
    if (b.length < 30) return null;
    const pedaco = String.fromCharCode(...b.subarray(12, 16));
    if (pedaco === 'VP8X') return { largura: 1 + le24(b, 24), altura: 1 + le24(b, 27) };
    if (pedaco === 'VP8 ') return { largura: le16(b, 26) & 0x3fff, altura: le16(b, 28) & 0x3fff };
    if (pedaco === 'VP8L' && b[20] === 0x2f) return { largura: 1 + (le16(b, 21) & 0x3fff), altura: 1 + ((le24(b, 22) >> 6) & 0x3fff) };
    return null;
  }
  if (ext !== 'jpg') return null;
  // JPEG: anda pelos segmentos até o que traz as medidas (SOF0 a SOF15, fora DHT, JPG e DAC).
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marca = b[i + 1]!;
    if (marca === 0xff) i += 1;
    else if (marca === 0x01 || (marca >= 0xd0 && marca <= 0xd8)) i += 2;
    else if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) return { altura: be16(b, i + 5), largura: be16(b, i + 7) };
    else if (marca === 0xd9 || marca === 0xda) return null;
    else i += 2 + be16(b, i + 2);
  }
  return null;
}

/** A imagem ou o PDF cabe dentro da mensagem? Senão vai só o caminho, e a sessão abre com as ferramentas dela. */
export function cabeNaMensagem(r: { classe: ClasseDeAnexo; ext: string; tamanho: number }, dados: Uint8Array): boolean {
  if (r.classe === 'arquivo' || r.tamanho > MAX_BYTES_NA_MENSAGEM) return false;
  if (r.classe === 'pdf') return true;
  const lados = ladosDaImagem(dados, r.ext);
  return lados !== null && lados.largura > 0 && lados.altura > 0 && lados.largura <= MAX_LADO_DA_IMAGEM && lados.altura <= MAX_LADO_DA_IMAGEM;
}

const paraOFio = (r: Registro): AnexoDoFio => ({ id: r.id, nome: r.nome, classe: r.classe, tipo: r.tipo, tamanho: r.tamanho });

function registroValido(v: unknown): v is Registro {
  const r = v as Registro | null;
  return (
    !!r &&
    typeof r === 'object' &&
    ehIdDeAnexo(r.id) &&
    typeof r.nome === 'string' &&
    typeof r.ext === 'string' &&
    EXT.test(r.ext) &&
    typeof r.tipo === 'string' &&
    (r.classe === 'imagem' || r.classe === 'pdf' || r.classe === 'arquivo') &&
    Number.isSafeInteger(r.tamanho) &&
    r.tamanho > 0 &&
    typeof r.em === 'string' &&
    (r.lote === null || ehIdDeAnexo(r.lote))
  );
}

export type Anexos = ReturnType<typeof criarAnexos>;

export function criarAnexos(d: { raiz: string; agora: () => number; uuid?: () => string }) {
  const uuid = d.uuid ?? randomUUID;
  const pastaDe = (assuntoId: string): string => {
    if (!ID_DO_ASSUNTO.test(assuntoId)) throw new Error('id de assunto inválido');
    return path.join(d.raiz, assuntoId);
  };
  const indiceDe = (assuntoId: string) => `${pastaDe(assuntoId)}.json`;
  const arquivoDe = (assuntoId: string, r: Pick<Registro, 'id' | 'ext'>) => path.join(pastaDe(assuntoId), `${r.id}.${r.ext}`);

  async function lerIndice(assuntoId: string): Promise<Indice> {
    try {
      const j = JSON.parse(await fs.readFile(indiceDe(assuntoId), 'utf8')) as Partial<Indice>;
      const lotes = Array.isArray(j.lotes) ? j.lotes.filter((l) => l && ehIdDeAnexo(l.id) && typeof l.texto === 'string' && typeof l.em === 'string') : [];
      return { versao: 1, anexos: Array.isArray(j.anexos) ? j.anexos.filter(registroValido) : [], lotes };
    } catch {
      return { versao: 1, anexos: [], lotes: [] };
    }
  }
  const gravarIndice = (assuntoId: string, i: Indice) => gravarAtomico(indiceDe(assuntoId), JSON.stringify(i, null, 1));
  /** Ler, mudar e gravar o índice de um assunto, um de cada vez. */
  const mudar = <T>(assuntoId: string, fn: (i: Indice) => Promise<T>): Promise<T> => naFilaDoArquivo(indiceDe(assuntoId), async () => fn(await lerIndice(assuntoId)));

  /**
   * A pasta de anexos do assunto, criada em `0700` se falta. É uma pasta comum (um link no lugar dela é recusado), e é
   * o que a sessão do assunto recebe como pasta adicional.
   */
  async function garantirPasta(assuntoId: string): Promise<string> {
    const pasta = pastaDe(assuntoId);
    await fs.mkdir(d.raiz, { recursive: true, mode: 0o700 });
    await fs.mkdir(pasta, { mode: 0o700 }).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'EEXIST') throw e;
    });
    const st = await fs.lstat(pasta);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('a pasta de anexos do assunto não é uma pasta comum');
    if ((st.mode & 0o777) !== 0o700) await fs.chmod(pasta, 0o700);
    return pasta;
  }

  /** O arquivo de um registro, se ainda é um arquivo comum do tamanho gravado. Não segue link. */
  async function abrir(assuntoId: string, r: Registro): Promise<Buffer | null> {
    const fd = await fs.open(arquivoDe(assuntoId, r), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)).catch(() => null);
    if (!fd) return null;
    try {
      const st = await fd.stat();
      if (!st.isFile() || st.size !== r.tamanho || st.size > MAX_BYTES_DO_ANEXO) return null;
      return await fd.readFile();
    } finally {
      await fd.close();
    }
  }

  return {
    garantirPasta,

    /**
     * Guarda um arquivo que chegou, ainda sem mensagem (fica "esperando", à vista na ficha, até a pessoa enviar ou tirar).
     * O tamanho e o tipo são conferidos aqui, pelo conteúdo: o que o navegador declarou não conta.
     */
    async guardar(assuntoId: string, nomeBruto: string, dados: Buffer): Promise<AnexoDoFio | Recusa> {
      const pequeno = recusaPeloTamanho(dados.length);
      if (pequeno) return { status: dados.length > MAX_BYTES_DO_ANEXO ? 413 : 400, erro: pequeno };
      const nome = nomeSeguro(nomeBruto);
      const tipo = conferirTipo(nome, dados);
      if ('erro' in tipo) return { status: 415, erro: tipo.erro };
      const pasta = await garantirPasta(assuntoId);
      return mudar(assuntoId, async (i) => {
        if (i.anexos.filter((r) => r.lote === null).length >= MAX_ANEXOS_POR_MENSAGEM) return { status: 409, erro: `Já há ${MAX_ANEXOS_POR_MENSAGEM} anexos esperando nesta mensagem: envie a mensagem ou tire algum.` };
        const r: Registro = { id: uuid(), nome, ext: tipo.ext, tipo: tipo.tipo, classe: tipo.classe, tamanho: dados.length, em: new Date(d.agora()).toISOString(), lote: null };
        const arquivo = path.join(pasta, `${r.id}.${r.ext}`);
        // Criação exclusiva: nunca sobrescreve nem escreve através de um link que alguém pôs no lugar.
        const fd = await fs.open(arquivo, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
        try {
          await fd.writeFile(dados);
        } catch (e) {
          await fd.close();
          await fs.rm(arquivo, { force: true });
          throw e;
        }
        await fd.close();
        try {
          await gravarIndice(assuntoId, { ...i, anexos: [...i.anexos, r] });
        } catch (e) {
          await fs.rm(arquivo, { force: true });
          throw e;
        }
        return paraOFio(r);
      });
    },

    /** Os anexos que esperam a próxima mensagem do assunto. */
    async pendentes(assuntoId: string): Promise<AnexoDoFio[]> {
      return (await lerIndice(assuntoId)).anexos.filter((r) => r.lote === null).map(paraOFio);
    },

    /** Tira um anexo que ainda não foi enviado (o X da ficha). O que já foi numa mensagem não sai por aqui. */
    descartar(assuntoId: string, anexoId: string): Promise<boolean> {
      return mudar(assuntoId, async (i) => {
        const r = i.anexos.find((x) => x.id === anexoId && x.lote === null);
        if (!r) return false;
        await fs.rm(arquivoDe(assuntoId, r), { force: true });
        await gravarIndice(assuntoId, { ...i, anexos: i.anexos.filter((x) => x !== r) });
        return true;
      });
    },

    /**
     * Confere os anexos de uma mensagem (até 5, todos esperando, cada arquivo como foi gravado) e monta o que vai à
     * sessão: o bloco de texto com os caminhos e, para a imagem e o PDF que cabem, o conteúdo. Nada muda no disco: quem
     * marca os anexos como enviados é `confirmar`, depois de a mensagem sair.
     */
    async preparar(assuntoId: string, ids: string[]): Promise<Preparo | Recusa> {
      if (ids.length === 0 || ids.length > MAX_ANEXOS_POR_MENSAGEM) return { status: 400, erro: `Uma mensagem leva de 1 a ${MAX_ANEXOS_POR_MENSAGEM} anexos.` };
      if (new Set(ids).size !== ids.length || !ids.every(ehIdDeAnexo)) return { status: 400, erro: 'A lista de anexos da mensagem é inválida.' };
      const i = await lerIndice(assuntoId);
      const lote = uuid();
      const anexos: AnexoDoFio[] = [];
      const blocos: BlocoDeAnexo[] = [];
      const itens: Parameters<typeof blocoDosAnexos>[1] = [];
      for (const id of ids) {
        const r = i.anexos.find((x) => x.id === id && x.lote === null);
        const dados = r ? await abrir(assuntoId, r) : null;
        if (!r || !dados) return { status: 409, erro: 'Um dos anexos não está mais guardado: tire-o da mensagem e anexe de novo.' };
        // O tipo é conferido de novo nos bytes: o que mudou no disco desde a gravação não vai como imagem nem como PDF.
        const tipo = tipoPelosBytes(dados);
        const naMensagem = tipo?.ext === r.ext && cabeNaMensagem(r, dados);
        if (naMensagem) blocos.push({ classe: r.classe as 'imagem' | 'pdf', tipo: r.tipo, nome: r.nome, dados });
        itens.push({ caminho: arquivoDe(assuntoId, r), nome: r.nome, tipo: r.tipo, tamanho: r.tamanho, naMensagem });
        anexos.push(paraOFio(r));
      }
      return { lote, anexos, blocos, bloco: blocoDosAnexos(lote, itens) };
    },

    /** A mensagem saiu: os anexos passam a ser do lote dela, e o texto fica para o fio (a linha da transcrição pode ser grande demais para ler). */
    confirmar(assuntoId: string, lote: string, ids: string[], texto: string): Promise<void> {
      return mudar(assuntoId, async (i) => {
        const anexos = i.anexos.map((r) => (ids.includes(r.id) && r.lote === null ? { ...r, lote } : r));
        const novo: Lote = { id: lote, em: new Date(d.agora()).toISOString(), texto: texto.slice(0, MAX_TEXTO_FIO), cortado: texto.length > MAX_TEXTO_FIO };
        await gravarIndice(assuntoId, { ...i, anexos, lotes: [...i.lotes, novo] });
      });
    },

    /** Os lotes pedidos (as mensagens com anexos que o fio achou na transcrição), com os anexos e o texto de cada um. */
    async lotes(assuntoId: string, ids: string[]): Promise<Map<string, { anexos: AnexoDoFio[]; texto: string; cortado: boolean }>> {
      const saida = new Map<string, { anexos: AnexoDoFio[]; texto: string; cortado: boolean }>();
      if (!ids.length || !ID_DO_ASSUNTO.test(assuntoId)) return saida;
      const i = await lerIndice(assuntoId);
      for (const id of ids) {
        const l = i.lotes.find((x) => x.id === id);
        if (l) saida.set(id, { anexos: i.anexos.filter((r) => r.lote === id).map(paraOFio), texto: l.texto, cortado: l.cortado === true });
      }
      return saida;
    },

    /**
     * O arquivo de um anexo, para a tela da pessoa: só o que o índice deste assunto conhece, arquivo comum, sem seguir
     * link.
     * `imagem`: os bytes ainda são de uma imagem do tipo gravado, e ela pode ser mostrada; o resto é só para baixar.
     */
    async ler(assuntoId: string, anexoId: string): Promise<{ nome: string; imagem: string | null; dados: Buffer } | null> {
      if (!ID_DO_ASSUNTO.test(assuntoId) || !ehIdDeAnexo(anexoId)) return null;
      const r = (await lerIndice(assuntoId)).anexos.find((x) => x.id === anexoId);
      const dados = r ? await abrir(assuntoId, r) : null;
      if (!r || !dados) return null;
      const imagem = TIPO_DA_IMAGEM[r.ext] && tipoPelosBytes(dados)?.ext === r.ext ? TIPO_DA_IMAGEM[r.ext]! : null;
      return { nome: r.nome, imagem, dados };
    },

    /** "Fechar assunto": a pasta de anexos e o índice saem com ele. Devolve quantos arquivos havia. */
    async apagar(assuntoId: string): Promise<number> {
      const pasta = pastaDe(assuntoId);
      return naFilaDoArquivo(indiceDe(assuntoId), async () => {
        const st = await fs.lstat(pasta).catch(() => null);
        const quantos = st?.isDirectory() ? (await fs.readdir(pasta).catch(() => [])).length : 0;
        // Um link no lugar da pasta sai como link: o `rm` não o segue.
        await fs.rm(pasta, { recursive: true, force: true });
        await fs.rm(indiceDe(assuntoId), { force: true });
        return quantos;
      });
    },
  };
}
