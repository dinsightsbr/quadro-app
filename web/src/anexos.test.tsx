// @vitest-environment jsdom
// Anexos no chat na tela: o clipe, colar e arrastar para o painel, as fichas acima do campo (com o erro de limite e de
// tipo), enviar só anexos, o assunto de outra máquina com o clipe desligado, e as fichas da mensagem da pessoa no fio.
// A API é de mentira.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MAX_BYTES_DO_ANEXO, type AnexoDoFio } from '../../compartilhado/anexos.ts';
import type { EventoFio, Fio as DadosFio, SessaoQuadro } from '../../compartilhado/tipos.ts';
import { AnexosNoFio, arquivosDaColagem, motivoSemAnexos } from './painel/Anexos.tsx';
import { Compositor } from './painel/Compositor.tsx';
import { Fio } from './painel/Fio.tsx';
import { comBilhete, respostaDoBilhete } from './testes/bilhete.ts';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SESSAO: SessaoQuadro = { viva: true, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: 'claude-haiku-5-5', esforco: null, modo: 'default', leitura: false };
const ID = (n: number) => `0f0e0d0c-0b0a-4909-8807-06050403020${n}`;

type Envio = { url: string; nome: string; tamanho: number; tipo: string | null };
let envios: Envio[] = [];
let posts: { url: string; corpo: unknown }[] = [];
let leituras: string[] = [];
/** O que o servidor de mentira responde a um envio de arquivo; null: guarda e devolve o anexo. */
let aoEnviar: ((e: Envio) => { status: number; dados: unknown } | null) | null = null;
let pendentes: AnexoDoFio[] = [];
/** O que a rota de leitura de mentira devolve para um anexo (pelo id): os bytes do arquivo. */
let conteudos: Record<string, Uint8Array> = {};
let fio: DadosFio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: false, eventos: [] };
let respostaDaMensagem: unknown = { ok: true, simulado: false, mensagem: 'Mensagem enviada.', passos: [] };
const montadas: (() => void)[] = [];
const avisos: string[] = [];

const classeDe = (nome: string): AnexoDoFio['classe'] => (/\.(png|jpe?g|gif|webp)$/i.test(nome) ? 'imagem' : /\.pdf$/i.test(nome) ? 'pdf' : 'arquivo');
const json = (dados: unknown, status = 200) => new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  envios = [];
  posts = [];
  leituras = [];
  aoEnviar = null;
  pendentes = [];
  conteudos = {};
  avisos.length = 0;
  fio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: false, eventos: [] };
  respostaDaMensagem = { ok: true, simulado: false, mensagem: 'Mensagem enviada.', passos: [] };
  fingirFluxo();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const bilhete = respostaDoBilhete(url, init);
    if (bilhete) return bilhete;
    if (init?.method === 'POST' && url.endsWith('/anexos')) {
      const cabecalhos = init.headers as Record<string, string>;
      const envio = { url, nome: decodeURIComponent(cabecalhos['X-Quadro-Nome'] ?? ''), tamanho: (init.body as Blob).size, tipo: cabecalhos['Content-Type'] ?? null };
      envios.push(envio);
      const especial = aoEnviar?.(envio);
      if (especial) return json(especial.dados, especial.status);
      const anexo: AnexoDoFio = { id: ID(envios.length), nome: envio.nome, classe: classeDe(envio.nome), tipo: 'application/octet-stream', tamanho: envio.tamanho };
      return json({ ok: true, simulado: false, anexo });
    }
    if (init?.method === 'POST') {
      posts.push({ url, corpo: JSON.parse(String(init.body)) });
      return json(url.endsWith('/mensagem') ? respostaDaMensagem : { ok: true });
    }
    leituras.push(url);
    if (url.endsWith('/anexos')) return json({ anexos: pendentes });
    const lido = /\/anexos\/([0-9a-f-]{36})$/.exec(url)?.[1];
    if (lido && conteudos[lido]) return new Response(new Uint8Array(conteudos[lido]).buffer, { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment' } });
    if (url.includes('/fio?')) return json(fio);
    return json({});
  });
});
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

