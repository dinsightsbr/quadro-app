// "Continuar em outra conta": copia a transcrição para a conta escolhida e abre o Terminal nela.
// É uma das duas escritas do Quadro dentro das pastas das contas (a outra é a cópia de "Promover a escrever", em
// promover.ts, na mesma conta), e só toca em projects/<pasta>/<id>*.
// Nenhuma credencial é lida nem copiada: o login de cada conta já está na pasta dela.

import fs from 'node:fs/promises';
import path from 'node:path';
import type { Conta, ResultadoAcao } from '../../compartilhado/tipos.ts';
import { existe, nomeTemporario } from '../arquivos.ts';
import type { Estado } from '../estado.ts';
import { ehUuid, type UsoDaSessao } from '../processos.ts';
import { pastaDeRetomada } from '../retomada.ts';
import type { ResumoSessao } from '../transcricao.ts';
import type { Registrar } from './registro.ts';
import { comandoRetomar, ErroAcao, type AbrirTerminal } from './terminal.ts';

export type ResultadoCopia = { copiados: string[]; pulados: { arquivo: string; motivo: string }[]; bytes: number };

/** Copia um arquivo para um temporário ao lado do destino e troca com `rename`: nunca fica pela metade. */
async function copiarArquivo(de: string, para: string, r: ResultadoCopia): Promise<void> {
  const origem = await fs.stat(de);
  const destino = await fs.stat(para).catch(() => null);
  // A cópia guarda a data com precisão de milissegundo; a comparação usa a mesma precisão.
  const dataOrigem = Math.round(origem.mtimeMs);
  const dataDestino = destino ? Math.round(destino.mtimeMs) : 0;
  if (destino && dataDestino > dataOrigem) {
    r.pulados.push({ arquivo: para, motivo: 'o arquivo de destino é mais novo que o de origem' });
    return;
  }
  if (destino && dataDestino === dataOrigem && destino.size === origem.size) {
    r.pulados.push({ arquivo: para, motivo: 'o destino já tem esta versão' });
    return;
  }
  await fs.mkdir(path.dirname(para), { recursive: true });
  const tmp = nomeTemporario(para);
  try {
    await fs.copyFile(de, tmp, fs.constants.COPYFILE_FICLONE);
    await fs.utimes(tmp, origem.atime, origem.mtime);
    await fs.rename(tmp, para);
  } catch (e) {
    await fs.rm(tmp, { force: true });
    throw e;
  }
  r.copiados.push(para);
  r.bytes += origem.size;
}

async function copiarPasta(de: string, para: string, r: ResultadoCopia): Promise<void> {
  const itens = await fs.readdir(de, { withFileTypes: true });
  itens.sort((a, b) => a.name.localeCompare(b.name));
  for (const item of itens) {
    const origem = path.join(de, item.name);
    const destino = path.join(para, item.name);
    if (item.isDirectory()) await copiarPasta(origem, destino, r);
    else if (item.isFile()) await copiarArquivo(origem, destino, r);
    else r.pulados.push({ arquivo: destino, motivo: 'não é arquivo comum (link ou especial)' });
  }
}

/**
 * Copia `<id>.jsonl` e, se existir, a pasta irmã `<id>/` para `destinoPasta`. Preserva a data de
 * modificação e não sobrescreve arquivo mais novo. A transcrição vai por último: a sessão só
 * aparece na conta de destino quando o resto já está lá.
 */
export async function copiarSessao(o: { origem: string; destinoPasta: string }): Promise<ResultadoCopia> {
  const r: ResultadoCopia = { copiados: [], pulados: [], bytes: 0 };
  const nome = path.basename(o.origem);
  if (!nome.endsWith('.jsonl')) throw new ErroAcao('a transcrição precisa ser um arquivo .jsonl');
  const irma = o.origem.slice(0, -'.jsonl'.length);
  const info = await fs.lstat(irma).catch(() => null);
  if (info?.isDirectory()) await copiarPasta(irma, path.join(o.destinoPasta, path.basename(irma)), r);
  await copiarArquivo(o.origem, path.join(o.destinoPasta, nome), r);
  return r;
}

