import { expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { CacheTtl, limitador, rodar } from './exec.ts';

test('rodar devolve saída e código', async () => {
  const r = await rodar(process.execPath, ['-e', 'console.log(1); console.error("aviso")']);
  expect(r).toEqual({ codigo: 0, saida: '1\n', erro: 'aviso\n' });
});

test('código de saída diferente de zero não vira exceção', async () => {
  const r = await rodar(process.execPath, ['-e', 'console.log("parcial"); process.exit(3)']);
  expect(r.codigo).toBe(3);
  expect(r.saida).toBe('parcial\n');
});

test('comando que não existe vira código 127, sem exceção', async () => {
  const r = await rodar('/caminho/que/nao/existe/comando', ['x']);
  expect(r.codigo).toBe(127);
  expect(r.erro).not.toBe('');
});

test('rodar não usa shell: o argumento chega literal', async () => {
  const r = await rodar(process.execPath, ['-e', 'console.log(process.argv[1])', '$(echo x); `y` && z']);
  expect(r.saida).toBe('$(echo x); `y` && z\n');
});

test('rodar respeita a pasta de trabalho', async () => {
  const dir = await pastaTemp();
  const r = await rodar(process.execPath, ['-e', 'console.log(process.cwd())'], { cwd: dir });
  expect(r.saida.trim()).toBe(dir);
});

test('rodar acrescenta variáveis de ambiente sem perder as do processo', async () => {
  const r = await rodar(process.execPath, ['-e', 'console.log(process.env.QUADRO_TESTE_X, typeof process.env.PATH)'], { env: { QUADRO_TESTE_X: 'sim' } });
  expect(r.saida.trim()).toBe('sim string');
});

test('envExato troca o ambiente inteiro: nada do servidor passa', async () => {
  process.env.QUADRO_TESTE_HERDADA = 'sim';
  try {
    const codigo = 'console.log(JSON.stringify([process.env.QUADRO_TESTE_HERDADA ?? null, process.env.SO_ESTA]))';
    const r = await rodar(process.execPath, ['-e', codigo], { envExato: { SO_ESTA: 'x' } });
    expect(JSON.parse(r.saida)).toEqual([null, 'x']);
  } finally {
    delete process.env.QUADRO_TESTE_HERDADA;
  }
});

test('comando que passa do tempo é interrompido e devolve código diferente de zero', async () => {
  const r = await rodar(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { timeoutMs: 200 });
  expect(r.codigo).not.toBe(0);
});

test('o limitador nunca passa do máximo e conclui tudo', async () => {
  const limitar = limitador(4);
  let ativos = 0;
  let pico = 0;
  const feitos: number[] = [];
  await Promise.all(
    Array.from({ length: 10 }, (_, n) =>
      limitar(async () => {
        ativos += 1;
        pico = Math.max(pico, ativos);
        await new Promise((ok) => setTimeout(ok, 15));
        ativos -= 1;
        feitos.push(n);
        return n;
      }),
    ),
  );
  expect(pico).toBe(4);
  expect(feitos).toHaveLength(10);
});

test('o limitador segue depois de uma tarefa que falha', async () => {
  const limitar = limitador(1);
  await expect(limitar(async () => Promise.reject(new Error('quebrou')))).rejects.toThrow('quebrou');
  expect(await limitar(async () => 'ok')).toBe('ok');
});

test('CacheTtl expira', () => {
  let agora = 1000;
  const c = new CacheTtl<string>(100, () => agora);
  c.definir('a', 'x');
  expect(c.obter('a')).toBe('x');
  agora = 1100;
  expect(c.obter('a')).toBe('x');
  agora = 1101;
  expect(c.obter('a')).toBeUndefined();
  c.definir('b', 'y', 1000);
  agora = 2000;
  expect(c.obter('b')).toBe('y');
  c.apagar('b');
  expect(c.obter('b')).toBeUndefined();
});
