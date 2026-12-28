// "Promover a escrever": a filha de leitura, que roda na pasta do pai sem as ferramentas de escrita, ganha
// worktree e branch próprios e continua a MESMA conversa lá. O `resume` só acha a conversa na pasta de projeto
// da pasta em que a sessão roda, por isso a promoção copia a transcrição para a pasta de projeto do worktree
// novo, na mesma conta. É a segunda escrita do Quadro nas pastas das contas (a outra é a de continuar.ts), com as
// mesmas garantias: só o `.jsonl` da sessão e a pasta irmã, cópia atômica, nunca sobrescreve, nunca apaga a original.
//
// Ordem: confere tudo sem efeito nenhum e só segue se o plano é o que a pessoa confirmou (a assinatura, conferida de
// novo depois de o processo sair); encerra o processo da filha, grava a marca `promovendo`, cria a branch e o
// worktree no commit atual da branch do pai, copia a conversa e só então grava que ela escreve (a marca sai na mesma
// gravação). Se algo falha no meio, sai só o que a promoção criou (a cópia, o worktree com `git worktree remove` sem
// `--force` e a branch sem commit novo com `git branch -d`, nunca `-D`), e a filha continua como estava. Se o servidor
// cai no meio, a marca fica: o plano seguinte acha o que ela deixou, e a confirmação tira isso antes, com as mesmas regras.

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Conta, PlanoPromocao, ResultadoAcao, ResultadoPromocao } from '../../compartilhado/tipos.ts';
import { existe, MARCA_TMP, nomeTemporario } from '../arquivos.ts';
import type { Estado, Promovendo, VinculoSdk } from '../estado.ts';
import type { Rodar } from '../exec.ts';
import { ehUuid } from '../processos.ts';
import { LIMITE_NOME_DE_PROJETO, nomeDaPastaDeProjeto } from '../retomada.ts';
import { lugarDoWorktree, nomeDoAssunto } from './novoAssunto.ts';
import type { Registrar } from './registro.ts';
import { ErroAcao } from './terminal.ts';
import { copiarWorktreeInclude, ehWorktreeDaBranch } from './worktree.ts';

export type DepsPromover = {
  simular: boolean;
  rodar: Rodar;
  git: string;
  estado: Estado;
  registrar: Registrar;
  agora?: () => Date;
};

/** O que o quadro sabe da filha na hora de promover. */
export type FilhaParaPromover = {
  id: string;
  /** Dá o nome da branch, como nos outros assuntos. */
  titulo: string;
  /** O vínculo da sessão do Quadro; null na conversa aberta por fora. */
  sdk: VinculoSdk | null;
  temPai: boolean;
  /** Turno em andamento ou pedido de permissão esperando a pessoa. */
  trabalhando: boolean;
  /** A passagem entre máquinas que trava a sessão, se houver. */
  travada: string | null;
  /** A cópia da transcrição que o quadro mostra (a mais nova). */
  transcricao: { arquivo: string; pastaProjeto: string; contaId: string } | null;
  /** A conta em que a sessão está registrada. */
  conta: Conta | null;
  /** Checkout principal do repositório da pasta em que a filha roda (a do pai). */
  raiz: string | null;
  /** A marca de uma promoção que começou e não terminou (o servidor caiu no meio), ou null. */
  promovendo: Promovendo | null;
  /** A pessoa não marcou confiança no repositório: o worktree próprio não é criado. */
  semConfianca?: boolean;
};

export type GanchosPromover = {
  /** Encerra o processo da filha e espera ele sair. false: não saiu. */
  encerrar: () => Promise<boolean>;
  /** Outro processo do Claude Code com a sessão, ou o `ps` que não respondeu: o motivo da recusa, ou null. */
  outroProcesso: () => Promise<string | null>;
  /** A filha relida depois de o processo sair: a transcrição pode ter crescido no fim do turno. */
  reler: () => Promise<FilhaParaPromover>;
};

/** O que uma promoção interrompida deixou, segundo a marca dela: só o que existe e é dela. */
type Sobras = { registro: Promovendo; origem: string; branch: boolean; worktree: boolean; copia: string[]; temporarios: string[] };

/**
 * `caminho`: o worktree novo; `cwd`: onde a sessão vai rodar, nele (a mesma subpasta em que lia no pai). `sobras`: o
 * que uma promoção interrompida deixou e sai antes.
 */
