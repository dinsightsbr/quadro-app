// Arquivos sintéticos para os testes dos anexos no chat: só os bytes do cabeçalho que o Quadro confere.

/** Um "PNG" com a assinatura e o IHDR (largura e altura), e o resto em zeros até `tamanho`. Não é uma imagem que abre. */
export function pngFalso(largura = 4, altura = 3, tamanho = 64): Buffer {
  const b = Buffer.alloc(Math.max(tamanho, 33));
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(b, 0);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(largura, 16);
  b.writeUInt32BE(altura, 20);
  return b;
}

/** Um "JPEG" com um segmento APP0 e o SOF0 com as medidas. */
export function jpegFalso(largura = 640, altura = 480): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, altura >> 8, altura & 0xff, largura >> 8, largura & 0xff, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(16)]);
}

export function gifFalso(largura = 10, altura = 20): Buffer {
  const b = Buffer.alloc(32);
  b.write('GIF89a', 0, 'latin1');
  b.writeUInt16LE(largura, 6);
  b.writeUInt16LE(altura, 8);
  return b;
}

/** Um "WebP" estendido (VP8X) com as medidas do quadro. */
export function webpFalso(largura = 300, altura = 200): Buffer {
  const b = Buffer.alloc(40);
  b.write('RIFF', 0, 'latin1');
  b.write('WEBPVP8X', 8, 'latin1');
  b.writeUIntLE(largura - 1, 24, 3);
  b.writeUIntLE(altura - 1, 27, 3);
  return b;
}

export const pdfFalso = (tamanho = 64): Buffer => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(Math.max(0, tamanho - 9), 0x20)]);
