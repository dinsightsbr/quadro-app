// A política de quem chega a cada rota do servidor, declarada à parte do código que a aplica. O servidor não lê este
// arquivo: ele é o oráculo dos testes. `politicaDeRotas.test.ts` confere que toda rota que o código atende (a tabela do
// `http.ts`, os fluxos e o `rotasDePar`) tem uma entrada aqui, que o `local` diz o mesmo, e que `docs/seguranca/rotas.md`
// está em dia. `rotas.propriedades.test.ts` manda milhares de pedidos gerados ao servidor de verdade (em simular) e confere
// que cada um recebe o que esta tabela diz.
//
// Rota nova: entra aqui, com quem pode. `npm run politica-de-rotas` regrava o documento.

/**
 * `api`: a tabela do `http.ts` (`/api/…` no quadro desta máquina, `/par/api/…` para o par). `fluxo`: as rotas de SSE e de
 * bytes que o `despachar` atende antes da tabela (mesmos prefixos). `entrada`: a entrada do navegador, só em `/api`. `par`: só `/par/…`, entre servidores.
 */
export type Zona = 'entrada' | 'api' | 'fluxo' | 'par';

export type EntradaDaPolitica = {
  metodo: 'GET' | 'POST';
  /**
   * O caminho, depois de `/api` (zonas `entrada`, `api` e `fluxo`) ou de `/par` (zona `par`), com os parâmetros em `:nome` (os
   * nomes estão em `PARAMETROS`).
   */
  caminho: string;
  zona: Zona;
  /** O quadro desta máquina: o ouvinte local, com o token local ou a sessão do navegador. */
  local: boolean;
  /** O par (pelo `/par/api` ou, na zona `par`, pelo `/par`). Na API, é o contrário de `local: true` no `http.ts`. */
  par: boolean;
  /** Na zona `par`: atende sem o token de um par (só a troca do código de uso único). */
  semToken?: true;
  /** Na zona `entrada`: quem pode. `ninguem`: não pede credencial; `token`: só um script daqui; `cookie`: só o navegador. */
  quem?: 'ninguem' | 'token' | 'cookie';
  /** Uma linha: o que a rota faz. */
  o: string;
};

/** Os parâmetros dos caminhos e o valor canônico de cada um (casa com a expressão da rota). */
export const PARAMETROS: Record<string, string> = {
  id: '0a1b2c3d-0000-4000-8000-00000000000a',
  conta: 'api-0a1b2c3d',
  pedido: 'pedido-1',
  maquina: 'servidor',
  uuid: '0f0e0d0c-0b0a-4909-8807-060504030201',
  n: '3',
  tarefa: 'tarefa-1',
};

const api = (metodo: 'GET' | 'POST', caminho: string, o: string, quem: { local?: boolean; par?: boolean } = {}): EntradaDaPolitica => ({
  metodo,
  caminho,
  zona: 'api',
  local: quem.local ?? true,
  par: quem.par ?? true,
  o,
});
/** Só de quem está nesta máquina: `local: true` no `http.ts`, e para o par a rota não existe. */
const soLocal = (metodo: 'GET' | 'POST', caminho: string, o: string) => api(metodo, caminho, o, { par: false });
const fluxo = (caminho: string, o: string): EntradaDaPolitica => ({ ...api('GET', caminho, o), zona: 'fluxo' });
const daEntrada = (caminho: string, quem: 'ninguem' | 'token' | 'cookie', o: string): EntradaDaPolitica => ({ metodo: 'POST', caminho, zona: 'entrada', local: true, par: false, quem, o });
const doPar = (metodo: 'GET' | 'POST', caminho: string, o: string, extra: { semToken?: true } = {}): EntradaDaPolitica => ({ metodo, caminho, zona: 'par', local: false, par: true, ...extra, o });

