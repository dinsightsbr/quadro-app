# Quadro

[![CI](https://github.com/dinsightsbr/quadro-app/actions/workflows/ci.yml/badge.svg)](https://github.com/dinsightsbr/quadro-app/actions/workflows/ci.yml)
[![Licença: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Plataforma: macOS e Linux](https://img.shields.io/badge/platform-macOS%20%7C%20Linux-lightgrey.svg)

[English](README.md) · **Português (Brasil)**

Um quadro local, no navegador, que mostra as suas conversas do Claude Code e deixa você conduzi-las.

<p align="center">
  <img src="docs/images/board.png" width="800" alt="A tela Assuntos do Quadro: um mapa de cartões, um por conversa, cada um com o título, a conta e o que está fazendo agora">
</p>

O Quadro é um servidor pequeno (Node, TypeScript) que roda no seu computador, mais uma página (React)
que só o seu computador abre. Cada cartão do quadro é um **assunto**: uma conversa com o Claude Code
sobre uma tarefa, com título, objetivo, conta e estado.

> **Projeto independente.** O Quadro não tem vínculo, apoio nem aprovação da Anthropic. Leia
> [Sem vínculo com a Anthropic](#sem-vínculo-com-a-anthropic) antes de usar.

## O que ele faz

- **Espera você.** A primeira tela lista só o que as sessões precisam de você: uma permissão, uma
  pergunta, um limite de conta, um erro ou um turno que acabou.
- **Assuntos.** Um mapa de cartões que você arruma, e uma vista por estado. Um assunto pode ter filhas,
  cor e capítulos, e pode ser fechado e reaberto.
- **Conversa.** Ler e escrever, anexar arquivos, responder a perguntas e permissões, interromper,
  acompanhar tarefas em segundo plano e perguntar algo ao lado, sem mexer na conversa principal. Você
  escolhe o modelo e o esforço. **Continuar aqui** traz uma conversa que você começou no terminal.
- **Terminais** na pasta do assunto, dentro da página.
- **Issues e PRs.** Issues, pull requests e CI dos repositórios que você tem clonados neste computador.
  Dá para abrir um assunto a partir de uma issue, depois de ver quem a escreveu e o que ela diz.
- **Contas e custos.** Quanto dos limites de cada conta foi usado, quando eles zeram, e um livro de
  custos por assunto, conta, modelo e período.
- **Acordar quando terminar.** Você clica numa espera, como o CI de um pull request ou um horário.
  Quando ela termina, o Quadro manda à sessão uma mensagem de texto fixo.
- **Outras máquinas.** Ver e conduzir os assuntos de outro computador seu, por SSH.

<p align="center">
  <img src="docs/images/conversation.png" width="800" alt="Um assunto aberto: a conversa, um pedido de permissão esperando resposta e o campo de mensagem">
</p>

## O que ele não faz

- **Não troca de conta sozinho.** Você escolhe a conta de cada assunto. Quando um limite acaba, o Quadro
  diz quando ele zera e oferece esperar. Ele não sugere outra conta.
- **Não aprova nada.** Um pedido de permissão espera o seu clique, pelo tempo que for. Assuntos novos
  começam no modo que pede permissão. Se você escolher outro modo para um assunto, como o que aceita
  edições, o Claude Code aplica as regras desse modo.
- **Não lê a sua senha nem o seu login do Claude.** O login é entre você e o Claude Code. A única
  credencial da Anthropic que o Quadro guarda é uma chave de API, e só se você cadastrar uma.
- **Não se abre para a rede.** O servidor escuta só em `127.0.0.1`.

## Antes de começar

- **macOS ou Linux.** No Windows, pode funcionar dentro do WSL, mas ninguém testou.
- **Node 24 ou mais novo** e **git**.
- **Claude Code** instalado e com o login feito. Se ainda não entrou: `claude auth login`.
- Opcional: **[`gh`](https://cli.github.com)**, com login, para issues, pull requests e CI.
- Opcional: **Python 3.9 ou mais novo** (`python3`), para os terminais dentro da página.

Na partida, o Quadro confere esses programas e diz o que falta e o que deixa de funcionar sem ele.

## Instalar e abrir

```bash
git clone https://github.com/dinsightsbr/quadro-app.git
cd quadro-app
npm ci
npm run build
npm start
```

O `npm start` mostra um link. Abra no navegador. O link vale uma vez e vence em 10 minutos; depois
disso, esse navegador continua com acesso por 30 dias. Para um link novo, rode na mesma pasta, com o
Quadro ligado:

```bash
npm run entrar
```

Se ele disser que o Quadro está parado, ligue-o. Se o `npm start` disser que outro programa está na porta,
ou é o próprio Quadro, já ligado, ou é outra coisa: escolha outra porta com `QUADRO_PORTA`.

O Quadro roda enquanto esse terminal estiver aberto. Para parar, aperte Ctrl+C.

Para atualizar: `git pull`, `npm ci`, `npm run build`, e abra de novo.

### Olhar sem ter conta

Depois do `npm run build`, este comando abre o Quadro com projetos, contas e máquinas inventados, numa
pasta temporária. Ele não usa as suas contas nem as suas conversas:

```bash
npm run demo
```

## Primeiros passos

1. **Abra Assuntos.** As conversas que o Claude Code já tem neste computador aparecem como cartões.
2. **Clique em Novo assunto.** Escreva o objetivo, que é a primeira mensagem, e digite ou cole o caminho
   da pasta do projeto. Escolha a conta, o modelo, o esforço e o modo. **Pedir permissão** é o modo
   inicial.
3. **Vá fazer outra coisa.** Quando a sessão precisar de você, ela aparece em **Espera você**. Também dá
   para ligar os avisos do navegador.
4. **Feche quando terminar.** Ao fechar, o Quadro mostra antes quais worktrees e branches sairiam, quais
   ficariam e por quê. Nada sai antes de você confirmar.

Na primeira vez de cada repositório, o Quadro pergunta **Você confia nesta pasta?** e mostra o que o projeto
rodaria sozinho, como hooks e servidores MCP. Se a pasta veio de outra pessoa e você tem dúvida, escolha
**Abrir sem a configuração do projeto**. Os detalhes estão no
[SECURITY.md](SECURITY.md#a-folder-that-came-from-someone-else) (em inglês).

Num repositório git em que você confia, um assunto novo ganha uma branch e um
[worktree](https://git-scm.com/docs/git-worktree) só dele, em `.claude/worktrees`, dentro do
repositório. Os arquivos que você tem abertos ali não são mexidos. Numa pasta sem git, a sessão trabalha
direto nela.

## Várias contas

Com uma conta só, não há o que configurar: o Quadro usa a pasta do Claude Code, `~/.claude`.

<p align="center">
  <img src="docs/images/accounts.png" width="800" alt="A tela Contas e custos: uma linha por conta, com quanto da janela de 5 horas e da semana foi usado e quando cada uma zera">
</p>

**Uma conta por chave de API.** Em **Contas e custos**, adicione uma conta API, dê um nome e um teto por
mês em dólares, e cole uma chave do [Claude Console](https://platform.claude.com). É o caminho que
recomendamos; [o motivo está abaixo](#sem-vínculo-com-a-anthropic). Quando o gasto que o Quadro mediu
chega ao teto, ele para de abrir sessões e de mandar mensagens nessa conta até o mês virar. Um turno que
já está rodando pode passar do teto, então defina também um limite no Console.

**Outro login do Claude Code.** O Claude Code guarda um login por pasta de configuração. Entre na
segunda conta usando uma pasta só dela:

```bash
CLAUDE_CONFIG_DIR=~/.claude-trabalho claude auth login
```

Depois, diga ao Quadro qual é a pasta, em `~/.config/quadro-app/contas.json`:

```json
{
  "contas": [
    { "nome": "Trabalho", "pasta": "~/.claude-trabalho" }
  ]
}
```

Reinicie o Quadro, e a conta aparece em **Contas e custos**. O arquivo só tem nomes e pastas. Nunca
ponha um token nele.

**iSessions (opcional, macOS).** Se você usa o [iSessions](https://github.com/dinsightsbr/iSessions-mac),
o app de barra de menus que mostra os limites das suas contas, o Quadro também lê as contas e as
leituras de uso dele. Sem ele, o uso vem do que o Claude Code informa enquanto as sessões do Quadro
rodam, então uma conta que você ainda não usou no Quadro aparece sem leitura.

## Outra máquina, por SSH

O Quadro deste computador pode mostrar e conduzir os assuntos de outro, como um servidor Linux. Você
precisa alcançá-lo com `ssh` usando uma chave carregada no agente (`ssh-add`), por um `Host` do seu
`~/.ssh/config`.

1. **Na outra máquina**, instale o Quadro como acima e deixe rodando. Depois, na pasta dele, rode:

   ```bash
   npm run parear
   ```

   Ele mostra um código, que vale uma vez e vence em 10 minutos, e o caminho de um soquete.
2. **Neste computador**, abra **Máquinas**, vá até **Parear outra máquina** e preencha o nome do `Host`,
   o caminho do soquete e o código.

Cada máquina precisa de um nome só dela. O Quadro usa o nome do computador; para escolher outro, escreva-o
em `~/.config/quadro-app/maquina`, antes de parear, e reinicie o Quadro.

> **Parear é como dar um terminal.** Um Quadro pareado pode rodar sessões e comandos na outra máquina.
> Só pareie máquinas que são suas. Veja o [SECURITY.md](SECURITY.md#a-paired-machine) (em inglês).

Também dá para passar um assunto para a outra máquina. Ela precisa confiar no repositório antes: responda na
tela dela ou, num servidor sem navegador, rode lá `npm run confiar -- <pasta>`.

Para passar, o Quadro faz um commit do trabalho em andamento
na branch do assunto, envia essa branch para o remoto do repositório e copia a conversa. Antes disso,
ele mostra todos os commits e arquivos que iriam para o remoto, e recusa se algum tiver cara de segredo. Se
algo mudar depois de você ver a lista, nada vai, e a lista nova aparece.

## Onde ficam os seus dados

| O quê | macOS | Linux |
| --- | --- | --- |
| Títulos, objetivos, posições, custos, anexos, máquinas pareadas | `~/Library/Application Support/quadro-app` | `~/.local/share/quadro-app` |
| `contas.json`, o nome da máquina e as chaves de API (um arquivo por conta) | `~/.config/quadro-app` | o mesmo |
| O soquete das máquinas pareadas | `~/.quadro-app` | o mesmo |

As suas conversas ficam onde o Claude Code as grava, na pasta de cada conta. O Quadro as lê de lá. A
exceção é a conta por chave de API: a pasta dela é criada pelo Quadro, dentro da pasta de dados, e as
conversas dela ficam ali.

**O que sai do seu computador.** O Quadro não tem telemetria. Ele usa a rede por meio de programas que
você já tem: o Claude Code, o `gh`, o `git` e o `ssh`. Se você ditar uma mensagem, quem transcreve é o
navegador, e alguns navegadores mandam o áudio para o fabricante deles. O Claude Code tem as
[próprias regras de uso de dados](https://code.claude.com/docs/en/data-usage).

### Remover tudo

1. Pare o Quadro (Ctrl+C). Se você pareou máquinas, mande esquecê-las em **Máquinas** antes disso.
2. Apague os dados. **Isso também apaga as conversas das contas por chave de API.**

   ```bash
   rm -rf ~/Library/Application\ Support/quadro-app   # macOS
   rm -rf ~/.local/share/quadro-app                   # Linux
   rm -rf ~/.config/quadro-app ~/.quadro-app
   ```

3. Apague a pasta `quadro-app` que você clonou.

Os logins do Claude Code e as outras conversas ficam como estão. As branches e os worktrees dos assuntos
que você não fechou também ficam; `git worktree list`, em cada repositório, mostra quais são. Se você
criou uma chave de API só para o Quadro, revogue no Console.

## Sem vínculo com a Anthropic

O Quadro é um projeto independente. Não tem vínculo, apoio nem aprovação da Anthropic. "Claude" e
"Claude Code" são marcas da Anthropic, citadas aqui só para dizer com o que o app funciona.

Antes de usar, saiba que:

- **O Quadro conduz o Claude Code por meio do Claude Agent SDK.** O SDK é da Anthropic e tem licença
  própria. Ele não faz parte deste repositório nem entra na nossa licença MIT: o `npm ci` o baixa do npm
  para o seu computador. O pacote traz uma cópia do Claude Code, e é nela que as sessões do Quadro
  rodam. Para usar a que você instalou, ponha o caminho completo dela em `QUADRO_CLAUDE`.
- **A Anthropic pede que produtos feitos com o Agent SDK usem chave de API**, e não deixa quem os faz
  oferecer login do claude.ai. O Quadro não tem login próprio: você entra pelo Claude Code, fora dele. A
  conta por chave de API é o caminho que recomendamos.
- **Quem usa assinatura responde pelos termos da própria conta.** O Quadro funciona com o login que o
  Claude Code tem no seu computador. Isso descreve como ele funciona. Não é uma permissão.
- **O Quadro não serve para passar dos limites do seu plano.** Ele não reveza contas nem escolhe uma por
  ter folga. Use só contas que são suas.

Isto não é um parecer jurídico. Leia as páginas da Anthropic e decida por você:
[regras e conformidade](https://code.claude.com/docs/en/legal-and-compliance) e
[visão geral do Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview), em inglês.

## Idioma da interface

A interface está só em português do Brasil, por enquanto. Se você quiser ajudar a traduzir, abra uma
issue antes, para combinarmos como.

## Desenvolvimento

O mapa do código, as configurações e os motivos das principais decisões estão, em inglês, em
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). O [CONTRIBUTING.md](CONTRIBUTING.md) diz como preparar o
ambiente, testar e mandar uma mudança.

## Contribuir

Contribuições são bem-vindas, em português ou inglês. Leia o [CONTRIBUTING.md](CONTRIBUTING.md) e o
[Código de Conduta](CODE_OF_CONDUCT.md). Para relatar um problema de segurança, veja o
[SECURITY.md](SECURITY.md). Nunca cole um token nem uma chave de API numa issue.

## Licença

[MIT](LICENSE) © 2026 Data Insights. As dependências têm licenças próprias: veja o
[THIRD_PARTY.md](THIRD_PARTY.md) (em inglês).
