// A versão do Quadro de uma máquina e "Atualizar", na tela Máquinas. A confirmação fica no próprio
// botão, com o que vai acontecer à vista; quem roda é o servidor da máquina (o desta, ou o de lá pelo repasse).

import { useEffect, useRef, useState } from 'react';
import type { VersaoDoQuadro } from '../../../compartilhado/tipos.ts';
import { dataCurta, plural } from '../comum/formatos.ts';
import { Ic } from '../comum/icones.tsx';
import { podeAtualizar, situacaoDaVersao } from './logica.ts';
import '../estilo/saber.css';
import { EsqLinha, Esqueleto } from '../comum/Esqueleto.tsx';

export type LeituraDaVersao = { v: VersaoDoQuadro | null; erro: string | null; lendo: boolean };

export function VersaoDaMaquina({
  nome,
  leitura,
  ligada,
  aoAtualizar,
  armar,
}: {
  nome: string;
  leitura: LeituraDaVersao | undefined;
  ligada: boolean;
  aoAtualizar: () => Promise<void>;
  /** A paleta pediu "Atualizar" desta máquina (o número do pedido): a confirmação abre quando a versão disser que pode. */
  armar?: number;
}) {
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const armado = useRef<number | null>(null);
  const pode = !!leitura?.v && podeAtualizar(leitura.v, ligada);
  useEffect(() => {
    if (armar === undefined || armado.current === armar || !pode) return;
    armado.current = armar;
    setConfirmando(true);
  }, [armar, pode]);
  if (!ligada) return null;
  if (!leitura || (!leitura.v && leitura.lendo))
    return (
      <Esqueleto rotulo="Quadro: lendo a versão…" className="ver lendo">
        <EsqLinha largura="min(260px, 70%)" />
      </Esqueleto>
    );
  if (!leitura.v) return <div className="ver">Quadro: {leitura.erro && /rota desconhecida|404/.test(leitura.erro) ? 'versão anterior ao "Atualizar" (atualize à mão uma vez)' : `sem resposta (${leitura.erro ?? 'erro'})`}</div>;
  const v = leitura.v;
  const s = situacaoDaVersao(v);
  const reinicio = v.reinicio === 'systemd' ? `e reinicia o Quadro de ${nome}` : 'e depois é reiniciar o servidor à mão';
  const atualizar = () => {
    setOcupado(true);
    void aoAtualizar().finally(() => {
      setOcupado(false);
      setConfirmando(false);
    });
  };
  return (
    <div className="ver" data-tom={s.tom}>
      <div className="ver-l">
        <span>
          Quadro <code title={v.checkout ?? ''}>{v.checkout?.slice(0, 7) ?? '?'}</code>
          {v.data ? ` · ${dataCurta(v.data, Date.now())}` : ''}
          {v.branch && v.branch !== 'main' ? ` · ${v.branch}` : ''}
        </span>
        <span className={`ver-e ${s.tom}`}>{s.texto}</span>
        {pode && !confirmando && (
          <button className="btn xs" disabled={ocupado} onClick={() => setConfirmando(true)}>
            <Ic n="atualizar" t={12} /> Atualizar
          </button>
        )}
      </div>
      {s.nota && <small className="ver-n">{s.nota}</small>}
      {confirmando && (
        <div className="ver-c" role="group" aria-label={`Atualizar o Quadro de ${nome}`}>
          <small>
            Traz {plural(v.atras ?? 0, 'commit', 'commits')} da origin/main (só fast-forward), instala as dependências se o package-lock.json mudou, compila {reinicio}.
            {v.simular ? ' Em simulação: só descreve.' : ''}
          </small>
          <div className="row">
            <button className="btn xs" disabled={ocupado} onClick={() => setConfirmando(false)}>
              Cancelar
            </button>
            <button className="btn xs pri" disabled={ocupado} onClick={atualizar}>
              {ocupado ? 'Atualizando…' : `Atualizar ${nome}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
