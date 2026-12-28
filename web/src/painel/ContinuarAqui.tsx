// "Continuar aqui": a faixa que fica no lugar do campo de mensagem na conversa aberta por fora do Quadro (o Claude Code
// num terminal, o app do Claude). Um clique e a conversa passa a receber mensagem por aqui, na mesma conta (a rota
// `assumir`). Para seguir noutra conta, a lista de contas do assunto tem a própria opção.
//
// O servidor é quem diz se pode (`AssuntoDetalhe.acoes.assumir`). Quando não pode, o motivo fica escrito na faixa, e
// não só na dica do botão. Sem `assumir` (conversa que ainda não gravou nada), a faixa não aparece.

import { useId } from 'react';
import type { AssuntoDetalhe } from '../../../compartilhado/tipos.ts';
import { Ic } from '../comum/icones.tsx';
import '../estilo/retomar.css';

export const ROTULO_CONTINUAR_AQUI = 'Continuar aqui';
export const DICA_CONTINUAR_AQUI = 'Passa a receber mensagem por aqui, na mesma pasta e conta. Nada é enviado agora.';

type Props = {
  assumir: AssuntoDetalhe['acoes']['assumir'];
  /** Um pedido está a caminho: o botão espera. */
  ocupado?: boolean;
  /** O clique em "Continuar aqui": a conversa passa a ser conduzida pelo Quadro, no lugar. */
  aoContinuar: () => void;
};

export function ContinuarAqui({ assumir, ocupado = false, aoContinuar }: Props) {
  const idDoTexto = useId();
  if (!assumir) return null;
  return (
    <section className="retomar de-fora" data-continuar-aqui={assumir.pode ? 'pode' : 'nao'} aria-label="Conversa aberta por fora do Quadro">
      <span className="rt-ic" aria-hidden="true">
        <Ic n="lapis" t={15} />
      </span>
      <div className="rt-txt" id={idDoTexto}>
        <span>
          <b>Conversa aberta por fora do Quadro.</b>{' '}
          {assumir.pode ? (
            <span className="rt-mais">
              Para escrever nela por aqui, o Quadro passa a conduzi-la, na mesma pasta e na mesma conta.
            </span>
          ) : (
            <span data-motivo>{assumir.motivo ?? 'Ela não pode receber mensagem por aqui agora.'}</span>
          )}
        </span>
      </div>
      <button type="button" className="btn sm pri" disabled={!assumir.pode || ocupado} aria-describedby={idDoTexto} title={assumir.pode ? DICA_CONTINUAR_AQUI : (assumir.motivo ?? undefined)} onClick={aoContinuar}>
        {ROTULO_CONTINUAR_AQUI}
      </button>
    </section>
  );
}