const esperar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function montar(el: ReactElement): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  await esperar();
  return div;
}
const nada = () => {};
/** O compositor dentro de um painel, como na tela (o arraste vale no painel inteiro). */
const compositor = (id = 'pai', extra: { bloqueio?: string } = {}) => (
  <section className="panel">
    <div className="thread">fio</div>
    <Compositor id={id} sessao={SESSAO} estado="aguardando-mensagem" avisar={(t) => avisos.push(t)} avisarAcao={(r) => avisos.push(r.mensagem)} recarregar={nada} {...extra} />
  </section>
);
const arquivo = (nome: string, tamanho = 8, tipo = ''): File => {
  const f = new File([new Uint8Array(Math.min(tamanho, 64))], nome, { type: tipo });
  // O tamanho declarado, sem alocar 10 MB no teste: a tela só olha `size`.
  Object.defineProperty(f, 'size', { value: tamanho });
  return f;
};
async function escolher(tela: Element, arquivos: File[]): Promise<void> {
  const entrada = tela.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(entrada, 'files', { value: arquivos, configurable: true });
  await act(async () => void entrada.dispatchEvent(new Event('change', { bubbles: true })));
  await esperar();
}
const fichas = (tela: Element) => [...tela.querySelectorAll('.anexos-comp .anexo-ficha')];
const textoDe = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
const clipe = (tela: Element) => tela.querySelector<HTMLButtonElement>('button[aria-label="Anexar arquivos"]')!;
function arraste(tipo: string, arquivos: File[], tipos = ['Files']): Event {
  const e = new Event(tipo, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'dataTransfer', { value: { types: tipos, files: arquivos, dropEffect: 'none' } });
  return e;
}

