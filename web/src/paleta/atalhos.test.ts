// @vitest-environment jsdom
// Os atalhos globais, sem React: Cmd+K (Mac) ou Ctrl+K (o resto) abre a paleta, G seguido de uma letra vai a uma aba,
// ? mostra a ajuda; nada dispara com o foco num campo de texto, e a letra depois do G não chega aos atalhos das abas.

import { afterEach, expect, test, vi } from 'vitest';
import { ABAS, ATALHOS_DA_ABA, ATALHOS_GLOBAIS, criarAtalhos, ehCampoDeTexto, lugarDoTab, type Aba } from './atalhos.ts';

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

function montar(mac = false) {
  const idas: Aba[] = [];
  const contagem = { paleta: 0, ajuda: 0 };
  const pendentes: boolean[] = [];
  const t = criarAtalhos({ mac, irPara: (a) => idas.push(a), abrirPaleta: () => void (contagem.paleta += 1), ajuda: () => void (contagem.ajuda += 1), aoMudarPendente: (p) => pendentes.push(p) });
  window.addEventListener('keydown', t.tecla, true);
  // Um atalho de aba qualquer, ouvindo depois, na fase de bolha.
  const daAba: string[] = [];
  const ouvirAba = (e: KeyboardEvent) => daAba.push(e.key);
  window.addEventListener('keydown', ouvirAba);
  const parar = () => {
    window.removeEventListener('keydown', t.tecla, true);
    window.removeEventListener('keydown', ouvirAba);
    t.parar();
  };
  return { idas, contagem, pendentes, daAba, parar, t };
}

const teclar = (alvo: EventTarget, key: string, mais: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mais });
  alvo.dispatchEvent(e);
  return e;
};

test('as letras do G são únicas, uma por tela', () => {
  expect(ABAS.map((a) => [a.id, a.letra])).toEqual([
    ['espera', 'e'],
    ['quadro', 'q'],
    ['lista', 'l'],
    ['issues', 'i'],
    ['maquinas', 's'],
    ['contas', 'o'],
    ['custos', 'u'],
  ]);
  // A ajuda conhece os atalhos de cada aba que tem atalho próprio.
  expect(ATALHOS_DA_ABA.quadro?.map((x) => x.teclas)).toContain('/');
  // E os globais novos: o Tab (o outro assunto mais recente) e o Cmd+\ (a barra lateral).
  expect(ATALHOS_GLOBAIS.map((x) => x.teclas)).toEqual(['⌘K / Ctrl+K', 'G e a letra', 'Tab', '⌘\\ / Ctrl+\\', '?', 'Esc']);
});

test('G e uma letra vão à aba; a letra não chega ao atalho da aba; outra tecla desfaz o G', () => {
  const m = montar();
  const g = teclar(document.body, 'g');
  expect(g.defaultPrevented).toBe(true);
  expect(m.pendentes.at(-1)).toBe(true);
  const n = teclar(document.body, 'l');
  expect(n.defaultPrevented).toBe(true);
  expect(m.idas).toEqual(['lista']);
  expect(m.daAba).toEqual([]);
  expect(m.pendentes.at(-1)).toBe(false);
  teclar(document.body, 'G');
  teclar(document.body, 'i');
  expect(m.idas).toEqual(['lista', 'issues']);
  // G e uma tecla que não é de aba: o G se desfaz e a tecla segue para a aba.
  teclar(document.body, 'g');
  teclar(document.body, 'z');
  expect(m.idas).toEqual(['lista', 'issues']);
  expect(m.daAba).toEqual(['z']);
  // Sem G antes, a letra é da aba.
  teclar(document.body, 'n');
  expect(m.daAba).toEqual(['z', 'n']);
  m.parar();
});

test('o G expira sozinho', () => {
  vi.useFakeTimers();
  const m = montar();
  teclar(document.body, 'g');
  vi.advanceTimersByTime(2000);
  expect(m.pendentes.at(-1)).toBe(false);
  teclar(document.body, 'm');
  expect(m.idas).toEqual([]);
  expect(m.daAba).toEqual(['m']);
  m.parar();
});

test('? abre a ajuda; Ctrl+K (fora do Mac) e Cmd+K (no Mac) abrem a paleta', () => {
  const m = montar();
  teclar(document.body, '?', { shiftKey: true });
  expect(m.contagem.ajuda).toBe(1);
  expect(m.daAba).toEqual([]);
  expect(teclar(document.body, 'k', { ctrlKey: true }).defaultPrevented).toBe(true);
  expect(m.contagem.paleta).toBe(1);
  // Fora do Mac, Cmd (a tecla Windows) + K não é da paleta.
  teclar(document.body, 'k', { metaKey: true });
  expect(m.contagem.paleta).toBe(1);
  m.parar();

  const mac = montar(true);
  teclar(document.body, 'k', { metaKey: true });
  expect(mac.contagem.paleta).toBe(1);
  // No Mac, Ctrl+K é "apagar até o fim da linha" nos campos: fica com eles.
  teclar(document.body, 'k', { ctrlKey: true });
  expect(mac.contagem.paleta).toBe(1);
  mac.parar();
});

