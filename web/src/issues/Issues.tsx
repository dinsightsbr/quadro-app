// Issues e PRs: os números primeiro. Cinco contadores grandes no topo (issues abertas, PRs abertos, esperando revisão, CI
// vermelho e esperando você); clicar num filtra a lista embaixo, e clicar de novo tira o filtro. O filtro por repositório
// continua. Cada linha diz se é issue ou PR (ícone e rótulo), o repositório e o estado, com as ações (abrir assunto, ver
// no GitHub). A tabela por repositório e idade fica embaixo, recolhida. Os contadores saem só do que a tela já lê:
// `contadores.ts` diz como cada um é calculado.

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { Faixas, ItemGh, PainelIssues, Quadro } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { haQuanto, plural } from '../comum/formatos.ts';
import { Ic } from '../comum/icones.tsx';
import { LinkDeFora } from '../comum/LinkDeFora.tsx';
import { EsqItem, EsqLinha, Esqueleto } from '../comum/Esqueleto.tsx';
import { CONTADORES, contar, estadoDaLinha, filtrar, montarLista, porRepo, type IdContador } from './contadores.ts';
import { ordenarRepos, type ModoOrdem } from './ordenar.ts';
import { useStatusDosPrs } from './statusPrs.ts';
import '../estilo/issues.css';

const FAIXAS = ['até 7 dias', '8 a 30', '31 a 90', 'mais de 90'];
const COR_FAIXA = ['var(--age1)', 'var(--age2)', 'var(--age3)', 'var(--age4)'];
/** Quantas linhas a lista mostra antes do "Mostrar mais". */
const POR_PAGINA = 40;

function Barra({ rotulo, faixas, total }: { rotulo: string; faixas: Faixas; total: number }) {
  const descricao = faixas.map((n, i) => `${n} ${FAIXAS[i]}`).join(', ');
  return (
    <div className="bar" data-l={rotulo} title={`${rotulo}: ${descricao}`}>
      <div className="track" role="img" aria-label={`${total} ${rotulo}: ${descricao}`}>
        {faixas.map((n, i) => n > 0 && <i key={i} style={{ flex: n, background: COR_FAIXA[i] }} />)}
      </div>
      <span className="num">{total}</span>
    </div>
  );
}

/**
 * A primeira leitura: os cinco contadores com um bloco no lugar do número (nunca 0) e a lista em linhas. Só enquanto
 * nada chegou: o "Atualizar" com a lista à vista mantém o que há.
 */
function EsqueletoDasIssues() {
  return (
    <Esqueleto rotulo="Buscando no GitHub pelo gh…" className="iss-esq">
      <div className="iss-kpis" aria-hidden="true">
        {CONTADORES.map((c) => (
          <div key={c.id} className="iss-kpi" style={{ '--k': c.cor } as CSSProperties}>
            <EsqLinha className="iss-kn-esq" />
            <span className="iss-kt">{c.nome}</span>
            <span className="iss-kd">{c.explica}</span>
          </div>
        ))}
      </div>
      <div className="iss-lista esq-pilha" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <EsqItem key={i} />
        ))}
      </div>
    </Esqueleto>
  );
}

type Props = {
  quadro: Quadro | null;
  aoVerRepo: (chave: string) => void;
  /** "Abrir assunto" de uma issue: o "Novo assunto" abre com o repositório e a issue, e a pessoa escolhe a conta. */
  aoAbrirAssunto: (issue: { repo: string; numero: number; titulo: string }) => void;
  aoContar: (total: number) => void;
  /** Sem o título: a navegação já põe o nome e a frase da tela no cabeçalho dela. */
  semCabecalho?: boolean;
};

