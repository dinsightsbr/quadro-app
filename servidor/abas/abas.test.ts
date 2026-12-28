// As abas Decisões e Artefatos da conversa: o que sai dos eventos do fio, a leitura da transcrição que só relê o que
// cresceu, e a rota dos bytes (caminho fora da pasta, link, extensão, tamanho). Tudo em pastas temporárias, com
// transcrições sintéticas.

import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { EventoFio } from '../../compartilhado/tipos.ts';
import { emLinhas, pastaTemp, sessaoSintetica } from '../../testes/apoio.ts';
import { cspDoArtefato, lerArtefato, MAX_BYTES_DO_ARTEFATO } from './arquivo.ts';
import { LeitorDasAbas } from './leitor.ts';
import { artefatosDosMarcos, caminhoNaRaiz, decisoesDosMarcos, extrator, type Marco } from './montar.ts';

const bloco = (lingua: string, o: unknown) => `\`\`\`${lingua}\n${JSON.stringify(o)}\n\`\`\``;
const DECISAO = { titulo: 'Onde guardar o mapa das regras', opcoes: ['docs/regras.md', 'Comentário no PR'], escolhida: 'docs/regras.md', porque: 'Já existe a pasta docs/.' };
const PERGUNTA = { titulo: 'Sigo para os apps?', opcoes: ['Seguir para os apps', 'Esperar'], padrao: 'Seguir para os apps' };

let n = 0;
const ev = (corpo: object, em = `2026-12-10T08:${String(10 + n).padStart(2, '0')}:00.000Z`): EventoFio => ({ id: `e${n++}`, pos: n, em, ...corpo }) as EventoFio;
const doClaude = (txt: string, registros?: object) => ev({ k: 'a', txt, cortado: false, ...(registros ? { registros } : {}) });
const marcosDe = (eventos: EventoFio[]): Marco[] => {
  const tirar = extrator({ doDono: (e) => e.k === 'u' });
  return eventos.flatMap(tirar);
};

test('a decisão registrada vai para "o Claude decidiu"; registrada de novo, troca a anterior e conta a mudança', () => {
  const d = { titulo: DECISAO.titulo, opcoes: DECISAO.opcoes, escolhida: 0, porque: DECISAO.porque, por: 'claude' as const };
  const marcos = marcosDe([
    doClaude('Guardei.', { decisoes: [d], artefatos: [] }),
    doClaude('Outra.', { decisoes: [{ titulo: 'Biblioteca de datas', opcoes: ['Manter date-fns', 'Trocar por Temporal'], escolhida: 0, porque: null, por: 'claude' }], artefatos: [] }),
  ]);
  const r = decisoesDosMarcos(marcos);
  expect(r.doClaude.map((x) => x.titulo)).toEqual(['Biblioteca de datas', DECISAO.titulo]);
  expect(r.doClaude[1]).toMatchObject({ origem: 'registro', opcoes: DECISAO.opcoes, escolhida: 0, porque: DECISAO.porque, mutavel: true });
  expect(r.doDono).toEqual([]);

  // A pessoa pede a outra opção, e a sessão registra de novo com `por: dono`: a decisão muda de grupo, com a nova escolha.
  const depois = decisoesDosMarcos([...marcos, ...marcosDe([doClaude('Mudei.', { decisoes: [{ ...d, escolhida: 1, por: 'dono' }], artefatos: [] })])]);
  expect(depois.doClaude.map((x) => x.titulo)).toEqual(['Biblioteca de datas']);
  expect(depois.doDono).toEqual([expect.objectContaining({ titulo: DECISAO.titulo, escolhida: 1, mudancas: 1, mutavel: true })]);
});

test('o mesmo registro visto duas vezes (na transcrição e ao vivo) é uma decisão só, sem mudança', () => {
  const d = { titulo: DECISAO.titulo, opcoes: DECISAO.opcoes, escolhida: 0, porque: null, por: 'claude' as const };
  const r = decisoesDosMarcos(marcosDe([doClaude('a', { decisoes: [d], artefatos: [] }), doClaude('a', { decisoes: [d], artefatos: [] })]));
  expect(r.doClaude).toHaveLength(1);
  expect(r.doClaude[0]!.mudancas).toBeUndefined();
});

