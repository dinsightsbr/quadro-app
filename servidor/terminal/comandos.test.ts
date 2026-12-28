// O terminal de comandos do assunto ("Rodar no terminal"): o comando escrito sem Enter, o Enter que é só da
// pessoa, a recusa do que não é uma linha, o terminal já aberto (só com o shell parado no prompt) e o ambiente do shell.
// O pty é de verdade: em simulação roda o programa inofensivo (eco.ts); o shell de verdade é o `/bin/sh` numa pasta
// temporária, com comandos inofensivos (`env`, `echo`, `sleep`). Cada teste confere que não sobrou processo.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { esperarAte, pastaTemp } from '../../testes/apoio.ts';
import { comandoSimulado } from './comando.ts';
import { ambienteDoShell, assuntoDoTerminalDeComandos, criarTerminaisDeComandos, ehNumeroDeTerminal, idDoTerminalDeComandos, MAX_TERMINAIS_POR_ASSUNTO, terminalDeComandos } from './comandos.ts';
import { GerenteTerminais } from './gerente.ts';
import { abrirPty, vivo } from './pty.ts';

const ASSUNTO = '11111111-1111-4111-8111-111111111111';
const TAMANHO = { cols: 200, rows: 30 };
const gerentes: GerenteTerminais[] = [];
afterEach(async () => {
  for (const g of gerentes.splice(0)) await g.encerrarTodos();
});

function subir(o: { simulado: boolean; max?: number; env?: NodeJS.ProcessEnv }) {
  const g = new GerenteTerminais({ abrirPty, python: 'python3', agora: Date.now, avisar: () => {}, prazos: { pedidoMs: 300, termMs: 800, matarMs: 3000 } });
  gerentes.push(g);
  const registros: unknown[] = [];
  const comandos = criarTerminaisDeComandos({
    terminais: g,
    max: o.max ?? 4,
    simulado: o.simulado,
    programaSimulado: comandoSimulado,
    env: o.env ?? { PATH: process.env.PATH ?? '' },
    registrar: async (r) => void registros.push(r),
    escrita: { quietoMs: 150, maxMs: 4000 },
  });
  /** Tudo o que o terminal do assunto escreveu até agora. */
  const tela = (assunto = ASSUNTO, n = 1) => {
    const pedacos: string[] = [];
    const a = comandos.assinar(assunto, null, (x) => x.tipo === 'saida' && pedacos.push(x.pedaco.dados.toString('utf8')), n)!;
    return () => [...a.pendentes.map((p) => p.dados.toString('utf8')), ...pedacos].join('');
  };
  return { g, comandos, registros, tela };
}

test('o id do terminal de comandos nunca é o de um assunto, e volta ao assunto', () => {
  expect(idDoTerminalDeComandos(ASSUNTO)).toBe(`comando:${ASSUNTO}`);
  expect(assuntoDoTerminalDeComandos(`comando:${ASSUNTO}`)).toBe(ASSUNTO);
  expect(assuntoDoTerminalDeComandos(ASSUNTO)).toBeNull();
  expect(assuntoDoTerminalDeComandos('outro:qualquer')).toBeNull();
});

test('o ambiente do shell não leva credencial, rota do Claude nem variável do Quadro', () => {
  const env = ambienteDoShell({ PATH: '/bin', HOME: '/casa', ANTHROPIC_API_KEY: 'x', CLAUDE_CONFIG_DIR: '/c', CLAUDE_CODE_OAUTH_TOKEN: 't', AWS_BEARER_TOKEN_BEDROCK: 'b', QUADRO_DADOS: '/d', QUADRO_PORTA: '4327', quadro_simular: '1' });
  expect(env).toEqual({ PATH: '/bin', HOME: '/casa', TERM: 'xterm-256color', COLORTERM: 'truecolor' });
});