test('o clipe abre o seletor de arquivos, cada arquivo vira uma ficha, e dá para enviar só os anexos', async () => {
  const tela = await montar(compositor());
  const entrada = tela.querySelector<HTMLInputElement>('input[type="file"]')!;
  expect(entrada.multiple).toBe(true);
  expect(clipe(tela).disabled).toBe(false);
  expect(clipe(tela).title).toMatch(/até 10,0 MB cada e 5 por mensagem/);
  const clique = vi.spyOn(entrada, 'click');
  await act(async () => clipe(tela).click());
  expect(clique).toHaveBeenCalledTimes(1);
  // Sem texto e sem anexo, nada a enviar.
  expect(botao(tela, 'Enviar')!.disabled).toBe(true);

  await escolher(tela, [arquivo('tela do login.png', 2048, 'image/png'), arquivo('dados.csv', 300)]);
  expect(envios).toEqual([
    { url: '/api/assuntos/pai/anexos', nome: 'tela do login.png', tamanho: 2048, tipo: 'application/octet-stream' },
    { url: '/api/assuntos/pai/anexos', nome: 'dados.csv', tamanho: 300, tipo: 'application/octet-stream' },
  ]);
  expect(fichas(tela).map(textoDe)).toEqual(['tela do login.png2 KB', 'dados.csv300 B']);
  // A imagem tem a miniatura que o servidor devolve; o resto, o ícone.
  expect(fichas(tela)[0]!.querySelector('img')?.getAttribute('src')).toBe(comBilhete(`/api/assuntos/pai/anexos/${ID(1)}`));
  expect(fichas(tela)[1]!.querySelector('img')).toBeNull();
  expect(tela.querySelector('.anexos-comp')!.compareDocumentPosition(tela.querySelector('textarea')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  expect(botao(tela, 'Enviar')!.disabled).toBe(false);
  await act(async () => botao(tela, 'Enviar')!.click());
  await esperar();
  expect(posts).toEqual([{ url: '/api/assuntos/pai/mensagem', corpo: { texto: '', anexos: [ID(1), ID(2)] } }]);
  expect(fichas(tela)).toEqual([]);
});

test('os limites na tela: mais de 10 MB, arquivo vazio e o sexto arquivo viram erro na ficha, sem ir ao servidor', async () => {
  const tela = await montar(compositor());
  await escolher(tela, [arquivo('video.mov', MAX_BYTES_DO_ANEXO + 1), arquivo('vazio.txt', 0), arquivo('no-limite.bin', MAX_BYTES_DO_ANEXO)]);
  expect(envios.map((e) => e.nome)).toEqual(['no-limite.bin']);
  expect(fichas(tela).map((f) => [f.getAttribute('data-estado'), textoDe(f)])).toEqual([
    ['erro', 'video.movPassa de 10,0 MB (tem 10,0 MB).'],
    ['erro', 'vazio.txtO arquivo está vazio (ou é uma pasta).'],
    ['pronto', 'no-limite.bin10,0 MB'],
  ]);
  expect(fichas(tela)[0]!.querySelector('[role="alert"]')).toBeTruthy();
  // Mais cinco de uma vez: só quatro cabem (já há um pronto); o que sobra diz por quê.
  await escolher(tela, [1, 2, 3, 4, 5].map((n) => arquivo(`a${n}.txt`)));
  expect(envios.length).toBe(5);
  expect(textoDe(fichas(tela).at(-1)!)).toBe('a5.txtNo máximo 5 arquivos por mensagem.');
  // Só os prontos vão na mensagem.
  await act(async () => botao(tela, 'Enviar')!.click());
  await esperar();
  expect((posts[0]!.corpo as { anexos: string[] }).anexos.length).toBe(5);
});

test('a recusa do servidor (tipo, limite) aparece na ficha, e o X tira a ficha e o arquivo guardado', async () => {
  const tela = await montar(compositor());
  aoEnviar = (e) => (e.nome === 'falso.png' ? { status: 415, dados: { erro: 'O nome diz .png, mas o conteúdo não é PNG.' } } : null);
  await escolher(tela, [arquivo('falso.png'), arquivo('certo.pdf', 5000)]);
  expect(fichas(tela).map((f) => [f.getAttribute('data-estado'), textoDe(f)])).toEqual([
    ['erro', 'falso.pngO nome diz .png, mas o conteúdo não é PNG.'],
    ['pronto', 'certo.pdf5 KB'],
  ]);
  // O erro não segura a mensagem: vai só o que foi guardado.
  expect(botao(tela, 'Enviar')!.disabled).toBe(false);
  await act(async () => tela.querySelector<HTMLButtonElement>('button[aria-label="Tirar certo.pdf"]')!.click());
  await esperar();
  expect(posts).toEqual([{ url: `/api/assuntos/pai/anexos/${ID(2)}/descartar`, corpo: {} }]);
  await act(async () => tela.querySelector<HTMLButtonElement>('button[aria-label="Tirar falso.png"]')!.click());
  expect(fichas(tela)).toEqual([]);
  expect(posts.length).toBe(1);
  expect(botao(tela, 'Enviar')!.disabled).toBe(true);
});

test('com um arquivo ainda subindo a mensagem espera; a mensagem recusada fica no campo com os anexos', async () => {
  const tela = await montar(compositor());
  let soltar: (r: Response) => void = () => {};
  const original = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (init?.method === 'POST' && url.endsWith('/anexos') ? new Promise<Response>((ok) => (soltar = ok)) : original(url, init)));
  await escolher(tela, [arquivo('grande.zip', 9_000_000)]);
  expect(fichas(tela).map((f) => [f.getAttribute('data-estado'), textoDe(f)])).toEqual([['enviando', 'grande.zipEnviando… 8,6 MB']]);
  expect(botao(tela, 'Enviar')!.disabled).toBe(true);
  await act(async () => soltar(json({ ok: true, simulado: false, anexo: { id: ID(1), nome: 'grande.zip', classe: 'arquivo', tipo: 'application/octet-stream', tamanho: 9_000_000 } })));
  await esperar();
  expect(botao(tela, 'Enviar')!.disabled).toBe(false);
  respostaDaMensagem = { ok: false, simulado: false, mensagem: 'Um dos anexos não está mais guardado: tire-o da mensagem e anexe de novo.', passos: [] };
  await act(async () => botao(tela, 'Enviar')!.click());
  await esperar();
  expect(avisos).toEqual(['Um dos anexos não está mais guardado: tire-o da mensagem e anexe de novo.']);
  expect(fichas(tela).length).toBe(1);
});

test('em simulação o arquivo não é guardado: a ficha diz isso e não entra na mensagem', async () => {
  const tela = await montar(compositor());
  aoEnviar = () => ({ status: 200, dados: { ok: true, simulado: true, mensagem: 'Simulação: o anexo não foi guardado. Em modo simular nada é gravado.', passos: [] } });
  await escolher(tela, [arquivo('a.txt')]);
  expect(fichas(tela).map((f) => [f.getAttribute('data-estado'), textoDe(f)])).toEqual([['simulado', 'a.txt8 B · Simulação: o anexo não foi guardado. Em modo simular nada é gravado.']]);
  expect(botao(tela, 'Enviar')!.disabled).toBe(true);
});

test('colar (⌘V): a imagem e o arquivo copiados viram anexo; o texto colado continua sendo texto', async () => {
  const tela = await montar(compositor());
  const campo = tela.querySelector('textarea')!;
  const colar = (dados: { files: File[]; texto?: string }) => {
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { files: dados.files, getData: () => dados.texto ?? '' } });
    return e;
  };
  const captura = colar({ files: [arquivo('image.png', 4096, 'image/png')] });
  await act(async () => void campo.dispatchEvent(captura));
  await esperar();
  expect(captura.defaultPrevented).toBe(true);
  expect(envios.map((e) => e.nome)).toEqual(['image.png']);
  // Texto com uma imagem dele junto (uma planilha copiada): é texto.
  const planilha = colar({ files: [arquivo('recorte.png')], texto: 'a\tb\n1\t2' });
  await act(async () => void campo.dispatchEvent(planilha));
  expect(planilha.defaultPrevented).toBe(false);
  expect(envios.length).toBe(1);
  expect(arquivosDaColagem(null)).toEqual([]);
  // O arquivo copiado no Finder vem com o próprio nome como texto: é anexo.
  expect(arquivosDaColagem({ files: [arquivo('nota.pdf')], getData: () => 'nota.pdf' } as unknown as DataTransfer).length).toBe(1);
});

