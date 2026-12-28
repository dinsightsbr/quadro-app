// Servidor HTTP do Quadro: API JSON, eventos por SSE e a interface estática. Sem framework.
// Escuta só em 127.0.0.1 e confere Host e Origin, para que um site aberto no navegador não consiga
// disparar ações nem ler dados do servidor local.

import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { ehIdDeAnexo, MAX_ANEXOS_POR_MENSAGEM, MAX_BYTES_DO_ANEXO, tamanhoLegivel } from '../compartilhado/anexos.ts';
import { ehModoDoQuadro } from '../compartilhado/modos.ts';
import { ehEsforco, ESFORCOS_DO_QUADRO } from '../compartilhado/esforcos.ts';
import zlib from 'node:zlib';
import type { Esforco, InicioDoTerminal, ModoPermissao, Quadro } from '../compartilhado/tipos.ts';
import { chaveValida, horaValida } from '../compartilhado/acordar.ts';
import type { AssinaturaDoTerminal, AvisoTerminal } from './terminal/gerente.ts';
import { ErroDoCadastro } from './cadastro/cadastro.ts';
import { corValida, type CorAssunto } from '../compartilhado/cores.ts';
import { ErroApp, type App } from './app.ts';
import { ehNumeroDeTerminal, MAX_TERMINAIS_POR_ASSUNTO } from './terminal/comandos.ts';
import { chaveDeGrupoValida } from './estado.ts';
import type { Config } from './config.ts';
import { comBilhete, tirarBilhete, VALIDADE_DO_BILHETE_MS, type Acesso, type Entrada } from './entrada.ts';
import { MAQUINA_LOCAL } from './maquinas/gerente.ts';
import { rotasDePar } from './maquinas/rotas.ts';
import { versaoDoQuadro } from './versao.ts';
import { CABECALHOS_DA_API, CABECALHOS_DE_SEGURANCA } from './csp.ts';
import { cspDoArtefato } from './abas/arquivo.ts';
import { cabecalhosDoRepasse, destinoPermitido, ehRotaDeBytes } from './repasse.ts';

const CORPO_MAXIMO = 1024 * 1024;
/**
 * Onde o Vite serve a interface no desenvolvimento (`npm run dev:web`). Só vale como Origin em modo
 * simular: o proxy do Vite repassa o Origin de quem pediu, e é o servidor que decide se aceita.
 */
const ORIGENS_DO_VITE = ['http://127.0.0.1:4328', 'http://localhost:4328'];
const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};
/** Em toda resposta, menos nos arquivos da página (`estatico`). */
const SEGURANCA = CABECALHOS_DA_API;

const DESTINO_RECUSADO = 'Este endereço é de dados do Quadro: não abre como página nem como script';

/** Abaixo disto (bytes de JSON) a resposta vai sem compressão: cabe em poucos pacotes e não compensa. */
const MIN_GZIP = 4096;

/** O `Accept-Encoding` aceita gzip? (`gzip;q=0` recusa.) */
export function aceitaGzip(cabecalho: string | string[] | undefined): boolean {
  const texto = Array.isArray(cabecalho) ? cabecalho.join(',') : (cabecalho ?? '');
  for (const parte of texto.toLowerCase().split(',')) {
    const [nome, ...params] = parte.trim().split(';');
    if (nome?.trim() !== 'gzip') continue;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    return !q || Number(q.slice(2)) > 0;
  }
  return false;
}

/** `par`: o pedido veio de outro servidor do Quadro, por `/par/api/*` e com o token do pareamento. */
type Pedido = { partes: string[]; consulta: URLSearchParams; corpo: Record<string, unknown>; par: boolean };

/** `local`: rota só de quem está nesta máquina (parear, pedir código); para outro servidor ela não existe. */
/** `versao`: a rota responde com ETag e, se o pedido traz a mesma versão em If-None-Match, com 304 sem corpo. */
type Rota = { metodo: 'GET' | 'POST'; re: RegExp; tratar: (p: Pedido) => unknown; local?: boolean; versao?: (dados: unknown) => string };

const numeroDeIssue = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0) throw new ErroApp(400, 'o campo "issue" precisa ser o número da issue');
  return v;
};
const texto = (v: unknown, campo: string): string => {
  if (typeof v !== 'string') throw new ErroApp(400, `o campo "${campo}" precisa ser um texto`);
  return v;
};

/** Quem pede, decidido pelo servidor: outra máquina ou o quadro desta. */
const quemPede = (par: boolean): string => (par ? 'outra-maquina' : 'quadro');

const MAX_MENSAGEM = 100_000;

/** Texto que vai para uma sessão: não pode ser vazio nem grande demais. */
const mensagem = (v: unknown, campo: string): string => {
  const t = texto(v, campo);
  if (!t.trim()) throw new ErroApp(400, `o campo "${campo}" está vazio`);
  if (t.length > MAX_MENSAGEM) throw new ErroApp(400, `o campo "${campo}" é grande demais`);
  return t;
};

/** O texto de uma mensagem com anexos: pode ser vazio (só os arquivos), nunca grande demais. */
const textoComAnexos = (v: unknown): string => {
  const t = v === undefined || v === null ? '' : texto(v, 'texto');
  if (t.length > MAX_MENSAGEM) throw new ErroApp(400, 'o campo "texto" é grande demais');
  return t;
};

/** Os ids dos anexos de uma mensagem: até 5, sem repetição. `deFora` (o par): nenhum, o arquivo não viaja. */
const anexosDaMensagem = (v: unknown, deFora: boolean): string[] => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_ANEXOS_POR_MENSAGEM || !v.every(ehIdDeAnexo) || new Set(v).size !== v.length) {
    throw new ErroApp(400, `o campo "anexos" precisa ser uma lista de até ${MAX_ANEXOS_POR_MENSAGEM} ids de anexo, sem repetição`);
  }
  if (v.length && deFora) throw new ErroApp(403, 'Anexos só pelo quadro da máquina do assunto: o arquivo não viaja entre máquinas.');
  return v;
};

/** Só os modos que o Quadro oferece; `bypassPermissions` nunca entra. */
const modo = (v: unknown): ModoPermissao | undefined => {
  if (v === undefined || v === null) return undefined;
  if (!ehModoDoQuadro(v)) throw new ErroApp(400, 'modo de permissão desconhecido');
  return v;
};

/** O esforço de uma sessão: só um dos níveis que o Claude Agent SDK aceita (`compartilhado/esforcos.ts`). */
const esforco = (v: unknown): Esforco => {
  if (!ehEsforco(v)) throw new ErroApp(400, `o campo "esforco" precisa ser um nível de esforço (${ESFORCOS_DO_QUADRO.join(', ')})`);
  return v;
};

/** Cor do assunto: só `null` (sem cor) ou uma cor da paleta. */
const cor = (v: unknown): CorAssunto | null => {
  if (v === null) return null;
  const c = corValida(v);
  if (!c) throw new ErroApp(400, 'cor desconhecida: use uma da paleta ou null');
  return c;
};

/** Chave de um grupo do quadro: a do repositório, como vem em `Assunto.repo.chave`. */
const chaveDoGrupo = (v: unknown): string => {
  if (!chaveDeGrupoValida(v)) throw new ErroApp(400, 'o campo "chave" precisa ser a chave de um grupo do quadro');
  return v;
};

/** O que cabe num pedido de entrada do terminal (uma colagem grande vai em vários). */
const MAX_ENTRADA_TERMINAL = 256 * 1024;
/** Saída do terminal esperando uma tela que não lê: passando disto a ligação cai, e a tela relê o fim guardado ao voltar. */
const MAX_FILA_DO_TERMINAL = 4 * 1024 * 1024;
/** Tudo o que é do terminal do cartão e do de comandos, direto ou pelo repasse a outra máquina. */
const ROTA_DO_TERMINAL = /^\/api(\/m\/[^/]+)?\/assuntos\/[^/]+(\/comandos)?\/terminal(\/|$)/;

/** O erro do serviço de clonar vira o status dele. */
async function doCadastro<T>(fn: () => T | Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ErroDoCadastro) throw new ErroApp(e.status, e.message);
    throw e;
  }
}

/** O número do terminal de comandos do assunto (`t` no corpo ou na consulta): 1 a 4; ausente, undefined. */
const numeroDoTerminal = (v: unknown): number | undefined => {
  if (v === undefined || v === null) return undefined;
  if (!ehNumeroDeTerminal(v)) throw new ErroApp(400, `o campo "t" precisa ser o número do terminal, de 1 a ${MAX_TERMINAIS_POR_ASSUNTO}`);
  return v;
};
const tamanhoDoTerminal = (corpo: Record<string, unknown>): { cols: number; rows: number } => {
  const { cols, rows } = corpo;
  const inteiro = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1000;
  if (!inteiro(cols) || !inteiro(rows)) throw new ErroApp(400, 'os campos "cols" e "rows" precisam ser inteiros de 1 a 1000');
  return { cols, rows };
};