test('o AskUserQuestion respondido e o pedido de permissão decidido entram em "você decidiu"; o pendente não', () => {
  const pergunta = { perguntas: [{ texto: 'Qual escopo?', titulo: 'Escopo', varias: false, opcoes: [{ rotulo: 'Portal e apps', descricao: null }, { rotulo: 'Só o portal', descricao: null }] }] };
  const marcos = marcosDe([
    ev({ k: 't', txt: 'Pergunta', ferramenta: 'AskUserQuestion', pergunta, respostas: { 'Qual escopo?': 'Só o portal' } }),
    ev({ k: 'p', txt: 'Bash npm test', ferramenta: 'Bash', pedidoId: 'p1', situacao: 'aprovado' }),
    ev({ k: 'p', txt: 'Bash rm -rf dist', ferramenta: 'Bash', pedidoId: 'p2', situacao: 'negado' }),
    ev({ k: 'p', txt: 'Bash git push', ferramenta: 'Bash', pedidoId: 'p3', situacao: 'pendente' }),
    ev({ k: 'p', txt: 'Bash ls', ferramenta: 'Bash', pedidoId: 'p4', situacao: 'cancelado' }),
  ]);
  const r = decisoesDosMarcos(marcos);
  expect(r.doDono.map((d) => [d.origem, d.titulo, d.opcoes[d.escolhida ?? -1], d.mutavel])).toEqual([
    ['permissao', 'Bash · rm -rf dist', 'Negar', false],
    ['permissao', 'Bash · npm test', 'Aprovar', false],
    ['pergunta', 'Qual escopo?', 'Só o portal', true],
  ]);
});

test('os artefatos saem das gravações e dos registros: só dentro da pasta, só as extensões da lista, um por arquivo', () => {
  const pasta = { cwd: '/w/loja/apps', raiz: '/w/loja' };
  const gravou = (arquivo: string, extra: object = {}) => ev({ k: 't', txt: `Write ${arquivo}`, ferramenta: 'Write', gravou: arquivo, ...extra });
  const marcos = marcosDe([
    gravou('/w/loja/docs/tela.html'),
    gravou('rascunho.svg'),
    gravou('/w/loja/src/regras.ts'),
    gravou('/w/outra/segredo.html'),
    gravou('../../fora.md'),
    gravou('/w/loja/.git/x.md'),
    gravou('/w/loja/docs/falhou.html', { resultado: 'erro' }),
    gravou('/w/loja/docs/tela.html'),
    doClaude('Pronto.', { decisoes: [], artefatos: [{ arquivo: '../docs/tela.html', titulo: 'Tela de agendamento' }, { arquivo: 'capturas/portal.png', titulo: null }] }),
  ]);
  const lista = artefatosDosMarcos(marcos, pasta);
  expect(lista.map((a) => [a.caminho, a.tipo, a.origem, a.titulo])).toEqual([
    // Os dois registrados na mesma mensagem ficam na ordem em que a sessão os apresentou.
    ['docs/tela.html', 'html', 'registrado', 'Tela de agendamento'],
    ['apps/capturas/portal.png', 'imagem', 'registrado', null],
    ['apps/rascunho.svg', 'svg', 'gravado', null],
  ]);
  // Sem pasta nesta máquina, nada.
  expect(artefatosDosMarcos(marcos, null).length).toBe(0);
});

test('o caminho do artefato nunca sai da raiz', () => {
  expect(caminhoNaRaiz('/w/loja/a/b.html', '/w/loja', '/w/loja')).toBe('a/b.html');
  expect(caminhoNaRaiz('a/../b.md', '/w/loja', '/w/loja')).toBe('b.md');
  for (const ruim of ['/w/lojaX/a.html', '/w/a.html', '../a.html', '/w/loja', 'a/../../b.html', 'a\0.html', '', '/w/loja/.git/hooks/x.md', 'a.txt']) expect(caminhoNaRaiz(ruim, '/w/loja', '/w/loja'), ruim).toBeNull();
});

