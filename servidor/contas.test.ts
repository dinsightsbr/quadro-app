import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { lerContasComAvisos, siglaDe } from './contas.ts';

const lerContas = async (...a: Parameters<typeof lerContasComAvisos>) => (await lerContasComAvisos(...a)).contas;

async function preparar(conteudo: string | null) {
  const home = await pastaTemp();
  const pastaISessions = path.join(home, 'iSessions');
  await fs.mkdir(pastaISessions, { recursive: true });
  if (conteudo !== null) await fs.writeFile(path.join(pastaISessions, 'accounts.json'), conteudo);
  return { home, pastaISessions, cfg: { pastaApp: path.join(home, '.claude'), pastasISessions: [pastaISessions] } };
}

test('junta a conta padrão com as contas do accounts.json', async () => {
  const { home, cfg } = await preparar(
    JSON.stringify([
      { id: 'A1', name: 'Pessoal', isEnabled: true, source: { local: { configDir: '~/.claude-equipe' } } },
      { id: 'B2', name: 'consultoria · testes', isEnabled: true, source: { local: { configDir: '~/.c6' } } },
    ]),
  );
  const contas = await lerContas(cfg, home);
  expect(contas.map((c) => [c.id, c.nome, c.sigla, c.cor, c.pasta, c.app])).toEqual([
    ['padrao', 'Padrão', 'Pa', 'azul', `${home}/.claude`, true],
    ['A1', 'Pessoal', 'Pe', 'roxo', `${home}/.claude-equipe`, false],
    ['B2', 'consultoria · testes', 'Co', 'verde', `${home}/.c6`, false],
  ]);
});

test('accounts.json pela metade (o iSessions gravando): vale a última lista boa, com aviso', async () => {
  const bom = JSON.stringify([{ id: 'A1', name: 'Pessoal', isEnabled: true, source: { local: { configDir: '~/.claude-equipe' } } }]);
  const { home, cfg } = await preparar(bom);
  expect((await lerContas(cfg, home)).map((c) => c.id)).toEqual(['padrao', 'A1']);
  const arquivo = path.join(cfg.pastasISessions[0]!, 'accounts.json');
  await fs.writeFile(arquivo, bom.slice(0, 20));
  const lido = await lerContasComAvisos(cfg, home);
  expect(lido.contas.map((c) => c.id)).toEqual(['padrao', 'A1']);
  expect(lido.avisos.join(' ')).toMatch(/accounts\.json/);
  // Sem leitura boa antes, o ilegível continua sendo "sem iSessions"; e o arquivo que sumiu de verdade também.
  const outro = await preparar('{');
  expect((await lerContas(outro.cfg, outro.home)).map((c) => c.id)).toEqual(['padrao']);
  await fs.rm(arquivo);
  expect((await lerContas(cfg, home)).map((c) => c.id)).toEqual(['padrao']);
});

test('sem iSessions, as contas vêm do arquivo de configuração', async () => {
  const { home, cfg } = await preparar(null);
  const arquivoContas = path.join(home, 'config', 'contas.json');
  await fs.mkdir(path.dirname(arquivoContas), { recursive: true });
  await fs.writeFile(
    arquivoContas,
    JSON.stringify({
      contas: [
        { nome: 'Trabalho', pasta: '~/.claude-trabalho' },
        { id: 'V1', nome: 'Extra', pasta: '~/.claude-extra', token: 'nunca lido' },
        { nome: 'sem pasta' },
        { nome: 'repetida', pasta: '~/.claude-trabalho' },
      ],
    }),
  );
  const contas = await lerContas({ ...cfg, arquivoContas }, home);
  expect(contas.map((c) => [c.id, c.nome, c.pasta])).toEqual([
    ['padrao', 'Padrão', `${home}/.claude`],
    [expect.stringMatching(/^conta-claude-trabalho-[0-9a-f]{6}$/), 'Trabalho', `${home}/.claude-trabalho`],
    ['V1', 'Extra', `${home}/.claude-extra`],
  ]);
  expect(JSON.stringify(contas)).not.toContain('nunca lido');
});

