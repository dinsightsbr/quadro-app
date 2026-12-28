// @vitest-environment jsdom
// A conta API na tela: o gasto do mês no lugar dos medidores, a seção da tela Contas (conectar, o campo de senha que
// esvazia, o teto, apagar a chave) e a lista à parte em "Trocar de conta". DOM simulado e API de mentira; a chave é um
// texto sintético.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { situacaoDoGasto, type ContaApiDaTela, type ContasApi as Leitura } from '../../compartilhado/contaApi.ts';
import type { AssuntoDetalhe, ContaComUso } from '../../compartilhado/tipos.ts';
import { ContasApi } from './contas/ContasApi.tsx';
import { ContaUso, Medidores } from './painel/Painel.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CHAVE = 'sk-ant-api03-CHAVE-DE-TESTE-nao-e-de-verdade-0123456789';
const gasto = (gastoUsd: number, o: { tetoUsd?: number; chave?: boolean; falha?: string | null } = {}) =>
  situacaoDoGasto({ nome: 'API pessoal', mes: '2026-12', gastoUsd, semCusto: 0, tetoUsd: o.tetoUsd ?? 50, chave: o.chave ?? true, falha: o.falha ?? null });
const contaApi = (gastoUsd: number, o: Parameters<typeof gasto>[1] = {}): ContaComUso => ({ id: 'api-1a2b3c4d', nome: 'API pessoal', sigla: 'Pe', cor: 'api', pasta: '/dados/contas-api/api-1a2b3c4d', app: false, api: true, uso: null, gasto: gasto(gastoUsd, o) });
const assinatura = (id: string, nome: string, h5: number): ContaComUso => ({ id, nome, sigla: nome.slice(0, 2), cor: 'azul', pasta: `/c/${id}`, app: false, uso: { h5, semana: 30, outras: [], lidoEm: new Date().toISOString(), h5ZeraEm: null, semanaZeraEm: null } as unknown as ContaComUso['uso'] });
const daTela = (c: ContaComUso, extra: Partial<ContaApiDaTela> = {}): ContaApiDaTela => ({ id: c.id, nome: c.nome, sigla: c.sigla, cor: c.cor, criadaEm: '2026-12-07T12:00:00.000Z', gasto: c.gasto!, motivoDaChave: null, arquivoDaChave: `/tokens/${c.id}.chave`, conversas: 0, ...extra });

let leitura: Leitura;
let chamadas: { url: string; metodo: string; corpo: unknown }[];
let resposta: { status: number; corpo: unknown };
beforeEach(() => {
  chamadas = [];
  leitura = { disponivel: true, motivo: null, simular: false, tetoPadraoUsd: 50, maximo: 8, contas: [daTela(contaApi(41.2))] };
  resposta = { status: 200, corpo: { ok: true, simulado: false, mensagem: 'Conta API API do time conectada, com teto de US$ 20,00 por mês.', passos: [] } };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? 'GET';
    chamadas.push({ url, metodo, corpo: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.includes('/contas/ritmo')) return new Response(JSON.stringify({ erro: 'sem ritmo' }), { status: 404, headers: { 'content-type': 'application/json' } });
    const corpo = metodo === 'GET' && url.endsWith('/api/contas-api') ? leitura : resposta.corpo;
    return new Response(JSON.stringify(corpo), { status: metodo === 'GET' ? 200 : resposta.status, headers: { 'content-type': 'application/json' } });
  });
});
const montadas: (() => void)[] = [];
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

