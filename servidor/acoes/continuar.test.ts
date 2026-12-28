import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { Conta } from '../../compartilhado/tipos.ts';
import { pastaTemp, UUID_A as ID } from '../../testes/apoio.ts';
import { MARCA_TMP } from '../arquivos.ts';
import { Estado } from '../estado.ts';
import { novoResumo } from '../transcricao.ts';
import { continuarEmOutraConta, continuarSemJanela, copiarSessao, type DepsContinuar } from './continuar.ts';
import type { EntradaRegistro } from './registro.ts';
import { ErroAcao } from './terminal.ts';

const SUB = '-tmp-projeto';
const ANTIGA = new Date('2026-11-20T10:00:00.000Z');
const NOVA = new Date('2026-11-24T10:00:00.000Z');

async function cenario() {
  const base = await pastaTemp();
  const contaA: Conta = { id: 'A1', nome: 'Pessoal', sigla: 'Pe', cor: 'azul', pasta: path.join(base, 'conta-a'), app: false };
  const contaB: Conta = { id: 'B2', nome: 'Trabalho', sigla: 'Tr', cor: 'roxo', pasta: path.join(base, 'conta-b'), app: false };
  const origemPasta = path.join(contaA.pasta, 'projects', SUB);
  const destinoPasta = path.join(contaB.pasta, 'projects', SUB);
  await fs.mkdir(path.join(origemPasta, ID, 'tool-results'), { recursive: true });
  const origem = path.join(origemPasta, `${ID}.jsonl`);
  await fs.writeFile(origem, 'transcrição\n');
  await fs.writeFile(path.join(origemPasta, ID, 'tool-results', 'a.txt'), 'resultado a');
  await fs.writeFile(path.join(origemPasta, ID, 'tool-results', 'b.txt'), 'resultado b');
  await fs.writeFile(path.join(origemPasta, ID, 'meta.json'), '{}');
  await fs.utimes(origem, ANTIGA, ANTIGA);
  // Uma credencial de mentira na conta de origem: nunca pode aparecer no destino.
  await fs.writeFile(path.join(contaA.pasta, '.credentials.json'), '{"segredo":true}');
  const cwd = path.join(base, 'projeto');
  await fs.mkdir(cwd);
  const sessao = { ...novoResumo({ arquivo: origem, sessionId: ID, contaId: 'A1', pastaProjeto: SUB }), cwd };
  return { base, contaA, contaB, origem, origemPasta, destinoPasta, sessao, cwd };
}

async function arvore(dir: string, base = dir): Promise<string[]> {
  const itens = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const nomes: string[] = [];
  for (const i of itens) {
    const caminho = path.join(dir, i.name);
    if (i.isDirectory()) nomes.push(...(await arvore(caminho, base)));
    else nomes.push(path.relative(base, caminho));
  }
  return nomes.sort();
}

async function deps(base: string, simular = false) {
  const estado = await Estado.abrir(path.join(base, 'dados', 'estado.json'));
  const comandos: string[] = [];
  const registros: EntradaRegistro[] = [];
  const d: DepsContinuar = {
    simular,
    estado,
    registrar: async (e) => {
      registros.push(e);
    },
    abrir: async (comando) => {
      comandos.push(comando);
      return { simulado: simular, comando };
    },
    agora: () => new Date('2026-11-25T12:00:00.000Z'),
  };
  return { d, estado, comandos, registros };
}

const livre = { emUso: false, motivo: null };