type Lugar = { origem: string; destinoPasta: string; raiz: string; pai: string; paiBranch: string; commit: string; branch: string; caminho: string; cwd: string; sobras: Sobras | null };
export type Plano = PlanoPromocao & { lugar?: Lugar };

const curto = (commit: string) => commit.slice(0, 7);
const descreverSobras = (s: Sobras | null): string[] =>
  s
    ? [
        ...(s.worktree ? [`o worktree ${s.registro.caminho}`] : []),
        ...(s.branch ? [`a branch ${s.registro.branch}`] : []),
        ...(s.copia.length || s.temporarios.length ? [`a cópia da conversa em ${s.registro.destinoPasta}`] : []),
      ]
    : [];
/** A assinatura do que a promoção faria: o commit inteiro, não o curto que a tela mostra, e o que ela tiraria antes. */
const assinar = (x: Lugar) =>
  createHash('sha256')
    .update(JSON.stringify([x.paiBranch, x.commit, x.branch, x.caminho, x.cwd, x.destinoPasta, descreverSobras(x.sobras)]))
    .digest('hex')
    .slice(0, 24);
const nomeSeguro = (n: string) => Boolean(n) && n !== '.' && n !== '..' && !/[/\\]/.test(n);
const dentro = (pasta: string, alvo: string) => {
  const rel = path.relative(pasta, alvo);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};
const textoDoErro = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/**
 * A linha que explica a falha de um comando do git: a de `fatal:` ou `error:`, se houver; senão a última do stderr
 * (a primeira costuma ser só o progresso, como "Preparing worktree", e a causa vem depois, de um hook).
 */
const linhaDoErro = (r: { codigo: number; erro: string; saida: string }) => {
  const linhas = (t: string) =>
    t
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  const doErro = linhas(r.erro);
  const todas = [...doErro, ...linhas(r.saida)];
  return todas.find((l) => /^(fatal|error|erro):/i.test(l)) ?? doErro.at(-1) ?? todas.at(-1) ?? `o git saiu com o código ${r.codigo}`;
};
const recusa = (mensagem: string): ResultadoAcao => ({ ok: false, simulado: false, mensagem, passos: [] });

// ---------- a cópia, que nunca sobrescreve ----------

export type CopiaNova = { criados: string[]; pulados: string[]; bytes: number; pastaCriada: string | null };

/**
 * Copia o conteúdo de `de` para `para`, que esta cópia acabou de criar. `mkdir` sem `recursive` e `COPYFILE_EXCL`:
 * cada pasta e cada arquivo nascem aqui, e nada que já exista é trocado.
 */
async function copiarConteudo(de: string, para: string, r: CopiaNova): Promise<void> {
  const itens = await fs.readdir(de, { withFileTypes: true });
  itens.sort((a, b) => a.name.localeCompare(b.name));
  for (const item of itens) {
    const origem = path.join(de, item.name);
    const destino = path.join(para, item.name);
    if (item.isDirectory()) {
      await fs.mkdir(destino);
      await copiarConteudo(origem, destino, r);
    } else if (item.isFile()) {
      const info = await fs.stat(origem);
      await fs.copyFile(origem, destino, fs.constants.COPYFILE_EXCL);
      await fs.utimes(destino, info.atime, info.mtime);
      r.bytes += info.size;
    } else r.pulados.push(destino);
  }
}

/** Tira o que a cópia criou (nunca outra coisa) e as pastas que ela abriu e ficaram vazias. Devolve o que não saiu. */
async function desfazerCopia(r: CopiaNova, destinoPasta: string): Promise<string[]> {
  const ficou: string[] = [];
  for (const c of r.criados.splice(0)) await fs.rm(c, { recursive: true, force: true }).catch(() => ficou.push(c));
  if (r.pastaCriada) {
    for (let p = path.resolve(destinoPasta); ; p = path.dirname(p)) {
      // rmdir só tira pasta vazia.
      const saiu = await fs.rmdir(p).then(
        () => true,
        () => false,
      );
      if (!saiu || p === path.resolve(r.pastaCriada) || path.dirname(p) === p) break;
    }
    r.pastaCriada = null;
  }
  return ficou;
}

