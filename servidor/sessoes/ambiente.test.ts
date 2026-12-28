import { expect, test } from 'vitest';
import { ambienteLimpo } from './ambiente.ts';

const BASE = {
  PATH: '/usr/bin',
  HOME: '/Users/dono',
  ANTHROPIC_API_KEY: 'x',
  ANTHROPIC_BASE_URL: 'http://proxy',
  CLAUDE_CODE_OAUTH_TOKEN: 'x',
  CLAUDE_CONFIG_DIR: '/velha',
  CLAUDECODE: '1',
  claude_code_use_bedrock: '1',
  AWS_BEARER_TOKEN_BEDROCK: 'x',
  VAZIA: undefined,
};

test('só o CLAUDE_CONFIG_DIR da conta entra; nenhuma credencial nem rota do ambiente do servidor passa', () => {
  expect(ambienteLimpo(BASE, '/contas/a')).toEqual({ PATH: '/usr/bin', HOME: '/Users/dono', CLAUDE_CONFIG_DIR: '/contas/a' });
});

test('a pasta do app (~/.claude) roda sem CLAUDE_CONFIG_DIR', () => {
  expect(ambienteLimpo(BASE, null)).toEqual({ PATH: '/usr/bin', HOME: '/Users/dono' });
});