test('copia o .jsonl e a pasta irmã para a mesma subpasta da conta de destino', async () => {
  const c = await cenario();
  const r = await copiarSessao({ origem: c.origem, destinoPasta: c.destinoPasta });
  expect(await arvore(c.destinoPasta)).toEqual([`${ID}.jsonl`, `${ID}/meta.json`, `${ID}/tool-results/a.txt`, `${ID}/tool-results/b.txt`]);
  expect(await fs.readFile(path.join(c.destinoPasta, `${ID}.jsonl`), 'utf8')).toBe('transcrição\n');
  expect(r.copiados).toHaveLength(4);
  expect(r.copiados.at(-1)).toBe(path.join(c.destinoPasta, `${ID}.jsonl`));
  expect(r.bytes).toBeGreaterThan(0);
  // Só a subpasta de projects/ é tocada na conta de destino.
  expect(await arvore(c.contaB.pasta)).toEqual((await arvore(c.destinoPasta)).map((a) => path.join('projects', SUB, a)));
});

test('preserva a data de modificação e não deixa temporários', async () => {
  const c = await cenario();
  await copiarSessao({ origem: c.origem, destinoPasta: c.destinoPasta });
  expect((await fs.stat(path.join(c.destinoPasta, `${ID}.jsonl`))).mtimeMs).toBe(ANTIGA.getTime());
  expect((await arvore(c.contaB.pasta)).filter((a) => a.includes(MARCA_TMP))).toEqual([]);
});

test('não sobrescreve arquivo mais novo no destino', async () => {
  const c = await cenario();
  const dest = path.join(c.destinoPasta, `${ID}.jsonl`);
  await fs.mkdir(c.destinoPasta, { recursive: true });
  await fs.writeFile(dest, 'versão nova');
  await fs.utimes(dest, NOVA, NOVA);
  const r = await copiarSessao({ origem: c.origem, destinoPasta: c.destinoPasta });
  expect(await fs.readFile(dest, 'utf8')).toBe('versão nova');
  expect(r.pulados).toEqual([{ arquivo: dest, motivo: expect.stringMatching(/mais novo/) }]);
});

test('sobrescreve arquivo mais antigo no destino; repetir a cópia não copia de novo', async () => {
  const c = await cenario();
  const dest = path.join(c.destinoPasta, `${ID}.jsonl`);
  await fs.mkdir(c.destinoPasta, { recursive: true });
  await fs.writeFile(dest, 'versão velha');
  const maisVelha = new Date('2026-11-01T10:00:00.000Z');
  await fs.utimes(dest, maisVelha, maisVelha);
  await copiarSessao({ origem: c.origem, destinoPasta: c.destinoPasta });
  expect(await fs.readFile(dest, 'utf8')).toBe('transcrição\n');
  const denovo = await copiarSessao({ origem: c.origem, destinoPasta: c.destinoPasta });
  expect(denovo.copiados).toEqual([]);
  expect(denovo.pulados).toHaveLength(4);
});

test('falha no meio não deixa arquivo pela metade no destino', async () => {
  const c = await cenario();
  const ilegivel = path.join(c.origemPasta, ID, 'tool-results', 'b.txt');
  await fs.chmod(ilegivel, 0o000);
  try {
    await expect(copiarSessao({ origem: c.origem, destinoPasta: c.destinoPasta })).rejects.toThrow();
  } finally {
    await fs.chmod(ilegivel, 0o600);
  }
  // O que já tinha sido copiado está inteiro; não sobra temporário e a transcrição (a última) não foi.
  expect(await arvore(c.destinoPasta)).toEqual([`${ID}/meta.json`, `${ID}/tool-results/a.txt`]);
});

test('link simbólico na pasta irmã não é seguido', async () => {
  const c = await cenario();
  await fs.symlink(path.join(c.contaA.pasta, '.credentials.json'), path.join(c.origemPasta, ID, 'atalho.json'));
  const r = await copiarSessao({ origem: c.origem, destinoPasta: c.destinoPasta });
  expect(await arvore(c.destinoPasta)).not.toContain(`${ID}/atalho.json`);
  expect(r.pulados.map((p) => p.motivo)).toEqual([expect.stringMatching(/não é arquivo comum/)]);
});

