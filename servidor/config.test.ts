import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { expandirTil, lerConfig } from './config.ts';

import { soqueteValido } from './maquinas/tunel.ts';

test('as regras de acordar: as do repositório, um arquivo escolhido, ou 0 para desligar', () => {
  expect(lerConfig({}, '/casa', 'linux').arquivoRegrasAcordar?.endsWith('/regras/acordar.yml')).toBe(true);
  expect(lerConfig({ QUADRO_REGRAS_ACORDAR: '~/acordar.yml' }, '/casa', 'linux').arquivoRegrasAcordar).toBe('/casa/acordar.yml');
  expect(lerConfig({ QUADRO_REGRAS_ACORDAR: '0' }, '/casa', 'linux').arquivoRegrasAcordar).toBeNull();
});

test('padrões', () => {
  const c = lerConfig({}, '/casa', 'darwin');
  expect(c.porta).toBe(4327);
  expect(c.simular).toBe(false);
  expect(c.pastaApp).toBe('/casa/.claude');
  expect(c.pastasISessions).toEqual(['/casa/Library/Application Support/br.dinsights.isessions', '/casa/Library/Application Support/iSessions']);
  expect(c.pastaDados).toBe('/casa/Library/Application Support/quadro-app');
  expect(c.arquivoSessoes).toBe('/casa/Library/Application Support/quadro-app/sessoes-do-navegador.json');
  expect(c.terminal).toBe('Terminal');
  expect(c.dias).toBe(14);
  expect(c.bin).toMatchObject({ gh: 'gh', git: 'git', claude: 'claude', ps: 'ps', lsof: 'lsof', osascript: 'osascript', ssh: 'ssh', python: 'python3', systemctl: 'systemctl' });
  // O npm é o que vem com o node deste servidor (sob o systemd, o PATH não tem o do nvm), ou o do PATH.
  expect(c.bin.npm === 'npm' || c.bin.npm === path.join(path.dirname(process.execPath), 'npm')).toBe(true);
  // A plataforma fica na configuração: só no macOS o Quadro tem Terminal para abrir.
  expect(c.plataforma).toBe('darwin');
  expect(lerConfig({}, '/home/dono', 'linux', 'servidor').plataforma).toBe('linux');
});

test('"Atualizar": o checkout é o deste servidor, e o reinício depende de quem o sobe', () => {
  const c = lerConfig({}, '/casa', 'darwin');
  expect(c.atualizar.pasta).toBe(path.resolve(import.meta.dirname, '..'));
  expect(c.atualizar.reinicio).toBe('manual');
  // No Linux, só como serviço do systemd (que põe INVOCATION_ID no ambiente) o Quadro se reinicia sozinho.
  expect(lerConfig({ INVOCATION_ID: 'abc' }, '/casa', 'linux').atualizar.reinicio).toBe('systemd');
  expect(lerConfig({}, '/casa', 'linux').atualizar.reinicio).toBe('manual');
  expect(lerConfig({ QUADRO_REINICIO: 'manual', INVOCATION_ID: 'abc' }, '/casa', 'linux').atualizar.reinicio).toBe('manual');
  expect(lerConfig({ QUADRO_REINICIO: 'qualquer' }, '/casa', 'darwin').atualizar.reinicio).toBe('manual');
  expect(lerConfig({ QUADRO_NPM: '/x/npm', QUADRO_SYSTEMCTL: '/x/systemctl' }, '/casa', 'linux').bin).toMatchObject({ npm: '/x/npm', systemctl: '/x/systemctl' });
});

test('no Linux, dados e configuração seguem o XDG e a máquina leva o nome do host', () => {
  const c = lerConfig({}, '/home/dono', 'linux', 'servidor-exemplo');
  expect(c.pastaDados).toBe('/home/dono/.local/share/quadro-app');
  expect(c.arquivoContas).toBe('/home/dono/.config/quadro-app/contas.json');
  expect(c.arquivoMaquinas).toBe('/home/dono/.local/share/quadro-app/maquinas.json');
  expect(c.maquina).toBe('servidor-exemplo');
  const x = lerConfig(
    { XDG_DATA_HOME: '/dados', XDG_CONFIG_HOME: 'relativo', QUADRO_MAQUINA: 'Servidor', QUADRO_SSH: '/usr/bin/ssh' },
    '/home/dono',
    'linux',
    'servidor-exemplo',
  );
  expect(x.pastaDados).toBe('/dados/quadro-app');
  expect(x.arquivoContas).toBe('/home/dono/.config/quadro-app/contas.json');
  expect(x.maquina).toBe('Servidor');
  expect(x.bin.ssh).toBe('/usr/bin/ssh');
  expect(lerConfig({ QUADRO_CONTAS: '~/c.json', QUADRO_DADOS: '/tmp/d' }, '/home/dono', 'linux', 'h').arquivoContas).toBe('/home/dono/c.json');
});

