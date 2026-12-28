// A política de rotas contra o código: toda rota que o servidor atende tem entrada em `politicaDeRotas.ts`, o `local` do
// `http.ts` diz o mesmo que a política, e o documento está em dia. Rota nova sem política faz este teste falhar, com o
// método e a expressão dela na mensagem.

import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { ROTAS_DA_ENTRADA, ROTAS_DO_PAR_NO_HTTP } from './http.ts';
import { ROTAS_DE_PAR } from './maquinas/rotas.ts';
import { documentoDaPolitica, instanciar, POLITICA } from './politicaDeRotas.ts';
import { primeiraRota, rotasDaApi, rotasSemPolitica, type RotaDoCodigo } from '../testes/rotas.ts';

test('toda rota da API (tabela e fluxos) tem política declarada', () => {
  const faltam = rotasSemPolitica(rotasDaApi(), POLITICA);
  expect(faltam, `Rota sem política em servidor/politicaDeRotas.ts (declare quem pode e rode npm run politica-de-rotas):\n${faltam.join('\n')}`).toEqual([]);
});

test('o teste acima pega uma rota nova sem política', () => {
  const nova: RotaDoCodigo = { metodo: 'POST', re: /^\/rota-nova-sem-politica$/, local: false, zona: 'api' };
  expect(rotasSemPolitica([...rotasDaApi(), nova], POLITICA)).toEqual(['POST ^\\/rota-nova-sem-politica$']);
});

test('cada entrada da API alcança uma rota do código, do mesmo tipo, e o par é o contrário do local do http.ts', () => {
  const rotas = rotasDaApi();
  const erros: string[] = [];
  for (const e of POLITICA.filter((x) => x.zona !== 'par')) {
    const caminho = instanciar(e.caminho);
    const r = primeiraRota(rotas, e.metodo, caminho);
    if (!r) erros.push(`${e.metodo} ${e.caminho}: nenhuma rota do código atende ${caminho}`);
    else if (r.zona !== e.zona) erros.push(`${e.metodo} ${e.caminho}: é ${r.zona} no código e ${e.zona} na política`);
    else if (e.par === r.local) erros.push(`${e.metodo} ${e.caminho}: local ${r.local} no http.ts, par ${e.par} na política`);
    // Pelo par, a mesma rota (nenhuma rota não local atende um caminho que uma local atende antes).
    if (r && e.par && primeiraRota(rotas, e.metodo, caminho, true) !== r) erros.push(`${e.metodo} ${e.caminho}: pelo par cai noutra rota`);
    if (r && !e.par && primeiraRota(rotas, e.metodo, caminho, true)) erros.push(`${e.metodo} ${e.caminho}: só local, mas pelo par outra rota atende`);
    if (!e.local) erros.push(`${e.metodo} ${e.caminho}: toda rota da API é do quadro local`);
    if (e.semToken) erros.push(`${e.metodo} ${e.caminho}: sem token só existe no /par`);
  }
  expect(erros).toEqual([]);
});

test('o /par: cada rota do rotasDePar e do http.ts tem uma entrada, e só parear atende sem o token de um par', () => {
  const doPar = POLITICA.filter((e) => e.zona === 'par');
  const doCodigo = [...ROTAS_DE_PAR.map((r) => ({ ...r, deOnde: 'rotasDePar' })), { metodo: 'POST', re: /^\/parear$/, deOnde: 'http' }, { metodo: 'POST', re: /^\/esquecer$/, deOnde: 'http' }];
  const erros: string[] = [];
  for (const r of doCodigo) {
    const n = doPar.filter((e) => e.metodo === r.metodo && r.re.test(instanciar(e.caminho))).length;
    if (n !== 1) erros.push(`${r.metodo} ${r.re.source} (${r.deOnde}): ${n} entradas na política`);
  }
  for (const e of doPar) if (!doCodigo.some((r) => r.metodo === e.metodo && r.re.test(instanciar(e.caminho)))) erros.push(`${e.metodo} ${e.caminho}: o código não atende`);
  // As expressões do http.ts são do caminho inteiro (com /par).
  expect(ROTAS_DO_PAR_NO_HTTP.parear.test('/par/parear') && ROTAS_DO_PAR_NO_HTTP.esquecer.test('/par/esquecer')).toBe(true);
  expect(doPar.filter((e) => e.semToken).map((e) => e.caminho)).toEqual(['/parear']);
  expect(doPar.every((e) => !e.local)).toBe(true);
  expect(erros).toEqual([]);
});

test('a entrada do navegador: a política diz quem pode como o código, e só `entrar` não pede credencial', () => {
  const doCodigo = Object.values(ROTAS_DA_ENTRADA);
  const daPolitica = POLITICA.filter((e) => e.zona === 'entrada');
  expect(daPolitica).toHaveLength(doCodigo.length);
  for (const e of daPolitica) expect([e.caminho, doCodigo.find((r) => r.metodo === e.metodo && r.re.test(e.caminho))?.quem]).toEqual([e.caminho, e.quem]);
  expect(daPolitica.filter((e) => e.quem === 'ninguem').map((e) => e.caminho)).toEqual(['/entrar']);
});

test('nenhuma entrada repetida', () => {
  const chaves = POLITICA.map((e) => `${e.zona === 'par' ? '/par' : '/api'} ${e.metodo} ${e.caminho}`);
  expect(chaves.filter((c, i) => chaves.indexOf(c) !== i)).toEqual([]);
});

test('docs/seguranca/rotas.md está em dia com a política (npm run politica-de-rotas)', async () => {
  const arquivo = path.join(import.meta.dirname, '..', 'docs', 'seguranca', 'rotas.md');
  expect(await fs.readFile(arquivo, 'utf8'), 'rode npm run politica-de-rotas').toBe(documentoDaPolitica());
});