async function montar(el: ReactElement): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  await act(async () => {});
  return div;
}
const escrever = async (campo: Element, valor: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(campo, valor);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const clicar = async (alvo: Element | null | undefined) => {
  if (!alvo) throw new Error('não achei o que clicar');
  await act(async () => (alvo as HTMLElement).click());
  await act(async () => {});
};
const botao = (em: Element, texto: string) => [...em.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto);
const posts = () => chamadas.filter((c) => c.metodo === 'POST');

test('no lugar dos medidores de 5 h e da semana, a conta API mostra o gasto do mês, o teto e a situação', async () => {
  const ok = await montar(<Medidores c={contaApi(12.34)} />);
  expect(ok.textContent).toContain('paga por uso (API)');
  expect(ok.textContent).toContain('US$ 12,34 de US$ 50,00 em dezembro');
  expect(ok.textContent).not.toContain('5 h');
  expect(ok.querySelector('.pill')).toBeNull();
  expect((await montar(<Medidores c={contaApi(42)} />)).querySelector('.pill.aviso')?.textContent).toBe('84% do teto');
  expect((await montar(<Medidores c={contaApi(50)} />)).querySelector('.pill.ruim')?.textContent).toBe('no teto');
  expect((await montar(<Medidores c={contaApi(0, { chave: false })} />)).querySelector('.pill.ruim')?.textContent).toBe('sem chave');
  const naoSei = await montar(<Medidores c={contaApi(0, { falha: 'as medidas não se leram' })} />);
  expect(naoSei.textContent).toContain('gasto de dezembro não lido');
  // E a conta de assinatura continua com os medidores dela.
  expect((await montar(<Medidores c={assinatura('A1', 'Trabalho', 40)} />)).textContent).toContain('5 h');
});

test('tela Contas: a conta com o gasto, a chave só como "configurada", e nenhuma chave na página', async () => {
  const tela = await montar(<ContasApi visivel />);
  const linha = tela.querySelector('li[data-conta-api]')!;
  expect(linha.getAttribute('data-estado')).toBe('aviso');
  expect(linha.textContent).toContain('US$ 41,20 de US$ 50,00 em dezembro');
  expect(linha.querySelector('.cnt-api-chave')?.textContent).toBe('Chave configurada');
  expect(tela.innerHTML).not.toContain('sk-ant');
  expect(botao(tela, 'Conectar conta API')?.disabled).toBe(false);
});

test('conectar: o campo da chave é de senha, o pedido leva nome, teto e chave, e o campo esvazia antes de a resposta chegar', async () => {
  const tela = await montar(<ContasApi visivel />);
  await clicar(botao(tela, 'Conectar conta API'));
  const form = tela.querySelector('.cnt-api-form')!;
  const chave = form.querySelector<HTMLInputElement>('#api-chave')!;
  expect(chave.type).toBe('password');
  expect(chave.autocomplete).toBe('off');
  expect(botao(form, 'Conectar')?.disabled).toBe(true);
  await escrever(form.querySelector('#api-nome')!, 'API do time');
  await escrever(form.querySelector('#api-teto')!, '20');
  // Um token de assinatura não é chave da API: a tela diz, e não envia.
  await escrever(chave, 'sk-ant-oat01-token-de-assinatura-0123456789');
  expect(form.textContent).toContain('token de assinatura');
  expect(botao(form, 'Conectar')?.disabled).toBe(true);
  await escrever(chave, CHAVE);
  expect(botao(form, 'Conectar')?.disabled).toBe(false);
  await clicar(botao(form, 'Conectar'));
  expect(posts()).toEqual([{ url: '/api/contas-api', metodo: 'POST', corpo: { nome: 'API do time', tetoUsd: 20, chave: CHAVE } }]);
  // Conectou: o formulário fecha, o recado é o do servidor e a chave não está em lugar nenhum da página.
  expect(tela.querySelector('.cnt-api-form')).toBeNull();
  expect(tela.querySelector('[data-recado-api]')?.textContent).toContain('conectada');
  expect(tela.innerHTML).not.toContain('CHAVE-DE-TESTE');
  expect([...tela.querySelectorAll('input')].map((i) => i.value).join(' ')).not.toContain('sk-ant');
});

test('conectar que o servidor recusa: o erro aparece, o formulário fica e a chave já saiu do campo', async () => {
  resposta = { status: 400, corpo: { erro: 'já há uma conta API chamada API pessoal' } };
  const tela = await montar(<ContasApi visivel />);
  await clicar(botao(tela, 'Conectar conta API'));
  const form = tela.querySelector('.cnt-api-form')!;
  await escrever(form.querySelector('#api-nome')!, 'API pessoal');
  await escrever(form.querySelector('#api-chave')!, CHAVE);
  await clicar(botao(form, 'Conectar'));
  expect(tela.querySelector('[data-recado-api]')?.textContent).toContain('já há uma conta API');
  expect(tela.querySelector('.cnt-api-form')).not.toBeNull();
  expect(tela.querySelector<HTMLInputElement>('#api-chave')!.value).toBe('');
});

test('o teto: só salva valor válido e diferente; apagar a chave e remover pedem confirmação', async () => {
  const tela = await montar(<ContasApi visivel />);
  const linha = tela.querySelector('li[data-conta-api]')!;
  const teto = linha.querySelector('[data-teto-api]')!;
  expect(botao(linha, 'Salvar teto')?.disabled).toBe(true);
  await escrever(teto, 'muito');
  expect(botao(linha, 'Salvar teto')?.disabled).toBe(true);
  expect(linha.textContent).toContain('de 1 a 10.000');
  await escrever(teto, '80,50');
  await clicar(botao(linha, 'Salvar teto'));
  expect(posts().at(-1)).toEqual({ url: '/api/contas-api/api-1a2b3c4d', metodo: 'POST', corpo: { tetoUsd: 80.5 } });
  // Apagar a chave: o primeiro clique só abre a confirmação.
  const antes = posts().length;
  await clicar(botao(linha, 'Apagar a chave'));
  expect(posts()).toHaveLength(antes);
  const conf = linha.querySelector('.cnt-api-conf')!;
  expect(conf.textContent).toContain('As sessões do Quadro abertas nela são encerradas');
  await clicar(botao(conf, 'Apagar a chave'));
  expect(posts().at(-1)?.url).toBe('/api/contas-api/api-1a2b3c4d/chave/apagar');
  await clicar(botao(linha, 'Remover'));
  await clicar(botao(linha.querySelector('.cnt-api-conf')!, 'Remover'));
  expect(posts().at(-1)?.url).toBe('/api/contas-api/api-1a2b3c4d/remover');
});

test('conta com conversas não se remove; sem pasta de chaves não se conecta; servidor de antes não mostra a seção', async () => {
  leitura = { ...leitura, contas: [daTela(contaApi(1), { conversas: 3 })] };
  const tela = await montar(<ContasApi visivel />);
  expect(botao(tela, 'Remover')?.disabled).toBe(true);
  expect(botao(tela, 'Remover')?.title).toContain('3 conversas');
  leitura = { ...leitura, disponivel: false, motivo: 'A pasta de chaves está desligada nesta máquina.', contas: [] };
  const semPasta = await montar(<ContasApi visivel />);
  expect(botao(semPasta, 'Conectar conta API')?.disabled).toBe(true);
  expect(semPasta.textContent).toContain('A pasta de chaves está desligada');
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ erro: 'não achei' }), { status: 404, headers: { 'content-type': 'application/json' } }));
  expect((await montar(<ContasApi visivel />)).querySelector('[data-contas-api]')).toBeNull();
});

