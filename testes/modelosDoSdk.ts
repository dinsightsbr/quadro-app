// A resposta de `supportedModels()` do Claude Agent SDK para os testes: sintética na origem (nenhuma conta foi lida
// para montá-la), na forma que o SDK 0.3.332 devolve.

/** A forma real de `supportedModels()` (SDK 0.3.332), com os campos a mais que o Quadro não usa. */
export const LISTA_REAL = [
  { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)', description: 'Opus 5.5 · Best for everyday, complex tasks', supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', description: 'x', supportsEffort: true },
  { value: 'fable', resolvedModel: 'claude-fable-5-2', displayName: 'Fable 5.2', description: 'x', supportsFastMode: false },
  { value: 'sonnet', resolvedModel: 'claude-sonnet-5-5', displayName: 'Sonnet 5.5', description: 'x' },
  { value: 'haiku', resolvedModel: 'claude-haiku-5-5', displayName: 'Haiku 5.5', description: 'x', supportsAutoMode: true },
  { value: 'claude-fable-5-1', resolvedModel: 'claude-fable-5-1', displayName: 'Fable 5.1', description: 'x' },
  { value: 'claude-haiku-4-5-20251001', resolvedModel: 'claude-haiku-4-5-20251001', displayName: 'Haiku 4.5', description: 'x' },
  { value: 'claude-sonnet-5', resolvedModel: 'claude-sonnet-5', displayName: 'Sonnet 5', description: 'x' },
  { value: 'claude-opus-5', resolvedModel: 'claude-opus-5', displayName: 'Opus 5', description: 'x' },
];

/** A mesma lista com um modelo novo, que nenhum código do Quadro conhece: é assim que um lançamento chega. */
export const LISTA_COM_NOVO = [...LISTA_REAL.slice(0, 5), { value: 'claude-opus-5-6', resolvedModel: 'claude-opus-5-6', displayName: 'Opus 5.6', description: 'x' }, ...LISTA_REAL.slice(5)];