test('o leitor lê a transcrição inteira uma vez e depois só o que cresceu; a gravação que falhou não é artefato', async () => {
  const dir = await pastaTemp();
  const arquivo = path.join(dir, 's.jsonl');
  const s = sessaoSintetica({ cwd: '/w/loja' });
  const linhas = [
    s.usuario('Monte a tela de agendamento.'),
    s.assistente({ ferramenta: { nome: 'Write', id: 't1', input: { file_path: '/w/loja/docs/tela.html', content: '<h1>x</h1>' } } }),
    s.resultado('ok', { id: 't1' }),
    s.assistente({ ferramenta: { nome: 'Write', id: 't2', input: { file_path: '/w/loja/docs/negada.html', content: 'x' } } }),
    s.resultado('negado', { id: 't2', erro: true }),
    s.assistente({ texto: `Guardei o mapa.\n\n${bloco('decisao', DECISAO)}` }),
    s.assistente({ texto: bloco('pergunta', PERGUNTA) }),
  ];
  await fs.writeFile(arquivo, emLinhas(linhas));
  const leitor = new LeitorDasAbas();
  const primeiro = [...(await leitor.marcos(arquivo, false))];
  expect(artefatosDosMarcos(primeiro, { cwd: '/w/loja', raiz: '/w/loja' }).map((a) => a.caminho)).toEqual(['docs/tela.html']);
  expect(decisoesDosMarcos(primeiro).doClaude.map((d) => d.titulo)).toEqual([DECISAO.titulo]);
  expect(decisoesDosMarcos(primeiro).doDono).toEqual([]);

  // A conversa anda: a resposta da pessoa e mais um arquivo. Só o trecho novo é lido (os marcos de antes são os mesmos
  // objetos).
  await fs.appendFile(arquivo, emLinhas([s.usuario('Seguir para os apps'), s.assistente({ ferramenta: { nome: 'Edit', id: 't3', input: { file_path: 'docs/mapa.md', old_string: 'a', new_string: 'b' } } }), s.resultado('ok', { id: 't3' })]));
  const segundo = await leitor.marcos(arquivo, false);
  expect(segundo.slice(0, primeiro.length)).toEqual(primeiro);
  expect(segundo[0]).toBe(primeiro[0]);
  expect(decisoesDosMarcos(segundo).doDono).toEqual([expect.objectContaining({ titulo: 'Sigo para os apps?', escolhida: 0 })]);
  expect(artefatosDosMarcos(segundo, { cwd: '/w/loja', raiz: '/w/loja' }).map((a) => a.caminho)).toEqual(['docs/mapa.md', 'docs/tela.html']);

  // A linha pela metade (quem grava está no meio) espera a próxima leitura; a transcrição que sumiu devolve o que se sabia.
  await fs.appendFile(arquivo, JSON.stringify(s.assistente({ texto: bloco('decisao', { ...DECISAO, titulo: 'Outra' }) })).slice(0, 80));
  expect(await leitor.marcos(arquivo, false)).toHaveLength(segundo.length);
  await fs.rm(arquivo);
  expect(await leitor.marcos(arquivo, false)).toHaveLength(segundo.length);
  expect(await leitor.marcos(path.join(dir, 'nunca-existiu.jsonl'), false)).toEqual([]);
});

test('na sessão do Quadro o pedido que chega pelo SDK é a pessoa respondendo; na aberta por fora, não', async () => {
  const dir = await pastaTemp();
  const arquivo = path.join(dir, 's.jsonl');
  const s = sessaoSintetica();
  await fs.writeFile(arquivo, emLinhas([s.assistente({ texto: bloco('pergunta', PERGUNTA) }), s.usuario('Seguir para os apps', { origem: 'sdk' })]));
  expect(decisoesDosMarcos(await new LeitorDasAbas().marcos(arquivo, true)).doDono).toHaveLength(1);
  expect(decisoesDosMarcos(await new LeitorDasAbas().marcos(arquivo, false)).doDono).toHaveLength(0);
});

// ---------- os bytes do artefato ----------

