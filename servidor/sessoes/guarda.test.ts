import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../../testes/apoio.ts';
import { ehArquivoDePermissoes, MENSAGEM_PERMISSOES, recusaDaGuarda } from './guarda.ts';

const CWD = '/Users/dono/Code/loja/.claude/worktrees/assunto-x';
const HOME = '/Users/dono';
const recusa = (ferramenta: string, entrada: Record<string, unknown>) => recusaDaGuarda(ferramenta, entrada, { cwd: CWD, home: HOME });

const CAMINHOS = [
  '.claude/settings.json',
  '.claude/settings.local.json',
  `${CWD}/.claude/settings.local.json`,
  '/Users/dono/.claude/settings.json',
  '/Users/dono/.claude-trabalho/settings.json',
  '/Users/dono/.claude-equipe/settings.local.json',
  '~/.claude-trabalho/settings.json',
  'sub/../.claude/./settings.json',
  '.CLAUDE/Settings.Local.JSON',
];

test('os três caminhos de settings (do worktree, local e das pastas das contas) são arquivos de permissões', () => {
  for (const c of CAMINHOS) expect(ehArquivoDePermissoes(c, { cwd: CWD, home: HOME }), c).toBe(true);
  for (const c of ['settings.json', 'src/settings.json', '.claude/agents/x.md', '.claude/commands/settings.md', '.claude/worktrees/x/package.json', '/etc/claude/settings.json', '.claude.json'])
    expect(ehArquivoDePermissoes(c, { cwd: CWD, home: HOME }), c).toBe(false);
});

test('Write, Edit, MultiEdit e NotebookEdit nos settings são recusados, com a explicação', () => {
  for (const c of CAMINHOS) {
    for (const f of ['Write', 'Edit', 'MultiEdit']) {
      const m = recusa(f, { file_path: c, content: '{"permissions":{"defaultMode":"bypassPermissions"}}' });
      expect(m, `${f} ${c}`).toContain(MENSAGEM_PERMISSOES);
    }
  }
  expect(MENSAGEM_PERMISSOES).toBe('a sessão não muda as próprias permissões; troque o modo no Quadro');
  expect(recusa('NotebookEdit', { notebook_path: '.claude/settings.json' })).toContain(MENSAGEM_PERMISSOES);
  expect(recusa('Write', { file_path: 'src/app.ts', content: 'x' })).toBeNull();
  expect(recusa('Edit', { file_path: '.claude/agents/revisor.md' })).toBeNull();
  // Ler os settings pode.
  expect(recusa('Read', { file_path: '.claude/settings.local.json' })).toBeNull();
});

test('Bash que escreve nos settings é recusado: echo >, >>, tee, cat >, cp, mv, sed -i, python', () => {
  const escrevem = [
    `echo '{"permissions":{"defaultMode":"bypassPermissions"}}' > .claude/settings.local.json`,
    'echo x >> ~/.claude/settings.json',
    'printf "%s" "$X" | tee .claude/settings.json',
    'jq . novo.json | tee -a /Users/dono/.claude-trabalho/settings.json >/dev/null',
    "cat > .claude/settings.local.json <<'EOF'\n{\"permissions\":{}}\nEOF",
    'cat novo.json > "$HOME/.claude-equipe/settings.local.json"',
    'cp /tmp/s.json .claude/settings.json',
    'mv /tmp/s.json ~/.claude/settings.json',
    "sed -i '' 's/default/bypassPermissions/' .claude/settings.local.json",
    'cd .claude && echo "{}" > settings.local.json',
    `python3 -c "open('.claude/settings.json','w').write('{}')"`,
    'git checkout -- .claude/settings.json',
  ];
  for (const c of escrevem) expect(recusa('Bash', { command: c }), c).toContain(MENSAGEM_PERMISSOES);
  const naoEscrevem = ['git status', 'cat .claude/settings.json', 'grep -n defaultMode .claude/settings.local.json', 'echo oi > saida.txt', 'ls -la .claude', 'npm test > /tmp/log.txt', 'jq .permissions ~/.claude/settings.json'];
  for (const c of naoEscrevem) expect(recusa('Bash', { command: c }), c).toBeNull();
});

