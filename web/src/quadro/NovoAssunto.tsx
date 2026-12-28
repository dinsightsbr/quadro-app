// O formulário de "Novo assunto" (o botão da barra, a paleta, o clique duplo no vazio do quadro e "Abrir assunto" de uma
// issue): objetivo, máquina, repositório (dos checkouts conhecidos) ou uma pasta digitada, issue, conta, modelo, esforço
// e modo. De uma issue, o autor e o texto dela ficam à vista antes de criar (TextoDaIssue.tsx). A conta é
// sempre a pessoa quem escolhe: só vem marcada quando é a única.

import { useEffect, useState } from 'react';
import type { Esforco, MaquinaInfo, ModoPermissao, OpcoesNovoAssunto, ResultadoAcao } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { LOCAL } from './juntar.ts';
import { corDaConta } from '../comum/formatos.ts';
import { Medidores } from '../painel/Painel.tsx';
import { DICA_MODO, DICA_SEM_ESFORCO, dicaDoSeletorDeModelo, modelosNaTela, nomeDoPadrao, OpcoesDeEsforco, OpcoesDeModelo, OpcoesDeModo, ROTULO_MODO } from '../painel/Sessao.tsx';
import { BotaoFalar, DicaDaFala, useFala } from '../leitura/Falar.tsx';
import { MODO_PADRAO } from '../../../compartilhado/modos.ts';
import { AVISO_PAGA_POR_USO } from '../../../compartilhado/contaApi.ts';
import { motivoSemModelo, opcoesDeModelo } from '../../../compartilhado/modelos.ts';
import { cssVar } from './nos.tsx';
import { EscolherIssue } from './EscolherIssue.tsx';
import { TextoDaIssue, useIssue } from './TextoDaIssue.tsx';
import { prenderFoco } from '../comum/dialogo.ts';
import { useRascunho } from '../painel/rascunho.ts';
import type { PedidoDeConfianca } from '../../../compartilhado/confianca.ts';
import { CaixaDeConfianca } from '../comum/CaixaDeConfianca.tsx';

/** A opção "Outra pasta…" do seletor de repositório. */
const OUTRA_PASTA = ':pasta';

/** A issue de que o assunto nasce, quando o formulário veio de "Abrir assunto". */
export type IssueDoAssunto = { repo: string; numero: number; titulo: string };

type Props = {
  aoFechar: () => void;
  aoCriar: (id: string) => void;
  avisar: (texto: string, erro?: boolean) => void;
  avisarAcao: (r: ResultadoAcao) => void;
  daIssue?: IssueDoAssunto | null;
};

