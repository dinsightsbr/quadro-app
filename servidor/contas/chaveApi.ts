// A chave da API da Anthropic de uma conta API: a única credencial da Anthropic que o Quadro guarda. Um arquivo por
// conta na pasta de chaves (`<QUADRO_CHAVES ou ~/.config/quadro-app/chaves>/<id da conta>.chave`, pasta `0700`, arquivo
// `0600`, arquivo comum do mesmo usuário, sem link), gravado pela rota local da tela Contas ou à mão pela pessoa.
//
// O valor só sai daqui para o ambiente do processo da sessão daquela conta (`ANTHROPIC_API_KEY`, em contas/ambiente.ts).
// Nunca vai para log, mensagem de erro, resposta da API, evento, `acoes.log`, linha de terminal, navegador nem outra
// máquina: a API só diz se a chave está configurada, e nem os últimos caracteres aparecem. Todo erro deste arquivo é
// escrito sem o valor, e quem mexe com ele passa o texto por `esconderChave`.

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ID_DE_CONTA_API, recusaDaChave } from '../../compartilhado/contaApi.ts';
import { codigo, lerGuardado, meuUid, pastaDeChaves, recusaDaPasta, type Guardado } from './guardado.ts';

const O_QUE = { de: 'da chave', um: 'uma chave' };

export class ErroDaChave extends Error {}

const nomeDoArquivo = (id: string): string | null => (ID_DE_CONTA_API.test(id) ? `${id}.chave` : null);

/** O caminho do arquivo da chave da conta (exista ou não); null sem pasta de chaves ou com id que não é de conta API. */
export function arquivoDaChave(id: string, base: NodeJS.ProcessEnv): string | null {
  const pasta = pastaDeChaves(base);
  const nome = nomeDoArquivo(id);
  return pasta && nome ? path.join(pasta, nome) : null;
}

/** O que se pode dizer da chave sem o valor: se o arquivo existe e passa nas conferências. O conteúdo não é lido. */
export function estadoDaChave(id: string, base: NodeJS.ProcessEnv): { configurada: boolean; motivo: string | null } {
  const nome = nomeDoArquivo(id);
  if (!nome) return { configurada: false, motivo: null };
  const pasta = pastaDeChaves(base);
  if (!pasta) return { configurada: false, motivo: 'a pasta de chaves está desligada (QUADRO_CHAVES=0)' };
  const r = lerGuardado(pasta, nome, O_QUE, { semValor: true });
  if (r.estado === 'ok') return { configurada: true, motivo: null };
  return { configurada: false, motivo: r.estado === 'recusado' ? r.motivo : null };
}

/** A leitura de verdade, com o valor: só `ambienteDaConta` (contas/ambiente.ts) chama, para o ambiente da sessão. */
export function lerChave(id: string, base: NodeJS.ProcessEnv): Guardado {
  const nome = nomeDoArquivo(id);
  if (!nome) return { estado: 'nenhum' };
  const r = lerGuardado(pastaDeChaves(base), nome, O_QUE);
  const forma = r.estado === 'ok' ? recusaDaChave(r.valor) : null;
  if (r.estado === 'ok' && forma) return { estado: 'recusado', arquivo: r.arquivo, motivo: `o conteúdo do arquivo não parece uma chave da API (${forma})` };
  return r;
}

/** Garante a pasta de chaves (`0700`, do usuário, sem link). Cria se falta; a que existe fora das regras é recusada, não consertada. */
function garantirPasta(pasta: string): void {
  let motivo = recusaDaPasta(pasta);
  if (motivo === 'ausente') {
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    motivo = recusaDaPasta(pasta);
  }
  if (motivo) throw new ErroDaChave(motivo === 'ausente' ? 'não consegui criar a pasta de chaves' : motivo);
}

/**
 * Grava a chave da conta: um temporário `0600` de criação exclusiva na pasta de chaves, que entra no lugar com
 * `rename` (a chave antiga, se havia, sai inteira; um link no lugar é trocado, nunca seguido). Erro sem o valor.
 */
export function gravarChave(id: string, valor: string, base: NodeJS.ProcessEnv): void {
  const arquivo = arquivoDaChave(id, base);
  if (!arquivo) throw new ErroDaChave(ID_DE_CONTA_API.test(id) ? 'a pasta de chaves está desligada (QUADRO_CHAVES=0) ou sem HOME: não há onde guardar a chave' : 'esta conta não é uma conta API');
  const forma = recusaDaChave(valor);
  if (forma) throw new ErroDaChave(forma);
  try {
    garantirPasta(path.dirname(arquivo));
    const tmp = `${arquivo}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    const fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0), 0o600);
    try {
      fs.writeSync(fd, `${valor}\n`);
      fs.fchmodSync(fd, 0o600);
      fs.fsyncSync(fd);
    } catch (e) {
      fs.closeSync(fd);
      fs.rmSync(tmp, { force: true });
      throw e;
    }
    fs.closeSync(fd);
    try {
      fs.renameSync(tmp, arquivo);
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      throw e;
    }
  } catch (e) {
    if (e instanceof ErroDaChave) throw e;
    // Só o código do erro: a mensagem do sistema traz o caminho, nunca o valor, mas nem ela é repassada.
    throw new ErroDaChave(`não consegui gravar o arquivo da chave (${codigo(e) ?? 'erro'})`);
  }
}

/** Apaga o arquivo da chave da conta (o próprio arquivo ou o link, nunca o alvo de um link). true: havia o que apagar. */
export function apagarChave(id: string, base: NodeJS.ProcessEnv): boolean {
  const arquivo = arquivoDaChave(id, base);
  if (!arquivo) return false;
  const motivo = recusaDaPasta(path.dirname(arquivo));
  if (motivo === 'ausente') return false;
  if (motivo) throw new ErroDaChave(motivo);
  try {
    const st = fs.lstatSync(arquivo);
    const uid = meuUid();
    if (st.isDirectory()) throw new ErroDaChave('o arquivo da chave é uma pasta: não apaguei');
    if (uid !== null && st.uid !== uid) throw new ErroDaChave('o arquivo da chave não é do usuário do Quadro: não apaguei');
    fs.unlinkSync(arquivo);
    return true;
  } catch (e) {
    if (e instanceof ErroDaChave) throw e;
    if (codigo(e) === 'ENOENT') return false;
    throw new ErroDaChave(`não consegui apagar o arquivo da chave (${codigo(e) ?? 'erro'})`);
  }
}

/** Tira de um texto o valor de uma chave. Defesa a mais: nada do Quadro escreve a chave, mas um erro que viesse com ela não passa. */
export function esconderChave(texto: string, valor: string | null | undefined): string {
  return valor ? texto.replaceAll(valor, '[chave]') : texto;
}