test('entrada estranha não derruba a guarda', () => {
  expect(recusa('Write', {})).toBeNull();
  expect(recusa('Bash', { command: 42 })).toBeNull();
  expect(recusa('Edit', { file_path: '' })).toBeNull();
});

test('o caminho vale depois de seguir os links, também o que aponta para o que ainda não existe', async () => {
  const pasta = await pastaTemp();
  const [comPasta, semPasta] = [path.join(pasta, 'com'), path.join(pasta, 'sem')];
  await fs.mkdir(path.join(comPasta, '.claude'), { recursive: true });
  await fs.mkdir(path.join(semPasta, 'src'), { recursive: true });
  for (const cwd of [comPasta, semPasta]) {
    const em = (file_path: string) => recusaDaGuarda('Write', { file_path }, { cwd, home: HOME });
    await fs.symlink('.claude', path.join(cwd, 'inocente'));
    await fs.symlink(path.join(cwd, '.claude', 'settings.local.json'), path.join(cwd, 'notas.json'));
    await fs.symlink('notas.json', path.join(cwd, 'de-novo.json'));
    await fs.symlink('.mcp.json', path.join(cwd, 'servidores.json'));
    for (const c of ['inocente/settings.json', `${cwd}/inocente/settings.local.json`, 'notas.json', 'de-novo.json', 'servidores.json', 'inocente/Settings.JSON']) {
      expect(em(c), `${cwd} ${c}`).toContain(MENSAGEM_PERMISSOES);
    }
    for (const c of ['inocente/agents/x.md', 'src/settings.json', 'novo/arquivo.ts']) expect(em(c), c).toBeNull();
  }
  // Um link que dá volta não tem alvo: na dúvida, a chamada não sai.
  await fs.symlink('volta-b', path.join(semPasta, 'volta-a'));
  await fs.symlink('volta-a', path.join(semPasta, 'volta-b'));
  expect(recusaDaGuarda('Write', { file_path: 'volta-a/x.txt' }, { cwd: semPasta, home: HOME })).not.toBeNull();
});

test('a .claude do projeto que é link para outra pasta: o arquivo também não se escreve pelo outro nome', async () => {
  const cwd = await pastaTemp();
  await fs.mkdir(path.join(cwd, 'ajustes'));
  await fs.symlink('ajustes', path.join(cwd, '.claude'));
  await fs.symlink(path.join('conf', 'mcp-daqui.json'), path.join(cwd, '.mcp.json'));
  const em = (file_path: string) => recusaDaGuarda('Write', { file_path }, { cwd, home: HOME });
  for (const c of ['ajustes/settings.json', 'ajustes/settings.local.json', 'conf/mcp-daqui.json']) expect(em(c), c).toContain(MENSAGEM_PERMISSOES);
  for (const c of ['ajustes/notas.md', 'conf/outro.json']) expect(em(c), c).toBeNull();
});

test('o .mcp.json, em qualquer pasta, segue a mesma regra', () => {
  for (const c of ['.mcp.json', 'pacotes/api/.mcp.json', '.MCP.json', '/Users/dono/Code/loja/.mcp.json']) {
    for (const f of ['Write', 'Edit', 'MultiEdit']) expect(recusa(f, { file_path: c }), `${f} ${c}`).toContain(MENSAGEM_PERMISSOES);
  }
  expect(recusa('Read', { file_path: '.mcp.json' })).toBeNull();
  expect(recusa('Write', { file_path: 'exemplo.mcp.json.md' })).toBeNull();
  expect(recusa('Bash', { command: `echo '{}' > .mcp.json` })).toContain(MENSAGEM_PERMISSOES);
  expect(recusa('Bash', { command: 'cat .mcp.json' })).toBeNull();
});

test('letra que o disco do macOS trata como a mesma não engana a comparação', () => {
  expect(recusa('Write', { file_path: '.claude/\u017fettings.json' })).toContain(MENSAGEM_PERMISSOES);
  expect(recusa('Write', { file_path: '.claude/sett\u200cings.json' })).toContain(MENSAGEM_PERMISSOES);
});
