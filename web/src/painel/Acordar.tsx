// Acordar quando a espera termina, no painel (`compartilhado/acordar.ts`): a faixa acima do campo de mensagem. Cada
// espera do assunto que se arma (o CI ou a revisão de um PR dele, a janela da conta) tem o botão "Acordar quando
// terminar"; a armada tem "Cancelar"; e o aviso de que a espera terminou e o Quadro não acordou a sessão fica aqui, com
// o motivo. Quem arma é sempre o clique da pessoa: o Quadro manda à sessão uma mensagem de texto fixo, e nunca aprova
// permissão, responde pergunta nem troca de conta. O "Acordar às HH:MM" fica nos Detalhes.

import { useEffect, useState } from 'react';
import { acordaveis, DICA_DE_ARMAR, pedidoDeArmar, rotuloDeArmarAEspera, textoDaArmada, textoDoTeto, type AcordarDoAssunto } from '../../../compartilhado/acordar.ts';
import { textoDaEspera } from '../../../compartilhado/esperas.ts';
import type { Assunto, ResultadoAcao } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { Ic } from '../comum/icones.tsx';
import { useAgora } from '../comum/relogio.ts';
import '../estilo/retomar.css';
import '../estilo/acordar.css';

type Comum = {
  /** O id global do assunto (`<maquina>:<id>` nas pareadas: os pedidos vão pelo repasse). */
  id: string;
  avisarAcao: (r: ResultadoAcao) => void;
  recarregar: () => void;
};

/** Um pedido de cada vez, com o erro na própria faixa e a descrição (simular) no aviso do pé da tela. */
function usePedido(chave: string, { avisarAcao, recarregar }: Pick<Comum, 'avisarAcao' | 'recarregar'>) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => setErro(null), [chave]);
  const pedir = (p: Promise<ResultadoAcao>, depois?: () => void) => {
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    p.then((r) => {
      if (r.ok && !r.simulado) depois?.();
      else if (r.ok) avisarAcao(r);
      else setErro(r.mensagem || 'Não foi.');
    })
      .catch((e: unknown) => setErro(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        setOcupado(false);
        recarregar();
      });
  };
  return { ocupado, erro, pedir };
}

const maiuscula = (t: string): string => (t ? `${t[0]!.toLocaleUpperCase('pt-BR')}${t.slice(1)}` : t);

type Props = Comum & {
  assunto: Pick<Assunto, 'esperas' | 'acordar' | 'precisa'>;
  /** O terminal do cartão conduz a conversa: os botões ficam desligados, com este motivo na dica. */
  bloqueio?: string | null;
};

/**
 * A faixa. Só aparece quando há o que dizer: uma espera que se arma, uma acordada armada, o aviso de que o Quadro não
 * acordou, ou o acordar desligado neste assunto.
 */
