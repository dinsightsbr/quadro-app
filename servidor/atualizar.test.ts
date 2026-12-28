// "Atualizar" o Quadro com git, npm e systemctl de mentira: nada roda de verdade.

import { expect, test } from 'vitest';
import type { ReinicioDoQuadro } from '../compartilhado/tipos.ts';
import type { EntradaRegistro } from './acoes/registro.ts';
import { criarAtualizador } from './atualizar.ts';
import { cenaDeAtualizar, COMMIT_A as A, COMMIT_B as B, type Cena } from '../testes/atualizarFalso.ts';

function montar(c: Cena = {}, o: { simular?: boolean; reinicio?: ReinicioDoQuadro; ocupado?: string | null } = {}) {
  const f = cenaDeAtualizar(c);
  const registros: EntradaRegistro[] = [];
  const agendados: { fn: () => void; ms: number }[] = [];
  const atualizador = criarAtualizador({
    pasta: '/checkout/quadro',
    maquina: 'Servidor',
    simular: o.simular ?? false,
    reinicio: o.reinicio ?? 'systemd',
    rodar: f.rodar,
    bin: { git: 'git', npm: 'npm', systemctl: 'systemctl' },
    envNpm: { PATH: '/node/bin:/usr/bin' },
    registrar: async (e) => void registros.push(e),
    agora: () => Date.parse('2026-12-02T12:00:00Z'),
    agendar: (fn, ms) => void agendados.push({ fn, ms }),
    ocupado: () => o.ocupado ?? null,
  });
  return { ...f, registros, agendados, atualizador };
}

test('a versão diz o commit do processo, o do checkout, a data, a branch e quantos commits está atrás', async () => {
  const m = montar();
  await m.atualizador.iniciar();
  const v = await m.atualizador.versao({ buscar: false });
  expect(v).toMatchObject({ maquina: 'Servidor', commit: A, checkout: A, branch: 'main', atras: 3, alteracoes: 0, data: '2026-12-01T10:00:00-03:00', reinicio: 'systemd', impedimento: null, atualizando: false,});
  // Sem pedir busca, nada vai à rede.
  expect(m.linhas().some((l) => l.startsWith('git fetch'))).toBe(false);
  expect(m.chamadas.every((x) => x.cwd === '/checkout/quadro')).toBe(true);
});

test('buscar roda o git fetch do remoto origin que já existe (sem URL); de novo logo depois, não repete', async () => {
  const m = montar();
  const v = await m.atualizador.versao({ buscar: true });
  expect(m.linhas().filter((l) => l.startsWith('git fetch'))).toEqual(['git fetch --quiet --no-tags origin main']);
  expect(v.erroBusca).toBeNull();
  await m.atualizador.versao({ buscar: true });
  expect(m.linhas().filter((l) => l.startsWith('git fetch'))).toHaveLength(1);
});

test('a busca que falha aparece com a primeira linha do erro', async () => {
  const m = montar({ fetchFalha: true });
  const v = await m.atualizador.versao({ buscar: true });
  expect(v.erroBusca).toBe('fatal: unable to access the remote');
});

