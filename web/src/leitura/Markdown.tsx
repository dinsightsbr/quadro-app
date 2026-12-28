// Desenha a árvore do markdown.ts. Tudo vira elemento do React com texto dentro: nada de HTML vindo da conversa.

import { createContext, Fragment, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { chaveDoTitulo, lerArtefatoRegistrado, lerDecisaoRegistrada, lerEsperaRegistrada, lerPerguntaRegistrada, textoDaEsperaRegistrada } from '../../../compartilhado/abasDaConversa.ts';
import { comandoDoBloco, ehBlocoDeShell } from '../../../compartilhado/comandoDoBloco.ts';
import { copiarTexto } from '../comum/copiar.ts';
import { LinkDeFora } from '../comum/LinkDeFora.tsx';
import { lerBlocos, type Bloco, type Inline } from './markdown.ts';
import { OpcoesNoFio } from './PerguntaPendente.tsx';
import { realcar } from './realce.ts';

/**
 * As ações dos blocos de código: "Copiar" em todo bloco e, nos de shell, "Rodar no terminal". Só aparecem onde alguém
 * as oferece (o fio do assunto, nas mensagens do Claude); no resto da tela o bloco é como sempre.
 */
export type AcoesDoCodigo = {
  /**
   * Escreve o comando no terminal de comandos do assunto, **sem Enter**: quem confere e aperta Enter é a pessoa.
   * `teclado`: o botão foi acionado pelo teclado (aí o foco não vai sozinho para o terminal). Resolve true quando o
   * comando foi escrito. Ausente: os blocos ficam só com "Copiar".
   */
  rodar?: (comando: string, teclado: boolean) => Promise<boolean>;
  /** Por que não dá para rodar aqui (a mensagem está cortada, a pasta do assunto saiu): o botão fica desligado, com o motivo. */
  semRodar?: string | null;
};
export const AcoesDoCodigoContexto = createContext<AcoesDoCodigo | null>(null);

/**
 * A pergunta registrada que ainda espera a pessoa, na linha do fio. Só a mensagem que carrega a pergunta pendente
 * recebe este contexto (quem sabe qual é, é o fio): nas outras, e no resto da tela, a linha é só texto.
 */
export type PerguntaNoFio = {
  /** As chaves (`chaveDoTitulo`) dos títulos das perguntas desta mensagem que ainda esperam a pessoa. */
  titulos: ReadonlySet<string>;
  /**
   * Há mais de uma pergunta esperando: a mensagem da pessoa fecha todas, e responder a uma só deixaria as outras sem
   * resposta. Aí a linha não tem botões e diz onde responder (a faixa de cima manda todas juntas).
   */
  varias: boolean;
  /** Manda a resposta como mensagem, o mesmo da faixa de cima. Ausente: os botões ficam desligados, com o motivo. */
  aoResponder?: (texto: string) => Promise<boolean>;
  motivo?: string | null;
};
export const PerguntaNoFioContexto = createContext<PerguntaNoFio | null>(null);

const DICA_RODAR = 'Escreve este comando no terminal de comandos do assunto, sem Enter. Quem confere e aperta Enter é você.';
const BLOCO_ABERTO = 'O bloco não foi fechado na mensagem e pode estar incompleto: nada dele vai para o terminal. Copie e confira.';

function AcoesDoBloco({ v, lang, aberto, acoes }: { v: string; lang: string | null; aberto: boolean; acoes: AcoesDoCodigo }) {
  const [copiado, setCopiado] = useState<boolean | null>(null);
  const [rodar, setRodar] = useState<'indo' | 'foi' | null>(null);
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);
  // "Copiado" (ou "Não copiou") volta a "Copiar" sozinho.
  useEffect(() => {
    if (copiado === null) return;
    const prazo = setTimeout(() => setCopiado(null), 2000);
    return () => clearTimeout(prazo);
  }, [copiado]);
  // O comando do bloco: a única linha de comando dele (compartilhado/comandoDoBloco.ts). Só nos blocos de shell.
  const cmd = useMemo(() => (acoes.rodar && ehBlocoDeShell(lang) ? comandoDoBloco(v, lang) : null), [v, lang, acoes.rodar]);
  const motivo = cmd ? (aberto ? BLOCO_ABERTO : (cmd.motivo ?? acoes.semRodar ?? null)) : null;
  return (
    <span className="md-acoes">
      <button type="button" className="md-copiar" title={copiado === false ? 'Não consegui copiar: selecione o texto do bloco e copie à mão' : 'Copia o bloco inteiro'} onClick={() => void copiarTexto(v).then((ok) => montado.current && setCopiado(ok))}>
        {copiado === null ? 'Copiar' : copiado ? 'Copiado' : 'Não copiou'}
      </button>
      {cmd && (
        <button
          type="button"
          className={rodar === 'foi' ? 'md-rodar foi' : 'md-rodar'}
          disabled={motivo !== null || rodar === 'indo'}
          title={motivo ?? DICA_RODAR}
          onClick={(e) => {
            const comando = cmd.comando;
            if (!comando || !acoes.rodar) return;
            setRodar('indo');
            // `detail` 0: o clique veio do teclado (Enter ou Espaço no botão), e não do ponteiro.
            void acoes
              .rodar(comando, e.detail === 0)
              .catch(() => false)
              .then((ok) => montado.current && setRodar(ok ? 'foi' : null));
          }}
        >
          {rodar === 'foi' ? '✓ Escrito no terminal' : rodar === 'indo' ? 'Escrevendo…' : '▶ Rodar no terminal'}
        </button>
      )}
    </span>
  );
}