function rotas(app: App): Rota[] {
  const achado = <T>(v: T | null): T => {
    if (v === null) throw new ErroApp(404, 'assunto não encontrado');
    return v;
  };
  const inteiro = (v: string | null): number | undefined => (v !== null && /^\d+$/.test(v) ? Number(v) : undefined);
  const ID = '([A-Za-z0-9-]{1,64})';
  /** O id de uma conta API (`ID_DE_CONTA_API`, em compartilhado/contaApi.ts). */
  const CONTA_API = '(api-[a-z0-9][a-z0-9-]{0,47})';
  return [
    { metodo: 'GET', re: /^\/saude$/, tratar: () => app.saude() },
    // ---------- saber sem abrir ----------
    // A versão do Quadro desta máquina: do quadro daqui e pelo par (a tela Máquinas lê a das outras pelo repasse).
    // `buscar=1` roda antes o `git fetch origin main` (no máximo a cada 5 min).
    { metodo: 'GET', re: /^\/versao$/, tratar: ({ consulta }) => app.versao({ buscar: consulta.get('buscar') === '1' }) },
    // "Atualizar": é rodar código novo nesta máquina. Só do quadro daqui (o ouvinte local) e pelo par (pelo repasse, com o
    // token do pareamento). Do pedido não vem nada: o remoto é o `origin` do checkout, e a branch é a `main`.
    { metodo: 'POST', re: /^\/versao\/atualizar$/, tratar: ({ par }) => app.atualizar(quemPede(par)) },
    // Os avisos: o que passou a precisar da pessoa. O par recebe só os desta máquina (os que vieram de outras voltariam
    // em laço).
    {
      metodo: 'GET',
      re: /^\/avisos$/,
      tratar: ({ consulta, par }) => {
        const desde = consulta.get('desde');
        return app.avisos(desde !== null && /^\d{1,15}$/.test(desde) ? Number(desde) : 0, { soDestaMaquina: par });
      },
    },
    {
      metodo: 'GET',
      re: /^\/quadro$/,
      tratar: ({ consulta, par }) => {
        const padrao = app.filtrosPadrao();
        const dias = consulta.get('dias');
        const filtros = {
          headless: consulta.has('headless') ? consulta.get('headless') === '1' : padrao.headless,
          dias: dias === 'todas' ? null : (inteiro(dias) ?? padrao.dias),
          arquivadas: consulta.has('arquivadas') ? consulta.get('arquivadas') === '1' : (padrao.arquivadas ?? false),
        };
        // Para outro servidor vai só o quadro desta máquina: quem junta as máquinas é quem tem a interface.
        return par ? app.quadro(filtros) : app.quadroComMaquinas(filtros);
      },
      versao: (q) => versaoDoQuadro(q as Quadro),
    },
    { metodo: 'GET', re: /^\/arquivo$/, tratar: () => app.arquivo() },
    { metodo: 'GET', re: /^\/issues$/, tratar: ({ consulta }) => app.issues(consulta.get('atualizar') === '1') },
    // O texto de uma issue, para a tela mostrar o autor e o corpo antes de ele entrar numa sessão ("Novo assunto").
    {
      metodo: 'GET',
      re: /^\/issues\/ler$/,
      tratar: ({ consulta }) => {
        const repo = consulta.get('repo') ?? '';
        const numero = inteiro(consulta.get('numero'));
        if (!/^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(repo) || !numero || !Number.isSafeInteger(numero)) throw new ErroApp(400, 'diga o repositório (dono/nome) e o número da issue');
        return app.lerIssue(repo, numero);
      },
    },
    {
      metodo: 'POST',
      re: /^\/posicoes$/,
      tratar: async ({ corpo }) => {
        const itens = Array.isArray(corpo.itens) ? corpo.itens : null;
        if (!itens || itens.length > 5000) throw new ErroApp(400, 'o campo "itens" precisa ser uma lista');
        const limpos = itens.map((i: { id?: unknown; x?: unknown; y?: unknown }) => {
          if (!i || typeof i.id !== 'string' || typeof i.x !== 'number' || typeof i.y !== 'number' || !Number.isFinite(i.x) || !Number.isFinite(i.y)) {
            throw new ErroApp(400, 'cada item precisa de id, x e y');
          }
          return { id: i.id, x: i.x, y: i.y };
        });
        await app.mover(limpos);
        return { ok: true };
      },
    },
    { metodo: 'POST', re: /^\/posicoes\/limpar$/, tratar: async () => (await app.limparPosicoes(), { ok: true }) },
    {
      metodo: 'GET',
      re: new RegExp(`^/assuntos/${ID}$`),
      tratar: async ({ partes, par }) => {
        const d = achado(await app.detalhe(partes[0]!));
        // As contas API só se escolhem pelo quadro desta máquina: de fora, a opção nem aparece.
        if (par) delete d.contasApi;
        return d;
      },
    },
    {
      metodo: 'GET',
      re: new RegExp(`^/assuntos/${ID}/fio$`),
      tratar: async ({ partes, consulta }) => achado(await app.fio(partes[0]!, { capitulo: inteiro(consulta.get('capitulo')), antes: inteiro(consulta.get('antes')), ...(consulta.get('ancora') === '1' ? { ancora: true } : {}) })),
    },
    // As abas Decisões e Artefatos da conversa: só leitura.
    { metodo: 'GET', re: new RegExp(`^/assuntos/${ID}/abas$`), tratar: async ({ partes }) => achado(await app.abasDaConversa(partes[0]!)) },
    // Os bytes de um artefato, para o visor: conteúdo feito pelo modelo, com a política própria dele (`servidor/abas/
    // arquivo.ts`). Só o quadro desta máquina: para o par a rota não existe.
    {
      metodo: 'GET',
      re: new RegExp(`^/assuntos/${ID}/artefato$`),
      local: true,
      tratar: async ({ partes, consulta }) => {
        const lido = await app.artefato(partes[0]!, texto(consulta.get('c'), 'c'));
        return new Bruto(lido.dados, { 'Content-Type': lido.mime, 'Content-Security-Policy': cspDoArtefato(lido.tipo), 'Cache-Control': 'no-store' });
      },
    },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/objetivo$`),
      tratar: async ({ partes, corpo }) => (await app.fixarObjetivo(partes[0]!, texto(corpo.objetivo, 'objetivo').slice(0, 4000)), { ok: true }),
    },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/titulo$`),
      tratar: async ({ partes, corpo }) => (await app.editarTitulo(partes[0]!, texto(corpo.titulo, 'titulo').slice(0, 300)), { ok: true }),
    },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/pai$`),
      tratar: async ({ partes, corpo }) => (await app.definirPai(partes[0]!, corpo.pai === null ? null : texto(corpo.pai, 'pai')), { ok: true }),
    },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/cor$`), tratar: async ({ partes, corpo }) => (await app.definirCor(partes[0]!, cor(corpo.cor)), { ok: true }) },
    // O campo "Issue" do assunto: `{ issue: "#12" }`, `{ issue: null }` (sem issue) ou `{ automatico: true }`.
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/issue$`),
      tratar: async ({ partes, corpo }) => {
        const valor = corpo.automatico === true ? undefined : corpo.issue === null ? null : texto(corpo.issue, 'issue').slice(0, 300);
        await app.definirIssue(partes[0]!, valor);
        return { ok: true };
      },
    },
    // A cor do grupo é de quem está nesta máquina (é o servidor dela que a guarda): para outro servidor a rota não existe.
    { metodo: 'POST', re: /^\/regioes\/cor$/, local: true, tratar: async ({ corpo }) => (await app.definirCorDoGrupo(chaveDoGrupo(corpo.chave), cor(corpo.cor)), { ok: true }) },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/continuar$`), tratar: ({ partes, corpo }) => app.continuar(partes[0]!, texto(corpo.contaId, 'contaId')) },
    // "Continuar aqui": do pedido não vem nada; a conta e a pasta saem do servidor.
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/assumir$`), tratar: ({ partes }) => app.assumir(partes[0]!) },
    // "Continuar aqui" numa conta que a pessoa escolheu: do pedido só vem a conta, conferida na lista de contas desta
    // máquina. Copia a transcrição entre contas daqui.
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/continuar-aqui$`),
      tratar: ({ partes, corpo }) => {
        const contaId = texto(corpo.contaId, 'contaId');
        if (!/^[A-Za-z0-9._-]{1,80}$/.test(contaId)) throw new ErroApp(400, 'o campo "contaId" precisa ser o id de uma conta');
        return app.continuarAqui(partes[0]!, contaId);
      },
    },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/abrir-terminal$`), tratar: ({ partes }) => app.abrirNoTerminal(partes[0]!) },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/abrir-app$`), tratar: ({ partes }) => app.abrirNoApp(partes[0]!) },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/fechar/simular$`), tratar: ({ partes }) => app.simularFechar(partes[0]!) },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/fechar/confirmar$`),
      tratar: ({ partes, corpo }) => app.confirmarFechar(partes[0]!, texto(corpo.assinatura, 'assinatura')),
    },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/reabrir$`), tratar: async ({ partes }) => (await app.reabrir(partes[0]!), { ok: true }) },
    // As contas API: conectar, mudar o teto, trocar e apagar a chave e remover são só de quem está nesta máquina (`local`:
    // para o par e pelo repasse a rota não existe). A chave vem no corpo, vai para o arquivo da conta e não volta em
    // resposta nenhuma; do corpo só valem os campos abaixo. Credencial não viaja entre máquinas.
    { metodo: 'GET', re: /^\/contas-api$/, local: true, tratar: () => app.contasApi.lista() },
    { metodo: 'POST', re: /^\/contas-api$/, local: true, tratar: ({ corpo }) => app.contasApi.criar({ nome: corpo.nome, tetoUsd: corpo.tetoUsd, chave: corpo.chave }) },
    { metodo: 'POST', re: new RegExp(`^/contas-api/${CONTA_API}$`), local: true, tratar: ({ partes, corpo }) => app.contasApi.alterar(partes[0]!, { ...(corpo.nome === undefined ? {} : { nome: corpo.nome }), ...(corpo.tetoUsd === undefined ? {} : { tetoUsd: corpo.tetoUsd }) }) },
    { metodo: 'POST', re: new RegExp(`^/contas-api/${CONTA_API}/chave$`), local: true, tratar: ({ partes, corpo }) => app.contasApi.gravarChave(partes[0]!, corpo.chave) },
    { metodo: 'POST', re: new RegExp(`^/contas-api/${CONTA_API}/chave/apagar$`), local: true, tratar: ({ partes }) => app.contasApi.apagarChave(partes[0]!) },
    { metodo: 'POST', re: new RegExp(`^/contas-api/${CONTA_API}/remover$`), local: true, tratar: ({ partes }) => app.contasApi.remover(partes[0]!) },
    // Livro de custos: só leitura, também pelo repasse (cada máquina tem os próprios dados). Exportar só grava o CSV na
    // pasta de dados da máquina que tem os dados, e a tela mostra o caminho; nada vai para downloads.
    { metodo: 'GET', re: /^\/custos$/, tratar: () => app.custos() },
    { metodo: 'POST', re: /^\/custos\/exportar$/, tratar: () => app.exportarCustos() },
    // O CI à vista: os runs em fila e em andamento dos repositórios com assunto vivo nesta máquina. Só leitura (`gh run
    // list`), também pelo repasse.
    { metodo: 'GET', re: /^\/ci$/, tratar: () => app.ci() },
    // ---------- conversa no cartão ----------
    { metodo: 'GET', re: /^\/novo-assunto$/, tratar: ({ par }) => app.opcoesNovoAssunto({ deFora: par }) },
    {
      metodo: 'POST',
      re: /^\/assuntos$/,
      tratar: ({ corpo, par }) =>
        app.criarAssunto(
          {
            objetivo: mensagem(corpo.objetivo, 'objetivo'),
            repo: texto(corpo.repo, 'repo'),
            contaId: texto(corpo.contaId, 'contaId'),
            modelo: corpo.modelo === undefined || corpo.modelo === null ? null : texto(corpo.modelo, 'modelo').slice(0, 80),
            modo: modo(corpo.modo),
            ...(corpo.esforco === undefined || corpo.esforco === null ? {} : { esforco: esforco(corpo.esforco) }),
            ...(corpo.issue === undefined || corpo.issue === null ? {} : { issue: numeroDeIssue(corpo.issue) }),
            ...(corpo.issueVista === undefined || corpo.issueVista === null ? {} : { issueVista: texto(corpo.issueVista, 'issueVista').slice(0, 64) }),
            // Só um sim explícito: sem ele, a pasta sem resposta volta com a pergunta.
            ...(corpo.semProjeto === true ? { semProjeto: true } : {}),
          },
          // A conta API só se usa pelo quadro desta máquina: de fora (o par), o pedido com ela é recusado.
          { deFora: par },
        ),
    },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/mensagem$`),
      tratar: ({ partes, corpo, par }) => {
        // Com anexos, o texto pode vir vazio. Só o quadro desta máquina anexa: o arquivo não viaja.
        const anexos = anexosDaMensagem(corpo.anexos, par);
        const o = { deFora: par, ...(corpo.semProjeto === true ? { semProjeto: true } : {}) };
        return anexos.length ? app.enviarMensagem(partes[0]!, textoComAnexos(corpo.texto), anexos, o) : app.enviarMensagem(partes[0]!, mensagem(corpo.texto, 'texto'), [], o);
      },
    },
    // Anexos no chat: os que esperam a próxima mensagem, e tirar um deles. Só do quadro desta
    // máquina (`local`), como o envio e a leitura do arquivo (`ROTAS_DE_ANEXOS`, antes da tabela).
    { metodo: 'GET', re: new RegExp(`^/assuntos/${ID}/anexos$`), local: true, tratar: async ({ partes }) => ({ anexos: await app.anexos.pendentes(partes[0]!) }) },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/anexos/([0-9a-f-]{36})/descartar$`), local: true, tratar: ({ partes }) => app.anexos.descartar(partes[0]!, partes[1]!) },
    // A pergunta ao lado: as mesmas regras da mensagem (o quadro daqui e o par completo). Responde quando a bifurcada
    // responde (até 3 min).
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/pergunta-ao-lado$`), tratar: ({ partes, corpo }) => app.perguntarAoLado(partes[0]!, mensagem(corpo.pergunta, 'pergunta')) },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/interromper$`), tratar: async ({ partes }) => (await app.interromper(partes[0]!), { ok: true }) },
    // "Não precisa mais": parar uma tarefa em segundo plano da sessão, pelo SDK, com o clique da pessoa.
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/tarefas-em-segundo-plano/([A-Za-z0-9_.:-]{1,120})/parar$`), tratar: ({ partes }) => app.pararTarefa(partes[0]!, partes[1]!) },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/permissoes/${ID}$`),
      tratar: async ({ partes, corpo }) => {
        // Só um booleano explícito vale: nenhum pedido é aprovado por omissão.
        if (typeof corpo.aprovar !== 'boolean') throw new ErroApp(400, 'o campo "aprovar" precisa ser true ou false');
        await app.responderPermissao(partes[0]!, partes[1]!, corpo.aprovar);
        return { ok: true };
      },
    },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/filha$`),
      tratar: ({ partes, corpo, par }) => app.criarFilha(partes[0]!, { mensagem: mensagem(corpo.mensagem, 'mensagem'), escreve: corpo.escreve === true }, { deFora: par }),
    },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/trocar-conta$`), tratar: ({ partes, corpo, par }) => app.trocarConta(partes[0]!, texto(corpo.contaId, 'contaId'), { deFora: par }) },
    // "Esperar até HH:MM": a pessoa decide esperar o limite da conta voltar. Só registra a espera; do quadro e do par.
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/limite/esperar$`),
      tratar: ({ partes, corpo }) => {
        // Só um booleano explícito vale, como na permissão.
        if (typeof corpo.esperar !== 'boolean') throw new ErroApp(400, 'o campo "esperar" precisa ser true ou false');
        return app.esperarLimite(partes[0]!, corpo.esperar);
      },
    },
    // Acordar quando a espera termina: armar, cancelar e desligar por assunto. Rotas de ação, com as regras da mensagem (o
    // quadro daqui e o par completo). Do pedido só vêm o tipo, o repositório e o número do PR (conferidos contra os PRs do
    // próprio assunto) e a hora `HH:MM`: o texto da mensagem é fixo, do servidor.
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/acordar$`),
      tratar: ({ partes, corpo }) => {
        const tipo = corpo.tipo;
        if (tipo === 'janela') return app.acordar.armar(partes[0]!, { tipo });
        if (tipo === 'horario') {
          if (!horaValida(corpo.hora)) throw new ErroApp(400, 'o campo "hora" precisa ser HH:MM');
          return app.acordar.armar(partes[0]!, { tipo, hora: corpo.hora });
        }
        if (tipo !== 'ci' && tipo !== 'revisao') throw new ErroApp(400, 'o campo "tipo" precisa ser ci, revisao, janela ou horario');
        if (typeof corpo.repo !== 'string' || !/^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(corpo.repo)) throw new ErroApp(400, 'o campo "repo" precisa ser dono/nome');
        if (typeof corpo.numero !== 'number' || !Number.isSafeInteger(corpo.numero) || corpo.numero <= 0 || corpo.numero >= 1e9) throw new ErroApp(400, 'o campo "numero" precisa ser o número do PR');
        return app.acordar.armar(partes[0]!, { tipo, repo: corpo.repo, numero: corpo.numero });
      },
    },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/acordar/desarmar$`),
      tratar: ({ partes, corpo }) => {
        if (corpo.chave !== 'aviso' && !chaveValida(corpo.chave)) throw new ErroApp(400, 'o campo "chave" não é o de uma acordada');
        return app.acordar.desarmar(partes[0]!, corpo.chave);
      },
    },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/acordar/ligar$`),
      tratar: ({ partes, corpo }) => {
        // Só um booleano explícito vale, como na permissão.
        if (typeof corpo.ligado !== 'boolean') throw new ErroApp(400, 'o campo "ligado" precisa ser true ou false');
        return app.acordar.ligar(partes[0]!, corpo.ligado);
      },
    },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/sessao$`),
      tratar: async ({ partes, corpo }) => {
        const m = modo(corpo.modo);
        await app.configurarSessao(partes[0]!, {
          ...(m ? { modo: m } : {}),
          ...(corpo.modelo === undefined ? {} : { modelo: corpo.modelo === null ? null : texto(corpo.modelo, 'modelo').slice(0, 80) }),
          // null: voltar ao padrão da conta.
          ...(corpo.esforco === undefined ? {} : { esforco: corpo.esforco === null ? null : esforco(corpo.esforco) }),
        });
        return { ok: true };
      },
    },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/encerrar$`), tratar: ({ partes }) => app.encerrarSessao(partes[0]!) },
    // "Promover a escrever": o plano só confere e descreve; a confirmação promove.
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/promover/plano$`), tratar: ({ partes }) => app.planoPromocao(partes[0]!) },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/promover$`), tratar: ({ partes, corpo }) => app.promover(partes[0]!, texto(corpo.assinatura, 'assinatura')) },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/capitulos$`), tratar: async ({ partes }) => (await app.novoCapitulo(partes[0]!), { ok: true }) },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/capitulos/(\\d{1,5})/titulo$`),
      tratar: async ({ partes, corpo }) => (await app.tituloCapitulo(partes[0]!, Number(partes[1]), texto(corpo.titulo, 'titulo')), { ok: true }),
    },
    // ---------- terminal do cartão ----------
    // A entrada é a rota mais perigosa do Quadro: quem escreve nela roda comandos nesta máquina. Ela tem as
    // proteções de toda rota de ação (Host, token local, token do par) e, como todo o terminal, recusa qualquer
    // Origin de fora, também nas leituras. A saída vai por SSE (`saidaDoTerminal`, abaixo). Nada é registrado.
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/terminal$`), tratar: ({ partes, corpo }) => app.terminal.abrir(partes[0]!, tamanhoDoTerminal(corpo)) },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/terminal/entrada$`),
      tratar: ({ partes, corpo }) => {
        const dados = texto(corpo.dados, 'dados');
        if (!dados || dados.length > MAX_ENTRADA_TERMINAL) throw new ErroApp(400, 'o campo "dados" está vazio ou é grande demais');
        app.terminal.entrada(partes[0]!, dados);
        return { ok: true };
      },
    },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/terminal/tamanho$`),
      tratar: ({ partes, corpo }) => {
        const t = tamanhoDoTerminal(corpo);
        app.terminal.tamanho(partes[0]!, t.cols, t.rows);
        return { ok: true };
      },
    },
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/terminal/encerrar$`), tratar: ({ partes }) => app.terminal.encerrar(partes[0]!) },
    // ---------- terminal de comandos: "Rodar no terminal" ----------
    // Um shell da pessoa na pasta do assunto, com o comando de um bloco de código de uma mensagem do Claude escrito na
    // linha, **sem Enter**: quem roda é a pessoa, no terminal. O `comando` é texto do modelo (dado de fora): só uma linha,
    // sem caractere de controle (`recusaDoComando`), e vai como teclas para o pseudoterminal, nunca para um shell do
    // servidor. As mesmas proteções do terminal do cartão (Host, token local, token do par, Origin também na leitura).
    // O assunto pode ter até 4: o número do terminal vai no corpo (`t`, padrão 1) e, na saída, na consulta (`?t=`).
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/comandos/terminal$`),
      tratar: ({ partes, corpo }) => app.comandos.escrever(partes[0]!, texto(corpo.comando, 'comando'), tamanhoDoTerminal(corpo), numeroDoTerminal(corpo.t) ?? 1),
    },
    // O botão "Terminal" e o "+" das abas: abre um shell da pessoa na pasta do assunto, sem escrever nada nele.
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/comandos/terminal/abrir$`), tratar: ({ partes, corpo }) => app.comandos.abrir(partes[0]!, tamanhoDoTerminal(corpo), numeroDoTerminal(corpo.t)) },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/comandos/terminal/entrada$`),
      tratar: ({ partes, corpo }) => {
        const dados = texto(corpo.dados, 'dados');
        if (!dados || dados.length > MAX_ENTRADA_TERMINAL) throw new ErroApp(400, 'o campo "dados" está vazio ou é grande demais');
        app.comandos.entrada(partes[0]!, dados, numeroDoTerminal(corpo.t) ?? 1);
        return { ok: true };
      },
    },
    {
      metodo: 'POST',
      re: new RegExp(`^/assuntos/${ID}/comandos/terminal/tamanho$`),
      tratar: ({ partes, corpo }) => {
        const t = tamanhoDoTerminal(corpo);
        app.comandos.tamanho(partes[0]!, t.cols, t.rows, numeroDoTerminal(corpo.t) ?? 1);
        return { ok: true };
      },
    },
    // Fechar um terminal com um programa rodando na frente só com `forcar` (a confirmação da pessoa na tela).
    { metodo: 'POST', re: new RegExp(`^/assuntos/${ID}/comandos/terminal/encerrar$`), tratar: ({ partes, corpo }) => app.comandos.encerrar(partes[0]!, { n: numeroDoTerminal(corpo.t) ?? 1, forcar: corpo.forcar === true }) },
    // "Clonar lá" (o Passar e o Novo assunto): do pedido só vem a chave `dono/nome`, conferida no serviço. Pelo par, clona
    // nesta máquina (a que recebe).
    { metodo: 'GET', re: /^\/cadastro\/clone$/, tratar: ({ consulta }) => doCadastro(() => app.cadastro.consultarClone((consulta.get('repo') ?? '').slice(0, 201))) },
    { metodo: 'POST', re: /^\/cadastro\/clonar-um$/, tratar: ({ corpo, par }) => doCadastro(() => app.cadastro.clonarUm(texto(corpo.repo, 'repo').slice(0, 201), quemPede(par))) },
    // "Você confia nesta pasta?": a resposta é de quem está nesta máquina (`local`). Para o par a rota não existe: outra
    // máquina não marca confiança aqui.
    { metodo: 'GET', re: /^\/confianca$/, local: true, tratar: () => app.confianca.lista() },
    { metodo: 'POST', re: /^\/confianca$/, local: true, tratar: ({ corpo }) => app.confianca.confiar(texto(corpo.pasta, 'pasta'), texto(corpo.versao, 'versao')) },
    { metodo: 'POST', re: /^\/confianca\/tirar$/, local: true, tratar: ({ corpo }) => app.confianca.tirar(texto(corpo.id, 'id')) },
    // ---------- outras máquinas ----------
    { metodo: 'GET', re: /^\/maquinas$/, local: true, tratar: () => app.maquinas.lista() },
    {
      metodo: 'POST',
      re: /^\/maquinas$/,
      local: true,
      tratar: ({ corpo }) => {
        return app.maquinas.parear({ host: texto(corpo.host, 'host'), soquete: texto(corpo.soquete, 'soquete'), codigo: texto(corpo.codigo, 'codigo') });
      },
    },
    // A máquina nova mostra este código no terminal dela (`scripts/parear.ts`).
    { metodo: 'POST', re: /^\/maquinas\/codigo$/, local: true, tratar: () => app.maquinas.abrirCodigo() },
    { metodo: 'POST', re: /^\/maquinas\/([A-Za-z0-9._-]{1,63})\/esquecer$/, local: true, tratar: ({ partes }) => app.maquinas.esquecer(partes[0]!) },
    // Assunto de outra máquina: a janela do terminal abre nesta, por ssh (acoes/terminalRemoto.ts). Só de quem está
    // nesta máquina. A máquina vem do caminho e vale a pareada com esse id: o host do ssh sai do pareamento daqui,
    // e do corpo do pedido só se lê a conta (em "continuar").
    { metodo: 'POST', re: new RegExp(`^/maquinas/([A-Za-z0-9._-]{1,63})/assuntos/${ID}/abrir-terminal$`), local: true, tratar: ({ partes }) => app.terminalRemoto.abrir(partes[0]!, partes[1]!) },
    {
      metodo: 'POST',
      re: new RegExp(`^/maquinas/([A-Za-z0-9._-]{1,63})/assuntos/${ID}/continuar$`),
      local: true,
      tratar: ({ partes, corpo }) => app.terminalRemoto.continuar(partes[0]!, partes[1]!, texto(corpo.contaId, 'contaId')),
    },
    // Passar um assunto de uma máquina para outra. `de` e `para` são ids de máquina; 'local' é esta.
    {
      metodo: 'POST',
      re: /^\/passar$/,
      local: true,
      tratar: ({ corpo }) =>
        app.passagem.passar({
          id: texto(corpo.id, 'id'),
          de: corpo.de === undefined || corpo.de === null ? MAQUINA_LOCAL : texto(corpo.de, 'de'),
          para: texto(corpo.para, 'para'),
          contaDestino: texto(corpo.contaDestino, 'contaDestino'),
          // A assinatura da lista que a tela mostrou e a pessoa confirmou.
          ...(corpo.visto === undefined || corpo.visto === null ? {} : { visto: texto(corpo.visto, 'visto').slice(0, 64) }),
        }),
    },
    {
      metodo: 'POST',
      re: /^\/passar\/conferir$/,
      local: true,
      tratar: ({ corpo }) =>
        app.passagem.conferir({ id: texto(corpo.id, 'id'), de: corpo.de === undefined || corpo.de === null ? MAQUINA_LOCAL : texto(corpo.de, 'de'), para: texto(corpo.para, 'para') }),
    },
  ];
}

/** O que uma rota da tabela devolve quando a resposta não é JSON: os bytes e os cabeçalhos dela. */
export class Bruto {
  readonly dados: Buffer;
  readonly cabecalhos: Record<string, string>;
  constructor(dados: Buffer, cabecalhos: Record<string, string>) {
    this.dados = dados;
    this.cabecalhos = cabecalhos;
  }
}

/**
 * As rotas da API fora da tabela (`despachar` as atende antes dela): os fluxos de eventos (SSE). Todas `GET`, nenhuma
 * `local`. A política de quem chega a cada uma fica em `servidor/politicaDeRotas.ts`.
 */
export const ROTAS_DE_FLUXO = {
  eventos: /^\/eventos$/,
  saidaDoTerminal: /^\/assuntos\/([A-Za-z0-9-]{1,64})\/terminal\/saida$/,
  saidaDosComandos: /^\/assuntos\/([A-Za-z0-9-]{1,64})\/comandos\/terminal\/saida$/,
} as const;

/**
 * Anexos no chat: as duas rotas de bytes, que o `despachar` atende antes da tabela. As duas são `local`: só o quadro
 * desta máquina. Para o par (`/par/api`, e por isso para o repasse `/api/m/<máquina>/…`) elas não existem: o arquivo não
 * viaja entre máquinas.
 */
export const ROTAS_DE_ANEXOS = {
  /** O arquivo, no corpo (`application/octet-stream`), com o nome em `X-Quadro-Nome`. O teto vale durante a leitura. */
  enviar: { metodo: 'POST', re: /^\/assuntos\/([A-Za-z0-9-]{1,64})\/anexos$/ },
  /** O arquivo de volta para a tela da pessoa: a imagem como imagem, o resto como download. */
  ler: { metodo: 'GET', re: /^\/assuntos\/([A-Za-z0-9-]{1,64})\/anexos\/([0-9a-f-]{36})$/ },
} as const;

/** O nome do arquivo num `Content-Disposition`: uma versão só de ASCII entre aspas e o nome inteiro em `filename*` (RFC 5987). */
export function disposicaoDoAnexo(nome: string, comoImagem: boolean): string {
  const simples = nome.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80) || 'anexo';
  const inteiro = encodeURIComponent(nome).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${comoImagem ? 'inline' : 'attachment'}; filename="${simples}"; filename*=UTF-8''${inteiro}`;
}

