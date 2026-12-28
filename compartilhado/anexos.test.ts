import { expect, test } from 'vitest';
import { blocoDosAnexos, comBlocoDosAnexos, conferirTipo, extensaoDoNome, loteNaCabeca, MAX_BYTES_DO_ANEXO, nomeSeguro, recusaPeloTamanho, separarAnexos, tamanhoLegivel, tipoPelosBytes } from './anexos.ts';

const bytes = (...partes: (string | number[])[]) => Uint8Array.from(partes.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
const PNG = bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a]);
const LOTE = '0f0e0d0c-0b0a-4909-8807-060504030201';

test('o tipo sai dos bytes iniciais, nunca do nome', () => {
  expect(tipoPelosBytes(PNG)).toMatchObject({ ext: 'png', tipo: 'image/png', classe: 'imagem' });
  expect(tipoPelosBytes(bytes([0xff, 0xd8, 0xff, 0xe0]))).toMatchObject({ ext: 'jpg', tipo: 'image/jpeg' });
  expect(tipoPelosBytes(bytes('GIF89a'))).toMatchObject({ ext: 'gif' });
  expect(tipoPelosBytes(bytes('RIFF', [1, 2, 3, 4], 'WEBPVP8 '))).toMatchObject({ ext: 'webp' });
  expect(tipoPelosBytes(bytes('%PDF-1.7'))).toMatchObject({ ext: 'pdf', classe: 'pdf' });
  expect(tipoPelosBytes(bytes('<svg xmlns'))).toBeNull();
  expect(tipoPelosBytes(bytes('RIFF', [1, 2, 3, 4], 'WAVE'))).toBeNull();
  expect(tipoPelosBytes(new Uint8Array())).toBeNull();
});

test('o nome que promete um tipo e traz outro conteúdo é recusado; o resto é arquivo', () => {
  expect(conferirTipo('foto.txt', PNG)).toMatchObject({ ext: 'png', classe: 'imagem' });
  expect(conferirTipo('foto.JPG', PNG)).toMatchObject({ ext: 'png' });
  expect(conferirTipo('foto.png', bytes('<script>alert(1)</script>'))).toEqual({ erro: 'O nome diz .png, mas o conteúdo não é PNG.' });
  expect(conferirTipo('relatorio.pdf', bytes('MZ'))).toMatchObject({ erro: expect.stringContaining('PDF') });
  expect(conferirTipo('dados.CSV', bytes('a,b'))).toEqual({ ext: 'csv', tipo: 'application/octet-stream', classe: 'arquivo' });
  expect(conferirTipo('pagina.svg', bytes('<svg'))).toMatchObject({ ext: 'svg', tipo: 'application/octet-stream', classe: 'arquivo' });
  expect(conferirTipo('sem-extensao', bytes('x'))).toMatchObject({ ext: 'bin' });
});

test('a extensão só tem letras e números; o que foge vira bin', () => {
  expect(extensaoDoNome('a.tar.gz')).toBe('gz');
  expect(extensaoDoNome('a.p/ng')).toBe('bin');
  expect(extensaoDoNome('a.' + 'x'.repeat(11))).toBe('bin');
  expect(extensaoDoNome('../../etc/passwd')).toBe('bin');
});

test('o nome para mostrar: só o último pedaço, sem controle nem direção escondida, e curto', () => {
  expect(nomeSeguro('../../etc/passwd')).toBe('passwd');
  expect(nomeSeguro('C:\\Users\\dono\\foto.png')).toBe('foto.png');
  expect(nomeSeguro('a\nb\u202Egnp.exe')).toBe('abgnp.exe');
  expect(nomeSeguro('  \t ')).toBe('arquivo');
  expect(nomeSeguro('..')).toBe('arquivo');
  const longo = nomeSeguro(`${'n'.repeat(300)}.pdf`);
  expect(longo.length).toBe(120);
  expect(longo.endsWith('….pdf')).toBe(true);
});

test('o tamanho como a pessoa lê, e a recusa pelo tamanho', () => {
  expect(tamanhoLegivel(12)).toBe('12 B');
  expect(tamanhoLegivel(340 * 1024)).toBe('340 KB');
  expect(tamanhoLegivel(1_258_291)).toBe('1,2 MB');
  expect(recusaPeloTamanho(0)).toMatch(/vazio/);
  expect(recusaPeloTamanho(MAX_BYTES_DO_ANEXO)).toBeNull();
  expect(recusaPeloTamanho(MAX_BYTES_DO_ANEXO + 1)).toMatch(/Passa de 10,0 MB/);
});

test('o bloco dos anexos leva a marca do lote e os caminhos, e sai inteiro do texto da pessoa', () => {
  const bloco = blocoDosAnexos(LOTE, [
    { caminho: '/dados/anexos/a/1.png', nome: 'tela.png', tipo: 'image/png', tamanho: 2048, naMensagem: true },
    { caminho: '/dados/anexos/a/2.csv', nome: 'dados.csv', tipo: 'application/octet-stream', tamanho: 10, naMensagem: false },
  ]);
  expect(bloco.startsWith(`[anexos-do-quadro:${LOTE}] A pessoa anexou 2 arquivos`)).toBe(true);
  expect(bloco).toContain('- /dados/anexos/a/1.png — «tela.png» (image/png, 2 KB; vai também dentro desta mensagem)');
  expect(bloco).toContain('- /dados/anexos/a/2.csv — «dados.csv» (application/octet-stream, 10 B)');
  expect(separarAnexos(comBlocoDosAnexos(bloco, 'veja a tela'))).toEqual({ lote: LOTE, texto: 'veja a tela' });
  expect(separarAnexos(comBlocoDosAnexos(bloco, '  '))).toEqual({ lote: LOTE, texto: '' });
  expect(loteNaCabeca(`{"type":"user","message":{"content":[{"type":"text","text":"${bloco.slice(0, 80)}`)).toBe(LOTE);
});

test('texto sem o bloco inteiro volta como veio', () => {
  expect(separarAnexos('oi')).toEqual({ lote: null, texto: 'oi' });
  expect(separarAnexos(`[anexos-do-quadro:${LOTE}] sem fim`)).toEqual({ lote: null, texto: `[anexos-do-quadro:${LOTE}] sem fim` });
  expect(separarAnexos('[anexos-do-quadro:xyz]\n[fim dos anexos]').lote).toBeNull();
  expect(loteNaCabeca('nada aqui')).toBeNull();
});
