// O aviso do resultado de uma ação (no pé da tela). Quando o comando é para a pessoa copiar (a máquina não tem Terminal
// para o Quadro abrir, ou a janela não abriu), ele fica à vista com o botão "Copiar"; nos outros casos o comando
// continua dentro de "o que foi feito ou seria feito". O leitor de tela ouve o aviso pelo `Anuncio`: duas regiões vivas
// que ficam sempre na página (a polida e a de alerta), porque a região que nasce junto com o texto nem sempre é lida. A
// caixa à vista não leva role, para não ser lida duas vezes.

import { useState } from 'react';
import { copiarTexto } from './copiar.ts';
import { Ic } from './icones.tsx';

export type DadosDoAviso = { texto: string; erro: boolean; passos?: string[]; comando?: string; copiar?: boolean };

function ComandoParaCopiar({ comando }: { comando: string }) {
  const [copiado, setCopiado] = useState<boolean | null>(null);
  return (
    <>
      <div className="cmd">
        <code role="group" aria-label="Comando para copiar">{comando}</code>
        <button className="btn sm" onClick={() => void copiarTexto(comando).then(setCopiado)}>
          {copiado ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      {copiado === false && (
        <small className="cmdfalha" role="alert">
          Não consegui copiar: selecione o comando acima e copie à mão.
        </small>
      )}
    </>
  );
}

export function Aviso({ aviso, aoFechar }: { aviso: DadosDoAviso; aoFechar: () => void }) {
  const paraCopiar = aviso.copiar && aviso.comando ? aviso.comando : null;
  const noDetalhe = paraCopiar ? undefined : aviso.comando;
  const passos = aviso.passos ?? [];
  return (
    <div className={aviso.erro ? 'toast erro' : 'toast'}>
      <div className="tl">
        <span>{aviso.texto}</span>
        <span className="sp" />
        <button className="ib" aria-label="Fechar o aviso" onClick={aoFechar}>
          <Ic n="x" t={13} />
        </button>
      </div>
      {paraCopiar && <ComandoParaCopiar key={paraCopiar} comando={paraCopiar} />}
      {(passos.length > 0 || noDetalhe) && (
        <details>
          <summary>O que {aviso.erro ? 'seria feito' : 'foi feito ou seria feito'}</summary>
          {passos.length > 0 && (
            <ol>
              {passos.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ol>
          )}
          {noDetalhe && <code>{noDetalhe}</code>}
        </details>
      )}
    </div>
  );
}

/** As regiões vivas do aviso, sempre montadas: o texto do aviso comum vai para a polida e o do erro, para a de alerta. */
export function Anuncio({ aviso }: { aviso: DadosDoAviso | null }) {
  return (
    <>
      <div className="sr" role="status" aria-live="polite" data-anuncio>
        {aviso && !aviso.erro ? aviso.texto : ''}
      </div>
      <div className="sr" role="alert" data-anuncio>
        {aviso?.erro ? aviso.texto : ''}
      </div>
    </>
  );
}
