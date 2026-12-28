// A entrada sem a rede: a chave de um uso, o prazo, o limite de tentativas, o que vai para o disco e o fim das sessões.

import fs from 'node:fs/promises';
import path from 'node:path';
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';
import { expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { abrirEntrada, comBilhete, COOKIE_DA_SESSAO, criarEntrada, linkDeEntrada, MAX_BILHETES, MAX_SESSOES, MAX_TENTATIVAS, tirarBilhete, VALIDADE_DA_CHAVE_MS, VALIDADE_DA_SESSAO_MS, VALIDADE_DO_BILHETE_MS, valoresDoCookie, type Entrada, type SessaoDoNavegador } from './entrada.ts';

const TOKEN = 'a'.repeat(43);

function relogio() {
  let t = Date.parse('2026-12-28T12:00:00.000Z');
  return { agora: () => t, andar: (ms: number) => (t += ms) };
}

type Credencial = { cookie: string; 'x-quadro-segredo': string };
/** Entra com uma chave nova e devolve os cabeçalhos que a página mandaria. */
async function entrar(e: Entrada): Promise<Credencial> {
  const r = await e.entrar(e.novaChave().chave);
  if ('erro' in r) throw new Error(r.erro);
  return { cookie: r.cookie.split(';')[0]!, 'x-quadro-segredo': r.segredo };
}
const sessaoDe = (e: Entrada, c: Credencial): string => {
  const a = e.acesso(c);
  if (a?.por !== 'cookie') throw new Error('não entrou');
  return a.sessao;
};

test('sem um token local de verdade, a entrada nem é criada', () => {
  for (const tokenLocal of ['', 'curto', `${TOKEN}x`]) expect(() => criarEntrada({ tokenLocal })).toThrow(/token local/);
});

test('a chave tem 256 bits, vai no fragmento, vale 10 minutos e um uso', async () => {
  const r = relogio();
  const e = criarEntrada({ tokenLocal: TOKEN, agora: r.agora });
  const { chave, expiraEm } = e.novaChave();
  expect(Buffer.from(chave, 'base64url')).toHaveLength(32);
  expect(Date.parse(expiraEm) - r.agora()).toBe(10 * 60_000);
  const link = new URL(linkDeEntrada(4327, chave));
  expect([link.origin, link.pathname, link.search, link.hash]).toEqual(['http://127.0.0.1:4327', '/', '', `#entrar=${chave}`]);
  expect(await e.entrar(chave)).toHaveProperty('cookie');
  expect(await e.entrar(chave)).toMatchObject({ status: 403 });
  const outra = e.novaChave().chave;
  r.andar(VALIDADE_DA_CHAVE_MS);
  expect(await e.entrar(outra)).toMatchObject({ status: 403 });
});

test('duas trocas da mesma chave ao mesmo tempo: só uma entra', async () => {
  const e = criarEntrada({ tokenLocal: TOKEN, gravar: () => new Promise((ok) => setTimeout(ok, 5)) });
  const { chave } = e.novaChave();
  const rs = await Promise.all([e.entrar(chave), e.entrar(chave)]);
  expect(rs.filter((x) => 'cookie' in x)).toHaveLength(1);
});

test('o cookie é HttpOnly, SameSite=Strict, do caminho inteiro, por 30 dias, e nunca leva o token local', async () => {
  const e = criarEntrada({ tokenLocal: TOKEN });
  const r = await e.entrar(e.novaChave().chave);
  if ('erro' in r) throw new Error(r.erro);
  expect(r.cookie).toMatch(/^quadro_app_token=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=2592000$/);
  expect(r.cookie).not.toContain(TOKEN);
  // O token local, posto no cookie, não vale: ele é só do cabeçalho.
  expect(e.acesso({ cookie: `${COOKIE_DA_SESSAO}=${TOKEN}` })).toBeNull();
  expect(e.acesso({ authorization: `Bearer ${TOKEN}` })).toEqual({ por: 'token' });
  // E o cookie, posto no cabeçalho, também não.
  expect(e.acesso({ authorization: `Bearer ${r.cookie.split(';')[0]!.split('=')[1]}` })).toBeNull();
});

test('o cookie só vale com o nome e o valor exatos; com dois de mesmo nome, basta um conferir', async () => {
  const e = criarEntrada({ tokenLocal: TOKEN });
  const c = await entrar(e);
  const { cookie } = c;
  const valor = cookie.split('=')[1]!;
  expect(e.acesso(c)?.por).toBe('cookie');
  expect(e.acesso({ ...c, cookie: `tema=escuro; ${cookie} ; x=1` })?.por).toBe('cookie');
  expect(e.acesso({ ...c, cookie: `${COOKIE_DA_SESSAO}=${'b'.repeat(43)}; ${cookie}` })?.por).toBe('cookie');
  for (const ruim of ['', `${COOKIE_DA_SESSAO}=`, `${cookie}x`, `${COOKIE_DA_SESSAO}="${valor}"`, `Quadro_App_Token=${valor}`, `x${cookie}`, `outro=${valor}`, `${COOKIE_DA_SESSAO}=${valor.slice(1)}`]) {
    expect(e.acesso({ ...c, cookie: ruim }), ruim).toBeNull();
  }
  expect(valoresDoCookie('a=x; b=2; a=z', 'a')).toEqual(['x', 'z']);
});

test('o cookie sozinho não abre nada: falta o segredo da mesma sessão, exato, no cabeçalho', async () => {
  const e = criarEntrada({ tokenLocal: TOKEN });
  const [a, b] = [await entrar(e), await entrar(e)];
  const segredo = a['x-quadro-segredo'];
  expect(Buffer.from(segredo, 'base64url')).toHaveLength(32);
  expect(a.cookie).not.toContain(segredo);
  expect(e.acesso(a)).not.toBeNull();
  const id = a.cookie.split('=')[1]!;
  const ruins: IncomingHttpHeaders[] = [{ cookie: a.cookie }, { 'x-quadro-segredo': segredo }, { ...a, 'x-quadro-segredo': b['x-quadro-segredo'] }, { ...b, cookie: a.cookie }, { ...a, 'x-quadro-segredo': '' }, { ...a, 'x-quadro-segredo': `${segredo}x` }, { ...a, 'x-quadro-segredo': id }, { ...a, 'x-quadro-segredo': [segredo, segredo] }, { cookie: a.cookie, authorization: `Bearer ${segredo}` }];
  for (const ruim of ruins) expect([Object.keys(ruim), e.acesso(ruim)]).toEqual([Object.keys(ruim), null]);
});

test('bilhete: só com o cookie da sessão que pediu, naquele caminho exato, por 60 segundos, e some com a sessão', async () => {
  const r = relogio();
  const e = criarEntrada({ tokenLocal: TOKEN, agora: r.agora });
  const [a, b] = [await entrar(e), await entrar(e)];
  const alvo = '/api/assuntos/x/artefato?c=a.html';
  const bilhete = e.novoBilhete(sessaoDe(e, a), alvo);
  expect(Buffer.from(bilhete, 'base64url')).toHaveLength(32);
  const abre = (cookie: string | undefined, p: { bilhete: string; alvo: string }) => e.acesso(cookie ? { cookie } : {}, p) !== null;
  expect(abre(a.cookie, { bilhete, alvo })).toBe(true);
  // Vale mais de uma vez no prazo: o navegador pode repetir o pedido da imagem.
  expect(abre(a.cookie, { bilhete, alvo })).toBe(true);
  expect([abre(undefined, { bilhete, alvo }), abre(b.cookie, { bilhete, alvo }), abre(a.cookie, { bilhete: 'z'.repeat(43), alvo })]).toEqual([false, false, false]);
  for (const outro of ['/api/assuntos/x/artefato?c=b.html', '/api/assuntos/x/artefato', '/api/assuntos/y/artefato?c=a.html', `${alvo}&x=1`, '/api/quadro']) expect([outro, abre(a.cookie, { bilhete, alvo: outro })]).toEqual([outro, false]);
  r.andar(VALIDADE_DO_BILHETE_MS - 1);
  expect(abre(a.cookie, { bilhete, alvo })).toBe(true);
  r.andar(1);
  expect(abre(a.cookie, { bilhete, alvo })).toBe(false);
  const outro = e.novoBilhete(sessaoDe(e, a), alvo);
  await e.sair(sessaoDe(e, a));
  expect(abre(a.cookie, { bilhete: outro, alvo })).toBe(false);
});

test('bilhete: cada sessão tem um limite, o mais antigo sai, e uma não gasta o da outra', async () => {
  const e = criarEntrada({ tokenLocal: TOKEN });
  const [a, b] = [await entrar(e), await entrar(e)];
  const alvo = '/api/assuntos/x/artefato?c=a.html';
  const deB = e.novoBilhete(sessaoDe(e, b), alvo);
  const deA = Array.from({ length: MAX_BILHETES + 3 }, () => e.novoBilhete(sessaoDe(e, a), alvo));
  expect(deA.map((bilhete) => e.acesso({ cookie: a.cookie }, { bilhete, alvo }) !== null)).toEqual([...Array(3).fill(false), ...Array(MAX_BILHETES).fill(true)]);
  expect(e.acesso({ cookie: b.cookie }, { bilhete: deB, alvo })).not.toBeNull();
});

test('o bilhete sai do fim do endereço, e o resto fica como estava', () => {
  const b = 'B'.repeat(43);
  const ver = (alvo: string) => {
    const url = new URL(`http://127.0.0.1${alvo}`);
    return [tirarBilhete(url), `${url.pathname}${url.search}`];
  };
  for (const alvo of ['/api/x', '/api/x?c=docs%2Ftela.html', '/api/x?c=a&d=b']) expect(ver(comBilhete(alvo, b))).toEqual([{ bilhete: b, alvo }, alvo]);
  for (const alvo of ['/api/x', '/api/x?bilhete=curto', `/api/x?bilhete=${b}&c=1`, `/api/x?xbilhete=${b}`]) expect(ver(alvo)).toEqual([null, alvo]);
});

test('as chaves erradas são limitadas, o limite passa em um minuto, e a chave boa entra mesmo com ele estourado', async () => {
  const r = relogio();
  const e = criarEntrada({ tokenLocal: TOKEN, agora: r.agora });
  for (let i = 0; i < MAX_TENTATIVAS; i += 1) expect(await e.entrar('c'.repeat(43))).toMatchObject({ status: 403 });
  const { chave } = e.novaChave();
  expect(await e.entrar('c'.repeat(43))).toMatchObject({ status: 429 });
  expect(await e.entrar(chave)).toHaveProperty('cookie');
  // A mesma chave de novo já é errada, e o limite vale para ela.
  expect(await e.entrar(chave)).toMatchObject({ status: 429 });
  r.andar(60_000);
  expect(await e.entrar(chave)).toMatchObject({ status: 403 });
});

test('em disco fica só o hash, com 0600, e a sessão sobrevive ao reinício até vencer', async () => {
  const arquivo = path.join(await pastaTemp(), 'dados', 'sessoes.json');
  const c = await entrar(await abrirEntrada({ tokenLocal: TOKEN, arquivo }));
  const gravado = await fs.readFile(arquivo, 'utf8');
  expect(gravado).not.toContain(c.cookie.split('=')[1]);
  expect(gravado).not.toContain(c['x-quadro-segredo']);
  const [sessao] = (JSON.parse(gravado) as { sessoes: SessaoDoNavegador[] }).sessoes;
  expect([sessao!.hash, sessao!.segredo]).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/), expect.stringMatching(/^[0-9a-f]{64}$/)]);
  expect((await fs.stat(arquivo)).mode & 0o777).toBe(0o600);
  const reaberta = async () => (await abrirEntrada({ tokenLocal: TOKEN, arquivo })).acesso(c);
  expect((await reaberta())?.por).toBe('cookie');
  // Aberto para outros usuários, ou estragado: ninguém está dentro.
  await fs.chmod(arquivo, 0o644);
  expect(await reaberta()).toBeNull();
  await fs.chmod(arquivo, 0o600);
  // A sessão de uma versão que só tinha o cookie: a pessoa entra de novo.
  const { segredo: _, ...soCookie } = sessao!;
  await fs.writeFile(arquivo, JSON.stringify({ sessoes: [soCookie] }));
  expect(await reaberta()).toBeNull();
  await fs.writeFile(arquivo, '{"sessoes": [');
  expect(await reaberta()).toBeNull();
});