/**
 * O corpo binário de um envio de arquivo. O teto vale enquanto os bytes chegam (o que passa dele não é guardado: 413),
 * e o envio parado é cortado por inatividade (408). O `Content-Length` declarado não conta para nada aqui.
 */
function lerBytes(req: http.IncomingMessage, maximo: number, inatividadeMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pedacos: Buffer[] = [];
    let total = 0;
    let acabou = false;
    let relogio: NodeJS.Timeout | undefined;
    const acabar = (fn: () => void) => {
      if (acabou) return;
      acabou = true;
      clearTimeout(relogio);
      req.off('data', aoChegar);
      fn();
    };
    const armar = () => {
      clearTimeout(relogio);
      relogio = setTimeout(() => acabar(() => reject(new ErroApp(408, 'o envio do arquivo parou no meio'))), inatividadeMs);
    };
    function aoChegar(p: Buffer): void {
      total += p.length;
      if (total > maximo) return acabar(() => reject(new ErroApp(413, `O arquivo passa de ${tamanhoLegivel(maximo)}.`)));
      pedacos.push(p);
      armar();
    }
    armar();
    req.on('data', aoChegar);
    req.once('error', (e) => acabar(() => reject(e)));
    req.once('close', () => acabar(() => reject(new ErroApp(400, 'o envio do arquivo foi interrompido'))));
    req.once('end', () => acabar(() => resolve(Buffer.concat(pedacos))));
  });
}

