// O `query()` do Claude Agent SDK instalado entrega o `rate_limit_event` às sessões do Quadro, na mesma lista das
// outras mensagens, e o turno cortado pelo limite chega ao gerente como o corte. O `claude` é o de mentira do protocolo
// (testes/claudeDeProtocoloFalso.mjs), com um turno roteirizado: sem conta, sem modelo e sem rede. O formato das linhas
// é o dos tipos do SDK (`SDKRateLimitEvent`, `SDKAssistantMessage.error`, `SDKResultSuccess`); o que um Claude Code de
// verdade manda na hora do corte não foi conferido com conta de verdade.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { esperarAte, pastaTemp, UUID_A } from '../../testes/apoio.ts';
import { eventoDeLimiteSdk, turnoCortadoPeloLimite } from '../../testes/sdkFalso.ts';
import { amostraDoEvento } from '../contas/usoPorEvento.ts';
import { GerenteSessoes, type AvisoSessao } from './gerente.ts';
import { abrirConsultaSdk, type MensagemSdk } from './sdk.ts';

const CLAUDE_FALSO = fileURLToPath(new URL('../../testes/claudeDeProtocoloFalso.mjs', import.meta.url));
const ZERA = '2026-12-11T17:20:00.000Z';

/** As linhas do turno, com o `uuid` e o `session_id` que as mensagens do Claude Code levam. */
const comoLinhas = (ms: MensagemSdk[]) => ms.map((m, n) => JSON.stringify({ ...m, uuid: `00000000-0000-4000-8000-00000000000${n}`, session_id: UUID_A })).join('\n');

test('o query() do SDK entrega o rate_limit_event à sessão, e o gerente vê o turno cortado pelo limite', async () => {
  const pasta = await pastaTemp();
  const turno = path.join(pasta, 'turno.jsonl');
  const evento = eventoDeLimiteSdk('rejected', { tipo: 'five_hour', zeraEm: ZERA, janelas: { h5: 1, h5ZeraEm: ZERA, semana: 0.61, semanaZeraEm: '2026-12-14T12:00:00.000Z' } });
  await fs.writeFile(turno, comoLinhas([evento, ...turnoCortadoPeloLimite()]));
  const avisos: AvisoSessao[] = [];
  const usos: { conta: string; m: MensagemSdk }[] = [];
  const gerente = new GerenteSessoes({
    abrir: abrirConsultaSdk,
    env: { PATH: process.env.PATH ?? '', TURNO_DO_CLAUDE_FALSO: turno },
    agora: () => Date.parse('2026-12-11T15:00:00.000Z'),
    claude: CLAUDE_FALSO,
    ociosaMs: 0,
    avisar: (a) => avisos.push(a),
    uso: (conta, m) => usos.push({ conta, m }),
  });
  gerente.abrir({ assuntoId: UUID_A, pastaConta: path.join(pasta, 'conta'), contaId: 'trabalho', cwd: pasta, modo: 'default', tipo: 'nova' });
  try {
    gerente.enviar(UUID_A, 'continue');
    await esperarAte(() => avisos.some((a) => a.tipo === 'limite'), { descricao: 'o gerente ver o turno cortado pelo limite' });
    // O evento passou inteiro pelo SDK: a amostra de uso sai dele.
    expect(usos).toHaveLength(1);
    expect(amostraDoEvento(usos[0]!.m, 'trabalho', 0)?.windows).toEqual([
      { id: '5h', label: 'Sessão (5h)', utilization: 100, resetsAt: ZERA },
      { id: '7d', label: 'Semanal · todos os modelos', utilization: 61, resetsAt: '2026-12-14T12:00:00.000Z' },
    ]);
    expect(avisos.find((a) => a.tipo === 'limite')).toMatchObject({ conta: 'trabalho', janela: '5h', zeraEm: ZERA });
    expect(gerente.fio(UUID_A)!.eventos.at(-1)).toMatchObject({ k: 'r', ok: false, txt: expect.stringContaining('zera às 14:20') });
    expect(gerente.viva(UUID_A)).toMatchObject({ emTurno: false, estado: 'aguardando-mensagem' });
  } finally {
    expect(await gerente.encerrar(UUID_A)).toBe(true);
  }
});
