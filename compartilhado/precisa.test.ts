import { describe, expect, it } from 'vitest';
import { linhaDoMotivo, perguntaDoFim, textoDaPermissao } from './precisa.ts';

describe('perguntaDoFim: o turno termina perguntando à pessoa', () => {
  it('a última frase termina com "?"', () => {
    expect(perguntaDoFim('Fiz a migração e rodei os testes. Quer que eu abra o PR?')).toEqual({ texto: 'Quer que eu abra o PR?' });
  });

  it('aceita a marcação do Markdown e as aspas depois do "?"', () => {
    expect(perguntaDoFim('Pronto.\n\n**Sigo com a opção A?**')?.texto).toBe('Sigo com a opção A?');
    expect(perguntaDoFim('Duas saídas:\n- A\n- B\n\nQual você prefere (A ou B)?)')?.texto).toBe('Qual você prefere (A ou B)?)');
  });

  it('pega só a última linha e a última frase dela', () => {
    expect(perguntaDoFim('Primeiro parágrafo.\nSegunda linha! E esta? Posso seguir?')?.texto).toBe('Posso seguir?');
  });

  it('turno que acaba sem pergunta: null', () => {
    expect(perguntaDoFim('Turno concluído. O relatório está acima.')).toBeNull();
    expect(perguntaDoFim('Por quê? Porque o teste falhava. Corrigi.')).toBeNull();
    expect(perguntaDoFim('')).toBeNull();
    expect(perguntaDoFim('```sh\nls -la?\n```')).toBeNull();
  });

  it('pergunta enorme fica encurtada', () => {
    const p = perguntaDoFim(`${'palavra '.repeat(80)}ok?`);
    expect(p!.texto.length).toBeLessThanOrEqual(200);
  });
});

describe('textoDaPermissao e linhaDoMotivo', () => {
  it('um comando: a ferramenta e o começo do comando', () => {
    expect(textoDaPermissao([{ ferramenta: 'Bash', txt: 'git fetch origin main\ngit status' }])).toBe('aprovar 1 comando: Bash · git fetch origin main');
  });

  it('vários pedidos: conta e diz o primeiro', () => {
    expect(textoDaPermissao([
      { ferramenta: 'Edit', txt: 'Edit /tmp/x.ts\nold_string (3 caracteres, 1 linha):\nabc' },
      { ferramenta: 'Bash', txt: 'npm test' },
    ])).toBe('aprovar 2 pedidos: Edit · /tmp/x.ts e mais 1');
  });

  it('comando longo vira reticências', () => {
    expect(textoDaPermissao([{ ferramenta: 'Bash', txt: `git ${'x'.repeat(200)}` }]).endsWith('…')).toBe(true);
  });

  it('a linha diz o motivo inteiro', () => {
    expect(linhaDoMotivo({ tipo: 'pergunta', texto: 'Posso seguir?', desde: null })).toBe('Precisa de você: Posso seguir?');
    expect(linhaDoMotivo({ tipo: 'permissao', texto: 'aprovar 1 comando: Bash · ls', desde: null })).toBe('Precisa de você: aprovar 1 comando: Bash · ls');
  });
});
