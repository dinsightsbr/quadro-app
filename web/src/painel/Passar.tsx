// "Passar para outra máquina", no painel do assunto: a pessoa escolhe a máquina e a conta de lá. O servidor encerra a
// sessão, faz commit e push só da branch do assunto, envia a transcrição e retoma no destino. Se a passagem ficar no
// meio (resposta perdida), o assunto fica travado e "Conferir passagem" pergunta ao destino.
//
// O push leva os commits que o remoto ainda não tem e tudo o que está na pasta. O servidor não passa de primeira: devolve a
// lista inteira, e a passagem só segue com o segundo clique, que diz qual lista a pessoa viu. Se algo mudou, a lista nova
// aparece no lugar.
//
// Escolhida a máquina, o formulário lê os repositórios e as contas dela: sem o clone do repositório do assunto, a
// passagem fica desligada e o "Clonar" aparece ao lado. A conta só vem marcada quando é a única.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { PedidoDeConfianca } from '../../../compartilhado/confianca.ts';
import { comInvisiveisAVista } from '../../../compartilhado/invisiveis.ts';
import type { ArquivoDaPassagem, Assunto, ContaComUso, MaquinaInfo, OQueVai, RepoLocal, ResultadoAcao } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { CaixaDeConfianca } from '../comum/CaixaDeConfianca.tsx';
import { plural } from '../comum/formatos.ts';
import { Ic } from '../comum/icones.tsx';
import { ClonarLa } from '../maquinas/ClonarLa.tsx';
import { LOCAL, partirId } from '../quadro/juntar.ts';
import '../estilo/maquinas.css';
import { Esqueleto } from '../comum/Esqueleto.tsx';

type Props = {
  id: string;
  assunto: Assunto;
  avisar: (texto: string, erro?: boolean) => void;
  avisarAcao: (r: ResultadoAcao) => void;
  recarregar: () => void;
  /** O terminal do cartão conduz a conversa: passar fica desligado, com este motivo na dica. */
  bloqueio?: string | null;
  /** A paleta (Cmd+K) pediu "Passar o assunto atual": o formulário abre. */
  pedido?: boolean;
  aoFecharPedido?: () => void;
};

const SITUACAO: Record<ArquivoDaPassagem['situacao'], string> = { novo: 'novo', mudou: 'mudou', apagado: 'apagado', passou: 'entrou e saiu, mas fica na história' };