const detalhe = (o: { doQuadro: boolean; contasApi?: ContaComUso[] }): AssuntoDetalhe =>
  ({
    assunto: { id: 'a1', contaId: 'A1', estado: 'aguardando', aprovacoes: 0, origem: 'sdk', quadro: o.doQuadro },
    conta: assinatura('A1', 'Trabalho', 40),
    outrasContas: [assinatura('B2', 'Pessoal', 12)],
    ...(o.contasApi ? { contasApi: o.contasApi } : {}),
    sessao: o.doQuadro ? { viva: false } : null,
    acoes: { emUso: false, podeRetomar: true },
  }) as unknown as AssuntoDetalhe;

test('"Trocar de conta": a conta API vem à parte, depois das de assinatura, e a confirmação diz que paga por uso', async () => {
  const aoContinuar = vi.fn(async () => {});
  const painel = await montar(<ContaUso d={detalhe({ doQuadro: true, contasApi: [contaApi(12.34)] })} simular={false} maquina={null} semTerminal={false} aoContinuar={aoContinuar} />);
  await clicar(botao(painel, 'Trocar de conta'));
  const opcoes = [...painel.querySelectorAll('.acclist .accopt')];
  expect(opcoes.map((b) => b.classList.contains('api'))).toEqual([false, true]);
  const api = painel.querySelector('.accapi')!;
  expect(api.textContent).toContain('paga por uso (API)');
  expect(api.querySelector('.accopt')?.textContent).not.toMatch(/sugerida|mais folga/);
  await clicar(api.querySelector('.accopt'));
  expect(painel.querySelector('.accconf')?.textContent).toContain('o gasto sai da chave da API, até o teto do mês');
  await clicar(botao(painel.querySelector('.accconf')!, 'Trocar'));
  expect(aoContinuar).toHaveBeenCalledWith('api-1a2b3c4d');
});

test('conta API no teto ou sem chave fica desligada na lista, com o motivo; sessão de fora e assunto de outra máquina não a oferecem', async () => {
  const noTeto = await montar(<ContaUso d={detalhe({ doQuadro: true, contasApi: [contaApi(50)] })} simular={false} maquina={null} semTerminal={false} aoContinuar={async () => {}} />);
  await clicar(botao(noTeto, 'Trocar de conta'));
  const opcao = noTeto.querySelector<HTMLButtonElement>('.accapi .accopt')!;
  expect(opcao.disabled).toBe(true);
  expect(opcao.title).toContain('chegou ao teto de dezembro');
  // Conversa aberta por fora ("Continuar em outra conta" abre um terminal): sem conta API.
  const deFora = await montar(<ContaUso d={detalhe({ doQuadro: false, contasApi: [contaApi(1)] })} simular={false} maquina={null} semTerminal={false} aoContinuar={async () => {}} />);
  await clicar(botao(deFora, 'Continuar em outra conta'));
  expect(deFora.querySelector('.accapi')).toBeNull();
  // Assunto de outra máquina: a chave não viaja.
  const deOutra = await montar(<ContaUso d={detalhe({ doQuadro: true, contasApi: [contaApi(1)] })} simular={false} maquina="Servidor" semTerminal={false} aoContinuar={async () => {}} />);
  await clicar(botao(deOutra, 'Trocar de conta'));
  expect(deOutra.querySelector('.accapi')).toBeNull();
  expect(deOutra.querySelectorAll('.acclist .accopt')).toHaveLength(1);
});
