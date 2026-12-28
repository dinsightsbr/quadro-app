// O armazém dos anexos do chat, numa pasta temporária: limites, tipo pelos bytes, nome do arquivo que nunca vira caminho,
// permissões, o que vai dentro da mensagem e o que vai só por caminho, a leitura de volta e a limpeza.

import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { MAX_BYTES_DO_ANEXO, MAX_BYTES_NA_MENSAGEM, separarAnexos } from '../compartilhado/anexos.ts';
import { gifFalso, jpegFalso, pdfFalso, pngFalso, webpFalso } from '../testes/anexos.ts';
import { pastaTemp } from '../testes/apoio.ts';
import { cabeNaMensagem, criarAnexos, ladosDaImagem } from './anexos.ts';

const ASSUNTO = '0a1b2c3d-0000-4000-8000-00000000000a';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function novo() {
  const base = await pastaTemp();
  const raiz = path.join(base, 'dados', 'anexos');
  return { base, raiz, pasta: path.join(raiz, ASSUNTO), anexos: criarAnexos({ raiz, agora: () => Date.parse('2026-12-10T12:00:00Z') }) };
}
const modo = async (caminho: string) => (await fs.lstat(caminho)).mode & 0o777;
const guardado = <T extends object>(r: T | { status: number; erro: string }): T => {
  if ('erro' in r) throw new Error(`não guardou: ${r.erro}`);
  return r;
};

test('guarda na pasta do assunto, 0700 e 0600, com nome gerado pelo servidor; o nome que veio de fora nunca vira caminho', async () => {
  const { raiz, pasta, base, anexos } = await novo();
  const a = guardado(await anexos.guardar(ASSUNTO, '../../../../etc/cron.d/x\n.png', pngFalso()));
  expect(a).toMatchObject({ nome: 'x.png', classe: 'imagem', tipo: 'image/png', tamanho: 64 });
  expect(a.id).toMatch(UUID);
  expect(await fs.readdir(pasta)).toEqual([`${a.id}.png`]);
  expect(await modo(raiz)).toBe(0o700);
  expect(await modo(pasta)).toBe(0o700);
  expect(await modo(path.join(pasta, `${a.id}.png`))).toBe(0o600);
  expect(await modo(`${pasta}.json`)).toBe(0o600);
  // Nada fora da pasta de anexos: só ela e o índice ao lado.
  expect((await fs.readdir(raiz)).sort()).toEqual([ASSUNTO, `${ASSUNTO}.json`]);
  expect(await fs.readdir(path.join(base, 'dados'))).toEqual(['anexos']);
  // O que a tela recebe não traz caminho nenhum.
  expect(JSON.stringify(await anexos.pendentes(ASSUNTO))).not.toContain(raiz);
});

test('o tamanho e o tipo valem pelo conteúdo: vazio, grande demais e nome que promete outro tipo são recusados', async () => {
  const { pasta, anexos } = await novo();
  expect(await anexos.guardar(ASSUNTO, 'vazio.txt', Buffer.alloc(0))).toMatchObject({ status: 400 });
  expect(await anexos.guardar(ASSUNTO, 'grande.bin', Buffer.alloc(MAX_BYTES_DO_ANEXO + 1))).toMatchObject({ status: 413, erro: expect.stringContaining('10,0 MB') });
  expect(await anexos.guardar(ASSUNTO, 'foto.png', Buffer.from('<script>alert(1)</script>'))).toMatchObject({ status: 415 });
  expect(await fs.readdir(pasta).catch(() => [])).toEqual([]);
  // No limite, entra. A extensão do nome que não promete tipo fica (conferida); a estranha vira .bin.
  expect(guardado(await anexos.guardar(ASSUNTO, 'no-limite.dat', Buffer.alloc(MAX_BYTES_DO_ANEXO, 1)))).toMatchObject({ classe: 'arquivo', tamanho: MAX_BYTES_DO_ANEXO });
  const svg = guardado(await anexos.guardar(ASSUNTO, 'desenho.SVG', Buffer.from('<svg/>')));
  const sem = guardado(await anexos.guardar(ASSUNTO, 'Makefile', Buffer.from('all:')));
  const nomes = await fs.readdir(pasta);
  expect(nomes).toContain(`${svg.id}.svg`);
  expect(nomes).toContain(`${sem.id}.bin`);
  // A imagem com nome de texto é guardada como a imagem que é.
  expect(guardado(await anexos.guardar(ASSUNTO, 'nota.txt', jpegFalso()))).toMatchObject({ classe: 'imagem', tipo: 'image/jpeg' });
});

