// O túnel que liga este servidor ao de outra máquina: `ssh -N -L`, sem shell, de um soquete Unix daqui para o de lá. Nada
// de porta em 127.0.0.1: qualquer usuário desta máquina leria o número no `ps`, abriria a porta antes do ssh e receberia o
// token do par. O soquete daqui fica numa pasta 0700, onde só este usuário cria arquivo.

import { spawn as spawnDoNode } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { respondem, soqueteDesteUsuario } from '../soquete.ts';
import type { Ligacao } from './par.ts';

/**
 * Só o nome simples de um `Host` do `~/.ssh/config` (usuário, porta e chave ficam lá). Não pode começar
 * com `-` nem ter espaço, `@`, `:`, `/` ou quebra de linha: nada que o ssh possa ler como opção ou comando.
 */
export function hostValido(host: string): boolean {
  return typeof host === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(host);
}

/**
 * Caminho absoluto de um soquete Unix, das duas pontas do `-L`. Só `[A-Za-z0-9._/-]`, até 200 caracteres,
 * sem `..`, sem `//`, sem `/` no fim e sem começar por `-` (nada que o ssh leia como opção, nem que quebre
 * o formato `caminho:caminho` do `-L`).
 */
export function soqueteValido(soquete: string): boolean {
  if (typeof soquete !== 'string' || soquete.length > 200) return false;
  if (!/^\/[A-Za-z0-9._/-]+$/.test(soquete)) return false;
  if (soquete.includes('//') || soquete.endsWith('/')) return false;
  return !soquete.split('/').includes('..');
}

/**
 * Argumentos do `ssh`, para `spawn(cfg.bin.ssh, args)` sem shell. `BatchMode` impede o ssh de pedir senha
 * (sem chave carregada, a máquina fica "fora do ar"), e `ExitOnForwardFailure` faz o processo sair se o
 * soquete daqui não abrir, em vez de ficar ligado sem túnel. `StreamLocalBindMask` faz o soquete nascer 0600, diga o que
 * disser o ~/.ssh/config.
 */
export function argumentosDoTunel(t: { host: string; soqueteLocal: string; soqueteRemoto: string }): string[] {
  if (!hostValido(t.host)) throw new Error('Nome de host SSH inválido: use o nome de um Host do ~/.ssh/config.');
  if (!soqueteValido(t.soqueteLocal) || !soqueteValido(t.soqueteRemoto)) throw new Error('Caminho de soquete inválido para o túnel.');
  return [
    '-N',
    '-L',
    `${t.soqueteLocal}:${t.soqueteRemoto}`,
    '-o',
    'ExitOnForwardFailure=yes',
    '-o',
    'StreamLocalBindMask=0177',
    '-o',
    'BatchMode=yes',
    '-o',
    'ServerAliveInterval=30',
    '-o',
    'ServerAliveCountMax=3',
    // Máquina desligada vira "fora do ar" em 10 s, em vez de prender o ssh por mais de um minuto.
    '-o',
    'ConnectTimeout=10',
    // O túnel nunca entra na conexão mestre da pessoa nem vira a mestre: matar este processo fecha o soquete daqui e não
    // derruba as sessões SSH dela, mesmo com `ControlMaster auto` no ~/.ssh/config.
    '-o',
    'ControlMaster=no',
    '-o',
    'ControlPath=none',
    '--',
    t.host,
  ];
}

type Filho = { kill(): boolean; once(evento: 'exit' | 'error', fn: () => void): unknown };
type Spawn = (cmd: string, args: string[], opcoes: { stdio: 'ignore'; shell: false }) => Filho;

export type DepsTunel = {
  /** Binário do ssh (`cfg.bin.ssh`). */
  ssh: string;
  host: string;
  soqueteRemoto: string;
  /** Pasta de dados deste Quadro: o soquete daqui nasce em `tuneis/`, dentro dela. */
  pastaDados: string;
  spawn?: Spawn;
  agora?: () => number;
  /** Quanto esperar o soquete daqui abrir antes de desistir desta tentativa. */
  prazoMs?: number;
  /** Espera antes da segunda tentativa; dobra a cada falha, até um minuto. */
  esperaInicialMs?: number;
};

/** Todos os `ssh` de túnel vivos deste processo: se o servidor sai sem passar por `parar`, eles e os soquetes saem junto. */
const vivos = new Map<Filho, () => void>();
let ganchoDeSaida = false;
export function matarTuneisVivos(): void {
  for (const [p, limpar] of vivos) {
    p.kill();
    limpar();
  }
  vivos.clear();
}
function registrarFilho(p: Filho, limpar: () => void): void {
  vivos.set(p, limpar);
  if (!ganchoDeSaida) {
    ganchoDeSaida = true;
    process.once('exit', matarTuneisVivos);
  }
  const sair = () => {
    vivos.delete(p);
    limpar();
  };
  p.once('exit', sair);
  p.once('error', sair);
}

/** O endereço de um soquete Unix cabe em 104 bytes no macOS e 108 no Linux, com o zero do fim. */
const MAX_BYTES_DO_CAMINHO = 100;
const cabe = (soquete: string): boolean => Buffer.byteLength(soquete) <= MAX_BYTES_DO_CAMINHO && soqueteValido(soquete);
const NOME_DO_SOQUETE = /^[0-9a-f]{16}\.sock$/;
/** Os soquetes daqui abertos ou abrindo neste processo: a limpeza das sobras não mexe neles. */
const emUso = new Set<string>();

/** Apaga o que uma partida anterior deixou na pasta: soquete com o nome dos daqui e que ninguém atende. */
async function apagarSobras(pasta: string): Promise<void> {
  for (const nome of await fs.readdir(pasta)) {
    const soquete = path.join(pasta, nome);
    if (NOME_DO_SOQUETE.test(nome) && !emUso.has(soquete) && !(await respondem(soquete))) await fs.rm(soquete, { force: true });
  }
}