/**
 * A entrada do navegador, atendida antes da tabela e só pelo ouvinte local (para o par não existe). `quem`: `ninguem` não
 * pede credencial (a chave do link é que vale); `token`, só um script desta máquina; `cookie`, só o navegador.
 */
export const ROTAS_DA_ENTRADA = {
  entrar: { metodo: 'POST', re: /^\/entrar$/, quem: 'ninguem' },
  link: { metodo: 'POST', re: /^\/entrar\/link$/, quem: 'token' },
  sair: { metodo: 'POST', re: /^\/sair$/, quem: 'cookie' },
  bilhete: { metodo: 'POST', re: /^\/bilhete$/, quem: 'cookie' },
  sairDeTodos: { metodo: 'POST', re: /^\/sair\/todos$/, quem: 'token' },
} as const;

/** O que o `http.ts` atende no `/par` antes de `rotasDePar`: a troca do código (sem token) e esquecer. */
export const ROTAS_DO_PAR_NO_HTTP = {
  parear: /^\/par\/parear$/,
  esquecer: /^\/par\/esquecer$/,
} as const;

/**
 * A tabela de rotas da API, só o método, o caminho e se é `local`, na ordem em que o `despachar` procura. É o que o
 * teste da política (`servidor/politicaDeRotas.test.ts`) lê para saber que rotas existem: rota nova sem política
 * declarada faz o teste falhar. Os tratadores não são chamados (o `app` não é tocado).
 */