test('em simulação: abre o programa inofensivo com o comando escrito e sem Enter; o segundo comando limpa a linha antes; nada do texto vai para o registro', async () => {
  const s = subir({ simulado: true });
  const r = await s.comandos.escrever(ASSUNTO, '/pasta/que/nao/existe', 'npm run migrar -- --clinica 12', TAMANHO);
  expect(r).toMatchObject({ ok: true, simulado: true, comando: 'npm run migrar -- --clinica 12', mensagem: expect.stringMatching(/simulado.*Nada roda/) });
  expect(s.comandos.situacao(ASSUNTO)).toMatchObject({ vivo: true, simulado: true });
  expect(s.g.vivos()).toEqual([`comando:${ASSUNTO}`]);
  const texto = s.tela();
  await esperarAte(() => texto().includes('npm run migrar -- --clinica 12'), { descricao: 'o comando escrito no terminal' });
  // Sem Enter: o programa inofensivo só repete a linha quando recebe Enter.
  await new Promise((ok) => setTimeout(ok, 300));
  expect(texto()).not.toContain('eco:');
  // Outro bloco, com o terminal aberto e parado: a linha é limpa (Ctrl+U) e o comando novo entra no lugar.
  const outro = await s.comandos.escrever(ASSUNTO, '/pasta', 'npm test', TAMANHO);
  expect(outro).toMatchObject({ ok: true, mensagem: expect.stringMatching(/já estava aberto, sem Enter/), passos: ['Limpar a linha do shell (Ctrl+U)', 'Escrever, sem Enter: npm test'] });
  expect(s.g.vivos()).toHaveLength(1);
  // O Enter é da pessoa: só então a linha "roda" (aqui, é repetida), e é só o segundo comando.
  expect(s.comandos.entrada(ASSUNTO, '\r')).toBe(true);
  await esperarAte(() => texto().includes('eco: npm test\r'), { descricao: 'o eco da linha depois do Enter da pessoa' });
  expect(texto()).not.toContain('eco: npm run migrar');
  expect(await s.comandos.encerrar(ASSUNTO)).toMatchObject({ ok: true });
  expect(s.comandos.situacao(ASSUNTO)).toBeNull();
  // O registro leva só o tamanho do comando.
  expect(s.registros).toEqual([
    { acao: 'comando-terminal', alvo: ASSUNTO, resultado: 'simulado', simulado: true, detalhe: { caracteres: 30, aberto: true } },
    { acao: 'comando-terminal', alvo: ASSUNTO, resultado: 'simulado', simulado: true, detalhe: { caracteres: 8, aberto: false } },
    { acao: 'comando-terminal-encerrar', alvo: ASSUNTO, resultado: 'simulado', simulado: true, detalhe: {} },
  ]);
  expect(JSON.stringify(s.registros)).not.toMatch(/migrar|npm/);
});

test('o que não é uma linha de comando não abre terminal nem é escrito', async () => {
  const s = subir({ simulado: true });
  for (const ruim of ['', '  ', 'cd app\nnpm test', 'npm test\r', 'npm\ttest', 'echo \u001b[2J', 'x'.repeat(4001)]) {
    expect(await s.comandos.escrever(ASSUNTO, '/pasta', ruim, TAMANHO), JSON.stringify(ruim.slice(0, 20))).toMatchObject({ ok: false, mensagem: expect.stringMatching(/^Nada foi escrito no terminal/) });
  }
  expect(await s.comandos.escrever(ASSUNTO, '/pasta', ['npm test'] as unknown as string, TAMANHO)).toMatchObject({ ok: false });
  expect(s.g.vivos()).toEqual([]);
  expect(s.registros).toEqual([]);
  expect(s.comandos.entrada(ASSUNTO, 'x')).toBe(false);
  expect(await s.comandos.encerrar(ASSUNTO)).toMatchObject({ ok: true, mensagem: expect.stringMatching(/já estava fechado/) });
});

test('o limite de terminais do servidor vale, e dois cliques seguidos não abrem dois nem escrevem duas vezes', async () => {
  const s = subir({ simulado: true, max: 1 });
  const [a, b] = await Promise.all([s.comandos.escrever(ASSUNTO, '/pasta', 'echo um', TAMANHO), s.comandos.escrever(ASSUNTO, '/pasta', 'echo um', TAMANHO)]);
  expect([a.ok, b.ok]).toEqual([true, false]);
  expect(b.mensagem).toMatch(/Outro comando está sendo escrito/);
  const texto = s.tela();
  await esperarAte(() => texto().includes('echo um'), { descricao: 'o comando escrito' });
  expect(texto().match(/echo um/g)).toHaveLength(1);
  // Outro assunto, com o servidor cheio: recusa e não abre.
  const OUTRO = '22222222-2222-4222-8222-222222222222';
  expect(await s.comandos.escrever(OUTRO, '/pasta', 'echo dois', TAMANHO)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/Já há 1 terminais abertos/) });
  expect(s.comandos.vivo(OUTRO)).toBe(false);
});