export function FaixaDeAcordar({ id, assunto: a, bloqueio, avisarAcao, recarregar }: Props) {
  const ac = a.acordar;
  const agora = useAgora();
  const { ocupado, erro, pedir } = usePedido(id, { avisarAcao, recarregar });
  if (!ac) return null;
  const lista = acordaveis(a);
  const aviso = a.precisa?.find((m) => m.tipo === 'acordar');
  // As armadas sem espera à vista: o horário marcado, e o CI entre uma rodada de correção e o commit novo.
  const outras = ac.armadas.filter((x) => !lista.some((l) => l.chave === x.chave));
  if (!lista.length && !ac.armadas.length && !aviso && !ac.desligadoAqui) return null;
  const desligado = ocupado || Boolean(bloqueio);
  const parada = !ac.ligado && !ac.desligadoAqui;
  const cancelar = (chave: string, alvo: string) => (
    <button type="button" className="btn sm" disabled={desligado} data-acordar-cancelar={chave} aria-label={`Cancelar a acordada: ${alvo}`} title={bloqueio ?? 'Cancela a acordada: nada é enviado quando a espera terminar.'} onClick={() => pedir(api.desarmarAcordada(id, chave))}>
      Cancelar
    </button>
  );
  return (
    <section className={aviso ? 'retomar pede acordar' : 'retomar acordar'} data-acordar={ac.ligado ? 'ligado' : 'desligado'} aria-label="Acordar quando a espera terminar">
      <span className="rt-ic" aria-hidden="true">
        <Ic n={aviso ? 'alerta' : 'relogio'} t={16} />
      </span>
      <div className="rt-txt">
        {aviso && (
          <div className="ac-linha" data-acordar-aviso>
            <b>{maiuscula(aviso.texto)}.</b>
            <button type="button" className="btn sm" disabled={ocupado} data-acordar-dispensar title="Tira este aviso. A sua próxima mensagem à sessão também tira." onClick={() => pedir(api.desarmarAcordada(id, 'aviso'))}>
              Dispensar
            </button>
          </div>
        )}
        {(lista.length > 0 || outras.length > 0) && (
          <ul className="ac-lista">
            {lista.map(({ espera, chave, armada }) => (
              <li key={chave} className="ac-linha" data-acordar-espera={chave} data-armada={armada ? 'sim' : 'nao'}>
                <span className="ac-oque">
                  {armada ? <b>{textoDaArmada(armada, ac.correcoesMax)}</b> : <>Esperando: {textoDaEspera(espera, agora)}</>}
                  {!armada && espera.registrada && espera.tipo !== 'horario' && <span className="ac-seg"> · a sessão registrou</span>}
                  {armada?.segurada && <span className="ac-seg"> · {armada.segurada}</span>}
                </span>
                {armada ? (
                  cancelar(chave, armada.alvo)
                ) : (
                  <button
                    type="button"
                    className="btn sm pri"
                    disabled={desligado}
                    data-acordar-armar={chave}
                    aria-label={`${rotuloDeArmarAEspera(espera)}: ${espera.alvo}`}
                    title={bloqueio ?? DICA_DE_ARMAR}
                    onClick={() => {
                      const p = pedidoDeArmar(espera);
                      if (p) pedir(api.armarAcordada(id, p));
                    }}
                  >
                    {rotuloDeArmarAEspera(espera)}
                  </button>
                )}
              </li>
            ))}
            {outras.map((x) => (
              <li key={x.chave} className="ac-linha" data-acordar-espera={x.chave} data-armada="sim">
                <span className="ac-oque">
                  <b>{textoDaArmada(x, ac.correcoesMax)}</b>
                  {x.tipo === 'ci' && <span className="ac-seg"> · espera o CI do próximo commit</span>}
                  {x.segurada && <span className="ac-seg"> · {x.segurada}</span>}
                </span>
                {cancelar(x.chave, x.alvo)}
              </li>
            ))}
          </ul>
        )}
        {parada && <span data-acordar-parado>O acordar está desligado nas regras desta máquina{ac.motivo ? ` (${ac.motivo})` : ''}: o que está armado não acorda a sessão.</span>}
        {ac.desligadoAqui && <span data-acordar-desligado>O acordar está desligado neste assunto: o Quadro não manda mensagem sozinho aqui.</span>}
        {erro && (
          <span className="rt-erro" role="alert">
            {erro}
          </span>
        )}
        {/* O pé: quantas acordadas já foram hoje, o que o Quadro faz e não faz, e a chave deste assunto. */}
        {(ac.ligado || ac.desligadoAqui) && (
          <div className="ac-linha ac-rodape">
            <span className="ac-pe" data-acordar-pe>
              {ac.ligado ? `${textoDoTeto(ac)}. O Quadro manda uma mensagem de texto fixo; não aprova permissão, não responde pergunta e não troca de conta.` : ''}
            </span>
            {ac.desligadoAqui ? (
              <button type="button" className="btn sm" disabled={desligado} data-acordar-ligar title={bloqueio ?? 'Liga de novo o acordar neste assunto. Nada fica armado: cada espera se arma com um clique.'} onClick={() => pedir(api.ligarAcordar(id, true))}>
                Ligar de novo
              </button>
            ) : (
              <button type="button" className="btn sm" disabled={desligado} data-acordar-desligar title={bloqueio ?? 'Desliga o acordar só neste assunto e cancela as acordadas armadas.'} onClick={() => pedir(api.ligarAcordar(id, false))}>
                Desligar aqui
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * "Acordar às HH:MM", nos Detalhes da sessão: a pessoa marca um horário (pelo relógio da máquina do assunto) e o Quadro
 * manda uma mensagem de texto fixo quando ele chegar. Um horário por assunto.
 */
export function AcordarAs({ id, acordar, avisarAcao, recarregar }: Comum & { acordar: AcordarDoAssunto | undefined }) {
  const [hora, setHora] = useState('');
  const { ocupado, erro, pedir } = usePedido(id, { avisarAcao, recarregar });
  if (!acordar?.ligado) return null;
  const armada = acordar.armadas.find((x) => x.tipo === 'horario');
  return (
    <form
      className="ac-as"
      data-acordar-as
      onSubmit={(e) => {
        e.preventDefault();
        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) pedir(api.armarAcordada(id, { tipo: 'horario', hora }), () => setHora(''));
      }}
    >
      <label title="Pelo relógio da máquina do assunto. Se a hora já passou hoje, vale a de amanhã. O Quadro manda à sessão uma mensagem de texto fixo; dá para cancelar até lá.">
        Acordar às
        <input type="time" required value={hora} disabled={ocupado} data-acordar-hora onChange={(e) => setHora(e.target.value)} />
      </label>
      <button type="submit" className="btn sm" disabled={ocupado || !hora} data-acordar-marcar>
        {armada ? 'Trocar' : 'Marcar'}
      </button>
      {armada && <span className="ac-marcado">Marcado: {armada.alvo}</span>}
      {erro && (
        <span className="rt-erro" role="alert">
          {erro}
        </span>
      )}
    </form>
  );
}
