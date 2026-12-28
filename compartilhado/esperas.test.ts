import { expect, test } from 'vitest';
import type { CiDoPr } from './ci.ts';
import { acabaSozinha, dependeDoDono, dicaDasEsperas, esperaQueAcabaSozinha, esperasDeFora, resumoDasEsperas, marcaDaEspera, montarEsperas, soEsperaDeFora, textoDaEspera, type Espera } from './esperas.ts';

const AGORA = Date.parse('2026-12-11T15:00:00.000Z');
const ha = (min: number) => new Date(AGORA - min * 60_000).toISOString();
const daqui = (min: number) => new Date(AGORA + min * 60_000).toISOString();

const pr = (numero: number, o: Partial<CiDoPr> = {}): CiDoPr => ({
  repo: 'acme/loja',
  numero,
  url: `https://github.com/acme/loja/pull/${numero}`,
  checks: 'passando',
  contagem: null,
  desde: null,
  ate: null,
  commit: 'abc1234def5678'.padEnd(40, '0'),
  rascunho: false,
  revisao: null,
  revisaoDesde: null,
  ...o,
});

test('sem nada a esperar, a lista é vazia', () => {
  expect(montarEsperas({})).toEqual([]);
  expect(montarEsperas({ ci: [pr(1), pr(2, { checks: 'falhando', revisao: 'mudancas' })] })).toEqual([]);
});

test('CI de um PR: só com os checks rodando, guardando o commit da ponta e desde quando', () => {
  const [e] = montarEsperas({ ci: [pr(12, { checks: 'rodando', desde: ha(8) }), pr(13, { checks: 'falhando' })] });
  expect(e).toEqual({
    tipo: 'ci',
    alvo: 'CI do PR #12',
    desde: ha(8),
    ate: null,
    destrava: 'os checks do commit abc1234 passarem ou falharem',
    pr: { repo: 'acme/loja', numero: 12, url: 'https://github.com/acme/loja/pull/12' },
    commit: 'abc1234def5678'.padEnd(40, '0'),
  });
  expect(textoDaEspera(e!, AGORA)).toBe('CI do PR #12, há 8 min');
  expect(resumoDasEsperas([e!], AGORA)).toBe('CI do PR #12, há 8 min');
  // Sem o commit lido, a frase não inventa um.
  expect(montarEsperas({ ci: [pr(12, { checks: 'rodando', commit: null })] })[0]!.destrava).toBe('os checks passarem ou falharem');
});

test('revisão: só quando o GitHub diz que ela está pedida, e não no rascunho; aprovada e mudanças pedidas não esperam', () => {
  const esperas = montarEsperas({
    ci: [pr(1, { revisao: 'pedida', revisaoDesde: ha(60 * 26) }), pr(2, { revisao: 'pedida', rascunho: true }), pr(3, { revisao: 'aprovada' }), pr(4, { revisao: 'mudancas' }), pr(5, { revisao: null })],
  });
  expect(esperas.map((e) => [e.tipo, e.alvo])).toEqual([['revisao', 'revisão do PR #1']]);
  expect(textoDaEspera(esperas[0]!, AGORA)).toBe('revisão do PR #1, há 1 d');
  expect(esperas[0]!.destrava).toBe('a aprovação ou o pedido de mudanças');
});

test('o mesmo PR pode esperar o CI e a revisão: o CI vem antes', () => {
  const esperas = montarEsperas({ ci: [pr(7, { checks: 'rodando', desde: ha(2), revisao: 'pedida', revisaoDesde: ha(2) })] });
  expect(esperas.map((e) => e.tipo)).toEqual(['ci', 'revisao']);
  expect(resumoDasEsperas(esperas, AGORA)).toBe('CI do PR #7, há 2 min e mais 1');
});

test('janela: o turno cortado espera a janela zerar, com a hora; "Esperar até" muda só o que destrava; a que zerou depende da pessoa', () => {
  const limite = { fase: 'cortado' as const, conta: 'Trabalho', janela: '5h' as const, ate: daqui(80), desde: ha(10), esperando: false };
  const precisa = [{ tipo: 'limite' as const, texto: 'sem limite na conta Trabalho até 13:20', desde: ha(10) }];
  const cortado = montarEsperas({ limite, precisa });
  // O motivo `limite` do "Precisa de você" não entra de novo como espera da pessoa.
  expect(cortado).toEqual([{ tipo: 'janela', alvo: 'limite da conta Trabalho', desde: ha(10), ate: daqui(80), destrava: 'a janela zerar' }]);
  expect(textoDaEspera(cortado[0]!, AGORA)).toMatch(/^limite da conta Trabalho, até \d\d:\d\d$/);

  const esperando = montarEsperas({ limite: { ...limite, esperando: true } });
  expect(esperando[0]!.destrava).toBe('a janela zerar (você marcou esperar); aí a sua mensagem continua');

  // Sem a hora do Claude Code, na janela de 5 h: cinco horas depois do corte.
  const semHora = montarEsperas({ limite: { ...limite, ate: null } });
  expect(semHora[0]!.ate).toBe(new Date(Date.parse(ha(10)) + 5 * 3_600_000).toISOString());
  // Na janela da semana sem hora: não sei até quando.
  expect(montarEsperas({ limite: { ...limite, ate: null, janela: '7d' } })[0]!.ate).toBeNull();

  const zerou = montarEsperas({ limite: { ...limite, fase: 'zerou' }, precisa: [{ tipo: 'limite', texto: 'o limite da conta Trabalho voltou', desde: ha(10) }] });
  expect(zerou).toEqual([{ tipo: 'dono', alvo: 'sua mensagem para continuar', desde: ha(10), ate: null, destrava: 'sua mensagem ou o seu clique' }]);
});