test('recusa quando a sessão está em uso', async () => {
  const c = await cenario();
  const { d, comandos, estado } = await deps(c.base);
  const r = await continuarEmOutraConta(d, {
    assuntoId: ID,
    sessao: c.sessao,
    contaOrigem: c.contaA,
    destino: c.contaB,
    emUso: { emUso: true, motivo: 'o processo 123 do Claude Code está com esta sessão aberta' },
  });
  expect(r.ok).toBe(false);
  expect(r.mensagem).toMatch(/em uso: o processo 123/);
  expect(comandos).toEqual([]);
  expect(await arvore(c.contaB.pasta)).toEqual([]);
  expect(estado.obter(ID).contaAtual).toBeUndefined();
});

test('abre o Terminal na conta de destino e grava a conta atual', async () => {
  const c = await cenario();
  const { d, comandos, registros, estado } = await deps(c.base);
  const r = await continuarEmOutraConta(d, { assuntoId: ID, sessao: c.sessao, contaOrigem: c.contaA, destino: c.contaB, emUso: livre });
  expect(r).toMatchObject({ ok: true, simulado: false });
  expect(comandos).toEqual([`cd '${c.cwd}' && CLAUDE_CONFIG_DIR='${c.contaB.pasta}' claude --resume ${ID}`]);
  expect(r.comando).toBe(comandos[0]);
  expect(await arvore(c.destinoPasta)).toContain(`${ID}.jsonl`);
  expect(estado.obter(ID).contaAtual).toBe('B2');
  expect(estado.obter(ID).trocas).toEqual([{ de: 'A1', para: 'B2', em: '2026-11-25T12:00:00.000Z' }]);
  expect(registros).toMatchObject([{ acao: 'continuar', alvo: ID, resultado: 'feito', simulado: false }]);
  // A credencial da conta de origem não foi a lugar nenhum.
  expect((await arvore(c.contaB.pasta)).some((a) => a.includes('credentials'))).toBe(false);
});

test('em modo simular nada é copiado, aberto nem gravado', async () => {
  const c = await cenario();
  const { d, comandos, registros, estado } = await deps(c.base, true);
  const r = await continuarEmOutraConta(d, { assuntoId: ID, sessao: c.sessao, contaOrigem: c.contaA, destino: c.contaB, emUso: livre });
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(r.mensagem).toMatch(/Simulação/);
  expect(r.passos).toHaveLength(3);
  expect(r.comando).toContain(`claude --resume ${ID}`);
  expect(comandos).toEqual([]);
  expect(await arvore(c.contaB.pasta)).toEqual([]);
  expect(estado.obter(ID)).toEqual({});
  expect(registros).toMatchObject([{ acao: 'continuar', resultado: 'simulado', simulado: true }]);
});

test('cwd que não existe mais dá erro claro', async () => {
  const c = await cenario();
  const { d, comandos } = await deps(c.base);
  const sessao = { ...c.sessao, cwd: path.join(c.base, 'worktree-apagado') };
  const r = await continuarEmOutraConta(d, { assuntoId: ID, sessao, contaOrigem: c.contaA, destino: c.contaB, emUso: livre });
  expect(r.ok).toBe(false);
  expect(r.mensagem).toMatch(/não existe mais/);
  expect(comandos).toEqual([]);
  expect(await arvore(c.contaB.pasta)).toEqual([]);
});

test('recusa a mesma conta e pasta de projeto estranha; a conta padrão é um destino como os outros, sem CLAUDE_CONFIG_DIR no comando', async () => {
  const c = await cenario();
  const { d } = await deps(c.base);
  const base = { assuntoId: ID, sessao: c.sessao, contaOrigem: c.contaA, emUso: livre };
  expect((await continuarEmOutraConta(d, { ...base, destino: c.contaA })).mensagem).toMatch(/já está na conta/);
  const fora = await continuarEmOutraConta(d, { ...base, destino: c.contaB, sessao: { ...c.sessao, pastaProjeto: '../../fora' } });
  expect(fora.ok).toBe(false);
  expect(await arvore(c.contaB.pasta)).toEqual([]);
});

