// Os custos: quanto custa cada coisa, por issue, assunto, conta, modelo, dia e semana, para a máquina escolhida (esta ou
// uma pareada, pelo repasse: cada máquina tem os próprios dados). As linhas saem das medidas das sessões do Quadro e das
// perguntas ao lado. Custo desconhecido aparece como desconhecido, nunca 0.
//
// A única ação é "Exportar CSV": o servidor da máquina grava o arquivo na pasta de dados dela, e a tela mostra o caminho.
// Só lê com a aba aberta, a cada 5 minutos. Sem resposta, mostra o aviso e mantém a última leitura boa.

import { useCallback, useEffect, useState } from 'react';
import { nomeDoModelo, ROTULO_DO_PAPEL } from '../../../compartilhado/custos.ts';
import type { CustosExportados, LivroDeCustos, SomaDeCusto } from '../../../compartilhado/tipos.ts';
import { duracao, diaEHora, horaCurta, linkSeguro, usd } from '../comum/numeros.ts';
import { LinkDeFora } from '../comum/LinkDeFora.tsx';
import { ErroDaLeitura, exportarCustos, lerCustos, semResposta } from './api.ts';
import { custoDaLinha, custoDaSoma, diaCurto, mediaPorExecucao, ROTULO_DA_FONTE, tokens, variacaoDaSemana } from './formatos.ts';
import { EsqLinha, EsqTabela, Esqueleto } from '../comum/Esqueleto.tsx';
import '../estilo/custos.css';
import { classeDaVista, Titulo, type ModoCabeca } from '../navegacao/Cabeca.tsx';

export type MaquinaDosCustos = { id: string; nome: string };
type Falha = { texto: string; rede: boolean; status: number };
type Leitura = { livro: LivroDeCustos | null; falha: Falha | null; lidoEm: number | null };
type Exportacao = { estado: 'gravando' } | { estado: 'feito'; r: CustosExportados } | { estado: 'erro'; texto: string };

const falhaDe = (e: unknown): Falha => ({ texto: e instanceof Error ? e.message : String(e), rede: semResposta(e), status: e instanceof ErroDaLeitura ? e.status : 0 });
const MAX_POR_TABELA = 12;