test('resposta da pessoa: uma espera por motivo, sem repetir o texto do pedido nem da pergunta', () => {
  const esperas = montarEsperas({
    precisa: [
      { tipo: 'permissao', texto: 'aprovar 1 comando: Bash · rm -rf segredo', desde: ha(3) },
      { tipo: 'pergunta', texto: 'Uso o Stripe ou o Pagar.me?', desde: ha(2) },
      { tipo: 'retomar', texto: 'retomar a sessão', desde: ha(90) },
    ],
    aprovacoes: 1,
  });
  expect(esperas.map((e) => e.alvo)).toEqual(['sua aprovação', 'sua resposta', 'você retomar a sessão']);
  expect(esperas.every((e) => e.tipo === 'dono' && dependeDoDono(e))).toBe(true);
  expect(JSON.stringify(esperas)).not.toMatch(/rm -rf|Stripe/);
  // Servidor que só mandou a contagem de pedidos.
  expect(montarEsperas({ aprovacoes: 2 })).toEqual([{ tipo: 'dono', alvo: 'sua aprovação', desde: null, ate: null, destrava: 'sua mensagem ou o seu clique' }]);
});

test('tarefa em segundo plano', () => {
  const sp = montarEsperas({ segundoPlano: { n: 2, descricao: 'npm test (texto do modelo)', desde: ha(5) } });
  expect(sp).toEqual([{ tipo: 'segundo-plano', alvo: '2 tarefas em segundo plano', desde: ha(5), ate: null, destrava: 'o fim da tarefa (quem acorda a sessão é o Claude Code)' }]);
  expect(JSON.stringify(sp)).not.toContain('npm test');
});

test('a ordem: a pessoa, a janela, o segundo plano, o CI e a revisão', () => {
  const esperas = montarEsperas({
    precisa: [{ tipo: 'pergunta', texto: 'x?', desde: ha(1) }],
    limite: { fase: 'cortado', conta: 'Trabalho', janela: '5h', ate: daqui(10), desde: ha(1), esperando: true },
    segundoPlano: { n: 1, descricao: 'x', desde: ha(1) },
    ci: [pr(1, { checks: 'rodando', revisao: 'pedida' })],
  });
  expect(esperas.map((e) => e.tipo)).toEqual(['dono', 'janela', 'segundo-plano', 'ci', 'revisao']);
  expect(esperasDeFora({ esperas }).map((e) => e.tipo)).toEqual(['janela', 'segundo-plano', 'ci', 'revisao']);
  expect(esperas.filter(acabaSozinha).map((e) => e.tipo)).toEqual(['janela', 'segundo-plano', 'ci']);
  expect(esperas.map(marcaDaEspera)).toEqual(['você', 'limite', '2º plano', 'CI', 'revisão']);
});

const ci: Espera = { tipo: 'ci', alvo: 'CI do PR #12', desde: ha(8), ate: null, destrava: 'os checks passarem ou falharem' };
const revisao: Espera = { tipo: 'revisao', alvo: 'revisão do PR #12', desde: ha(8), ate: null, destrava: 'a aprovação ou o pedido de mudanças' };
const daPessoa: Espera = { tipo: 'dono', alvo: 'sua resposta', desde: ha(8), ate: null, destrava: 'sua mensagem ou o seu clique' };

test('só espera algo de fora: parado ou aguardando mensagem, sem nada da pessoa; trabalhando e "Precisa de você" não', () => {
  const a = (estado: 'aguardando-mensagem' | 'parada' | 'trabalhando' | 'esperando' | 'aguardando', esperas: Espera[] | undefined, o: { aprovacoes?: number; foraDoAr?: boolean } = {}) => ({ estado, esperas, aprovacoes: 0, ...o });
  expect(soEsperaDeFora(a('aguardando-mensagem', [ci]))).toBe(true);
  expect(soEsperaDeFora(a('parada', [revisao]))).toBe(true);
  expect(soEsperaDeFora(a('trabalhando', [ci]))).toBe(false);
  expect(soEsperaDeFora(a('esperando', [daPessoa, ci]))).toBe(false);
  expect(soEsperaDeFora(a('aguardando-mensagem', [ci], { aprovacoes: 1 }))).toBe(false);
  expect(soEsperaDeFora(a('aguardando-mensagem', [ci], { foraDoAr: true }))).toBe(false);
  expect(soEsperaDeFora(a('aguardando-mensagem', undefined))).toBe(false);
  expect(soEsperaDeFora(a('aguardando-mensagem', [daPessoa]))).toBe(false);
  // O grupo da Lista: o que só espera revisão continua em "Pronto para revisar".
  expect(esperaQueAcabaSozinha(a('parada', [revisao]))).toBe(false);
  expect(esperaQueAcabaSozinha(a('parada', [revisao, ci]))).toBe(true);
});

test('a dica diz o que destrava cada espera, uma por linha', () => {
  expect(dicaDasEsperas([ci, revisao], AGORA)).toBe('CI do PR #12, há 8 min. Destrava: os checks passarem ou falharem.\nrevisão do PR #12, há 8 min. Destrava: a aprovação ou o pedido de mudanças.');
  expect(resumoDasEsperas([], AGORA)).toBe('');
});