function emLinha(f: Inline[]): ReactNode[] {
  return f.map((x, i) => {
    switch (x.t) {
      case 'texto':
        return <Fragment key={i}>{x.v}</Fragment>;
      case 'codigo':
        return <code key={i}>{x.v}</code>;
      case 'forte':
        return <strong key={i}>{emLinha(x.f)}</strong>;
      case 'enfase':
        return <em key={i}>{emLinha(x.f)}</em>;
      case 'riscado':
        return <s key={i}>{emLinha(x.f)}</s>;
      case 'link':
        return (
          <LinkDeFora key={i} href={x.href} title={x.href}>
            {emLinha(x.f)}
          </LinkDeFora>
        );
      case 'quebra':
        return <br key={i} />;
    }
  });
}

const ALINHAR = { esq: 'left', centro: 'center', dir: 'right' } as const;

function Codigo({ v, lang, aberto }: { v: string; lang: string | null; aberto: boolean }) {
  const pedacos = useMemo(() => realcar(v, lang), [v, lang]);
  const acoes = useContext(AcoesDoCodigoContexto);
  return (
    <div className={acoes ? 'md-codigo com-acoes' : 'md-codigo'}>
      {lang && <span className="md-lang">{lang}</span>}
      {acoes && <AcoesDoBloco v={v} lang={lang} aberto={aberto} acoes={acoes} />}
      <pre>
        <code>{pedacos.map((p, i) => (p.t ? <span key={i} className={`tk-${p.t}`}>{p.v}</span> : <Fragment key={i}>{p.v}</Fragment>))}</code>
      </pre>
    </div>
  );
}

/**
 * O registro de uma decisão ou de um artefato (`compartilhado/abasDaConversa.ts`): no fio, uma linha no lugar do JSON.
 * O bloco fora do formato continua um bloco de código.
 */
function Registro({ v, lang }: { v: string; lang: 'decisao' | 'artefato' | 'pergunta' }) {
  const lido = useMemo(() => ({ d: lang === 'decisao' ? lerDecisaoRegistrada(v) : null, a: lang === 'artefato' ? lerArtefatoRegistrado(v) : null, p: lang === 'pergunta' ? lerPerguntaRegistrada(v) : null }), [v, lang]);
  const noFio = useContext(PerguntaNoFioContexto);
  // A pergunta que ainda espera a pessoa: a linha ganha os botões das opções, com a recomendada em destaque. É um `div`
  // (os botões formam um grupo com nome), com o mesmo desenho da linha.
  if (lido.p && noFio?.titulos.has(chaveDoTitulo(lido.p.titulo)))
    return (
      <div className="md-registro pede" data-registro="pergunta" data-pendente="" title={lido.p.porque ?? undefined}>
        <em>Pergunta para você</em>
        <b>{lido.p.titulo}</b>
        {noFio.varias ? (
          <>
            <span>{lido.p.opcoes.map((o, i) => (i === lido.p!.padrao ? `${o} (recomendada)` : o)).join(' · ')}</span>
            <small className="md-registro-nota">Há mais de uma decisão esperando: responda todas juntas na faixa acima.</small>
          </>
        ) : (
          <OpcoesNoFio titulo={lido.p.titulo} opcoes={lido.p.opcoes} padrao={lido.p.padrao} aoResponder={noFio.aoResponder} motivo={noFio.motivo} />
        )}
      </div>
    );
  // A pergunta registrada já respondida, antiga ou fora do fio: a linha com as opções, só texto.
  if (lido.p)
    return (
      <p className="md-registro" data-registro="pergunta" title={lido.p.porque ?? undefined}>
        <em>Pergunta para você</em>
        <b>{lido.p.titulo}</b>
        <span>{lido.p.opcoes.map((o, i) => (i === lido.p!.padrao ? `${o} (recomendada)` : o)).join(' · ')}</span>
      </p>
    );
  if (lido.d)
    return (
      <p className="md-registro" data-registro="decisao" title={lido.d.porque ?? undefined}>
        <em>{lido.d.por === 'dono' ? 'Decisão mudada a seu pedido' : 'Decisão registrada'}</em>
        <b>{lido.d.titulo}</b>
        <span>→ {lido.d.opcoes[lido.d.escolhida]}</span>
      </p>
    );
  if (lido.a)
    return (
      <p className="md-registro" data-registro="artefato">
        <em>Artefato</em>
        <b>{lido.a.titulo ?? lido.a.arquivo}</b>
        {lido.a.titulo && <span>{lido.a.arquivo}</span>}
      </p>
    );
  return <Codigo v={v} lang={lang} aberto={false} />;
}

