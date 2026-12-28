# Quem chega a cada rota do servidor

<!-- Gerado por `npm run politica-de-rotas` a partir de `servidor/politicaDeRotas.ts`. Não edite à mão. -->

A política declarada de cada rota do Quadro. O servidor não lê esta tabela: ela é o oráculo dos testes.
`servidor/politicaDeRotas.test.ts` falha quando entra rota no código sem entrada aqui (ou quando o `local` do `http.ts`
diz outra coisa), e `servidor/rotas.propriedades.test.ts` manda milhares de pedidos gerados ao servidor de verdade, em
simular, e confere cada resposta contra a tabela.

## Quem pede

- **Local**: quem está nesta máquina, pelo ouvinte em `127.0.0.1`, com uma de duas credenciais: o token local
  (`Authorization: Bearer`, de script) ou a sessão do navegador (o cookie `quadro_app_token` **e** o segredo da página,
  em `X-Quadro-Segredo`); sem nenhuma, ou com metade dela, 401. No `GET` do artefato e do anexo, um bilhete de
  `/api/bilhete` no endereço vale pelo cabeçalho, com o cookie, naquele caminho exato e por 60 segundos. Pedido
  que o navegador diz vir de outro site ou de outra porta (`Sec-Fetch-Site`): 403. `POST` (e o terminal, também na
  leitura) com `Origin` de fora: 403; pelo cookie, `POST` sem `Origin`: 403. Host que não é `127.0.0.1:<porta>` ou
  `localhost:<porta>`: 403. O repasse `/api/m/<máquina>/…` leva qualquer rota da API à outra máquina, com o token do
  par (o par dela decide). Na entrada do navegador, a coluna diz qual das duas credenciais vale.
- **Par**: outro servidor do Quadro, pelo `/par/api/…` (a API sem as rotas só locais, que dão 404) e pelo
  `/par/…`, com o token do pareamento e sem `Origin`. Onde há soquete, só por ele (pela porta TCP, 403).

Antes de tudo, o alvo do pedido é sempre caminho (`urlDoPedido`): `//x/…` é o caminho `//x/…`, e alvo que não começa
por `/` (a forma absoluta, de proxy) dá 400. Sem `Host`, o próprio Node dá 400.

## O que a resposta pode ser

- Toda resposta de `/api` e `/par` é dado, nunca página: leva a política `default-src 'none'; sandbox`, `nosniff` e
  `Cross-Origin-Resource-Policy: same-origin`. O artefato tem a política dele.
- O que o navegador diz que vai abrir (`Sec-Fetch-Dest`) como documento, quadro, script ou parecido: 403. Só o artefato
  (documento, quadro e imagem) e o anexo (documento e imagem) abrem na tela.
- Do repasse só passam `application/json` e `text/event-stream` e, nas rotas do artefato e do anexo, os tipos que este
  servidor também entrega nelas, sempre com os cabeçalhos daqui (`servidor/repasse.ts`). O resto, e redirecionamento: 502.

## Como conferir

```sh
npx vitest run servidor/politicaDeRotas.test.ts servidor/rotas.propriedades.test.ts
npm run politica-de-rotas   # regrava este documento depois de mudar a política
```

## A entrada do navegador (`/api/…`, só nesta máquina)

| Método | Caminho | O que é | Local | Par |
| --- | --- | --- | --- | --- |
| POST | `/entrar` | trocar a chave do link (um uso, 10 minutos) por uma sessão do navegador; `Origin` obrigatório e tentativas limitadas | sem credencial (a chave do link) | — |
| POST | `/entrar/link` | pedir um link de entrada novo (`npm run entrar`) | só o token local | — |
| POST | `/sair` | encerrar a sessão deste navegador | só a sessão do navegador | — |
| POST | `/bilhete` | pedir um endereço de 60 segundos para um artefato ou um anexo (imagem, quadro e link não mandam cabeçalho) | só a sessão do navegador | — |
| POST | `/sair/todos` | encerrar todas as sessões (`npm run entrar -- --sair-de-todos`) | só o token local | — |

## A API (`/api/…` no quadro, `/par/api/…` para o par)

