// As conversas em andamento na tela: a faixa de uma linha embaixo do topo e a seção "Em andamento" da barra lateral. As
// duas mostram a mesma lista (`montarAndamento`, em andamento.ts) com o mesmo item (`Ficha`): a bolinha da conta, o
// título como o cartão o mostra e o sinal do estado (âmbar com o motivo de quem precisa da pessoa, o ponto que pulsa de
// quem trabalha, o anel de quem espera tarefa em segundo plano e "novo" de quem terminou e a pessoa ainda não abriu). O
// clique abre o painel do assunto pelo mesmo caminho do Tab e da paleta. O título é conteúdo da pessoa: fica só na
// página, como no cartão.

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as TeclaDoReact } from 'react';
import type { Assunto, ContaComUso } from '../../../compartilhado/tipos.ts';
import { corDaConta } from '../comum/formatos.ts';
import { useAgora } from '../comum/relogio.ts';
import { cssVar } from '../quadro/nos.tsx';
import { contarForaDaVista, dicaDoItem, GRUPOS_DO_ANDAMENTO, guardarVistos, lerVistos, marcarVisto, rotuloDoItem, type ItemDoAndamento } from './andamento.ts';
import '../estilo/andamento.css';

export type PropsDoAndamento = {
  itens: ItemDoAndamento[];
  contas: readonly ContaComUso[];
  /** O assunto com o painel aberto: a ficha dele fica marcada. */
  aberto: string | null;
  /** `porPonteiro`: o clique veio do mouse ou do toque (e não do Enter): quem chama leva o foco ao campo de mensagem. */
  aoAbrir: (id: string, porPonteiro: boolean) => void;
};

/**
 * Os vistos deste navegador (o que faz uma conversa deixar de ser "nova"): o assunto com o painel aberto fica visto até
 * a última atividade dele, e continua visto enquanto o painel está aberto e a conversa anda.
 */
export function usarVistos(aberto: Pick<Assunto, 'id' | 'ultimaData'> | null) {
  const [vistos, setVistos] = useState(() => lerVistos());
  const id = aberto?.id ?? null;
  const ultima = aberto?.ultimaData ?? null;
  useEffect(() => {
    if (!id || !ultima) return;
    setVistos((v) => {
      const novo = marcarVisto(v, id, ultima);
      if (novo !== v) guardarVistos(novo);
      return novo;
    });
  }, [id, ultima]);
  return vistos;
}

type PropsDaFicha = { item: ItemDoAndamento; conta: ContaComUso | undefined; aberto: boolean; agora: number; aoAbrir: (id: string, porPonteiro: boolean) => void };

/** Um assunto em andamento: o mesmo botão na faixa, na lista inteira e na barra lateral (o CSS de cada lugar o arruma). */
function Ficha({ item, conta, aberto, agora, aoAbrir }: PropsDaFicha) {
  const nomeDaConta = conta?.nome ?? null;
  return (
    <button type="button" className="and-i" data-andamento={item.id} data-sinal={item.sinal} aria-current={aberto ? 'true' : undefined} aria-label={rotuloDoItem(item, agora, nomeDaConta)} title={dicaDoItem(item, agora, nomeDaConta)} onClick={(e) => aoAbrir(item.id, e.detail > 0)}>
      <i className="and-c" style={cssVar({ '--c': corDaConta(conta) })} />
      <span className="and-t">{item.titulo}</span>
      <span className="and-s">
        <i className="and-p" />
        <em>{item.marca}</em>
      </span>
    </button>
  );
}

const mapaDasContas = (contas: readonly ContaComUso[]) => new Map(contas.map((c) => [c.id, c]));

/**
 * A faixa embaixo do topo: uma linha, uma ficha por assunto. Com mais fichas do que cabem, a faixa rola de lado e o
 * "+N" (quantas não estão inteiras à vista) abre a lista inteira, por grupo. Sem nenhuma conversa em andamento, a faixa
 * não existe.
 */
