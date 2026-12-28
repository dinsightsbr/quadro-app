// A ligação com outra máquina: o processo do túnel (com um ssh de mentira: nenhum teste roda ssh) e as
// chamadas entre servidores.

import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import { afterEach, expect, test } from 'vitest';
import { chamarPar, ligacaoPorSoquete } from './par.ts';
import path from 'node:path';
import { pastaTemp } from '../../testes/apoio.ts';
import { gravarCofre } from './cofre.ts';
import { criarGerenteDeMaquinas } from './gerente.ts';
import { ligacaoPorTunel, matarTuneisVivos } from './tunel.ts';

const servidores: http.Server[] = [];
const pastas: string[] = [];
afterEach(async () => {
  for (const s of servidores.splice(0)) {
    s.closeAllConnections();
    await new Promise((ok) => s.close(ok));
  }
  for (const p of pastas.splice(0)) await fs.rm(p, { recursive: true, force: true });
});

/** O caminho de um soquete Unix é curto: as pastas destes testes ficam em /tmp. */
async function pastaCurta(): Promise<string> {
  const p = await fs.mkdtemp('/tmp/q-');
  pastas.push(p);
  return p;
}

async function subir(tratar: http.RequestListener, soquete: string): Promise<string> {
  const s = http.createServer(tratar);
  servidores.push(s);
  await new Promise<void>((ok) => s.listen(soquete, ok));
  return soquete;
}
const responder: http.RequestListener = (_q, r) => r.end('{}');

/** O soquete daqui, como o ssh de verdade o lê do `-L`. */
const soqueteDoL = (args: string[]): string => args[args.indexOf('-L') + 1]!.split(':')[0]!;

/** Um `spawn` de mentira. `aoAbrir` faz o papel do ssh; com `morre`, o processo sai logo, como com a máquina desligada. */
function sshFalso(o: { aoAbrir?: (soquete: string) => unknown; morre?: boolean } = {}) {
  const chamadas: { cmd: string; args: string[]; opcoes: unknown; mortes: number }[] = [];
  const spawn = (cmd: string, args: string[], opcoes: unknown) => {
    const chamada = { cmd, args, opcoes, mortes: 0 };
    chamadas.push(chamada);
    const filho = Object.assign(new EventEmitter(), {
      kill: () => {
        chamada.mortes += 1;
        setImmediate(() => filho.emit('exit', null));
        return true;
      },
    });
    if (o.morre) setImmediate(() => filho.emit('exit', 255));
    void o.aoAbrir?.(soqueteDoL(args));
    return filho;
  };
  return { spawn, chamadas };
}

test('o túnel abre sob demanda num soquete daqui, sem shell nem porta, é reaproveitado e só mata o processo que abriu', async () => {
  const pastaDados = path.join(await pastaCurta(), 'dados');
  const ssh = sshFalso({ aoAbrir: (soquete) => subir(responder, soquete) });
  const l = ligacaoPorTunel({ ssh: 'ssh-falso', host: 'servidor-casa', soqueteRemoto: '/tmp/q-x/quadro.sock', pastaDados, spawn: ssh.spawn });
  expect(ssh.chamadas).toHaveLength(0);
  const [a, b] = await Promise.all([l.soquete(), l.soquete()]);
  expect(path.dirname(a)).toBe(path.join(pastaDados, 'tuneis'));
  expect((await fs.stat(path.dirname(a))).mode & 0o777).toBe(0o700);
  expect(b).toBe(a);
  expect(await l.soquete()).toBe(a);
  expect(ssh.chamadas).toHaveLength(1);
  expect(ssh.chamadas[0]).toMatchObject({ cmd: 'ssh-falso', opcoes: { shell: false, stdio: 'ignore' } });
  expect(ssh.chamadas[0]!.args.slice(0, 3)).toEqual(['-N', '-L', `${a}:/tmp/q-x/quadro.sock`]);
  expect(ssh.chamadas[0]!.args.slice(-2)).toEqual(['--', 'servidor-casa']);
  expect(ssh.chamadas[0]!.args.join(' ')).not.toMatch(/127\.0\.0\.1|localhost/);
  await l.parar();
  expect(ssh.chamadas[0]!.mortes).toBe(1);
  await l.parar();
  expect(ssh.chamadas[0]!.mortes).toBe(1);
  // O arquivo sai quando o túnel cai.
  await expect.poll(() => fs.readdir(path.dirname(a))).toEqual([]);
});

test('caminho longo demais, ou com espaço: o soquete nasce numa pasta temporária 0700, que sai com o túnel', async () => {
  for (const pastaDados of [path.join(await pastaCurta(), 'x'.repeat(100)), path.join(await pastaCurta(), 'Application Support')]) {
    const ssh = sshFalso({ aoAbrir: (soquete) => subir(responder, soquete) });
    const l = ligacaoPorTunel({ ssh: 'ssh-falso', host: 'servidor', soqueteRemoto: '/tmp/q-x/quadro.sock', pastaDados, spawn: ssh.spawn });
    const soquete = await l.soquete();
    const pasta = path.dirname(soquete);
    expect(soquete.startsWith(pastaDados)).toBe(false);
    expect(Buffer.byteLength(soquete)).toBeLessThanOrEqual(100);
    expect(path.basename(pasta)).toMatch(/^q-tunel-/);
    expect((await fs.stat(pasta)).mode & 0o777).toBe(0o700);
    await l.parar();
    await expect.poll(() => fs.stat(pasta).catch(() => null)).toBeNull();
  }
});