test('fast-forward: pull só até o commit conferido, npm ci só com o lockfile mudado, build e o reinício agendado depois da resposta', async () => {
  const m = montar({ arquivos: ['package-lock.json', 'web/src/App.tsx'] });
  await m.atualizador.iniciar();
  const r = await m.atualizador.atualizar('quadro');
  expect(r.ok).toBe(true);
  expect(r.simulado).toBe(false);
  expect(r.mensagem).toContain('reinicia');
  const l = m.linhas();
  expect(l).toContain(`git merge --ff-only ${B}`);
  expect(l).toContain('npm ci');
  expect(l).toContain('npm run build');
  // O build vem depois do pull, e o npm ci antes do build.
  expect(l.indexOf('npm ci')).toBeGreaterThan(l.indexOf(`git merge --ff-only ${B}`));
  expect(l.indexOf('npm run build')).toBeGreaterThan(l.indexOf('npm ci'));
  // O npm roda com o PATH do node do servidor.
  expect(m.chamadas.find((x) => x.cmd === 'npm')?.env?.PATH).toBe('/node/bin:/usr/bin');
  // Nada reinicia antes de a resposta sair: o reinício está só agendado.
  expect(l.some((x) => x.startsWith('systemctl'))).toBe(false);
  expect(m.agendados).toHaveLength(1);
  m.agendados[0]!.fn();
  await new Promise((r) => setTimeout(r, 0));
  expect(m.linhas().filter((x) => x.startsWith('systemctl')).at(-1)).toBe('systemctl --user --no-block restart quadro-app');
  const feito = m.registros.find((x) => x.acao === 'atualizar-quadro');
  expect(feito).toMatchObject({ resultado: 'feito', simulado: false, detalhe: { de: A.slice(0, 12), para: B.slice(0, 12), npmCi: true, por: 'quadro' } });
  expect(m.registros.some((x) => x.acao === 'reiniciar-quadro')).toBe(true);
  // Depois de atualizar, o processo continua no commit antigo até reiniciar.
  const v = await m.atualizador.versao({ buscar: false });
  expect(v.commit).toBe(A);
  expect(v.checkout).toBe(B);
});

test('sem o lockfile mudado, nada de npm ci; mudança só na interface reinicia só o Quadro', async () => {
  const m = montar({ arquivos: ['web/src/App.tsx'] });
  expect((await m.atualizador.atualizar('quadro')).ok).toBe(true);
  expect(m.linhas()).not.toContain('npm ci');
  expect(m.linhas()).toContain('npm run build');
  m.agendados[0]!.fn();
  await new Promise((r) => setTimeout(r, 0));
  expect(m.linhas().filter((x) => x.startsWith('systemctl'))).toEqual(['systemctl --user --no-block restart quadro-app']);
});

test('não fast-forward: recusa sem mexer em nada', async () => {
  const m = montar({ ancestral: false });
  const r = await m.atualizador.atualizar('quadro');
  expect(r.ok).toBe(false);
  expect(r.mensagem).toMatch(/fast-forward/);
  expect(m.linhas().some((l) => l.startsWith('git merge --ff-only') || l.startsWith('npm'))).toBe(false);
  expect(m.agendados).toHaveLength(0);
  expect(m.registros.at(-1)).toMatchObject({ acao: 'atualizar-quadro', resultado: 'recusado' });
});

test('mudança local no checkout: recusa antes de buscar', async () => {
  const m = montar({ status: ' M servidor/app.ts\n?? rascunho.txt\n' });
  const r = await m.atualizador.atualizar('quadro');
  expect(r.ok).toBe(false);
  expect(r.mensagem).toMatch(/2 arquivos com mudança local/);
  expect(m.linhas().some((l) => l.startsWith('git fetch') || l.startsWith('git merge --ff-only'))).toBe(false);
  const v = await m.atualizador.versao({ buscar: false });
  expect(v.impedimento).toMatch(/mudança local/);
});

test('branch que não é a main (ou HEAD solto): recusa', async () => {
  for (const branch of ['onda2/outra', null]) {
    const m = montar({ branch });
    const r = await m.atualizador.atualizar('quadro');
    expect(r.ok).toBe(false);
    expect(r.mensagem).toMatch(/main/);
    expect(m.linhas().some((l) => l.startsWith('git merge --ff-only'))).toBe(false);
  }
});

test('sem o remoto origin: recusa', async () => {
  const m = montar({ semOrigin: true });
  const r = await m.atualizador.atualizar('quadro');
  expect(r.ok).toBe(false);
  expect(r.mensagem).toMatch(/origin/);
});

test('já na versão da origin/main: nada a fazer, nada reinicia', async () => {
  const m = montar({ head: B, origem: B });
  const r = await m.atualizador.atualizar('quadro');
  expect(r.ok).toBe(true);
  expect(r.mensagem).toMatch(/em dia/);
  expect(m.linhas().some((l) => l.startsWith('git merge --ff-only') || l.startsWith('npm'))).toBe(false);
  expect(m.agendados).toHaveLength(0);
});

