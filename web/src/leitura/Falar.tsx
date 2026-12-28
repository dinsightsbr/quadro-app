// "Falar" no campo de mensagem. Por clique: um clique começa a ouvir e outro para; Esc também para. Quem prefere segura
// o botão enquanto fala (mouse, toque, Espaço ou Enter por mais de 0,4 s: soltar para). O navegador transcreve, e o
// texto aparece no campo, editável; nada é enviado sozinho. Ouvindo, o botão vira um comprimido vermelho com as barras
// e o cronômetro, e quem usa o campo mostra a dica (`DicaDaFala`).
//
// As barras não medem o volume: abrir o microfone uma segunda vez (getUserMedia) junto do reconhecedor pode derrubar a
// transcrição no WebKit, e isso não dá para conferir sem um microfone de verdade. Elas ficam baixas no silêncio e sobem
// enquanto o reconhecedor entrega fala.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Ic } from '../comum/icones.tsx';
import { aplicarResultados, construtorDaFala, FALANDO_MS, mensagemDoErro, novoDitado, pararAoSoltar, reancorarDitado, tempoDeFala, type Ditado, type Reconhecedor } from './voz.ts';

type Opcoes = {
  /** O texto do campo agora: o que for falado entra depois dele. */
  texto: string;
  aoMudar: (texto: string) => void;
  avisar: (texto: string, erro?: boolean) => void;
  desligado?: boolean;
  /** Para os testes: a janela de onde sai a API. */
  janela?: unknown;
};

export type Fala = {
  /** O navegador transcreve a fala. */
  disponivel: boolean;
  desligado: boolean;
  ouvindo: boolean;
  /** Chegou fala há pouco: as barras do botão sobem. */
  falando: boolean;
  /** Quando começou a ouvir (ms desde 1970); null fora disso. */
  desde: number | null;
  /** Está ouvindo agora (vale também antes de a tela ser refeita). */
  ativa: () => boolean;
  /** Começa a ouvir e diz se começou. */
  comecar: () => boolean;
  /** Para de ouvir e fica com o que já foi falado: o botão volta ao normal na hora, e o fim da fala ainda entra. */
  parar: () => void;
  /** Para e descarta o que ainda chegaria: a mensagem saiu, ou o assunto mudou. */
  cancelar: () => void;
  /** A pessoa mexeu no campo com a escuta ligada: o que for falado depois entra no fim do texto novo, sem apagá-lo. */
  reancorar: (texto: string) => void;
};

/** Quanto o reconhecedor tem para entregar o fim da fala depois de o campo sair da tela. */
const LARGAR_MS = 2500;
const SEM_COMECO = 'Não consegui começar a transcrição neste navegador.';

function abortar(r: Reconhecedor | null): void {
  try {
    r?.abort();
  } catch {
    // já tinha parado
  }
}

/** A escuta de um campo de texto: quem usa decide onde ficam o botão (`BotaoFalar`) e a dica (`DicaDaFala`). */
export function useFala({ texto, aoMudar, avisar, desligado = false, janela }: Opcoes): Fala {
  const Construtor = construtorDaFala(janela);
  const [desde, setDesde] = useState<number | null>(null);
  const [falando, setFalando] = useState(false);
  /** O reconhecedor que está ouvindo. */
  const rec = useRef<Reconhecedor | null>(null);
  /** O que parou a pedido e ainda entrega o fim da fala. */
  const fechando = useRef<Reconhecedor | null>(null);
  /** O que esta escuta já juntou (voz.ts): o campo é a base mais o que foi falado, e nenhum evento apaga o que já foi dito. */
  const ditado = useRef<Ditado>(novoDitado(''));
  const calma = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const atual = useRef({ texto, aoMudar, avisar, desligado, Construtor });
  atual.current = { texto, aoMudar, avisar, desligado, Construtor };

  /** O botão volta ao normal. */
  const voltar = useCallback(() => {
    rec.current = null;
    clearTimeout(calma.current);
    setFalando(false);
    setDesde(null);
  }, []);

  const comecar = useCallback((): boolean => {
    const a = atual.current;
    if (a.desligado || rec.current || !a.Construtor) return false;
    // O fim de uma fala anterior não entra por cima da nova.
    abortar(fechando.current);
    fechando.current = null;
    let r: Reconhecedor;
    try {
      r = new a.Construtor();
    } catch {
      a.avisar(SEM_COMECO, true);
      return false;
    }
    r.lang = 'pt-BR';
    r.continuous = true;
    r.interimResults = true;
    const d = novoDitado(a.texto);
    ditado.current = d;
    r.onresult = (e) => {
      const ouvindo = rec.current === r;
      if (!ouvindo && fechando.current !== r) return;
      // O evento que apagaria o que já foi falado (lista vazia, recomeçada, ou o fim da fala mais curto) não mexe no campo.
      const texto = aplicarResultados(d, e.results, !ouvindo);
      if (texto !== null) atual.current.aoMudar(texto);
      if (!ouvindo) return;
      setFalando(true);
      clearTimeout(calma.current);
      calma.current = setTimeout(() => setFalando(false), FALANDO_MS);
    };
    r.onerror = (e) => {
      if (rec.current !== r && fechando.current !== r) return;
      const m = mensagemDoErro(e.error);
      if (m) atual.current.avisar(m, true);
    };
    // O navegador também encerra sozinho (silêncio longo, rede): o botão volta ao normal.
    r.onend = () => {
      if (fechando.current === r) fechando.current = null;
      if (rec.current === r) voltar();
    };
    rec.current = r;
    try {
      r.start();
    } catch {
      rec.current = null;
      a.avisar(SEM_COMECO, true);
      return false;
    }
    setDesde(Date.now());
    return true;
  }, [voltar]);

  const parar = useCallback(() => {
    const r = rec.current;
    if (!r) return;
    voltar();
    fechando.current = r;
    try {
      // `stop` entrega o que já foi ouvido e só então chama `onend`.
      r.stop();
    } catch {
      fechando.current = null;
    }
  }, [voltar]);

  const cancelar = useCallback(() => {
    const ativos = [rec.current, fechando.current];
    if (rec.current) voltar();
    fechando.current = null;
    for (const r of ativos) abortar(r);
  }, [voltar]);

  /**
   * O campo sai da tela com a escuta ligada (a pessoa foi a outro assunto, o painel fechou): para de ouvir com `stop`,
   * e não com `abort`, que jogaria fora o que foi falado depois do último evento. O fim da fala que o reconhecedor
   * ainda entrega vai para quem guarda o texto do campo (o rascunho do assunto), e nunca para o campo de outro assunto:
   * quem recebe é o `aoMudar` desta escuta. Se o reconhecedor não terminar logo, é abortado.
   */
  const largar = useCallback(() => {
    const r = rec.current;
    clearTimeout(calma.current);
    if (!r) return;
    rec.current = null;
    abortar(fechando.current);
    fechando.current = r;
    try {
      r.stop();
    } catch {
      fechando.current = null;
      return;
    }
    if (fechando.current === r) setTimeout(() => fechando.current === r && ((fechando.current = null), abortar(r)), LARGAR_MS);
  }, []);

  const reancorar = useCallback((novo: string) => {
    if (!rec.current && !fechando.current) return;
    reancorarDitado(ditado.current, novo);
  }, []);

  const ativa = useCallback(() => rec.current !== null, []);

  // Campo desligado (a mensagem está saindo, o terminal assumiu a conversa): a escuta não continua por baixo.
  useEffect(() => {
    if (desligado) cancelar();
  }, [desligado, cancelar]);
  useEffect(() => largar, [largar]);

  // Esc para de ouvir, e só isso: na captura da janela, antes de quem fecharia o painel ou o formulário.
  const ouvindo = desde !== null;
  useEffect(() => {
    if (!ouvindo) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      parar();
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [ouvindo, parar]);

  return { disponivel: Construtor !== null, desligado, ouvindo, falando, desde, ativa, comecar, parar, cancelar, reancorar };
}

/** O cronômetro do botão: anda sozinho, sem refazer quem está em volta. */
function Cronometro({ desde }: { desde: number }) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="falar-tempo" aria-hidden="true">
      {tempoDeFala(agora - desde)}
    </span>
  );
}