test('só vale o soquete que é soquete e é deste usuário: arquivo comum ou link no lugar dele não recebe nada', async () => {
  const pasta = await pastaCurta();
  const alheio = await subir(responder, path.join(pasta, 'outro.sock'));
  for (const por of [(s: string) => fs.writeFile(s, 'x'), (s: string) => fs.symlink(alheio, s)]) {
    const ssh = sshFalso({ aoAbrir: por });
    const l = ligacaoPorTunel({ ssh: 'ssh-falso', host: 'servidor', soqueteRemoto: '/tmp/q-x/quadro.sock', pastaDados: pasta, spawn: ssh.spawn, prazoMs: 300 });
    await expect(l.soquete()).rejects.toThrow(/fora do ar/);
    expect(ssh.chamadas[0]!.mortes).toBe(1);
    await l.parar();
  }
});

test('pasta dos túneis aberta a outros é fechada; sobra de partida anterior sai, e o que ainda atende fica', async () => {
  const pastaDados = await pastaCurta();
  const tuneis = path.join(pastaDados, 'tuneis');
  await fs.mkdir(tuneis, { mode: 0o755 });
  await fs.chmod(tuneis, 0o755);
  const vivo = await subir(responder, path.join(tuneis, `${'b'.repeat(16)}.sock`));
  // Um soquete sem ninguém atrás: o servidor fecha, e o arquivo volta por um link duro, como depois de um SIGKILL.
  const sobra = path.join(tuneis, `${'a'.repeat(16)}.sock`);
  const morto = net.createServer();
  await new Promise<void>((ok) => morto.listen(path.join(pastaDados, 'm.sock'), ok));
  await fs.link(path.join(pastaDados, 'm.sock'), sobra);
  await new Promise((ok) => morto.close(ok));
  expect((await fs.lstat(sobra)).isSocket()).toBe(true);

  const ssh = sshFalso({ aoAbrir: (soquete) => subir(responder, soquete) });
  const l = ligacaoPorTunel({ ssh: 'ssh-falso', host: 'servidor', soqueteRemoto: '/tmp/q-x/quadro.sock', pastaDados, spawn: ssh.spawn });
  const meu = await l.soquete();
  expect((await fs.stat(tuneis)).mode & 0o777).toBe(0o700);
  expect((await fs.readdir(tuneis)).sort()).toEqual([path.basename(meu), path.basename(vivo)].sort());
  await l.parar();
});

test('o soquete que sumiu (limpeza da pasta temporária) derruba aquele túnel e abre outro', async () => {
  const ssh = sshFalso({ aoAbrir: (soquete) => subir(responder, soquete) });
  const l = ligacaoPorTunel({ ssh: 'ssh-falso', host: 'servidor', soqueteRemoto: '/tmp/q-x/quadro.sock', pastaDados: await pastaCurta(), spawn: ssh.spawn });
  const primeiro = await l.soquete();
  await fs.rm(primeiro);
  const segundo = await l.soquete();
  expect(segundo).not.toBe(primeiro);
  expect(ssh.chamadas.map((c) => c.mortes)).toEqual([1, 0]);
  await l.parar();
});

test('túnel que não abre deixa a máquina fora do ar e só tenta de novo depois da espera, que cresce', async () => {
  let t = 0;
  const ssh = sshFalso({ morre: true });
  const l = ligacaoPorTunel({ ssh: 'ssh-falso', host: 'servidor', soqueteRemoto: '/tmp/q-x/quadro.sock', pastaDados: await pastaCurta(), spawn: ssh.spawn, agora: () => t, esperaInicialMs: 2000 });
  await expect(l.soquete()).rejects.toThrow(/fora do ar/);
  expect(ssh.chamadas).toHaveLength(1);
  await expect(l.soquete()).rejects.toThrow(/fora do ar/);
  expect(ssh.chamadas).toHaveLength(1);
  t = 2000;
  await expect(l.soquete()).rejects.toThrow(/fora do ar/);
  expect(ssh.chamadas).toHaveLength(2);
  t = 5000;
  await expect(l.soquete()).rejects.toThrow(/fora do ar/);
  expect(ssh.chamadas).toHaveLength(2);
  t = 6000;
  await expect(l.soquete()).rejects.toThrow(/fora do ar/);
  expect(ssh.chamadas).toHaveLength(3);
});

test('host inválido nunca chega ao spawn', async () => {
  const ssh = sshFalso();
  const l = ligacaoPorTunel({ ssh: 'ssh-falso', host: '-oProxyCommand=x', soqueteRemoto: '/tmp/q-x/quadro.sock', pastaDados: await pastaCurta(), spawn: ssh.spawn });
  await expect(l.soquete()).rejects.toThrow(/host/i);
  expect(ssh.chamadas).toHaveLength(0);
});