/**
 * Copia `<id>.jsonl` e a pasta irmã `<id>/` para `destinoPasta`, que ainda não tem nenhum dos dois: se tiver,
 * nada é copiado. A pasta irmã nasce com `mkdir` exclusivo e cada arquivo dela com `COPYFILE_EXCL`; a transcrição
 * vai para um temporário e entra com `link`, que recusa nome que já existe e troca de uma vez só. Ela vai por
 * último: a conversa só aparece no destino inteira, quando o resto já está lá. Nada que já exista é trocado, nem
 * se aparecer no meio da cópia. Link e arquivo especial não são copiados. Se algo falha, sai o que esta cópia
 * criou; a original nunca é tocada.
 */
export async function copiarSessaoNova(o: { origem: string; destinoPasta: string }): Promise<CopiaNova> {
  const nome = path.basename(o.origem);
  if (!nome.endsWith('.jsonl')) throw new ErroAcao('a transcrição precisa ser um arquivo .jsonl');
  if (path.resolve(o.destinoPasta) === path.resolve(path.dirname(o.origem))) throw new ErroAcao('a cópia não pode ir para a mesma pasta da transcrição original');
  const irma = o.origem.slice(0, -'.jsonl'.length);
  const finalJsonl = path.join(o.destinoPasta, nome);
  const finalIrma = path.join(o.destinoPasta, path.basename(irma));
  for (const alvo of [finalJsonl, finalIrma]) {
    if (await fs.lstat(alvo).then(() => true, () => false)) throw new ErroAcao(`a pasta de projeto de destino já tem esta conversa (${path.basename(alvo)}): nada foi copiado`);
  }
  const r: CopiaNova = { criados: [], pulados: [], bytes: 0, pastaCriada: null };
  const temporarios: string[] = [];
  try {
    r.pastaCriada = (await fs.mkdir(o.destinoPasta, { recursive: true })) ?? null;
    if ((await fs.lstat(irma).catch(() => null))?.isDirectory()) {
      // Exclusivo: se a pasta já existe (mesmo vazia, mesmo criada agora por outro), a cópia para sem tocar nela.
      // Nascida aqui, ela entra na lista: se a cópia para no meio, o desfazer a leva inteira (é toda desta cópia).
      await fs.mkdir(finalIrma);
      r.criados.push(finalIrma);
      await copiarConteudo(irma, finalIrma, r);
    }
    const info = await fs.stat(o.origem);
    const tmp = nomeTemporario(finalJsonl);
    temporarios.push(tmp);
    await fs.copyFile(o.origem, tmp, fs.constants.COPYFILE_EXCL);
    await fs.utimes(tmp, info.atime, info.mtime);
    await fs.link(tmp, finalJsonl);
    r.criados.push(finalJsonl);
    await fs.rm(tmp, { force: true });
    temporarios.pop();
    r.bytes += info.size;
    return r;
  } catch (e) {
    for (const t of temporarios) await fs.rm(t, { recursive: true, force: true }).catch(() => {});
    await desfazerCopia(r, o.destinoPasta);
    throw e;
  }
}

// ---------- o que uma promoção interrompida deixou ----------

/** O arquivo `copia` é igual ao começo de `original`? Então tirá-lo não perde nada que só exista nele. */
async function ehComecoDe(copia: string, original: string): Promise<boolean> {
  try {
    const [a, b] = await Promise.all([fs.lstat(copia), fs.lstat(original)]);
    if (!a.isFile() || !b.isFile() || a.size > b.size) return false;
    const [ha, hb] = await Promise.all([fs.open(copia, 'r'), fs.open(original, 'r')]);
    try {
      const [ba, bb] = [Buffer.alloc(1 << 20), Buffer.alloc(1 << 20)];
      for (let pos = 0; pos < a.size; ) {
        const n = Math.min(ba.length, a.size - pos);
        const [ra, rb] = await Promise.all([ha.read(ba, 0, n, pos), hb.read(bb, 0, n, pos)]);
        if (ra.bytesRead !== n || rb.bytesRead !== n || !ba.subarray(0, n).equals(bb.subarray(0, n))) return false;
        pos += n;
      }
      return true;
    } finally {
      await Promise.all([ha.close(), hb.close()]);
    }
  } catch {
    return false;
  }
}

/** A cópia (arquivo ou pasta) só tem o que está no começo dos arquivos de mesmo nome da original? */
async function copiaEhDaOriginal(copia: string, original: string): Promise<boolean> {
  const info = await fs.lstat(copia).catch(() => null);
  if (info?.isFile()) return ehComecoDe(copia, original);
  if (!info?.isDirectory()) return false;
  const itens = await fs.readdir(copia).catch(() => null);
  if (!itens) return false;
  for (const nome of itens) if (!(await copiaEhDaOriginal(path.join(copia, nome), path.join(original, nome)))) return false;
  return true;
}