test('arrastar para o painel: a área de soltar fica destacada enquanto o arquivo passa, e soltar anexa', async () => {
  const tela = await montar(compositor());
  const painel = tela.querySelector<HTMLElement>('.panel')!;
  const fioDoPainel = tela.querySelector('.thread')!;
  // Arrastar texto (um link, uma seleção) não é com os anexos.
  await act(async () => void fioDoPainel.dispatchEvent(arraste('dragenter', [], ['text/plain'])));
  expect(painel.classList.contains('soltando')).toBe(false);
  await act(async () => void fioDoPainel.dispatchEvent(arraste('dragenter', [])));
  expect(painel.classList.contains('soltando')).toBe(true);
  expect(painel.dataset.soltar).toBe('Solte para anexar à mensagem');
  const sobre = arraste('dragover', []);
  await act(async () => void fioDoPainel.dispatchEvent(sobre));
  expect(sobre.defaultPrevented).toBe(true);
  // Passar de um elemento de dentro para outro não apaga o destaque; sair do painel, sim.
  await act(async () => void tela.querySelector('textarea')!.dispatchEvent(arraste('dragenter', [])));
  await act(async () => void fioDoPainel.dispatchEvent(arraste('dragleave', [])));
  expect(painel.classList.contains('soltando')).toBe(true);
  await act(async () => void painel.dispatchEvent(arraste('dragleave', [])));
  expect(painel.classList.contains('soltando')).toBe(false);

  await act(async () => void fioDoPainel.dispatchEvent(arraste('dragenter', [])));
  const soltar = arraste('drop', [arquivo('rascunho.pdf', 1000)]);
  await act(async () => void fioDoPainel.dispatchEvent(soltar));
  await esperar();
  expect(soltar.defaultPrevented).toBe(true);
  expect(painel.classList.contains('soltando')).toBe(false);
  expect(envios.map((e) => e.nome)).toEqual(['rascunho.pdf']);
  expect(fichas(tela).map(textoDe)).toEqual(['rascunho.pdf1000 B']);
});

test('assunto de outra máquina: o clipe fica desligado com o motivo, e soltar ou colar não envia nada', async () => {
  expect(motivoSemAnexos('pai')).toBeNull();
  expect(motivoSemAnexos('local:pai')).toBeNull();
  const tela = await montar(compositor('servidor:pai'));
  expect(clipe(tela).disabled).toBe(true);
  expect(clipe(tela).title).toBe('Anexos só em assuntos desta máquina: o arquivo não viaja até a máquina servidor. Para anexar, abra o Quadro de lá.');
  // Nem pergunta à outra máquina o que está esperando: a rota não existe pelo repasse.
  expect(leituras.filter((u) => u.endsWith('/anexos'))).toEqual([]);
  const painel = tela.querySelector<HTMLElement>('.panel')!;
  await act(async () => void painel.dispatchEvent(arraste('dragenter', [])));
  expect(painel.classList.contains('soltando-nao')).toBe(true);
  expect(painel.dataset.soltar).toMatch(/não viaja até a máquina servidor/);
  await act(async () => void painel.dispatchEvent(arraste('drop', [arquivo('a.txt')])));
  await escolher(tela, [arquivo('b.txt')]);
  expect(envios).toEqual([]);
  expect(fichas(tela)).toEqual([]);
  // A mensagem de texto continua valendo lá.
  expect(tela.querySelector<HTMLTextAreaElement>('textarea')!.disabled).toBe(false);
});

