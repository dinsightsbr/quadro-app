// "Atualizar" e os avisos na aplicação e no HTTP de verdade, com git, npm e systemctl de mentira
// (`testes/atualizarFalso.ts`). Nada vai à rede, nada compila e nada reinicia de verdade.

import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { cenaDeAtualizar, COMMIT_A, COMMIT_B, type Cena } from '../testes/atualizarFalso.ts';
import { pastaTemp } from '../testes/apoio.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { entradaAberta } from '../testes/entrada.ts';

const apps: App[] = [];
const abertos: http.Server[] = [];
afterEach(async () => {
  for (const s of abertos.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  for (const app of apps.splice(0)) await app.parar();
});

const BIN = { git: '/git-de-mentira/git', npm: '/npm-de-mentira/npm', systemctl: '/systemctl-de-mentira/systemctl' };

async function subir(o: { simular?: boolean; reinicio?: string; cena?: Cena; agora?: () => number; sdk?: boolean | 'sem-instalada' } = {}) {
  const base = await pastaTemp();
  const web = path.join(base, 'web');
  await fs.mkdir(web, { recursive: true });
  await fs.writeFile(path.join(web, 'index.html'), '<!doctype html><title>Quadro</title>');
  const dados = path.join(base, 'dados');
  await fs.mkdir(path.join(base, '.claude', 'projects'), { recursive: true });
  const cfg = lerConfig(
    {
      ...(o.simular ? { QUADRO_SIMULAR: '1' } : {}),
      QUADRO_REINICIO: o.reinicio ?? 'systemd',
      QUADRO_GIT: BIN.git,
      QUADRO_NPM: BIN.npm,
      QUADRO_SYSTEMCTL: BIN.systemctl,
      QUADRO_GH: '/gh-de-mentira/gh',
      QUADRO_WEB: web,
      QUADRO_ISESSIONS: path.join(base, 'sem-isessions'),
      QUADRO_DADOS: dados,
      QUADRO_SOQUETE: '0',
      QUADRO_REGISTRO_APP: '0',
    },
    base,
    'linux',
    'servidor',
  );
  const f = cenaDeAtualizar(o.cena, BIN);
  const app = await criarApp(cfg, { rodar: f.rodar, home: base, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' }, ...(o.agora ? { agora: o.agora } : {}) });
  apps.push(app);
  const local = criarServidorHttp(app, cfg, { entrada: entradaAberta });
  abertos.push(local);
  const pl = (await escutar(local, 0)).port;
  const pedir = (porta: number, caminho: string, corpo?: unknown, cabecalhos: Record<string, string> = {}): Promise<{ status: number; cookie: string; json: Record<string, unknown> }> =>
    new Promise((resolve, reject) => {
      const texto = corpo === undefined ? undefined : JSON.stringify(corpo);
      const req = http.request({ host: '127.0.0.1', port: porta, method: texto === undefined ? 'GET' : 'POST', path: caminho, headers: { ...(texto !== undefined ? { 'content-type': 'application/json' } : {}), ...cabecalhos } }, (res) => {
        const pedacos: Buffer[] = [];
        res.on('data', (p: Buffer) => pedacos.push(p));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, cookie: String(res.headers['set-cookie'] ?? ''), json: JSON.parse(Buffer.concat(pedacos).toString('utf8') || '{}') as Record<string, unknown> }));
      });
      req.on('error', reject);
      req.end(texto);
    });
  const doQuadro = (caminho: string, corpo?: unknown) => pedir(pl, caminho, corpo);
  // Outra máquina pareada (o notebook pedindo ao servidor pelo repasse): chega em /par/api com o token do par.
  const comPar = Object.assign(Object.create(app) as App, { maquinas: Object.assign(Object.create(app.maquinas) as App['maquinas'], { parDoToken: (c: string | undefined) => (c === 'Bearer token-do-par' ? { nome: 'Notebook' } : null) }) });
  const par = criarServidorHttp(comPar, cfg, { entrada: entradaAberta });
  abertos.push(par);
  const pp = (await escutar(par, 0)).port;
  const doPar = (caminho: string, corpo?: unknown) => pedir(pp, caminho.replace(/^\/api\//, '/par/api/'), corpo, { authorization: 'Bearer token-do-par' });
  const acoes = async () =>
    (await fs.readFile(path.join(dados, 'acoes.log'), 'utf8').catch(() => ''))
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .filter((a) => String(a.acao).endsWith('-quadro'));
  return { app, dados, doQuadro, doPar, acoes, ...f, pasta: cfg.atualizar.pasta };
}

const esperar = async (cond: () => boolean | Promise<boolean>, ms = 4000) => {
  const fim = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > fim) throw new Error('a condição não chegou a tempo');
    await new Promise((r) => setTimeout(r, 50));
  }
};