const PAROU = 'Uma promoção anterior parou no meio (o servidor caiu)';

/**
 * Acha, sem mudar nada, o que a promoção marcada em `p` deixou: a branch ainda no commit em que nasceu, o worktree
 * nela, a cópia da conversa e o temporário. Devolve o motivo de recusa quando algo dela não pode sair sem perder
 * trabalho (commit novo, alteração no worktree, conversa que só existe na cópia), ou null quando nada ficou.
 */
async function acharSobras(d: DepsPromover, id: string, p: Promovendo, origem: string): Promise<Sobras | string | null> {
  const naRaiz = (...args: string[]) => d.rodar(d.git, ['-C', p.raiz, ...args], { timeoutMs: 30_000 });
  const ponta = await naRaiz('rev-parse', '--verify', '--quiet', `refs/heads/${p.branch}^{commit}`);
  const branch = ponta.codigo === 0;
  if (branch && ponta.saida.trim() !== p.commit) return `${PAROU} e deixou a branch ${p.branch}, que ganhou commit novo: ela não sai sem -D. Nada foi feito: guarde o que quiser dela, apague ou renomeie a branch e tente de novo.`;
  const worktree = await ehWorktreeDaBranch(naRaiz, p.caminho, p.branch);
  if (worktree) {
    const status = await d.rodar(d.git, ['--no-optional-locks', '-C', p.caminho, 'status', '--porcelain', '--untracked-files=normal'], { timeoutMs: 15_000 });
    if (status.codigo !== 0 || status.saida.trim()) return `${PAROU} e deixou o worktree ${p.caminho}, que tem alterações (ou o git status dele não respondeu): ele não sai sem --force. Nada foi feito: confira o worktree, tire-o à mão e tente de novo.`;
  }
  const copia: string[] = [];
  for (const nome of [`${id}.jsonl`, id]) {
    const alvo = path.join(p.destinoPasta, nome);
    if (!(await fs.lstat(alvo).then(() => true, () => false))) continue;
    if (!(await copiaEhDaOriginal(alvo, path.join(path.dirname(origem), nome)))) {
      return `${PAROU} e deixou ${alvo}, com conteúdo que a original não tem. Nada foi feito nem apagado: confira a cópia e tire-a à mão antes de tentar de novo.`;
    }
    copia.push(alvo);
  }
  const temporarios = (await fs.readdir(p.destinoPasta).catch((): string[] => [])).filter((n) => n.startsWith(`${id}.jsonl${MARCA_TMP}`)).map((n) => path.join(p.destinoPasta, n));
  if (!branch && !worktree && !copia.length && !temporarios.length) return null;
  return { registro: p, origem, branch, worktree, copia, temporarios };
}

/** Tira o que a promoção interrompida deixou, com as regras do desfazer. Devolve o que ficou. */
async function tirarSobras(d: DepsPromover, s: Sobras): Promise<string[]> {
  const ficou: string[] = [];
  for (const t of s.temporarios) await fs.rm(t, { force: true }).catch(() => ficou.push(t));
  for (const c of s.copia) {
    // Conferida de novo na hora: só sai a cópia que continua igual ao começo da original.
    if (!(await copiaEhDaOriginal(c, path.join(path.dirname(s.origem), path.basename(c))))) ficou.push(`${c}, com conteúdo que a original não tem`);
    else await fs.rm(c, { recursive: true, force: true }).catch(() => ficou.push(c));
  }
  // Só a pasta de projeto que a promoção criou, e só vazia (rmdir).
  if (!s.registro.destinoExistia) await fs.rmdir(s.registro.destinoPasta).catch(() => {});
  ficou.push(...(await tirarDoGit(d, s.registro, { branch: s.branch, worktree: s.worktree })));
  return ficou;
}

// ---------- o plano, sem efeito nenhum ----------