test('nada dispara com o foco num campo de texto (nem no terminal); a paleta abre do campo, mas não do terminal', () => {
  const m = montar();
  document.body.innerHTML = '<input id="i"><textarea id="t"></textarea><select id="s"></select><div id="e" contenteditable="true"></div><div class="xterm"><textarea id="x"></textarea></div>';
  for (const id of ['i', 't', 's', 'e', 'x']) {
    const el = document.getElementById(id)!;
    expect(ehCampoDeTexto(el)).toBe(true);
    teclar(el, 'g');
    teclar(el, 'm');
    teclar(el, '?', { shiftKey: true });
  }
  expect(m.idas).toEqual([]);
  expect(m.contagem.ajuda).toBe(0);
  teclar(document.getElementById('i')!, 'k', { ctrlKey: true });
  expect(m.contagem.paleta).toBe(1);
  teclar(document.getElementById('x')!, 'k', { ctrlKey: true });
  expect(m.contagem.paleta).toBe(1);
  expect(ehCampoDeTexto(document.body)).toBe(false);
  m.parar();
});

// ---------- Cmd+\ (Ctrl+\ fora do Mac): esconder a barra lateral ----------

test('Ctrl+\\ (fora do Mac) e Cmd+\\ (no Mac) escondem a barra lateral, também de um campo de texto, menos do terminal', () => {
  let vezes = 0;
  const liga = (mac: boolean) => {
    const t = criarAtalhos({ mac, irPara: () => {}, abrirPaleta: () => {}, ajuda: () => {}, alternarBarra: () => void (vezes += 1) });
    window.addEventListener('keydown', t.tecla, true);
    return () => window.removeEventListener('keydown', t.tecla, true);
  };
  document.body.innerHTML = '<input id="i"><div class="xterm"><textarea id="x"></textarea></div>';
  let desliga = liga(false);
  expect(teclar(document.body, '\\', { ctrlKey: true }).defaultPrevented).toBe(true);
  expect(vezes).toBe(1);
  teclar(document.getElementById('i')!, '\\', { ctrlKey: true });
  expect(vezes).toBe(2);
  // No terminal do cartão, Ctrl+\ é do shell (SIGQUIT).
  expect(teclar(document.getElementById('x')!, '\\', { ctrlKey: true }).defaultPrevented).toBe(false);
  // Sem o Ctrl, com Shift ou Alt, ou com a tecla Windows, a barra não mexe.
  teclar(document.body, '\\');
  teclar(document.body, '\\', { ctrlKey: true, shiftKey: true });
  teclar(document.body, '\\', { ctrlKey: true, altKey: true });
  teclar(document.body, '\\', { metaKey: true });
  expect(vezes).toBe(2);
  desliga();

  desliga = liga(true);
  teclar(document.body, '\\', { metaKey: true });
  expect(vezes).toBe(3);
  teclar(document.body, '\\', { ctrlKey: true });
  expect(vezes).toBe(3);
  desliga();
});

// ---------- o Tab: ir para o outro assunto mais recente ----------

const PAINEL = '<aside class="panel" tabindex="-1" id="painel"><button id="fechar">Fechar</button><div class="comp"><textarea id="msg" aria-label="Mensagem para a sessão"></textarea><button id="enviar">Enviar</button></div></aside>';

function montarTab(ha = true) {
  let trocas = 0;
  const t = criarAtalhos({ mac: false, irPara: () => {}, abrirPaleta: () => {}, ajuda: () => {}, outroAssunto: () => (ha ? ((trocas += 1), true) : false) });
  window.addEventListener('keydown', t.tecla, true);
  return { trocas: () => trocas, clicar: t.ponteiro, parar: () => window.removeEventListener('keydown', t.tecla, true) };
}

test('onde o Tab troca de assunto: fora dos controles e no campo de mensagem (com ou sem texto); nunca em diálogo, formulário, menu, terminal ou outro controle', () => {
  document.body.innerHTML = `${PAINEL}
    <button id="solto">Um botão</button><input id="busca"><a href="#" id="link">link</a>
    <div role="dialog"><button id="d">ok</button><textarea id="dmsg" aria-label="Mensagem para a sessão"></textarea></div>
    <form><input id="f"></form>
    <div role="menu"><button role="menuitem" id="m">item</button></div>
    <div class="xterm"><textarea id="x"></textarea></div>
    <textarea id="fora" aria-label="Mensagem para a sessão"></textarea>`;
  const el = (id: string) => document.getElementById(id)!;
  expect(lugarDoTab(document.body)).toBe('fora');
  expect(lugarDoTab(document.documentElement)).toBe('fora');
  // A raiz do painel do assunto: é onde o foco fica depois de um clique na conversa.
  expect(lugarDoTab(el('painel'))).toBe('fora');
  expect(lugarDoTab(el('msg'))).toBe('campo');
  for (const id of ['fechar', 'enviar', 'solto', 'busca', 'link', 'd', 'dmsg', 'f', 'm', 'x', 'fora']) expect(lugarDoTab(el(id)), id).toBeNull();
  // Com texto no campo o Tab também troca: o rascunho de cada assunto fica guardado e volta com ele.
  (el('msg') as HTMLTextAreaElement).value = 'um rascunho';
  expect(lugarDoTab(el('msg'))).toBe('campo');
  // Com um diálogo modal aberto, o Tab é dele, esteja o foco onde estiver.
  document.body.insertAdjacentHTML('beforeend', '<div role="dialog" aria-modal="true" id="modal"></div>');
  expect(lugarDoTab(document.body)).toBeNull();
  expect(lugarDoTab(null)).toBeNull();
});

