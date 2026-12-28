// A tela "Espera você": um cartão por assunto que pede algo, com o que ele pede e onde responder. Nada aqui aprova
// sozinho: o pedido de permissão se responde no assunto, com o comando inteiro à vista; a pergunta registrada tem as
// opções em botões (a resposta é uma mensagem, pela rota de sempre); o limite da conta oferece esperar; e a sessão
// interrompida, "Retomar".

import { MENSAGEM_RETOMAR } from '../../../compartilhado/interrompida.ts';
import { rotuloDaEspera } from '../../../compartilhado/limiteDaConta.ts';
import type { ContaComUso, Quadro, ResultadoAcao } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { corDaConta, haQuanto } from '../comum/formatos.ts';
import { Ic } from '../comum/icones.tsx';
import { textoDoLimite } from '../../../compartilhado/limiteDaConta.ts';
import { linhaCurtaDoMotivo } from '../comum/Precisa.tsx';
import { useAgora } from '../comum/relogio.ts';
import { perguntaRegistradaPendente } from '../leitura/leitura.ts';
import { PerguntaPendente } from '../leitura/PerguntaPendente.tsx';
import { useEspera } from '../painel/Limite.tsx';
import { useRetomar } from '../painel/Retomar.tsx';
import { cssVar } from '../quadro/nos.tsx';
import { ROTULO_DA_ESPERA, type ItemQueEspera } from './logica.ts';
import { ehPrimeiraVez, PrimeiraVez } from './PrimeiraVez.tsx';
import '../estilo/leitura.css';
import '../estilo/espera.css';

type Acoes = {
  /** Abre o assunto no Mapa, com o painel. */
  aoAbrir: (id: string) => void;
  avisar: (texto: string, erro?: boolean) => void;
  avisarAcao: (r: ResultadoAcao) => void;
  recarregar: () => void;
};

export function EsperaVoce({ quadro, itens, aoCriar, ...acoes }: { quadro: Quadro; itens: readonly ItemQueEspera[]; aoCriar: () => void } & Acoes) {
  const agora = useAgora();
  if (ehPrimeiraVez(quadro)) return <PrimeiraVez aoCriar={aoCriar} />;
  if (itens.length === 0)
    return (
      <div className="ev-nada" role="status" data-nada-espera>
        <Ic n="check" t={16} />
        <b>Nada espera você.</b>
        <span>{quadro.varredura.concluida ? 'Quando uma sessão pedir permissão, perguntar, bater no limite da conta, falhar ou terminar o turno, ela aparece aqui.' : 'As sessões ainda estão sendo lidas: o que pedir você aparece aqui.'}</span>
      </div>
    );
  const contas = new Map(quadro.contas.map((c) => [c.id, c]));
  return (
    <ul className="ev-lista" aria-label="O que espera você">
      {itens.map((i) => (
        <li key={i.id}>
          <Cartao i={i} conta={contas.get(i.assunto.contaId)} agora={agora} {...acoes} />
        </li>
      ))}
    </ul>
  );
}

function Cartao({ i, conta, agora, aoAbrir, avisar, avisarAcao, recarregar }: { i: ItemQueEspera; conta: ContaComUso | undefined; agora: number } & Acoes) {
  const a = i.assunto;
  const desde = haQuanto(i.desde, agora);
  // Só a sessão do Quadro recebe mensagem por aqui, e só com a pergunta que trouxe as opções.
  const pergunta = i.tipo === 'pergunta' && a.quadro ? perguntaRegistradaPendente(a.precisa) : null;
  const abrir = () => aoAbrir(i.id);
  const responder = (texto: string) =>
    api
      .enviarMensagem(i.id, texto)
      .then((r) => {
        if (!r.ok || r.simulado) avisarAcao(r);
        return r.ok;
      })
      .catch((e: Error) => (avisar(e.message, true), false))
      .finally(recarregar);
  return (
    <article className={`ev-card ${i.tipo}`} data-espera={i.tipo} data-assunto={i.id} style={cssVar({ '--c': corDaConta(conta) })}>
      <header className="ev-cab">
        <span className="ev-tipo">{ROTULO_DA_ESPERA[i.tipo]}</span>
        <span className="ev-meta">
          <i className="ev-conta" aria-hidden="true" />
          {[conta?.nome ?? a.contaId, a.maquina, a.repo.nome, desde].filter(Boolean).join(' · ')}
        </span>
      </header>
      <h2 className="ev-titulo">{i.titulo}</h2>
      {pergunta ? (
        <PerguntaPendente pendente={pergunta} aoResponder={responder} aoOutra={abrir} />
      ) : (
        <>
          <OQuePede i={i} agora={agora} />
          <div className="ev-botoes">
            {i.tipo === 'limite' && <Esperar i={i} agora={agora} avisarAcao={avisarAcao} recarregar={recarregar} />}
            {a.interrompida && i.motivos.some((m) => m.tipo === 'retomar') && <Retomar id={i.id} chave={a.interrompida.em} recarregar={recarregar} />}
            <button type="button" className={i.tipo === 'limite' ? 'btn sm' : 'btn sm pri'} onClick={abrir}>
              {i.tipo === 'permissao' ? 'Ver o pedido e responder' : i.tipo === 'pergunta' ? 'Responder no assunto' : 'Abrir o assunto'}
            </button>
          </div>
        </>
      )}
    </article>
  );
}

function OQuePede({ i, agora }: { i: ItemQueEspera; agora: number }) {
  // O turno que acabou não tem motivo: vale a última coisa que a sessão disse (ou o erro com que ela parou).
  const linhas = i.motivos.length ? i.motivos.map((m) => (m.tipo === 'limite' && i.assunto.limite ? textoDoLimite(i.assunto.limite, agora) : linhaCurtaDoMotivo(m))) : [i.assunto.agora || 'A sessão espera a sua mensagem.'];
  return (
    <div className="ev-pede">
      {linhas.map((t, n) => (
        <p key={n}>{t}</p>
      ))}
    </div>
  );
}

function Esperar({ i, agora, avisarAcao, recarregar }: { i: ItemQueEspera; agora: number } & Pick<Acoes, 'avisarAcao' | 'recarregar'>) {
  const l = i.assunto.limite;
  const { ocupado, erro, esperar } = useEspera(i.id, l ? `${l.fase}:${l.contaId}` : '', { avisarAcao, recarregar });
  if (l?.fase !== 'cortado') return null;
  return (
    <>
      <button type="button" className="btn sm pri" disabled={ocupado} data-limite-esperar title="Só registra a espera: o assunto sai daqui e volta quando o limite voltar. Nada é enviado sozinho." onClick={() => esperar(true)}>
        {rotuloDaEspera(l, agora)}
      </button>
      {erro && (
        <span className="ev-erro" role="alert">
          {erro}
        </span>
      )}
    </>
  );
}

function Retomar({ id, chave, recarregar }: { id: string; chave: string; recarregar: () => void }) {
  const { retomar, ocupado, erro } = useRetomar(id, chave, recarregar);
  return (
    <>
      <button type="button" className="btn sm" disabled={ocupado} title={`Manda “${MENSAGEM_RETOMAR}” à sessão`} onClick={retomar}>
        Retomar
      </button>
      {erro && (
        <span className="ev-erro" role="alert">
          {erro}
        </span>
      )}
    </>
  );
}