export const POLITICA: readonly EntradaDaPolitica[] = [
  // ---------- a entrada do navegador ----------
  daEntrada('/entrar', 'ninguem', 'trocar a chave do link (um uso, 10 minutos) por uma sessão do navegador; `Origin` obrigatório e tentativas limitadas'),
  daEntrada('/entrar/link', 'token', 'pedir um link de entrada novo (`npm run entrar`)'),
  daEntrada('/sair', 'cookie', 'encerrar a sessão deste navegador'),
  daEntrada('/bilhete', 'cookie', 'pedir um endereço de 60 segundos para um artefato ou um anexo (imagem, quadro e link não mandam cabeçalho)'),
  daEntrada('/sair/todos', 'token', 'encerrar todas as sessões (`npm run entrar -- --sair-de-todos`)'),
  // ---------- a tabela do http.ts, na ordem dela ----------
  api('GET', '/saude', 'saúde do servidor'),
  api('GET', '/versao', 'a versão do Quadro desta máquina'),
  api('POST', '/versao/atualizar', '"Atualizar" o Quadro (roda código novo)'),
  api('GET', '/avisos', 'os avisos do que precisa da pessoa'),
  api('GET', '/quadro', 'o quadro'),
  api('GET', '/arquivo', 'o arquivo dos assuntos'),
  api('GET', '/issues', 'issues e PRs'),
  api('GET', '/issues/ler', 'o autor e o texto de uma issue, para mostrar antes de abrir um assunto dela'),
  api('POST', '/posicoes', 'mover cartões'),
  api('POST', '/posicoes/limpar', 'limpar as posições'),
  api('GET', '/assuntos/:id', 'o assunto'),
  api('GET', '/assuntos/:id/fio', 'a conversa do assunto'),
  api('GET', '/assuntos/:id/abas', 'as abas Decisões e Artefatos da conversa (só leitura)'),
  soLocal('GET', '/assuntos/:id/artefato', 'os bytes de um artefato da conversa, com a política própria (sandbox, sem rede)'),
  api('POST', '/assuntos/:id/objetivo', 'fixar o objetivo'),
  api('POST', '/assuntos/:id/titulo', 'editar o título'),
  api('POST', '/assuntos/:id/pai', 'definir o pai'),
  api('POST', '/assuntos/:id/cor', 'a cor do assunto'),
  api('POST', '/assuntos/:id/issue', 'a issue do assunto'),
  soLocal('POST', '/regioes/cor', 'a cor do grupo'),
  api('POST', '/assuntos/:id/continuar', '"Continuar em outra conta"'),
  api('POST', '/assuntos/:id/assumir', '"Continuar aqui": a conversa aberta por fora passa a ser conduzida pelo Quadro'),
  api('POST', '/assuntos/:id/continuar-aqui', '"Continuar aqui" numa conta que a pessoa escolheu: copia a conversa de fora para ela e o Quadro conduz a cópia'),
  api('POST', '/assuntos/:id/abrir-terminal', '"Abrir no terminal"'),
  api('POST', '/assuntos/:id/abrir-app', '"Abrir no app do Claude"'),
  api('POST', '/assuntos/:id/fechar/simular', '"Fechar assunto": o plano'),
  api('POST', '/assuntos/:id/fechar/confirmar', '"Fechar assunto": confirmar'),
  api('POST', '/assuntos/:id/reabrir', 'reabrir o assunto'),
  // As contas API: a chave da API não viaja. Só o quadro desta máquina; nem o par, nem o repasse.
  soLocal('GET', '/contas-api', 'as contas API desta máquina (o gasto e o teto; nunca a chave)'),
  soLocal('POST', '/contas-api', '"Conectar conta API" (grava a chave no arquivo dela)'),
  soLocal('POST', '/contas-api/:conta', 'mudar o nome ou o teto do mês de uma conta API'),
  soLocal('POST', '/contas-api/:conta/chave', 'trocar a chave de uma conta API'),
  soLocal('POST', '/contas-api/:conta/chave/apagar', 'apagar a chave de uma conta API'),
  soLocal('POST', '/contas-api/:conta/remover', 'remover uma conta API sem conversas'),
  api('GET', '/custos', 'o livro de custos'),
  api('POST', '/custos/exportar', 'exportar o CSV dos custos'),
  api('GET', '/ci', 'o CI à vista: os runs em fila e em andamento dos repositórios com assunto vivo nesta máquina (só leitura)'),
  api('GET', '/novo-assunto', 'as opções do "Novo assunto"'),
  api('POST', '/assuntos', 'criar assunto'),
  api('POST', '/assuntos/:id/mensagem', 'mandar mensagem à sessão (com anexos, só do quadro desta máquina)'),
  soLocal('GET', '/assuntos/:id/anexos', 'os anexos que esperam a próxima mensagem'),
  soLocal('POST', '/assuntos/:id/anexos/:uuid/descartar', 'tirar um anexo que ainda não foi enviado'),
  api('POST', '/assuntos/:id/pergunta-ao-lado', 'a pergunta ao lado (bifurcada, só leitura, fora do fio)'),
  api('POST', '/assuntos/:id/interromper', 'interromper a sessão'),
  api('POST', '/assuntos/:id/tarefas-em-segundo-plano/:tarefa/parar', '"Não precisa mais": pedir ao Claude Code da sessão para parar uma tarefa em segundo plano'),
  api('POST', '/assuntos/:id/permissoes/:pedido', 'responder a um pedido de permissão'),
  api('POST', '/assuntos/:id/filha', 'criar filha'),
  api('POST', '/assuntos/:id/trocar-conta', 'trocar de conta'),
  api('POST', '/assuntos/:id/limite/esperar', '"Esperar até HH:MM": registrar que a pessoa decidiu esperar o limite da conta voltar (só registra a espera)'),
  api('POST', '/assuntos/:id/acordar', '"Acordar quando terminar": a pessoa arma a acordada de uma espera do assunto (CI, revisão, janela da conta ou horário); a mensagem é de texto fixo, do servidor'),
  api('POST', '/assuntos/:id/acordar/desarmar', 'cancelar uma acordada armada, ou dispensar o aviso de que o Quadro não acordou'),
  api('POST', '/assuntos/:id/acordar/ligar', 'ligar ou desligar o acordar neste assunto (desligar cancela as armadas)'),
  api('POST', '/assuntos/:id/sessao', 'modelo e modo da sessão'),
  api('POST', '/assuntos/:id/encerrar', 'encerrar a sessão'),
  api('POST', '/assuntos/:id/promover/plano', '"Promover a escrever": o plano'),
  api('POST', '/assuntos/:id/promover', '"Promover a escrever": confirmar'),
  api('POST', '/assuntos/:id/capitulos', 'novo capítulo'),
  api('POST', '/assuntos/:id/capitulos/:n/titulo', 'o título do capítulo'),
  api('POST', '/assuntos/:id/terminal', 'abrir o terminal do cartão'),
  api('POST', '/assuntos/:id/terminal/entrada', 'teclas no terminal do cartão'),
  api('POST', '/assuntos/:id/terminal/tamanho', 'o tamanho do terminal do cartão'),
  api('POST', '/assuntos/:id/terminal/encerrar', 'encerrar o terminal do cartão'),
  api('POST', '/assuntos/:id/comandos/terminal', '"Rodar no terminal": escrever o comando no terminal de comandos, sem Enter'),
  api('POST', '/assuntos/:id/comandos/terminal/abrir', 'abrir um terminal de comandos do assunto, sem escrever nada nele'),
  api('POST', '/assuntos/:id/comandos/terminal/entrada', '"Rodar no terminal": teclas no terminal de comandos'),
  api('POST', '/assuntos/:id/comandos/terminal/tamanho', '"Rodar no terminal": o tamanho do terminal de comandos'),
  api('POST', '/assuntos/:id/comandos/terminal/encerrar', '"Rodar no terminal": encerrar o terminal de comandos'),
  api('GET', '/cadastro/clone', '"Clonar lá": o clone existe?'),
  api('POST', '/cadastro/clonar-um', '"Clonar lá": clonar um'),
  // A confiança é de quem está nesta máquina: o par não a marca nem a vê.
  soLocal('GET', '/confianca', 'os repositórios em que a pessoa confia'),
  soLocal('POST', '/confianca', '"Você confia nesta pasta?": confiar'),
  soLocal('POST', '/confianca/tirar', 'tirar um repositório da lista de confiança'),
  soLocal('GET', '/maquinas', 'as máquinas pareadas'),
  soLocal('POST', '/maquinas', 'parear uma máquina'),
  soLocal('POST', '/maquinas/codigo', 'o código de pareamento desta máquina'),
  soLocal('POST', '/maquinas/:maquina/esquecer', 'esquecer uma máquina'),
  soLocal('POST', '/maquinas/:maquina/assuntos/:id/abrir-terminal', 'terminal por ssh num assunto de outra máquina'),
  soLocal('POST', '/maquinas/:maquina/assuntos/:id/continuar', '"Continuar em outra conta" noutra máquina'),
  soLocal('POST', '/passar', 'passar um assunto de máquina'),
  soLocal('POST', '/passar/conferir', 'conferir a passagem'),
  // ---------- fluxos (SSE) e bytes, antes da tabela ----------
  fluxo('/eventos', 'os eventos do quadro (SSE)'),
  fluxo('/assuntos/:id/terminal/saida', 'a saída do terminal do cartão (SSE)'),
  fluxo('/assuntos/:id/comandos/terminal/saida', 'a saída do terminal de comandos (SSE)'),
  // Anexos no chat: o arquivo não viaja. Só o quadro desta máquina; nem o par.
  { ...soLocal('POST', '/assuntos/:id/anexos', 'anexar um arquivo à próxima mensagem (bytes, até 10 MB)'), zona: 'fluxo' },
  { ...soLocal('GET', '/assuntos/:id/anexos/:uuid', 'o arquivo de um anexo, para a tela (bytes)'), zona: 'fluxo' },
  // ---------- entre servidores (/par) ----------
  doPar('POST', '/parear', 'trocar o código de uso único pelo token', { semToken: true }),
  doPar('POST', '/esquecer', 'esquecer o próprio token'),
  doPar('GET', '/transcricao/:id', 'passagem: ler a transcrição'),
  doPar('POST', '/transcricao/:id', 'passagem: receber a transcrição'),
  doPar('GET', '/passagem/:id', 'passagem: a situação'),
  doPar('GET', '/passagem/:id/andamento', 'passagem: o andamento'),
  doPar('POST', '/passagem/descrever', 'passagem: descrever'),
  doPar('POST', '/passagem/preparar', 'passagem: preparar'),
  doPar('POST', '/passagem/concluir', 'passagem: concluir'),
  doPar('POST', '/passagem/desfazer', 'passagem: desfazer'),
  doPar('POST', '/passagem/desistir', 'passagem: desistir'),
  doPar('POST', '/passagem/abrir', 'passagem: abrir no destino'),
  doPar('POST', '/retomar', 'passagem: retomar no destino'),
  doPar('POST', '/confirmar', 'passagem: confirmar'),
  doPar('POST', '/terminal/retomar', 'terminal por ssh: os dados para retomar'),
  doPar('POST', '/terminal/continuar', 'terminal por ssh: continuar em outra conta'),
];