test('arquivo de contas ausente ou inválido deixa só a conta padrão; com o iSessions, as contas dele e as do arquivo valem juntas', async () => {
  const { home, cfg } = await preparar(null);
  const arquivoContas = path.join(home, 'contas.json');
  expect((await lerContas({ ...cfg, arquivoContas }, home)).map((c) => c.id)).toEqual(['padrao']);
  await fs.writeFile(arquivoContas, '{ isto não é json');
  expect((await lerContas({ ...cfg, arquivoContas }, home)).map((c) => c.id)).toEqual(['padrao']);
  await fs.writeFile(arquivoContas, JSON.stringify({ contas: [{ nome: 'Trabalho', pasta: '~/.claude-trabalho' }] }));
  await fs.writeFile(
    path.join(cfg.pastasISessions[0]!, 'accounts.json'),
    JSON.stringify([{ id: 'A1', name: 'Pessoal', source: { local: { configDir: '~/.claude-equipe' } } }]),
  );
  expect((await lerContas({ ...cfg, arquivoContas }, home)).map((c) => c.id)).toEqual(['padrao', 'A1', expect.stringMatching(/^conta-claude-trabalho-/)]);
});

test('o id padrão vem da pasta, não da posição: inserir uma conta antes não muda o id das outras', async () => {
  const { home, cfg } = await preparar(null);
  const arquivoContas = path.join(home, 'contas.json');
  const ids = async (contas: object[]) => {
    await fs.writeFile(arquivoContas, JSON.stringify({ contas }));
    return new Map((await lerContas({ ...cfg, arquivoContas }, home)).map((c) => [c.pasta, c.id]));
  };
  const trabalho = `${home}/.claude-trabalho`;
  const antes = await ids([{ nome: 'Trabalho', pasta: '~/.claude-trabalho' }]);
  const depois = await ids([{ nome: 'Extra', pasta: '~/.claude-extra' }, { nome: 'Trabalho', pasta: '~/.claude-trabalho' }]);
  expect(antes.get(trabalho)).toMatch(/^conta-claude-trabalho-[0-9a-f]{6}$/);
  expect(depois.get(trabalho)).toBe(antes.get(trabalho));
  expect(depois.get(`${home}/.claude-extra`)).not.toBe(antes.get(trabalho));
});

test('recusa id repetido e o id da conta padrão no arquivo de contas, com aviso', async () => {
  const { home, cfg } = await preparar(null);
  const arquivoContas = path.join(home, 'contas.json');
  await fs.writeFile(
    arquivoContas,
    JSON.stringify({
      contas: [
        { id: 'v', nome: 'Extra', pasta: '~/.claude-extra' },
        { id: 'v', nome: 'Outra', pasta: '~/.claude-outra' },
        { id: 'padrao', nome: 'Falsa', pasta: '~/.claude-falsa' },
      ],
    }),
  );
  const { contas, avisos } = await lerContasComAvisos({ ...cfg, arquivoContas }, home);
  expect(contas.map((c) => c.id)).toEqual(['padrao', 'v']);
  expect(avisos).toHaveLength(2);
  expect(avisos[0]).toContain('Outra');
  expect(avisos[1]).toContain('Falsa');
});

test('arquivo de contas ilegível vira aviso; arquivo ausente, não', async () => {
  const { home, cfg } = await preparar(null);
  const arquivoContas = path.join(home, 'contas.json');
  expect((await lerContasComAvisos({ ...cfg, arquivoContas }, home)).avisos).toEqual([]);
  await fs.writeFile(arquivoContas, '{ "contas": [ { "nome": "Extra", "pasta": "~/.claude-extra" }, ] }');
  const invalido = await lerContasComAvisos({ ...cfg, arquivoContas }, home);
  expect(invalido.contas.map((c) => c.id)).toEqual(['padrao']);
  expect(invalido.avisos).toHaveLength(1);
  expect(invalido.avisos[0]).toContain(arquivoContas);
  await fs.writeFile(arquivoContas, JSON.stringify({ accounts: [] }));
  expect((await lerContasComAvisos({ ...cfg, arquivoContas }, home)).avisos).toHaveLength(1);
});

test('sem accounts.json sobra só a conta padrão', async () => {
  const { home, cfg } = await preparar(null);
  expect((await lerContas(cfg, home)).map((c) => c.id)).toEqual(['padrao']);
});

test('accounts.json inválido sobra só a conta padrão', async () => {
  const { home, cfg } = await preparar('{ isto não é json');
  expect((await lerContas(cfg, home)).map((c) => c.id)).toEqual(['padrao']);
});

