// Ensaio do túnel com um `ssh` e um `sshd` de verdade, entre dois Quadros nesta máquina: parear, ler o quadro e os eventos da
// outra, conferir que não há porta local, derrubar o ssh e ver o Quadro religar sozinho. É do CI (Linux), porque o `sshd` só
// encaminha soquete Unix quando roda como root: `sudo` sem senha é preciso. Não faz parte de `npm test`.
//
//   node testes/ensaio-tunel.mjs

import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const RAIZ = path.resolve(import.meta.dirname, '..');
const T = fs.mkdtempSync(path.join('/tmp', 'q-ensaio-'));
const PORTA_SSH = 22922;
const PORTAS = { servidor: 4471, notebook: 4472 };
const NOMES = ['servidor', 'notebook'];
const abertos = [];
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const dizer = (texto) => console.log(`ok  ${texto}`);

const ambiente = (nome) => ({
  PATH: process.env.PATH,
  HOME: path.join(T, nome),
  TERM: 'dumb',
  QUADRO_PORTA: String(PORTAS[nome]),
  QUADRO_DADOS: path.join(T, nome, 'dados'),
  QUADRO_SOQUETE: path.join(T, nome, 'q.sock'),
  QUADRO_MAQUINA: nome,
  QUADRO_ISESSIONS: '0',
  QUADRO_CLAUDE: '/bin/false',
  QUADRO_GH: '/bin/false',
  QUADRO_SSH: path.join(T, 'ssh.sh'),
});

function prepararSsh() {
  const gerar = (nome) => execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', path.join(T, nome)]);
  gerar('hospedeiro');
  gerar('chave');
  fs.copyFileSync(path.join(T, 'chave.pub'), path.join(T, 'autorizadas'));
  fs.writeFileSync(
    path.join(T, 'sshd.conf'),
    [`Port ${PORTA_SSH}`, 'ListenAddress 127.0.0.1', `HostKey ${T}/hospedeiro`, `AuthorizedKeysFile ${T}/autorizadas`, `PidFile ${T}/sshd.pid`, 'UsePAM yes', 'PasswordAuthentication no', 'KbdInteractiveAuthentication no', 'StrictModes no', 'AllowTcpForwarding local', 'AllowStreamLocalForwarding local', ''].join('\n'),
  );
  fs.writeFileSync(
    path.join(T, 'ssh.conf'),
    ['Host servidor', '  HostName 127.0.0.1', `  Port ${PORTA_SSH}`, `  User ${os.userInfo().username}`, `  IdentityFile ${T}/chave`, '  IdentitiesOnly yes', `  UserKnownHostsFile ${T}/conhecidos`, '  StrictHostKeyChecking accept-new', ''].join('\n'),
  );
  fs.writeFileSync(path.join(T, 'ssh.sh'), `#!/bin/sh\nexec ssh -F ${T}/ssh.conf "$@"\n`, { mode: 0o700 });
  execFileSync('sudo', ['-n', 'mkdir', '-p', '/run/sshd']);
  // Sem `-D`, ele vai para o fundo e só volta quando já escuta.
  execFileSync('sudo', ['-n', '/usr/sbin/sshd', '-f', path.join(T, 'sshd.conf'), '-E', path.join(T, 'sshd.log')]);
}

async function subir(nome) {
  fs.mkdirSync(path.join(T, nome), { mode: 0o700 });
  const p = spawn(process.execPath, ['servidor/main.ts'], { cwd: RAIZ, env: ambiente(nome), stdio: ['ignore', 'pipe', 'pipe'] });
  abertos.push(p);
  let saida = '';
  for (const fluxo of [p.stdout, p.stderr]) fluxo.on('data', (d) => (saida += d));
  for (let i = 0; i < 100 && !saida.includes('npm run entrar'); i++) await espera(100);
  assert.match(saida, /http:\/\/127\.0\.0\.1:/, `o Quadro "${nome}" não subiu: ${saida}`);
}

function achar(pasta, nome) {
  for (const e of fs.readdirSync(pasta, { withFileTypes: true })) {
    const c = path.join(pasta, e.name);
    if (e.isDirectory()) {
      const dentro = achar(c, nome);
      if (dentro) return dentro;
    } else if (nome.test(e.name)) return c;
  }
  return null;
}

