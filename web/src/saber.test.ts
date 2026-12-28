// Os grupos da lista por estado, o texto da versão e o aviso do navegador, com uma Notification API de mentira.

import { expect, test } from 'vitest';
import type { Assunto, Aviso, VersaoDoQuadro } from '../../compartilhado/tipos.ts';
import { agruparNaLista, grupoDoAssunto, podeAtualizar, situacaoDaVersao } from './saber/logica.ts';
import { avisoNoNavegador, criarAvisador, type ApiDeNotificacao } from './saber/avisos.ts';

const assunto = (id: string, mais: Partial<Assunto> = {}): Assunto =>
  ({ id, titulo: `Assunto ${id}`, estado: 'parada', aprovacoes: 0, prs: { total: 0, mergeados: 0 }, ultimaData: '2026-12-02T10:00:00Z', ...mais }) as Assunto;

test('cada assunto cai num grupo: precisa de você, pronto para revisar, rodando ou parado', () => {
  expect(grupoDoAssunto(assunto('a', { estado: 'esperando' }))).toBe('precisa');
  expect(grupoDoAssunto(assunto('a', { estado: 'trabalhando', aprovacoes: 1 }))).toBe('precisa');
  expect(grupoDoAssunto(assunto('a', { estado: 'trabalhando' }))).toBe('rodando');
  expect(grupoDoAssunto(assunto('a', { estado: 'parada', prs: { total: 2, mergeados: 1 } }))).toBe('pronto');
  expect(grupoDoAssunto(assunto('a', { estado: 'parada', prs: { total: 1, mergeados: 1 } }))).toBe('parado');
  expect(grupoDoAssunto(assunto('a', { estado: 'aguardando' }))).toBe('parado');
  // Máquina fora do ar: o último estado conhecido não diz que precisa de você agora.
  expect(grupoDoAssunto(assunto('a', { estado: 'esperando', foraDoAr: true }))).toBe('parado');
});

test('os grupos vêm na ordem de sempre, só os que têm assunto, e o mais recente primeiro', () => {
  const g = agruparNaLista([
    assunto('velho', { estado: 'esperando', ultimaData: '2026-12-01T10:00:00Z' }),
    assunto('parado'),
    assunto('novo', { estado: 'esperando', ultimaData: '2026-12-02T11:00:00Z' }),
    assunto('roda', { estado: 'trabalhando' }),
  ]);
  expect(g.map((x) => x.grupo)).toEqual(['precisa', 'rodando', 'parado']);
  expect(g[0]!.assuntos.map((a) => a.id)).toEqual(['novo', 'velho']);
  expect(g[0]!.rotulo).toBe('Precisa de você');
});

const versao = (mais: Partial<VersaoDoQuadro> = {}): VersaoDoQuadro => ({
  maquina: 'Servidor',
  simular: false,
  commit: 'a'.repeat(40),
  checkout: 'a'.repeat(40),
  data: '2026-12-01T10:00:00-03:00',
  branch: 'main',
  atras: 0,
  alteracoes: 0,
  erroBusca: null,
  reinicio: 'systemd',
  impedimento: null,
  atualizando: false,
  ultima: null,
  ...mais,
});

test('a situação da versão: em dia, commits atrás, sem busca, falta reiniciar à mão e o que impede', () => {
  expect(situacaoDaVersao(versao())).toMatchObject({ texto: 'em dia', tom: 'ok' });
  expect(situacaoDaVersao(versao({ atras: 3 }))).toMatchObject({ texto: '3 commits atrás', tom: 'aviso' });
  expect(situacaoDaVersao(versao({ atras: 1 }))).toMatchObject({ texto: '1 commit atrás' });
  expect(situacaoDaVersao(versao({ atras: null }))).toMatchObject({ texto: 'sem saber da origin/main', tom: 'neutro' });
  expect(situacaoDaVersao(versao({ erroBusca: 'sem rede', atras: 2 })).nota).toMatch(/sem rede/);
  const manual = situacaoDaVersao(versao({ reinicio: 'manual', checkout: 'b'.repeat(40) }));
  expect(manual.texto).toBe('atualizado');
  expect(manual.nota).toMatch(/reinicie o servidor do Quadro/);
  expect(situacaoDaVersao(versao({ atualizando: true })).texto).toBe('atualizando…');
  expect(situacaoDaVersao(versao({ ultima: { em: 'x', ok: false, mensagem: 'O build falhou: erro TS' } })).nota).toMatch(/build falhou/);
});