export function Issues({ quadro, aoVerRepo, aoAbrirAssunto, aoContar, semCabecalho = false }: Props) {
  const [painel, setPainel] = useState<PainelIssues | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [vez, setVez] = useState(0);
  const [filtro, setFiltro] = useState<IdContador | null>(null);
  const [repo, setRepo] = useState<string | null>(null);
  const [quantas, setQuantas] = useState(POR_PAGINA);
  const [modo, setModo] = useState<ModoOrdem>('t');

  const carregar = (atualizar: boolean) => {
    setCarregando(true);
    if (atualizar) setVez((v) => v + 1);
    api
      .issues(atualizar)
      .then((p) => {
        setPainel(p);
        setErro(null);
        aoContar(p.totais.issues + p.totais.prs);
      })
      .catch((e: Error) => setErro(e.message))
      .finally(() => setCarregando(false));
  };
  useEffect(() => carregar(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  const status = useStatusDosPrs(quadro, vez);
  const todos = useMemo(() => montarLista(painel, status.prs), [painel, status.prs]);
  const numeros = useMemo(() => contar(todos), [todos]);
  const doFiltro = useMemo(() => filtrar(todos, filtro), [todos, filtro]);
  const linhas = useMemo(() => (repo ? doFiltro.filter((i) => i.repo === repo) : doFiltro), [doFiltro, repo]);
  const aVista = useMemo(() => linhas.slice(0, quantas), [linhas, quantas]);
  useEffect(() => setQuantas(POR_PAGINA), [filtro, repo]);

  const cartoes = useMemo(() => {
    const n = new Map<string, number>();
    for (const a of quadro?.assuntos ?? []) n.set(a.repo.chave.toLowerCase(), (n.get(a.repo.chave.toLowerCase()) ?? 0) + 1);
    return n;
  }, [quadro]);
  const repos = useMemo(() => ordenarRepos(painel?.repos ?? [], modo), [painel, modo]);

  const t = painel?.totais;
  const antigo = (i: (ItemGh & { repo: string }) | null) => (i ? `${i.dias} d · ${i.repo.split('/')[1]} #${i.numero}` : 'nenhum');
  const nomeDoFiltro = filtro ? CONTADORES.find((c) => c.id === filtro)!.nome : 'Tudo aberto';
  const chips = painel ? porRepo(doFiltro, painel.repos) : [];
  return (
    <div className="iv iss" data-issues>
      <div className="iw gut">
        <div className="ih">
          <div>
            {!semCabecalho && <h1>Issues e PRs</h1>}
            <p>
              {painel ? (
                <>
                  Em {plural(painel.repos.length, 'repositório', 'repositórios')} com checkout conhecido nesta máquina, lidos pelo gh {haQuanto(painel.geradoEm, Date.now())}.
                </>
              ) : erro ? (
                'Buscando no GitHub pelo gh…'
              ) : (
                <EsqLinha largura="min(360px, 70%)" />
              )}
            </p>
          </div>
          <button className="btn" disabled={carregando} onClick={() => carregar(true)}>
            <Ic n="atualizar" t={13} />
            {carregando ? 'Atualizando…' : 'Atualizar'}
          </button>
        </div>

        {(erro ?? painel?.erro) && (
          <div className="caixa ruim">
            <Ic n="alerta" />
            <div>
              O gh não respondeu: {erro ?? painel?.erro}. Confira com <span className="mono">gh auth status</span>.{painel && painel.repos.length > 0 && ' Os números abaixo são da última leitura boa.'}
            </div>
          </div>
        )}

        {!painel && !erro && <EsqueletoDasIssues />}

        {t && (
          <>
            <div className="iss-kpis" role="group" aria-label="Contadores: clique para filtrar a lista">
              {CONTADORES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="iss-kpi"
                  style={{ '--k': c.cor } as CSSProperties}
                  aria-pressed={filtro === c.id}
                  data-contador={c.id}
                  title={filtro === c.id ? 'Clique de novo para tirar o filtro' : `Mostrar só: ${c.nome.toLowerCase()}`}
                  onClick={() => setFiltro((f) => (f === c.id ? null : c.id))}
                >
                  <span className="iss-kn">{numeros[c.id]}</span>
                  <span className="iss-kt">{c.nome}</span>
                  <span className="iss-kd">{c.explica}</span>
                </button>
              ))}
            </div>
            {status.total > 0 && (
              <p className="iss-nota" data-status-prs>
                CI e revisão: dos PRs dos assuntos do quadro ({status.lidos < status.total ? `lendo ${status.lidos} de ${status.total} assuntos…` : `${plural(status.prs.length, 'PR conhecido', 'PRs conhecidos')}`}). PR sem assunto no quadro fica com “CI: não sei”.
              </p>
            )}

            <div className="iss-barra">
              <b>{nomeDoFiltro}</b>
              <span className="count" data-na-lista>
                {linhas.length}
              </span>
              {filtro && (
                <button type="button" className="lnk" onClick={() => setFiltro(null)}>
                  tirar o filtro
                </button>
              )}
              <span className="iss-sp" />
              <div className="iss-repos" role="group" aria-label="Filtrar por repositório">
                <button type="button" aria-pressed={repo === null} onClick={() => setRepo(null)}>
                  todos
                </button>
                {chips
                  .filter((c) => c.n > 0 || c.repo === repo)
                  .map((c) => (
                    <button key={c.repo} type="button" aria-pressed={repo === c.repo} data-repo={c.repo} onClick={() => setRepo((r) => (r === c.repo ? null : c.repo))}>
                      {c.nome} {c.n}
                    </button>
                  ))}
              </div>
            </div>

            <div className="iss-lista" data-lista>
              {linhas.length === 0 && !painel?.erro && <p className="iss-vazio">{filtro || repo ? 'Nada aqui com este filtro.' : 'Nada aberto. Tudo em dia.'}</p>}
              {aVista.map((i) => {
                const est = estadoDaLinha(i);
                return (
                  <div className="iss-linha" key={i.url} data-item={`${i.repo}#${i.numero}`} data-tipo={i.tipo}>
                    <span className={i.tipo === 'pr' ? 'iss-tipo pr' : 'iss-tipo'}>
                      <Ic n={i.tipo === 'pr' ? 'pr' : 'issue'} t={14} />
                      {i.tipo === 'pr' ? (i.rascunho ? 'PR rascunho' : 'PR') : 'Issue'}
                    </span>
                    <span className="iss-tt">
                      <LinkDeFora href={i.url} title={i.titulo}>
                        {i.titulo}
                      </LinkDeFora>
                      <small>
                        <span className="mono" data-repo-da-linha>
                          {i.repoNome}#{i.numero}
                        </span>
                        <span>{i.dias} d</span>
                        {(i.rotulos ?? []).slice(0, 4).map((r) => (
                          <span key={r} className="iss-rot" title="Rótulo">
                            {r}
                          </span>
                        ))}
                      </small>
                    </span>
                    <span className={`iss-est ${est.tom}`} data-estado>
                      {est.texto}
                    </span>
                    <span className="iss-acts">
                      {i.tipo === 'issue' ? (
                        <button
                          className="btn sm"
                          disabled={!i.temCheckout}
                          title={i.temCheckout ? 'Abre o "Novo assunto" com o repositório e a issue preenchidos' : 'Não há checkout local deste repositório entre as pastas das sessões'}
                          onClick={() => aoAbrirAssunto({ repo: i.repo, numero: i.numero, titulo: i.titulo })}
                        >
                          Abrir assunto
                        </button>
                      ) : (
                        <LinkDeFora className="btn sm" href={i.url}>
                          <Ic n="externo" t={12} />
                          Ver
                        </LinkDeFora>
                      )}
                    </span>
                  </div>
                );
              })}
              {linhas.length > aVista.length && (
                <div className="iss-mais">
                  {aVista.length} de {linhas.length}, do mais antigo para o mais novo{' '}
                  <button type="button" className="lnk" onClick={() => setQuantas((n) => n + POR_PAGINA * 2)}>
                    Mostrar mais
                  </button>
                </div>
              )}
            </div>

            <details className="iss-sec" data-por-repo>
              <summary>
                <b>Por repositório e idade</b>
                <span>
                  {plural(t.issues30, "issue", "issues")} e {plural(t.prs30, "PR", "PRs")} com mais de 30 dias · issue mais antiga: <span title={t.issueMaisAntiga?.titulo}>{antigo(t.issueMaisAntiga)}</span> · PR mais antigo: <span title={t.prMaisAntigo?.titulo}>{antigo(t.prMaisAntigo)}</span>
                </span>
              </summary>
              <div className="tbar">
                <div className="legend" role="group" aria-label="Faixas de idade">
                  {FAIXAS.map((f, i) => (
                    <span key={f}>
                      <i style={{ background: COR_FAIXA[i] }} />
                      {f}
                    </span>
                  ))}
                </div>
                <label htmlFor="ordem">Ordenar por</label>
                <select id="ordem" value={modo} onChange={(e) => setModo(e.target.value as ModoOrdem)}>
                  <option value="t">mais itens</option>
                  <option value="i">mais issues</option>
                  <option value="p">mais PRs</option>
                  <option value="a">mais antigos</option>
                </select>
              </div>
              <div className="table">
                <div className="tr hd">
                  <span>Repositório</span>
                  <span>Issues e PRs por idade</span>
                  <span>Mais antigos</span>
                  <span>No quadro</span>
                </div>
                {repos.length === 0 && !painel?.erro && <div className="tr">Nada aberto. Tudo em dia.</div>}
                {repos.map((r) => {
                  const noQuadro = cartoes.get(r.nomeCompleto.toLowerCase()) ?? 0;
                  return (
                    <div className="tr" key={r.nomeCompleto} data-linha-repo={r.nomeCompleto}>
                      <div className="rn">
                        <button className="rnb" aria-pressed={repo === r.nomeCompleto} title="Filtrar a lista por este repositório" onClick={() => setRepo((x) => (x === r.nomeCompleto ? null : r.nomeCompleto))}>
                          <span>{r.nome}</span>
                        </button>
                        <small>{r.dono}</small>
                      </div>
                      <div>
                        {r.issues > 0 && <Barra rotulo="issues" faixas={r.faixasIssues} total={r.issues} />}
                        {r.prs > 0 && <Barra rotulo="PRs" faixas={r.faixasPrs} total={r.prs} />}
                      </div>
                      <div className="old">
                        {r.issueMaisAntiga !== null && (
                          <>
                            <b>{r.issueMaisAntiga} d</b>
                            <small>issue</small>
                          </>
                        )}
                        {r.prMaisAntigo !== null && (
                          <>
                            <b>{r.prMaisAntigo} d</b>
                            <small>PR</small>
                          </>
                        )}
                      </div>
                      <div>
                        {noQuadro > 0 ? (
                          <button className="lnk" onClick={() => aoVerRepo(r.nomeCompleto)}>
                            {plural(noQuadro, 'cartão', 'cartões')}
                          </button>
                        ) : (
                          <small className="count">{r.temCheckout ? 'sem cartões' : 'sem checkout'}</small>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </details>
            <p className="foot">
              "Abrir assunto" abre o "Novo assunto" com o repositório e a issue preenchidos: você escolhe a conta e o modelo, e o Quadro cria o worktree e a branch no checkout local.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