export type DepsContinuar = {
  simular: boolean;
  estado: Estado;
  registrar: Registrar;
  /**
   * Abre o Terminal com o comando. null: esta máquina não tem Terminal para o Quadro abrir (fora do macOS). Aí a
   * ação faz a parte dos arquivos (copia e registra a conta nova) e devolve o comando para a pessoa copiar.
   */
  abrir: AbrirTerminal | null;
  claude?: string;
  agora?: () => Date;
};

export type EntradaContinuar = {
  assuntoId: string;
  sessao: ResumoSessao;
  contaOrigem: Conta;
  destino: Conta;
  /** O `CLAUDE_CONFIG_DIR` do comando; null: a conta padrão, que o Claude Code usa sem ele. Ausente: a pasta da conta. */
  pastaConta?: string | null;
  emUso: UsoDaSessao;
  /** A pasta não é de confiança: o `claude` do comando não lê a configuração do projeto. */
  semProjeto?: boolean;
};

const recusa = (mensagem: string): ResultadoAcao => ({ ok: false, simulado: false, mensagem, passos: [] });
const textoDoErro = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * As conferências de sempre, sem efeito nenhum: a sessão tem um id e uma pasta de projeto que o Quadro reconhece,
 * a conta de destino serve, a sessão está livre e a pasta de onde retomar existe. Devolve a recusa, ou de onde
 * retomar e para onde vai a cópia.
 */
async function conferir(e: EntradaContinuar): Promise<{ recusa: string } | { pasta: string; destinoPasta: string }> {
  const { sessao, destino, contaOrigem } = e;
  if (!ehUuid(sessao.sessionId) || path.basename(sessao.arquivo) !== `${sessao.sessionId}.jsonl`) {
    return { recusa: 'Esta sessão não tem um id que o Quadro saiba retomar.' };
  }
  if (!sessao.pastaProjeto || sessao.pastaProjeto === '.' || sessao.pastaProjeto === '..' || /[/\\]/.test(sessao.pastaProjeto)) {
    return { recusa: 'A pasta da transcrição tem um nome que o Quadro não reconhece.' };
  }
  if (destino.id === contaOrigem.id) return { recusa: `O assunto já está na conta ${destino.nome}.` };
  if (e.emUso.emUso) {
    return { recusa: `A sessão está em uso: ${e.emUso.motivo ?? 'há um processo do Claude Code com ela'}. Encerre-a antes de continuar em outra conta.` };
  }
  // A cópia vai para a mesma pasta de projeto, e o `--resume` só a acha a partir da pasta dona desse nome.
  const pasta = pastaDeRetomada(sessao);
  if (!pasta || !(await existe(pasta))) {
    return { recusa: `A pasta do assunto não existe mais${pasta ? ` (${pasta})` : ''}. Não dá para retomar a conversa nela.` };
  }
  return { pasta, destinoPasta: path.join(destino.pasta, 'projects', sessao.pastaProjeto) };
}

/**
 * Troca manual de conta: confere que a sessão está livre, copia, abre o Terminal e registra a conta nova. Em
 * máquina sem Terminal (`abrir` null), copia, registra e devolve o comando para a pessoa copiar (`copiar`).
 */