test('no máximo 5 esperando a mensagem; tirar um abre vaga, e só o que não foi enviado sai', async () => {
  const { pasta, anexos } = await novo();
  const ids: string[] = [];
  for (let n = 0; n < 5; n += 1) ids.push(guardado(await anexos.guardar(ASSUNTO, `a${n}.txt`, Buffer.from(`${n}`))).id);
  expect(await anexos.guardar(ASSUNTO, 'sexto.txt', Buffer.from('6'))).toMatchObject({ status: 409, erro: expect.stringContaining('5 anexos') });
  expect(await anexos.descartar(ASSUNTO, ids[0]!)).toBe(true);
  expect(await anexos.descartar(ASSUNTO, ids[0]!)).toBe(false);
  expect((await fs.readdir(pasta)).length).toBe(4);
  expect((await anexos.pendentes(ASSUNTO)).map((a) => a.id)).toEqual(ids.slice(1));
  guardado(await anexos.guardar(ASSUNTO, 'sexto.txt', Buffer.from('6')));
  // Duas gravações juntas não passam do limite nem perdem registro.
  await anexos.descartar(ASSUNTO, ids[1]!);
  await anexos.descartar(ASSUNTO, ids[2]!);
  const juntas = await Promise.all([1, 2, 3, 4].map((n) => anexos.guardar(ASSUNTO, `j${n}.txt`, Buffer.from('x'))));
  expect(juntas.filter((r) => !('erro' in r)).length).toBe(2);
  expect((await anexos.pendentes(ASSUNTO)).length).toBe(5);
});

test('as medidas da imagem saem do cabeçalho, e só o que cabe vai dentro da mensagem', () => {
  expect(ladosDaImagem(pngFalso(800, 600), 'png')).toEqual({ largura: 800, altura: 600 });
  expect(ladosDaImagem(jpegFalso(640, 480), 'jpg')).toEqual({ largura: 640, altura: 480 });
  expect(ladosDaImagem(gifFalso(10, 20), 'gif')).toEqual({ largura: 10, altura: 20 });
  expect(ladosDaImagem(webpFalso(300, 200), 'webp')).toEqual({ largura: 300, altura: 200 });
  expect(ladosDaImagem(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'jpg')).toBeNull();
  const cabe = (classe: 'imagem' | 'pdf' | 'arquivo', ext: string, dados: Buffer) => cabeNaMensagem({ classe, ext, tamanho: dados.length }, dados);
  expect(cabe('imagem', 'png', pngFalso(800, 600))).toBe(true);
  expect(cabe('imagem', 'png', pngFalso(8001, 600))).toBe(false);
  expect(cabe('imagem', 'png', pngFalso(800, 600, MAX_BYTES_NA_MENSAGEM + 1))).toBe(false);
  expect(cabe('imagem', 'jpg', Buffer.from([0xff, 0xd8, 0xff, 0xd9]))).toBe(false);
  expect(cabe('pdf', 'pdf', pdfFalso())).toBe(true);
  expect(cabe('pdf', 'pdf', pdfFalso(MAX_BYTES_NA_MENSAGEM + 1))).toBe(false);
  expect(cabe('arquivo', 'csv', Buffer.from('a,b'))).toBe(false);
});