/** O botão do microfone. Parado é um ícone; ouvindo, um comprimido vermelho com as barras e o cronômetro. */
export function BotaoFalar({ fala }: { fala: Fala }) {
  /** O aperto em andamento (ponteiro ou tecla): se foi ele que começou a ouvir, e quando. */
  const aperto = useRef<{ comecou: boolean; em: number } | null>(null);
  const soltouEm = useRef(Number.NEGATIVE_INFINITY);

  if (!fala.disponivel) {
    return (
      <button type="button" className="ib sm falar" disabled aria-label="Falar (este navegador não transcreve a fala)" title="Este navegador não transcreve a fala. No Safari e no Chrome a transcrição é do próprio navegador.">
        <Ic n="microfone" t={15} />
      </button>
    );
  }

  const apertar = () => {
    if (aperto.current) return;
    if (fala.ativa()) aperto.current = { comecou: false, em: Date.now() };
    else if (fala.comecar()) aperto.current = { comecou: true, em: Date.now() };
  };
  const soltar = () => {
    const a = aperto.current;
    if (!a) return;
    aperto.current = null;
    soltouEm.current = Date.now();
    if (pararAoSoltar(a, soltouEm.current)) fala.parar();
  };

  return (
    <button
      type="button"
      className={['ib sm falar', fala.ouvindo && 'ouvindo', fala.falando && 'falando'].filter(Boolean).join(' ')}
      disabled={fala.desligado}
      aria-pressed={fala.ouvindo}
      aria-label={fala.ouvindo ? 'Ouvindo: clique para parar' : 'Falar: clique para começar e clique de novo para parar'}
      title={fala.ouvindo ? 'Ouvindo: clique (ou Esc) para parar. O texto fica no campo para você conferir antes de enviar.' : 'Clique para falar e clique de novo para parar (ou segure enquanto fala). O texto aparece no campo, editável, antes de enviar.'}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        apertar();
      }}
      onPointerUp={soltar}
      onPointerCancel={soltar}
      onLostPointerCapture={soltar}
      onKeyDown={(e) => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault();
        if (!e.repeat) apertar();
      }}
      onKeyUp={(e) => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault();
        soltar();
      }}
      onBlur={soltar}
      onClick={() => {
        // O clique que vem depois do aperto já foi tratado. Sobra o clique sem aperto: o leitor de tela e o `click()`.
        if (aperto.current || Date.now() - soltouEm.current < 500) return;
        if (fala.ativa()) fala.parar();
        else fala.comecar();
      }}
    >
      <Ic n="microfone" t={15} />
      {fala.ouvindo && fala.desde !== null && (
        <>
          <span className="falar-nivel" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
          <Cronometro desde={fala.desde} />
        </>
      )}
    </button>
  );
}

/** A linha curta abaixo do campo enquanto ouve. */
export function DicaDaFala({ fala }: { fala: Fala }) {
  if (!fala.ouvindo) return null;
  return (
    <p className="falar-dica" role="status">
      Ouvindo… clique no microfone (ou Esc) para parar.
    </p>
  );
}

/** O botão sozinho, para o campo que não mostra a dica (a pergunta ao lado). */
export function Falar(props: Opcoes) {
  return <BotaoFalar fala={useFala(props)} />;
}