test('chamarPar manda o token, nunca lança e respeita o prazo', async () => {
  const vistos: http.IncomingHttpHeaders[] = [];
  const soquete = await subir((req, res) => {
    vistos.push(req.headers);
    if (req.url === '/par/lento') return void setTimeout(() => res.end('{}'), 2000);
    if (req.url === '/par/nega') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return void res.end(JSON.stringify({ erro: 'token recusado' }));
    }
    let corpo = '';
    req.on('data', (p) => (corpo += p));
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ eco: corpo ? JSON.parse(corpo) : null }));
    });
  }, path.join(await pastaCurta(), 's.sock'));
  const l = ligacaoPorSoquete(soquete);
  expect(await chamarPar(l, 'tok', { metodo: 'POST', caminho: '/par/x', corpo: { a: 1 } })).toEqual({ ok: true, status: 200, dados: { eco: { a: 1 } } });
  expect(vistos[0]).toMatchObject({ authorization: 'Bearer tok', 'content-type': 'application/json' });
  expect(vistos[0]!.origin).toBeUndefined();
  expect(await chamarPar(l, null, { caminho: '/par/x' })).toMatchObject({ ok: true });
  expect(vistos[1]!.authorization).toBeUndefined();
  expect(await chamarPar(l, 'tok', { caminho: '/par/nega' })).toEqual({ ok: false, status: 401, motivo: 'token recusado' });
  const antes = Date.now();
  expect(await chamarPar(l, 'tok', { caminho: '/par/lento', prazoMs: 150 })).toMatchObject({ ok: false, status: null });
  expect(Date.now() - antes).toBeLessThan(1500);
  expect(await chamarPar(ligacaoPorSoquete(path.join(await pastaCurta(), 'ninguem.sock')), 'tok', { caminho: '/par/x' })).toMatchObject({ ok: false, status: null, motivo: expect.stringMatching(/fora do ar/) });
});

test('parar mata também o ssh que ainda está abrindo, e depois de parada a ligação não abre mais', async () => {
  const ssh = sshFalso(); // nunca abre o soquete
  const l = ligacaoPorTunel({ ssh: 'ssh-falso', host: 'servidor', soqueteRemoto: '/tmp/q-x/quadro.sock', pastaDados: await pastaCurta(), spawn: ssh.spawn, prazoMs: 5000 });
  const abrindo = l.soquete();
  const rejeitada = expect(abrindo).rejects.toThrow(/parada|fora do ar/);
  await new Promise((ok) => setTimeout(ok, 150));
  expect(ssh.chamadas).toHaveLength(1);
  const antes = Date.now();
  await l.parar();
  await rejeitada;
  expect(Date.now() - antes).toBeLessThan(2000);
  expect(ssh.chamadas[0]!.mortes).toBe(1);
  await expect(l.soquete()).rejects.toThrow(/parada/);
  expect(ssh.chamadas).toHaveLength(1);
});

test('os túneis vivos são mortos quando o processo sai (matarTuneisVivos)', async () => {
  const ssh = sshFalso({ aoAbrir: (soquete) => subir(responder, soquete) });
  const l = ligacaoPorTunel({ ssh: 'ssh-falso', host: 'servidor', soqueteRemoto: '/tmp/q-x/quadro.sock', pastaDados: await pastaCurta(), spawn: ssh.spawn });
  const soquete = await l.soquete();
  expect(ssh.chamadas[0]!.mortes).toBe(0);
  matarTuneisVivos();
  expect(ssh.chamadas[0]!.mortes).toBe(1);
  // O processo está saindo: o arquivo sai na hora, sem esperar o ssh.
  await expect(fs.lstat(soquete)).rejects.toMatchObject({ code: 'ENOENT' });
  await l.parar();
});

test('gerente parado não abre ligação: chamar, atualizar, acesso e quadros ficam quietos', async () => {
  const dir = await pastaTemp();
  const arquivo = path.join(dir, 'maquinas.json');
  await gravarCofre(arquivo, { maquinas: [{ id: 'servidor', nome: 'Servidor', host: 'servidor', soquete: '/tmp/q-x/quadro.sock', token: 'tok-de-teste' }], pares: [] });
  let abertas = 0;
  const g = await criarGerenteDeMaquinas({
    arquivo,
    nome: 'Notebook',
    soquete: null,
    simular: false,
    agora: Date.now,
    aoMudar: () => {},
    ligar: () => {
      abertas += 1;
      return { soquete: async () => '/tmp/q-x/ninguem.sock', parar: async () => {} };
    },
  });
  await g.parar();
  expect(await g.chamar('servidor', { caminho: '/par/api/quadro' })).toMatchObject({ ok: false });
  await g.atualizar();
  expect(await g.acesso('servidor')).toHaveProperty('erro');
  g.quadros('headless=1');
  await new Promise((ok) => setTimeout(ok, 50));
  expect(abertas).toBe(0);
});