/** O caminho com os parâmetros trocados (padrão: o valor canônico de cada um). */
export function instanciar(caminho: string, valor: (nome: string) => string = (n) => PARAMETROS[n] ?? n): string {
  return caminho.replace(/:([a-z]+)/g, (_, nome: string) => valor(nome));
}

/** A expressão do caminho da política: cada `:nome` vale um segmento qualquer (a rota do código é quem é estrita). */
export function expressaoDoCaminho(caminho: string): RegExp {
  const partes = caminho.split(/(:[a-z]+)/).map((p) => (p.startsWith(':') ? '[^/]+' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  return new RegExp(`^${partes.join('')}$`);
}

const SIM = 'sim';
const NAO = '—';

const QUEM_ENTRA = { ninguem: 'sem credencial (a chave do link)', token: 'só o token local', cookie: 'só a sessão do navegador' } as const;

/** O que cada coluna do documento diz de uma entrada. */
export function colunas(e: EntradaDaPolitica): { local: string; par: string } {
  return {
    local: e.quem ? QUEM_ENTRA[e.quem] : e.local ? SIM : NAO,
    par: e.zona === 'par' && e.semToken ? 'sem token (código)' : e.par ? SIM : NAO,
  };
}

const TITULOS: Record<Zona, string> = {
  entrada: 'A entrada do navegador (`/api/…`, só nesta máquina)',
  api: 'A API (`/api/…` no quadro, `/par/api/…` para o par)',
  fluxo: 'Fluxos e bytes (mesmos prefixos da API, atendidos antes da tabela)',
  par: 'Entre servidores (`/par/…`)',
};

/** O documento `docs/seguranca/rotas.md`, gerado desta tabela (`npm run politica-de-rotas`). */
export function documentoDaPolitica(): string {
  const linhas: string[] = [
    '# Quem chega a cada rota do servidor',
    '',
    '<!-- Gerado por `npm run politica-de-rotas` a partir de `servidor/politicaDeRotas.ts`. Não edite à mão. -->',
    '',
    'A política declarada de cada rota do Quadro. O servidor não lê esta tabela: ela é o oráculo dos testes.',
    '`servidor/politicaDeRotas.test.ts` falha quando entra rota no código sem entrada aqui (ou quando o `local` do `http.ts`',
    'diz outra coisa), e `servidor/rotas.propriedades.test.ts` manda milhares de pedidos gerados ao servidor de verdade, em',
    'simular, e confere cada resposta contra a tabela.',
    '',
    '## Quem pede',
    '',
    '- **Local**: quem está nesta máquina, pelo ouvinte em `127.0.0.1`, com uma de duas credenciais: o token local',
    '  (`Authorization: Bearer`, de script) ou a sessão do navegador (o cookie `quadro_app_token` **e** o segredo da página,',
    '  em `X-Quadro-Segredo`); sem nenhuma, ou com metade dela, 401. No `GET` do artefato e do anexo, um bilhete de',
    '  `/api/bilhete` no endereço vale pelo cabeçalho, com o cookie, naquele caminho exato e por 60 segundos. Pedido',
    '  que o navegador diz vir de outro site ou de outra porta (`Sec-Fetch-Site`): 403. `POST` (e o terminal, também na',
    '  leitura) com `Origin` de fora: 403; pelo cookie, `POST` sem `Origin`: 403. Host que não é `127.0.0.1:<porta>` ou',
    '  `localhost:<porta>`: 403. O repasse `/api/m/<máquina>/…` leva qualquer rota da API à outra máquina, com o token do',
    '  par (o par dela decide). Na entrada do navegador, a coluna diz qual das duas credenciais vale.',
    '- **Par**: outro servidor do Quadro, pelo `/par/api/…` (a API sem as rotas só locais, que dão 404) e pelo',
    '  `/par/…`, com o token do pareamento e sem `Origin`. Onde há soquete, só por ele (pela porta TCP, 403).',
    '',
    'Antes de tudo, o alvo do pedido é sempre caminho (`urlDoPedido`): `//x/…` é o caminho `//x/…`, e alvo que não começa',
    'por `/` (a forma absoluta, de proxy) dá 400. Sem `Host`, o próprio Node dá 400.',
    '',
    '## O que a resposta pode ser',
    '',
    '- Toda resposta de `/api` e `/par` é dado, nunca página: leva a política `default-src \'none\'; sandbox`, `nosniff` e',
    '  `Cross-Origin-Resource-Policy: same-origin`. O artefato tem a política dele.',
    '- O que o navegador diz que vai abrir (`Sec-Fetch-Dest`) como documento, quadro, script ou parecido: 403. Só o artefato',
    '  (documento, quadro e imagem) e o anexo (documento e imagem) abrem na tela.',
    '- Do repasse só passam `application/json` e `text/event-stream` e, nas rotas do artefato e do anexo, os tipos que este',
    '  servidor também entrega nelas, sempre com os cabeçalhos daqui (`servidor/repasse.ts`). O resto, e redirecionamento: 502.',
    '',
    '## Como conferir',
    '',
    '```sh',
    'npx vitest run servidor/politicaDeRotas.test.ts servidor/rotas.propriedades.test.ts',
    'npm run politica-de-rotas   # regrava este documento depois de mudar a política',
    '```',
    '',
  ];
  for (const zona of ['entrada', 'api', 'fluxo', 'par'] as const) {
    linhas.push(`## ${TITULOS[zona]}`, '');
    linhas.push('| Método | Caminho | O que é | Local | Par |');
    linhas.push('| --- | --- | --- | --- | --- |');
    for (const e of POLITICA.filter((x) => x.zona === zona)) {
      const c = colunas(e);
      linhas.push(`| ${e.metodo} | \`${e.caminho}\` | ${e.o.replace(/\|/g, '\\|')} | ${c.local} | ${c.par} |`);
    }
    linhas.push('');
  }
  linhas.push(`${POLITICA.length} rotas.`, '');
  return linhas.join('\n');
}
