import { expect, test } from 'vitest';
import { ehSoComando, encurtar, limparTextoUsuario, resumirAcao } from './texto.ts';

test('ações de tarefa: o título, ou o id com o estado', () => {
  expect(resumirAcao('TaskCreate', { subject: 'Medir', description: 'Medir o zoom de longe' })).toBe('TaskCreate: Medir');
  expect(resumirAcao('TaskUpdate', { taskId: '4', status: 'completed' })).toBe('TaskUpdate: #4 completed');
  expect(resumirAcao('TaskUpdate', { taskId: '4', subject: 'Medir de novo' })).toBe('TaskUpdate: Medir de novo');
  expect(resumirAcao('TaskList', {})).toBe('TaskList');
});

test('tira os lembretes do sistema e mantém o pedido', () => {
  expect(limparTextoUsuario('<system-reminder>x</system-reminder>\n\nArrume o login')).toBe('Arrume o login');
  expect(limparTextoUsuario('Antes <system-reminder>\nvárias\nlinhas\n</system-reminder> depois <system-reminder>y</system-reminder>')).toBe(
    'Antes  depois',
  );
  expect(limparTextoUsuario('  só texto  ')).toBe('só texto');
});

test('mensagem que é só comando não serve de título', () => {
  expect(ehSoComando('<command-name>/clear</command-name>')).toBe(true);
  expect(ehSoComando('<local-command-stdout>ok</local-command-stdout>')).toBe(true);
  expect(ehSoComando('<bash-input>ls</bash-input>')).toBe(true);
  expect(ehSoComando('<system-reminder>x</system-reminder>')).toBe(true);
  expect(ehSoComando('   ')).toBe(true);
  expect(ehSoComando('Arrume o <b>login</b>')).toBe(false);
  expect(ehSoComando('<system-reminder>x</system-reminder> Arrume o login')).toBe(false);
});

test('encurtar deixa em uma linha, corta na palavra e põe reticências', () => {
  expect(encurtar('um  dois\ntrês quatro', 12)).toBe('um dois…');
  expect(encurtar('curto', 12)).toBe('curto');
  expect(encurtar('  com \t espaços \n ', 40)).toBe('com espaços');
  expect(encurtar('palavramuitolongasemespaco', 10)).toBe('palavramu…');
  expect(encurtar('exatamente dez', 14)).toBe('exatamente dez');
});

test('resumirAcao', () => {
  expect(resumirAcao('Bash', { command: 'npm test', description: 'Roda os testes' })).toBe('Bash: Roda os testes');
  expect(resumirAcao('Bash', { command: 'npm test\necho fim' })).toBe('Bash: npm test');
  expect(resumirAcao('Edit', { file_path: '/a/b/c.ts' })).toBe('Edit: b/c.ts');
  expect(resumirAcao('Read', { file_path: 'c.ts' })).toBe('Read: c.ts');
  expect(resumirAcao('Grep', { pattern: 'foo' })).toBe('Grep: foo');
  expect(resumirAcao('WebFetch', { url: 'https://exemplo.invalid/x' })).toBe('WebFetch: https://exemplo.invalid/x');
  expect(resumirAcao('Agent', { description: 'Procurar usos', prompt: 'texto longo' })).toBe('Agent: Procurar usos');
  expect(resumirAcao('mcp__github__create_pr', {})).toBe('github: create_pr');
  expect(resumirAcao('mcp__claude_ai_Supabase__execute_sql', { query: 'select 1' })).toBe('claude_ai_Supabase: execute_sql');
  expect(resumirAcao('TodoWrite', { todos: [] })).toBe('TodoWrite');
  expect(resumirAcao('Desconhecida', null)).toBe('Desconhecida');
});

test('resumirAcao encurta o que for longo demais', () => {
  const r = resumirAcao('Bash', { command: 'x'.repeat(500) });
  expect(r.length).toBeLessThanOrEqual(140);
  expect(r.endsWith('…')).toBe(true);
});