test('"Atualizar" só aparece com commits atrás, sem impedimento, sem outra atualização e com a máquina ligada', () => {
  expect(podeAtualizar(versao({ atras: 2 }), true)).toBe(true);
  expect(podeAtualizar(versao({ atras: 0 }), true)).toBe(false);
  expect(podeAtualizar(versao({ atras: 2, impedimento: 'branch x' }), true)).toBe(false);
  expect(podeAtualizar(versao({ atras: 2, atualizando: true }), true)).toBe(false);
  expect(podeAtualizar(versao({ atras: 2 }), false)).toBe(false);
});

const aviso = (mais: Partial<Aviso> = {}): Aviso => ({ seq: 1, em: '2026-12-02T12:00:00Z', tipo: 'assunto-esperando', maquina: 'Servidor', chave: 'assunto:s1', titulo: 'Esperando você', texto: 'Corrigir o link do rastreio', assuntoId: 's1', ...mais });

function apiFalsa(permissao: NotificationPermission = 'granted') {
  const criadas: { titulo: string; corpo: string; tag: string; clicar: () => void }[] = [];
  const api: ApiDeNotificacao = {
    permissao: () => permissao,
    pedir: async () => (permissao = 'granted'),
    criar: (titulo, o, aoClicar) => void criadas.push({ titulo, corpo: o.body, tag: o.tag, clicar: aoClicar }),
  };
  return { api, criadas };
}

test('o aviso do navegador sai só com a permissão, os avisos ligados e a aba fora de vista', () => {
  const { api, criadas } = apiFalsa();
  const abertos: Aviso[] = [];
  let vista = { escondida: true, focada: false };
  const avisador = criarAvisador({ api, ligado: () => true, vista: () => vista, aoAbrir: (a) => abertos.push(a), focar: () => {} });
  expect(avisador.receber(aviso())).toBe(true);
  expect(criadas[0]).toMatchObject({ titulo: 'Esperando você · Servidor', corpo: 'Corrigir o link do rastreio', tag: 'quadro:Servidor:assunto:s1' });
  criadas[0]!.clicar();
  expect(abertos).toHaveLength(1);
  // Com a aba à vista e com o foco, não: a pessoa já está olhando.
  vista = { escondida: false, focada: true };
  expect(avisador.receber(aviso({ seq: 2 }))).toBe(false);
  // À vista mas sem foco (outra janela na frente): avisa.
  vista = { escondida: false, focada: false };
  expect(avisador.receber(aviso({ seq: 3 }))).toBe(true);
  // O mesmo seq não avisa duas vezes.
  expect(avisador.receber(aviso({ seq: 3 }))).toBe(false);
});

test('sem permissão, desligado ou sem a API, nada sai', () => {
  for (const permissao of ['default', 'denied'] as const) {
    const { api, criadas } = apiFalsa(permissao);
    criarAvisador({ api, ligado: () => true, vista: () => ({ escondida: true, focada: false }), aoAbrir: () => {}, focar: () => {} }).receber(aviso());
    expect(criadas).toHaveLength(0);
  }
  const { api, criadas } = apiFalsa();
  criarAvisador({ api, ligado: () => false, vista: () => ({ escondida: true, focada: false }), aoAbrir: () => {}, focar: () => {} }).receber(aviso());
  expect(criadas).toHaveLength(0);
  expect(criarAvisador({ api: null, ligado: () => true, vista: () => ({ escondida: true, focada: false }), aoAbrir: () => {}, focar: () => {} }).receber(aviso())).toBe(false);
});

test('o texto do aviso por tipo', () => {
  expect(avisoNoNavegador(aviso({ tipo: 'limite', titulo: 'Sem limite', texto: 'Loja', chave: 'limite:a1' }))).toEqual({ titulo: 'Sem limite · Servidor', corpo: 'Loja', tag: 'quadro:Servidor:limite:a1' });
});
