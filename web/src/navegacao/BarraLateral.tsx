// A barra lateral: as seções com as telas de cada uma, o número do que espera a pessoa em cada item ("pede", em âmbar),
// as conversas em andamento e os botões do rodapé (o alfinete, os atalhos e o modo denso). Ela fica recolhida por padrão,
// num trilho de ícones (o nome fica no `aria-label` e na dica): com o ponteiro em cima, ou com o foco do teclado dentro,
// abre por cima do conteúdo, sem empurrar o quadro, e fecha ao sair, com um pequeno atraso para não piscar. O alfinete do
// rodapé a fixa aberta, ao lado do conteúdo.
// As seções não têm cabeçalho: entre um grupo e outro fica só uma linha fina, e o nome da seção é o `aria-label` do grupo
// (e continua no caminho do topo e na barra de baixo). Os itens ficam na mesma altura no trilho, aberta por cima e
// fixada: abrir, fixar ou soltar a barra não tira nenhum item do lugar. No trilho, dos botões do rodapé só fica o
// alfinete: os outros dois aparecem quando a barra abre.

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AndamentoNaBarra, type PropsDoAndamento } from './Andamento.tsx';
import { IcNav } from './icones.tsx';
import { hashDe, TELAS, type DefSecao, type IdTela, type Lugar } from './rotas.ts';

/** O número de um item: `pede` é o que espera a pessoa (âmbar); o resto é contagem (cinza). */
export type Numero = { n: number | null; pede: boolean; dica?: string };

/** Quanto o ponteiro fica em cima do trilho até a barra abrir (o que só passa por ele não a abre). */
export const ABRIR_MS = 90;
/** Quanto a barra espera para fechar depois que o ponteiro ou o foco saem. */
export const FECHAR_MS = 220;

type Props = {
  secoes: readonly DefSecao[];
  atual: IdTela;
  ir: (l: Lugar) => void;
  /** O endereço de cada tela (Assuntos leva à vista lembrada). */
  hrefDe?: (t: IdTela) => string;
  numeros: Partial<Record<IdTela, Numero>>;
  /** O texto miúdo de um item sem número ("3 ligadas"). */
  subs?: Partial<Record<IdTela, string>>;
  /** As conversas em andamento (a mesma lista da faixa embaixo do topo). Ausente ou vazia: a seção não aparece. */
  andamento?: PropsDoAndamento;
  /** Recolhida no trilho de ícones (o padrão). Falso: fixada aberta, ocupando o lugar dela ao lado do conteúdo. */
  trilho: boolean;
  /** O alfinete está ligado (a barra fixada aberta). */
  fixa: boolean;
  aoAlfinetar: () => void;
  /** Os botões que ficam no rodapé (atalhos, modo denso). */
  rodape?: ReactNode;
};

export function textoDoNumero(nome: string, num: Numero | undefined): string {
  if (!num || !num.n) return nome;
  return num.dica ? `${nome}: ${num.dica}` : `${nome}: ${num.n}`;
}

/**
 * A barra aberta por cima do conteúdo: com o ponteiro em cima (depois de `ABRIR_MS`) ou com o foco do teclado dentro.
 * Fecha `FECHAR_MS` depois de os dois saírem. O foco posto por um clique não conta: quem clicou num item e levou o
 * ponteiro para o conteúdo não fica com a barra aberta em cima dele.
 */
