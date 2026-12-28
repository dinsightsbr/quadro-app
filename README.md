# Quadro

[![CI](https://github.com/dinsightsbr/quadro-app/actions/workflows/ci.yml/badge.svg)](https://github.com/dinsightsbr/quadro-app/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform: macOS and Linux](https://img.shields.io/badge/platform-macOS%20%7C%20Linux-lightgrey.svg)

**English** · [Português (Brasil)](README.pt-BR.md)

A local board, in your browser, that shows your Claude Code conversations and lets you run them.

<p align="center">
  <img src="docs/images/board.png" width="800" alt="The Assuntos screen of Quadro: a map of cards, one per conversation, each with its title, its account and what it is doing now">
</p>

Quadro is a small server (Node, TypeScript) that runs on your computer, plus a web page (React) that
only your computer can open. Each card on the board is an **assunto** ("subject" in Portuguese): one
conversation with Claude Code about one task, with a title, a goal, an account and a state. The app
uses this word everywhere, and so do these documents.

> **Independent project.** Quadro is not affiliated with, supported by or approved by Anthropic.
> Please read [Not affiliated with Anthropic](#not-affiliated-with-anthropic) before you use it.

> **Language:** the interface is in Brazilian Portuguese only. Names of screens and buttons appear
> here as they are in the app, with a translation.

## What it does

- **Espera você (Waiting for you).** The first screen lists only what the sessions need from you: a
  permission, a question, an account limit, an error, or a turn that ended.
- **Assuntos (Subjects).** A map of cards that you arrange, and a view by state. A subject can have
  children, a colour and chapters, and can be closed and reopened.
- **Conversation.** Read and write, attach files, answer questions and permissions, interrupt, follow
  background tasks, and ask something on the side without touching the main conversation. You pick the
  model and the effort. **Continuar aqui** (Continue here) brings in a conversation you started in the
  terminal.
- **Terminals** in the subject's folder, inside the page.
- **Issues e PRs.** Issues, pull requests and CI of the repositories you have cloned on this computer.
  You can open a subject from an issue, after seeing who wrote it and what it says.
- **Contas e custos (Accounts and costs).** How much of each account's limits is used, when they
  reset, and a cost book by subject, account, model and period.
- **Acordar quando terminar (Wake when it finishes).** You click it on a wait, such as the CI of a
  pull request or a time of day. When the wait ends, Quadro sends the session one message with a fixed
  text.
- **Other machines.** See and run the subjects of another computer of yours, over SSH.

<p align="center">
  <img src="docs/images/conversation.png" width="800" alt="A subject open: the conversation, a permission request waiting for an answer, and the message field">
</p>

## What it does not do

- **It doesn't switch accounts by itself.** You choose the account of each subject. When a limit is
  reached, Quadro says when it resets and offers to wait. It doesn't suggest another account.
- **It doesn't approve anything.** A permission request waits for your click, for as long as it takes.
  New subjects start in the mode that asks for permission. If you choose another mode for a subject,
  such as accepting edits, Claude Code applies the rules of that mode.
- **It doesn't read your password or your Claude login.** Signing in is between you and Claude Code.
  The one Anthropic credential Quadro keeps is an API key, and only if you add one.
- **It doesn't open to the network.** The server listens only on `127.0.0.1`.

## Before you start

- **macOS or Linux.** On Windows, it may work inside WSL, but nobody has tested it.
- **Node 24 or later**, and **git**.
- **Claude Code**, installed and signed in. If you haven't signed in yet: `claude auth login`.
- Optional: **[`gh`](https://cli.github.com)**, signed in, for issues, pull requests and CI.
- Optional: **Python 3.9 or later** (`python3`), for the terminals inside the page.

When it starts, Quadro checks these programs and says what is missing and what won't work without it.

## Install and open

```bash
git clone https://github.com/dinsightsbr/quadro-app.git
cd quadro-app
npm ci
npm run build
npm start
```

`npm start` prints a link. Open it in your browser. The link works once and expires in 10 minutes;
after that, this browser stays signed in for 30 days. For a new link, run this in the same folder,
with Quadro running:

```bash
npm run entrar
```

If it says that Quadro isn't running (**está parado**), start it. If `npm start` says that another
program is on the port, it is either Quadro itself, already running, or something else: choose another
port with `QUADRO_PORTA`.

Quadro runs while that terminal is open. To stop it, press Ctrl+C.

To update: `git pull`, `npm ci`, `npm run build`, and start it again.

### Look around without an account

After `npm run build`, this opens Quadro with made-up projects, accounts and machines, in a temporary
folder. It doesn't use your accounts or your conversations:

```bash
npm run demo
```

## First steps

1. **Open Assuntos.** Conversations that Claude Code already has on this computer show up as cards.
2. **Click Novo assunto** (New subject). Write the goal, which is the first message, and type or paste
   the path of the project folder. Choose the account, the model, the effort and the mode. **Pedir
   permissão** (Ask for permission) is the initial mode.
3. **Go do something else.** When the session needs you, it shows up in **Espera você**. You can also
   turn on browser notifications.
4. **Close it when it's done.** Closing first shows which worktrees and branches would be removed and
   which would stay, and why. Nothing is removed before you confirm.

The first time you use a repository, Quadro asks **Você confia nesta pasta?** (Do you trust this folder?) and
shows what the project would run by itself, such as hooks and MCP servers. If the folder came from someone
else and you are not sure, choose **Abrir sem a configuração do projeto** (Open without the project's
settings). [SECURITY.md](SECURITY.md#a-folder-that-came-from-someone-else) has the details.

In a git repository you trust, a new subject gets its own branch and its own
[worktree](https://git-scm.com/docs/git-worktree), in `.claude/worktrees` inside the repository. The
files you have open there are not touched. In a folder without git, the session works directly in it.

## More accounts

With one account, there is nothing to set up: Quadro uses the Claude Code folder, `~/.claude`.

<p align="center">
  <img src="docs/images/accounts.png" width="800" alt="The Contas e custos screen: one row per account, with how much of the 5-hour window and of the week is used and when each one resets">
</p>

**An API key account.** In **Contas e custos**, add an API account, give it a name and a monthly
ceiling in dollars, and paste a key from the [Claude Console](https://platform.claude.com). This is
the way we recommend; [the reason is below](#not-affiliated-with-anthropic). When the spending Quadro
has measured reaches the ceiling, it stops opening sessions and sending messages on that account
until the next month. A turn that is already running can pass it, so set a limit in the Console too.

**Another Claude Code login.** Claude Code keeps one login per configuration folder. Sign in to the
second account in a folder of its own:

```bash
CLAUDE_CONFIG_DIR=~/.claude-work claude auth login
```

Then tell Quadro about the folder, in `~/.config/quadro-app/contas.json`:

```json
{
  "contas": [
    { "nome": "Trabalho", "pasta": "~/.claude-work" }
  ]
}
```

Restart Quadro, and the account appears in **Contas e custos**. The file has names and folders only.
Never put a token in it.

**iSessions (optional, macOS).** If you use [iSessions](https://github.com/dinsightsbr/iSessions-mac),
the menu-bar app that shows the limits of your accounts, Quadro also reads its accounts and its usage
readings. Without it, the usage comes from what Claude Code reports while Quadro's sessions run, so an
account you haven't used in Quadro yet shows no reading.

## Another machine, over SSH

Quadro on this computer can show and run the subjects of another one, such as a Linux server. You need
to reach it with `ssh` using a key loaded in the agent (`ssh-add`), through a `Host` in your
`~/.ssh/config`.

1. **On the other machine**, install Quadro as above and leave it running. Then, in its folder, run:

   ```bash
   npm run parear
   ```

   It prints a code, which works once and expires in 10 minutes, and the path of a socket.
2. **On this computer**, open **Máquinas** (Machines), find **Parear outra máquina** (Pair another
   machine) and fill in the `Host` name, the socket path and the code.

Each machine needs a name of its own. Quadro uses the computer's name; to choose another one, write it in
`~/.config/quadro-app/maquina`, before pairing, and restart Quadro.

> **Pairing is like giving a terminal.** A paired Quadro can run sessions and commands on the other
> machine. Pair only machines that are yours. See [SECURITY.md](SECURITY.md#a-paired-machine).

You can also move a subject to the other machine. That machine has to trust the repository first: answer on
its own page or, on a server without a browser, run `npm run confiar -- <folder>` there.

To move it, Quadro commits the work in progress on the subject's
branch, pushes that branch to the repository's remote, and copies the conversation. Before that, it
shows every commit and every file that would go to the remote, and it refuses if one of them looks like a
secret. If something changes after you saw the list, nothing goes and the new list comes back.

## Where your data is

| What | macOS | Linux |
| --- | --- | --- |
| Titles, goals, positions, costs, attachments, paired machines | `~/Library/Application Support/quadro-app` | `~/.local/share/quadro-app` |
| `contas.json`, the machine's name and the API keys (one file per account) | `~/.config/quadro-app` | the same |
| The socket for paired machines | `~/.quadro-app` | the same |

Your conversations stay where Claude Code saves them, in the folder of each account. Quadro reads them
from there. The exception is an API account: Quadro creates its folder, inside the data folder, and
its conversations are there.

**What leaves your computer.** Quadro has no telemetry. It uses the network through programs you
already have: Claude Code, `gh`, `git` and `ssh`. If you dictate a message, the browser does the
transcription, and some browsers send the audio to their maker. Claude Code has its own
[data usage rules](https://code.claude.com/docs/en/data-usage).

### Remove everything

1. Stop Quadro (Ctrl+C). If you paired machines, choose to forget them in **Máquinas** before that.
2. Delete the data. **This also deletes the conversations of the API accounts.**

   ```bash
   rm -rf ~/Library/Application\ Support/quadro-app   # macOS
   rm -rf ~/.local/share/quadro-app                   # Linux
   rm -rf ~/.config/quadro-app ~/.quadro-app
   ```

3. Delete the `quadro-app` folder you cloned.

Your Claude Code logins and the other conversations stay as they are. So do the branches and worktrees
of subjects you didn't close; `git worktree list`, in each repository, shows them. If you added an API
key only for Quadro, revoke it in the Console.

## Not affiliated with Anthropic

Quadro is an independent project. It is not affiliated with, supported by or approved by Anthropic.
"Claude" and "Claude Code" are Anthropic's trademarks, mentioned here only to say what the app works
with.

Before you use it, you should know that:

- **Quadro runs Claude Code through the Claude Agent SDK.** The SDK belongs to Anthropic and has its
  own license. It is not part of this repository and is not covered by our MIT license: `npm ci`
  downloads it from npm to your computer. The package includes a copy of Claude Code, and Quadro's
  sessions run on it. To use the one you installed, set `QUADRO_CLAUDE` to its full path.
- **Anthropic asks products built with the Agent SDK to use an API key**, and doesn't let their
  developers offer claude.ai login. Quadro has no login of its own: you sign in with Claude Code, outside
  it. The API key account is the way we recommend.
- **If you use a subscription, you answer for the terms of your account.** Quadro works with the login
  Claude Code has on your computer. That describes how it works. It is not a permission.
- **Quadro is not a way around the limits of your plan.** It doesn't rotate accounts, and it doesn't
  pick one because it has room left. Use only accounts that are yours.

This is not legal advice. Read Anthropic's pages and decide for yourself:
[legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) and
[Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview).

## Interface language

The interface is in Brazilian Portuguese only, for now. If you would like to help translate it, open
an issue first, so we can agree on how.

## Development

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the map of the code, the settings and the reasons
behind the main decisions. [CONTRIBUTING.md](CONTRIBUTING.md) says how to set up, test and send a
change.

## Contributing

Contributions are welcome, in English or Portuguese. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and
the [Code of Conduct](CODE_OF_CONDUCT.md). To report a security issue, see [SECURITY.md](SECURITY.md).
Never paste a token or an API key in an issue.

## License

[MIT](LICENSE) © 2026 Data Insights. The dependencies have their own licenses: see
[THIRD_PARTY.md](THIRD_PARTY.md).