test('no macOS, os dados ficam em Application Support e a configuração em ~/.config, como no Linux', () => {
  const c = lerConfig({}, '/casa', 'darwin', 'meu-notebook.local');
  expect(c.maquina).toBe('meu-notebook');
  expect(c.arquivoContas).toBe('/casa/.config/quadro-app/contas.json');
  expect(c.arquivoMaquinas).toBe('/casa/Library/Application Support/quadro-app/maquinas.json');
});

test('nenhum padrão coincide com os de outra instalação do Quadro: porta, pastas e soquete têm nome próprio', () => {
  for (const plataforma of ['darwin', 'linux']) {
    const c = lerConfig({}, '/casa', plataforma, 'h');
    expect(c.porta).not.toBe(4317);
    for (const caminho of [c.pastaDados, c.arquivoContas, c.arquivoMaquina, c.soquete!]) expect(caminho).toMatch(/\/\.?quadro-app(\/|$)/);
  }
});

test('nome da máquina: QUADRO_MAQUINA, depois o arquivo `maquina` da pasta de configuração, depois o padrão', () => {
  const lidos: string[] = [];
  const arquivo = (conteudo: string | null) => (caminho: string) => {
    lidos.push(caminho);
    return conteudo;
  };
  const mac = lerConfig({}, '/casa', 'darwin', 'h', arquivo('Notebook novo\n'));
  expect(mac.arquivoMaquina).toBe('/casa/.config/quadro-app/maquina');
  expect(lidos).toEqual(['/casa/.config/quadro-app/maquina']);
  expect(mac.maquina).toBe('Notebook novo');
  const linux = lerConfig({}, '/home/dono', 'linux', 'servidor-host', arquivo('  Servidor  \noutra linha'));
  expect(linux.arquivoMaquina).toBe('/home/dono/.config/quadro-app/maquina');
  expect(linux.maquina).toBe('Servidor');
  // A variável vale sobre o arquivo.
  expect(lerConfig({ QUADRO_MAQUINA: 'Notebook antigo' }, '/casa', 'darwin', 'h', arquivo('Notebook novo')).maquina).toBe('Notebook antigo');
  // Sem arquivo (ou ilegível), o nome do host.
  expect(lerConfig({}, '/casa', 'darwin', 'h', arquivo(null)).maquina).toBe('h');
  expect(lerConfig({}, '/casa', 'darwin', '', arquivo(null)).maquina).toBe('Mac');
  expect(lerConfig({}, '/home/dono', 'linux', 'servidor-host', arquivo(null)).maquina).toBe('servidor-host');
});

test('o arquivo `maquina` de verdade é lido da pasta de configuração', async () => {
  const casa = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-maquina-'));
  try {
    expect(lerConfig({}, casa, 'darwin', 'h').maquina).toBe('h');
    await fs.mkdir(path.join(casa, '.config', 'quadro-app'), { recursive: true });
    await fs.writeFile(path.join(casa, '.config', 'quadro-app', 'maquina'), 'Notebook novo\n');
    expect(lerConfig({}, casa, 'darwin', 'h').maquina).toBe('Notebook novo');
  } finally {
    await fs.rm(casa, { recursive: true, force: true });
  }
});

test('nome da máquina inválido é ignorado: vazio, só espaços ou com caractere de controle; o longo é cortado em 60', () => {
  const sem = () => null;
  expect(lerConfig({ QUADRO_MAQUINA: '   ' }, '/casa', 'darwin', 'h', sem).maquina).toBe('h');
  expect(lerConfig({ QUADRO_MAQUINA: 'Notebook\u001b[31m' }, '/casa', 'darwin', 'h', sem).maquina).toBe('h');
  expect(lerConfig({ QUADRO_MAQUINA: 'Notebook\tnovo' }, '/casa', 'darwin', 'h', sem).maquina).toBe('h');
  expect(lerConfig({ QUADRO_MAQUINA: '  Notebook novo ' }, '/casa', 'darwin', 'h', sem).maquina).toBe('Notebook novo');
  expect(lerConfig({ QUADRO_MAQUINA: 'x'.repeat(80) }, '/casa', 'darwin', 'h', sem).maquina).toBe('x'.repeat(60));
  // Variável inválida cai no arquivo; arquivo inválido cai no padrão.
  expect(lerConfig({ QUADRO_MAQUINA: '\u0007' }, '/casa', 'darwin', 'h', () => 'Notebook novo').maquina).toBe('Notebook novo');
  expect(lerConfig({}, '/casa', 'darwin', 'h', () => '\n\n').maquina).toBe('h');
  expect(lerConfig({}, '/casa', 'darwin', 'h', () => 'Notebook\u0000novo').maquina).toBe('h');
});