export function Custos({ maquinas, visivel, intervaloMs = 300_000, cabecalho }: { maquinas: MaquinaDosCustos[]; visivel: boolean; intervaloMs?: number; /** Dentro da navegação (navegacao/Cabeca.tsx). */ cabecalho?: ModoCabeca }) {
  const [leituras, setLeituras] = useState<Record<string, Leitura>>({});
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [exportacao, setExportacao] = useState<Record<string, Exportacao>>({});
  const local = maquinas[0]?.id ?? 'local';
  const atual = escolhida && maquinas.some((m) => m.id === escolhida) ? escolhida : local;
  const nome = maquinas.find((m) => m.id === atual)?.nome ?? atual;

  const ler = useCallback(async (id: string) => {
    try {
      const livro = await lerCustos(id);
      setLeituras((l) => ({ ...l, [id]: { livro, falha: null, lidoEm: Date.now() } }));
    } catch (e) {
      setLeituras((l) => ({ ...l, [id]: { livro: l[id]?.livro ?? null, falha: falhaDe(e), lidoEm: l[id]?.lidoEm ?? null } }));
    }
  }, []);

  useEffect(() => {
    if (!visivel) return;
    let vivo = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const passo = async () => {
      if (!document.hidden) await ler(atual);
      if (vivo) t = setTimeout(() => void passo(), intervaloMs);
    };
    void passo();
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [visivel, atual, intervaloMs, ler]);

  const exportar = async () => {
    const id = atual;
    setExportacao((x) => ({ ...x, [id]: { estado: 'gravando' } }));
    try {
      const r = await exportarCustos(id);
      setExportacao((x) => ({ ...x, [id]: { estado: 'feito', r } }));
    } catch (e) {
      const f = falhaDe(e);
      setExportacao((x) => ({ ...x, [id]: { estado: 'erro', texto: f.status === 404 ? `o Quadro do ${nome} não tem o livro de custos (versão anterior)` : f.texto } }));
    }
  };

  const leitura = leituras[atual];
  const l = leitura?.livro ?? null;
  const falha = leitura?.falha ?? null;
  const exp = exportacao[atual];

  return (
    <div className={classeDaVista(cabecalho, 'cst')} id={cabecalho === 'secao' ? 'vista-custos' : undefined}>
      <div className="iw gut">
        <div className="ih">
          <div>
            <Titulo modo={cabecalho}>Custos</Titulo>
            <p>
              Quanto custa cada coisa nesta máquina: os turnos das sessões do Quadro, somados por issue, conta, modelo e período. Custo desconhecido aparece como desconhecido, nunca como zero.
              {leitura?.lidoEm ? ` Lido às ${horaCurta(leitura.lidoEm)}.` : ''}
            </p>
          </div>
          <div className="cst-acoes">
            {maquinas.length > 1 && (
              <div className="seg" role="tablist" aria-label="Máquina">
                {maquinas.map((m) => (
                  <button key={m.id} role="tab" aria-selected={m.id === atual} onClick={() => setEscolhida(m.id)}>
                    {m.nome}
                    {!leituras[m.id]?.livro && leituras[m.id]?.falha && <small className="cst-mudo"> sem resposta</small>}
                  </button>
                ))}
              </div>
            )}
            <button className="btn" data-exportar disabled={exp?.estado === 'gravando'} onClick={() => void exportar()} title={`Grava um CSV com todas as linhas na pasta de dados do Quadro do ${nome}`}>
              {exp?.estado === 'gravando' ? 'Gravando…' : 'Exportar CSV'}
            </button>
          </div>
        </div>

        {exp?.estado === 'feito' && (
          <div className="caixa neutra" role="status" data-csv>
            <div>
              CSV com {exp.r.linhas} {exp.r.linhas === 1 ? 'linha' : 'linhas'} gravado no {exp.r.maquina}: <code>{exp.r.arquivo}</code>
            </div>
          </div>
        )}
        {exp?.estado === 'erro' && (
          <div className="caixa ruim" role="alert">
            <div>O CSV não foi gravado: {exp.texto}.</div>
          </div>
        )}

        {falha && (
          <div className="caixa ruim" role="alert">
            <div>
              {falha.rede ? `Sem resposta do ${nome}: ${falha.texto}.` : falha.status === 404 ? `O Quadro do ${nome} não tem o livro de custos (versão anterior): atualize o Quadro de lá.` : `O ${nome} respondeu com erro: ${falha.texto}.`}
              {l ? ' O que está abaixo é a última leitura boa.' : ''}
            </div>
          </div>
        )}

        {!l ? (
          !falha && <EsqueletoDosCustos nome={nome} />
        ) : (
          <Livro l={l} />
        )}
      </div>
    </div>
  );
}

/**
 * A primeira leitura da máquina: a linha das fontes, a faixa da semana com os quatro valores e as duas primeiras
 * tabelas. Só enquanto nada chegou dela: a releitura de cada 5 minutos mantém o que está à vista.
 */
function EsqueletoDosCustos({ nome }: { nome: string }) {
  return (
    <Esqueleto rotulo={`Lendo os custos do ${nome}…`} className="cst-esq">
      <EsqLinha largura="min(460px, 70%)" />
      <div className="cst-semana" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i}>
            <EsqLinha largura="62%" />
            <EsqLinha alta largura="44%" className="cst-valor-esq" />
            <EsqLinha largura="36%" />
          </div>
        ))}
      </div>
      <div className="cst-grade" aria-hidden="true">
        {Array.from({ length: 2 }, (_, i) => (
          <section key={i} className="cst-sec">
            <EsqLinha alta largura="150px" />
            <EsqTabela linhas={4} colunas={i === 0 ? 5 : 2} />
          </section>
        ))}
      </div>
    </Esqueleto>
  );
}

