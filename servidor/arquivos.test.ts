import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { acrescentarLinha, decodificarJsonl, existe, fecharPastaDeDados, gravarAtomico, limparTemporarios, MARCA_TMP, naFilaDoArquivo } from './arquivos.ts';

test('acrescentarLinha: depois de uma linha rasgada (o processo caiu no meio), a seguinte não gruda nela', async () => {
  const dir = await pastaTemp();
  const arq = path.join(dir, 'sub', 'pedidos.jsonl');
  await acrescentarLinha(arq, `${JSON.stringify({ tipo: 'aprovar', n: 1 })}\n`);
  // O processo morreu no meio da segunda: metade da linha, sem a quebra.
  await fs.appendFile(arq, '{"tipo":"aprov');
  await acrescentarLinha(arq, `${JSON.stringify({ tipo: 'aprovar', n: 3 })}\n`);
  expect(decodificarJsonl(await fs.readFile(arq, 'utf8'))).toEqual([{ tipo: 'aprovar', n: 1 }, { tipo: 'aprovar', n: 3 }]);
  expect((await fs.stat(arq)).mode & 0o777).toBe(0o600);
  // Sem pedaço rasgado, nada a mais: nenhuma linha em branco.
  await acrescentarLinha(arq, 'x\n');
  expect((await fs.readFile(arq, 'utf8')).endsWith('}\nx\n')).toBe(true);
});

test('limparTemporarios: tira os temporários do gravarAtomico de processos que morreram, e só eles', async () => {
  const dir = await pastaTemp();
  await fs.mkdir(path.join(dir, 'medidas'), { recursive: true });
  const morto = path.join(dir, 'medidas', `estado.json${MARCA_TMP}4300001-0a0b0c0d`);
  const vivo = path.join(dir, `estado.json${MARCA_TMP}777-0a0b0c0d`);
  const meu = path.join(dir, `vigia.json${MARCA_TMP}${process.pid}-0a0b0c0d`);
  const estranho = path.join(dir, `outro${MARCA_TMP}semPid`);
  for (const f of [morto, vivo, meu, estranho, path.join(dir, 'estado.json')]) await fs.writeFile(f, '{}');
  expect(await limparTemporarios(dir, (pid) => pid === 777)).toEqual([path.join('medidas', path.basename(morto))]);
  expect(await existe(morto)).toBe(false);
  for (const f of [vivo, meu, estranho, path.join(dir, 'estado.json')]) expect(await existe(f)).toBe(true);
  // Pasta que não existe não é erro.
  expect(await limparTemporarios(path.join(dir, 'nao-existe'))).toEqual([]);
});

test('grava o conteúdo, cria a pasta e usa o modo 0600', async () => {
  const dir = await pastaTemp();
  const arq = path.join(dir, 'sub', 'dados.json');
  await gravarAtomico(arq, '{"a":1}');
  expect(await fs.readFile(arq, 'utf8')).toBe('{"a":1}');
  expect((await fs.stat(arq)).mode & 0o777).toBe(0o600);
});

test('substitui o arquivo de uma vez e não deixa temporário', async () => {
  const dir = await pastaTemp();
  const arq = path.join(dir, 'dados.json');
  await gravarAtomico(arq, 'velho');
  await gravarAtomico(arq, 'novo');
  expect(await fs.readFile(arq, 'utf8')).toBe('novo');
  expect(await fs.readdir(dir)).toEqual(['dados.json']);
});

test('se a gravação falha, o arquivo antigo fica intacto e o temporário é removido', async () => {
  const dir = await pastaTemp();
  const alvo = path.join(dir, 'ocupado');
  await fs.mkdir(path.join(alvo, 'filho'), { recursive: true }); // rename de arquivo sobre pasta não vazia falha
  await expect(gravarAtomico(alvo, 'x')).rejects.toThrow();
  expect((await fs.stat(alvo)).isDirectory()).toBe(true);
  expect(await fs.readdir(dir)).toEqual(['ocupado']);
});

test('naFilaDoArquivo: ler-mudar-gravar ao mesmo tempo não perde nenhum; a falha de um não trava o seguinte; arquivos diferentes não se esperam', async () => {
  const dir = await pastaTemp();
  const arq = path.join(dir, 'contador.json');
  await gravarAtomico(arq, '{"lista":[]}');
  const somar = (n: number) =>
    naFilaDoArquivo(arq, async () => {
      const d = JSON.parse(await fs.readFile(arq, 'utf8')) as { lista: number[] };
      await new Promise((ok) => setTimeout(ok, 2)); // o meio do ler-mudar-gravar, onde a corrida mora
      d.lista.push(n);
      await gravarAtomico(arq, JSON.stringify(d));
    });
  const falha = naFilaDoArquivo(arq, async () => {
    throw new Error('de propósito');
  });
  await Promise.all([...Array.from({ length: 20 }, (_, i) => somar(i)), expect(falha).rejects.toThrow('de propósito')]);
  const d = JSON.parse(await fs.readFile(arq, 'utf8')) as { lista: number[] };
  expect(d.lista.sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i));
  expect(await fs.readdir(dir)).toEqual(['contador.json']);
  // O mesmo arquivo por outro caminho entra na mesma fila; outro arquivo não espera.
  let soltar: () => void = () => {};
  const presa = naFilaDoArquivo(arq, () => new Promise<void>((ok) => (soltar = ok)));
  const ordem: string[] = [];
  const mesmo = naFilaDoArquivo(path.join(dir, '.', 'contador.json'), async () => void ordem.push('mesmo'));
  await naFilaDoArquivo(path.join(dir, 'outro.json'), async () => void ordem.push('outro'));
  expect(ordem).toEqual(['outro']);
  soltar();
  await Promise.all([presa, mesmo]);
  expect(ordem).toEqual(['outro', 'mesmo']);
});

test('existe', async () => {
  const dir = await pastaTemp();
  expect(await existe(dir)).toBe(true);
  expect(await existe(path.join(dir, 'nada'))).toBe(false);
});

// A pasta de dados e as subpastas novas não ficam com o umask.
test('o gravarAtomico cria as subpastas novas com 0700', async () => {
  const base = await pastaTemp();
  await gravarAtomico(path.join(base, 'a', 'b', 'x.json'), '{}');
  expect((await fs.stat(path.join(base, 'a'))).mode & 0o777).toBe(0o700);
  expect((await fs.stat(path.join(base, 'a', 'b'))).mode & 0o777).toBe(0o700);
});

test('fecharPastaDeDados cria em 0700 a que falta, fecha a aberta e, sem conseguir, devolve o aviso sem lançar', async () => {
  const base = await pastaTemp();
  const nova = path.join(base, 'nova', 'dados');
  expect(await fecharPastaDeDados(nova)).toBeNull();
  expect((await fs.stat(nova)).mode & 0o777).toBe(0o700);
  const aberta = path.join(base, 'aberta');
  await fs.mkdir(aberta, { mode: 0o755 });
  await fs.chmod(aberta, 0o755);
  expect(await fecharPastaDeDados(aberta)).toBeNull();
  expect((await fs.stat(aberta)).mode & 0o777).toBe(0o700);
  // Um arquivo no caminho: não dá para criar a pasta, e o aviso volta.
  await fs.writeFile(path.join(base, 'arquivo'), '');
  expect(await fecharPastaDeDados(path.join(base, 'arquivo', 'dados'))).toMatch(/0700/);
});