test('o Tab troca de assunto e não anda o foco; o Shift+Tab e o Tab com Cmd, Ctrl ou Alt nunca são tomados', () => {
  document.body.innerHTML = PAINEL;
  const m = montarTab();
  const msg = document.getElementById('msg')!;
  expect(teclar(document.body, 'Tab').defaultPrevented).toBe(true);
  expect(m.trocas()).toBe(1);
  // Chegou no campo de mensagem do outro assunto: o Tab de novo volta (sem andar o foco).
  expect(teclar(msg, 'Tab').defaultPrevented).toBe(true);
  expect(m.trocas()).toBe(2);
  for (const mais of [{ shiftKey: true }, { metaKey: true }, { ctrlKey: true }, { altKey: true }]) expect(teclar(msg, 'Tab', mais).defaultPrevented, JSON.stringify(mais)).toBe(false);
  expect(m.trocas()).toBe(2);
  // Num controle qualquer, o Tab anda o foco.
  expect(teclar(document.getElementById('fechar')!, 'Tab').defaultPrevented).toBe(false);
  expect(m.trocas()).toBe(2);
  m.parar();
});

test('sem outro assunto para onde ir, o Tab anda o foco como sempre', () => {
  document.body.innerHTML = PAINEL;
  const m = montarTab(false);
  expect(teclar(document.body, 'Tab').defaultPrevented).toBe(false);
  expect(teclar(document.getElementById('msg')!, 'Tab').defaultPrevented).toBe(false);
  m.parar();
});

test('quem está andando pelos controles com o teclado continua andando: o Tab só troca depois de um clique ou de digitar', () => {
  document.body.innerHTML = PAINEL;
  const m = montarTab();
  const [painel, fechar, msg] = ['painel', 'fechar', 'msg'].map((id) => document.getElementById(id)!) as [HTMLElement, HTMLElement, HTMLElement];
  // Enter num cartão (um controle) abriu o assunto e o foco foi para a raiz do painel: o Tab entra no painel.
  teclar(fechar, 'Enter');
  expect(teclar(painel, 'Tab').defaultPrevented).toBe(false);
  // Andando com o Tab, o campo de mensagem é só mais uma parada: os controles depois dele continuam ao alcance.
  expect(teclar(fechar, 'Tab').defaultPrevented).toBe(false);
  expect(teclar(msg, 'Tab').defaultPrevented).toBe(false);
  expect(teclar(msg, 'Tab', { shiftKey: true }).defaultPrevented).toBe(false);
  expect(teclar(msg, 'Tab').defaultPrevented).toBe(false);
  expect(m.trocas()).toBe(0);
  // Um clique: a pessoa não está mais andando pelo teclado, e o Tab troca.
  m.clicar();
  expect(teclar(painel, 'Tab').defaultPrevented).toBe(true);
  expect(m.trocas()).toBe(1);
  // Shift+Tab (andando para trás) e, no campo, digitar e mandar com Enter: o Tab volta a trocar.
  teclar(msg, 'Tab', { shiftKey: true });
  expect(teclar(msg, 'Tab').defaultPrevented).toBe(false);
  teclar(msg, 'a');
  teclar(msg, 'Enter');
  expect(teclar(msg, 'Tab').defaultPrevented).toBe(true);
  expect(m.trocas()).toBe(2);
  // Trocar de app com Cmd+Tab e voltar não conta como andar pelos controles.
  teclar(msg, 'Tab', { metaKey: true });
  expect(teclar(msg, 'Tab').defaultPrevented).toBe(true);
  expect(m.trocas()).toBe(3);
  m.parar();
});

test('o Tab que troca de assunto desfaz o G pendente e não chega aos atalhos da tela', () => {
  document.body.innerHTML = PAINEL;
  const m = montar();
  teclar(document.body, 'g');
  expect(m.pendentes.at(-1)).toBe(true);
  teclar(document.body, 'Tab');
  expect(m.pendentes.at(-1)).toBe(false);
  m.parar();
});

test('com modificador, e dentro de um diálogo modal, as letras não são atalho', () => {
  const m = montar();
  teclar(document.body, 'g', { ctrlKey: true });
  teclar(document.body, 'm');
  expect(m.idas).toEqual([]);
  document.body.innerHTML = '<div aria-modal="true"><button id="b">ok</button></div>';
  const b = document.getElementById('b')!;
  teclar(b, 'g');
  teclar(b, 'm');
  teclar(b, '?', { shiftKey: true });
  expect(m.idas).toEqual([]);
  expect(m.contagem.ajuda).toBe(0);
  m.parar();
});
