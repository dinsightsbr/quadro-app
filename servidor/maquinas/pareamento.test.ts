import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../../testes/apoio.ts';
import { gravarCofre, lerCofre } from './cofre.ts';
import { criarPareamento, tokenConfere } from './pareamento.ts';

function relogio() {
  let t = 1_000_000;
  return { agora: () => t, andar: (ms: number) => void (t += ms) };
}

test('o código certo troca por um token e só vale uma vez', () => {
  const p = criarPareamento({ agora: relogio().agora, sortear: () => '12345678' });
  expect(p.abrir()).toEqual({ codigo: '1234-5678', expiraEm: 1_000_000 + 600_000 });
  const troca = p.trocar('1234-5678');
  expect('token' in troca && troca.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(p.trocar('1234-5678')).toHaveProperty('erro');
});

test('o código e a troca não falam de escopo: a resposta só traz o token, que vale para tudo o que o par faz', () => {
  const p = criarPareamento({ agora: () => 0, sortear: () => '12345678' });
  expect(p.abrir()).not.toHaveProperty('escopo');
  expect(p.trocar('12345678')).toEqual({ token: expect.any(String) });
});

test('sem código aberto, código errado e código vencido não trocam nada', () => {
  const r = relogio();
  const p = criarPareamento({ agora: r.agora, sortear: () => '12345678' });
  expect(p.trocar('12345678')).toHaveProperty('erro');
  p.abrir();
  expect(p.trocar('87654321')).toHaveProperty('erro');
  expect(p.trocar('1234 5678')).toHaveProperty('token');
  p.abrir();
  r.andar(600_000);
  expect(p.trocar('12345678')).toHaveProperty('erro');
});

test('cinco erros queimam o código: a sexta tentativa falha mesmo certa', () => {
  const p = criarPareamento({ agora: relogio().agora, sortear: () => '12345678' });
  p.abrir();
  for (let i = 0; i < 5; i += 1) expect(p.trocar('00000000')).toHaveProperty('erro');
  expect(p.trocar('12345678')).toHaveProperty('erro');
});

test('abrir de novo invalida o código anterior, e o padrão sorteia 8 dígitos', () => {
  const codigos = ['11112222', '33334444'];
  const p = criarPareamento({ agora: () => 0, sortear: () => codigos.shift()! });
  p.abrir();
  p.abrir();
  expect(p.trocar('11112222')).toHaveProperty('erro');
  expect(p.trocar('33334444')).toHaveProperty('token');
  expect(criarPareamento({ agora: () => 0 }).abrir().codigo).toMatch(/^\d{4}-\d{4}$/);
});

test('o cofre é gravado com 0600, mesmo se já existia mais aberto, e só token de par confere', async () => {
  const arquivo = path.join(await pastaTemp(), 'dados', 'maquinas.json');
  expect(await lerCofre(arquivo)).toEqual({ maquinas: [], pares: [] });
  await fs.mkdir(path.dirname(arquivo), { recursive: true });
  await fs.writeFile(arquivo, '{}', { mode: 0o644 });
  const cofre = {
    maquinas: [{ id: 'servidor', nome: 'Servidor', host: 'servidor-casa', soquete: '/tmp/q-x/q.sock', token: 'tok-a' }],
    pares: [{ nome: 'Notebook', token: 'tok-b', desde: '2026-11-26T00:00:00.000Z' }],
  };
  await gravarCofre(arquivo, cofre);
  expect((await fs.stat(arquivo)).mode & 0o777).toBe(0o600);
  expect(await fs.readdir(path.dirname(arquivo))).toEqual(['maquinas.json']);
  expect(await lerCofre(arquivo)).toEqual(cofre);
  expect(tokenConfere(cofre, 'tok-b')?.nome).toBe('Notebook');
  expect(tokenConfere(cofre, 'tok-a')).toBeNull();
  expect(tokenConfere(cofre, '')).toBeNull();
  await fs.writeFile(arquivo, '{ quebrado');
  await expect(lerCofre(arquivo)).rejects.toThrow(/máquinas/);
});
