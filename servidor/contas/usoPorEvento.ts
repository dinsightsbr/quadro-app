// O uso das contas pelo evento oficial. As sessões do Quadro recebem do Claude Code linhas
// `{"type":"rate_limit_event","rate_limit_info":{...}}`. Aqui o evento vira uma amostra, no mesmo formato de uma linha do
// history.jsonl do iSessions, e é acrescentado ao `uso.jsonl` da pasta de dados do Quadro, com o id da conta.

import fs from 'node:fs/promises';
import path from 'node:path';
import { acrescentarLinha, gravarAtomico } from '../arquivos.ts';
import type { AmostraUso } from '../limites.ts';

export const ARQUIVO_USO = 'uso.jsonl';

/** As janelas do evento, com o id e o rótulo do iSessions. A de uso extra (`*_overage_included`) não entra. */
const JANELAS: Record<string, { id: string; label: string }> = {
  five_hour: { id: '5h', label: 'Sessão (5h)' },
  seven_day: { id: '7d', label: 'Semanal · todos os modelos' },
};

function janelaDoEvento(nome: string): { id: string; label: string } | null {
  if (JANELAS[nome]) return JANELAS[nome];
  const m = /^seven_day_([a-z0-9]+)$/.exec(nome);
  if (!m || nome.endsWith('_overage_included')) return null;
  const modelo = m[1]!;
  return { id: `7d_${modelo}`, label: `Semanal · ${modelo.charAt(0).toUpperCase()}${modelo.slice(1)}` };
}

/** Uma linha (já decodificada) da saída `stream-json`. Devolve a amostra, ou null se não é evento de limite. */
export function amostraDoEvento(linha: unknown, contaId: string, agora: number): AmostraUso | null {
  if (!linha || typeof linha !== 'object') return null;
  const l = linha as { type?: unknown; rate_limit_info?: { unifiedWindows?: unknown } };
  if (l.type !== 'rate_limit_event' || !l.rate_limit_info || typeof l.rate_limit_info !== 'object') return null;
  const janelas = l.rate_limit_info.unifiedWindows;
  if (!janelas || typeof janelas !== 'object') return null;
  const windows: AmostraUso['windows'] = [];
  for (const [nome, v] of Object.entries(janelas as Record<string, unknown>)) {
    const j = janelaDoEvento(nome);
    if (!j || !v || typeof v !== 'object') continue;
    const { utilization, resetsAt } = v as { utilization?: unknown; resetsAt?: unknown };
    if (typeof utilization !== 'number' || !Number.isFinite(utilization) || utilization < 0 || utilization > 2) continue;
    const w: AmostraUso['windows'][number] = { id: j.id, label: j.label, utilization: Math.min(100, Math.round(utilization * 10_000) / 100) };
    if (typeof resetsAt === 'number' && Number.isFinite(resetsAt) && resetsAt > 0) w.resetsAt = new Date(resetsAt * 1000).toISOString();
    windows.push(w);
  }
  if (!windows.length) return null;
  windows.sort((a, b) => ordem(a.id) - ordem(b.id) || a.id.localeCompare(b.id));
  return { accountId: contaId, fetchedAt: new Date(agora).toISOString(), windows };
}

const ordem = (id: string) => (id === '5h' ? 0 : id === '7d' ? 1 : 2);

export type OpcoesGravar = { maxBytes?: number; manterBytes?: number };

/** O arquivo cresce uma linha por evento; passando disto, fica só o fim (o leitor só quer a última de cada conta). */
const MAX_BYTES = 8 * 1024 * 1024;
const MANTER_BYTES = 2 * 1024 * 1024;

const filas = new Map<string, Promise<unknown>>();

/** Acrescenta a amostra ao arquivo (0600), uma gravação por vez por arquivo, e poda quando passa do tamanho. */
export function gravarAmostra(arquivo: string, a: AmostraUso, o: OpcoesGravar = {}): Promise<void> {
  const vez = (filas.get(arquivo) ?? Promise.resolve()).then(async () => {
    await fs.mkdir(path.dirname(arquivo), { recursive: true });
    await acrescentarLinha(arquivo, `${JSON.stringify(a)}\n`);
    const { size } = await fs.stat(arquivo);
    if (size > (o.maxBytes ?? MAX_BYTES)) {
      const texto = await fs.readFile(arquivo, 'utf8');
      const resto = texto.slice(-(o.manterBytes ?? MANTER_BYTES));
      const corte = resto.indexOf('\n');
      await gravarAtomico(arquivo, corte === -1 ? '' : resto.slice(corte + 1));
    }
  });
  const cauda = vez.catch(() => {});
  filas.set(arquivo, cauda);
  void cauda.then(() => {
    if (filas.get(arquivo) === cauda) filas.delete(arquivo);
  });
  return vez;
}