/** Tudo o que iria ao remoto: os commits, com o título, e os arquivos. O texto é do repositório: vai como texto. */
function OQueSai({ vai }: { vai: OQueVai }) {
  return (
    <>
      <p className="note warn">
        Vai para o remoto: {vai.commits.length > 0 && `${plural(vai.commits.length, 'commit que ele ainda não tem', 'commits que ele ainda não tem')} e `}
        {plural(vai.arquivos.length, 'arquivo', 'arquivos')}. O que está na pasta sem commit vira mais um. Confira se algum é segredo ou não devia sair daqui.
      </p>
      {vai.semBase && <p className="note warn">O Quadro não sabe o que o remoto já tem deste repositório: tudo aparece como novo.</p>}
      {vai.commits.length > 0 && (
        <ul aria-label="Commits que vão" data-commits>
          {vai.commits.map((c) => (
            <li key={c.commit}>
              <code>{c.commit.slice(0, 7)}</code> {comInvisiveisAVista(c.titulo)}
            </li>
          ))}
        </ul>
      )}
      {vai.arquivos.length > 0 && (
        <ul aria-label="Arquivos que vão" data-arquivos>
          {vai.arquivos.map((a) => (
            <li key={a.caminho} data-situacao={a.situacao}>
              <code>{comInvisiveisAVista(a.caminho)}</code> <small>{SITUACAO[a.situacao]}</small>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function Passar({ id, assunto, avisar, avisarAcao, recarregar, bloqueio, pedido, aoFecharPedido }: Props) {
  const [maquinas, setMaquinas] = useState<MaquinaInfo[]>([]);
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    if (!pedido) return;
    if (bloqueio) avisar(`Passar está desligado agora: ${bloqueio}`, true);
    else setAberto(true);
    aoFecharPedido?.();
  }, [pedido, bloqueio, avisar, aoFecharPedido]);
  const [para, setPara] = useState('');
  /** O que a máquina escolhida respondeu; null: ainda lendo. */
  const [la, setLa] = useState<{ repos: RepoLocal[]; contas: ContaComUso[] } | null>(null);
  const [contaId, setContaId] = useState('');
  const [ocupado, setOcupado] = useState(false);
  /** O que iria ao remoto, à espera da confirmação. */
  const [vai, setVai] = useState<OQueVai | null>(null);
  /** Falta a pessoa dizer se confia no repositório desta máquina: o commit e o push rodam os hooks dele. */
  const [pergunta, setPergunta] = useState<PedidoDeConfianca | null>(null);
  useEffect(() => {
    setVai(null);
    setPergunta(null);
  }, [id, para, contaId]);
  const aqui = partirId(id).maquina ?? LOCAL;
  const bloco = useRef<HTMLDivElement>(null);
  const destinos = useMemo(() => maquinas.filter((m) => m.id !== aqui), [maquinas, aqui]);
  /** Sobe quando um "Clonar" termina: os repositórios da máquina são relidos. */
  const [versao, setVersao] = useState(0);
  // O topo do painel rola em telas baixas: ao abrir e quando ele cresce, o formulário vem inteiro para a vista, com o botão.
  useEffect(() => {
    if (aberto) bloco.current?.scrollIntoView?.({ block: 'nearest' });
  }, [aberto, la, para]);

  useEffect(() => {
    let vivo = true;
    api
      .maquinas()
      .then((m) => vivo && setMaquinas(Array.isArray(m) ? m : []))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [id]);
  useEffect(() => {
    setLa(null);
    if (!para) return;
    let vivo = true;
    api
      .opcoesNovoAssunto(para)
      .then((o) => {
        if (!vivo) return;
        const { contas } = o;
        setLa({ repos: o.repos, contas });
        setContaId((c) => (contas.some((x) => x.id === c) ? c : contas.length === 1 ? contas[0]!.id : ''));
      })
      .catch((e: Error) => vivo && avisar(e.message, true));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [para, versao]);

  const acao = (p: Promise<ResultadoAcao>) => {
    setOcupado(true);
    p.then((r) => {
      const lista = r.confirmar && r.passagem ? r.passagem : null;
      // A segunda lista seguida quer dizer que algo mudou depois da primeira: o aviso diz isso.
      if (lista && vai) avisar(r.mensagem, true);
      setVai(lista);
      setPergunta(r.confianca ?? null);
      if (!lista && !r.confianca) avisarAcao(r);
    })
      .catch((e: Error) => avisar(e.message, true))
      .finally(() => {
        setOcupado(false);
        recarregar();
      });
  };

  const p = assunto.passagem;
  if (p?.situacao === 'passado') {
    return (
      <div className="passar">
        <p className="note">Este assunto continuou na máquina {p.maquina}. Aqui ele é só para leitura.</p>
      </div>
    );
  }
  if (p) {
    // A outra ponta da passagem, pelo nome que o servidor gravou.
    const outra = maquinas.find((m) => m.nome === p.maquina)?.id;
    const [de, destino] = p.situacao === 'passando' ? [aqui, outra] : [outra, aqui];
    return (
      <div className="passar">
        <p className="note warn">
          {p.situacao === 'passando' ? `Passagem para a máquina ${p.maquina} em andamento.` : `Chegou da máquina ${p.maquina} e espera a confirmação.`} A sessão fica travada até a conferência.
        </p>
        <button className="btn sm" disabled={!de || !destino || ocupado} onClick={() => de && destino && acao(api.conferirPassagem(id, de, destino))}>
          Conferir passagem
        </button>
      </div>
    );
  }
  if (destinos.length === 0) return null;
  const nomeDela = destinos.find((m) => m.id === para)?.nome ?? para;
  const repo = assunto.repo.chave;
  const semClone = la !== null && !la.repos.some((r) => r.chave.toLowerCase() === repo.toLowerCase());
  return (
    <div className="passar" ref={bloco}>
      <button className="btn sm" aria-expanded={aberto} disabled={Boolean(bloqueio)} title={bloqueio ?? undefined} onClick={() => setAberto(!aberto)}>
        <Ic n="maquina" t={13} /> Passar para outra máquina
      </button>
      {aberto && (
        <div className="passarform">
          <label>
            Máquina
            <select
              aria-label="Máquina de destino"
              value={para}
              onChange={(e) => {
                setContaId('');
                setPara(e.target.value);
              }}
            >
              <option value="">Escolha a máquina</option>
              {destinos.map((m) => (
                <option key={m.id} value={m.id} disabled={m.estado !== 'ligada'}>
                  {m.nome}
                  {m.estado !== 'ligada' ? ` (${m.estado})` : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Conta lá
            <select aria-label="Conta no destino" value={contaId} disabled={!la} onChange={(e) => setContaId(e.target.value)}>
              <option value="">{!para ? 'Escolha a máquina antes' : !la ? 'Lendo as contas…' : la.contas.length ? 'Escolha a conta' : 'Sem conta nessa máquina'}</option>
              {la?.contas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </label>
          {para && !la && <Esqueleto rotulo={`Lendo os repositórios e as contas de ${nomeDela}…`} forma="linhas" n={1} />}
          {semClone && (
            <ul className="semclone" aria-label="Sem o clone">
              <li data-sem-clone={para}>
                {nomeDela} está sem o clone de {repo}. <ClonarLa maquina={para} nomeMaquina={nomeDela} repo={repo} aoClonar={() => setVersao((v) => v + 1)} />
              </li>
            </ul>
          )}
          <p className="note">Encerra a sessão aqui, faz commit do trabalho em andamento e push só da branch do assunto ({assunto.branch ? <b>{assunto.branch}</b> : 'a do assunto'}), e retoma lá com a conta escolhida. Credenciais não viajam.</p>
          {pergunta ? (
            <CaixaDeConfianca pedido={pergunta} ocupado={ocupado} aoConfiar={() => acao(api.passar(id, para, contaId))} aoAbrirSem={() => {}} aoCancelar={() => setPergunta(null)} aoMudar={setPergunta} avisar={avisar} />
          ) : vai ? (
            <div className="passar-novos" role="group" aria-label="O que vai para o remoto" data-passar-lista>
              <OQueSai vai={vai} />
              <button className="btn sm pri" disabled={ocupado} onClick={() => acao(api.passar(id, para, contaId, vai.assinatura))}>
                Levar isto e passar
              </button>{' '}
              <button className="btn sm" disabled={ocupado} onClick={() => setVai(null)}>
                Cancelar
              </button>
            </div>
          ) : (
            <button className="btn sm pri" disabled={!para || !la || !contaId || semClone || ocupado} onClick={() => acao(api.passar(id, para, contaId))}>
              Passar
            </button>
          )}
        </div>
      )}
    </div>
  );
}
