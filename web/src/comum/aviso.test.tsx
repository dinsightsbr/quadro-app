// @vitest-environment jsdom
// O aviso das ações (o "toast") e o comando para copiar: quando a máquina não tem Terminal para o Quadro abrir, ou a
// janela não abriu, o comando fica à vista com o botão "Copiar".

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { Aviso } from './Aviso.tsx';
import { copiarTexto } from './copiar.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LINHA = `ssh -t -- servidor 'cd '\\''/home/ana/loja'\\'' && '\\''/home/ana/.local/bin/claude'\\'' --resume 1111'`;
const montadas: (() => void)[] = [];
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'clipboard');
  Reflect.deleteProperty(document, 'execCommand');
});

async function montar(el: ReactElement): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  return div;
}
const clicar = async (el: Element | null | undefined) => {
  expect(el, 'elemento para clicar').toBeTruthy();
  await act(async () => {
    el!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
  });
};
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
/** A área de transferência de mentira: guarda o que foi copiado, ou recusa. */
function areaDeTransferencia(recusa = false): string[] {
  const copiados: string[] = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (t: string) => {
        if (recusa) throw new Error('sem permissão');
        copiados.push(t);
      },
    },
  });
  return copiados;
}

test('comando para copiar: fica à vista, fora do "o que foi feito", com o botão "Copiar", que copia o comando inteiro', async () => {
  const copiados = areaDeTransferencia();
  const aoFechar = vi.fn();
  const div = await montar(<Aviso aviso={{ texto: 'Esta máquina não tem Terminal para o Quadro abrir.', erro: false, passos: ['Mostrar o comando'], comando: LINHA, copiar: true }} aoFechar={aoFechar} />);
  // O leitor de tela ouve o aviso pelas regiões vivas do Anuncio (acessibilidade.test.tsx): a caixa não leva role.
  expect(div.querySelector('.toast')?.getAttribute('role')).toBeNull();
  const caixa = div.querySelector('.toast > .cmd')!;
  expect(caixa.querySelector('code')?.textContent).toBe(LINHA);
  // O comando não se repete dentro do detalhe, que continua com os passos.
  expect(div.querySelector('.toast details code')).toBeNull();
  expect(div.querySelector('.toast details ol')?.textContent).toBe('Mostrar o comando');
  await clicar(botao(caixa, 'Copiar'));
  expect(copiados).toEqual([LINHA]);
  expect(caixa.querySelector('button')?.textContent).toBe('Copiado');
  await clicar(div.querySelector('[aria-label="Fechar o aviso"]'));
  expect(aoFechar).toHaveBeenCalledTimes(1);
});

test('comando para copiar num aviso de erro (a janela não abriu): o comando continua à vista, e sem área de transferência o aviso diz para copiar à mão', async () => {
  areaDeTransferencia(true);
  const div = await montar(<Aviso aviso={{ texto: 'A janela não abriu.', erro: true, comando: LINHA, copiar: true }} aoFechar={vi.fn()} />);
  expect(div.querySelector('.toast.erro')?.getAttribute('role')).toBeNull();
  expect(div.querySelector('.toast > .cmd code')?.textContent).toBe(LINHA);
  expect(div.querySelector('.toast details')).toBeNull();
  await clicar(botao(div, 'Copiar'));
  expect(div.querySelector('.toast > .cmd button')?.textContent).toBe('Copiar');
  expect(div.querySelector('.toast .cmdfalha')?.textContent).toMatch(/selecione o comando/i);
});

test('sem "copiar" o aviso fica como era: o comando dentro de "o que foi feito ou seria feito", sem botão', async () => {
  const div = await montar(<Aviso aviso={{ texto: 'Simulação: nada foi aberto.', erro: false, passos: ['passo 1'], comando: "cd '/r' && claude --resume x" }} aoFechar={vi.fn()} />);
  expect(div.querySelector('.toast > .cmd')).toBeNull();
  expect(div.querySelector('.toast details summary')?.textContent).toBe('O que foi feito ou seria feito');
  expect(div.querySelector('.toast details code')?.textContent).toBe("cd '/r' && claude --resume x");
  expect(botao(div, 'Copiar')).toBeUndefined();
  // Aviso simples: só o texto.
  const simples = await montar(<Aviso aviso={{ texto: 'Feito.', erro: false }} aoFechar={vi.fn()} />);
  expect(simples.querySelector('details')).toBeNull();
  expect(simples.querySelector('.tl span')?.textContent).toBe('Feito.');
});

test('copiarTexto: usa a área de transferência do navegador; sem ela, o jeito antigo; sem nenhum dos dois, diz que não copiou', async () => {
  const copiados = areaDeTransferencia();
  expect(await copiarTexto('um')).toBe(true);
  expect(copiados).toEqual(['um']);
  // Navegador sem a API (ou que a recusa): seleciona num campo escondido e pede a cópia ao documento.
  areaDeTransferencia(true);
  const selecionados: string[] = [];
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: (comando: string) => {
      selecionados.push(`${comando}:${(document.activeElement as HTMLTextAreaElement | null)?.value ?? ''}`);
      return true;
    },
  });
  expect(await copiarTexto('dois')).toBe(true);
  expect(selecionados).toEqual(['copy:dois']);
  expect(document.querySelector('textarea')).toBeNull(); // o campo escondido não fica na página
  Object.defineProperty(document, 'execCommand', { configurable: true, value: () => false });
  expect(await copiarTexto('três')).toBe(false);
  Reflect.deleteProperty(document, 'execCommand');
  expect(await copiarTexto('quatro')).toBe(false);
});