test('variáveis de ambiente trocam as pastas, a porta e o terminal', () => {
  const c = lerConfig(
    {
      QUADRO_PORTA: '5000',
      QUADRO_TERMINAL: 'iTerm',
      QUADRO_PASTA_APP: '~/x',
      QUADRO_ISESSIONS: '/tmp/is',
      QUADRO_DADOS: '/tmp/dados',
      QUADRO_WEB: '/tmp/web',
      QUADRO_DIAS: '30',
      QUADRO_GH: '/tmp/gh-falso',
    },
    '/casa',
  );
  expect(c.porta).toBe(5000);
  expect(c.terminal).toBe('iTerm');
  expect(c.pastaApp).toBe('/casa/x');
  expect(c.pastasISessions).toEqual(['/tmp/is']);
  expect(lerConfig({ QUADRO_ISESSIONS: '0' }, '/casa').pastasISessions).toEqual([]);
  expect(c.pastaDados).toBe('/tmp/dados');
  expect(c.pastaWeb).toBe('/tmp/web');
  expect(c.dias).toBe(30);
  expect(c.bin.gh).toBe('/tmp/gh-falso');
  expect(c.bin.git).toBe('git');
});

test('QUADRO_SIMULAR só liga com "1"', () => {
  expect(lerConfig({ QUADRO_SIMULAR: '1' }, '/casa').simular).toBe(true);
  expect(lerConfig({ QUADRO_SIMULAR: '0' }, '/casa').simular).toBe(false);
  expect(lerConfig({ QUADRO_SIMULAR: '' }, '/casa').simular).toBe(false);
  expect(lerConfig({ QUADRO_SIMULAR: 'true' }, '/casa').simular).toBe(false);
});

test('porta inválida volta para a padrão', () => {
  for (const p of ['abc', '0', '70000', '-1', '80.5']) {
    expect(lerConfig({ QUADRO_PORTA: p }, '/casa').porta).toBe(4327);
  }
});

test('terminal desconhecido e dias inválidos voltam ao padrão', () => {
  const c = lerConfig({ QUADRO_TERMINAL: 'Warp', QUADRO_DIAS: 'x' }, '/casa');
  expect(c.terminal).toBe('Terminal');
  expect(c.dias).toBe(14);
});

test('soquete: ~/.quadro-app/quadro.sock nos dois sistemas, desligado em simular, e QUADRO_SOQUETE troca', () => {
  for (const plataforma of ['darwin', 'linux']) expect(lerConfig({}, '/casa', plataforma).soquete).toBe('/casa/.quadro-app/quadro.sock');
  expect(lerConfig({ QUADRO_SIMULAR: '1' }, '/casa', 'linux').soquete).toBeNull();
  expect(lerConfig({ QUADRO_SIMULAR: '1', QUADRO_SOQUETE: '1' }, '/casa', 'linux').soquete).toBe('/casa/.quadro-app/quadro.sock');
  expect(lerConfig({ QUADRO_SOQUETE: '0' }, '/casa', 'linux').soquete).toBeNull();
  expect(lerConfig({ QUADRO_SOQUETE: '/run/q/q.sock' }, '/casa', 'darwin').soquete).toBe('/run/q/q.sock');
  expect(lerConfig({ QUADRO_SOQUETE: 'relativo.sock' }, '/casa', 'linux').soquete).toBe('/casa/.quadro-app/quadro.sock');
});

test('com os dados noutra pasta, o soquete vai junto, se o túnel aceitar o caminho', () => {
  expect(lerConfig({ QUADRO_DADOS: '/tmp/d' }, '/casa', 'darwin').soquete).toBe('/tmp/d/quadro.sock');
  // Caminho com espaço o túnel recusa: vale o padrão.
  const comEspaco = lerConfig({ QUADRO_DADOS: '/tmp/com espaço' }, '/casa', 'darwin').soquete!;
  expect(comEspaco).toBe('/casa/.quadro-app/quadro.sock');
  expect(soqueteValido(comEspaco)).toBe(true);
});

test('expandirTil', () => {
  expect(expandirTil('~/a b', '/casa')).toBe('/casa/a b');
  expect(expandirTil('~', '/casa')).toBe('/casa');
  expect(expandirTil('/abs/~x', '/casa')).toBe('/abs/~x');
});

test('registro do app do Claude: o caminho de verdade só no macOS; a variável troca a pasta ou desliga a leitura', () => {
  expect(lerConfig({}, '/casa', 'darwin').pastaRegistroApp).toBe('/casa/Library/Application Support/Claude/claude-code-sessions');
  expect(lerConfig({}, '/home/dono', 'linux', 'servidor').pastaRegistroApp).toBeNull();
  expect(lerConfig({ QUADRO_REGISTRO_APP: '~/registro' }, '/casa', 'darwin').pastaRegistroApp).toBe('/casa/registro');
  expect(lerConfig({ QUADRO_REGISTRO_APP: '/tmp/registro' }, '/home/dono', 'linux', 'servidor').pastaRegistroApp).toBe('/tmp/registro');
  expect(lerConfig({ QUADRO_REGISTRO_APP: '0' }, '/casa', 'darwin').pastaRegistroApp).toBeNull();
});