/**
 * Um caminho novo para o soquete daqui, numa pasta 0700 deste usuário: `tuneis/` na pasta de dados ou, se o caminho é
 * longo demais ou tem o que o `-L` não aceita (o espaço de "Application Support"), uma pasta temporária só dele. O nome é
 * sorteado: uma sobra, ou outra ligação com a mesma máquina, não disputa o arquivo.
 */
async function reservarSoquete(pastaDados: string): Promise<{ soquete: string; limpar: () => void }> {
  const nome = `${randomBytes(8).toString('hex')}.sock`;
  const pasta = path.join(pastaDados, 'tuneis');
  if (cabe(path.join(pasta, nome))) {
    await fs.mkdir(pasta, { recursive: true, mode: 0o700 });
    const info = await fs.lstat(pasta);
    if (info.isDirectory() && info.uid === process.getuid?.()) {
      if ((info.mode & 0o077) !== 0) await fs.chmod(pasta, 0o700);
      const soquete = path.join(pasta, nome);
      emUso.add(soquete);
      await apagarSobras(pasta);
      return {
        soquete,
        limpar: () => {
          emUso.delete(soquete);
          rmSync(soquete, { force: true });
        },
      };
    }
  }
  const base = [os.tmpdir(), '/tmp'].find((b) => cabe(path.join(b, 'q-tunel-XXXXXX', nome)));
  if (!base) throw new Error('fora do ar: não achei uma pasta com caminho curto para o soquete do túnel');
  const temporaria = await fs.mkdtemp(path.join(base, 'q-tunel-'));
  return { soquete: path.join(temporaria, nome), limpar: () => rmSync(temporaria, { recursive: true, force: true }) };
}

function atende(soquete: string): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect(soquete);
    const fim = (sim: boolean) => {
      s.destroy();
      resolve(sim);
    };
    s.setTimeout(500, () => fim(false));
    s.once('connect', () => fim(true));
    s.once('error', () => fim(false));
  });
}

/**
 * A ligação de verdade: um `ssh -N -L` aberto sob demanda num soquete daqui, sem shell. Se o túnel não abre (máquina
 * desligada, chave não carregada), a ligação fica "fora do ar" e só tenta de novo depois de uma espera que cresce. `parar`
 * mata só o processo que esta ligação abriu.
 */
export function ligacaoPorTunel(d: DepsTunel): Ligacao {
  const agora = d.agora ?? Date.now;
  const spawn: Spawn = d.spawn ?? ((cmd, args, opcoes) => spawnDoNode(cmd, args, opcoes));
  let aberto: { filho: Filho; soquete: string } | null = null;
  let abrindo: Promise<string> | null = null;
  let falhas = 0;
  let proximaTentativa = 0;
  let parada = false;
  /** O processo que ainda está abrindo (ainda não virou `aberto`). */
  let emAbertura: Filho | null = null;

  async function abrir(): Promise<string> {
    const falta = proximaTentativa - agora();
    if (falta > 0) throw new Error(`fora do ar: o túnel SSH não abriu (nova tentativa em ${Math.ceil(falta / 1000)} s)`);
    if (!hostValido(d.host)) throw new Error('Nome de host SSH inválido: use o nome de um Host do ~/.ssh/config.');
    const { soquete, limpar } = await reservarSoquete(d.pastaDados);
    let p: Filho;
    try {
      const args = argumentosDoTunel({ host: d.host, soqueteLocal: soquete, soqueteRemoto: d.soqueteRemoto });
      if (parada) throw new Error('ligação parada');
      p = spawn(d.ssh, args, { stdio: 'ignore', shell: false });
    } catch (e) {
      limpar();
      throw e;
    }
    registrarFilho(p, limpar);
    emAbertura = p;
    let saiu = false;
    const aoSair = () => {
      saiu = true;
      if (aberto?.filho === p) aberto = null;
    };
    p.once('exit', aoSair);
    p.once('error', aoSair);
    const limite = Date.now() + (d.prazoMs ?? 12_000);
    while (!saiu && !parada && Date.now() < limite) {
      if ((await soqueteDesteUsuario(soquete)) && (await atende(soquete))) {
        if (parada || saiu) break;
        emAbertura = null;
        falhas = 0;
        aberto = { filho: p, soquete };
        return soquete;
      }
      await new Promise((ok) => setTimeout(ok, 100));
    }
    emAbertura = null;
    if (!saiu) p.kill();
    if (parada) throw new Error('ligação parada');
    falhas += 1;
    proximaTentativa = agora() + Math.min(60_000, (d.esperaInicialMs ?? 2000) * 2 ** (falhas - 1));
    throw new Error('fora do ar: o túnel SSH não abriu');
  }

  async function abertoOuNovo(): Promise<string> {
    if (aberto) {
      const { filho, soquete } = aberto;
      if (await soqueteDesteUsuario(soquete)) return soquete;
      // O arquivo saiu (uma limpeza da pasta temporária) ou não é mais o que o ssh abriu: este túnel não serve.
      if (aberto?.filho === filho) aberto = null;
      filho.kill();
    }
    return abrir();
  }

  return {
    soquete() {
      if (parada) return Promise.reject(new Error('ligação parada'));
      abrindo ??= abertoOuNovo().finally(() => {
        abrindo = null;
      });
      return abrindo;
    },
    async parar() {
      parada = true;
      const ps = [aberto?.filho, emAbertura];
      aberto = null;
      emAbertura = null;
      for (const p of ps) p?.kill();
    },
  };
}