test('no shell de verdade: abre na pasta do assunto, nada roda antes do Enter da pessoa, e com um programa rodando o comando seguinte é recusado', async () => {
  const pasta = await pastaTemp();
  const s = subir({ simulado: false, env: { PATH: process.env.PATH ?? '', SHELL: '/bin/sh', HOME: pasta, QUADRO_DADOS: '/nao/herda', ANTHROPIC_API_KEY: 'nao-herda', PS1: 'pronto> ' } });
  const r = await s.comandos.escrever(ASSUNTO, pasta, 'env > ambiente.txt; echo $((6*7)) > conta.txt', TAMANHO);
  expect(r).toMatchObject({ ok: true, simulado: false, mensagem: expect.stringMatching(/sem Enter\. Confira e aperte Enter/), passos: [`Abrir /bin/sh em ${pasta}`, 'Escrever, sem Enter: env > ambiente.txt; echo $((6*7)) > conta.txt'] });
  const texto = s.tela();
  await esperarAte(() => texto().includes('conta.txt'), { descricao: 'o comando escrito na linha do shell' });
  // Escrito, e não rodado: o arquivo que o comando criaria não existe.
  await new Promise((ok) => setTimeout(ok, 400));
  expect(await fs.readdir(pasta)).toEqual([]);
  // O Enter da pessoa roda o comando, na pasta do assunto.
  s.comandos.entrada(ASSUNTO, '\r');
  await esperarAte(async () => (await fs.readFile(path.join(pasta, 'conta.txt'), 'utf8').catch(() => '')).trim() === '42', { descricao: 'o comando rodar depois do Enter' });
  const ambiente = await fs.readFile(path.join(pasta, 'ambiente.txt'), 'utf8');
  expect(ambiente).toContain(`PWD=${pasta}`);
  expect(ambiente).not.toMatch(/QUADRO_|ANTHROPIC_|CLAUDE/);

  // Com um programa na frente do terminal, o que fosse escrito iria para ele: recusa, e nada chega lá.
  s.comandos.entrada(ASSUNTO, 'sleep 30\r');
  await esperarAte(async () => (await s.g.naFrente(idDoTerminalDeComandos(ASSUNTO))) === false, { descricao: 'o sleep ficar na frente do terminal' });
  const antes = texto().length;
  expect(await s.comandos.escrever(ASSUNTO, pasta, 'echo nao-escreve', TAMANHO)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/está rodando um programa/) });
  await new Promise((ok) => setTimeout(ok, 200));
  expect(texto().slice(antes)).not.toContain('nao-escreve');
  // De volta ao prompt (Ctrl+C da pessoa), o comando entra.
  s.comandos.entrada(ASSUNTO, '\x03');
  await esperarAte(async () => (await s.g.naFrente(idDoTerminalDeComandos(ASSUNTO))) === true, { descricao: 'o shell voltar à frente' });
  expect(await s.comandos.escrever(ASSUNTO, pasta, 'echo agora-sim', TAMANHO)).toMatchObject({ ok: true });
  await esperarAte(() => texto().includes('agora-sim'), { descricao: 'o comando escrito no shell parado' });

  const pid = s.g.pidDoPrograma(idDoTerminalDeComandos(ASSUNTO))!;
  expect(vivo(pid)).toBe(true);
  expect(await s.comandos.encerrar(ASSUNTO)).toMatchObject({ ok: true, simulado: false });
  expect(vivo(pid)).toBe(false);
  expect(JSON.stringify(s.registros)).not.toMatch(/ambiente\.txt|agora-sim/);
});

// ---------- mais de um terminal de comandos por assunto ----------

test('o id do segundo terminal em diante leva o número, e volta ao assunto e ao número', () => {
  expect(idDoTerminalDeComandos(ASSUNTO, 1)).toBe(`comando:${ASSUNTO}`);
  expect(idDoTerminalDeComandos(ASSUNTO, 3)).toBe(`comando:${ASSUNTO}:3`);
  expect(terminalDeComandos(`comando:${ASSUNTO}:3`)).toEqual({ assunto: ASSUNTO, n: 3 });
  expect(terminalDeComandos(`comando:${ASSUNTO}`)).toEqual({ assunto: ASSUNTO, n: 1 });
  expect(assuntoDoTerminalDeComandos(`comando:${ASSUNTO}:2`)).toBe(ASSUNTO);
  expect(terminalDeComandos(`comando:${ASSUNTO}:9`)).toBeNull();
  expect(terminalDeComandos('cadastro:logins')).toBeNull();
  expect([ehNumeroDeTerminal(1), ehNumeroDeTerminal(MAX_TERMINAIS_POR_ASSUNTO), ehNumeroDeTerminal(0), ehNumeroDeTerminal(MAX_TERMINAIS_POR_ASSUNTO + 1), ehNumeroDeTerminal('2'), ehNumeroDeTerminal(1.5)]).toEqual([true, true, false, false, false, false]);
});

