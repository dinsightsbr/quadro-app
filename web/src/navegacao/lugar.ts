// Onde a pessoa está, guardado no endereço (`#/agora/espera`…): voltar e avançar do navegador andam entre as telas. A
// vista de Assuntos fica lembrada no navegador (`quadro-vista-assuntos`), e a barra lateral também: fixada aberta pelo
// alfinete (`quadro-barra-fixa`) ou escondida inteira (`quadro-barra-escondida`).

import { useCallback, useEffect, useState } from 'react';
import { hashDe, INICIO, lerHash, mesmoLugar, type Lugar, type VistaAssuntos } from './rotas.ts';

export const CHAVE_VISTA = 'quadro-vista-assuntos';
export const CHAVE_BARRA_FIXA = 'quadro-barra-fixa';
export const CHAVE_BARRA_ESCONDIDA = 'quadro-barra-escondida';

export function vistaGuardada(): VistaAssuntos {
  try {
    const v = localStorage.getItem(CHAVE_VISTA);
    if (v === 'mapa' || v === 'lista') return v;
  } catch {
    // sem armazenamento: o Mapa
  }
  return 'mapa';
}

function guardarVista(v: VistaAssuntos): void {
  try {
    localStorage.setItem(CHAVE_VISTA, v);
  } catch {
    // sem armazenamento: só não lembra
  }
}

/** O lugar completo: Assuntos sem vista abre na lembrada. */
export const completar = (l: Lugar): Lugar => (l.tela === 'assuntos' && !l.vista ? { ...l, vista: vistaGuardada() } : l);

/** O lugar do endereço de agora (o início quando o endereço não é de tela nenhuma). */
export const lugarDoEndereco = (): Lugar => completar(lerHash(location.hash) ?? INICIO);

/**
 * O lugar à vista e o `ir`. Ir a um lugar grava o endereço (uma entrada no histórico do navegador); voltar e avançar
 * trocam o lugar pelo `hashchange`. Cada `ir` é um objeto novo, mesmo para o mesmo lugar: a parte pedida rola de novo.
 */
export function usarLugar(): [Lugar, (l: Lugar) => void] {
  const [lugar, setLugar] = useState<Lugar>(lugarDoEndereco);
  useEffect(() => {
    const ouvir = () => {
      const novo = lugarDoEndereco();
      setLugar((atual) => (mesmoLugar(atual, novo) && !novo.parte ? atual : novo));
    };
    window.addEventListener('hashchange', ouvir);
    window.addEventListener('popstate', ouvir);
    return () => {
      window.removeEventListener('hashchange', ouvir);
      window.removeEventListener('popstate', ouvir);
    };
  }, []);
  const ir = useCallback((l: Lugar) => {
    const c = completar(l);
    if (c.tela === 'assuntos' && c.vista) guardarVista(c.vista);
    setLugar({ ...c });
    const h = hashDe(c);
    if (location.hash !== h) location.hash = h;
  }, []);
  return [lugar, ir];
}

function marcaGuardada(chave: string): boolean {
  try {
    return localStorage.getItem(chave) === '1';
  } catch {
    return false;
  }
}

function guardarMarca(chave: string, ligada: boolean): void {
  try {
    if (ligada) localStorage.setItem(chave, '1');
    else localStorage.removeItem(chave);
  } catch {
    // sem armazenamento: só não lembra
  }
}

/** A barra lateral fixada aberta pelo alfinete (a escolha guardada). Sem escolha, ela fica recolhida no trilho. */
export const barraFixaGuardada = (): boolean => marcaGuardada(CHAVE_BARRA_FIXA);
export const guardarBarraFixa = (fixa: boolean): void => guardarMarca(CHAVE_BARRA_FIXA, fixa);

/** A barra lateral escondida inteira (⌘\ no Mac, Ctrl+\ no resto), também guardada. */
export const barraEscondidaGuardada = (): boolean => marcaGuardada(CHAVE_BARRA_ESCONDIDA);
export const guardarBarraEscondida = (escondida: boolean): void => guardarMarca(CHAVE_BARRA_ESCONDIDA, escondida);

/** A janela é mais estreita que a largura dada (abaixo de 1280 px o alfinete não vale: a barra fica no trilho). */
export function usarJanelaEstreita(px: number): boolean {
  const consulta = `(max-width: ${px - 1}px)`;
  const [estreita, setEstreita] = useState(() => typeof matchMedia === 'function' && matchMedia(consulta).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const m = matchMedia(consulta);
    const ouvir = () => setEstreita(m.matches);
    ouvir();
    m.addEventListener?.('change', ouvir);
    return () => m.removeEventListener?.('change', ouvir);
  }, [consulta]);
  return estreita;
}