test('com o terminal conduzindo a conversa o clipe fica desligado com esse motivo', async () => {
  const tela = await montar(compositor('pai', { bloqueio: 'O terminal está conduzindo esta conversa.' }));
  expect(clipe(tela).disabled).toBe(true);
  expect(clipe(tela).title).toBe('O terminal está conduzindo esta conversa.');
});

test('o que já esperava no servidor volta como ficha ao abrir o painel (nada fica guardado às escondidas)', async () => {
  pendentes = [{ id: ID(7), nome: 'ontem.png', classe: 'imagem', tipo: 'image/png', tamanho: 4096 }];
  const tela = await montar(compositor());
  expect(leituras).toContain('/api/assuntos/pai/anexos');
  expect(fichas(tela).map(textoDe)).toEqual(['ontem.png4 KB']);
  await act(async () => botao(tela, 'Enviar')!.click());
  await esperar();
  expect(posts).toEqual([{ url: '/api/assuntos/pai/mensagem', corpo: { texto: '', anexos: [ID(7)] } }]);
});

const IMAGEM: AnexoDoFio = { id: ID(1), nome: 'tela.png', classe: 'imagem', tipo: 'image/png', tamanho: 2048 };
const PDF: AnexoDoFio = { id: ID(2), nome: 'contrato.pdf', classe: 'pdf', tipo: 'application/pdf', tamanho: 1_258_291 };

test('no fio, a mensagem da pessoa mostra a miniatura e a ficha; clicar na imagem abre maior, e Esc fecha', async () => {
  const eventos: EventoFio[] = [
    { id: '1:0', pos: 1, em: '2026-12-10T10:00:00.000Z', k: 'u', txt: 'veja a tela', origem: 'humano', cortado: false, anexos: [IMAGEM, PDF] },
    { id: '2:0', pos: 2, em: '2026-12-10T10:01:00.000Z', k: 'a', txt: 'Vi.', cortado: false },
    { id: '3:0', pos: 3, em: '2026-12-10T10:02:00.000Z', k: 'u', txt: '', origem: 'humano', cortado: false, anexos: [PDF] },
  ];
  fio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: false, eventos };
  const tela = await montar(<Fio id="pai" capitulos={[{ indice: 0, titulo: 'Início', inicioEm: null, mensagens: null, compactado: false, manual: false }]} versao={1} contas={[]} contaId="B2" />);
  const doDono = [...tela.querySelectorAll('.ev.k-u')];
  expect(doDono.length).toBe(2);
  const primeira = doDono[0]!;
  expect(primeira.querySelector('.bub')?.textContent).toBe('veja a tela');
  expect(primeira.querySelector('.anexo-img img')?.getAttribute('src')).toBe(comBilhete(`/api/assuntos/pai/anexos/${ID(1)}`));
  // A ficha do PDF é um botão que abre o visor; "Baixar" fica lá dentro.
  const ficha = primeira.querySelector('.anexo-ficha button.anexo-ver')!;
  expect([ficha.getAttribute('aria-label'), textoDe(ficha), primeira.querySelector('.anexo-ficha a')]).toEqual(['Ver contrato.pdf', 'contrato.pdf1,2 MB', null]);
  // A mensagem só com anexos não tem balão vazio.
  expect(doDono[1]!.querySelector('.bub')).toBeNull();
  expect(doDono[1]!.querySelectorAll('.anexo-ficha').length).toBe(1);

  await act(async () => primeira.querySelector<HTMLButtonElement>('.anexo-img button')!.click());
  const aberta = document.querySelector('.ver-imagem')!;
  expect(aberta.getAttribute('role')).toBe('dialog');
  expect(aberta.querySelector('img')?.getAttribute('src')).toBe(comBilhete(`/api/assuntos/pai/anexos/${ID(1)}`));
  // O visor diz o nome original, o tipo e o tamanho, e em que anexo da mensagem está.
  expect(textoDe(aberta.querySelector('.visor-nome')!)).toBe('tela.pngImagem PNG · 2 KB · 1 de 2');
  // O Esc fecha a imagem e não chega a quem ouve por baixo (o painel).
  const porBaixo = vi.fn();
  window.addEventListener('keydown', porBaixo);
  await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  window.removeEventListener('keydown', porBaixo);
  expect(document.querySelector('.ver-imagem')).toBeNull();
  expect(porBaixo).not.toHaveBeenCalled();
});

