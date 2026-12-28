// "Clonar lá" no serviço: a consulta pela chave, o clone de um repositório só (do pedido só vem a chave), o registro
// `clonar-um` no acoes.log, o aviso ao app para a máquina passar a conhecer o clone, a recusa do nome que não serve e a
// simulação. O `gh` é de mentira; o git é de verdade, numa pasta de casa temporária.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { EntradaRegistro } from '../acoes/registro.ts';
import { rodar as rodarDeVerdade, type Rodar } from '../exec.ts';
import { criarCadastro, ErroDoCadastro } from './cadastro.ts';

let home: string;
beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'q-clonar-la-'));
});
afterEach(async () => {
  await fs.rm(home, { recursive: true, force: true });
});

function servico(o: { simular?: boolean; gh?: (args: string[]) => { codigo: number; saida: string; erro: string } } = {}) {
  const clones: string[][] = [];
  const registros: EntradaRegistro[] = [];
  const conhecidos: string[] = [];
  const rodar: Rodar = async (cmd, args, op) => {
    if (cmd === 'gh') {
      clones.push(args);
      const r = o.gh?.(args);
      if (r) return r;
      execFileSync('git', ['init', '-q', args[3]!]);
      execFileSync('git', ['-C', args[3]!, 'remote', 'add', 'origin', `https://github.com/${args[2]}.git`]);
      return { codigo: 0, saida: '', erro: '' };
    }
    return rodarDeVerdade(cmd, args, op);
  };
  const cadastro = criarCadastro({
    rodar,
    simular: o.simular ?? false,
    maquina: 'Servidor',
    home,
    bin: { git: 'git', gh: 'gh' },
    registrar: async (e) => void registros.push(e),
    aoClonar: async (pasta) => void conhecidos.push(pasta),
  });
  return { cadastro, clones, registros, conhecidos };
}

test('a consulta diz o lugar e o estado do repositório; nome que não é dono/nome não serve', async () => {
  const { cadastro, clones } = servico();
  expect(await cadastro.consultarClone('exemplo/extra')).toMatchObject({ maquina: 'Servidor', repo: 'exemplo/extra', item: { caminho: '~/Code/extra', estado: 'falta' } });
  expect(await cadastro.consultarClone('exemplo/../fora')).toMatchObject({ repo: 'exemplo/../fora', item: null });
  expect(clones).toEqual([]);
});

test('clonar um: só a chave vem do pedido; a pasta é a dos clones; registra clonar-um com o repositório e a máquina', async () => {
  const { cadastro, clones, registros, conhecidos } = servico();
  const r = await cadastro.clonarUm('exemplo/loja', 'quadro');
  expect(r).toMatchObject({ ok: true, simulado: false, item: { estado: 'clonado', caminho: '~/Code/loja' } });
  expect(clones).toEqual([['repo', 'clone', 'exemplo/loja', path.join(home, 'Code', 'loja')]]);
  expect(conhecidos).toEqual([path.join(home, 'Code', 'loja')]);
  expect(registros).toEqual([{ acao: 'clonar-um', alvo: 'exemplo/loja', resultado: 'feito', simulado: false, detalhe: { maquina: 'Servidor', caminho: '~/Code/loja', por: 'quadro', estado: 'clonado' } }]);
  // A consulta seguinte já vê o clone.
  expect((await cadastro.consultarClone('exemplo/loja')).item?.estado).toBe('clonado');
});

test('clonar um com nome que não serve é recusado (400) e registrado, sem rodar nada', async () => {
  const { cadastro, clones, registros } = servico();
  await expect(cadastro.clonarUm('exemplo/..', 'outra-maquina')).rejects.toMatchObject({ status: 400, message: expect.stringContaining('dono/nome') });
  await expect(cadastro.clonarUm('--flag', 'quadro')).rejects.toBeInstanceOf(ErroDoCadastro);
  expect(clones).toEqual([]);
  expect(registros[0]).toEqual({ acao: 'clonar-um', alvo: 'exemplo/..', resultado: 'recusado', simulado: false, detalhe: { maquina: 'Servidor', por: 'outra-maquina', motivo: 'nome inválido' } });
});

test('o erro do gh volta em português, registrado como falhou, e o app não passa a conhecer nada', async () => {
  const { cadastro, registros, conhecidos } = servico({ gh: () => ({ codigo: 4, saida: '', erro: 'To get started with GitHub CLI, please run:  gh auth login' }) });
  const r = await cadastro.clonarUm('exemplo/loja', 'quadro');
  expect(r).toMatchObject({ ok: false, item: { estado: 'erro' } });
  expect(r.mensagem).toMatch(/sem login/);
  expect(conhecidos).toEqual([]);
  expect(registros[0]).toMatchObject({ acao: 'clonar-um', alvo: 'exemplo/loja', resultado: 'falhou', detalhe: { maquina: 'Servidor', estado: 'erro' } });
});

test('em simulação só descreve: nada roda, nada é criado, e o registro diz simulado', async () => {
  const { cadastro, clones, registros, conhecidos } = servico({ simular: true });
  const r = await cadastro.clonarUm('exemplo/loja', 'quadro');
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(r.passos).toEqual([`gh repo clone exemplo/loja ${path.join(home, 'Code', 'loja')}`]);
  expect(clones).toEqual([]);
  expect(conhecidos).toEqual([]);
  expect(await fs.readdir(home)).toEqual([]);
  expect(registros[0]).toMatchObject({ acao: 'clonar-um', alvo: 'exemplo/loja', resultado: 'simulado', simulado: true });
});