function Livro({ l }: { l: LivroDeCustos }) {
  const variacao = variacaoDaSemana(l);
  const s = l.semana;
  const fontes = l.fontes.filter((f) => ROTULO_DA_FONTE[f.fonte] !== undefined);
  return (
    <>
      <p className="cst-fontes" data-fontes>
        {fontes.map((f, i) => (
          <span key={f.fonte} data-fonte={f.fonte} title={f.aviso ?? f.origem}>
            {i > 0 ? ' · ' : ''}
            {ROTULO_DA_FONTE[f.fonte]}: {f.estado === 'lida' ? `${f.linhas} ${f.linhas === 1 ? 'execução' : 'execuções'}` : f.estado === 'ausente' ? 'nada nesta máquina' : f.estado === 'desligada' ? 'desligado' : 'erro ao ler'}
            {f.aviso ? ' (!)' : ''}
          </span>
        ))}
      </p>

      <section className="cst-semana" data-semana>
        <div>
          <small>Esta semana, desde {diaCurto(s.inicio)}</small>
          <b data-valor>{custoDaSoma(s.atual)}</b>
          <small>
            {s.atual.execucoes} {s.atual.execucoes === 1 ? 'execução' : 'execuções'}
          </small>
        </div>
        <div>
          <small>Semana anterior até este ponto</small>
          <b>{custoDaSoma(s.anteriorAteAgora)}</b>
          <small>{variacao ? <span className={variacao.startsWith('+') ? 'cst-sobe' : 'cst-desce'} data-variacao>{variacao}</span> : 'sem base para comparar'}</small>
        </div>
        <div>
          <small>Semana anterior inteira, desde {diaCurto(s.inicioAnterior)}</small>
          <b>{custoDaSoma(s.anterior)}</b>
          <small>
            {s.anterior.execucoes} {s.anterior.execucoes === 1 ? 'execução' : 'execuções'}
          </small>
        </div>
        <div>
          <small>Tudo o que esta máquina registrou</small>
          <b>{custoDaSoma(l.total)}</b>
          <small>
            {l.total.execucoes} {l.total.execucoes === 1 ? 'execução' : 'execuções'}
          </small>
        </div>
      </section>

      <div className="cst-grade">
        <PorPapel somas={l.porPapelEModelo} />
        <section className="cst-sec" data-mais-caros>
          <div className="cst-h">
            <h2>Os 10 mais caros</h2>
            <small>por issue; sem issue, o assunto ou a execução</small>
          </div>
          {l.maisCaros.length === 0 ? (
            <p className="cst-mini">Nenhuma execução com custo conhecido.</p>
          ) : (
            <ol className="cst-caros">
              {l.maisCaros.map((x) => (
                <li key={x.chave}>
                  <Rotulo s={x} />
                  <span className="mono">{custoDaSoma(x)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <div className="cst-grade">
        <Barras titulo="Por dia" nota="os últimos 14 dias" somas={l.porDia} rotulo={(x) => diaCurto(x.chave)} dado="dia" />
        <Barras titulo="Por semana" nota="as últimas 8, de segunda a domingo" somas={l.porSemana} rotulo={(x) => `sem. ${diaCurto(x.chave).slice(4)}`} dado="semana" />
      </div>

      <div className="cst-grade">
        <Tabela titulo="Por issue" somas={l.porIssue} dado="issue" />
        <Tabela titulo="Por conta" somas={l.porConta} dado="conta" />
        <Tabela titulo="Por modelo" somas={l.porModelo} dado="modelo" />
      </div>

      <Linhas l={l} />
    </>
  );
}

function Rotulo({ s }: { s: SomaDeCusto }) {
  const link = linkSeguro(s.link);
  return link ? (
    <LinkDeFora href={link} className="cst-rot">
      {s.rotulo}
    </LinkDeFora>
  ) : (
    <span className={s.chave === '' ? 'cst-rot cst-mudo' : 'cst-rot'}>{s.rotulo}</span>
  );
}

function PorPapel({ somas }: { somas: SomaDeCusto[] }) {
  return (
    <section className="cst-sec" data-papel>
      <div className="cst-h">
        <h2>Por papel e modelo</h2>
        <small>sessão, filha e pergunta ao lado, com o modelo e o esforço de cada uma</small>
      </div>
      {somas.length === 0 ? (
        <p className="cst-mini">Nenhuma execução registrada.</p>
      ) : (
        <div className="cst-rolar">
          <table className="cst-tab">
            <thead>
              <tr>
                <th>Papel · modelo · esforço</th>
                <th>Execuções</th>
                <th>Custo</th>
                <th>Média</th>
                <th>Tokens</th>
                <th>Tempo</th>
              </tr>
            </thead>
            <tbody>
              {somas.map((s) => {
                const media = mediaPorExecucao(s);
                return (
                  <tr key={s.chave} data-chave={s.chave}>
                    <td>{s.rotulo}</td>
                    <td className="mono">{s.execucoes}</td>
                    <td className={s.custoUsd === null ? 'mono cst-mudo' : 'mono'}>{custoDaSoma(s)}</td>
                    <td className="mono">{media === null ? '—' : usd(media)}</td>
                    <td className="mono">{tokens(s.tokens)}</td>
                    <td className="mono">{s.tempoMs ? duracao(s.tempoMs) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Tabela({ titulo, nota, somas, dado }: { titulo: string; nota?: string; somas: SomaDeCusto[]; dado: string }) {
  const max = Math.max(0, ...somas.map((s) => s.custoUsd ?? 0));
  const mostradas = somas.slice(0, MAX_POR_TABELA);
  return (
    <section className="cst-sec" data-eixo={dado}>
      <div className="cst-h">
        <h2>{titulo}</h2>
        {nota && <small>{nota}</small>}
      </div>
      {somas.length === 0 ? (
        <p className="cst-mini">Nada ainda.</p>
      ) : (
        <ul className="cst-lista">
          {mostradas.map((s) => (
            <li key={s.chave} data-chave={s.chave}>
              <Rotulo s={s} />
              <span className="cst-barra" aria-hidden="true">
                <i style={{ width: `${max > 0 ? Math.round(((s.custoUsd ?? 0) / max) * 100) : 0}%` }} />
              </span>
              <span className={s.custoUsd === null ? 'mono cst-mudo' : 'mono'}>{custoDaSoma(s)}</span>
              <small>{s.execucoes}×</small>
            </li>
          ))}
          {somas.length > mostradas.length && <li className="cst-mais">e mais {somas.length - mostradas.length} (todas no CSV)</li>}
        </ul>
      )}
    </section>
  );
}

function Barras({ titulo, nota, somas, rotulo, dado }: { titulo: string; nota: string; somas: SomaDeCusto[]; rotulo: (s: SomaDeCusto) => string; dado: string }) {
  const max = Math.max(0, ...somas.map((s) => s.custoUsd ?? 0));
  return (
    <section className="cst-sec" data-eixo={dado}>
      <div className="cst-h">
        <h2>{titulo}</h2>
        <small>{nota}</small>
      </div>
      <ul className="cst-lista cst-tempo">
        {somas.map((s) => (
          <li key={s.chave} data-chave={s.chave}>
            <span className="cst-rot mono">{rotulo(s)}</span>
            <span className="cst-barra" aria-hidden="true">
              <i style={{ width: `${max > 0 ? Math.round(((s.custoUsd ?? 0) / max) * 100) : 0}%` }} />
            </span>
            <span className={s.custoUsd === null ? 'mono cst-mudo' : 'mono'}>{custoDaSoma(s)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Linhas({ l }: { l: LivroDeCustos }) {
  const linhas = l.linhas.slice(0, 40);
  return (
    <section className="cst-sec" data-linhas>
      <div className="cst-h">
        <h2>Últimas execuções</h2>
        <small>
          {linhas.length} de {l.totalDeLinhas}; o CSV leva todas
        </small>
      </div>
      {linhas.length === 0 ? (
        <p className="cst-mini">Nenhuma execução registrada nesta máquina.</p>
      ) : (
        <div className="cst-rolar">
          <table className="cst-tab">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Fonte</th>
                <th>Papel</th>
                <th>Conta</th>
                <th>Modelo</th>
                <th>Item</th>
                <th>Custo</th>
                <th>Tempo</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((x, i) => {
                const link = linkSeguro(x.issue?.url);
                return (
                  <tr key={`${x.fonte}:${x.execucao ?? x.assunto}:${x.em}:${i}`} data-linha={x.fonte}>
                    <td className="mono">{diaEHora(x.em)}</td>
                    <td>{ROTULO_DA_FONTE[x.fonte] ?? x.fonte}</td>
                    <td>{ROTULO_DO_PAPEL[x.papel]}</td>
                    <td>{x.conta ?? <span className="cst-mudo">?</span>}</td>
                    <td>
                      {nomeDoModelo(x.modelo) ?? <span className="cst-mudo">?</span>}
                      {x.esforco ? <small> · {x.esforco}</small> : null}
                    </td>
                    <td className="cst-item">
                      {link ? (
                        <LinkDeFora href={link}>
                          {x.titulo}
                        </LinkDeFora>
                      ) : (
                        x.titulo
                      )}
                    </td>
                    <td className={x.custoUsd === null ? 'mono cst-mudo' : 'mono'}>{custoDaLinha(x)}</td>
                    <td className="mono">{x.tempoMs ? duracao(x.tempoMs) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