function blocos(bs: Bloco[]): ReactNode[] {
  return bs.map((b, i) => {
    switch (b.t) {
      case 'titulo': {
        const H = (['h3', 'h3', 'h4', 'h5', 'h6', 'h6'] as const)[b.nivel - 1] ?? 'h6';
        return (
          <H key={i} className={`md-h md-h${b.nivel}`}>
            {emLinha(b.f)}
          </H>
        );
      }
      case 'paragrafo':
        return <p key={i}>{emLinha(b.f)}</p>;
      case 'codigo':
        if ((b.lang === 'decisao' || b.lang === 'artefato' || b.lang === 'pergunta') && b.aberto !== true) return <Registro key={i} v={b.v} lang={b.lang} />;
        if (b.lang === 'espera' && b.aberto !== true) {
          // A espera que a sessão registrou: no fio, uma linha; o botão de acordar fica na faixa de cima.
          const e = lerEsperaRegistrada(b.v);
          if (e)
            return (
              <p key={i} className="md-registro" data-registro="espera" title="A sessão registrou esta espera. Ela aparece no cartão e na faixa acima do campo; só acorda a sessão se você armar.">
                <em>Espera registrada</em>
                <b>{textoDaEsperaRegistrada(e)}</b>
              </p>
            );
        }
        return <Codigo key={i} v={b.v} lang={b.lang} aberto={b.aberto === true} />;
      case 'regua':
        return <hr key={i} />;
      case 'citacao':
        return <blockquote key={i}>{blocos(b.blocos)}</blockquote>;
      case 'lista': {
        const itens = b.itens.map((it, n) => (
          <li key={n} className={it.marca === null ? undefined : it.marca ? 'md-caixa feita' : 'md-caixa'}>
            {it.marca !== null && <input type="checkbox" checked={it.marca} disabled aria-label={it.marca ? 'feito' : 'por fazer'} />}
            {blocos(it.blocos)}
          </li>
        ));
        return b.ordenada ? (
          <ol key={i} start={b.inicio === 1 ? undefined : b.inicio}>
            {itens}
          </ol>
        ) : (
          <ul key={i}>{itens}</ul>
        );
      }
      case 'tabela':
        return (
          <div key={i} className="md-tabela">
            <table>
              <thead>
                <tr>
                  {b.cab.map((c, n) => (
                    <th key={n} style={b.alin[n] ? { textAlign: ALINHAR[b.alin[n]!] } : undefined}>
                      {emLinha(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.linhas.map((l, n) => (
                  <tr key={n}>
                    {l.map((c, m) => (
                      <td key={m} style={b.alin[m] ? { textAlign: ALINHAR[b.alin[m]!] } : undefined}>
                        {emLinha(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

/** O texto de uma mensagem do Claude em Markdown. */
export function Markdown({ texto, children }: { texto: string; /** Vai no fim, dentro do bloco (o aviso de mensagem cortada). */ children?: ReactNode }) {
  const arvore = useMemo(() => lerBlocos(texto), [texto]);
  return (
    <div className="md">
      {blocos(arvore)}
      {children}
    </div>
  );
}