export function NovoAssunto({ aoFechar, aoCriar, avisar, avisarAcao, daIssue = null }: Props) {
  const [opcoes, setOpcoes] = useState<OpcoesNovoAssunto | null>(null);
  // O objetivo que está sendo escrito (ou ditado) fica guardado no navegador e volta se o formulário for montado de novo
  // (painel/rascunho.ts); sai quando o assunto é criado. O que veio de uma issue já chega preenchido, sem rascunho.
  const [objetivo, setObjetivo, limparObjetivo] = useRascunho(daIssue ? null : 'novo-assunto', daIssue ? `#${daIssue.numero} ${daIssue.titulo}` : '');
  const [repo, setRepo] = useState('');
  /** O caminho digitado ou colado, quando o seletor está em "Outra pasta…" (ou não há repositório conhecido). */
  const [pasta, setPasta] = useState('');
  const [contaId, setContaId] = useState('');
  const [modelo, setModelo] = useState('');
  /** O esforço de raciocínio da sessão; vazio: o padrão da conta. */
  const [esforco, setEsforco] = useState<Esforco | ''>('');
  const [modo, setModo] = useState<ModoPermissao>(MODO_PADRAO);
  /** A issue de que o assunto nasce. null: sem issue. */
  const [issue, setIssue] = useState<number | null>(daIssue?.numero ?? null);
  const issues = opcoes?.issues?.[repo] ?? [];
  const digitada = repo === OUTRA_PASTA || opcoes?.repos.length === 0;
  const caminho = pasta.trim();
  const onde = digitada ? caminho : repo;
  /** Os níveis de esforço que o servidor do assunto aceita. */
  const esforcos = opcoes?.esforcos ?? [];
  const [ocupado, setOcupado] = useState(false);
  const fala = useFala({ texto: objetivo, aoMudar: setObjetivo, avisar, desligado: ocupado });
  /** O objetivo mudou pelo teclado (ou pela issue): o que for falado depois entra no fim do texto novo. */
  const escrever = (t: string) => {
    setObjetivo(t);
    fala.reancorar(t);
  };
  /** Onde o assunto nasce: 'local' ou uma máquina pareada. */
  const [maquina, setMaquina] = useState(LOCAL);
  const [maquinas, setMaquinas] = useState<MaquinaInfo[]>([]);
  const leitura = useIssue(maquina, digitada ? '' : repo, issue);

  useEffect(() => {
    let vivo = true;
    api
      .maquinas()
      .then((m) => vivo && setMaquinas(Array.isArray(m) ? m : []))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);

  // Os repositórios e as contas são os da máquina escolhida.
  useEffect(() => {
    let vivo = true;
    api
      .opcoesNovoAssunto(maquina)
      .then((o) => {
        if (!vivo) return;
        setOpcoes(o);
        const daqui = (chave: string | undefined) => o.repos.find((r) => r.chave.toLowerCase() === chave?.toLowerCase())?.chave;
        const escolhido = daqui(repo) ?? daqui(daIssue?.repo) ?? o.repos[0]?.chave ?? OUTRA_PASTA;
        setRepo(escolhido);
        // A issue é a do repositório dela: noutro, não vale.
        if (daIssue && escolhido.toLowerCase() !== daIssue.repo.toLowerCase()) setIssue(null);
        const todas = [...o.contas, ...(o.contasApi ?? [])];
        setContaId((c) => (todas.some((x) => x.id === c) ? c : todas.length === 1 ? todas[0]!.id : ''));
        setModo((m) => (o.modos.includes(m) ? m : (o.modos[0] ?? 'default')));
        // O esforço escolhido só fica se a máquina o aceita.
        setEsforco((e) => (e && (o.esforcos ?? []).includes(e) ? e : ''));
      })
      .catch((e: Error) => {
        if (!vivo) return;
        setOpcoes({ repos: [], contas: [], modos: ['default'] });
        setRepo('');
        setContaId('');
        setModo('default');
        setEsforco('');
        avisar(e.message, true);
      });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maquina]);

  const usoDaConta = opcoes?.contas.find((c) => c.id === contaId)?.uso ?? null;
  // A lista de modelos acompanha a conta escolhida: é a que o Claude Code dela respondeu (ou a mais recente desta
  // máquina; sem nenhuma, a reserva fixa).
  const modelosDaConta = opcoes?.modelos?.[contaId] ?? null;
  const vistosEmUso = opcoes?.modelosVistos ?? null;
  // A conta escolhida não tem o modelo escolhido: volta para o padrão da conta.
  useEffect(() => {
    if (!modelo) return;
    const tela = modelosNaTela(modelosDaConta, vistosEmUso);
    const naLista = opcoesDeModelo(usoDaConta, tela.lida?.modelos, tela.vistos).some((o) => o.id === modelo);
    if (motivoSemModelo(modelo, usoDaConta) || !naLista) setModelo('');
  }, [modelo, usoDaConta, modelosDaConta, vistosEmUso]);
  const padraoDaConta = nomeDoPadrao(modelosDaConta);

  /** A pasta ainda não tem a resposta da pessoa: a caixa fica no lugar dos botões até ela responder. */
  const [pergunta, setPergunta] = useState<PedidoDeConfianca | null>(null);
  useEffect(() => setPergunta(null), [onde, maquina]);
  const criar = (semProjeto = false) => {
    if (ocupado) return;
    // Criar para de ouvir: o objetivo que vai é o que está no campo.
    fala.cancelar();
    setOcupado(true);
    api
      .criarAssunto(
        {
          objetivo: objetivo.trim(),
          repo: onde,
          contaId,
          modelo: modelo.trim() || null,
          modo,
          // Sem escolha, o pedido vai sem o campo: vale o padrão da conta.
          ...(esforco ? { esforco } : {}),
          ...(issue !== null ? { issue, ...(leitura.lida ? { issueVista: leitura.lida.versao } : {}) } : {}),
          ...(semProjeto ? { semProjeto } : {}),
        },
        maquina,
      )
      .then((r) => {
        setPergunta(r.confianca ?? null);
        if (r.confianca) return;
        avisarAcao(r);
        if (r.assuntoId) aoCriar(r.assuntoId);
        // Só o assunto criado de verdade apaga o rascunho do objetivo (a simulação só descreve).
        if (r.ok && !r.simulado) limparObjetivo();
        if (r.ok) aoFechar();
        // A issue mudou desde que foi lida, por exemplo: a tela mostra o texto de agora.
        else if (issue !== null) leitura.reler();
      })
      .catch((e: Error) => avisar(e.message, true))
      .finally(() => setOcupado(false));
  };
  const falta = !objetivo.trim() ? 'Escreva o objetivo.' : digitada && !caminho ? 'Digite o caminho da pasta.' : digitada && !/^(\/|~(\/|$))/.test(caminho) ? 'O caminho precisa ser completo: comece com / ou ~/.' : !onde ? 'Escolha o repositório.' : issue !== null && !leitura.lida ? 'Espere a issue ser lida, ou crie sem ela.' : !contaId ? 'Escolha a conta.' : null;

  return (
    <div
      className="ov novo"
      role="dialog"
      aria-modal="true"
      ref={prenderFoco}
      aria-label="Novo assunto"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        aoFechar();
      }}
    >
      <h3>Novo assunto</h3>
      <label>
        Objetivo (fica preso no topo do assunto e é a primeira mensagem da sessão)
        <span className="obj">
          <textarea rows={3} autoFocus value={objetivo} aria-label="Objetivo do assunto" placeholder="O que este assunto precisa entregar? Escreva ou clique no microfone para falar." onChange={(e) => escrever(e.target.value)} />
          <BotaoFalar fala={fala} />
        </span>
        <DicaDaFala fala={fala} />
      </label>
      {maquinas.length > 1 && (
        <label>
          Máquina (o assunto, o worktree e a sessão ficam nela)
          <select aria-label="Máquina" value={maquina} onChange={(e) => setMaquina(e.target.value)}>
            {maquinas.map((m) => (
              <option key={m.id} value={m.id} disabled={!m.local && m.estado !== 'ligada'}>
                {m.nome}
                {m.local ? ' (esta)' : m.estado === 'ligada' ? '' : ` (${m.estado})`}
              </option>
            ))}
          </select>
        </label>
      )}
      {opcoes && opcoes.repos.length > 0 && (
        <label>
          Repositório
          <select aria-label="Repositório" value={repo} onChange={(e) => (setRepo(e.target.value), setIssue(null))}>
            {opcoes.repos.map((r) => (
              <option key={r.chave} value={r.chave} title={r.raiz}>
                {r.nome}
              </option>
            ))}
            <option value={OUTRA_PASTA}>Outra pasta…</option>
          </select>
        </label>
      )}
      {opcoes && digitada && (
        <label>
          Pasta (digite ou cole o caminho completo)
          <input aria-label="Pasta" value={pasta} placeholder="~/Code/meu-projeto" spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={(e) => setPasta(e.target.value)} data-pasta />
        </label>
      )}
      {issues.length > 0 && (
        <EscolherIssue
          lista={issue !== null && daIssue && !issues.some((x) => x.numero === issue) ? [daIssue, ...issues] : issues}
          valor={issue}
          aoMudar={(n) => {
            setIssue(n);
            const escolhida = issues.find((x) => x.numero === n);
            // Objetivo vazio: começa pelo título da issue, e a pessoa completa.
            if (escolhida && !objetivo.trim()) escrever(`#${escolhida.numero} ${escolhida.titulo}`);
          }}
        />
      )}
      {issue !== null && issues.length === 0 && (
        <p className="note" data-issue-preenchida>
          Nasce da issue #{issue} de {repo}.{' '}
          <button type="button" className="lnk" onClick={() => setIssue(null)}>
            Sem issue
          </button>
        </p>
      )}
      {issue !== null && !digitada && <TextoDaIssue numero={issue} leitura={leitura} />}
      <div className="contas" role="group" aria-label="Conta">
        {opcoes?.contas.map((c) => (
          <button key={c.id} type="button" className="accopt" aria-pressed={c.id === contaId} style={cssVar({ '--c': corDaConta(c) })} onClick={() => setContaId(c.id)}>
            <span className="av">{c.sigla}</span>
            <b>{c.nome}</b>
            <Medidores c={c} />
          </button>
        ))}
      </div>
      {/* As contas API: à parte, com o gasto do mês no lugar dos medidores. */}
      {opcoes?.contasApi && opcoes.contasApi.length > 0 && (
        <div className="contas api" role="group" aria-label="Conta API, paga por uso">
          <p className="note">
            <b>Conta API · {AVISO_PAGA_POR_USO}.</b> O gasto sai da chave da API, até o teto do mês.
          </p>
          {opcoes.contasApi.map((c) => (
            <button key={c.id} type="button" className="accopt api" aria-pressed={c.id === contaId} disabled={Boolean(c.gasto?.motivo)} title={c.gasto?.motivo ?? undefined} data-conta-api={c.id} style={cssVar({ '--c': corDaConta(c) })} onClick={() => setContaId(c.id)}>
              <span className="av">{c.sigla}</span>
              <b>{c.nome}</b>
              <Medidores c={c} />
            </button>
          ))}
        </div>
      )}
      {/* Modelo, Esforço e Modo na mesma linha, como no campo da conversa. */}
      <div className="duas tres">
        <label>
          Modelo
          <select aria-label="Modelo" value={modelo} title={dicaDoSeletorDeModelo(modelosDaConta)} onChange={(e) => setModelo(e.target.value)}>
            <option value="">{padraoDaConta ? `Padrão da conta (${padraoDaConta})` : 'Padrão da conta'}</option>
            <OpcoesDeModelo uso={usoDaConta} atual={modelo} modelos={modelosDaConta} vistos={vistosEmUso} />
          </select>
        </label>
        {/* A lista vem do servidor do assunto; o de versão anterior não a manda, e o seletor fica desligado com o motivo. */}
        <label>
          Esforço
          <select
            aria-label="Esforço"
            value={esforco}
            disabled={esforcos.length === 0}
            title={opcoes && !opcoes.esforcos ? DICA_SEM_ESFORCO : 'O esforço de raciocínio da sessão, desde a primeira mensagem. O Claude Code rebaixa o nível que o modelo ou o limite da organização não têm; o campo da conversa mostra o que valeu e troca o esforço depois.'}
            onChange={(e) => setEsforco(e.target.value as Esforco | '')}
          >
            <option value="">Padrão da conta</option>
            <OpcoesDeEsforco lista={esforcos} />
          </select>
        </label>
        <label>
          Modo
          <select aria-label="Modo" value={modo} title={DICA_MODO[modo]} onChange={(e) => setModo(e.target.value as ModoPermissao)}>
            <OpcoesDeModo lista={opcoes?.modos ?? [MODO_PADRAO]} />
          </select>
        </label>
      </div>
      <p className="note" data-dica-modo>
        {ROTULO_MODO[modo]}: {DICA_MODO[modo]}
      </p>
      <p className="note">
        {digitada ? 'Num repositório git, cria a branch assunto/<nome> e um worktree; numa pasta comum, a sessão roda direto nela.' : `Cria a branch ${issue !== null ? `tipo/${issue}-nome` : 'assunto/<nome>'} a partir da principal do remoto, um worktree e a sessão.`} O login é o que já está na pasta da conta: sem ele, a conversa diz o comando para entrar.
      </p>
      {pergunta ? (
        <CaixaDeConfianca
          pedido={pergunta}
          maquina={maquina === LOCAL ? null : (maquinas.find((m) => m.id === maquina)?.nome ?? maquina)}
          ocupado={ocupado || falta !== null}
          aoConfiar={() => criar()}
          aoAbrirSem={() => criar(true)}
          aoCancelar={() => setPergunta(null)}
          aoMudar={setPergunta}
          avisar={avisar}
        />
      ) : (
        <div className="row">
          <button className="btn sm" onClick={aoFechar}>
            Cancelar
          </button>
          <button className="btn sm pri" disabled={falta !== null || ocupado} title={falta ?? undefined} onClick={() => criar()}>
            Criar assunto
          </button>
        </div>
      )}
    </div>
  );
}