| Método | Caminho | O que é | Local | Par |
| --- | --- | --- | --- | --- |
| GET | `/saude` | saúde do servidor | sim | sim |
| GET | `/versao` | a versão do Quadro desta máquina | sim | sim |
| POST | `/versao/atualizar` | "Atualizar" o Quadro (roda código novo) | sim | sim |
| GET | `/avisos` | os avisos do que precisa da pessoa | sim | sim |
| GET | `/quadro` | o quadro | sim | sim |
| GET | `/arquivo` | o arquivo dos assuntos | sim | sim |
| GET | `/issues` | issues e PRs | sim | sim |
| GET | `/issues/ler` | o autor e o texto de uma issue, para mostrar antes de abrir um assunto dela | sim | sim |
| POST | `/posicoes` | mover cartões | sim | sim |
| POST | `/posicoes/limpar` | limpar as posições | sim | sim |
| GET | `/assuntos/:id` | o assunto | sim | sim |
| GET | `/assuntos/:id/fio` | a conversa do assunto | sim | sim |
| GET | `/assuntos/:id/abas` | as abas Decisões e Artefatos da conversa (só leitura) | sim | sim |
| GET | `/assuntos/:id/artefato` | os bytes de um artefato da conversa, com a política própria (sandbox, sem rede) | sim | — |
| POST | `/assuntos/:id/objetivo` | fixar o objetivo | sim | sim |
| POST | `/assuntos/:id/titulo` | editar o título | sim | sim |
| POST | `/assuntos/:id/pai` | definir o pai | sim | sim |
| POST | `/assuntos/:id/cor` | a cor do assunto | sim | sim |
| POST | `/assuntos/:id/issue` | a issue do assunto | sim | sim |
| POST | `/regioes/cor` | a cor do grupo | sim | — |
| POST | `/assuntos/:id/continuar` | "Continuar em outra conta" | sim | sim |
| POST | `/assuntos/:id/assumir` | "Continuar aqui": a conversa aberta por fora passa a ser conduzida pelo Quadro | sim | sim |
| POST | `/assuntos/:id/continuar-aqui` | "Continuar aqui" numa conta que a pessoa escolheu: copia a conversa de fora para ela e o Quadro conduz a cópia | sim | sim |
| POST | `/assuntos/:id/abrir-terminal` | "Abrir no terminal" | sim | sim |
| POST | `/assuntos/:id/abrir-app` | "Abrir no app do Claude" | sim | sim |
| POST | `/assuntos/:id/fechar/simular` | "Fechar assunto": o plano | sim | sim |
| POST | `/assuntos/:id/fechar/confirmar` | "Fechar assunto": confirmar | sim | sim |
| POST | `/assuntos/:id/reabrir` | reabrir o assunto | sim | sim |
| GET | `/contas-api` | as contas API desta máquina (o gasto e o teto; nunca a chave) | sim | — |
| POST | `/contas-api` | "Conectar conta API" (grava a chave no arquivo dela) | sim | — |
| POST | `/contas-api/:conta` | mudar o nome ou o teto do mês de uma conta API | sim | — |
| POST | `/contas-api/:conta/chave` | trocar a chave de uma conta API | sim | — |
| POST | `/contas-api/:conta/chave/apagar` | apagar a chave de uma conta API | sim | — |
| POST | `/contas-api/:conta/remover` | remover uma conta API sem conversas | sim | — |
| GET | `/custos` | o livro de custos | sim | sim |
| POST | `/custos/exportar` | exportar o CSV dos custos | sim | sim |
| GET | `/ci` | o CI à vista: os runs em fila e em andamento dos repositórios com assunto vivo nesta máquina (só leitura) | sim | sim |
| GET | `/novo-assunto` | as opções do "Novo assunto" | sim | sim |
| POST | `/assuntos` | criar assunto | sim | sim |
| POST | `/assuntos/:id/mensagem` | mandar mensagem à sessão (com anexos, só do quadro desta máquina) | sim | sim |
| GET | `/assuntos/:id/anexos` | os anexos que esperam a próxima mensagem | sim | — |
| POST | `/assuntos/:id/anexos/:uuid/descartar` | tirar um anexo que ainda não foi enviado | sim | — |
| POST | `/assuntos/:id/pergunta-ao-lado` | a pergunta ao lado (bifurcada, só leitura, fora do fio) | sim | sim |
| POST | `/assuntos/:id/interromper` | interromper a sessão | sim | sim |
| POST | `/assuntos/:id/tarefas-em-segundo-plano/:tarefa/parar` | "Não precisa mais": pedir ao Claude Code da sessão para parar uma tarefa em segundo plano | sim | sim |
| POST | `/assuntos/:id/permissoes/:pedido` | responder a um pedido de permissão | sim | sim |
| POST | `/assuntos/:id/filha` | criar filha | sim | sim |
| POST | `/assuntos/:id/trocar-conta` | trocar de conta | sim | sim |
| POST | `/assuntos/:id/limite/esperar` | "Esperar até HH:MM": registrar que a pessoa decidiu esperar o limite da conta voltar (só registra a espera) | sim | sim |
| POST | `/assuntos/:id/acordar` | "Acordar quando terminar": a pessoa arma a acordada de uma espera do assunto (CI, revisão, janela da conta ou horário); a mensagem é de texto fixo, do servidor | sim | sim |
| POST | `/assuntos/:id/acordar/desarmar` | cancelar uma acordada armada, ou dispensar o aviso de que o Quadro não acordou | sim | sim |
| POST | `/assuntos/:id/acordar/ligar` | ligar ou desligar o acordar neste assunto (desligar cancela as armadas) | sim | sim |
| POST | `/assuntos/:id/sessao` | modelo e modo da sessão | sim | sim |
| POST | `/assuntos/:id/encerrar` | encerrar a sessão | sim | sim |
| POST | `/assuntos/:id/promover/plano` | "Promover a escrever": o plano | sim | sim |
| POST | `/assuntos/:id/promover` | "Promover a escrever": confirmar | sim | sim |
| POST | `/assuntos/:id/capitulos` | novo capítulo | sim | sim |
| POST | `/assuntos/:id/capitulos/:n/titulo` | o título do capítulo | sim | sim |
| POST | `/assuntos/:id/terminal` | abrir o terminal do cartão | sim | sim |
| POST | `/assuntos/:id/terminal/entrada` | teclas no terminal do cartão | sim | sim |
| POST | `/assuntos/:id/terminal/tamanho` | o tamanho do terminal do cartão | sim | sim |
| POST | `/assuntos/:id/terminal/encerrar` | encerrar o terminal do cartão | sim | sim |
| POST | `/assuntos/:id/comandos/terminal` | "Rodar no terminal": escrever o comando no terminal de comandos, sem Enter | sim | sim |
| POST | `/assuntos/:id/comandos/terminal/abrir` | abrir um terminal de comandos do assunto, sem escrever nada nele | sim | sim |
| POST | `/assuntos/:id/comandos/terminal/entrada` | "Rodar no terminal": teclas no terminal de comandos | sim | sim |
| POST | `/assuntos/:id/comandos/terminal/tamanho` | "Rodar no terminal": o tamanho do terminal de comandos | sim | sim |
| POST | `/assuntos/:id/comandos/terminal/encerrar` | "Rodar no terminal": encerrar o terminal de comandos | sim | sim |
| GET | `/cadastro/clone` | "Clonar lá": o clone existe? | sim | sim |
| POST | `/cadastro/clonar-um` | "Clonar lá": clonar um | sim | sim |
| GET | `/confianca` | os repositórios em que a pessoa confia | sim | — |
| POST | `/confianca` | "Você confia nesta pasta?": confiar | sim | — |
| POST | `/confianca/tirar` | tirar um repositório da lista de confiança | sim | — |
| GET | `/maquinas` | as máquinas pareadas | sim | — |
| POST | `/maquinas` | parear uma máquina | sim | — |
| POST | `/maquinas/codigo` | o código de pareamento desta máquina | sim | — |
| POST | `/maquinas/:maquina/esquecer` | esquecer uma máquina | sim | — |
| POST | `/maquinas/:maquina/assuntos/:id/abrir-terminal` | terminal por ssh num assunto de outra máquina | sim | — |
| POST | `/maquinas/:maquina/assuntos/:id/continuar` | "Continuar em outra conta" noutra máquina | sim | — |
| POST | `/passar` | passar um assunto de máquina | sim | — |
| POST | `/passar/conferir` | conferir a passagem | sim | — |

