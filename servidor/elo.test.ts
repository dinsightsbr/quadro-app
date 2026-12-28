import { describe, expect, it } from 'vitest';
import { escolherElo, issueDaBranch, issuesDoTextoDoPr, lerRefIssue, nomeDaBranch, urlDaIssue } from '../compartilhado/elo.ts';

describe('nomeDaBranch', () => {
  it('monta tipo/<n>-nome', () => {
    expect(nomeDaBranch({ titulo: 'Corrigir o cálculo do boleto (R$ 5)', numero: 12, docs: false })).toBe('fix/12-corrigir-o-calculo-do-boleto-r-5');
    expect(nomeDaBranch({ titulo: 'Manual do frete', numero: 3, docs: true })).toBe('docs/3-manual-do-frete');
    expect(nomeDaBranch({ titulo: 'Exportar CSV', numero: 7, docs: false })).toBe('feat/7-exportar-csv');
  });
  it('título que fala de defeito vira fix; sem isso, feat', () => {
    expect(nomeDaBranch({ titulo: 'Erro no frete', numero: 8, docs: false })).toBe('fix/8-erro-no-frete');
    expect(nomeDaBranch({ titulo: 'Frete no carrinho', numero: 8, docs: false })).toBe('feat/8-frete-no-carrinho');
  });
});

describe('issueDaBranch', () => {
  it('lê o número das branches tipo/<n>-nome', () => {
    expect(issueDaBranch('fix/12-corrigir-boleto')).toBe(12);
    expect(issueDaBranch('feat/1974-redeploy')).toBe(1974);
    expect(issueDaBranch('docs/3-manual')).toBe(3);
  });
  it('não lê o que não segue o padrão', () => {
    expect(issueDaBranch('assunto/12-coisa-ab12')).toBeNull();
    expect(issueDaBranch('main')).toBeNull();
    expect(issueDaBranch('fix/sem-numero')).toBeNull();
    expect(issueDaBranch('fix/0-zero')).toBeNull();
    expect(issueDaBranch(null)).toBeNull();
    expect(issueDaBranch('dono/feat/12-x')).toBeNull();
  });
});

describe('issuesDoTextoDoPr', () => {
  it('lê Closes, Fixes e Refs, com e sem repositório', () => {
    expect(issuesDoTextoDoPr('Arruma o boleto\n\nCloses #12', 'dono/loja')).toEqual([{ repo: 'dono/loja', numero: 12 }]);
    expect(issuesDoTextoDoPr('Refs #4 e #5', 'dono/loja')).toEqual([
      { repo: 'dono/loja', numero: 4 },
      { repo: 'dono/loja', numero: 5 },
    ]);
    expect(issuesDoTextoDoPr('fixes outro/api#9', 'dono/loja')).toEqual([{ repo: 'outro/api', numero: 9 }]);
    expect(issuesDoTextoDoPr('Resolve site#33', 'dono/loja')).toEqual([{ repo: 'dono/site', numero: 33 }]);
    expect(issuesDoTextoDoPr('Fecha https://github.com/dono/site/issues/8', 'dono/loja')).toEqual([{ repo: 'dono/site', numero: 8 }]);
  });
  it('#n solto não conta', () => {
    expect(issuesDoTextoDoPr('veja #12 e o PR #13', 'dono/loja')).toEqual([]);
  });
});

describe('lerRefIssue (o campo "Issue" do cartão)', () => {
  it('aceita #n, n, dono/nome#n e o link', () => {
    expect(lerRefIssue('#12', 'dono/loja')).toEqual({ repo: 'dono/loja', numero: 12 });
    expect(lerRefIssue(' 12 ', 'dono/loja')).toEqual({ repo: 'dono/loja', numero: 12 });
    expect(lerRefIssue('outro/api#9', 'dono/loja')).toEqual({ repo: 'outro/api', numero: 9 });
    expect(lerRefIssue('https://github.com/dono/site/issues/8', null)).toEqual({ repo: 'dono/site', numero: 8 });
  });
  it('recusa o que não dá para ler', () => {
    expect(lerRefIssue('#12', null)).toBeNull();
    expect(lerRefIssue('#12', 'local:/tmp/x')).toBeNull();
    expect(lerRefIssue('abc', 'dono/loja')).toBeNull();
    expect(lerRefIssue('#0', 'dono/loja')).toBeNull();
    expect(lerRefIssue('a b/c#1', 'dono/loja')).toBeNull();
  });
  it('monta o link', () => expect(urlDaIssue({ repo: 'dono/loja', numero: 12 })).toBe('https://github.com/dono/loja/issues/12'));
});

describe('escolherElo: a precedência entre as fontes', () => {
  const r = (numero: number) => ({ repo: 'dono/loja', numero });
  it('o que a pessoa escreveu ganha de tudo', () => {
    expect(escolherElo({ manual: r(1), origem: r(2), branch: r(3), pr: r(4) })).toEqual({ ...r(1), fonte: 'manual' });
  });
  it('a pessoa tirar a issue (null) vence o que se acharia sozinho', () => {
    expect(escolherElo({ manual: null, origem: r(2), branch: r(3), pr: r(4) })).toBeNull();
  });
  it('sem a pessoa: origem, depois branch, depois PR', () => {
    expect(escolherElo({ origem: r(2), branch: r(3), pr: r(4) })).toEqual({ ...r(2), fonte: 'origem' });
    expect(escolherElo({ branch: r(3), pr: r(4) })).toEqual({ ...r(3), fonte: 'branch' });
    expect(escolherElo({ pr: r(4) })).toEqual({ ...r(4), fonte: 'pr' });
    expect(escolherElo({})).toBeNull();
  });
});
