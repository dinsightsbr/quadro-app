// A paleta de cor do assunto: cada cor tem os tons nos dois temas, e o texto do cartão continua legível sobre ela.

// Fica ao lado dos testes do servidor porque lê o CSS com o Node: o tsconfig da interface não traz os tipos
// dele, e o Vitest entrega vazio um CSS importado (mesmo com ?raw).

import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { CORES_ASSUNTO, corValida, ROTULO_COR } from '../compartilhado/cores.ts';
import { tomDoAssunto, varsDaCor } from '../web/src/comum/formatos.ts';

const estilo = (arquivo: string) => fs.readFileSync(path.join(import.meta.dirname, '..', 'web', 'src', 'estilo', arquivo), 'utf8');
const css = estilo('tokens.css');
const app = estilo('app.css');
/** As declarações de uma regra do app.css, pelo seletor exato (lá cada regra ocupa uma linha). */
function regra(seletor: string): Record<string, string> {
  const linha = app.split('\n').find((l) => l.startsWith(`${seletor} {`));
  if (!linha) throw new Error(`não achei a regra "${seletor}" no app.css`);
  return Object.fromEntries([...linha.slice(linha.indexOf('{') + 1, linha.lastIndexOf('}')).matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map((d) => [d[1]!, d[2]!.trim()]));
}
/** Os três blocos de tokens: escuro (padrão), claro pelo sistema e claro por data-theme. */
const [escuro, claro, claroManual] = [...css.matchAll(/:root[^{]*\{([^}]*)\}/g)].map((m) => Object.fromEntries([...m[1]!.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((t) => [t[1]!, t[2]!.trim()]))) as [Record<string, string>, Record<string, string>, Record<string, string>];

/** Uma cor: o hexadecimal de um token ou os três canais já calculados. */
type Cor = string | number[];
const rgb = (cor: Cor) => (typeof cor === 'string' ? [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16)) : cor);
const luminancia = (cor: Cor) => {
  const [r, g, b] = rgb(cor).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contraste = (a: Cor, b: Cor) => {
  const [maior, menor] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (maior! + 0.05) / (menor! + 0.05);
};
/** `parte` da cor `a` sobre a cor `b`, como o color-mix(in srgb) e a transparência fazem. */
const misturar = (a: Cor, b: Cor, parte: number) => rgb(a).map((v, i) => v * parte + rgb(b)[i]! * (1 - parte));
/** O token de um `var(--token)`; undefined para qualquer outro valor. */
const tokenDe = (valor: string | undefined) => /^var\((--[\w-]+)\)$/.exec(valor ?? '')?.[1];
const distancia = (a: Cor, b: Cor) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]!));

test('a paleta tem oito cores com rótulo, e só elas valem', () => {
  expect(CORES_ASSUNTO).toHaveLength(8);
  expect(new Set(CORES_ASSUNTO.map((c) => ROTULO_COR[c])).size).toBe(8);
  expect(corValida('verde')).toBe('verde');
  for (const ruim of ['fucsia', '', '#ff0000', 'Verde', null, undefined, 7, {}]) expect(corValida(ruim)).toBeNull();
});

test('a cor vira variáveis CSS só quando é da paleta', () => {
  expect(varsDaCor('verde')).toEqual({ '--q': 'var(--q-verde)', '--qbg': 'var(--q-verde-bg)' });
  expect(tomDoAssunto('azul')).toBe('var(--q-azul)');
  for (const ruim of [null, undefined, 'fucsia', 'x); background: url(//fora']) {
    expect(varsDaCor(ruim)).toEqual({});
    expect(tomDoAssunto(ruim)).toBeNull();
  }
});