## Fluxos e bytes (mesmos prefixos da API, atendidos antes da tabela)

| Método | Caminho | O que é | Local | Par |
| --- | --- | --- | --- | --- |
| GET | `/eventos` | os eventos do quadro (SSE) | sim | sim |
| GET | `/assuntos/:id/terminal/saida` | a saída do terminal do cartão (SSE) | sim | sim |
| GET | `/assuntos/:id/comandos/terminal/saida` | a saída do terminal de comandos (SSE) | sim | sim |
| POST | `/assuntos/:id/anexos` | anexar um arquivo à próxima mensagem (bytes, até 10 MB) | sim | — |
| GET | `/assuntos/:id/anexos/:uuid` | o arquivo de um anexo, para a tela (bytes) | sim | — |

## Entre servidores (`/par/…`)

| Método | Caminho | O que é | Local | Par |
| --- | --- | --- | --- | --- |
| POST | `/parear` | trocar o código de uso único pelo token | — | sem token (código) |
| POST | `/esquecer` | esquecer o próprio token | — | sim |
| GET | `/transcricao/:id` | passagem: ler a transcrição | — | sim |
| POST | `/transcricao/:id` | passagem: receber a transcrição | — | sim |
| GET | `/passagem/:id` | passagem: a situação | — | sim |
| GET | `/passagem/:id/andamento` | passagem: o andamento | — | sim |
| POST | `/passagem/descrever` | passagem: descrever | — | sim |
| POST | `/passagem/preparar` | passagem: preparar | — | sim |
| POST | `/passagem/concluir` | passagem: concluir | — | sim |
| POST | `/passagem/desfazer` | passagem: desfazer | — | sim |
| POST | `/passagem/desistir` | passagem: desistir | — | sim |
| POST | `/passagem/abrir` | passagem: abrir no destino | — | sim |
| POST | `/retomar` | passagem: retomar no destino | — | sim |
| POST | `/confirmar` | passagem: confirmar | — | sim |
| POST | `/terminal/retomar` | terminal por ssh: os dados para retomar | — | sim |
| POST | `/terminal/continuar` | terminal por ssh: continuar em outra conta | — | sim |

106 rotas.
