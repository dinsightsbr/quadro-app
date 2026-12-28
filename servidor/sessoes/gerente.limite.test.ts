// O limite da conta no gerente das sessões: o evento oficial vai para o uso das contas, e o turno cortado pelo limite
// deixa de ser erro comum. Nada é reenviado nem trocado sozinho.

import { expect, test } from 'vitest';
import { assistente, eventoDeLimiteSdk, inicio, resultado, sdkFalso, TEXTO_DO_LIMITE, turnoCortadoPeloLimite } from '../../testes/sdkFalso.ts';
import { UUID_A } from '../../testes/apoio.ts';
import { GerenteSessoes, textoSemLogin, type Abertura, type AvisoSessao } from './gerente.ts';
import type { MensagemSdk } from './sdk.ts';

const passo = (ms = 0) => new Promise((ok) => setTimeout(ok, ms));
const ZERA = '2026-11-25T17:20:00.000Z';

function montar() {
  const sdk = sdkFalso();
  const avisos: AvisoSessao[] = [];
  const usos: { conta: string; m: MensagemSdk }[] = [];
  let relogio = Date.parse('2026-11-25T12:00:00.000Z');
  const gerente = new GerenteSessoes({
    abrir: sdk.abrir,
    env: { PATH: '/usr/bin' },
    agora: () => (relogio += 1000),
    ociosaMs: 0,
    avisar: (a) => avisos.push(a),
    uso: (conta, m) => usos.push({ conta, m }),
  });
  const base: Abertura = { assuntoId: UUID_A, pastaConta: '/contas/trabalho', contaId: 'trabalho', cwd: '/r/loja', modo: 'default', tipo: 'nova' };
  return { sdk, avisos, usos, gerente, base };
}

const cortes = (avisos: AvisoSessao[]) => avisos.filter((a): a is Extract<AvisoSessao, { tipo: 'limite' }> => a.tipo === 'limite');

test('o rate_limit_event da sessão vai para o uso da conta e não entra no fio', async () => {
  const { sdk, usos, gerente, base } = montar();
  gerente.abrir(base);
  gerente.enviar(UUID_A, 'oi');
  const c = sdk.consultas[0]!;
  c.emitir(inicio());
  c.emitir(eventoDeLimiteSdk('allowed', { janelas: { h5: 0.4, h5ZeraEm: ZERA, semana: 0.2, semanaZeraEm: '2026-11-30T12:00:00.000Z' } }));
  c.emitir(assistente([{ type: 'text', text: 'Olá.' }]));
  c.emitir(resultado());
  await passo();
  expect(usos).toHaveLength(1);
  expect(usos[0]).toMatchObject({ conta: 'trabalho', m: { type: 'rate_limit_event' } });
  expect(gerente.fio(UUID_A)!.eventos.map((e) => e.k)).toEqual(['u', 'a', 'r']);
  expect(gerente.viva(UUID_A)).toMatchObject({ estado: 'aguardando-mensagem' });
});

test('o turno cortado pelo limite não é erro comum: o fio diz a janela e a hora, e o aviso leva a conta', async () => {
  const { sdk, avisos, gerente, base } = montar();
  gerente.abrir(base);
  gerente.enviar(UUID_A, 'continue a migração');
  const c = sdk.consultas[0]!;
  c.emitir(inicio());
  c.emitir(assistente([{ type: 'text', text: 'Seguindo.' }]));
  c.emitir(eventoDeLimiteSdk('rejected', { tipo: 'five_hour', zeraEm: ZERA }));
  for (const m of turnoCortadoPeloLimite()) c.emitir(m);
  await passo();
  const fim = gerente.fio(UUID_A)!.eventos.at(-1)!;
  expect(fim).toMatchObject({ k: 'r', ok: false });
  // 17:20 UTC são 14:20 em Brasília.
  expect(fim.txt).toBe('O turno parou: a conta chegou ao limite da janela de 5 h, que zera às 14:20. Espere voltar e mande "Continue de onde parou."');
  expect(fim.txt).not.toContain('terminou com erro');
  expect(cortes(avisos)).toEqual([{ tipo: 'limite', id: UUID_A, conta: 'trabalho', janela: '5h', zeraEm: ZERA, em: expect.any(String) }]);
  // A sessão continua viva e parada, sem pergunta (a última fala é o aviso do Claude Code), e nada foi reenviado.
  expect(gerente.viva(UUID_A)).toMatchObject({ estado: 'aguardando-mensagem', emTurno: false, pergunta: null, precisa: [] });
  expect(gerente.viva(UUID_A)!.agora).toContain('O turno parou: a conta chegou ao limite');
  expect(c.enviadas).toEqual(['continue a migração']);
});

test('sem o evento, o erro da fala ou o texto do resultado bastam; a hora fica "não sei"', async () => {
  const { sdk, avisos, gerente, base } = montar();
  gerente.abrir(base);
  gerente.enviar(UUID_A, 'a');
  const c = sdk.consultas[0]!;
  c.emitir(inicio());
  c.emitir(resultado({ is_error: true, result: TEXTO_DO_LIMITE }));
  await passo();
  expect(cortes(avisos)).toMatchObject([{ janela: 'outra', zeraEm: null }]);
  expect(gerente.fio(UUID_A)!.eventos.at(-1)!.txt).toContain('ao limite de uso (o Claude Code não disse até quando)');
  gerente.enviar(UUID_A, 'b');
  c.emitir({ ...assistente([{ type: 'text', text: 'Limite.' }]), error: 'rate_limit' });
  c.emitir(resultado({ subtype: 'error_during_execution', is_error: true, errors: ['falhou'] }));
  await passo();
  expect(cortes(avisos)).toHaveLength(2);
});