test('cada cor tem o tom e o fundo nos três blocos de tema, e o tema claro é igual nos dois', () => {
  for (const tema of [escuro, claro, claroManual]) {
    for (const nome of [...CORES_ASSUNTO.flatMap((c) => [`--q-${c}`, `--q-${c}-bg`]), '--warn-q']) expect([nome, tema[nome]]).toEqual([nome, expect.stringMatching(/^#[0-9a-f]{6}$/)]);
  }
  expect(claroManual).toEqual(claro);
});

/** As regras do app.css que dão cor ao texto do cartão: título (herda do body), estado, aviso de permissão, objetivo, "agora" e rodapé. */
const TEXTO_DO_CARTAO = ['body', '.st', '.st.run', '.st.wait', '.st.queue', '.apv', '.gl', '.ngoal p', '.nnow', '.nfoot'];

test.each([['escuro', escuro], ['claro', claro]])('tema %s: o texto do cartão tem contraste de pelo menos 4,5 sobre cada cor', (_nome, tema) => {
  // A cor de cada texto sai do app.css, já com as trocas do cartão com cor: o .topic.cor sobe o texto fraco um
  // tom e dá ao aviso um tom próprio. Se uma troca sair de lá, ou um texto mudar de cor, este teste acompanha.
  const trocas = regra('.topic.cor');
  for (const seletor of TEXTO_DO_CARTAO) {
    const usado = tokenDe(regra(seletor).color);
    expect([seletor, usado]).toEqual([seletor, expect.stringMatching(/^--/)]);
    const token = tokenDe(trocas[usado!]) ?? usado!;
    for (const c of CORES_ASSUNTO) {
      const valor = contraste(tema[token]!, tema[`--q-${c}-bg`]!);
      expect([c, seletor, token, valor >= 4.5 ? 'ok' : valor.toFixed(2)]).toEqual([c, seletor, token, 'ok']);
    }
  }
});

// De longe, o cartão que precisa da pessoa tem o fundo puxado para o âmbar (estilo/cartao.css). O estado ("Precisa de
// você", na cor do aviso) e o título continuam legíveis sobre ele, também no cartão com cor (que troca o aviso por
// --warn-q).
test.each([['escuro', escuro], ['claro', claro]])('tema %s: de longe, o texto do cartão que precisa da pessoa tem contraste de pelo menos 4,5 sobre o fundo âmbar', (_nome, tema) => {
  const linha = estilo('cartao.css').split('\n').find((l) => l.startsWith('.longe .node.pede {'));
  const m = /background: color-mix\(in srgb, var\(--warn\) (\d+)%, var\(--surface\)\);/.exec(linha ?? '');
  expect(m, 'a regra do fundo âmbar de longe').not.toBeNull();
  const parte = Number(m![1]) / 100;
  for (const aviso of ['--warn', '--warn-q']) {
    const fundo = misturar(tema[aviso]!, tema['--surface']!, parte);
    for (const texto of ['--ink', aviso]) {
      const valor = contraste(tema[texto]!, fundo);
      expect([aviso, texto, valor >= 4.5 ? 'ok' : valor.toFixed(2)]).toEqual([aviso, texto, 'ok']);
    }
  }
});

/** O fundo da sigla da conta numa regra do app.css: uma parte da cor da conta sobre um token ou, com `transparent`, sobre o que estiver por baixo (base null). */
function fundoDaSigla(seletor: string): { parte: number; base: string | null } | null {
  if (!app.split('\n').some((l) => l.startsWith(`${seletor} {`))) return null;
  const m = /^color-mix\(in srgb, var\(--c\) (\d+)%, (?:transparent|var\((--[\w-]+)\))\)$/.exec(regra(seletor).background ?? '');
  if (!m) throw new Error(`não sei ler o fundo da sigla em "${seletor}"`);
  return { parte: Number(m[1]) / 100, base: m[2] ?? null };
}

test.each([['escuro', escuro], ['claro', claro]])('tema %s: a cor do assunto não tira contraste da sigla da conta', (_nome, tema) => {
  // A sigla (.av) é a marca da conta: a cor da conta sobre um fundo com uma parte dela. Ela fica fora da promessa
  // de 4,5 (no tema claro já não chega lá no cartão sem cor), mas o cartão com cor não pode deixá-la pior.
  const semCor = fundoDaSigla('.av')!;
  const comCor = fundoDaSigla('.topic.cor .av') ?? semCor;
  const contas = Object.keys(tema).filter((t) => t.startsWith('--a-'));
  // As seis de assinatura e do app, mais a da conta API.
  expect(contas).toHaveLength(7);
  for (const conta of contas) {
    const noCartaoSemCor = contraste(tema[conta]!, misturar(tema[conta]!, tema[semCor.base ?? '--surface']!, semCor.parte));
    for (const c of CORES_ASSUNTO) {
      const valor = contraste(tema[conta]!, misturar(tema[conta]!, tema[comCor.base ?? `--q-${c}-bg`]!, comCor.parte));
      expect([c, conta, valor >= noCartaoSemCor - 0.01 ? 'ok' : `${valor.toFixed(2)} contra ${noCartaoSemCor.toFixed(2)} sem cor`]).toEqual([c, conta, 'ok']);
    }
  }
});

test.each([['escuro', escuro], ['claro', claro]])('tema %s: os fundos se distinguem entre si e do cartão sem cor', (_nome, tema) => {
  const fundos = CORES_ASSUNTO.map((c) => [c, tema[`--q-${c}-bg`]!] as const);
  for (const [c, fundo] of fundos) {
    expect([c, distancia(fundo, tema['--surface']!) >= 20]).toEqual([c, true]);
    for (const [outra, outro] of fundos) if (outra !== c) expect([c, outra, distancia(fundo, outro) >= 11]).toEqual([c, outra, true]);
  }
});

test('a amostra "Sem cor" não depende de --q, que só existe onde há cor', () => {
  // Uma declaração com var() de variável que não existe cai inteira. Com o `border` da .amostra assim, a Para "Sem cor"
  // do painel ter contorno, ela tem de repor, por inteiro, tudo o que a .amostra tira de --q.
  const [amostra, semCor] = [regra('.amostra'), regra('.amostra.sem')];
  const tiradasDeQ = Object.keys(amostra).filter((p) => amostra[p]!.includes('var(--q)'));
  expect(tiradasDeQ).toEqual(['border', 'background']);
  for (const p of tiradasDeQ) {
    expect(semCor, `.amostra.sem precisa repor "${p}" por inteiro`).toHaveProperty([p]);
    expect(semCor[p]).not.toContain('var(--q)');
  }
});

// ---------- cor do grupo (a área do repositório) ----------

/** O fundo do grupo com cor, como o app.css o faz: uma parte (--gq, de cada tema) do tom forte sobre o fundo do quadro. */
function fundoDoGrupo(tema: Record<string, string>, c: string): number[] {
  expect(regra('.region.cor').background).toBe('color-mix(in srgb, var(--q) var(--gq), transparent)');
  const parte = /^(\d+)%$/.exec(tema['--gq'] ?? '');
  if (!parte) throw new Error('falta o token --gq, em porcentagem');
  return misturar(tema[`--q-${c}`]!, tema['--bg']!, Number(parte[1]) / 100);
}

test('o fundo do grupo com cor é uma cor chapada: sem gradiente, sombra, desfoque nem filtro', () => {
  for (const seletor of ['.region.cor', '.longe .region.cor']) {
    const texto = Object.entries(regra(seletor)).map(([p, v]) => `${p}: ${v}`).join('; ');
    expect([seletor, /gradient|shadow|blur|filter/.test(texto)]).toEqual([seletor, false]);
  }
  expect(regra('.region.cor')['border-color']).toContain('var(--q)');
  expect(claroManual['--gq']).toBe(claro['--gq']);
});

test.each([['escuro', escuro], ['claro', claro]])('tema %s: o nome e a contagem do grupo têm contraste de pelo menos 4,5 sobre cada cor', (_nome, tema) => {
  // Como no cartão: a cor de cada texto sai do app.css, já com as trocas que o grupo com cor faz no rótulo.
  const trocas = regra('.region.cor .rl');
  for (const seletor of ['.rl', '.rl small']) {
    const usado = tokenDe(regra(seletor).color);
    expect([seletor, usado]).toEqual([seletor, expect.stringMatching(/^--/)]);
    const token = tokenDe(trocas[usado!]) ?? usado!;
    for (const c of CORES_ASSUNTO) {
      const valor = contraste(tema[token]!, fundoDoGrupo(tema, c));
      expect([c, seletor, token, valor >= 4.5 ? 'ok' : valor.toFixed(2)]).toEqual([c, seletor, token, 'ok']);
    }
  }
});

test.each([['escuro', escuro], ['claro', claro]])('tema %s: os fundos dos grupos são bem diferentes entre si, do quadro e dos cartões de dentro', (_nome, tema) => {
  const fundos = CORES_ASSUNTO.map((c) => [c, fundoDoGrupo(tema, c)] as const);
  for (const [c, fundo] of fundos) {
    // Do quadro sem cor, do cartão sem cor e do cartão com a mesma cor (que não pode sumir dentro do grupo).
    for (const outro of ['--bg', '--surface', `--q-${c}-bg`]) expect([c, outro, distancia(fundo, tema[outro]!) >= 15 ? 'ok' : distancia(fundo, tema[outro]!).toFixed(1)]).toEqual([c, outro, 'ok']);
    for (const [outra, outro] of fundos) if (outra !== c) expect([c, outra, distancia(fundo, outro) >= 11 ? 'ok' : distancia(fundo, outro).toFixed(1)]).toEqual([c, outra, 'ok']);
  }
});
