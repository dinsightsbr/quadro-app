// As regras de acordar: o arquivo do repositório, a chave de desligar e "não sei" não vira "ligado".
import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../../testes/apoio.ts';
import { carregarRegrasDeAcordar, lerRegrasDeAcordar } from './regras.ts';

test('o arquivo do repositório: ligado, 6 por dia, 2 correções e o aviso de push', async () => {
  const r = await carregarRegrasDeAcordar(path.resolve(import.meta.dirname, '..', '..', 'regras', 'acordar.yml'));
  expect(r).toEqual({ regras: { ligado: true, tetoPorDia: 6, correcoesMax: 2, avisoDePush: true }, motivo: null });
});

test('a chave geral desliga, e os números são conferidos', () => {
  expect(lerRegrasDeAcordar('versao: 1\nacordar: desligado\n')).toEqual({ regras: { ligado: false, tetoPorDia: 6, correcoesMax: 2, avisoDePush: true }, motivo: null });
  expect(lerRegrasDeAcordar('versao: 1\nacordar: ligado\nteto_por_dia: 3\ncorrecoes_max: 0\naviso_de_push: desligado\n').regras).toEqual({ ligado: true, tetoPorDia: 3, correcoesMax: 0, avisoDePush: false });
});

test('sem o arquivo, com erro nele ou com QUADRO_REGRAS_ACORDAR=0: desligado, com o motivo', async () => {
  const base = await pastaTemp();
  expect(await carregarRegrasDeAcordar(null)).toMatchObject({ regras: { ligado: false, avisoDePush: false }, motivo: expect.stringContaining('QUADRO_REGRAS_ACORDAR=0') });
  expect(await carregarRegrasDeAcordar(path.join(base, 'nao-existe.yml'))).toMatchObject({ regras: { ligado: false }, motivo: 'regras/acordar.yml não existe nesta máquina' });
  const ruins = ['acordar: ligado\n', 'versao: 2\nacordar: ligado\n', 'versao: 1\nacordar: talvez\n', 'versao: 1\nacordar: ligado\nteto_por_dia: 0\n', 'versao: 1\nacordar: ligado\nteto_por_dia: muitas\n', 'versao: 1\nacordar: ligado\ncorrecoes_max: 9\n', 'versao: 1\nacordar: ligado\noutra: 1\n', 'versao: 1\n', ': : :\n', '- lista\n'];
  for (const texto of ruins) {
    const arquivo = path.join(base, 'acordar.yml');
    await fs.writeFile(arquivo, texto);
    const r = await carregarRegrasDeAcordar(arquivo);
    expect(r.regras.ligado, texto).toBe(false);
    expect(r.motivo, texto).toContain('regras/acordar.yml');
  }
});
