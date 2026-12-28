// "Promover a escrever", no painel de uma filha de leitura. Antes de qualquer coisa o servidor diz o que faria (o plano
// não muda nada): a branch e o worktree novos, de que commit do pai eles nascem, e quantas alterações não commitadas do
// pai ficam nele. Só a confirmação da pessoa promove.

import { useEffect, useRef, useState } from 'react';
import type { PlanoPromocao, ResultadoAcao } from '../../../compartilhado/tipos.ts';
import { api, maquinaDoAssunto } from '../api.ts';
import { CaixaDeConfianca } from '../comum/CaixaDeConfianca.tsx';
import { caminhoCurto, plural } from '../comum/formatos.ts';
import { Ic } from '../comum/icones.tsx';
import { Esqueleto } from '../comum/Esqueleto.tsx';

type Props = {
  id: string;
  simular: boolean;
  /** A pessoa pediu pelo cartão: a confirmação já abre. */
  pedido?: boolean;
  aoFechar?: () => void;
  avisar: (texto: string, erro?: boolean) => void;
  avisarAcao: (r: ResultadoAcao) => void;
  recarregar: () => void;
};

/** O que acontece com as alterações não commitadas do pai, numa frase. */
function fraseDoPai(n: number | null): string {
  if (n === null) return 'Não consegui conferir as alterações não commitadas do pai. Se houver alguma, ela fica no pai: não vai para o worktree novo.';
  if (n === 0) return 'As alterações não commitadas do pai ficam no pai (agora não há nenhuma).';
  return `${n === 1 ? 'A alteração não commitada do pai fica' : `As ${plural(n, 'alteração', 'alterações')} não commitadas do pai ficam`} no pai: não ${n === 1 ? 'vai' : 'vão'} para o worktree novo.`;
}

export function Promover({ id, simular, pedido, aoFechar, avisar, avisarAcao, recarregar }: Props) {
  const [aberto, setAberto] = useState(Boolean(pedido));
  const [plano, setPlano] = useState<PlanoPromocao | null>(null);
  /** A confirmação voltou com outro plano: a situação mudou depois de a pessoa ver o primeiro. */
  const [mudou, setMudou] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  /** Sobe quando a pessoa confia no repositório: o plano é relido. */
  const [versao, setVersao] = useState(0);
  const bloco = useRef<HTMLDivElement>(null);
  useEffect(() => setAberto(Boolean(pedido)), [id, pedido]);
  useEffect(() => {
    setPlano(null);
    setMudou(false);
    if (!aberto) return;
    let vivo = true;
    api
      .planoPromocao(id)
      .then((p) => vivo && setPlano(p))
      .catch((e: Error) => {
        if (!vivo) return;
        avisar(e.message, true);
        setAberto(false);
      });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, id, versao]);
  // O topo do painel rola em telas baixas: a confirmação vem inteira para a vista, com os botões. O fio do painel
  // pode estar carregando ao mesmo tempo (o pedido veio do cartão) e mudar a altura do topo: confere de novo depois.
  useEffect(() => {
    if (!aberto) return;
    const rolar = () => bloco.current?.scrollIntoView?.({ block: 'nearest' });
    rolar();
    const depois = setTimeout(rolar, 400);
    return () => clearTimeout(depois);
  }, [aberto, plano]);

  const fechar = () => {
    setAberto(false);
    aoFechar?.();
  };
  // A confirmação leva a assinatura do plano à vista: se o servidor, ao refazê-lo, chega a outro (o pai fez commit, o
  // título ou a conta mudou), nada é feito e o plano de agora volta para a pessoa confirmar de novo.
  const confirmar = () => {
    if (!plano?.assinatura) return;
    setOcupado(true);
    api
      .promover(id, plano.assinatura)
      .then((r) => {
        if (r.plano) return r.plano;
        avisarAcao(r);
        return null;
      })
      .catch((e: Error) => {
        avisar(e.message, true);
        return null;
      })
      .then((novo) => {
        setOcupado(false);
        if (novo) {
          setPlano(novo);
          setMudou(true);
          return;
        }
        fechar();
        recarregar();
      });
  };

  if (!aberto) {
    return (
      <div className="promover" ref={bloco}>
        <button className="btn sm" title="A filha ganha worktree e branch próprios e continua a mesma conversa lá, agora escrevendo" onClick={() => setAberto(true)}>
          <Ic n="ramo" t={13} /> Promover a escrever
        </button>
      </div>
    );
  }
  return (
    <div className="promover" ref={bloco}>
      {!plano ? (
        <Esqueleto rotulo="Conferindo o que a promoção faria…" forma="linhas" n={4} />
      ) : plano.confianca ? (
        <CaixaDeConfianca pedido={plano.confianca} maquina={maquinaDoAssunto(id)} aoConfiar={() => setVersao((v) => v + 1)} aoAbrirSem={() => {}} aoCancelar={fechar} aoMudar={(confianca) => setPlano({ ...plano, confianca })} avisar={avisar} />
      ) : !plano.pode ? (
        <>
          <p className="note warn">Não dá para promover agora: {plano.motivo}</p>
          <button className="btn sm" onClick={fechar}>
            Fechar
          </button>
        </>
      ) : (
        <div className="promconf" role="group" aria-label="Confirmar a promoção">
          <b>Promover a escrever</b>
          {mudou && <p className="note warn">A situação mudou depois que você abriu a confirmação. Nada foi feito: confira o que a promoção faria agora.</p>}
          <ul>
            {plano.sobras.length > 0 && (
              <li className="aviso">
                Uma promoção anterior parou no meio e deixou {plano.sobras.join(', ')}. Isso sai antes, e só o que é dela: sem --force e sem -D.
              </li>
            )}
            <li>
              Ganha a branch <code>{plano.branch}</code> e o worktree <code title={plano.worktree ?? undefined}>{caminhoCurto(plano.worktree)}</code>, criados no commit <code>{plano.base?.commit}</code> da branch{' '}
              <code>{plano.base?.branch}</code>, o atual do pai.
            </li>
            <li>A conversa continua: a sessão é encerrada e retomada no worktree novo, com o mesmo histórico e agora com as ferramentas de escrita.</li>
            {plano.subpasta && (
              <li>
                Ela continua na pasta <code>{plano.subpasta}</code> do worktree novo, a mesma em que lia no pai.
              </li>
            )}
            <li className={plano.alteracoesDoPai ? 'aviso' : undefined}>{fraseDoPai(plano.alteracoesDoPai)}</li>
          </ul>
          {simular && <p className="note">Modo simular: confirmar só descreve o que seria feito. Nada é encerrado, criado nem copiado.</p>}
          <div className="row">
            <button className="btn sm pri" disabled={ocupado} onClick={confirmar}>
              Confirmar e promover
            </button>
            <button className="btn sm" disabled={ocupado} onClick={fechar}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