export async function continuarEmOutraConta(d: DepsContinuar, e: EntradaContinuar): Promise<ResultadoAcao> {
  const { sessao, destino, contaOrigem } = e;
  const c = await conferir(e);
  if ('recusa' in c) return recusa(c.recusa);
  const { pasta, destinoPasta } = c;
  let comando: string;
  try {
    comando = comandoRetomar({ cwd: pasta, pastaConta: e.pastaConta === undefined ? destino.pasta : e.pastaConta, sessionId: sessao.sessionId, claude: d.claude, ...(e.semProjeto ? { semProjeto: true } : {}) });
  } catch (erro) {
    return recusa(erro instanceof Error ? `Não dá para montar o comando: ${erro.message}.` : 'Não dá para montar o comando.');
  }
  const abrir = d.abrir;
  const passos = [
    `Copiar ${path.basename(sessao.arquivo)} e a pasta irmã da sessão para ${destinoPasta}`,
    abrir ? `Abrir o Terminal com: ${comando}` : `Mostrar o comando para você copiar (esta máquina não tem Terminal para o Quadro abrir): ${comando}`,
    `Registrar que o assunto está na conta ${destino.nome}`,
  ];
  const detalhe = { de: contaOrigem.id, para: destino.id, destinoPasta, comando, ...(abrir ? {} : { copiar: true }) };

  if (d.simular) {
    await d.registrar({ acao: 'continuar', alvo: sessao.sessionId, resultado: 'simulado', simulado: true, detalhe });
    return {
      ok: true,
      simulado: true,
      mensagem: `Simulação: nada foi copiado nem aberto. O assunto continuaria na conta ${destino.nome}.`,
      passos,
      comando,
    };
  }

  try {
    const copia = await copiarSessao({ origem: sessao.arquivo, destinoPasta });
    if (abrir) await abrir(comando);
    await d.estado.registrarTroca(e.assuntoId, contaOrigem.id, destino.id, (d.agora ?? (() => new Date()))());
    await d.registrar({
      acao: 'continuar',
      alvo: sessao.sessionId,
      resultado: 'feito',
      simulado: false,
      detalhe: { ...detalhe, copiados: copia.copiados.length, pulados: copia.pulados, bytes: copia.bytes },
    });
    if (abrir) return { ok: true, simulado: false, mensagem: `A conversa foi copiada e aberta no Terminal na conta ${destino.nome}.`, passos, comando };
    return {
      ok: true,
      simulado: false,
      mensagem: `A conversa foi copiada para a conta ${destino.nome}. Esta máquina não tem Terminal para o Quadro abrir: copie o comando e rode num terminal daqui.`,
      passos,
      comando,
      copiar: true,
    };
  } catch (erro) {
    const motivo = textoDoErro(erro);
    await d.registrar({ acao: 'continuar', alvo: sessao.sessionId, resultado: 'falhou', simulado: false, detalhe: { ...detalhe, erro: motivo } });
    return { ok: false, simulado: false, mensagem: `Não foi possível continuar na conta ${destino.nome}: ${motivo}`, passos, comando };
  }
}

/**
 * O lado de "Continuar em outra conta" que roda na máquina do assunto quando a janela abre em outra (por ssh): as
 * mesmas conferências, a cópia entre as contas daqui e o registro da conta nova. Devolve só a pasta de onde retomar,
 * nunca um comando: quem abre a janela monta o dele. `pedidoPor` é o nome da máquina que pediu, e fica no registro.
 */
export async function continuarSemJanela(
  d: { estado: Estado; registrar: Registrar; agora?: () => Date; pedidoPor: string },
  e: EntradaContinuar,
): Promise<{ ok: true; pasta: string } | { ok: false; mensagem: string }> {
  const { sessao, destino, contaOrigem } = e;
  const c = await conferir(e);
  if ('recusa' in c) return { ok: false, mensagem: c.recusa };
  const detalhe = { de: contaOrigem.id, para: destino.id, destinoPasta: c.destinoPasta, pedidoPor: d.pedidoPor };
  try {
    const copia = await copiarSessao({ origem: sessao.arquivo, destinoPasta: c.destinoPasta });
    await d.estado.registrarTroca(e.assuntoId, contaOrigem.id, destino.id, (d.agora ?? (() => new Date()))());
    await d.registrar({
      acao: 'continuar',
      alvo: sessao.sessionId,
      resultado: 'feito',
      simulado: false,
      detalhe: { ...detalhe, copiados: copia.copiados.length, pulados: copia.pulados, bytes: copia.bytes },
    });
    return { ok: true, pasta: c.pasta };
  } catch (erro) {
    const motivo = textoDoErro(erro);
    await d.registrar({ acao: 'continuar', alvo: sessao.sessionId, resultado: 'falhou', simulado: false, detalhe: { ...detalhe, erro: motivo } });
    return { ok: false, mensagem: `Não foi possível copiar a conversa para a conta ${destino.nome}: ${motivo}` };
  }
}
