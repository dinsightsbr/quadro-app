// As ferramentas do Mapa que moram na faixa do topo de Assuntos: a busca, uma lupa que abre o campo, e o menu "⋯"
// (Reorganizar e Arquivo). O estado delas é do quadro (Quadro.tsx), que as desenha na faixa por um portal: só valem
// para o Mapa, e a faixa as esconde nas outras vistas.

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as TeclaDoReact } from 'react';
import { plural } from '../comum/formatos.ts';
import { Ic } from '../comum/icones.tsx';

type PropsDaBusca = {
  termo: string;
  aoMudar: (termo: string) => void;
  /** Quantos cartões casam com o termo, e de quantos. */
  achados: number;
  total: number;
  /** Enter no campo: abrir o primeiro que casa. */
  aoEnter: () => void;
  /** Cada "/" do quadro soma um: o campo abre e recebe o foco. */
  pedido: number;
};

/**
 * A busca do quadro. Fechada, é só a lupa; o clique nela ou a tecla "/" abre o campo e leva o foco até ele. Esc (ou a
 * lupa de novo) limpa o termo e fecha. Com termo digitado o campo fica aberto, com a contagem; vazio, fecha ao perder o
 * foco. O campo fica sempre na página (escondido quando fechado): quem escreve nele por código o encontra.
 */
export function BuscaDoQuadro({ termo, aoMudar, achados, total, aoEnter, pedido }: PropsDaBusca) {
  const [aberta, setAberta] = useState(false);
  const [foco, setFoco] = useState(0);
  const campo = useRef<HTMLInputElement>(null);
  const lupa = useRef<HTMLButtonElement>(null);
  const id = useId();
  const visivel = aberta || termo !== '';
  const abrir = () => {
    setAberta(true);
    setFoco((n) => n + 1);
  };
  const fechar = () => {
    aoMudar('');
    setAberta(false);
    // O foco não fica sem dono: volta para a lupa, de onde o "/" e o Tab seguem valendo.
    lupa.current?.focus();
  };
  // Antes da pintura, e não depois: quem aperta "/" e já sai digitando escreve no campo, e não na página.
  useLayoutEffect(() => {
    if (pedido > 0) abrir();
  }, [pedido]);
  // O foco entra depois de o campo aparecer (escondido, ele não aceita o foco).
  useLayoutEffect(() => {
    if (foco === 0) return;
    campo.current?.focus();
    campo.current?.select();
  }, [foco]);
  return (
    <span className={visivel ? 'tb tb-busca aberta' : 'tb tb-busca'} role="search" aria-label="Busca do quadro">
      <button
        ref={lupa}
        type="button"
        className="ib sm tbs"
        aria-label={visivel ? 'Fechar a busca do quadro' : 'Buscar no quadro (tecla /)'}
        aria-expanded={visivel}
        aria-controls={id}
        title={visivel ? 'Fechar a busca e limpar o termo (Esc)' : 'Buscar assunto, repositório ou branch (tecla /)'}
        // O clique na lupa não tira o foco do campo antes da hora: quem decide se fecha é o clique, e não o `blur`.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (visivel ? fechar() : abrir())}
        data-busca-do-quadro
      >
        <Ic n="busca" />
      </button>
      <span className="tb-campo" hidden={!visivel}>
        <input
          ref={campo}
          id={id}
          type="search"
          value={termo}
          placeholder="Buscar assunto, repositório ou branch"
          aria-label="Buscar no quadro"
          onChange={(e) => aoMudar(e.target.value)}
          onBlur={() => {
            if (termo === '') setAberta(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') aoEnter();
            else if (e.key === 'Escape') {
              // O Esc é da busca: não chega a quem fecha o painel do assunto.
              e.stopPropagation();
              fechar();
            }
          }}
        />
        {termo !== '' && (
          <span className="tbinfo" role="status">
            {achados} de {total}
          </span>
        )}
      </span>
    </span>
  );
}

type PropsDoMais = {
  /** Assuntos fechados (o arquivo do quadro). */
  fechados: number;
  /** A lista do arquivo está aberta sobre o mapa. */
  arquivoAberto: boolean;
  aoReorganizar: () => void;
  aoArquivo: () => void;
};

const TRES_PONTOS = (
  <svg className="ic" width={16} height={16} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="1.7" />
    <circle cx="12" cy="12" r="1.7" />
    <circle cx="19" cy="12" r="1.7" />
  </svg>
);

/**
 * O menu "⋯" do quadro: Reorganizar (que continua pedindo a confirmação) e Arquivo (os assuntos fechados). Abre com o
 * clique, Enter ou espaço; as setas, Home e End andam pelos itens; Esc fecha e devolve o foco ao botão; o clique fora e o
 * Tab fecham.
 */
export function MaisDoQuadro({ fechados, arquivoAberto, aoReorganizar, aoArquivo }: PropsDoMais) {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLSpanElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const itens = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)') ?? [])];
  useEffect(() => {
    if (!aberto) return;
    itens()[0]?.focus();
    const fora = (e: MouseEvent) => {
      if (e.target instanceof Node && !raiz.current?.contains(e.target)) setAberto(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);
  /** O foco volta ao botão antes de a ação abrir a confirmação: é para ele que o foco retorna quando ela fecha. */
  const escolher = (acao: () => void) => {
    setAberto(false);
    botao.current?.focus();
    acao();
  };
  const aoTeclar = (e: TeclaDoReact) => {
    const lista = itens();
    const i = lista.indexOf(document.activeElement as HTMLButtonElement);
    const ir = (j: number) => {
      e.preventDefault();
      lista[(j + lista.length) % lista.length]?.focus();
    };
    if (e.key === 'ArrowDown') ir(i + 1);
    else if (e.key === 'ArrowUp') ir(i - 1);
    else if (e.key === 'Home') ir(0);
    else if (e.key === 'End') ir(lista.length - 1);
    else if (e.key === 'Tab') setAberto(false);
    else if (e.key === 'Escape') {
      // O Esc é do menu: não chega a quem fecha o painel do assunto.
      e.preventDefault();
      e.stopPropagation();
      setAberto(false);
      botao.current?.focus();
    }
  };
  return (
    <span className="tb-mais" ref={raiz}>
      <button ref={botao} type="button" className="ib sm" aria-haspopup="menu" aria-expanded={aberto} aria-controls={aberto ? id : undefined} aria-label="Mais ações do quadro: Reorganizar e Arquivo" title="Mais: Reorganizar e Arquivo" onClick={() => setAberto((x) => !x)} data-mais-do-quadro>
        {TRES_PONTOS}
      </button>
      {aberto && (
        <div className="tb-menu" role="menu" id={id} aria-label="Mais ações do quadro" ref={menu} onKeyDown={aoTeclar}>
          <button type="button" role="menuitem" title="Limpar as posições arrastadas e voltar ao arranjo automático (pede confirmação)" onClick={() => escolher(aoReorganizar)}>
            Reorganizar
            <small>volta ao arranjo automático</small>
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={arquivoAberto} disabled={fechados === 0} title="Os assuntos fechados, com o Reabrir de cada um" onClick={() => escolher(aoArquivo)}>
            <span>
              <Ic n="arquivo" t={13} /> Arquivo
            </span>
            <small>{fechados > 0 ? plural(fechados, 'assunto fechado', 'assuntos fechados') : 'nenhum assunto fechado'}</small>
          </button>
        </div>
      )}
    </span>
  );
}
