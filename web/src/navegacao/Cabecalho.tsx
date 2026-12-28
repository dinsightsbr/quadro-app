// O caminho "onde você está" (no topo), o cabeçalho de cada tela (o título e a frase, que diz o que é a tela e como ler)
// e a barra de baixo da janela estreita (as 3 seções). Nela, o cabeçalho ganha as telas da seção numa fileira (a
// `nv-sub`): tocar numa seção leva à primeira tela dela e mostra as outras ali. Em Assuntos o cabeçalho é enxuto: sem o
// título grande, e a frase vira a dica de um "i" ao lado das vistas (`DicaDaTela`).

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IcNav } from './icones.tsx';
import { caminhoDe, hashDe, NOME_CURTO, pedacosDaFrase, TELAS, type DefSecao, type IdSecao, type IdTela, type Lugar } from './rotas.ts';

export function Caminho({ lugar, ir }: { lugar: Lugar; ir: (l: Lugar) => void }) {
  const passos = caminhoDe(lugar);
  return (
    <nav className="nv-cam" aria-label="Onde você está">
      {passos.map((p, i) => (
        <span key={i} className={i === 0 ? 'nv-passo grp' : 'nv-passo'}>
          {i > 0 && <IcNav n="chev" t={12} />}
          {p.ir ? (
            <a
              href={hashDe(p.ir)}
              onClick={(e) => {
                e.preventDefault();
                ir(p.ir!);
              }}
            >
              {p.rotulo}
            </a>
          ) : (
            <b aria-current="page">{p.rotulo}</b>
          )}
        </span>
      ))}
    </nav>
  );
}

/** A frase com o negrito (`**assim**`). */
export function Frase({ texto }: { texto: string }) {
  return (
    <>
      {pedacosDaFrase(texto).map((p, i) => (i % 2 ? <b key={i}>{p}</b> : <span key={i}>{p}</span>))}
    </>
  );
}

type PropsCab = {
  tela: IdTela;
  secao: DefSecao;
  ir: (l: Lugar) => void;
  /** O número ao lado do título ("Espera você 7"). */
  numero?: number | null;
  /** Os botões do cabeçalho (o botão "Avisos" de Espera você). */
  acoes?: ReactNode;
  /** O id do título (a tela é nomeada por ele). */
  idTitulo?: string;
  /**
   * Sem o título grande nem a frase (Assuntos): o caminho do topo já diz onde se está. O título continua na
   * página, fora da vista, para nomear a tela; a frase vai para a dica do "i" (`DicaDaTela`), que a faixa põe ao lado
   * das vistas.
   */
  enxuto?: boolean;
  /** O que fica embaixo da frase, ainda no cabeçalho (a faixa de Assuntos: as vistas, os filtros e as ações). */
  children?: ReactNode;
};

/**
 * O "i" discreto com a frase da tela (o que ela é e como ler). A dica aparece com o ponteiro em cima, com o foco do
 * teclado e com o clique (o toque); Esc e a saída do foco a fecham. Para o leitor de tela, é a descrição do botão.
 */
export function DicaDaTela({ tela }: { tela: IdTela }) {
  const def = TELAS[tela];
  const [aberta, setAberta] = useState(false);
  const raiz = useRef<HTMLSpanElement>(null);
  const id = `dica-${tela}`;
  // No toque não há ponteiro que saia nem foco que se perca: o toque fora da dica a fecha.
  useEffect(() => {
    if (!aberta) return;
    const fora = (e: Event) => {
      if (e.target instanceof Node && !raiz.current?.contains(e.target)) setAberta(false);
    };
    document.addEventListener('pointerdown', fora);
    return () => document.removeEventListener('pointerdown', fora);
  }, [aberta]);
  return (
    <span ref={raiz} className={aberta ? 'nv-info aberta' : 'nv-info'} onPointerEnter={(e) => e.pointerType !== 'touch' && setAberta(true)} onPointerLeave={(e) => e.pointerType !== 'touch' && setAberta(false)}>
      <button
        type="button"
        className="nv-info-b"
        aria-label={`Sobre a tela ${def.nome}`}
        aria-describedby={id}
        onFocus={() => setAberta(true)}
        onBlur={() => setAberta(false)}
        onClick={() => setAberta(true)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !aberta) return;
          // O Esc é da dica: não chega a quem fecha o painel do assunto.
          e.stopPropagation();
          setAberta(false);
        }}
        data-dica-da-tela={tela}
      />
      {/* O "i" é desenhado pelo CSS (.nv-info-b::before): o nome do botão é o aria-label. */}
      <span className="nv-info-dica" role="tooltip" id={id}>
        <Frase texto={def.frase} />
      </span>
    </span>
  );
}

export function CabecalhoDaTela({ tela, secao, ir, numero, acoes, idTitulo, enxuto = false, children }: PropsCab) {
  const def = TELAS[tela];
  return (
    <header className="nv-cab">
      {secao.telas.length > 1 && (
        <nav className="nv-sub" aria-label={`Telas de ${secao.nome}`}>
          {secao.telas.map((t) => (
            <a
              key={t}
              href={hashDe({ tela: t })}
              data-ir={t}
              aria-current={t === tela ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                ir({ tela: t });
              }}
            >
              {TELAS[t].nome}
            </a>
          ))}
        </nav>
      )}
      <div className="nv-cab-l">
        <div className="nv-cab-t">
          <h1 id={idTitulo}>
            {def.nome}
            {numero ? <span className="nv-cnt pede">{numero}</span> : null}
          </h1>
          {!enxuto && (
            <p>
              <Frase texto={def.frase} />
            </p>
          )}
        </div>
        {acoes && <div className="nv-cab-a">{acoes}</div>}
      </div>
      {children}
    </header>
  );
}

/** A barra de baixo da janela estreita: as seções, com o número do que espera a pessoa em cada uma. */
export function BarraDeBaixo({ secoes, atual, ir, numeroDe }: { secoes: readonly DefSecao[]; atual: IdSecao; ir: (l: Lugar) => void; numeroDe: (s: IdSecao) => number }) {
  return (
    <nav className="nv-baixo" aria-label="Seções (barra de baixo)">
      {secoes.map((s) => {
        const n = numeroDe(s.id);
        return (
          <a
            key={s.id}
            href={hashDe({ tela: s.telas[0]! })}
            data-secao={s.id}
            aria-current={s.id === atual ? 'page' : undefined}
            aria-label={n ? `${s.nome}: ${n}` : s.nome}
            onClick={(e) => {
              e.preventDefault();
              ir({ tela: s.telas[0]! });
            }}
          >
            <IcNav n={s.icone} t={20} />
            {NOME_CURTO[s.id]}
            {n > 0 && <span className="nv-cnt pede">{n}</span>}
          </a>
        );
      })}
    </nav>
  );
}