// ---------- o visor de anexos ----------

const CSV: AnexoDoFio = { id: ID(3), nome: 'vendas.csv', classe: 'arquivo', tipo: 'application/octet-stream', tamanho: 21 };
const ZIP: AnexoDoFio = { id: ID(4), nome: 'pacote.zip', classe: 'arquivo', tipo: 'application/octet-stream', tamanho: 4096 };
const HTML: AnexoDoFio = { id: ID(5), nome: 'pagina.html', classe: 'arquivo', tipo: 'application/octet-stream', tamanho: 64 };
const visor = () => document.querySelector('.visor');
const teclar = (key: string, extra: KeyboardEventInit = {}) => act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra })));

test('visor: a imagem amplia com um clique e volta com outro; as setas andam pelos anexos; o PDF e o pacote ficam com nome, tipo, tamanho e "Baixar"', async () => {
  const tela = await montar(<AnexosNoFio assuntoId="pai" anexos={[IMAGEM, PDF, ZIP]} />);
  await act(async () => tela.querySelector<HTMLButtonElement>('.anexo-img button')!.click());
  const v = visor()!;
  expect(v.getAttribute('aria-label')).toBe('Anexo: tela.png');
  // O foco entra no visor (no "Fechar"), e o Tab não sai dele.
  expect(document.activeElement?.textContent).toBe('Fechar');
  expect(v.querySelector('.visor-corpo')?.className).toBe('visor-corpo');
  await act(async () => v.querySelector<HTMLButtonElement>('.visor-img')!.click());
  expect(v.querySelector('.visor-corpo')?.className).toBe('visor-corpo ampliada');
  expect(botao(v, 'Ajustar à janela')?.getAttribute('aria-pressed')).toBe('true');
  await act(async () => botao(v, 'Ajustar à janela')!.click());
  expect(v.querySelector('.visor-corpo')?.className).toBe('visor-corpo');
  // "Baixar" é o arquivo como foi anexado, com o nome original.
  const baixar = () => v.querySelector('.visor-cab a')!;
  expect([baixar().getAttribute('href'), baixar().getAttribute('download')]).toEqual([comBilhete(`/api/assuntos/pai/anexos/${ID(1)}`), 'tela.png']);
  // Seta para a direita: o PDF. Não abre dentro da página: a ficha, com o motivo e "Baixar".
  await teclar('ArrowRight');
  expect(textoDe(v.querySelector('.visor-nome')!)).toBe('contrato.pdfPDF · 1,2 MB · 2 de 3');
  expect(v.querySelector('img')).toBeNull();
  expect(v.querySelector('iframe, object, embed')).toBeNull();
  expect(textoDe(v.querySelector('.visor-ficha')!)).toContain('O Quadro não abre PDF dentro da página');
  expect([baixar().getAttribute('href'), baixar().getAttribute('download')]).toEqual([comBilhete(`/api/assuntos/pai/anexos/${ID(2)}`), 'contrato.pdf']);
  // O pacote: o visor nem baixa o arquivo para olhar.
  const antes = leituras.length;
  await teclar('ArrowRight');
  await esperar();
  expect(textoDe(v.querySelector('.visor-nome')!)).toBe('pacote.zipArquivo .zip · 4 KB · 3 de 3');
  expect(textoDe(v.querySelector('.visor-ficha')!)).toContain('não tem visualização');
  expect(leituras.length).toBe(antes);
  // No fim da lista a seta não dá a volta; a outra volta.
  await teclar('ArrowRight');
  expect(v.getAttribute('aria-label')).toBe('Anexo: pacote.zip');
  await teclar('ArrowLeft');
  expect(v.getAttribute('aria-label')).toBe('Anexo: contrato.pdf');
  await act(async () => botao(v, 'Fechar')!.click());
  expect(visor()).toBeNull();
});