test('preparar a mensagem: o bloco com os caminhos, a imagem e o PDF dentro dela, o resto só por caminho; confirmar grava o lote', async () => {
  const { pasta, anexos } = await novo();
  const img = guardado(await anexos.guardar(ASSUNTO, 'tela.png', pngFalso(800, 600)));
  const pdf = guardado(await anexos.guardar(ASSUNTO, 'contrato.pdf', pdfFalso()));
  const csv = guardado(await anexos.guardar(ASSUNTO, 'dados.csv', Buffer.from('a,b\n1,2\n')));
  const enorme = guardado(await anexos.guardar(ASSUNTO, 'mapa.png', pngFalso(9000, 9000)));
  const p = await anexos.preparar(ASSUNTO, [img.id, pdf.id, csv.id, enorme.id]);
  if ('erro' in p) throw new Error(p.erro);
  expect(p.lote).toMatch(UUID);
  expect(p.anexos.map((a) => a.nome)).toEqual(['tela.png', 'contrato.pdf', 'dados.csv', 'mapa.png']);
  expect(p.blocos.map((b) => [b.classe, b.tipo, b.nome])).toEqual([
    ['imagem', 'image/png', 'tela.png'],
    ['pdf', 'application/pdf', 'contrato.pdf'],
  ]);
  expect(p.blocos[0]!.dados.equals(pngFalso(800, 600))).toBe(true);
  expect(p.bloco).toContain(`- ${path.join(pasta, `${img.id}.png`)} — «tela.png» (image/png, 64 B; vai também dentro desta mensagem)`);
  expect(p.bloco).toContain(`- ${path.join(pasta, `${csv.id}.csv`)} — «dados.csv» (application/octet-stream, 8 B)`);
  expect(p.bloco).toContain(`${enorme.id}.png — «mapa.png» (image/png, 64 B)`);
  expect(separarAnexos(`${p.bloco}\n\nveja`)).toEqual({ lote: p.lote, texto: 'veja' });
  // Preparar não muda nada: os quatro continuam esperando até a mensagem sair.
  expect((await anexos.pendentes(ASSUNTO)).length).toBe(4);
  await anexos.confirmar(ASSUNTO, p.lote, [img.id, pdf.id, csv.id, enorme.id], 'veja');
  expect(await anexos.pendentes(ASSUNTO)).toEqual([]);
  const lotes = await anexos.lotes(ASSUNTO, [p.lote, '0f0e0d0c-0b0a-4909-8807-060504030201']);
  expect([...lotes.keys()]).toEqual([p.lote]);
  expect(lotes.get(p.lote)).toMatchObject({ texto: 'veja', cortado: false, anexos: [{ id: img.id }, { id: pdf.id }, { id: csv.id }, { id: enorme.id }] });
  // Enviado não se manda de novo nem se tira.
  expect(await anexos.preparar(ASSUNTO, [img.id])).toMatchObject({ status: 409 });
  expect(await anexos.descartar(ASSUNTO, img.id)).toBe(false);
});

test('preparar recusa lista vazia, mais de 5, repetida, id estranho e arquivo que sumiu ou mudou', async () => {
  const { pasta, anexos } = await novo();
  const a = guardado(await anexos.guardar(ASSUNTO, 'a.txt', Buffer.from('aaa')));
  expect(await anexos.preparar(ASSUNTO, [])).toMatchObject({ status: 400 });
  expect(await anexos.preparar(ASSUNTO, [a.id, a.id])).toMatchObject({ status: 400 });
  expect(await anexos.preparar(ASSUNTO, ['../../etc/passwd'])).toMatchObject({ status: 400 });
  expect(await anexos.preparar(ASSUNTO, Array.from({ length: 6 }, (_, n) => `0f0e0d0c-0b0a-4909-8807-06050403020${n}`))).toMatchObject({ status: 400 });
  expect(await anexos.preparar(ASSUNTO, ['0f0e0d0c-0b0a-4909-8807-060504030201'])).toMatchObject({ status: 409 });
  // O arquivo trocado por um link (para um segredo, por exemplo) não é lido: nem na mensagem, nem pela rota.
  const arquivo = path.join(pasta, `${a.id}.txt`);
  const segredo = path.join(pasta, '..', 'segredo');
  await fs.writeFile(segredo, 'xyz');
  await fs.rm(arquivo);
  await fs.symlink(segredo, arquivo);
  expect(await anexos.preparar(ASSUNTO, [a.id])).toMatchObject({ status: 409 });
  expect(await anexos.ler(ASSUNTO, a.id)).toBeNull();
  // E o que mudou de tamanho no disco também não.
  await fs.rm(arquivo);
  await fs.writeFile(arquivo, 'outro conteúdo, maior');
  expect(await anexos.preparar(ASSUNTO, [a.id])).toMatchObject({ status: 409 });
});

