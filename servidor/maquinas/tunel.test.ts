import { expect, test } from 'vitest';
import { argumentosDoTunel, hostValido, soqueteValido } from './tunel.ts';

const SOQ = '/home/voce/.quadro-app/quadro.sock';
const LOCAL = '/home/voce/dados/tuneis/0123456789abcdef.sock';

test('monta o ssh -N -L entre dois soquetes, sem porta nenhuma, com o host depois de --', () => {
  expect(argumentosDoTunel({ host: 'servidor-casa', soqueteLocal: LOCAL, soqueteRemoto: SOQ })).toEqual([
    '-N',
    '-L',
    `${LOCAL}:${SOQ}`,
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
    '-o',
    'ConnectTimeout=10',
    '-o',
    'ControlMaster=no',
    '-o',
    'ControlPath=none',
    '--',
    'servidor-casa',
  ]);
});

test('recusa host que não é um nome simples do ~/.ssh/config', () => {
  for (const host of ['-oProxyCommand=x', 'a b', 'a;b', 'u@h', '', 'a/b', 'a:22', '$(x)', 'a\nb', 'servidor\n', 'x'.repeat(64)]) {
    expect(hostValido(host)).toBe(false);
    expect(() => argumentosDoTunel({ host, soqueteLocal: LOCAL, soqueteRemoto: SOQ })).toThrow(/host/i);
  }
  for (const host of ['servidor', 'notebook.casa', 'servidor-casa_2', 'x'.repeat(63)]) expect(hostValido(host)).toBe(true);
});

test('recusa caminho de soquete relativo, com .., espaço, :, começando por - ou fora do padrão', () => {
  const ruins = ['quadro.sock', './q.sock', '/a/../b.sock', '/a b/q.sock', '/a:22/q.sock', '-oProxyCommand=x', '/a//q.sock', '/a/q/', '/', '', '/a;b', '/a\nb', `/${'x'.repeat(200)}`];
  for (const soquete of ruins) {
    expect(soqueteValido(soquete)).toBe(false);
    expect(() => argumentosDoTunel({ host: 'servidor', soqueteLocal: LOCAL, soqueteRemoto: soquete })).toThrow(/soquete/i);
    expect(() => argumentosDoTunel({ host: 'servidor', soqueteLocal: soquete, soqueteRemoto: SOQ })).toThrow(/soquete/i);
  }
  for (const soquete of [SOQ, '/tmp/q-abc/quadro.sock', '/run/user/1000/quadro.sock', '/a..b/q.sock']) expect(soqueteValido(soquete)).toBe(true);
});
