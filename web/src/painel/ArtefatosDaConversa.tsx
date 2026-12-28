// A aba Artefatos da conversa: o que a sessão construiu para a pessoa olhar, com um
// visor dentro da aba e comentários por ponto.
//
// O conteúdo é feito pelo modelo: dado de fora. HTML e SVG só aparecem num quadro em `sandbox` sem permissão nenhuma (nem
// scripts, nem mesma origem, nem formulários, popups ou navegação do topo), vindos da rota do artefato, que responde com
// a política própria (sem rede). Por isso o clique do comentário é numa camada POR CIMA do quadro: a página de dentro
// não conversa com a tela. O Markdown usa o renderizador do fio (sem HTML). Nada daqui manda mensagem sozinho.

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { NOMES_DOS_TIPOS, type ArtefatoConstruido } from '../../../compartilhado/abasDaConversa.ts';
import { api } from '../api.ts';
import { ImagemDaApi, LinkDaApi, QuadroDaApi } from '../comum/bytes.tsx';
import { dataCurta } from '../comum/formatos.ts';
import { Ic } from '../comum/icones.tsx';
import { Markdown } from '../leitura/Markdown.tsx';
import { guardarComentarios, lerComentarios, MAX_COMENTARIOS, MAX_TEXTO_DO_COMENTARIO, mensagemDosComentarios, type Comentario } from './abas.ts';

type Props = {
  /** O id do assunto no quadro. */
  id: string;
  /** null: ainda lendo. */
  itens: ArtefatoConstruido[] | null;
  erro: string | null;
  agora: number;
  /** O assunto está em outra máquina: os arquivos ficam lá, e a rota dos bytes é só de quem está nela. */
  maquina: string | null;
  /**
   * Manda uma mensagem da pessoa à sessão; a promessa diz se foi. Sem isto, o botão fica desligado, com `motivoMandar`.
   */
  aoMandar?: (texto: string) => Promise<boolean>;
  motivoMandar: string | null;
  /** Abre o "Nova filha" com o texto preenchido. Sem isto, o botão fica desligado, com `motivoChat`. */
  aoComecarChat?: (texto: string) => void;
  motivoChat: string | null;
};

const origemDe = (a: ArtefatoConstruido): string => (a.origem === 'gravado' ? 'gravado pela sessão' : 'feito pelo Claude');
const ponto = (c: Comentario) => (c.x !== null && c.y !== null ? `${Math.round(c.x)}% · ${Math.round(c.y)}%` : 'sem ponto');

/** O Markdown do artefato, lido como texto e desenhado pelo renderizador do fio. */
function TextoDoArtefato({ id, a }: { id: string; a: ArtefatoConstruido }) {
  const [texto, setTexto] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    setTexto(null);
    setErro(null);
    api
      .textoDoArtefato(id, a.caminho)
      .then((t) => vivo && setTexto(t))
      .catch((e: Error) => vivo && setErro(e.message));
    return () => {
      vivo = false;
    };
  }, [id, a.caminho, a.em]);
  if (erro) return <p className="err">{erro}</p>;
  if (texto === null) return <p className="aba-vazio">Lendo o arquivo…</p>;
  return <Markdown texto={texto} />;
}

