// O botão "Avisos" de Espera você: liga e desliga o aviso do navegador nesta aba. Ligar pede a
// permissão ao navegador na primeira vez; a escolha fica guardada no navegador (`quadro-avisos`).

import { useState } from 'react';
import { Ic } from '../comum/icones.tsx';
import { apiDoNavegador, CHAVE_AVISOS } from './avisos.ts';

export const avisosLigados = (): boolean => {
  try {
    return localStorage.getItem(CHAVE_AVISOS) === '1';
  } catch {
    return false;
  }
};

export function BotaoAvisos({ avisar }: { avisar: (texto: string, erro?: boolean) => void }) {
  const api = apiDoNavegador();
  const [ligado, setLigado] = useState(() => avisosLigados() && api?.permissao() === 'granted');
  const gravar = (v: boolean) => {
    localStorage.setItem(CHAVE_AVISOS, v ? '1' : '0');
    setLigado(v);
  };
  const clicar = async () => {
    if (!api) return avisar('Este navegador não mostra avisos (sem a Notification API).', true);
    if (ligado) {
      gravar(false);
      return avisar('Avisos desligados nesta aba.');
    }
    const permissao = api.permissao() === 'default' ? await api.pedir().catch(() => 'denied' as const) : api.permissao();
    if (permissao !== 'granted') return avisar('O navegador não deixou mostrar avisos: libere as notificações deste endereço nas configurações do site.', true);
    gravar(true);
    avisar('Avisos ligados: com a aba fora de vista, o Quadro avisa quando um assunto espera você.');
  };
  const dica = !api ? 'Este navegador não mostra avisos' : ligado ? 'Avisos ligados: clique para desligar' : 'Avisar quando algo precisar de você (com a aba fora de vista)';
  return (
    <button className={ligado ? 'btn sm avisos on' : 'btn sm avisos'} aria-pressed={ligado} title={dica} onClick={() => void clicar()}>
      <Ic n="alerta" t={13} />
      Avisos
      {ligado && <i className="pt" role="img" aria-label="ligados" />}
    </button>
  );
}