export function FaixaDeAndamento({ itens, contas, aberto, aoAbrir }: PropsDoAndamento) {
  const agora = useAgora();
  const porId = useMemo(() => mapaDasContas(contas), [contas]);
  const raiz = useRef<HTMLElement>(null);
  const rol = useRef<HTMLUListElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const [fora, setFora] = useState(0);
  const [tudo, setTudo] = useState(false);
  const idDaLista = useId();
  const chave = itens.map((i) => `${i.id}:${i.sinal}:${i.marca}:${i.titulo.length}`).join('|');

  // Quantas fichas não estão inteiras à vista: medido depois de cada mudança da lista, da largura e da rolagem.
  useLayoutEffect(() => {
    const caixa = rol.current;
    if (!caixa) return;
    const medir = () => {
      const j = caixa.getBoundingClientRect();
      const fichas = [...caixa.querySelectorAll<HTMLElement>('.and-i')].map((f) => {
        const r = f.getBoundingClientRect();
        return { esq: r.left, dir: r.right };
      });
      setFora(contarForaDaVista(fichas, { esq: j.left, dir: j.right }));
    };
    medir();
    const vigia = typeof ResizeObserver === 'function' ? new ResizeObserver(medir) : null;
    vigia?.observe(caixa);
    caixa.addEventListener('scroll', medir, { passive: true });
    return () => {
      vigia?.disconnect();
      caixa.removeEventListener('scroll', medir);
    };
  }, [chave, fora > 0]);

  // A ficha do assunto aberto vem para a vista (quem abriu pelo mapa ou pelo Tab vê onde ele está na faixa).
  useEffect(() => {
    if (!aberto) return;
    const ficha = [...(rol.current?.querySelectorAll<HTMLElement>('.and-i') ?? [])].find((f) => f.dataset.andamento === aberto);
    if (ficha && typeof ficha.scrollIntoView === 'function') ficha.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [aberto, chave]);

  // A lista inteira: o foco entra nela, o clique fora a fecha.
  useEffect(() => {
    if (!tudo) return;
    lista.current?.querySelector<HTMLElement>('.and-i')?.focus();
    const clique = (e: MouseEvent) => {
      if (e.target instanceof Node && !raiz.current?.contains(e.target)) setTudo(false);
    };
    document.addEventListener('mousedown', clique);
    return () => document.removeEventListener('mousedown', clique);
  }, [tudo]);
  // Sem nada fora da vista, o "+N" some: a lista não fica aberta sem o botão dela.
  useEffect(() => {
    if (fora === 0) setTudo(false);
  }, [fora]);

  const aoTeclarNaLista = (e: TeclaDoReact) => {
    const fichas = [...(lista.current?.querySelectorAll<HTMLElement>('.and-i') ?? [])];
    const i = fichas.indexOf(document.activeElement as HTMLElement);
    const ir = (j: number) => {
      e.preventDefault();
      fichas[(j + fichas.length) % fichas.length]?.focus();
    };
    if (e.key === 'ArrowDown') ir(i + 1);
    else if (e.key === 'ArrowUp') ir(i - 1);
    else if (e.key === 'Home') ir(0);
    else if (e.key === 'End') ir(fichas.length - 1);
    else if (e.key === 'Escape') {
      // O Esc é da lista: não chega a quem fecha o painel do assunto.
      e.preventDefault();
      e.stopPropagation();
      setTudo(false);
      botao.current?.focus();
    }
  };

  if (itens.length === 0) return null;
  const pedem = itens.filter((i) => i.sinal === 'pede').length;
  const nome = pedem ? `Conversas em andamento: ${itens.length}, ${pedem === 1 ? '1 precisa' : `${pedem} precisam`} de você` : `Conversas em andamento: ${itens.length}`;
  return (
    <nav className="and-faixa" aria-label={nome} ref={raiz} data-andamento-faixa>
      <ul className="and-rol" ref={rol}>
        {itens.map((i) => (
          <li key={i.id}>
            <Ficha item={i} conta={porId.get(i.contaId)} aberto={i.id === aberto} agora={agora} aoAbrir={aoAbrir} />
          </li>
        ))}
      </ul>
      {fora > 0 && (
        <button ref={botao} type="button" className="and-mais" aria-haspopup="dialog" aria-expanded={tudo} aria-controls={tudo ? idDaLista : undefined} aria-label={`Mais ${fora} fora da vista: abrir a lista das ${itens.length} conversas em andamento`} title={`${fora} fora da vista: ver as ${itens.length} conversas em andamento`} onClick={() => setTudo((x) => !x)} data-andamento-mais>
          +{fora}
        </button>
      )}
      {tudo && (
        <div className="and-tudo" role="dialog" id={idDaLista} aria-label="Todas as conversas em andamento" ref={lista} onKeyDown={aoTeclarNaLista}>
          {GRUPOS_DO_ANDAMENTO.map((g) => {
            const doGrupo = itens.filter((i) => g.sinais.includes(i.sinal));
            if (!doGrupo.length) return null;
            return (
              <div key={g.nome} role="group" aria-label={g.nome}>
                <span className="rot" aria-hidden="true">
                  {g.nome} · {doGrupo.length}
                </span>
                {doGrupo.map((i) => (
                  <Ficha
                    key={i.id}
                    item={i}
                    conta={porId.get(i.contaId)}
                    aberto={i.id === aberto}
                    agora={agora}
                    aoAbrir={(id, porPonteiro) => {
                      setTudo(false);
                      aoAbrir(id, porPonteiro);
                    }}
                  />
                ))}
              </div>
            );
          })}
        </div>
      )}
    </nav>
  );
}

/**
 * A seção "Em andamento" da barra lateral: uma linha por assunto (o sinal, o título e a conta), rolando por dentro. No
 * trilho ficam só os sinais, um por linha, na mesma altura das linhas da barra aberta: abrir, fixar ou soltar a barra
 * não tira nenhum do lugar.
 */
export function AndamentoNaBarra({ itens, contas, aberto, aoAbrir }: PropsDoAndamento) {
  const agora = useAgora();
  const porId = useMemo(() => mapaDasContas(contas), [contas]);
  if (itens.length === 0) return null;
  return (
    <div className="nv-and" role="group" aria-label={`Conversas em andamento: ${itens.length}`} data-andamento-barra>
      <span className="rot" aria-hidden="true">
        Em andamento · {itens.length}
      </span>
      <ul className="nv-and-l">
        {itens.map((i) => (
          <li key={i.id}>
            <Ficha item={i} conta={porId.get(i.contaId)} aberto={i.id === aberto} agora={agora} aoAbrir={aoAbrir} />
          </li>
        ))}
      </ul>
    </div>
  );
}