async function pastaDoAssunto() {
  const base = await pastaTemp();
  const raiz = path.join(base, 'worktree');
  await fs.mkdir(path.join(raiz, 'docs'), { recursive: true });
  await fs.mkdir(path.join(raiz, '.git'), { recursive: true });
  await fs.writeFile(path.join(raiz, 'docs', 'tela.html'), '<h1>Agendar</h1>');
  await fs.writeFile(path.join(raiz, 'docs', 'mapa.md'), '# Mapa');
  await fs.writeFile(path.join(raiz, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  await fs.writeFile(path.join(raiz, '.env'), 'SEGREDO=1');
  await fs.writeFile(path.join(raiz, '.git', 'nota.md'), 'x');
  await fs.writeFile(path.join(base, 'fora.html'), '<p>fora</p>');
  return { base, raiz };
}

test('o artefato sai com o tipo certo, e só de dentro da pasta', async () => {
  const { raiz } = await pastaDoAssunto();
  expect(await lerArtefato(raiz, 'docs/tela.html')).toMatchObject({ tipo: 'html', mime: 'text/html; charset=utf-8' });
  expect(await lerArtefato(raiz, 'logo.svg')).toMatchObject({ tipo: 'svg', mime: 'image/svg+xml' });
  // O Markdown sai como texto puro: nunca como página.
  const md = await lerArtefato(raiz, 'docs/mapa.md');
  expect(md).toMatchObject({ tipo: 'markdown', mime: 'text/plain; charset=utf-8' });
  expect('dados' in md && md.dados.toString()).toBe('# Mapa');
  for (const ruim of ['../fora.html', 'docs/../../fora.html', '/etc/hosts.html', path.join(raiz, 'docs/tela.html'), 'docs\\tela.html', 'docs//tela.html', './docs/tela.html', 'docs/tela.html\0', 'docs/\ntela.html', '', '.git/nota.md', `${'a/'.repeat(600)}x.html`]) {
    expect(await lerArtefato(raiz, ruim), JSON.stringify(ruim)).toEqual({ erro: 'fora' });
  }
  expect(await lerArtefato(raiz, '.env')).toEqual({ erro: 'tipo' });
  expect(await lerArtefato(raiz, 'docs/tela.html.bak')).toEqual({ erro: 'tipo' });
  expect(await lerArtefato(raiz, 'docs/nao-existe.html')).toEqual({ erro: 'falta' });
  expect(await lerArtefato(path.join(raiz, 'nao-existe'), 'docs/tela.html')).toEqual({ erro: 'fora' });
});

test('link para fora da pasta, link para outro tipo e pasta com nome de arquivo não saem', async () => {
  const { base, raiz } = await pastaDoAssunto();
  await fs.symlink(path.join(base, 'fora.html'), path.join(raiz, 'docs', 'atalho.html'));
  await fs.symlink(base, path.join(raiz, 'saida'));
  await fs.symlink(path.join(raiz, '.env'), path.join(raiz, 'docs', 'inocente.md'));
  await fs.symlink(path.join(raiz, 'docs', 'tela.html'), path.join(raiz, 'docs', 'copia.html'));
  await fs.mkdir(path.join(raiz, 'docs', 'pasta.html'));
  expect(await lerArtefato(raiz, 'docs/atalho.html')).toEqual({ erro: 'fora' });
  expect(await lerArtefato(raiz, 'saida/fora.html')).toEqual({ erro: 'fora' });
  expect(await lerArtefato(raiz, 'docs/inocente.md')).toEqual({ erro: 'tipo' });
  expect(await lerArtefato(raiz, 'docs/pasta.html')).toEqual({ erro: 'falta' });
  // O link que fica dentro da pasta e aponta para um arquivo do mesmo tipo sai (é o arquivo de dentro).
  expect(await lerArtefato(raiz, 'docs/copia.html')).toMatchObject({ tipo: 'html' });
  // A própria pasta do assunto pode ser um link (o /tmp do macOS): o que conta é o caminho de verdade dos dois lados.
  await fs.symlink(raiz, path.join(base, 'apelido'));
  expect(await lerArtefato(path.join(base, 'apelido'), 'docs/tela.html')).toMatchObject({ tipo: 'html' });
});

test('arquivo acima do teto do tipo não sai', async () => {
  const { raiz } = await pastaDoAssunto();
  await fs.writeFile(path.join(raiz, 'docs', 'enorme.html'), Buffer.alloc(MAX_BYTES_DO_ARTEFATO.html + 1, 0x20));
  await fs.writeFile(path.join(raiz, 'docs', 'no-teto.html'), Buffer.alloc(MAX_BYTES_DO_ARTEFATO.html, 0x20));
  expect(await lerArtefato(raiz, 'docs/enorme.html')).toEqual({ erro: 'grande' });
  expect(await lerArtefato(raiz, 'docs/no-teto.html')).toMatchObject({ tipo: 'html' });
});

test('a política do artefato: sandbox sem permissão nenhuma, sem rede e só dentro do Quadro', () => {
  const csp = cspDoArtefato('html');
  const diretivas = new Map(csp.split('; ').map((d) => [d.split(' ')[0]!, d.split(' ').slice(1)]));
  // `sandbox` sozinho: nada de allow-scripts, allow-same-origin, allow-forms, allow-popups nem allow-top-navigation.
  expect(diretivas.get('sandbox')).toEqual([]);
  expect(csp).not.toMatch(/allow-/);
  expect(diretivas.get('default-src')).toEqual(["'none'"]);
  expect(diretivas.get('frame-ancestors')).toEqual(["'self'"]);
  expect(diretivas.get('form-action')).toEqual(["'none'"]);
  expect(diretivas.get('base-uri')).toEqual(["'none'"]);
  // Nada de script, de conexão nem de endereço de fora em diretiva nenhuma.
  for (const nome of ['script-src', 'connect-src', 'frame-src', 'object-src', 'worker-src']) expect(diretivas.has(nome), nome).toBe(false);
  expect(csp).not.toMatch(/https?:|\*|'self'.*'self'|unsafe-eval/);
  expect([...diretivas.values()].flat().filter((v) => v === "'unsafe-inline'")).toHaveLength(1);
  expect(diretivas.get('style-src')).toEqual(["'unsafe-inline'"]);
  for (const tipo of ['svg', 'imagem', 'markdown'] as const) expect(cspDoArtefato(tipo)).toBe(csp);
  expect(cspDoArtefato('pdf')).toBe(csp.replace('sandbox; ', ''));
});