function usarAbertaPorCima(ligado: boolean) {
  const [aberta, setAberta] = useState(false);
  const estado = useRef({ ponteiro: false, foco: false, teclado: false });
  const relogio = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const acertar = useCallback((espera: number) => {
    clearTimeout(relogio.current);
    const quer = estado.current.ponteiro || estado.current.foco;
    relogio.current = setTimeout(() => setAberta(quer), espera);
  }, []);
  // O foco só conta quando veio do teclado: a última coisa que a pessoa fez foi apertar uma tecla, e não clicar.
  useEffect(() => {
    const tecla = () => void (estado.current.teclado = true);
    const ponteiro = () => void (estado.current.teclado = false);
    document.addEventListener('keydown', tecla, true);
    document.addEventListener('pointerdown', ponteiro, true);
    document.addEventListener('mousedown', ponteiro, true);
    return () => {
      document.removeEventListener('keydown', tecla, true);
      document.removeEventListener('pointerdown', ponteiro, true);
      document.removeEventListener('mousedown', ponteiro, true);
      clearTimeout(relogio.current);
    };
  }, []);
  // Fixada (ou escondida), não há o que abrir por cima: o que estava aberto fecha na hora.
  useEffect(() => {
    if (ligado) return;
    clearTimeout(relogio.current);
    estado.current.ponteiro = false;
    estado.current.foco = false;
    setAberta(false);
  }, [ligado]);
  return {
    aberta: ligado && aberta,
    ouvintes: {
      onPointerEnter: (e: React.PointerEvent) => {
        // O toque não tem "em cima": no toque, o trilho leva direto à tela.
        if (e.pointerType === 'touch') return;
        estado.current.ponteiro = true;
        acertar(ABRIR_MS);
      },
      onPointerLeave: () => {
        estado.current.ponteiro = false;
        acertar(FECHAR_MS);
      },
      onFocus: () => {
        if (!estado.current.teclado) return;
        estado.current.foco = true;
        acertar(0);
      },
      onBlur: (e: React.FocusEvent<HTMLElement>) => {
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        estado.current.foco = false;
        acertar(FECHAR_MS);
      },
    },
  };
}

export function BarraLateral({ secoes, atual, ir, hrefDe = (t) => hashDe({ tela: t }), numeros, subs = {}, andamento, trilho, fixa, aoAlfinetar, rodape }: Props) {
  const { aberta, ouvintes } = usarAbertaPorCima(trilho);
  /** Só os ícones à vista: o nome de cada item vai no `aria-label`. */
  const recolhida = trilho && !aberta;
  const classe = recolhida ? 'nv-lado trilho' : aberta ? 'nv-lado flutua' : 'nv-lado';
  const dicaDoAlfinete = fixa ? 'Soltar a barra lateral: ela volta ao trilho de ícones e abre por cima com o ponteiro' : 'Fixar a barra lateral aberta, ao lado do conteúdo';
  return (
    <nav className={classe} aria-label="Seções" data-trilho={trilho ? '1' : '0'} data-por-cima={aberta ? '1' : '0'} {...ouvintes}>
      <div className="nv-grupos">
        {secoes.map((s) => (
          // O grupo não tem título nem frase à vista: entre um e outro fica só uma linha fina (navegacao.css), e o nome é
          // do leitor de tela.
          <div className="nv-g" key={s.id} role="group" aria-label={s.nome}>
            {s.telas.map((t) => {
              const def = TELAS[t];
              const num = numeros[t];
              const nome = textoDoNumero(def.nome, num);
              return (
                <a
                  key={t}
                  className="nv-sb"
                  href={hrefDe(t)}
                  data-tela={t}
                  aria-current={t === atual ? 'page' : undefined}
                  aria-label={recolhida ? nome : undefined}
                  title={nome}
                  onClick={(e) => {
                    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    ir({ tela: t });
                  }}
                >
                  <IcNav n={def.icone} />
                  <span className="t">{def.nome}</span>
                  {num?.n ? <span className={num.pede ? 'nv-cnt count pede' : 'nv-cnt count'}>{num.n}</span> : subs[t] ? <small>{subs[t]}</small> : null}
                </a>
              );
            })}
          </div>
        ))}
      </div>
      {andamento && <AndamentoNaBarra {...andamento} />}
      <div className="nv-pe">
        <button className="ib" aria-label="Fixar a barra lateral aberta" aria-pressed={fixa} title={dicaDoAlfinete} onClick={aoAlfinetar} data-alfinete>
          <IcNav n="alfinete" t={16} />
        </button>
        {rodape}
      </div>
    </nav>
  );
}