test('ler de volta: só o que o índice do assunto conhece; a imagem conferida como imagem, o resto para baixar', async () => {
  const { raiz, pasta, anexos } = await novo();
  const img = guardado(await anexos.guardar(ASSUNTO, 'tela.png', pngFalso()));
  const pdf = guardado(await anexos.guardar(ASSUNTO, 'contrato.pdf', pdfFalso()));
  const svg = guardado(await anexos.guardar(ASSUNTO, 'desenho.svg', Buffer.from('<svg onload="alert(1)"/>')));
  expect(await anexos.ler(ASSUNTO, img.id)).toMatchObject({ nome: 'tela.png', imagem: 'image/png' });
  expect(await anexos.ler(ASSUNTO, pdf.id)).toMatchObject({ nome: 'contrato.pdf', imagem: null });
  expect(await anexos.ler(ASSUNTO, svg.id)).toMatchObject({ imagem: null });
  // Outro assunto não lê o anexo deste; id que não é de anexo, e assunto com caminho no id, nada.
  const OUTRO = '0a1b2c3d-0000-4000-8000-00000000000b';
  expect(await anexos.ler(OUTRO, img.id)).toBeNull();
  expect(await anexos.ler(ASSUNTO, '../segredo')).toBeNull();
  expect(await anexos.ler('../anexos', img.id)).toBeNull();
  await expect(anexos.guardar('../fora', 'a.txt', Buffer.from('a'))).rejects.toThrow(/inválido/);
  expect(await fs.readdir(path.dirname(raiz))).toEqual(['anexos']);
  // A imagem que deixou de ser imagem no disco (mesmo tamanho) não volta como imagem.
  await fs.writeFile(path.join(pasta, `${img.id}.png`), Buffer.alloc(64, 0x3c));
  expect(await anexos.ler(ASSUNTO, img.id)).toMatchObject({ imagem: null });
  // Um índice mexido (registro com caminho no id ou na extensão) é ignorado.
  const indice = JSON.parse(await fs.readFile(`${pasta}.json`, 'utf8')) as { anexos: Record<string, unknown>[] };
  indice.anexos.push({ ...indice.anexos[0], id: '../../segredo', ext: 'txt' }, { ...indice.anexos[0], id: '0f0e0d0c-0b0a-4909-8807-060504030201', ext: '/../x' });
  await fs.writeFile(`${pasta}.json`, JSON.stringify(indice));
  expect((await anexos.pendentes(ASSUNTO)).length).toBe(3);
});

test('a pasta do assunto que é um link é recusada, e apagar leva a pasta e o índice sem seguir link', async () => {
  const { base, raiz, pasta, anexos } = await novo();
  guardado(await anexos.guardar(ASSUNTO, 'a.txt', Buffer.from('a')));
  guardado(await anexos.guardar(ASSUNTO, 'b.txt', Buffer.from('b')));
  expect(await anexos.apagar(ASSUNTO)).toBe(2);
  expect(await fs.readdir(raiz)).toEqual([]);
  expect(await anexos.apagar(ASSUNTO)).toBe(0);
  // Um link no lugar da pasta: nada é gravado através dele, e apagar tira o link, não o alvo.
  const alvo = path.join(base, 'alvo');
  await fs.mkdir(alvo);
  await fs.writeFile(path.join(alvo, 'fica.txt'), 'fica');
  await fs.symlink(alvo, pasta);
  await expect(anexos.guardar(ASSUNTO, 'c.txt', Buffer.from('c'))).rejects.toThrow(/pasta comum/);
  expect(await fs.readdir(alvo)).toEqual(['fica.txt']);
  await anexos.apagar(ASSUNTO);
  expect(await fs.readdir(alvo)).toEqual(['fica.txt']);
  expect(await fs.readdir(raiz)).toEqual([]);
});
