import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/** As linhas de um `.jsonl` já lido, como JSON. Linha vazia ou que não é JSON (pela metade: quem grava caiu no meio) fica de fora. */
export function decodificarJsonl(texto: string): unknown[] {
  const saida: unknown[] = [];
  for (const l of texto.split('\n')) {
    if (!l.trim()) continue;
    try {
      saida.push(JSON.parse(l));
    } catch {
      // linha pela metade: fica de fora
    }
  }
  return saida;
}

/** Sufixo dos temporários do Quadro, para reconhecer (e nunca confundir com) arquivos de verdade. */
export const MARCA_TMP = '.quadro-tmp-';

export function nomeTemporario(arquivo: string): string {
  return `${arquivo}${MARCA_TMP}${process.pid}-${randomBytes(4).toString('hex')}`;
}

/**
 * Grava de forma atômica: escreve num temporário na mesma pasta, sincroniza e troca com `rename`.
 * Quem lê vê o arquivo antigo inteiro ou o novo inteiro, nunca um pela metade.
 */
export async function gravarAtomico(arquivo: string, conteudo: string, modo = 0o600): Promise<void> {
  // A subpasta nova nasce 0700, não com o umask.
  await fs.mkdir(path.dirname(arquivo), { recursive: true, mode: 0o700 });
  const tmp = nomeTemporario(arquivo);
  try {
    const fh = await fs.open(tmp, 'w', modo);
    try {
      await fh.writeFile(conteudo);
      await fh.sync();
    } finally {
      await fh.close();
    }
    await fs.rename(tmp, arquivo);
  } catch (e) {
    await fs.rm(tmp, { force: true });
    throw e;
  }
}

/**
 * Acrescenta ao fim de um `.jsonl` (ou de um log de uma linha JSON por vez). Se o arquivo não termina em quebra de
 * linha (quem gravava caiu no meio: queda de luz, `SIGKILL`, disco cheio), a quebra vem antes, na mesma escrita: o
 * pedaço rasgado vira uma linha ruim sozinha, que os leitores pulam, e a linha nova fica inteira. Sem isso, a nova
 * grudaria no pedaço, e as duas se perderiam (um "aprovar" da pessoa, por exemplo).
 * Uma escrita só, em modo de acréscimo: entre processos, o pior caso é uma linha em branco a mais.
 */
export async function acrescentarLinha(arquivo: string, texto: string, modo = 0o600): Promise<void> {
  await fs.mkdir(path.dirname(arquivo), { recursive: true, mode: 0o700 });
  const fh = await fs.open(arquivo, 'a+', modo);
  try {
    const { size } = await fh.stat();
    let antes = '';
    if (size > 0) {
      const ultimo = Buffer.alloc(1);
      await fh.read(ultimo, 0, 1, size - 1);
      if (ultimo[0] !== 0x0a) antes = '\n';
    }
    await fh.appendFile(antes + texto);
  } finally {
    await fh.close();
  }
}

/** O processo ainda existe? `EPERM` é de outro usuário: existe. */
function processoVivo(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Na partida do servidor: tira os temporários do `gravarAtomico` que um processo deixou ao cair entre
 * escrever e trocar (o nome leva o pid de quem gravava; só sai o de pid que não existe mais, nunca o deste processo nem o
 * de outro vivo). Procura em toda a pasta (até 6 níveis, sem seguir link). Devolve os caminhos tirados, relativos à pasta.
 */
export async function limparTemporarios(pasta: string, vivo: (pid: number) => boolean = processoVivo): Promise<string[]> {
  const tirados: string[] = [];
  const andar = async (dir: string, nivel: number): Promise<void> => {
    let entradas: import('node:fs').Dirent[];
    try {
      entradas = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entradas) {
      const caminho = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (nivel < 6) await andar(caminho, nivel + 1);
        continue;
      }
      const i = e.name.indexOf(MARCA_TMP);
      if (i <= 0 || !e.isFile()) continue;
      const pid = Number(/^(\d+)-[0-9a-f]+$/.exec(e.name.slice(i + MARCA_TMP.length))?.[1]);
      if (!Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid || vivo(pid)) continue;
      await fs.rm(caminho, { force: true }).then(
        () => tirados.push(path.relative(pasta, caminho)),
        () => {},
      );
    }
  };
  await andar(pasta, 0);
  return tirados;
}

const filasPorArquivo = new Map<string, Promise<unknown>>();

/**
 * Um de cada vez por arquivo, neste processo: o `fn` só começa quando o anterior do mesmo arquivo terminou (deu certo
 * ou não). É o que impede dois ler-mudar-gravar ao mesmo tempo de perder um registro, e duas gravações de um retrato
 * em memória de trocarem de ordem (o retrato mais velho por último). Monte o conteúdo dentro do `fn`, não antes.
 * Não vale entre processos: lá, cada um com o seu arquivo, ou o `gravarAtomico` (temporário único) e a última vence.
 * O `fn` nunca espera outro `naFilaDoArquivo` do mesmo arquivo: ele só começaria depois deste `fn` acabar, e os dois
 * ficariam parados para sempre.
 */
export function naFilaDoArquivo<T>(arquivo: string, fn: () => Promise<T>): Promise<T> {
  const chave = path.resolve(arquivo);
  const vez = (filasPorArquivo.get(chave) ?? Promise.resolve()).then(fn, fn);
  const fim = vez.then(
    () => {},
    () => {},
  );
  filasPorArquivo.set(chave, fim);
  void fim.then(() => {
    if (filasPorArquivo.get(chave) === fim) filasPorArquivo.delete(chave);
  });
  return vez;
}

/**
 * Na partida do servidor, a pasta de dados fica em `0700` (criada assim, se falta; fechada, se estava aberta): aberta,
 * outro usuário da máquina veria os nomes dos arquivos, que são ids de assunto. Não conseguir não derruba a partida: volta
 * o aviso para o log.
 */
export async function fecharPastaDeDados(pasta: string): Promise<string | null> {
  try {
    await fs.mkdir(pasta, { recursive: true, mode: 0o700 });
    await fs.chmod(pasta, 0o700);
    return null;
  } catch (e) {
    return `não consegui deixar a pasta de dados ${pasta} em 0700 (${(e as NodeJS.ErrnoException).code ?? 'erro'}): outro usuário da máquina pode ver os nomes dos arquivos`;
  }
}

export async function existe(caminho: string): Promise<boolean> {
  try {
    await fs.access(caminho);
    return true;
  } catch {
    return false;
  }
}