test('ignora conta sem pasta local e conta repetida; a que tem a pasta ~/.claude dá o nome à conta padrão', async () => {
  const { home, cfg } = await preparar(
    JSON.stringify([
      { id: 'X', name: 'Nuvem', source: { remote: { url: 'x' } } },
      { id: 'Y', name: 'Mesma do app', source: { local: { configDir: '~/.claude' } } },
      { id: 'Z', name: 'Trabalho', source: { local: { configDir: '~/.claude-trabalho' } } },
      { id: 'Z2', name: 'Trabalho de novo', source: { local: { configDir: '~/.claude-trabalho/' } } },
      'lixo',
      null,
    ]),
  );
  const { contas, apelidos } = await lerContasComAvisos(cfg, home);
  expect(contas.map((c) => [c.id, c.nome, c.app])).toEqual([['padrao', 'Mesma do app', true], ['Z', 'Trabalho', false]]);
  // Os outros ids da mesma pasta ficam conhecidos: é por eles que o iSessions grava as leituras de uso.
  expect([...apelidos]).toEqual([['Y', 'padrao'], ['Z2', 'Z']]);
});

test('as cores seguem a ordem das contas e dão a volta depois da sexta', async () => {
  const contas = Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, name: `Conta ${i}`, source: { local: { configDir: `~/.c${i}` } } }));
  const { home, cfg } = await preparar(JSON.stringify(contas));
  expect((await lerContas(cfg, home)).map((c) => c.cor)).toEqual(['azul', 'roxo', 'verde', 'laranja', 'rosa', 'lima', 'azul']);
});

test('aceita o formato { accounts: [...] }', async () => {
  const { home, cfg } = await preparar(
    JSON.stringify({ accounts: [{ id: 'A1', name: 'Pessoal', source: { local: { configDir: '~/.claude-equipe' } } }] }),
  );
  expect((await lerContas(cfg, home)).map((c) => c.id)).toEqual(['padrao', 'A1']);
});

test('siglaDe', () => {
  expect(siglaDe('RH')).toBe('RH');
  expect(siglaDe('Trabalho')).toBe('Tr');
  expect(siglaDe('Eu')).toBe('Eu');
  expect(siglaDe('consultoria · loja')).toBe('Co');
  expect(siglaDe('  ')).toBe('?');
});

test('lê os dois iSessions e o arquivo do Quadro, nesta ordem, e a mesma pasta não aparece duas vezes (nem por um link)', async () => {
  const { home, cfg } = await preparar(JSON.stringify([{ id: 'p1', name: 'Pessoal', source: { local: { configDir: '~/.claude-pessoal' } } }]));
  const outro = path.join(home, 'outro-isessions');
  await fs.mkdir(outro);
  await fs.writeFile(path.join(outro, 'accounts.json'), JSON.stringify([
    { id: 'x9', name: 'Pessoal de novo', source: { local: { configDir: '~/.claude-pessoal' } } },
    { id: 't1', name: 'Trabalho', source: { local: { configDir: '~/.claude-trabalho' } } },
  ]));
  await fs.mkdir(path.join(home, '.claude-trabalho'));
  await fs.symlink(path.join(home, '.claude-trabalho'), path.join(home, 'atalho'));
  const arquivoContas = path.join(home, 'contas.json');
  await fs.writeFile(arquivoContas, JSON.stringify({ contas: [{ nome: 'O mesmo trabalho', pasta: '~/atalho' }, { id: 'e1', nome: 'Estudos', pasta: '~/.claude-estudos' }] }));
  const { contas, avisos } = await lerContasComAvisos({ ...cfg, pastasISessions: [...cfg.pastasISessions, outro], arquivoContas }, home);
  expect(contas.map((c) => c.nome)).toEqual(['Padrão', 'Pessoal', 'Trabalho', 'Estudos']);
  expect(avisos).toEqual([]);
});

test('nenhum nome de conta tem comportamento especial: só a pasta ~/.claude marca a conta padrão', async () => {
  const nomes = ['Pessoal', 'App do Claude', 'Padrão', 'API', 'Team'];
  const { home, cfg } = await preparar(JSON.stringify(nomes.map((name, i) => ({ id: `c${i}`, name, source: { local: { configDir: `~/.c${i}` } } }))));
  const contas = await lerContas(cfg, home);
  expect(contas.slice(1).map((c) => [c.nome, c.app, c.api])).toEqual(nomes.map((n) => [n, false, undefined]));
});
