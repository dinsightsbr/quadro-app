// O leitor de `regras/acordar.yml`. Só leitura. Um erro não vira "vale o padrão": sem o arquivo, ou com erro nele, o
// acordar fica desligado ("não sei" não vira "ligado"), com o motivo à vista. `QUADRO_REGRAS_ACORDAR=0` (arquivo null)
// desliga nesta máquina.

import fs from 'node:fs/promises';
import { parse } from 'yaml';
import { REGRAS_DE_ACORDAR_PADRAO, type RegrasDeAcordar } from '../../compartilhado/acordar.ts';

/** `motivo`: por que está desligado, quando não foi a pessoa que escreveu `acordar: desligado`. */
export type RegrasLidasDeAcordar = { regras: RegrasDeAcordar; motivo: string | null };

const DESLIGADO = (motivo: string): RegrasLidasDeAcordar => ({ regras: { ...REGRAS_DE_ACORDAR_PADRAO, ligado: false, avisoDePush: false }, motivo });
const CHAVES = ['versao', 'acordar', 'teto_por_dia', 'correcoes_max', 'aviso_de_push'];

function chave(v: unknown, onde: string, erros: string[]): boolean | null {
  if (v === 'ligado' || v === true) return true;
  if (v === 'desligado' || v === false) return false;
  erros.push(`${onde}: ligado ou desligado`);
  return null;
}

function inteiro(v: unknown, onde: string, min: number, max: number, erros: string[]): number | null {
  if (typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max) return v;
  erros.push(`${onde}: um inteiro de ${min} a ${max}`);
  return null;
}

/** Do texto do arquivo às regras. Qualquer erro desliga: nenhum valor é adivinhado. */
export function lerRegrasDeAcordar(texto: string): RegrasLidasDeAcordar {
  let bruto: unknown;
  try {
    bruto = parse(texto);
  } catch (e) {
    return DESLIGADO(`regras/acordar.yml não é YAML válido: ${(e as Error).message.split('\n')[0]}`);
  }
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return DESLIGADO('regras/acordar.yml não tem as chaves versao e acordar');
  const b = bruto as Record<string, unknown>;
  if (b.versao !== 1) return DESLIGADO('regras/acordar.yml: versao: só a 1 é conhecida');
  const erros: string[] = [];
  for (const k of Object.keys(b)) if (!CHAVES.includes(k)) erros.push(`${k}: chave desconhecida (as chaves são ${CHAVES.join(', ')})`);
  const ligado = chave(b.acordar, 'acordar', erros);
  const tetoPorDia = b.teto_por_dia === undefined ? REGRAS_DE_ACORDAR_PADRAO.tetoPorDia : inteiro(b.teto_por_dia, 'teto_por_dia', 1, 24, erros);
  const correcoesMax = b.correcoes_max === undefined ? REGRAS_DE_ACORDAR_PADRAO.correcoesMax : inteiro(b.correcoes_max, 'correcoes_max', 0, 5, erros);
  const avisoDePush = b.aviso_de_push === undefined ? REGRAS_DE_ACORDAR_PADRAO.avisoDePush : chave(b.aviso_de_push, 'aviso_de_push', erros);
  if (erros.length || ligado === null || tetoPorDia === null || correcoesMax === null || avisoDePush === null) return DESLIGADO(`regras/acordar.yml: ${erros.join('; ')}`);
  return { regras: { ligado, tetoPorDia, correcoesMax, avisoDePush }, motivo: null };
}

/** `arquivo` null: desligado nesta máquina (`QUADRO_REGRAS_ACORDAR=0`). */
export async function carregarRegrasDeAcordar(arquivo: string | null): Promise<RegrasLidasDeAcordar> {
  if (arquivo === null) return DESLIGADO('desligado nesta máquina (QUADRO_REGRAS_ACORDAR=0)');
  try {
    return lerRegrasDeAcordar(await fs.readFile(arquivo, 'utf8'));
  } catch (e) {
    const codigo = (e as NodeJS.ErrnoException).code;
    return DESLIGADO(codigo === 'ENOENT' ? 'regras/acordar.yml não existe nesta máquina' : `regras/acordar.yml não se leu (${codigo ?? 'erro'})`);
  }
}