test('a sessão vence em 30 dias, e a que não conseguiu ser gravada não vale', async () => {
  const r = relogio();
  const e = criarEntrada({ tokenLocal: TOKEN, agora: r.agora });
  const c = await entrar(e);
  r.andar(VALIDADE_DA_SESSAO_MS);
  expect(e.acesso(c)).toBeNull();
  const semDisco = criarEntrada({ tokenLocal: TOKEN, gravar: () => Promise.reject(new Error('disco cheio')) });
  await expect(semDisco.entrar(semDisco.novaChave().chave)).rejects.toThrow('disco cheio');
});

test('no máximo 10 sessões: a mais antiga sai', async () => {
  const e = criarEntrada({ tokenLocal: TOKEN });
  const todas: Credencial[] = [];
  for (let i = 0; i <= MAX_SESSOES; i += 1) todas.push(await entrar(e));
  expect(todas.map((c) => e.acesso(c) !== null)).toEqual([false, ...Array.from({ length: MAX_SESSOES }, () => true)]);
});

test('sair de todos troca o token local, guarda o novo e derruba o que o antigo tinha aberto', async () => {
  const pasta = await pastaTemp();
  const arquivoToken = path.join(pasta, 'token-local');
  const e = await abrirEntrada({ tokenLocal: TOKEN, arquivo: path.join(pasta, 'sessoes.json'), arquivoToken });
  const autorizacao = { authorization: `Bearer ${TOKEN}` };
  const aberto = { derrubado: false, once: () => {}, destroy: () => (aberto.derrubado = true) };
  e.ligar(e.acesso(autorizacao), aberto as unknown as ServerResponse);
  // Uma sessão que entra ou sai não mexe no token nem no que ele abriu.
  await e.sair(sessaoDe(e, await entrar(e)));
  expect([e.acesso(autorizacao), aberto.derrubado]).toEqual([{ por: 'token' }, false]);
  await e.sairDeTodos();
  expect([e.acesso(autorizacao), aberto.derrubado]).toEqual([null, true]);
  const novo = (await fs.readFile(arquivoToken, 'utf8')).trim();
  expect(novo).not.toBe(TOKEN);
  expect(e.acesso({ authorization: `Bearer ${novo}` })).toEqual({ por: 'token' });
});

test('sair encerra só aquela sessão e derruba o que ela tinha aberto; sair de todos encerra tudo e as chaves pendentes', async () => {
  const e = criarEntrada({ tokenLocal: TOKEN });
  const [a, b] = [await entrar(e), await entrar(e)];
  const aberto = () => {
    const r = { derrubado: false, once: () => r, destroy: () => (r.derrubado = true) };
    return r;
  };
  const [deA, deB] = [aberto(), aberto()];
  const acessoA = e.acesso(a)!;
  e.ligar(acessoA, deA as unknown as ServerResponse);
  e.ligar(e.acesso(b), deB as unknown as ServerResponse);
  expect((await e.sair(acessoA.por === 'cookie' ? acessoA.sessao : '')).cookie).toMatch(/^quadro_app_token=; .*Max-Age=0$/);
  expect([e.acesso(a), e.acesso(b)?.por, deA.derrubado, deB.derrubado]).toEqual([null, 'cookie', true, false]);
  const pendente = e.novaChave().chave;
  expect(await e.sairDeTodos()).toBe(1);
  expect(e.acesso(b)).toBeNull();
  expect(deB.derrubado).toBe(true);
  expect(await e.entrar(pendente)).toMatchObject({ status: 403 });
});
