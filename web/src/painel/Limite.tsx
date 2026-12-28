// O limite da conta no painel (`compartilhado/limiteDaConta.ts`): a faixa acima do campo de mensagem. O turno cortado diz
// até quando a conta fica sem limite e oferece "Esperar até HH:MM" (só registra a espera); a janela que já zerou oferece
// pôr "Continue de onde parou." no campo, como rascunho. Nada aqui troca de conta, sugere outra nem manda mensagem: trocar é uma ação do menu do assunto.

import { useEffect, useState } from 'react';
import { limitePedeODono, MENSAGEM_CONTINUAR, nomeDaJanela, rotuloDaEspera, textoDoLimite, type LimiteDoAssunto } from '../../../compartilhado/limiteDaConta.ts';
import type { ResultadoAcao } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { Ic } from '../comum/icones.tsx';
import '../estilo/retomar.css';

type Props = {
  /** O id global do assunto (`<maquina>:<id>` nas pareadas: os pedidos vão pelo repasse). */
  id: string;
  limite: LimiteDoAssunto;
  /** O terminal do cartão conduz a conversa: os botões ficam desligados, com este motivo na dica. */
  bloqueio?: string | null;
  /** O limite voltou e a pessoa vai continuar: o painel põe `texto` no campo, como rascunho. */
  aoContinuar: (texto: string) => void;
  avisarAcao: (r: ResultadoAcao) => void;
  recarregar: () => void;
};

/** O que a faixa explica embaixo da frase, por fase. */
function explicacao(l: LimiteDoAssunto): string {
  if (l.fase === 'zerou') return `O último turno foi cortado pelo limite da conta. O Quadro não continua sozinho: mande “${MENSAGEM_CONTINUAR}” quando quiser.`;
  const janela = l.janela === 'outra' ? 'pelo limite de uso da conta' : `pelo limite da ${nomeDaJanela(l.janela)}`;
  return l.esperando ? `Você decidiu esperar. O último turno foi cortado ${janela}; quando o limite voltar, o assunto volta a pedir você. Nada é enviado sozinho.` : `O último turno foi cortado ${janela}. Nada foi reenviado sozinho.`;
}

/** O pedido de "Esperar até" (ou de desfazer), um de cada vez: também em Espera você. */
export function useEspera(id: string, chave: string, { avisarAcao, recarregar }: Pick<Props, 'avisarAcao' | 'recarregar'>) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => setErro(null), [id, chave]);
  const esperar = (sim: boolean) => {
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    api
      .esperarLimite(id, sim)
      .then((r) => {
        if (!r.ok) setErro(r.mensagem || 'Não foi.');
        else if (r.simulado) avisarAcao(r);
      })
      .catch((e: unknown) => setErro(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        setOcupado(false);
        recarregar();
      });
  };
  return { ocupado, erro, esperar };
}

export function FaixaDoLimite({ id, limite, bloqueio, aoContinuar, avisarAcao, recarregar }: Props) {
  const { ocupado, erro, esperar } = useEspera(id, `${limite.fase}:${limite.contaId}:${limite.esperando}`, { avisarAcao, recarregar });
  const agora = Date.now();
  const desligado = ocupado || Boolean(bloqueio);
  const pede = limitePedeODono(limite);
  return (
    <section className={pede ? 'retomar pede limite' : 'retomar limite'} data-limite={limite.fase} aria-label="Limite da conta">
      <span className="rt-ic" aria-hidden="true">
        <Ic n="alerta" t={16} />
      </span>
      <div className="rt-txt">
        <b>{textoDoLimite(limite, agora)}</b>
        <span className="rt-mais">{explicacao(limite)}</span>
        {erro && (
          <span className="rt-erro" role="alert">
            {erro}
          </span>
        )}
      </div>
      <div className="rt-acoes">
        {limite.fase === 'cortado' && !limite.esperando && (
          <button type="button" className="btn sm pri" disabled={desligado} data-limite-esperar title={bloqueio ?? 'Só registra a espera: o assunto sai de “Precisa de você” e volta a pedir quando o limite voltar. Nada é enviado sozinho.'} onClick={() => esperar(true)}>
            {rotuloDaEspera(limite, agora)}
          </button>
        )}
        {limite.fase === 'cortado' && limite.esperando && (
          <button type="button" className="btn sm" disabled={desligado} data-limite-nao-esperar title={bloqueio ?? 'Tira a marca de espera: o assunto volta a “Precisa de você”.'} onClick={() => esperar(false)}>
            Não esperar mais
          </button>
        )}
        {limite.fase === 'zerou' && (
          <button type="button" className="btn sm pri" disabled={desligado} data-limite-continuar title={bloqueio ?? `Põe “${MENSAGEM_CONTINUAR}” no campo de mensagem, para você enviar. Nada é enviado sozinho.`} onClick={() => aoContinuar(MENSAGEM_CONTINUAR)}>
            Continuar na {limite.conta}
          </button>
        )}
      </div>
    </section>
  );
}