test('abrir sem comando: cada "novo terminal" pega o próximo número livre; "Rodar no terminal" escreve só no terminal pedido; o limite do servidor vale para todos', async () => {
  const s = subir({ simulado: true, max: 3 });
  const a = await s.comandos.abrir(ASSUNTO, '/pasta', TAMANHO);
  expect(a).toMatchObject({ ok: true, simulado: true, terminal: 1 });
  const b = await s.comandos.abrir(ASSUNTO, '/pasta', TAMANHO);
  expect(b).toMatchObject({ ok: true, terminal: 2 });
  expect(s.g.vivos().sort()).toEqual([`comando:${ASSUNTO}`, `comando:${ASSUNTO}:2`]);
  expect(s.comandos.situacoes(ASSUNTO).map((t) => [t.n, t.vivo])).toEqual([[1, true], [2, true]]);
  // Abrir um número que já está aberto não abre outro shell por cima.
  expect(await s.comandos.abrir(ASSUNTO, '/pasta', TAMANHO, 2)).toMatchObject({ ok: true, terminal: 2, mensagem: expect.stringMatching(/já estava aberto/) });
  expect(s.g.vivos().length).toBe(2);
  // O comando vai para o terminal em foco (o 2), sem Enter; o 1 não recebe nada.
  const um = s.tela(ASSUNTO, 1);
  const dois = s.tela(ASSUNTO, 2);
  expect(await s.comandos.escrever(ASSUNTO, '/pasta', 'echo no-segundo', TAMANHO, 2)).toMatchObject({ ok: true });
  await esperarAte(() => dois().includes('echo no-segundo'), { descricao: 'o comando escrito no segundo terminal' });
  expect(um()).not.toContain('no-segundo');
  // As teclas também vão só para o terminal pedido.
  expect(s.comandos.entrada(ASSUNTO, 'x', 1)).toBe(true);
  expect(s.comandos.entrada(ASSUNTO, 'x', 4)).toBe(false);
  // O limite de terminais do servidor é um só, para todos os tipos: o quarto pedido é recusado.
  expect(await s.comandos.abrir(ASSUNTO, '/pasta', TAMANHO)).toMatchObject({ ok: true, terminal: 3 });
  expect(await s.comandos.abrir(ASSUNTO, '/pasta', TAMANHO)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/limite/) });
  // O registro leva só o número do terminal e o tamanho do comando.
  expect(JSON.stringify(s.registros)).not.toContain('no-segundo');
  // Fechar um deles não mexe nos outros; sem número, saem todos (é o que "Fechar assunto" usa).
  expect(await s.comandos.encerrar(ASSUNTO, { n: 2, forcar: true })).toMatchObject({ ok: true });
  expect(s.comandos.situacoes(ASSUNTO).map((t) => t.n)).toEqual([1, 3]);
  expect(s.comandos.vivo(ASSUNTO)).toBe(true);
  expect(await s.comandos.encerrar(ASSUNTO)).toMatchObject({ ok: true });
  expect(s.comandos.situacoes(ASSUNTO)).toEqual([]);
  expect(s.comandos.vivo(ASSUNTO)).toBe(false);
  expect(s.g.vivos()).toEqual([]);
});

test('fechar um terminal com um programa rodando na frente pede a confirmação; com ela, encerra o shell e o programa', async () => {
  const pasta = await pastaTemp('quadro-comandos-fechar-');
  const s = subir({ simulado: false, env: { PATH: process.env.PATH ?? '', HOME: pasta, SHELL: '/bin/sh' } });
  expect(await s.comandos.abrir(ASSUNTO, pasta, TAMANHO)).toMatchObject({ ok: true, simulado: false, terminal: 1 });
  const id = idDoTerminalDeComandos(ASSUNTO);
  await esperarAte(async () => (await s.g.naFrente(id)) === true, { descricao: 'o shell parar no prompt' });
  s.comandos.entrada(ASSUNTO, 'sleep 30\r');
  await esperarAte(async () => (await s.g.naFrente(id)) === false, { descricao: 'o sleep ficar na frente do terminal' });
  const pid = s.g.pidDoPrograma(id)!;
  const r = await s.comandos.encerrar(ASSUNTO, { n: 1 });
  expect(r).toMatchObject({ ok: false, confirmar: true, mensagem: expect.stringMatching(/programa rodando/) });
  expect(vivo(pid)).toBe(true);
  expect(await s.comandos.encerrar(ASSUNTO, { n: 1, forcar: true })).toMatchObject({ ok: true });
  expect(vivo(pid)).toBe(false);
  // Parado no prompt, fecha sem perguntar.
  expect(await s.comandos.abrir(ASSUNTO, pasta, TAMANHO)).toMatchObject({ ok: true, terminal: 1 });
  await esperarAte(async () => (await s.g.naFrente(id)) === true, { descricao: 'o shell novo parar no prompt' });
  expect(await s.comandos.encerrar(ASSUNTO, { n: 1 })).toMatchObject({ ok: true });
  expect(s.g.vivos()).toEqual([]);
});