test('o que não é corte: erro comum, limite que voltou antes do fim, turno que deu certo e turno interrompido', async () => {
  const { sdk, avisos, gerente, base } = montar();
  gerente.abrir(base);
  const c = sdk.consultas[0]!;
  // Erro comum.
  gerente.enviar(UUID_A, 'a');
  c.emitir(inicio());
  c.emitir(resultado({ is_error: true, result: 'API Error: 500' }));
  await passo();
  expect(gerente.fio(UUID_A)!.eventos.at(-1)!.txt).toBe('O turno terminou com erro: API Error: 500');
  // O evento rejeitou e depois liberou (o uso extra entrou, por exemplo), e o turno falhou por outra coisa.
  gerente.enviar(UUID_A, 'b');
  c.emitir(eventoDeLimiteSdk('rejected', { tipo: 'five_hour', zeraEm: ZERA }));
  c.emitir(eventoDeLimiteSdk('allowed'));
  c.emitir(resultado({ is_error: true, result: 'API Error: 500' }));
  await passo();
  // O evento rejeitou, mas o turno terminou bem: não houve corte.
  gerente.enviar(UUID_A, 'c');
  c.emitir(eventoDeLimiteSdk('rejected', { tipo: 'five_hour', zeraEm: ZERA }));
  c.emitir(assistente([{ type: 'text', text: 'Pronto.' }]));
  c.emitir(resultado());
  await passo();
  // O rejeitado de um turno não vale para o seguinte.
  gerente.enviar(UUID_A, 'd');
  c.emitir(resultado({ is_error: true, result: 'API Error: 500' }));
  await passo();
  // A pessoa interrompeu: é interrupção, não corte.
  gerente.enviar(UUID_A, 'e');
  c.emitir(eventoDeLimiteSdk('rejected', { tipo: 'five_hour', zeraEm: ZERA }));
  await gerente.interromper(UUID_A);
  c.emitir(resultado({ is_error: true, result: TEXTO_DO_LIMITE }));
  await passo();
  expect(gerente.fio(UUID_A)!.eventos.at(-1)!.txt).toBe('Turno interrompido por você');
  expect(cortes(avisos)).toEqual([]);
});

test('a conta padrão (sem CLAUDE_CONFIG_DIR) tem o uso gravado e o corte como as outras', async () => {
  const { sdk, avisos, usos, gerente, base } = montar();
  gerente.abrir({ ...base, pastaConta: null, contaId: 'padrao' });
  gerente.enviar(UUID_A, 'a');
  const c = sdk.consultas[0]!;
  c.emitir(eventoDeLimiteSdk('rejected', { tipo: 'five_hour', zeraEm: ZERA, janelas: { h5: 1 } }));
  for (const m of turnoCortadoPeloLimite()) c.emitir(m);
  await passo();
  expect(usos).toMatchObject([{ conta: 'padrao' }]);
  expect(cortes(avisos)).toMatchObject([{ conta: 'padrao', janela: '5h' }]);
});

test('conta sem login: o fim do turno diz o que rodar, com a pasta da conta, e o turno seguinte volta ao normal', async () => {
  const { sdk, gerente, base } = montar();
  gerente.abrir({ ...base, pastaConta: "/casa/.claude-trabalho", contaId: 'trabalho' });
  gerente.enviar(UUID_A, 'a');
  const c = sdk.consultas[0]!;
  c.emitir({ ...assistente([{ type: 'text', text: 'Not logged in · Please run /login' }]), error: 'authentication_failed' });
  c.emitir(resultado({ is_error: true, result: 'Not logged in · Please run /login' }));
  await passo();
  const fim = gerente.fio(UUID_A)!.eventos.at(-1)!;
  expect(fim).toMatchObject({ k: 'r', ok: false });
  expect(fim.txt).toMatch(/sem login no Claude Code.*CLAUDE_CONFIG_DIR='\/casa\/\.claude-trabalho' claude auth login/);
  gerente.enviar(UUID_A, 'b');
  c.emitir(resultado());
  await passo();
  expect(gerente.fio(UUID_A)!.eventos.at(-1)).toMatchObject({ k: 'r', ok: true });
  // Na conta padrão, sem a variável: com ela o login iria para outro lugar.
  expect(textoSemLogin(null)).toMatch(/rode: claude auth login/);
});

test('sem o binário do Claude Code, o fio diz o que rodar', async () => {
  const { sdk, gerente, base } = montar();
  gerente.abrir(base);
  gerente.enviar(UUID_A, 'a');
  sdk.consultas[0]!.terminar(new Error('Claude Code native binary not found at /x/claude. Please ensure Claude Code is installed'));
  await passo();
  expect(gerente.ultimoErro(UUID_A)!.txt).toMatch(/npm install na pasta do Quadro.*QUADRO_CLAUDE/);
});