/** Confere tudo o que a promoção precisa, sem mudar nada. O plano diz o que seria feito ou por que não dá. */
export async function planejarPromocao(d: DepsPromover, f: FilhaParaPromover): Promise<Plano> {
  const nao = (motivo: string): Plano => ({ pode: false, motivo, branch: null, worktree: null, subpasta: null, base: null, alteracoesDoPai: null, sobras: [], passos: [], simulado: d.simular, assinatura: null });
  if (!f.sdk) return nao('Esta conversa foi aberta por fora do Quadro: só a filha que o Quadro abriu pode ser promovida.');
  if (!f.sdk.leitura) return nao('Esta conversa já escreve: tem worktree e branch próprios.');
  if (!f.temPai) return nao('Só filha pode ser promovida.');
  if (f.travada) return nao(f.travada);
  if (f.trabalhando) return nao('A filha está trabalhando (turno em andamento ou pedido de permissão esperando). Espere o turno terminar, ou interrompa, antes de promover.');
  const t = f.transcricao;
  if (!t) return nao('A filha ainda não gravou a conversa: não há o que levar para o worktree novo. Espere a primeira resposta dela.');
  const conta = f.conta;
  if (!conta) return nao('A conta desta filha não está mais na lista. Nada foi feito.');
  if (t.contaId !== conta.id) return nao(`A cópia mais nova da conversa está em outra conta (${t.contaId}), e a filha está registrada na conta ${conta.nome}. Troque para a conta certa antes de promover.`);
  if (!ehUuid(f.id) || path.basename(t.arquivo) !== `${f.id}.jsonl` || !nomeSeguro(t.pastaProjeto) || !dentro(path.join(conta.pasta, 'projects'), t.arquivo)) {
    return nao('A transcrição desta filha tem um nome ou um lugar que o Quadro não reconhece. Nada foi feito.');
  }
  const pai = f.sdk.cwd;
  if (!(await existe(pai))) return nao(`A pasta do pai não existe mais (${pai}).`);
  if (!f.raiz) return nao('A pasta do pai não está num repositório git: não há de onde criar a branch da filha.');
  if (f.semConfianca) return nao('Criar um worktree roda os hooks do git do repositório, e você ainda não marcou confiança nele.');
  const noPai = (...args: string[]) => d.rodar(d.git, ['-C', pai, ...args], { timeoutMs: 30_000 });
  const ramo = await noPai('symbolic-ref', '--quiet', '--short', 'HEAD');
  const paiBranch = ramo.codigo === 0 ? ramo.saida.trim() : '';
  if (!paiBranch) return nao('O worktree do pai está sem branch (HEAD solto): não há branch de onde criar a da filha.');
  const ponta = await noPai('rev-parse', '--verify', '--quiet', 'HEAD^{commit}');
  const commit = ponta.codigo === 0 ? ponta.saida.trim() : '';
  if (!/^[0-9a-f]{40,64}$/.test(commit)) return nao(`A branch ${paiBranch} do pai ainda não tem commit.`);
  // A filha pode ler numa subpasta do pai (a sessão do pai, aberta por fora, rodava num pacote do repositório): ela
  // continua no mesmo nível do worktree novo, e para isso a subpasta tem de estar no commit de que ele nasce.
  const prefixo = await noPai('rev-parse', '--show-prefix');
  if (prefixo.codigo !== 0) return nao('Não consegui saber em que pasta do repositório a filha lê. Nada foi feito.');
  const subpasta = prefixo.saida.trim().replace(/\/+$/, '');
  if (subpasta && (await noPai('cat-file', '-t', `${commit}:${subpasta}`)).saida.trim() !== 'tree') {
    return nao(`A pasta em que a filha lê (${subpasta}) não está no commit ${curto(commit)} da branch ${paiBranch}: o worktree novo não a teria. Nada foi feito.`);
  }
  // --no-optional-locks: só leitura, sem atualizar o índice do worktree do pai.
  const status = await d.rodar(d.git, ['--no-optional-locks', '-C', pai, 'status', '--porcelain', '--untracked-files=normal'], { timeoutMs: 15_000 });
  const alteracoesDoPai = status.codigo === 0 ? status.saida.split('\n').filter(Boolean).length : null;

  // Uma promoção que começou e não terminou (o servidor caiu no meio) deixou o que a marca dela diz: o que é só dela
  // sai antes; o que não dá para tirar sem perder trabalho recusa a promoção.
  const sobras = f.promovendo ? await acharSobras(d, f.id, f.promovendo, t.arquivo) : null;
  if (typeof sobras === 'string') return nao(sobras);
  const { branch, caminho } = lugarDoWorktree(f.raiz, nomeDoAssunto(f.titulo, f.id));
  const cwd = subpasta ? path.join(caminho, ...subpasta.split('/')) : caminho;
  const saiAntes = { caminho: sobras?.worktree ? sobras.registro.caminho : null, branch: sobras?.branch ? sobras.registro.branch : null, copia: sobras?.copia ?? [] };
  if (caminho !== saiAntes.caminho && (await existe(caminho))) return nao(`A pasta ${caminho} já existe. Nada foi feito: mova ou apague a pasta e tente de novo.`);
  const naRaiz = (...args: string[]) => d.rodar(d.git, ['-C', f.raiz!, ...args], { timeoutMs: 30_000 });
  if (branch !== saiAntes.branch && (await naRaiz('rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)).codigo === 0) return nao(`A branch ${branch} já existe. Nada foi feito: renomeie a filha ou apague a branch.`);
  // A pasta de projeto é a da pasta em que a sessão vai rodar: é lá que o resume procura a conversa.
  const projeto = nomeDaPastaDeProjeto(cwd);
  if (projeto.length > LIMITE_NOME_DE_PROJETO) return nao(`O caminho do worktree novo é longo demais (${cwd}): o Claude Code abrevia o nome da pasta de projeto e não acharia a conversa.`);
  const destinoPasta = path.join(conta.pasta, 'projects', projeto);
  if (path.resolve(destinoPasta) === path.resolve(path.dirname(t.arquivo))) return nao('O worktree novo cairia na mesma pasta de projeto da conversa. Nada foi feito.');
  for (const alvo of [`${f.id}.jsonl`, f.id].map((n) => path.join(destinoPasta, n))) {
    if (!saiAntes.copia.includes(alvo) && (await fs.lstat(alvo).then(() => true, () => false))) return nao(`A pasta de projeto do worktree novo já tem esta conversa (${destinoPasta}). Nada foi feito nem sobrescrito.`);
  }

  const sobrasDescritas = descreverSobras(sobras);
  const passos = [
    ...(sobrasDescritas.length ? [`Tirar o que a promoção interrompida deixou: ${sobrasDescritas.join(', ')} (só o que é dela, sem --force e sem -D)`] : []),
    'Encerrar a sessão da filha e esperar o processo do Claude Code sair',
    `Criar a branch ${branch} no commit ${curto(commit)} (o atual da branch ${paiBranch}, do pai) e o worktree ${caminho}, com os arquivos do .worktreeinclude`,
    ...(subpasta ? [`A conversa continua na pasta ${subpasta} do worktree novo, no mesmo nível em que lia no pai`] : []),
    `As alterações não commitadas do pai ficam no pai${alteracoesDoPai === null ? ' (o git status do pai não respondeu)' : alteracoesDoPai === 0 ? ' (agora não há nenhuma)' : ` (agora são ${alteracoesDoPai})`}`,
    `Copiar a conversa (${f.id}.jsonl e a pasta irmã) para ${destinoPasta}, na mesma conta (${conta.nome}), sem sobrescrever nada e sem apagar a original`,
    `Marcar a filha como "escreve" e registrar no fio "Promovida: agora escreve em ${branch}"`,
    'A próxima mensagem retoma a mesma conversa (resume) no worktree novo, com as ferramentas de escrita',
  ];
  const lugar: Lugar = { origem: t.arquivo, destinoPasta, raiz: f.raiz, pai, paiBranch, commit, branch, caminho, cwd, sobras };
  return {
    pode: true,
    motivo: null,
    branch,
    worktree: caminho,
    subpasta: subpasta || null,
    base: { branch: paiBranch, commit: curto(commit) },
    alteracoesDoPai,
    sobras: sobrasDescritas,
    passos,
    simulado: d.simular,
    assinatura: assinar(lugar),
    lugar,
  };
}

/** O plano sem o que é interno do servidor. */
export const planoPublico = ({ lugar: _lugar, ...p }: Plano): PlanoPromocao => p;

// ---------- a promoção ----------

/** O que a promoção criou no git: só isso o desfazer pode tirar (o que outro criou no meio fica). */
type Feito = { branch: boolean; worktree: boolean };

/** Tira do git o worktree e a branch que a promoção criou, sem --force e sem -D. Devolve o que ficou. */
async function tirarDoGit(d: DepsPromover, x: Pick<Lugar, 'raiz' | 'pai' | 'caminho' | 'branch' | 'commit'>, feito: Feito): Promise<string[]> {
  const ficou: string[] = [];
  const naRaiz = (...args: string[]) => d.rodar(d.git, ['-C', x.raiz, ...args], { timeoutMs: 60_000 });
  if (feito.worktree) {
    // Sem --force: worktree com alteração ou arquivo novo fica.
    const sai = await naRaiz('worktree', 'remove', x.caminho);
    if (sai.codigo !== 0) ficou.push(`o worktree ${x.caminho} (${linhaDoErro(sai)})`);
  }
  const ponta = feito.branch ? await naRaiz('rev-parse', '--verify', '--quiet', `refs/heads/${x.branch}^{commit}`) : null;
  if (ponta?.codigo === 0) {
    if (ponta.saida.trim() !== x.commit) ficou.push(`a branch ${x.branch}, que ganhou commit novo`);
    else {
      // -d confere que a branch está integrada ao HEAD de onde roda: no worktree do pai, que tem esse commit.
      const apaga = await d.rodar(d.git, ['-C', x.pai, 'branch', '-d', x.branch], { timeoutMs: 30_000 });
      if (apaga.codigo !== 0) ficou.push(`a branch ${x.branch} (${linhaDoErro(apaga)})`);
    }
  }
  return ficou;
}

/**
 * Tira só o que a promoção criou e devolve a frase do que ficou. Se nada ficou, tira também a marca de promoção em
 * andamento; se algo ficou, a marca continua, e o próximo plano acha o que sobrou.
 */
async function desfazer(d: DepsPromover, id: string, x: Lugar, feito: Feito, copia: CopiaNova | null): Promise<string> {
  const ficou = [...(copia ? await desfazerCopia(copia, x.destinoPasta) : []), ...(await tirarDoGit(d, x, feito))];
  if (ficou.length) return `O que ficou, porque o Quadro só tira o que é seguro tirar (sem --force e sem -D): ${ficou.join('; ')}. A filha continua só lendo, na pasta do pai.`;
  await d.estado.marcarPromovendo(id, null).catch(() => {});
  return 'Nada ficou do que a promoção começou: a filha continua só lendo, na pasta do pai.';
}

const MUDOU = 'A promoção mudou desde que a confirmação abriu (a branch do pai andou, ou mudou o título ou a conta).';

/**
 * Promove a filha (ou, em modo simular, só descreve). Recusa sem efeito nenhum o que o plano não permite. Como em
 * "Fechar assunto", o plano é refeito e só roda o que a pessoa confirmou: com outra `assinatura`, nada é feito e o plano
 * de agora volta para ser confirmado de novo.
 */
export async function promoverFilha(d: DepsPromover, f: FilhaParaPromover, g: GanchosPromover, assinatura: string): Promise<ResultadoPromocao> {
  const plano = await planejarPromocao(d, f);
  if (!plano.pode || !plano.lugar) return recusa(plano.motivo ?? 'Não dá para promover esta filha agora.');
  if (plano.assinatura !== assinatura) {
    return { ok: false, simulado: d.simular, mensagem: `${MUDOU} Nada foi feito: confira o que ela faria agora e confirme de novo.`, passos: [], plano: planoPublico(plano) };
  }
  const detalhe = { branch: plano.branch, worktree: plano.worktree, base: plano.base, alteracoesDoPai: plano.alteracoesDoPai };
  const origemDaBranch = (x: Lugar) => `criada no commit ${curto(x.commit)} da branch ${x.paiBranch}`;
  if (d.simular) {
    await d.registrar({ acao: 'promover', alvo: f.id, resultado: 'simulado', simulado: true, detalhe });
    return { ok: true, simulado: true, mensagem: `Simulação: nada foi encerrado, criado nem copiado. A filha passaria a escrever em ${plano.branch}, ${origemDaBranch(plano.lugar)}.`, passos: plano.passos };
  }
  const falha = async (mensagem: string): Promise<ResultadoAcao> => {
    await d.registrar({ acao: 'promover', alvo: f.id, resultado: 'falhou', simulado: false, detalhe: { ...detalhe, erro: mensagem } });
    return { ok: false, simulado: false, mensagem, passos: plano.passos };
  };
  if (!(await g.encerrar())) return falha('O processo da filha não saiu. Nada foi criado nem copiado: ela continua só lendo, na pasta do pai.');
  const ocupada = await g.outroProcesso();
  if (ocupada) return falha(`${ocupada} Nada foi criado nem copiado: a filha continua só lendo.`);
  // Com o processo fora, o plano é refeito: é a transcrição final que vai para o worktree novo.
  const agora = await planejarPromocao(d, await g.reler());
  if (!agora.pode || !agora.lugar) return falha(`${agora.motivo ?? 'A situação mudou.'} Nada foi criado nem copiado.`);
  if (agora.assinatura !== assinatura) return { ...(await falha(`${MUDOU} Nada foi criado nem copiado: confira o que ela faria agora e confirme de novo.`)), plano: planoPublico(agora) };
  const x = agora.lugar;
  if (x.sobras) {
    const ficou = await tirarSobras(d, x.sobras);
    if (ficou.length) return falha(`${PAROU}, e o Quadro só tira o que é seguro tirar (sem --force e sem -D): ficou ${ficou.join('; ')}. Nada foi criado nem copiado: a filha continua só lendo.`);
  }
  // A marca vem antes de criar qualquer coisa: se o servidor cai daqui em diante, o próximo plano acha o que ficou.
  try {
    const em = (d.agora ?? (() => new Date()))().toISOString();
    await d.estado.marcarPromovendo(f.id, { em, branch: x.branch, caminho: x.caminho, commit: x.commit, raiz: x.raiz, pai: x.pai, destinoPasta: x.destinoPasta, destinoExistia: await existe(x.destinoPasta) });
  } catch (e) {
    return falha(`Não consegui gravar o estado antes de começar: ${textoDoErro(e)}. Nada foi criado nem copiado: a filha continua só lendo.`);
  }

  const naRaiz = (...args: string[]) => d.rodar(d.git, ['-C', x.raiz, ...args], { timeoutMs: 60_000 });
  // A branch e o worktree em dois passos, para saber o que é desta promoção: `git branch` recusa nome que já existe,
  // e o `worktree add` recusa pasta que já existe.
  const criaBranch = await naRaiz('branch', '--no-track', x.branch, x.commit);
  if (criaBranch.codigo !== 0) {
    // A branch que já existia é de outro: a marca sai, para o próximo plano não a tomar como sobra desta promoção.
    await d.estado.marcarPromovendo(f.id, null).catch(() => {});
    return falha(`Não consegui criar a branch ${x.branch}: ${linhaDoErro(criaBranch)}. Nada foi criado nem copiado: a filha continua só lendo.`);
  }
  const feito: Feito = { branch: true, worktree: false };
  const cria = await naRaiz('worktree', 'add', x.caminho, x.branch);
  if (cria.codigo !== 0) {
    // O git mantém o worktree quando só o hook post-checkout falha (o do Git LFS sem o git-lfs, por exemplo) e
    // devolve o código do hook. Na pasta que ainda não existia e na branch que esta promoção acabou de criar, ele é dela.
    feito.worktree = await ehWorktreeDaBranch(naRaiz, x.caminho, x.branch);
    const criado = feito.worktree ? ` (o git criou o worktree e saiu com o código ${cria.codigo}, talvez num hook post-checkout do repositório)` : '';
    return falha(`Não consegui criar o worktree: ${linhaDoErro(cria)}${criado}. ${await desfazer(d, f.id, x, feito, null)}`);
  }
  feito.worktree = true;
  let copia: CopiaNova | null = null;
  try {
    const inclusos = await copiarWorktreeInclude(naRaiz, { raiz: x.raiz, destino: x.caminho }).catch(() => null);
    copia = await copiarSessaoNova({ origem: x.origem, destinoPasta: x.destinoPasta });
    const quando = (d.agora ?? (() => new Date()))();
    await d.estado.promover(f.id, { em: quando, cwd: x.cwd, branch: x.branch, de: { cwd: x.pai, branch: x.paiBranch, commit: x.commit } });
    // Daqui em diante a promoção está feita: nada mais a desfaz.
    await d
      .registrar({
        acao: 'promover',
        alvo: f.id,
        resultado: 'feito',
        simulado: false,
        detalhe: { ...detalhe, base: agora.base, copiados: copia.criados.length, pulados: copia.pulados.length, bytes: copia.bytes, worktreeinclude: inclusos?.copiados.length ?? 0 },
      })
      .catch(() => {});
    return {
      ok: true,
      simulado: false,
      mensagem: `Promovida: agora escreve em ${x.branch}, ${origemDaBranch(x)}, no worktree ${x.caminho}${x.cwd !== x.caminho ? ` (na pasta ${path.relative(x.caminho, x.cwd)})` : ''}. A próxima mensagem continua a mesma conversa lá.`,
      passos: agora.passos,
    };
  } catch (e) {
    return falha(`Não foi possível promover: ${textoDoErro(e)}. ${await desfazer(d, f.id, x, feito, copia)}`);
  }
}