test('se o Terminal não abre, a troca não é registrada e a resposta traz o comando', async () => {
  const c = await cenario();
  const { d, estado, registros } = await deps(c.base);
  d.abrir = async () => {
    throw new ErroAcao('não consegui abrir o Terminal: sem permissão');
  };
  const r = await continuarEmOutraConta(d, { assuntoId: ID, sessao: c.sessao, contaOrigem: c.contaA, destino: c.contaB, emUso: livre });
  expect(r.ok).toBe(false);
  expect(r.mensagem).toMatch(/sem permissão/);
  expect(r.comando).toContain('--resume');
  expect(estado.obter(ID).contaAtual).toBeUndefined();
  expect(registros).toMatchObject([{ resultado: 'falhou' }]);
});

// ---------- máquina sem Terminal para o Quadro abrir (Linux) ----------

test('sem Terminal para abrir (Linux): copia, registra a conta nova e devolve o comando para a pessoa copiar', async () => {
  const c = await cenario();
  const { d, comandos, registros, estado } = await deps(c.base);
  const r = await continuarEmOutraConta({ ...d, abrir: null }, { assuntoId: ID, sessao: c.sessao, contaOrigem: c.contaA, destino: c.contaB, emUso: livre });
  expect(r).toMatchObject({ ok: true, simulado: false, copiar: true, mensagem: expect.stringMatching(/copiada para a conta Trabalho[\s\S]*copie o comando/i) });
  expect(r.comando).toBe(`cd '${c.cwd}' && CLAUDE_CONFIG_DIR='${c.contaB.pasta}' claude --resume ${ID}`);
  expect(r.passos.join('\n')).not.toMatch(/Abrir o Terminal/);
  expect(comandos).toEqual([]);
  expect(await arvore(c.destinoPasta)).toContain(`${ID}.jsonl`);
  expect(estado.obter(ID).contaAtual).toBe('B2');
  expect(registros).toMatchObject([{ acao: 'continuar', alvo: ID, resultado: 'feito', simulado: false, detalhe: { copiar: true } }]);
  expect((await arvore(c.contaB.pasta)).some((a) => a.includes('credentials'))).toBe(false);
});

test('sem Terminal para abrir, as recusas e o simular são os de sempre: nada é copiado nem registrado', async () => {
  const c = await cenario();
  const { d, registros, estado } = await deps(c.base, true);
  const base = { assuntoId: ID, sessao: c.sessao, contaOrigem: c.contaA, destino: c.contaB };
  const simulado = await continuarEmOutraConta({ ...d, abrir: null }, { ...base, emUso: livre });
  expect(simulado).toMatchObject({ ok: true, simulado: true, comando: expect.stringContaining(`claude --resume ${ID}`) });
  expect(simulado.copiar).toBeUndefined();
  expect(simulado.passos.join('\n')).toMatch(/Mostrar o comando/);
  const emUso = await continuarEmOutraConta({ ...d, simular: false, abrir: null }, { ...base, emUso: { emUso: true, motivo: 'o processo 123 do Claude Code está com esta sessão aberta' } });
  expect(emUso).toMatchObject({ ok: false, mensagem: expect.stringMatching(/em uso: o processo 123/) });
  expect(await arvore(c.contaB.pasta)).toEqual([]);
  expect(estado.obter(ID)).toEqual({});
  expect(registros.map((x) => x.resultado)).toEqual(['simulado']);
});

// ---------- a pedido de outra máquina, que é quem abre a janela (por ssh) ----------