test('GET /api/versao: do quadro daqui e pelo par', async () => {
  const s = await subir();
  const v = (await s.doQuadro('/api/versao')).json;
  expect(v).toMatchObject({ maquina: 'servidor', checkout: COMMIT_A, branch: 'main', atras: 3, reinicio: 'systemd', impedimento: null });
  // Todo git roda no checkout deste servidor.
  expect(s.chamadas.filter((c) => c.cmd === 'git').every((c) => c.cwd === s.pasta)).toBe(true);
  expect((await s.doPar('/api/versao')).status).toBe(200);
  // buscar=1 roda o git fetch do origin.
  await s.doQuadro('/api/versao?buscar=1');
  expect(s.linhas()).toContain('git fetch --quiet --no-tags origin main');
});

test('Atualizar pelo quadro daqui: responde antes, reinicia depois pelo systemd, e o acoes.log diz quem pediu', async () => {
  const s = await subir({ cena: { arquivos: ['web/src/App.tsx'] } });
  const r = await s.doQuadro('/api/versao/atualizar', {});
  expect(r.status).toBe(200);
  expect(r.json).toMatchObject({ ok: true, simulado: false });
  // A resposta chegou e o systemctl ainda não rodou.
  expect(s.linhas().some((l) => l.startsWith('systemctl'))).toBe(false);
  expect(s.linhas()).toContain(`git merge --ff-only ${COMMIT_B}`);
  await esperar(() => s.linhas().includes('systemctl --user --no-block restart quadro-app'));
  const acoes = await s.acoes();
  expect(acoes[0]).toMatchObject({ acao: 'atualizar-quadro', alvo: 'servidor', resultado: 'feito', detalhe: { por: 'quadro' } });
  expect(acoes.some((a) => a.acao === 'reiniciar-quadro')).toBe(true);
});

test('Atualizar pelo par (o notebook, pelo repasse): vale, com "outra-maquina" no registro', async () => {
  const s = await subir({ reinicio: 'manual' });
  const r = await s.doPar('/api/versao/atualizar', {});
  expect(r.json).toMatchObject({ ok: true });
  expect((await s.acoes())[0]).toMatchObject({ detalhe: { por: 'outra-maquina' } });
});

test('em simulação só descreve: nem fetch, nem merge, nem npm, nem systemctl', async () => {
  const s = await subir({ simular: true, cena: { arquivos: ['package-lock.json'] } });
  const r = await s.doQuadro('/api/versao/atualizar', {});
  expect(r.json).toMatchObject({ ok: true, simulado: true });
  expect((r.json.passos as string[]).join('\n')).toMatch(/npm ci/);
  expect(s.linhas().some((l) => /^git (fetch|merge |reset)|^npm|^systemctl/.test(l))).toBe(false);
  expect((await s.acoes())[0]).toMatchObject({ acao: 'atualizar-quadro', resultado: 'simulado' });
});

test('build que falha: o motivo volta na resposta e nada reinicia', async () => {
  const s = await subir({ cena: { buildFalha: 'web/src/App.tsx(3,1): error TS1005: esperado ;' } });
  const r = await s.doQuadro('/api/versao/atualizar', {});
  expect(r.json).toMatchObject({ ok: false });
  expect(String(r.json.mensagem)).toContain('error TS1005');
  await new Promise((r) => setTimeout(r, 1800));
  expect(s.linhas().some((l) => l.startsWith('systemctl'))).toBe(false);
});