test('visor: o arquivo de texto aparece como texto, lido dos bytes; HTML anexado é mostrado como código e nunca vira página', async () => {
  conteudos[ID(3)] = new TextEncoder().encode('mês;total\ndez;10\n');
  conteudos[ID(5)] = new TextEncoder().encode('<img src=x onerror="window.__rodou = 1"><script>window.__rodou = 1</script>');
  conteudos[ID(4)] = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
  const tela = await montar(<AnexosNoFio assuntoId="pai" anexos={[CSV, HTML, { ...ZIP, nome: 'sem-extensao' }]} />);
  await act(async () => tela.querySelector<HTMLButtonElement>('button[aria-label="Ver vendas.csv"]')!.click());
  await esperar();
  const v = visor()!;
  expect(v.querySelector('.visor-texto pre')?.textContent).toBe('mês;total\ndez;10\n');
  expect(leituras.at(-1)).toBe(`/api/assuntos/pai/anexos/${ID(3)}`);
  await teclar('ArrowRight');
  await esperar();
  const pre = v.querySelector('.visor-texto pre')!;
  expect(pre.textContent).toContain('<script>window.__rodou = 1</script>');
  expect(pre.children.length).toBe(0);
  expect(v.querySelector('.visor-corpo script, .visor-corpo img, .visor-corpo iframe')).toBeNull();
  expect((window as { __rodou?: number }).__rodou).toBeUndefined();
  // Sem extensão e com bytes que não são texto: a ficha, sem mostrar lixo.
  await teclar('ArrowRight');
  await esperar();
  expect(v.querySelector('.visor-texto')).toBeNull();
  expect(textoDe(v.querySelector('.visor-ficha')!)).toContain('não tem visualização');
});

test('visor: a ficha acima do campo abre o que vai ser enviado, antes de enviar; o X continua tirando o anexo', async () => {
  const tela = await montar(compositor());
  await escolher(tela, [arquivo('tela.png', 2048, 'image/png'), arquivo('notas.txt', 12, 'text/plain')]);
  const ver = tela.querySelector<HTMLButtonElement>('.anexos-comp button[aria-label="Ver tela.png"]')!;
  expect(ver.title).toContain('clique para ver o que vai ser enviado');
  await act(async () => ver.click());
  const v = visor()!;
  expect(textoDe(v.querySelector('.visor-nome')!)).toBe('tela.pngImagem · 2 KB · 1 de 2');
  expect(v.querySelector('img')?.getAttribute('src')).toBe(comBilhete(`/api/assuntos/pai/anexos/${ID(1)}`));
  // Esc fecha o visor, e nada foi enviado nem tirado.
  await teclar('Escape');
  expect(visor()).toBeNull();
  expect(fichas(tela).length).toBe(2);
  expect(posts).toEqual([]);
  // A ficha que ainda sobe, ou com erro, não abre nada.
  await escolher(tela, [arquivo('enorme.bin', MAX_BYTES_DO_ANEXO + 1)]);
  expect(fichas(tela).at(-1)!.querySelector('.anexo-ver')).toBeNull();
  await act(async () => tela.querySelector<HTMLButtonElement>('button[aria-label="Tirar tela.png"]')!.click());
  expect(fichas(tela).map((f) => f.getAttribute('data-estado'))).toEqual(['pronto', 'erro']);
});

test('no fio de um assunto de outra máquina o arquivo não viaja: ficam as fichas, sem miniatura nem link', async () => {
  const tela = await montar(<AnexosNoFio assuntoId="servidor:pai" anexos={[IMAGEM, PDF]} />);
  expect(tela.querySelector('img')).toBeNull();
  expect(tela.querySelector('a')).toBeNull();
  expect([...tela.querySelectorAll('.anexo-ficha')].map((f) => [textoDe(f), f.getAttribute('title')])).toEqual([
    ['tela.png2 KB', 'tela.png · 2 KB. O arquivo está na máquina servidor.'],
    ['contrato.pdf1,2 MB', 'contrato.pdf · 1,2 MB. O arquivo está na máquina servidor.'],
  ]);
});
