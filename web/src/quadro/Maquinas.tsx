// As outras máquinas: o filtro da barra de Assuntos e a tela Máquinas, com o estado de cada uma (ligada, fora do ar), a
// versão do Quadro dela e o pareamento. O código de uso único aparece na máquina que dá o token (aqui embaixo, ou com
// `npm run parear`) e é digitado na outra; o token trocado entre os servidores nunca chega ao navegador.

import { useCallback, useEffect, useState } from 'react';
import type { MaquinaInfo, ResultadoAcao } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { podeAtualizar } from '../saber/logica.ts';
import { VersaoDaMaquina, type LeituraDaVersao } from '../saber/Versao.tsx';
import { estadoDaMaquina, SeloDaMaquina } from '../comum/maquina.tsx';
import { pedidoDe, tomar, usePedidos } from '../paleta/pedidos.ts';
import type { RepoDeConfianca } from '../../../compartilhado/confianca.ts';
import '../estilo/maquinas.css';
import '../estilo/confianca.css';

/** Esta máquina dá o token: o código de uso único aparece só aqui, para digitar no quadro da outra. */
export function CodigoDePareamento({ avisar }: { avisar: (texto: string, erro?: boolean) => void }) {
  const [codigo, setCodigo] = useState<{ codigo: string; expiraEm: number; soquete: string | null } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const gerar = () => {
    setOcupado(true);
    api
      .codigoDePareamento()
      .then(setCodigo)
      .catch((e: Error) => avisar(e.message, true))
      .finally(() => setOcupado(false));
  };
  return (
    <>
      <h4>Parear esta máquina com outra</h4>
      <p className="note">Gere o código aqui e digite-o no quadro da outra, junto com o soquete que aparece: ela passa a ver e a conduzir os assuntos desta.</p>
      <div className="row">
        <button className="btn sm" disabled={ocupado} onClick={gerar}>
          Código de pareamento
        </button>
      </div>
      {codigo && (
        <div className="parcod" role="status">
          <small>Vale até {new Date(codigo.expiraEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} e uma vez só</small>
          <b>{codigo.codigo}</b>
          {codigo.soquete ? (
            <small>
              Soquete: <code>{codigo.soquete}</code>
            </small>
          ) : (
            <small>Esta máquina está sem o soquete (QUADRO_SOQUETE=0): outra não consegue chegar a ela. Tire a variável e reinicie o Quadro.</small>
          )}
        </div>
      )}
    </>
  );
}

/** Os repositórios desta máquina em que a pessoa confia, para rever e tirar. */
export function PastasDeConfianca({ avisar, avisarAcao }: { avisar: (texto: string, erro?: boolean) => void; avisarAcao: (r: ResultadoAcao) => void }) {
  const [lista, setLista] = useState<RepoDeConfianca[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const ler = useCallback(() => {
    api
      .confianca()
      .then((l) => setLista(Array.isArray(l) ? l : []))
      .catch(() => setLista(null));
  }, []);
  useEffect(ler, [ler]);
  const tirar = (id: string) => {
    setOcupado(true);
    api
      .tirarConfianca(id)
      .then(avisarAcao)
      .catch((e: Error) => avisar(e.message, true))
      .finally(() => {
        setOcupado(false);
        ler();
      });
  };
  if (!lista) return null;
  return (
    <>
      <h4>Pastas em que você confia</h4>
      <p className="note">Nestes repositórios desta máquina, os hooks, os servidores MCP e o resto da configuração do projeto rodam sem perguntar.</p>
      {lista.length === 0 ? (
        <p className="note">Nenhuma ainda. O Quadro pergunta na primeira vez de cada repositório.</p>
      ) : (
        <ul className="confiadas" aria-label="Pastas em que você confia">
          {lista.map((r) => (
            <li key={r.id}>
              <code>{r.pasta}</code>
              <i />
              <button className="btn sm" disabled={ocupado} aria-label={`Tirar a confiança de ${r.pasta}`} onClick={() => tirar(r.id)}>
                Tirar
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** O filtro por máquina, na barra de Agora › Assuntos. Só com outra máquina pareada. */
export function FiltroDeMaquina({ maquinas, filtro, aoFiltrar }: { maquinas: MaquinaInfo[]; filtro: string | null; aoFiltrar: (maquina: string | null) => void }) {
  if (!maquinas.some((m) => !m.local)) return null;
  return (
    <select aria-label="Filtrar por máquina" value={filtro ?? ''} onChange={(e) => aoFiltrar(e.target.value || null)}>
      <option value="">Todas as máquinas</option>
      {maquinas.map((m) => (
        <option key={m.id} value={m.id}>
          {m.nome}
          {m.estado === 'ligada' ? '' : ` (${m.estado})`}
        </option>
      ))}
    </select>
  );
}

type Props = {
  maquinas: MaquinaInfo[];
  filtro: string | null;
  aoFiltrar: (maquina: string | null) => void;
  avisar: (texto: string, erro?: boolean) => void;
  avisarAcao: (r: ResultadoAcao) => void;
  recarregar: () => void;
  /** Quantas máquinas estão fora do ar e quantas têm versão nova (o texto do item Máquinas na barra lateral). */
  aoResumir?: (r: { fora: number; novas: number }) => void;
};

/** De quanto em quanto tempo a tela relê a versão de cada máquina (o servidor busca a origin/main no máximo a cada 5 min). */
const RELER_VERSAO_MS = 15 * 60_000;

export function Maquinas({ maquinas, filtro, aoFiltrar, avisar, avisarAcao, recarregar, aoResumir }: Props) {
  const [host, setHost] = useState('');
  const [soquete, setSoquete] = useState('');
  const [codigo, setCodigo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const outras = maquinas.filter((m) => !m.local);
  const fora = outras.filter((m) => m.estado !== 'ligada').length;

  // A versão do Quadro de cada máquina que responde (esta e as ligadas, pelo repasse).
  const [versoes, setVersoes] = useState<Record<string, LeituraDaVersao>>({});
  const ligadas = maquinas.filter((m) => m.local || m.estado === 'ligada').map((m) => m.id);
  // `maquinas` muda a cada leitura do quadro; o que importa é quem está ligada (e qual é esta).
  const chaveLigadas = maquinas
    .filter((m) => m.local || m.estado === 'ligada')
    .map((m) => `${m.local ? '1' : '0'}${m.id}`)
    .join('\n');
  const lerVersao = useCallback((id: string, local: boolean, buscar: boolean) => {
    setVersoes((vs) => ({ ...vs, [id]: { v: vs[id]?.v ?? null, erro: null, lendo: true } }));
    api
      .versao(local ? null : id, buscar)
      .then((v) => setVersoes((vs) => ({ ...vs, [id]: { v, erro: null, lendo: false } })))
      .catch((e: Error) => setVersoes((vs) => ({ ...vs, [id]: { v: null, erro: e.message, lendo: false } })));
  }, []);
  const lerVersoes = useCallback(
    (buscar: boolean) => {
      for (const linha of chaveLigadas.split('\n').filter(Boolean)) lerVersao(linha.slice(1), linha.startsWith('1'), buscar);
    },
    [chaveLigadas, lerVersao],
  );
  useEffect(() => {
    lerVersoes(true);
    const t = setInterval(() => lerVersoes(true), RELER_VERSAO_MS);
    return () => clearInterval(t);
  }, [lerVersoes]);
  const novas = ligadas.filter((id) => {
    const v = versoes[id]?.v;
    return v ? podeAtualizar(v, true) : false;
  }).length;
  useEffect(() => {
    aoResumir?.({ fora, novas });
  }, [fora, novas, aoResumir]);
  // "Atualizar o Quadro de <máquina>" pedido pela paleta (Cmd+K): a tela Máquinas abre e a linha dessa máquina arma a
  // confirmação de sempre (só quando há versão nova; senão, a linha mostra o porquê).
  const pedidos = usePedidos();
  const [armar, setArmar] = useState<{ maquina: string; n: number } | null>(null);
  useEffect(() => {
    const p = pedidoDe(pedidos, 'atualizar');
    if (!p) return;
    tomar(p.n);
    if (!maquinas.some((m) => m.id === p.maquina)) return avisar(`A máquina ${p.maquina} não está no pareamento.`, true);
    lerVersoes(true);
    setArmar({ maquina: p.maquina, n: p.n });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidos]);
  const atualizar = async (m: MaquinaInfo) => {
    try {
      const r = await api.atualizarQuadro(m.local ? null : m.id);
      avisarAcao(r);
    } catch (e) {
      avisar((e as Error).message, true);
    }
    lerVersao(m.id, m.local, false);
    // No Linux o servidor de lá reinicia logo depois de responder: relê quando ele deve ter voltado.
    if (!m.local || versoes[m.id]?.v?.reinicio === 'systemd') for (const ms of [8000, 25_000]) setTimeout(() => lerVersao(m.id, m.local, false), ms);
  };

  const acao = (p: Promise<ResultadoAcao>, depois?: (r: ResultadoAcao) => void) => {
    setOcupado(true);
    p.then((r) => {
      avisarAcao(r);
      depois?.(r);
    })
      .catch((e: Error) => avisar(e.message, true))
      .finally(() => {
        setOcupado(false);
        recarregar();
      });
  };
  const parear = () =>
    acao(api.parear({ host: host.trim(), soquete: soquete.trim(), codigo: codigo.trim() }), (r) => {
      if (r.ok && !r.simulado) setCodigo('');
    });

  return (
    <div className="maqs em-tela">
      <div className="novo maqpop maqtela" role="region" aria-label="Máquinas">
        <p className="maqtela-resumo" role="status">
          {maquinas.length === 1 ? '1 máquina' : `${maquinas.length} máquinas`}
          {fora > 0 && <span className="fora">, {fora} fora do ar</span>}
          {novas > 0 && <span className="nova"> · versão nova para {novas === 1 ? '1 máquina' : `${novas} máquinas`}</span>}
        </p>
        <ul>
          {maquinas.map((m) => (
            <li key={m.id} data-estado={m.estado}>
              <b>{m.nome}</b>
              <SeloDaMaquina e={estadoDaMaquina(m)} />
              {m.local ? (
                <i />
              ) : (
                <button className="btn sm" disabled={ocupado} onClick={() => acao(api.esquecerMaquina(m.id), () => filtro === m.id && aoFiltrar(null))}>
                  Esquecer
                </button>
              )}
              {!m.local && <small>{m.motivo ?? `Host ${m.host} do ~/.ssh/config`}</small>}
              <VersaoDaMaquina nome={m.nome} leitura={versoes[m.id]} ligada={m.local || m.estado === 'ligada'} aoAtualizar={() => atualizar(m)} armar={armar?.maquina === m.id ? armar.n : undefined} />
            </li>
          ))}
        </ul>
        <h4>Parear outra máquina</h4>
        <p className="note">
          Na outra máquina, com o Quadro no ar, gere o código na tela Máquinas (ou rode <code>npm run parear</code>) e digite aqui o soquete e o código que ela mostra: vale 10 minutos e uma troca. A ligação é um túnel SSH aberto por esta máquina.
        </p>
        <label>
          Host do ~/.ssh/config
          <input aria-label="Host SSH" value={host} placeholder="servidor" onChange={(e) => setHost(e.target.value)} />
        </label>
        <div className="duas">
          <label>
            Soquete do Quadro lá
            <input aria-label="Soquete" value={soquete} placeholder="/home/voce/.quadro-app/quadro.sock" onChange={(e) => setSoquete(e.target.value)} />
          </label>
          <label>
            Código
            <input aria-label="Código de pareamento" inputMode="numeric" value={codigo} placeholder="1234-5678" onChange={(e) => setCodigo(e.target.value)} />
          </label>
        </div>
        <div className="row">
          <button className="btn sm pri" disabled={!host.trim() || !codigo.trim() || ocupado} onClick={parear}>
            Parear
          </button>
        </div>
        <CodigoDePareamento avisar={avisar} />
        <PastasDeConfianca avisar={avisar} avisarAcao={avisarAcao} />
      </div>
    </div>
  );
}
