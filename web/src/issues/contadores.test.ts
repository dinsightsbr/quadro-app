// Issues e PRs: os cinco contadores, calculados só do que a tela já lê (o painel do gh e o status dos PRs que os
// assuntos do quadro trazem).

import { expect, test } from 'vitest';
import type { ItemGh, PainelIssues, RepoIssues, StatusPr } from '../../../compartilhado/tipos.ts';
import { CONTADORES, contar, filtrar, montarLista, porRepo } from './contadores.ts';

const it = (tipo: 'issue' | 'pr', numero: number, dias: number, mais: Partial<ItemGh> = {}): ItemGh => ({
  tipo,
  numero,
  titulo: `${tipo} ${numero}`,
  url: '',
  criadoEm: '2026-11-01T00:00:00Z',
  dias,
  rascunho: false,
  ...mais,
});
const repo = (nomeCompleto: string, itens: ItemGh[]): RepoIssues => ({
  nome: nomeCompleto.split('/')[1]!,
  nomeCompleto,
  dono: nomeCompleto.split('/')[0]!,
  pessoal: false,
  issues: itens.filter((i) => i.tipo === 'issue').length,
  prs: itens.filter((i) => i.tipo === 'pr').length,
  faixasIssues: [0, 0, 0, 0],
  faixasPrs: [0, 0, 0, 0],
  issueMaisAntiga: null,
  prMaisAntigo: null,
  itens: itens.map((i) => ({ ...i, url: `https://github.com/${nomeCompleto}/${i.tipo === 'pr' ? 'pull' : 'issues'}/${i.numero}` })),
  temCheckout: true,
});
const status = (repo: string, numero: number, situacao: StatusPr['situacao'], checks: StatusPr['checks']): StatusPr => ({
  numero,
  repo,
  url: `https://github.com/${repo}/pull/${numero}`,
  titulo: null,
  situacao,
  checks,
  rotulo: '',
  tom: 'neutro',
  branch: null,
  deFork: false,
  ponta: null,
  sessoes: [],
});

const PAINEL: PainelIssues = {
  geradoEm: '2026-12-04T12:00:00Z',
  totais: { issues: 4, prs: 5, issues30: 0, prs30: 0, issueMaisAntiga: null, prMaisAntigo: null },
  repos: [
    repo('acme/web', [
      it('issue', 1, 40),
      it('issue', 2, 10, { rotulos: ['duvida'] }),
      it('issue', 3, 5),
      it('pr', 10, 20),
      it('pr', 11, 9),
      it('pr', 12, 3, { rascunho: true }),
    ]),
    repo('acme/app', [it('issue', 4, 1), it('pr', 20, 7), it('pr', 21, 2)]),
  ],
  erro: null,
};
const STATUS = [status('acme/web', 10, 'aberto', 'falhando'), status('acme/web', 11, 'aprovado', 'passando'), status('acme/app', 20, 'aberto', 'rodando'), status('acme/app', 21, 'aberto', 'passando')];

test('a lista junta os repositórios, do mais antigo para o mais novo, com o status do PR quando o quadro o tem', () => {
  const l = montarLista(PAINEL, STATUS);
  expect(l.map((i) => `${i.repo}#${i.numero}`)).toEqual(['acme/web#1', 'acme/web#10', 'acme/web#2', 'acme/web#11', 'acme/app#20', 'acme/web#3', 'acme/web#12', 'acme/app#21', 'acme/app#4']);
  expect(l.find((i) => i.numero === 10)!.status?.checks).toBe('falhando');
  expect(l.find((i) => i.numero === 12)!.status).toBeNull();
});

test('os cinco contadores, com os números certos', () => {
  const l = montarLista(PAINEL, STATUS);
  expect(CONTADORES.map((c) => c.id)).toEqual(['issues', 'prs', 'revisao', 'ci', 'voce']);
  expect(contar(l)).toEqual({ issues: 4, prs: 5, revisao: 1, ci: 1, voce: 1 });
  // Esperando revisão: PR fora de rascunho, sem CI vermelho nem rodando e ainda não aprovado.
  expect(filtrar(l, 'revisao').map((i) => i.numero)).toEqual([21]);
  expect(filtrar(l, 'ci').map((i) => i.numero)).toEqual([10]);
  // Esperando você: só o PR aprovado e verde.
  expect(filtrar(l, 'voce').map((i) => i.numero)).toEqual([11]);
  expect(filtrar(l, null)).toHaveLength(9);
});

test('PR sem status conhecido conta como esperando revisão (fora de rascunho)', () => {
  const l = montarLista(PAINEL, []);
  expect(filtrar(l, 'revisao').map((i) => i.numero)).toEqual([10, 11, 20, 21]);
  expect(contar(l).ci).toBe(0);
  expect(contar(l).voce).toBe(0);
});

test('por repositório: quantos de cada repositório no filtro atual', () => {
  const l = montarLista(PAINEL, STATUS);
  expect(porRepo(filtrar(l, 'issues'), PAINEL.repos)).toEqual([
    { repo: 'acme/web', nome: 'web', n: 3 },
    { repo: 'acme/app', nome: 'app', n: 1 },
  ]);
});
