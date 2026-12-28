// "Clonar em <máquina>", no "Passar", quando a máquina de destino não tem o clone do repositório do assunto. O clique
// abre a confirmação (o repositório, a pasta e a máquina) e só o "Confirmar e clonar" pede o clone, que roda lá com o
// login do gh de lá. Quando o clone termina, `aoClonar` faz quem usa reler a máquina.

import { useEffect, useState } from 'react';
import type { ConsultaDoClone, ResultadoDoCloneUm } from '../../../compartilhado/cadastro.ts';
import { apiClone } from './api.ts';
import '../estilo/maquinas.css';

type Props = { maquina: string; nomeMaquina: string; repo: string; aoClonar: () => void };

export function ClonarLa({ maquina, nomeMaquina, repo, aoClonar }: Props) {
  const [consulta, setConsulta] = useState<ConsultaDoClone | null>(null);
  const [erroDaConsulta, setErroDaConsulta] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    let vivo = true;
    setConsulta(null);
    setErroDaConsulta(null);
    apiClone
      .consultar(maquina, repo)
      .then((c) => vivo && setConsulta(c))
      .catch((e: Error) => vivo && setErroDaConsulta(e.message));
    return () => {
      vivo = false;
    };
  }, [maquina, repo]);

  const clonar = () => {
    setOcupado(true);
    setResultado(null);
    apiClone
      .clonar(maquina, repo)
      .then((r: ResultadoDoCloneUm) => {
        setResultado({ ok: r.ok, texto: r.mensagem });
        setConfirmando(false);
        if (r.ok && !r.simulado) aoClonar();
      })
      .catch((e: Error) => setResultado({ ok: false, texto: e.message }))
      .finally(() => setOcupado(false));
  };

  if (erroDaConsulta) return <span className="clonarla nota">não deu para conferir o clone em {nomeMaquina} ({erroDaConsulta})</span>;
  if (!consulta) return <span className="clonarla nota">conferindo o clone em {nomeMaquina}…</span>;
  if (!consulta.item) return <span className="clonarla nota">{repo} não é um repositório do GitHub: clone à mão em {nomeMaquina}.</span>;
  if (consulta.item.estado === 'outro') return <span className="clonarla nota">{consulta.item.caminho}: {consulta.item.texto}</span>;
  const { caminho } = consulta.item;
  return (
    <span className="clonarla">
      {!confirmando && (
        <button type="button" className="btn sm" disabled={ocupado} onClick={() => (setConfirmando(true), setResultado(null))}>
          {resultado && !resultado.ok ? `Clonar em ${nomeMaquina} de novo` : `Clonar em ${nomeMaquina}`}
        </button>
      )}
      {confirmando && (
        <span className="confirma" role="group" aria-label={`Clonar ${consulta.repo} em ${nomeMaquina}`}>
          <span>
            Clonar {consulta.repo} em {caminho} na {nomeMaquina}? Roda <code>gh repo clone</code> lá, com o login do gh de lá{consulta.simular ? ' (em simulação, só descreve)' : ''}.
          </span>
          <button type="button" className="btn sm pri" disabled={ocupado} onClick={clonar}>
            {ocupado ? 'Clonando…' : 'Confirmar e clonar'}
          </button>
          <button type="button" className="btn sm" disabled={ocupado} onClick={() => setConfirmando(false)}>
            Cancelar
          </button>
        </span>
      )}
      {resultado && (
        <span className={`nota${resultado.ok ? '' : ' erro'}`} role={resultado.ok ? 'status' : 'alert'} data-resultado-clone>
          {resultado.texto}
        </span>
      )}
    </span>
  );
}