test('build que falha: nada reinicia, a pasta volta ao commit de antes, e o motivo vai para a tela e o registro', async () => {
  const m = montar({ arquivos: ['package-lock.json'], buildFalha: 'servidor/app.ts(10,3): error TS2322: tipo errado\n', buildFalhaUmaVez: true });
  const r = await m.atualizador.atualizar('quadro');
  expect(r.ok).toBe(false);
  expect(r.mensagem).toContain('error TS2322');
  expect(r.mensagem).toMatch(/nada reiniciou/);
  expect(m.agendados).toHaveLength(0);
  expect(m.linhas()).toContain(`git reset --keep ${A}`);
  expect(m.head()).toBe(A);
  // Com o lockfile mudado, a volta reinstala as dependências de antes e recompila.
  expect(m.linhas().filter((l) => l === 'npm ci')).toHaveLength(2);
  expect(m.linhas().filter((l) => l === 'npm run build')).toHaveLength(2);
  expect(m.registros.at(-1)).toMatchObject({ acao: 'atualizar-quadro', resultado: 'falhou', detalhe: { passo: 'build', voltou: true } });
  const v = await m.atualizador.versao({ buscar: false });
  expect(v.ultima).toMatchObject({ ok: false });
});

test('npm ci que falha: também volta e nada reinicia', async () => {
  const m = montar({ arquivos: ['package-lock.json'], ciFalha: true });
  const r = await m.atualizador.atualizar('quadro');
  expect(r.ok).toBe(false);
  expect(r.mensagem).toContain('npm ERR!');
  expect(m.agendados).toHaveLength(0);
  expect(m.head()).toBe(A);
});

test('reinício manual: atualiza e diz para reiniciar o servidor', async () => {
  const m = montar({}, { reinicio: 'manual' });
  const r = await m.atualizador.atualizar('quadro');
  expect(r.ok).toBe(true);
  expect(r.mensagem).toMatch(/reinicie o servidor/);
  expect(m.agendados).toHaveLength(0);
  expect(m.linhas().some((l) => l.startsWith('systemctl') || l.startsWith('kill'))).toBe(false);
});

test('em simulação: confere, não busca, não mexe e só descreve', async () => {
  const m = montar({ arquivos: ['package-lock.json', 'servidor/x.ts'] }, { simular: true });
  const r = await m.atualizador.atualizar('quadro');
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(r.passos.join('\n')).toMatch(/npm ci/);
  const l = m.linhas();
  expect(l.some((x) => x.startsWith('git fetch') || x.startsWith('git merge --ff-only') || x.startsWith('npm') || x.startsWith('systemctl'))).toBe(false);
  expect(m.agendados).toHaveLength(0);
  expect(m.registros.at(-1)).toMatchObject({ acao: 'atualizar-quadro', resultado: 'simulado', simulado: true });
  // Nem a versão busca em simulação.
  await m.atualizador.versao({ buscar: true });
  expect(m.linhas().some((x) => x.startsWith('git fetch'))).toBe(false);
});

test('com um turno em andamento, recusa antes de mexer (o reinício derrubaria a conversa)', async () => {
  const m = montar({}, { ocupado: '1 sessão do Quadro no meio de um turno' });
  const r = await m.atualizador.atualizar('quadro');
  expect(r.ok).toBe(false);
  expect(r.mensagem).toMatch(/no meio de um turno/);
  expect(m.linhas().some((l) => l.startsWith('git merge --ff-only'))).toBe(false);
});

test('duas atualizações ao mesmo tempo: a segunda é recusada', async () => {
  const m = montar({}, { reinicio: 'manual' });
  const [r1, r2] = await Promise.all([m.atualizador.atualizar('quadro'), m.atualizador.atualizar('quadro')]);
  expect([r1.ok, r2.ok].sort()).toEqual([false, true]);
  expect([r1, r2].find((r) => !r.ok)?.mensagem).toMatch(/já está atualizando/);
});

test('o systemctl que falha fica no registro', async () => {
  const m = montar({ systemctlFalha: true });
  await m.atualizador.atualizar('quadro');
  m.agendados[0]!.fn();
  await new Promise((r) => setTimeout(r, 0));
  expect(m.registros.find((x) => x.acao === 'reiniciar-quadro' && x.resultado === 'falhou')).toBeTruthy();
});