export function rotasDaTabela(): { metodo: 'GET' | 'POST'; re: RegExp; local: boolean }[] {
  return rotas({} as App).map((r) => ({ metodo: r.metodo, re: r.re, local: r.local === true }));
}

/**
 * O alvo do pedido (a linha `GET <alvo> HTTP/1.1`) como URL, sempre como caminho: `//x/…` é o caminho `//x/…`, nunca o
 * host `x` (o `new URL(alvo, base)` lia assim, e com `x` que não é host lançava: o pedido saía como 500). Alvo que não
 * começa por `/` (a forma absoluta, de proxy, ou `*`) é null, e o pedido leva 400.
 */
export function urlDoPedido(alvo: string | undefined): URL | null {
  const a = alvo ?? '/';
  if (!a.startsWith('/')) return null;
  try {
    return new URL(`http://127.0.0.1${a}`);
  } catch {
    return null;
  }
}

/** Prazo total para o corpo JSON chegar inteiro. O envio de arquivo não passa por aqui: ele corta por inatividade. */
const PRAZO_CORPO_MS = 60_000;

function lerCorpo(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const pedacos: Buffer[] = [];
    let total = 0;
    const prazo = setTimeout(() => {
      reject(new ErroApp(408, 'o corpo do pedido demorou demais para chegar'));
      req.destroy();
    }, PRAZO_CORPO_MS);
    const livre = <T>(fn: (v: T) => void) => (v: T) => {
      clearTimeout(prazo);
      fn(v);
    };
    resolve = livre(resolve);
    reject = livre(reject);
    req.on('data', (p: Buffer) => {
      total += p.length;
      if (total > CORPO_MAXIMO) {
        reject(new ErroApp(413, 'corpo grande demais'));
        req.destroy();
        return;
      }
      pedacos.push(p);
    });
    req.on('error', reject);
    req.on('end', () => {
      const bruto = Buffer.concat(pedacos).toString('utf8').trim();
      if (!bruto) return resolve({});
      try {
        const dados: unknown = JSON.parse(bruto);
        if (!dados || typeof dados !== 'object' || Array.isArray(dados)) throw new Error('não é objeto');
        resolve(dados as Record<string, unknown>);
      } catch {
        reject(new ErroApp(400, 'o corpo precisa ser um objeto JSON'));
      }
    });
  });
}

