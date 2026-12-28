// @vitest-environment jsdom
// O quadro escondido: com a Lista à vista, o quadro continua montado e não redesenha a cada atualização; ao voltar,
// desenha uma vez com o estado de agora, sem perder o estado de dentro (posição, zoom, seleção).

import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vitest';
import { SoQuandoVisivel } from './comum/SoQuandoVisivel.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('escondido não redesenha com props novas; ao voltar, desenha uma vez com as de agora e o estado de dentro fica', async () => {
  let desenhos = 0;
  let mexerDentro: (n: number) => void = () => {};
  function Filho({ valor }: { valor: number }) {
    desenhos += 1;
    const [dentro, setDentro] = useState(0);
    mexerDentro = setDentro;
    return (
      <p>
        valor {valor}, dentro {dentro}
      </p>
    );
  }
  const div = document.createElement('div');
  const raiz = createRoot(div);
  const desenhar = (valor: number, escondido: boolean) =>
    act(() =>
      raiz.render(
        <SoQuandoVisivel escondido={escondido}>
          <Filho valor={valor} />
        </SoQuandoVisivel>,
      ),
    );

  await desenhar(1, false);
  expect(div.textContent).toBe('valor 1, dentro 0');
  await act(() => mexerDentro(7));
  const antes = desenhos;

  // Escondido: três atualizações, nenhum desenho.
  await desenhar(2, true);
  await desenhar(3, true);
  await desenhar(4, true);
  expect(desenhos).toBe(antes);
  expect(div.textContent).toBe('valor 1, dentro 7');

  // À vista de novo: um desenho, com o valor de agora e o estado de dentro preservado.
  await desenhar(5, false);
  expect(desenhos).toBe(antes + 1);
  expect(div.textContent).toBe('valor 5, dentro 7');

  // À vista, cada atualização desenha como sempre.
  await desenhar(6, false);
  expect(desenhos).toBe(antes + 2);
  act(() => raiz.unmount());
});