test('a pedido de outra máquina: confere, copia entre as contas daqui, registra a conta nova e devolve só a pasta', async () => {
  const c = await cenario();
  const { d, comandos, registros, estado } = await deps(c.base);
  const r = await continuarSemJanela({ estado: d.estado, registrar: d.registrar, agora: d.agora, pedidoPor: 'Notebook' }, { assuntoId: ID, sessao: c.sessao, contaOrigem: c.contaA, destino: c.contaB, emUso: livre });
  expect(r).toEqual({ ok: true, pasta: c.cwd });
  // Dados, nunca uma linha de shell.
  expect(JSON.stringify(r)).not.toMatch(/claude|--resume|CLAUDE_CONFIG_DIR/);
  expect(comandos).toEqual([]);
  expect(await arvore(c.destinoPasta)).toEqual([`${ID}.jsonl`, `${ID}/meta.json`, `${ID}/tool-results/a.txt`, `${ID}/tool-results/b.txt`]);
  expect(estado.obter(ID).contaAtual).toBe('B2');
  expect(estado.obter(ID).trocas).toEqual([{ de: 'A1', para: 'B2', em: '2026-11-25T12:00:00.000Z' }]);
  expect(registros).toMatchObject([{ acao: 'continuar', alvo: ID, resultado: 'feito', simulado: false, detalhe: { de: 'A1', para: 'B2', pedidoPor: 'Notebook' } }]);
  expect(JSON.stringify(registros)).not.toContain('--resume');
  expect((await arvore(c.contaB.pasta)).some((a) => a.includes('credentials'))).toBe(false);
});

test('a pedido de outra máquina, as conferências são as de sempre: sessão em uso, mesma conta, pasta e nome estranho recusam sem copiar', async () => {
  const c = await cenario();
  const { d, registros, estado } = await deps(c.base);
  const dd = { estado: d.estado, registrar: d.registrar, agora: d.agora, pedidoPor: 'Notebook' };
  const base = { assuntoId: ID, sessao: c.sessao, contaOrigem: c.contaA, destino: c.contaB, emUso: livre };
  expect(await continuarSemJanela(dd, { ...base, emUso: { emUso: true, motivo: 'a transcrição foi gravada há menos de 2 minutos' } })).toEqual({ ok: false, mensagem: expect.stringMatching(/em uso: a transcrição foi gravada/) });
  expect(await continuarSemJanela(dd, { ...base, destino: c.contaA })).toEqual({ ok: false, mensagem: expect.stringMatching(/já está na conta/) });
  expect(await continuarSemJanela(dd, { ...base, sessao: { ...c.sessao, cwd: path.join(c.base, 'apagada') } })).toEqual({ ok: false, mensagem: expect.stringMatching(/não existe mais/) });
  expect(await continuarSemJanela(dd, { ...base, sessao: { ...c.sessao, pastaProjeto: '../../fora' } })).toMatchObject({ ok: false });
  expect(await continuarSemJanela(dd, { ...base, sessao: { ...c.sessao, sessionId: 'x; id' } })).toMatchObject({ ok: false });
  expect(await arvore(c.contaB.pasta)).toEqual([]);
  expect(estado.obter(ID)).toEqual({});
  expect(registros).toEqual([]);
});

test('a pedido de outra máquina: cópia que falha não registra a conta nova', async () => {
  const c = await cenario();
  const { d, registros, estado } = await deps(c.base);
  const ilegivel = path.join(c.origemPasta, ID, 'tool-results', 'b.txt');
  await fs.chmod(ilegivel, 0o000);
  try {
    const r = await continuarSemJanela({ estado: d.estado, registrar: d.registrar, agora: d.agora, pedidoPor: 'Notebook' }, { assuntoId: ID, sessao: c.sessao, contaOrigem: c.contaA, destino: c.contaB, emUso: livre });
    expect(r).toEqual({ ok: false, mensagem: expect.stringMatching(/Não foi possível copiar a conversa para a conta Trabalho/) });
  } finally {
    await fs.chmod(ilegivel, 0o600);
  }
  expect(estado.obter(ID).contaAtual).toBeUndefined();
  expect(registros).toMatchObject([{ acao: 'continuar', resultado: 'falhou', detalhe: { pedidoPor: 'Notebook' } }]);
});