/** Um pedido ao "notebook", com o token local dele. Nos eventos, volta com o primeiro pedaço. */
function pedir(metodo, caminho, corpo) {
  const token = fs.readFileSync(achar(path.join(T, 'notebook', 'dados'), /^token/), 'utf8').trim();
  const texto = corpo ? JSON.stringify(corpo) : null;
  return new Promise((ok, falha) => {
    const headers = { Authorization: `Bearer ${token}`, ...(texto ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(texto) } : {}) };
    const q = http.request({ host: '127.0.0.1', port: PORTAS.notebook, method: metodo, path: caminho, headers }, (r) => {
      const tipo = String(r.headers['content-type']);
      let t = '';
      r.on('data', (d) => {
        t += d;
        if (tipo.startsWith('text/event-stream')) {
          ok({ status: r.statusCode, tipo, texto: t });
          r.destroy();
        }
      });
      r.on('end', () => ok({ status: r.statusCode, tipo, texto: t }));
    });
    q.once('error', falha);
    q.end(texto);
  });
}

/** O `ssh` do túnel, pela linha que qualquer usuário vê no `ps`. */
const tuneis = () =>
  execFileSync('ps', ['-axww', '-o', 'pid=,args='])
    .toString()
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.includes(`-F ${T}/ssh.conf`));

try {
  prepararSsh();
  for (const nome of NOMES) await subir(nome);

  const { stdout } = await promisify(execFile)(process.execPath, ['scripts/parear.ts'], { cwd: RAIZ, env: ambiente('servidor') });
  const codigo = /\b\d{4}-\d{4}\b/.exec(stdout)[0];
  const par = await pedir('POST', '/api/maquinas', { host: 'servidor', soquete: ambiente('servidor').QUADRO_SOQUETE, codigo });
  assert.equal(JSON.parse(par.texto).ok, true, par.texto);
  dizer('pareou por ssh, com o código de `npm run parear`');

  const quadro = await pedir('GET', '/api/m/servidor/quadro');
  assert.equal(quadro.status, 200, quadro.texto);
  assert.match(quadro.tipo, /^application\/json/);
  const eventos = await pedir('GET', '/api/m/servidor/eventos');
  assert.equal(eventos.status, 200, eventos.texto);
  dizer('o quadro e os eventos da outra máquina chegam pelo túnel');

  const [linha, ...outros] = tuneis();
  assert.ok(linha && outros.length === 0, `esperava um túnel só: ${[linha, ...outros].join(' | ')}`);
  const soquete = / -L (\/\S+?):\//.exec(linha)?.[1];
  assert.ok(soquete, `o -L não é de soquete a soquete: ${linha}`);
  const info = fs.lstatSync(soquete);
  assert.ok(info.isSocket());
  assert.equal(info.mode & 0o077, 0, 'o soquete daqui está aberto a outros usuários');
  assert.equal(fs.lstatSync(path.dirname(soquete)).mode & 0o077, 0, 'a pasta do soquete está aberta a outros usuários');
  const pid = Number(linha.split(' ')[0]);
  let escuta = '';
  try {
    escuta = execFileSync('lsof', ['-nP', '-a', '-p', String(pid), '-iTCP', '-sTCP:LISTEN']).toString();
  } catch {
    // `lsof` sai com 1 quando não acha nada
  }
  assert.equal(escuta, '', 'o ssh abriu uma porta TCP');
  dizer('o túnel é um soquete 0600 numa pasta 0700, sem porta local');

  process.kill(pid);
  for (let i = 0; i < 50 && fs.existsSync(soquete); i++) await espera(100);
  assert.equal(fs.existsSync(soquete), false, 'o soquete ficou para trás');
  let voltou = false;
  for (let i = 0; i < 30 && !voltou; i++) {
    voltou = (await pedir('GET', '/api/m/servidor/saude')).status === 200;
    if (!voltou) await espera(1000);
  }
  assert.ok(voltou, 'o túnel não voltou');
  assert.notEqual(/ -L (\/\S+?):\//.exec(tuneis()[0])?.[1], soquete, 'o soquete novo repetiu o nome do antigo');
  dizer('derrubado, o túnel voltou sozinho com outro soquete');
} catch (e) {
  console.error(e);
  const log = path.join(T, 'sshd.log');
  if (fs.existsSync(log)) console.error(execFileSync('sudo', ['-n', 'tail', '-20', log]).toString());
  process.exitCode = 1;
} finally {
  for (const p of abertos) p.kill('SIGTERM');
  await Promise.all(abertos.map((p) => (p.exitCode === null && p.signalCode === null ? new Promise((ok) => p.once('exit', ok)) : null)));
  const sobraram = tuneis().length;
  if (sobraram) {
    console.error(`${sobraram} ssh ficou aberto depois de o Quadro sair`);
    process.exitCode = 1;
  }
  const arquivoPid = path.join(T, 'sshd.pid');
  if (fs.existsSync(arquivoPid)) execFileSync('sudo', ['-n', 'kill', fs.readFileSync(arquivoPid, 'utf8').trim()]);
  execFileSync('sudo', ['-n', 'rm', '-rf', T]);
}
