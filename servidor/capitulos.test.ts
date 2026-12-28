import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp, UUID_A } from '../testes/apoio.ts';
import { capitulosDoAssunto, faixaDe } from './capitulos.ts';
import { Estado } from './estado.ts';
import type { ResumoSessao } from './transcricao.ts';

const resumo = (capitulos: { inicio: number; em: string | null; titulo: string | null; mensagens: number }[]) => ({ capitulos, consumido: 5000 }) as unknown as ResumoSessao;
const DOIS = resumo([
  { inicio: 0, em: '2026-11-25T10:00:00.000Z', titulo: 'Arrume o login', mensagens: 8 },
  { inicio: 3000, em: '2026-11-25T11:00:00.000Z', titulo: null, mensagens: 2 },
]);

test('sem marcas, os capítulos são os da transcrição', () => {
  const caps = capitulosDoAssunto(DOIS, {});
  expect(caps.map((c) => [c.indice, c.titulo, c.inicio, c.mensagens, c.compactado, c.manual])).toEqual([
    [0, 'Arrume o login', 0, 8, false, false],
    [1, 'Depois da compactação', 3000, 2, true, false],
  ]);
  expect(faixaDe(caps, 0, 5000)).toEqual({ inicio: 0, fim: 3000 });
  expect(faixaDe(caps, 1, 5000)).toEqual({ inicio: 3000, fim: 5000 });
  expect(faixaDe(caps, 2, 5000)).toBeNull();
});

test('a marca da pessoa parte o capítulo em dois, e a contagem de mensagens deixa de valer nos dois lados', () => {
  const caps = capitulosDoAssunto(DOIS, { capitulos: [{ pos: 1200, em: '2026-11-25T10:30:00.000Z', titulo: 'Testes do login' }, { pos: 3000, em: 'x' }, { pos: 0, em: 'x' }] });
  expect(caps.map((c) => [c.indice, c.titulo, c.inicio, c.mensagens, c.manual])).toEqual([
    [0, 'Arrume o login', 0, null, false],
    [1, 'Testes do login', 1200, null, true],
    [2, 'Depois da compactação', 3000, 2, false],
  ]);
  expect(capitulosDoAssunto(DOIS, { capitulos: [{ pos: 5000, em: 'x' }] }).at(-1)).toMatchObject({ titulo: 'Novo capítulo', inicio: 5000, manual: true });
  // Marca além do que o índice já leu: a faixa não fica negativa.
  expect(faixaDe(capitulosDoAssunto(DOIS, { capitulos: [{ pos: 6000, em: 'x' }] }), 2, 5000)).toEqual({ inicio: 6000, fim: 6000 });
});

test('o título editado vence o da transcrição e o da marca', () => {
  const caps = capitulosDoAssunto(DOIS, { capitulos: [{ pos: 1200, em: 'x', titulo: 'Da marca' }], titulosCapitulos: { '0': 'Editado', '1200': 'Também editado' } });
  expect(caps.map((c) => c.titulo)).toEqual(['Editado', 'Também editado', 'Depois da compactação']);
});

test('sessão do Quadro sem transcrição tem o capítulo "Início"; sessão de fora sem transcrição não tem nenhum', () => {
  expect(capitulosDoAssunto(null, {})).toEqual([]);
  const caps = capitulosDoAssunto(null, { sdk: { cwd: '/r/loja' }, pendente: { cwd: '/r/loja', repo: 'acme/loja', branch: 'b', contaId: 'A1', criadoEm: '2026-11-25T10:00:00.000Z' } });
  expect(caps).toEqual([{ indice: 0, titulo: 'Início', inicioEm: '2026-11-25T10:00:00.000Z', mensagens: null, compactado: false, manual: false, inicio: 0 }]);
});

test('o estado guarda o vínculo da sessão, as marcas e os títulos', async () => {
  const arquivo = path.join(await pastaTemp(), 'estado.json');
  const estado = await Estado.abrir(arquivo);
  const agora = new Date('2026-11-25T10:00:00.000Z');
  await estado.criarSessao(UUID_A, { objetivo: 'Arrumar o login', pai: 'pai-1', pendente: { cwd: '/r/wt', repo: 'acme/loja', branch: 'assunto/x', contaId: 'A1', criadoEm: agora.toISOString() }, sdk: { cwd: '/r/wt', modo: 'default', bifurcarDe: 'pai-1' } }, agora);
  await estado.atualizarSessao(UUID_A, { iniciada: true, modeloEmUso: 'claude-haiku-5-5', bifurcarDe: undefined });
  await estado.atualizarSessao('sem-sessao', { iniciada: true });
  await estado.marcarCapitulo(UUID_A, 1200, agora);
  await estado.marcarCapitulo(UUID_A, 1200, agora);
  await estado.titularCapituloAberto(UUID_A, 'Testes do login');
  await estado.titularCapituloAberto(UUID_A, 'não troca');
  await estado.titularCapitulo(UUID_A, 0, ' Começo ');
  await estado.titularCapitulo(UUID_A, 1200, 'x');
  await estado.titularCapitulo(UUID_A, 1200, '');
  const relido = (await Estado.abrir(arquivo)).obter(UUID_A);
  expect(relido).toMatchObject({ objetivo: 'Arrumar o login', objetivoEm: agora.toISOString(), pai: 'pai-1', contaAtual: 'A1' });
  expect(relido.sdk).toEqual({ cwd: '/r/wt', modo: 'default', iniciada: true, modeloEmUso: 'claude-haiku-5-5' });
  expect(relido.capitulos).toEqual([{ pos: 1200, em: agora.toISOString(), titulo: 'Testes do login' }]);
  expect(relido.titulosCapitulos).toEqual({ '0': 'Começo' });
  expect((await Estado.abrir(arquivo)).obter('sem-sessao')).toEqual({});
});
