import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../../testes/apoio.ts';
import { gravarCofre, lerCofre, type Cofre } from './cofre.ts';

const cofre: Cofre = { maquinas: [], pares: [{ nome: 'Notebook', token: 't'.repeat(43), desde: '2026-11-26T00:00:00.000Z' }] };
const modo = async (arquivo: string) => (await fs.stat(arquivo)).mode & 0o777;

test('ler um cofre que ficou legível por outros (backup restaurado com 0644) devolve o arquivo a 0600', async () => {
  const arquivo = path.join(await pastaTemp(), 'maquinas.json');
  await gravarCofre(arquivo, cofre);
  await fs.chmod(arquivo, 0o644);
  expect(await lerCofre(arquivo)).toEqual(cofre);
  expect(await modo(arquivo)).toBe(0o600);
});

test('cofre aberto para outros que não dá para fechar em 0600 é recusado', async () => {
  const arquivo = path.join(await pastaTemp(), 'maquinas.json');
  await gravarCofre(arquivo, cofre);
  await fs.chmod(arquivo, 0o640);
  const semPoder = async () => {
    throw new Error('EPERM');
  };
  await expect(lerCofre(arquivo, semPoder)).rejects.toThrow(/permiss/i);
});

test('cofre já em 0600 é lido sem mexer na permissão', async () => {
  const arquivo = path.join(await pastaTemp(), 'maquinas.json');
  await gravarCofre(arquivo, cofre);
  let chamou = false;
  const fechar = async () => {
    chamou = true;
  };
  expect(await lerCofre(arquivo, fechar)).toEqual(cofre);
  expect(chamou).toBe(false);
});

// Quem confere o token é o cofre de quem o deu. Um registro com menos poder não pode ganhar o poder inteiro na leitura.
test('registro com escopo diferente de completo é descartado, nunca vira completo; sem escopo ou com completo, vale', async () => {
  const arquivo = path.join(await pastaTemp(), 'maquinas.json');
  await fs.writeFile(
    arquivo,
    JSON.stringify({
      maquinas: [
        { id: 'servidor', nome: 'Servidor', host: 'servidor', soquete: '/tmp/q-x/q.sock', token: 'tok-a', escopo: 'espelho' },
        { id: 'notebook', nome: 'Notebook', host: 'notebook', soquete: '/tmp/q-y/q.sock', token: 'tok-c' },
        { id: 'reserva', nome: 'Reserva', host: 'reserva', soquete: '/tmp/q-z/q.sock', token: 'tok-g', escopo: 'completo' },
      ],
      pares: [
        { nome: 'Restrito', token: 'tok-b', desde: '', escopo: 'espelho' },
        { nome: 'Sem escopo', token: 'tok-d', desde: '' },
        { nome: 'Estranho', token: 'tok-e', desde: '', escopo: 'tudo-e-mais' },
        { nome: 'Outra caixa', token: 'tok-h', desde: '', escopo: 'Completo' },
        { nome: 'Vazio', token: 'tok-i', desde: '', escopo: '' },
        { nome: 'Nulo', token: 'tok-j', desde: '', escopo: null },
        { nome: 'Lista', token: 'tok-k', desde: '', escopo: ['completo'] },
        { nome: 'Completo', token: 'tok-f', desde: '', escopo: 'completo' },
      ],
    }),
    { mode: 0o600 },
  );
  const lido = await lerCofre(arquivo);
  expect(lido.pares).toEqual([{ nome: 'Sem escopo', token: 'tok-d', desde: '' }, { nome: 'Completo', token: 'tok-f', desde: '' }]);
  expect(lido.maquinas.map((m) => m.id)).toEqual(['notebook', 'reserva']);
  for (const m of lido.maquinas) expect(m).not.toHaveProperty('escopo');
  // Gravado de novo, o descartado não volta.
  await gravarCofre(arquivo, lido);
  expect(await lerCofre(arquivo)).toEqual(lido);
  expect(await fs.readFile(arquivo, 'utf8')).not.toMatch(/tok-[abehijk]|"escopo"/);
});
