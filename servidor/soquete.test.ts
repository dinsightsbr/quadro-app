import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { escutarNoSoquete, soqueteDesteUsuario } from './soquete.ts';

const pastas: string[] = [];
afterEach(async () => {
  for (const p of pastas.splice(0)) await fs.rm(p, { recursive: true, force: true });
});
// Caminho curto: o limite de um soquete Unix no macOS é 104 bytes.
async function caminho(): Promise<string> {
  const dir = await fs.mkdtemp('/tmp/q-');
  pastas.push(dir);
  return path.join(dir, 'q.sock');
}
const servidor = () => http.createServer((_q, r) => r.end('ok'));

test('o soquete nasce 0600 e some ao parar', async () => {
  const s = await caminho();
  const fechar = await escutarNoSoquete(servidor(), s);
  expect((await fs.stat(s)).mode & 0o777).toBe(0o600);
  await fechar();
  await expect(fs.lstat(s)).rejects.toMatchObject({ code: 'ENOENT' });
});

test('soquete atendido por outro servidor vivo impede a subida e não é apagado', async () => {
  const s = await caminho();
  const primeiro = servidor();
  const fechar = await escutarNoSoquete(primeiro, s);
  await expect(escutarNoSoquete(servidor(), s)).rejects.toThrow(/outro Quadro/i);
  expect((await fs.lstat(s)).isSocket()).toBe(true);
  await fechar();
});

test('resto de soquete, que ninguém atende, é substituído', async () => {
  const s = await caminho();
  // Um processo do teste escuta e morre sem limpar: sobra o arquivo do soquete.
  const filho = spawn(process.execPath, ['-e', `require('node:net').createServer().listen(${JSON.stringify(s)}, () => console.log('pronto'))`], { stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise<void>((ok) => filho.stdout.once('data', () => ok()));
  const morreu = new Promise((ok) => filho.once('exit', ok));
  filho.kill('SIGKILL');
  await morreu;
  expect((await fs.lstat(s)).isSocket()).toBe(true);
  const fechar = await escutarNoSoquete(servidor(), s);
  expect((await fs.stat(s)).mode & 0o777).toBe(0o600);
  await fechar();
});

test('soqueteDesteUsuario: só o soquete daqui; nada, arquivo, link e soquete de outro usuário não valem', async (t) => {
  const s = await caminho();
  expect(await soqueteDesteUsuario(s)).toBe(false);
  const fechar = await escutarNoSoquete(servidor(), s);
  expect(await soqueteDesteUsuario(s)).toBe(true);
  await fs.symlink(s, `${s}.link`);
  await fs.writeFile(`${s}.txt`, 'x');
  expect([await soqueteDesteUsuario(`${s}.link`), await soqueteDesteUsuario(`${s}.txt`)]).toEqual([false, false]);
  await fechar();
  // Um soquete do sistema, que é do root: só olha o arquivo, sem abrir.
  for (const doRoot of ['/private/var/run/mDNSResponder', '/run/dbus/system_bus_socket', '/run/systemd/notify']) {
    const info = await fs.lstat(doRoot).catch(() => null);
    if (!info?.isSocket() || info.uid === process.getuid?.()) continue;
    expect(await soqueteDesteUsuario(doRoot)).toBe(false);
    return;
  }
  t.skip('sem soquete de outro usuário nesta máquina para comparar');
});

test('arquivo comum no caminho do soquete não é apagado', async () => {
  const s = await caminho();
  await fs.writeFile(s, 'x');
  await expect(escutarNoSoquete(servidor(), s)).rejects.toThrow(/não é um soquete/);
  expect(await fs.readFile(s, 'utf8')).toBe('x');
});