function Visor({ id, a, agora, daqui, aoMudar, aoMandar, motivoMandar, aoComecarChat, motivoChat }: { id: string; a: ArtefatoConstruido; agora: number; daqui: boolean; /** Os comentários mudaram: a lista relê a contagem. */ aoMudar: () => void } & Pick<Props, 'aoMandar' | 'motivoMandar' | 'aoComecarChat' | 'motivoChat'>) {
  const [comentarios, setComentarios] = useState<Comentario[]>(() => lerComentarios(id, a.id));
  /** O comentário que a pessoa está escrevendo: o ponto clicado (ou sem ponto) e o texto. */
  const [rascunho, setRascunho] = useState<Comentario | null>(null);
  const [comentando, setComentando] = useState(true);
  const [mandando, setMandando] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    setComentarios(lerComentarios(id, a.id));
    setRascunho(null);
  }, [id, a.id]);
  useEffect(() => {
    if (rascunho) campo.current?.focus();
    // O foco vai ao campo quando o rascunho nasce (ou muda de ponto), não a cada tecla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rascunho?.x, rascunho?.y, rascunho === null]);
  const mudar = (lista: Comentario[]) => {
    setComentarios(lista);
    guardarComentarios(id, a.id, lista);
    aoMudar();
  };
  const cheio = comentarios.length >= MAX_COMENTARIOS;
  const marcar = (e: MouseEvent<HTMLDivElement>) => {
    if (cheio) return;
    const caixa = e.currentTarget.getBoundingClientRect();
    if (caixa.width <= 0 || caixa.height <= 0) return;
    const x = Math.round(((e.clientX - caixa.left) / caixa.width) * 1000) / 10;
    const y = Math.round(((e.clientY - caixa.top) / caixa.height) * 1000) / 10;
    setRascunho({ x: Math.min(100, Math.max(0, x)), y: Math.min(100, Math.max(0, y)), texto: rascunho?.texto ?? '' });
  };
  const salvar = () => {
    if (!rascunho?.texto.trim()) return;
    mudar([...comentarios, { ...rascunho, texto: rascunho.texto.trim() }]);
    setRascunho(null);
  };
  const url = api.urlDoArtefato(id, a.caminho);
  const nome = a.titulo ?? a.nome;
  const semVisor = a.tipo === 'pdf';
  const mensagem = () => mensagemDosComentarios(a, comentarios);
  const pontos = [...comentarios.map((c, i) => ({ c, n: i + 1, novo: false })), ...(rascunho ? [{ c: rascunho, n: comentarios.length + 1, novo: true }] : [])].filter((p) => p.c.x !== null);
  return (
    <div className="art-aberto" data-artefato={a.tipo}>
      <div className="art-cab">
        <b>{nome}</b>
        <span title={a.caminho}>
          {NOMES_DOS_TIPOS[a.tipo]} · {a.caminho} · {origemDe(a)}
          {a.em ? ` ${dataCurta(a.em, agora)}` : ''}
          {comentarios.length > 0 ? ` · ${comentarios.length === 1 ? '1 comentário seu' : `${comentarios.length} comentários seus`}` : ''}
        </span>
      </div>
      <div className="art-tela">
        {!daqui ? (
          <p className="aba-vazio art-sem">O arquivo fica na máquina do assunto, e o visor só abre no Quadro dela.</p>
        ) : semVisor ? (
          <p className="aba-vazio art-sem">O PDF não abre aqui dentro. Use "Abrir em janela".</p>
        ) : (
          <div className={`art-palco t-${a.tipo}`}>
            {(a.tipo === 'html' || a.tipo === 'svg') && <QuadroDaApi className="art-quadro" caminho={url} title={`Artefato: ${nome}`} />}
            {a.tipo === 'imagem' && <ImagemDaApi className="art-img" caminho={url} alt={nome} />}
            {a.tipo === 'markdown' && (
              <div className="art-md">
                <TextoDoArtefato id={id} a={a} />
              </div>
            )}
            {comentando && <div className="art-capa" data-capa title={cheio ? `No máximo ${MAX_COMENTARIOS} comentários por artefato` : 'Clique num ponto para comentar'} onClick={marcar} />}
            {pontos.map((p) => (
              <span key={`${p.n}:${p.novo}`} className={p.novo ? 'art-pin novo' : 'art-pin'} style={{ left: `${p.c.x}%`, top: `${p.c.y}%` }} aria-hidden="true">
                {p.n}
              </span>
            ))}
          </div>
        )}
        <div className="art-lado">
          <ol className="art-com" aria-label="Comentários seus">
            {comentarios.map((c, i) => (
              <li key={i}>
                <b>{ponto(c)}</b>
                <span>{c.texto}</span>
                <button type="button" className="ib sm" aria-label={`Tirar o comentário ${i + 1}`} title="Tirar este comentário" onClick={() => mudar(comentarios.filter((_, n) => n !== i))}>
                  <Ic n="x" t={12} />
                </button>
              </li>
            ))}
          </ol>
          {rascunho ? (
            <div className="art-novo">
              <label>
                <span>
                  Comentário {comentarios.length + 1} ({ponto(rascunho)})
                </span>
                <textarea
                  ref={campo}
                  rows={2}
                  maxLength={MAX_TEXTO_DO_COMENTARIO}
                  value={rascunho.texto}
                  placeholder="O que mudar aqui? Enter guarda."
                  onChange={(e) => setRascunho({ ...rascunho, texto: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      salvar();
                    } else if (e.key === 'Escape') {
                      // O Esc desiste do comentário, sem fechar o painel.
                      e.stopPropagation();
                      setRascunho(null);
                    }
                  }}
                />
              </label>
              <span className="art-nb">
                <button type="button" className="btn sm pri" disabled={!rascunho.texto.trim()} onClick={salvar}>
                  Guardar
                </button>
                <button type="button" className="btn sm" onClick={() => setRascunho(null)}>
                  Cancelar
                </button>
              </span>
            </div>
          ) : (
            <p className="art-add">
              {daqui && !semVisor && comentando ? 'Clique no artefato para comentar um ponto, ou ' : ''}
              <button type="button" className="lnk" disabled={cheio} onClick={() => setRascunho({ x: null, y: null, texto: '' })}>
                {daqui && !semVisor && comentando ? 'comente sem ponto' : 'Comentar sem ponto'}
              </button>
              .
            </p>
          )}
        </div>
      </div>
      <div className="art-pe">
        <button
          type="button"
          className="btn sm pri"
          disabled={comentarios.length === 0 || !aoMandar || mandando}
          title={comentarios.length === 0 ? 'Comente primeiro: clique num ponto do artefato' : aoMandar ? 'Manda à sessão uma mensagem sua com o arquivo e os comentários numerados' : (motivoMandar ?? undefined)}
          onClick={() => {
            if (!aoMandar) return;
            setMandando(true);
            void aoMandar(mensagem())
              .then((foi) => foi && mudar([]))
              .finally(() => setMandando(false));
          }}
        >
          Mandar comentários para o chat
        </button>
        <button
          type="button"
          className="btn sm"
          disabled={comentarios.length === 0 || !aoComecarChat}
          title={comentarios.length === 0 ? 'Comente primeiro: clique num ponto do artefato' : aoComecarChat ? 'Abre o "Nova filha" com os comentários já escritos: você confere e cria' : (motivoChat ?? undefined)}
          onClick={() => aoComecarChat?.(mensagem())}
        >
          Começar chat novo com eles
        </button>
        <span className="sp" />
        {daqui && !semVisor && (
          <button type="button" className="btn sm" aria-pressed={comentando} title={comentando ? 'Desligue para rolar a página do artefato' : 'Ligue para comentar clicando num ponto'} onClick={() => setComentando(!comentando)}>
            Comentar: {comentando ? 'ligado' : 'desligado'}
          </button>
        )}
        {daqui && (
          <LinkDaApi className="btn sm" caminho={url} target="_blank" rel="noreferrer noopener" title="Abre o mesmo arquivo numa aba à parte (sem scripts e sem rede, como aqui)">
            Abrir em janela
          </LinkDaApi>
        )}
      </div>
    </div>
  );
}

export function ArtefatosDaConversa({ id, itens, erro, agora, maquina, aoMandar, motivoMandar, aoComecarChat, motivoChat }: Props) {
  const [aberto, setAberto] = useState<string | null>(null);
  /** Só para a lista reler a contagem de comentários (que mora no navegador) quando o visor muda um. */
  const [, setMudou] = useState(0);
  useEffect(() => setAberto(null), [id]);
  const escolhido = itens?.find((a) => a.id === aberto) ?? itens?.[0] ?? null;
  return (
    <div className="aba-pane artefatos">
      {erro && <p className="err">Não consegui ler os artefatos desta conversa: {erro}</p>}
      {!itens && !erro && (
        <p className="aba-vazio" role="status">
          Lendo os artefatos da conversa…
        </p>
      )}
      {itens && itens.length === 0 && (
        <p className="aba-vazio">
          Esta conversa ainda não tem artefato. Aparecem aqui os arquivos de se ver (.html, .svg, imagens, .md e .pdf) que a sessão grava na pasta do assunto ou registra.
        </p>
      )}
      {maquina && itens && itens.length > 0 && <p className="note">Este assunto está na máquina {maquina}: a lista vem de lá, mas os arquivos só abrem no Quadro dela.</p>}
      {escolhido && <Visor key={escolhido.id} id={id} a={escolhido} agora={agora} aoMudar={() => setMudou((n) => n + 1)} daqui={!maquina} aoMandar={aoMandar} motivoMandar={motivoMandar} aoComecarChat={aoComecarChat} motivoChat={motivoChat} />}
      {itens && itens.length > 0 && (
        <div className="art-lista" role="list" aria-label="Artefatos da conversa">
          {itens.map((a) => {
            const n = lerComentarios(id, a.id).length;
            return (
              <div role="listitem" key={a.id}>
                <button type="button" className={a.id === escolhido?.id ? 'art-item on' : 'art-item'} aria-current={a.id === escolhido?.id ? 'true' : undefined} onClick={() => setAberto(a.id)}>
                  <i className={`art-t t-${a.tipo}`} aria-hidden="true" />
                  <span>
                    <b>{a.titulo ?? a.nome}</b>
                    <small>
                      {NOMES_DOS_TIPOS[a.tipo]}
                      {a.titulo ? ` · ${a.nome}` : ''}
                      {a.em ? ` · ${dataCurta(a.em, agora)}` : ''}
                      {n > 0 ? ` · ${n === 1 ? '1 comentário' : `${n} comentários`}` : ''}
                    </small>
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