export function criarServidorHttp(
  app: App,
  cfg: Config,
  o: {
    /** Quem entra em `/api`: o token local e as sessões do navegador. */
    entrada: Entrada;
    /** Este servidor escuta no soquete Unix 0600: só `/par/*` e `/api/*`, sem Origin e sem interface estática. */
    viaSoquete?: boolean;
    /** Corte do envio de arquivo sem pedaço novo (padrão 60 s). */
    inatividadeMs?: number;
  },
): http.Server {
  const tabela = rotas(app);
  const raizWeb = path.resolve(cfg.pastaWeb);

  /**
   * Repassa o pedido ao servidor da outra máquina (`/par/api/…`, com o token do par, que fica só aqui) e devolve o corpo
   * da resposta, inclusive o fluxo de eventos (SSE), com os cabeçalhos daqui. O que passa é o de `servidor/repasse.ts`.
   */
  async function repassar(req: http.IncomingMessage, res: http.ServerResponse, id: string, resto: string): Promise<void> {
    const acesso = await app.maquinas.acesso(id);
    if ('erro' in acesso) return json(res, acesso.status, { erro: acesso.erro });
    const cabecalhos: Record<string, string> = { Host: '127.0.0.1', Authorization: `Bearer ${acesso.token}`, Accept: String(req.headers.accept ?? 'application/json') };
    if (req.headers['content-type']) cabecalhos['Content-Type'] = String(req.headers['content-type']);
    // A saída do terminal reconecta dizendo o último pedaço que a tela tem.
    if (req.headers['last-event-id']) cabecalhos['Last-Event-ID'] = String(req.headers['last-event-id']);
    // A compressão e o ETag passam de ponta a ponta (o corpo comprimido segue como veio, e o 304 da outra máquina chega à
    // tela sem corpo).
    if (req.headers['accept-encoding']) cabecalhos['Accept-Encoding'] = String(req.headers['accept-encoding']);
    if (req.headers['if-none-match']) cabecalhos['If-None-Match'] = String(req.headers['if-none-match']);
    await new Promise<void>((resolve) => {
      const saida = http.request({ socketPath: acesso.soquete, method: req.method, path: `/par/api${resto}`, headers: cabecalhos }, (entrada) => {
        const status = entrada.statusCode ?? 502;
        const daqui = cabecalhosDoRepasse({ metodo: req.method, caminho: resto }, { status, headers: entrada.headers });
        if (!daqui) {
          saida.destroy();
          json(res, 502, { erro: `A máquina ${acesso.nome} respondeu com algo que o Quadro não repassa: só passam os dados e os eventos do Quadro de lá, e os arquivos de anexo e de artefato. Confira se ela é mesmo a sua e se o Quadro dela está atualizado.` });
          return resolve();
        }
        res.writeHead(status, daqui);
        entrada.pipe(res);
        entrada.once('end', () => resolve());
        entrada.once('error', () => {
          res.end();
          resolve();
        });
      });
      saida.once('error', () => {
        if (!res.headersSent) json(res, 502, { erro: `A máquina ${acesso.nome} está fora do ar.` });
        else res.end();
        resolve();
      });
      // O navegador fechou (a aba de eventos, por exemplo): fecha também do outro lado.
      res.once('close', () => saida.destroy());
      req.pipe(saida);
    });
  }

  const json = (res: http.ServerResponse, status: number, dados: unknown, extra: Record<string, string> = {}) => {
    const corpo = JSON.stringify(dados);
    // A resposta grande vai em gzip para quem aceita (o quadro de 400 assuntos tem 180 KB e vira 19 KB). A pequena não
    // compensa.
    if (corpo.length >= MIN_GZIP && aceitaGzip(res.req?.headers['accept-encoding'])) {
      const comprimido = zlib.gzipSync(corpo, { level: 6 });
      res.writeHead(status, { ...SEGURANCA, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': comprimido.length, ...extra });
      return void res.end(comprimido);
    }
    res.writeHead(status, { ...SEGURANCA, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(corpo), ...extra });
    res.end(corpo);
  };

  /** As rotas da entrada; false: não é uma delas. */
  async function daEntrada(req: http.IncomingMessage, res: http.ServerResponse, metodo: string, caminho: string, acesso: Acesso | null): Promise<boolean> {
    const rota = Object.values(ROTAS_DA_ENTRADA).find((r) => r.re.test(caminho));
    if (!rota || (rota.quem !== 'ninguem' && !acesso)) return false;
    if (metodo !== rota.metodo) return json(res, 405, { erro: 'método não permitido' }), true;
    if (rota.quem === 'token' && acesso?.por !== 'token') return json(res, 403, { erro: 'Só um script desta máquina, com o token local: npm run entrar.' }), true;
    if (rota.quem === 'cookie' && acesso?.por !== 'cookie') return json(res, 400, { erro: 'Esta rota é só do navegador que entrou.' }), true;
    // A chave é de uso único e a resposta traz a sessão: só a página do próprio Quadro a troca.
    if (rota.quem === 'ninguem' && req.headers.origin === undefined) return json(res, 403, { erro: 'Origin não permitido' }), true;
    if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return json(res, 415, { erro: 'o corpo precisa ser application/json' }), true;
    const corpo = await lerCorpo(req);
    if (rota === ROTAS_DA_ENTRADA.entrar) {
      const r = await o.entrada.entrar(texto(corpo.chave, 'chave'));
      if ('erro' in r) json(res, r.status, { erro: r.erro });
      else json(res, 200, { ok: true, segredo: r.segredo }, { 'Set-Cookie': r.cookie });
    } else if (rota === ROTAS_DA_ENTRADA.link) {
      const { chave, expiraEm } = o.entrada.novaChave();
      // Só a porta e a chave: quem monta o link é o script, que confere as duas.
      json(res, 200, { porta: req.socket.localPort ?? cfg.porta, chave, expiraEm });
    } else if (rota === ROTAS_DA_ENTRADA.bilhete && acesso?.por === 'cookie') {
      const alvo = urlDoPedido(texto(corpo.caminho, 'caminho').slice(0, 8000));
      if (!alvo || alvo.searchParams.has('bilhete') || !alvo.pathname.startsWith('/api/') || !ehRotaDeBytes(alvo.pathname.slice('/api'.length))) return json(res, 400, { erro: 'o campo "caminho" precisa ser o de um artefato ou de um anexo' }), true;
      const caminhoExato = `${alvo.pathname}${alvo.search}`;
      json(res, 200, { endereco: comBilhete(caminhoExato, o.entrada.novoBilhete(acesso.sessao, caminhoExato)), valeMs: VALIDADE_DO_BILHETE_MS });
    } else if (rota === ROTAS_DA_ENTRADA.sair && acesso?.por === 'cookie') {
      json(res, 200, { ok: true }, { 'Set-Cookie': (await o.entrada.sair(acesso.sessao)).cookie });
    } else json(res, 200, { ok: true, sessoes: await o.entrada.sairDeTodos() });
    return true;
  }

  function eventos(req: http.IncomingMessage, res: http.ServerResponse): void {
    res.writeHead(200, { ...SEGURANCA, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 3000\n\n');
    let pulso: NodeJS.Timeout | null = null;
    let parar = () => {};
    const fechar = () => {
      if (pulso) clearInterval(pulso);
      pulso = null;
      parar();
    };
    const escrever = (texto: string) => {
      if (res.writableEnded) return;
      res.write(texto);
    };
    parar = app.aoMudar((evento, dados) => escrever(`event: ${evento}\ndata: ${JSON.stringify(dados ?? {})}\n\n`));
    pulso = setInterval(() => escrever(': vivo\n\n'), 25_000);
    req.on('close', fechar);
  }

  /**
   * A saída do terminal do cartão, por SSE: `inicio` (a situação e se a tela recomeça), um `saida` por pedaço
   * (em base64, com o id `<marca>:<seq>`), `fim` quando o programa sai e `fechado` quando não há mais terminal.
   * Quem reconecta diz o último id que tem (`Last-Event-ID` ou `?desde=`) e recebe só o que falta.
   */
  function saidaDoTerminal(req: http.IncomingMessage, res: http.ServerResponse, assinar: (desde: string | null, ouvinte: (a: AvisoTerminal) => void) => AssinaturaDoTerminal | null, desdeDaConsulta: string | null): void {
    const ultimo = req.headers['last-event-id'];
    const desde = typeof ultimo === 'string' && ultimo ? ultimo : desdeDaConsulta;
    res.writeHead(200, { ...SEGURANCA, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    let cancelar = () => {};
    let pulso: NodeJS.Timeout | null = null;
    const fechar = () => {
      if (pulso) clearInterval(pulso);
      pulso = null;
      cancelar();
      if (!res.writableEnded) res.end();
    };
    const mandar = (a: AvisoTerminal) => {
      if (res.writableEnded) return;
      if (a.tipo === 'saida') {
        if (res.writableLength > MAX_FILA_DO_TERMINAL) {
          cancelar();
          return void res.destroy();
        }
        res.write(`id: ${a.pedaco.id}\nevent: saida\ndata: ${a.pedaco.dados.toString('base64')}\n\n`);
      } else if (a.tipo === 'fim') res.write(`event: fim\ndata: ${JSON.stringify({ codigo: a.codigo })}\n\n`);
      else {
        res.write('event: fechado\ndata: {}\n\n');
        fechar();
      }
    };
    const assinatura = assinar(desde, mandar);
    if (!assinatura) return mandar({ tipo: 'fechado' });
    cancelar = assinatura.cancelar;
    const { cols, rows, ...situacao } = assinatura.situacao;
    const inicio: InicioDoTerminal = { vivo: situacao.vivo, simulado: situacao.simulado, desde: situacao.desde, ...(situacao.vivo ? {} : { codigo: situacao.codigo ?? null }), ...(situacao.erro ? { erro: situacao.erro } : {}), reinicio: assinatura.reinicio, cols, rows };
    res.write(`event: inicio\ndata: ${JSON.stringify(inicio)}\n\n`);
    for (const pedaco of assinatura.pendentes) mandar({ tipo: 'saida', pedaco });
    // O que estava guardado acabou: daqui em diante a saída é ao vivo (a tela só volta a mandar teclas depois de reescrever isto).
    res.write('event: pronto\ndata: {}\n\n');
    if (!situacao.vivo) mandar({ tipo: 'fim', codigo: situacao.codigo ?? null });
    pulso = setInterval(() => res.write(': vivo\n\n'), 25_000);
    req.on('close', fechar);
  }

  async function estatico(caminho: string, res: http.ServerResponse): Promise<void> {
    let relativo: string;
    try {
      relativo = decodeURIComponent(caminho);
    } catch {
      return json(res, 404, { erro: 'não encontrado' });
    }
    if (relativo.includes('\0') || relativo.split(/[\\/]/).includes('..')) return json(res, 404, { erro: 'não encontrado' });
    let arquivo = path.resolve(raizWeb, `.${relativo === '/' ? '/index.html' : relativo}`);
    if (arquivo !== raizWeb && !arquivo.startsWith(raizWeb + path.sep)) return json(res, 404, { erro: 'não encontrado' });
    let info = await fs.stat(arquivo).catch(() => null);
    // Caminho da interface sem arquivo (rota do navegador): devolve a página.
    if (!info?.isFile() && path.extname(arquivo) === '') {
      arquivo = path.join(raizWeb, 'index.html');
      info = await fs.stat(arquivo).catch(() => null);
    }
    if (!info?.isFile()) {
      const dica = relativo === '/' || path.extname(relativo) === '' ? 'a interface ainda não foi montada: rode "npm run build"' : 'não encontrado';
      return json(res, 404, { erro: dica });
    }
    const corpo = await fs.readFile(arquivo);
    const fixo = /[\\/]assets[\\/]/.test(arquivo);
    res.writeHead(200, {
      ...CABECALHOS_DE_SEGURANCA,
      'Content-Type': TIPOS[path.extname(arquivo).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': fixo ? 'public, max-age=31536000, immutable' : 'no-cache',
      'Content-Length': corpo.length,
    });
    res.end(corpo);
  }

  /**
   * Recebe um anexo: o arquivo no corpo, lido com o teto de 10 MB aplicado durante a leitura. O
   * tamanho e o tipo que valem são os do conteúdo recebido (`app.anexos.guardar`), nunca os que o navegador declarou.
   * Nada do arquivo (nome, conteúdo) vai para log ou mensagem de erro.
   */
  async function receberAnexo(req: http.IncomingMessage, res: http.ServerResponse, id: string): Promise<void> {
    // Resposta antes de o corpo chegar inteiro: o resto é descartado, e a ligação fecha com a resposta.
    const semLer = (status: number, dados: unknown) => {
      req.resume();
      json(res, status, dados, { Connection: 'close' });
    };
    if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/octet-stream')) return semLer(415, { erro: 'o corpo precisa ser application/octet-stream' });
    let nome: string;
    try {
      nome = decodeURIComponent(String(req.headers['x-quadro-nome'] ?? '').slice(0, 2000));
    } catch {
      return semLer(400, { erro: 'o nome do arquivo (X-Quadro-Nome) precisa vir codificado como em uma URL' });
    }
    const declarado = Number(req.headers['content-length']);
    if (Number.isFinite(declarado) && declarado > MAX_BYTES_DO_ANEXO) return semLer(413, { erro: `O arquivo passa de ${tamanhoLegivel(MAX_BYTES_DO_ANEXO)}.` });
    let dados: Buffer;
    try {
      dados = await lerBytes(req, MAX_BYTES_DO_ANEXO, o.inatividadeMs ?? 60_000);
    } catch (e) {
      if (e instanceof ErroApp) return res.destroyed ? undefined : semLer(e.status, { erro: e.message });
      throw e;
    }
    const antes = app.anexos.podeReceber(id);
    if (antes && 'erro' in antes) return json(res, antes.status, { erro: antes.erro });
    if (antes) return json(res, 200, antes.simulado);
    const r = await app.anexos.guardar(id, nome, dados);
    return 'erro' in r ? json(res, r.status, { erro: r.erro }) : json(res, 200, { ok: true, simulado: false, anexo: r });
  }

  /** A rota já conferida (Host, Origin, token): eventos, saída do terminal ou a tabela. */
  async function despachar(req: http.IncomingMessage, res: http.ServerResponse, metodo: string, caminho: string, url: URL, dePar: boolean): Promise<void> {
    if (metodo === 'GET' && ROTAS_DE_FLUXO.eventos.test(caminho)) return eventos(req, res);
    const saida = metodo === 'GET' ? ROTAS_DE_FLUXO.saidaDoTerminal.exec(caminho) : null;
    if (saida) return saidaDoTerminal(req, res, (desde, ouvinte) => app.terminal.assinar(saida[1]!, desde, ouvinte), url.searchParams.get('desde'));
    // O terminal de comandos do assunto ("Rodar no terminal"): a mesma saída por SSE.
    const saidaDosComandos = metodo === 'GET' ? ROTAS_DE_FLUXO.saidaDosComandos.exec(caminho) : null;
    if (saidaDosComandos) {
      const t = url.searchParams.get('t');
      const n = numeroDoTerminal(t === null ? undefined : Number(t)) ?? 1;
      return saidaDoTerminal(req, res, (desde, ouvinte) => app.comandos.assinar(saidaDosComandos[1]!, desde, ouvinte, n), url.searchParams.get('desde'));
    }
    // Anexos no chat: o envio e a leitura do arquivo, só para o quadro desta máquina. Para o par as duas não existem
    // (caem na tabela, que não as tem).
    if (!dePar) {
      const envio = metodo === 'POST' ? ROTAS_DE_ANEXOS.enviar.re.exec(caminho) : null;
      if (envio) return await receberAnexo(req, res, envio[1]!);
      const leitura = metodo === 'GET' ? ROTAS_DE_ANEXOS.ler.re.exec(caminho) : null;
      if (leitura) {
        const arquivo = await app.anexos.ler(leitura[1]!, leitura[2]!);
        if (!arquivo) return json(res, 404, { erro: 'anexo não encontrado' });
        // A imagem conferida pelos bytes volta como imagem; todo o resto (PDF, HTML, SVG…) só como download, nunca
        // aberto pelo navegador na origem do Quadro. `nosniff` vem com os cabeçalhos de segurança.
        res.writeHead(200, {
          ...SEGURANCA,
          'Content-Type': arquivo.imagem ?? 'application/octet-stream',
          'Content-Disposition': disposicaoDoAnexo(arquivo.nome, arquivo.imagem !== null),
          'Cross-Origin-Resource-Policy': 'same-origin',
          'Cache-Control': 'private, max-age=86400',
          'Content-Length': arquivo.dados.length,
        });
        return void res.end(arquivo.dados);
      }
    }
    for (const rota of tabela) {
      const m = rota.metodo === metodo && !(dePar && rota.local) ? rota.re.exec(caminho) : null;
      if (!m) continue;
      let corpo: Record<string, unknown> = {};
      if (metodo === 'POST') {
        if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
          return json(res, 415, { erro: 'o corpo precisa ser application/json' });
        }
        corpo = await lerCorpo(req);
      }
      const dados = await rota.tratar({ partes: m.slice(1), consulta: url.searchParams, corpo, par: dePar });
      if (dados instanceof Bruto) {
        // Bytes com os cabeçalhos da rota por cima dos de sempre (o artefato troca a Content-Security-Policy pela dele).
        res.writeHead(200, { ...SEGURANCA, ...dados.cabecalhos, 'Content-Length': dados.dados.length });
        return void res.end(dados.dados);
      }
      if (!rota.versao) return json(res, 200, dados);
      // A tela manda a versão do quadro que já tem: se nada mudou, 304 sem corpo (servidor/versao.ts).
      const versao = rota.versao(dados);
      if (req.headers['if-none-match'] === versao) {
        res.writeHead(304, { ...SEGURANCA, ETag: versao, 'Cache-Control': 'no-store' });
        return void res.end();
      }
      return json(res, 200, dados, { ETag: versao });
    }
    return json(res, 404, { erro: 'rota desconhecida' });
  }

  // Sem `requestTimeout`: um arquivo grande pode levar mais de 5 minutos para subir. Quem corta o envio parado
  // é a rota do arquivo (por inatividade), e o corpo JSON tem o prazo total de `lerCorpo`.
  const atender = (req: http.IncomingMessage, res: http.ServerResponse) => {
    void (async () => {
      try {
        const porta = req.socket.localPort;
        const host = (req.headers.host ?? '').toLowerCase();
        const url = urlDoPedido(req.url);
        if (!url) return json(res, 400, { erro: 'o alvo do pedido precisa ser um caminho' });
        const dePar = url.pathname.startsWith('/par/');
        // O pedido de outro servidor chega pelo soquete, com o Host que o de lá escreveu: com qualquer porta ou sem ela.
        if (!o.viaSoquete && cfg.soquete && dePar) {
          return json(res, 403, { erro: 'Nesta máquina as rotas /par só respondem pelo soquete Unix (túnel SSH para o soquete): o token do par não vale por TCP.' });
        }
        const hostAceito = o.viaSoquete ? /^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host) : dePar ? /^(127\.0\.0\.1|localhost):\d{1,5}$/.test(host) : host === `127.0.0.1:${porta}` || host === `localhost:${porta}`;
        if (!hostAceito) return json(res, 403, { erro: 'Host não permitido' });
        const metodo = req.method ?? 'GET';
        if (metodo !== 'GET' && metodo !== 'POST') return json(res, 405, { erro: 'método não permitido' });
        const origem = req.headers.origin;
        if (o.viaSoquete) {
          if (origem !== undefined) return json(res, 403, { erro: 'Origin não permitido' });
          if (!dePar && !url.pathname.startsWith('/api/')) return json(res, 404, { erro: 'não encontrado' });
        }
        let caminho: string;
        if (dePar) {
          // Zona entre servidores. Navegador nenhum entra (todo pedido com Origin é recusado), e só passa
          // quem apresenta o token de um par. A única exceção é a troca do código de uso único.
          if (origem !== undefined) return json(res, 403, { erro: 'Origin não permitido' });
          if (!destinoPermitido(req.headers['sec-fetch-dest'], '')) return json(res, 403, { erro: DESTINO_RECUSADO });
          if (ROTAS_DO_PAR_NO_HTTP.parear.test(url.pathname)) {
            if (metodo !== 'POST') return json(res, 405, { erro: 'método não permitido' });
            const corpo = await lerCorpo(req);
            const troca = await app.maquinas.trocarCodigo(texto(corpo.codigo, 'codigo'), texto(corpo.nome, 'nome'));
            return 'erro' in troca ? json(res, 403, troca) : json(res, 200, troca);
          }
          const par = app.maquinas.parDoToken(req.headers.authorization);
          if (!par) return json(res, 401, { erro: 'token recusado' });
          if (ROTAS_DO_PAR_NO_HTTP.esquecer.test(url.pathname) && metodo === 'POST') {
            await app.maquinas.revogar(par);
            return json(res, 200, { ok: true });
          }
          if (!url.pathname.startsWith('/par/api/')) {
            // Passagem de assunto: o que quem coordena pede a esta máquina, como origem ou como destino.
            const tratado = await rotasDePar({
              lado: app.passagem.local,
              terminal: app.terminalRemoto.local,
              par: par.nome,
              metodo,
              caminho: url.pathname.slice('/par'.length),
              consulta: url.searchParams,
              req,
              res,
              inatividadeMs: o.inatividadeMs ?? 60_000,
              json: (status, dados) => json(res, status, dados),
              corpo: () => lerCorpo(req),
            });
            return tratado ? undefined : json(res, 404, { erro: 'rota desconhecida' });
          }
          caminho = url.pathname.slice('/par/api'.length);
        } else {
          const origemAceita = origem === `http://127.0.0.1:${porta}` || origem === `http://localhost:${porta}` || (cfg.simular && origem !== undefined && ORIGENS_DO_VITE.includes(origem));
          // Pedido de outra origem não age aqui. No terminal do cartão ele nem lê: a saída é a conversa da pessoa.
          if ((metodo === 'POST' || ROTA_DO_TERMINAL.test(url.pathname)) && origem !== undefined && !origemAceita) {
            return json(res, 403, { erro: 'Origin não permitido' });
          }
          if (!url.pathname.startsWith('/api/')) {
            if (metodo !== 'GET') return json(res, 405, { erro: 'método não permitido' });
            return await estatico(url.pathname, res);
          }
          caminho = url.pathname.slice('/api'.length);
          // O navegador diz de onde o pedido partiu: de outro site, ou de outra porta desta máquina (`same-site`), nada
          // entra na API, com credencial ou sem.
          const site = req.headers['sec-fetch-site'];
          if (site !== undefined && site !== 'same-origin' && site !== 'none') return json(res, 403, { erro: 'Pedido de outro site não entra na API' });
          if (!destinoPermitido(req.headers['sec-fetch-dest'], caminho)) return json(res, 403, { erro: DESTINO_RECUSADO });
          const bilhete = tirarBilhete(url);
          let acesso = o.entrada.acesso(req.headers, metodo === 'GET' && ehRotaDeBytes(caminho) ? bilhete : null);
          // Pelo soquete só entram scripts desta máquina.
          if (o.viaSoquete && acesso?.por !== 'token') acesso = null;
          if (ROTAS_DA_ENTRADA.entrar.re.test(caminho) && !o.viaSoquete) return void (await daEntrada(req, res, metodo, caminho, acesso));
          if (!acesso && bilhete) return json(res, 401, { erro: 'Este endereço venceu. Volte ao Quadro e abra de novo.' });
          if (!acesso) return json(res, 401, { erro: 'Você não entrou neste Quadro. Rode npm run entrar na pasta dele e abra o link que aparecer.', entrar: true });
          // Pelo cookie, todo POST diz a origem (a certa: a de fora já foi recusada). Sem `Origin`, só um script, pelo token.
          if (acesso.por === 'cookie' && metodo === 'POST' && origem === undefined) return json(res, 403, { erro: 'Origin não permitido' });
          if (await daEntrada(req, res, metodo, caminho, acesso)) return;
          o.entrada.ligar(acesso, res);
          // Assunto de outra máquina: o pedido é repassado ao servidor dela, que é quem executa.
          const repasse = /^\/m\/([A-Za-z0-9._-]{1,63})(\/.*)$/.exec(caminho);
          if (repasse) return await repassar(req, res, repasse[1]!, `${repasse[2]!}${url.search}`);
        }
        return await despachar(req, res, metodo, caminho, url, dePar);
      } catch (e) {
        if (res.headersSent) return res.end();
        if (e instanceof ErroApp) return json(res, e.status, { ...e.extra, erro: e.message });
        // Só o caminho: a consulta pode levar texto da pessoa, e o log vai para um arquivo.
        console.error(`[quadro] erro em ${req.method} ${(req.url ?? '').split('?')[0]}: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
        return json(res, 500, { erro: 'erro interno do servidor' });
      }
    })();
  };
  return http.createServer({ requestTimeout: 0 }, atender);
}

/** Começa a escutar em 127.0.0.1. Porta 0 escolhe uma livre. */
export function escutar(servidor: http.Server, porta: number): Promise<AddressInfo> {
  return new Promise((resolve, reject) => {
    servidor.once('error', reject);
    servidor.listen(porta, '127.0.0.1', () => {
      servidor.off('error', reject);
      resolve(servidor.address() as AddressInfo);
    });
  });
}
