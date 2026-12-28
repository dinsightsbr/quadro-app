import { expect, test } from 'vitest';
import { CABECALHOS_DE_SEGURANCA, DIRETIVAS_CSP, POLITICA_CSP } from './csp.ts';

const diretivas = () => new Map(POLITICA_CSP.split(';').map((d) => d.trim().split(/\s+/)).map(([nome, ...valores]) => [nome!, valores]));

test('a política é a estrita, sem script inline, eval nem origem de fora', () => {
  const d = diretivas();
  expect(d.get('default-src')).toEqual(["'self'"]);
  expect(d.get('script-src')).toEqual(["'self'"]);
  expect(d.get('connect-src')).toEqual(["'self'"]);
  expect(d.get('font-src')).toEqual(["'self'"]);
  expect(d.get('img-src')).toEqual(["'self'", 'data:', 'blob:']);
  expect(d.get('frame-ancestors')).toEqual(["'none'"]);
  expect(d.get('base-uri')).toEqual(["'none'"]);
  expect(d.get('form-action')).toEqual(["'self'"]);
  expect(d.get('object-src')).toEqual(["'none'"]);
  expect(d.get('worker-src')).toEqual(["'self'"]);
  expect(d.get('manifest-src')).toEqual(["'self'"]);
});

test('nenhuma diretiva aceita unsafe-eval, http(s) de fora ou curinga', () => {
  for (const [nome, valores] of diretivas()) {
    for (const v of valores) {
      expect([nome, v]).not.toEqual([nome, "'unsafe-eval'"]);
      expect([nome, /^(https?:|\*|ws:|wss:)/.test(v)]).toEqual([nome, false]);
    }
  }
});

// O `style={…}` do React passa pelo CSSOM (`elemento.style.x = …`), que a CSP não barra: o estilo fica estrito, sem
// `'unsafe-inline'`. O que ela barra é o `style="…"` e o `<style>` de HTML injetado.
test('nem script nem estilo inline: nenhuma diretiva leva unsafe-inline', () => {
  const d = diretivas();
  for (const [nome, valores] of d) expect([nome, valores.includes("'unsafe-inline'")]).toEqual([nome, false]);
  expect(d.get('style-src')).toEqual(["'self'"]);
  expect(d.get('style-src-elem')).toEqual(["'self'"]);
  expect(DIRETIVAS_CSP['style-src-attr']).toBeUndefined();
});

test('os cabeçalhos de segurança levam a política, o nosniff e o no-referrer', () => {
  expect(CABECALHOS_DE_SEGURANCA).toEqual({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': POLITICA_CSP,
  });
});
