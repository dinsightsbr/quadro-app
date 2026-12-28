# Architecture

Quadro is one Node process and one web page. The process reads the conversations Claude Code saves on
disk, runs sessions through the Claude Agent SDK, and serves the page and a JSON API on `127.0.0.1`. The
page is a React app built by Vite. There is no database and no web framework, and Node runs the server's
TypeScript directly.

This document is the map for contributors: the folders, the path of a message, the rules, the files on
disk, the settings, and the reasons for the main decisions.

## Words used in the code

The code is in Portuguese. These are the words you need to read it:

| Word | Meaning |
| --- | --- |
| *assunto* | A subject: one conversation about one task, shown as a card. Its id is the id of the Claude Code session it started with. |
| *filha*, *pai* | A child subject and its parent. A child starts from a copy of the parent's conversation. |
| *fio* | The thread: the messages and actions of a conversation, as the page shows them. |
| *conta* | An account: one Claude Code configuration folder, with its own login or API key. |
| *turno* | A turn: from your message until Claude stops. |
| *par* | A paired Quadro, on another machine. |
| *dono* | The owner: the person who runs this Quadro. |
| *simular* | Simulation: actions say what they would do and do nothing. |

## Folders

```
servidor/       the server
  main.ts         entry point
  config.ts       every setting, read once from the environment
  app.ts          puts the modules together and holds the state in memory
  http.ts         routes, sign-in, events, static files
  politicaDeRotas.ts  who may call each route (the tests compare it with the code)
  confianca.ts    the repositories the person trusts, and git in the ones they don't
  sessoes/        live sessions: the Agent SDK, permissions, the guard, limits, background tasks
  contas/         accounts, usage readings, API keys
  acoes/          what changes something: new subject, close, continue, move, open a terminal
  abas/           decisions and artifacts of a conversation
  acordar/        "Acordar quando terminar"
  terminal/       terminals inside the page (pty.py is the Python helper)
  maquinas/       pairing, SSH tunnel, routes between two Quadros
  cadastro/       cloning a repository, for a subject that arrives from another machine
compartilhado/  types and pure functions used by the server and by the page
web/            the page (React)
regras/         settings in YAML that the server reads
scripts/        pairing, sign-in link, demo
testes/         fakes and helpers shared by the tests
```

Only `servidor/sessoes/sdk.ts` imports the Agent SDK. The rest of the server talks to an interface, and the
tests put a fake one in its place.

## Flow: reading the board

```
~/.claude/projects/**/*.jsonl ─▶ indice ─▶ quadro ─▶ GET /api/quadro ─▶ page
(and the folder of each account)             ▲              ▲
                                             │              └── events (SSE) say that something changed
      estado.json, live sessions, gh ────────┘
```

1. **Index.** Quadro looks for the conversation files in the folder of each account. It only reads them. A
   file that didn't change isn't read again, and one that grew is read from where it stopped.
2. **Board.** Each conversation becomes a card, joined with what Quadro knows about it: the title you gave
   it, its position, its parent, its pull requests, and what its session is doing now.
3. **Page.** The page asks for `/api/quadro` and keeps an event stream open to know when to ask again. The
   **Espera você** screen is made in the page, from the same answer.

The format of the conversation files is internal to Claude Code and can change. The reader ignores lines
it doesn't understand.

## Flow: one message

1. The page sends `POST /api/assuntos/:id/mensagem`.
2. The server opens the session if it isn't open, in the subject's folder. The environment has the
   account's folder in `CLAUDE_CONFIG_DIR` and none of the `ANTHROPIC_*` and `CLAUDE*` variables of the
   server. For an API account, it also has that account's key.
3. The Agent SDK runs Claude Code. What it answers goes to the page as events, as it arrives.
4. Before each tool call, the **guard** (`sessoes/guarda.ts`) can refuse it. It never approves.
5. If the permission mode says to ask, the call becomes a card in the page and waits. Only an answer from
   the person releases it.
6. At the end of the turn, Quadro records time, tokens and cost. Without a new message for some time, the
   session's process is closed. The conversation is on disk, and the next message resumes it.

Quadro adds a fixed text to Claude Code's instructions, in the sessions it runs. It tells the model how to
register a decision, a question with options, an artifact or a wait, which Quadro shows as such. It is
`INSTRUCAO_DE_REGISTRO`, in `compartilhado/abasDaConversa.ts`.

## Rules

### What needs a click

Approving a permission, answering a question, switching or continuing in another account, moving a
subject, closing it, and updating Quadro. Actions that delete or move something show a plan first. If the
situation changed after you saw the plan, nothing is done and a new plan comes back.

**Acordar quando terminar** is the one case in which Quadro sends a message later, and it is armed by a
click on each wait. The message is a fixed text. It doesn't approve permissions, answer questions or switch
accounts, and there is a limit per day for each subject (`regras/acordar.yml`).

### Trusted repositories

An action in a repository without an answer comes back with `confianca`: what the folder would run by itself.
Nothing was done, and the page asks. `servidor/confianca.ts` decides two things:

- **Sessions.** Every session says which settings it reads (`projeto`, in `sessoes/sdk.ts`). Without trust,
  they are only the person's own, and no MCP server is loaded. A test reads the code and fails if a call to the
  SDK leaves this out.
- **git.** All the `git` commands of the server go through one function. In a folder without trust it lets only
  reading commands through, with the programs of the repository turned off.

A repository is identified by its common git folder, found on disk without running `git`. A `.git` file that
points to a trusted repository isn't enough: that repository has to know the worktree.

### Account limits

The usage of an account comes from the limit events Claude Code sends during a session, saved in
`uso.jsonl`, and from iSessions' readings, if it is installed. The newest reading wins. A window whose
reset time has passed counts as zero. An account without a reading shows as unknown, never as free.

When a turn is cut by a limit, the subject says when the limit resets and offers **Esperar até** (Wait
until). Waiting only records your choice.

For an API account, Quadro adds up the cost Claude Code reported in the month. At the ceiling, or if it
can't read how much was spent, it doesn't open sessions or send messages on that account. Anthropic's
Console has the amount that is charged.

### Closing a subject

Only a clean worktree is removed, with `git worktree remove` and never `--force`. A branch is deleted with
`git branch -d` and never `-D`, and a remote branch only if its pull request was merged. The main checkout
always stays, and so does a worktree with a Claude Code process inside. When Quadro can't check something,
it keeps it.

### Moving a subject to another machine

The two machines never own the same session. The person sees every commit and file that would go to the
remote (`acoes/oQueVai.ts`), and the confirmation carries a signature of that list, contents included. The
source locks the subject, ends the session and checks the signature again. Then it commits the work in
progress and pushes only the subject's branch, at the commit it checked, without `--force`. The destination receives the
conversation, recreates the worktree and stays locked until the source confirms. If an answer is lost,
nobody is released by guessing.

Both machines need the person's trust in the repository, and the trust doesn't travel. The mode doesn't
either: the subject arrives in the mode that asks for permission. A session in a branch that came from
another machine reads the project's settings from the main checkout (`projectConfigRoot`).

## Access

| Who | How it gets in | Where |
| --- | --- | --- |
| The browser | Link that works once, then a session: a cookie (`quadro_app_token`) and a secret in a header (`X-Quadro-Segredo`) | `/api`, on `127.0.0.1` |
| A script of this machine | Local token, in `Authorization: Bearer`, read from a 0600 file | `/api`, on the Unix socket |
| A paired Quadro | Pairing token, through an SSH tunnel to the Unix socket | `/par` |

- `Host` is always checked. A `POST` with the cookie needs the right `Origin`. Requests that the browser
  marks as `cross-site` or `same-site` are refused in `/api`.
- The page has one function that makes requests, `web/src/comum/pedirApi.ts`, and it adds the secret. The
  event stream is read from the body of a `fetch` (`comum/fluxo.ts`), because `EventSource` can't send
  headers. Images, frames and links use an address with a ticket that works for 60 seconds
  (`comum/bytes.tsx`). A test fails if the page calls `fetch` anywhere else.
- `/par` refuses any request that has an `Origin`: no browser goes in there.
- The pairing token never goes to the browser. The page asks its own server, which forwards the request.
  From the answer, only the status and the body pass, and only if it is JSON or events (`repasse.ts`).
- Every answer of `/api` and `/par` has the policy `default-src 'none'; sandbox`. Except for artifacts and
  attachments, a request that the browser would open as a page, a frame or a script (`Sec-Fetch-Dest`) is
  refused.

[SECURITY.md](../SECURITY.md) has the threat model, including what these checks don't cover.

## Data on disk

In the data folder: `~/Library/Application Support/quadro-app` on macOS, `~/.local/share/quadro-app` on
Linux (or `$XDG_DATA_HOME/quadro-app`).

| File | What it has |
| --- | --- |
| `estado.json` | What you did with each subject: title, goal, position, colour, parent, chapters, account |
| `medidas/` | Time, tokens and cost of each turn; most of the cost book comes from here |
| `uso.jsonl` | Usage readings of the accounts |
| `contas-api.json` | Name and ceiling of each API account. Never the key |
| `contas-api/` | The Claude Code folder of each API account, **with its conversations** |
| `anexos/` | Files you attached |
| `custos/` | The CSV files you exported from the cost book |
| `perguntas-ao-lado/` | The cost of the questions asked on the side |
| `clones.json` | The repositories Quadro knows on this machine |
| `confianca.json` | The repositories you trust (0600) |
| `maquinas.json` | Paired machines and their tokens (0600) |
| `tuneis/` | This side of the SSH tunnels: one socket per open tunnel (folder 0700) |
| `token-local` | The local token (0600). A new one each time Quadro starts |
| `sessoes-do-navegador.json` | A hash of the two secrets of each browser session, never the secrets (0600) |
| `acoes.log` | The actions Quadro did, without the text of the conversations |
| `avisos.jsonl` | The last notifications |
| `cache/` | The index of the conversations. It can be deleted |

Outside it, on both systems:

- `~/.config/quadro-app` (or `$XDG_CONFIG_HOME/quadro-app`) has what you configure: `contas.json`, the
  machine's name in `maquina`, and the API keys in `chaves/` (folder 0700, files 0600);
- `~/.quadro-app/quadro.sock` is the socket (0600). It isn't in the data folder because the SSH tunnel
  doesn't accept a path with spaces, as "Application Support" has.

## Settings

All of them are environment variables, read by `servidor/config.ts` when the server starts. These are the
ones you may need; the file has the others.

| Variable | What it does | Default |
| --- | --- | --- |
| `QUADRO_PORTA` | Port on `127.0.0.1` | `4327` |
| `QUADRO_DADOS` | Data folder | see above |
| `QUADRO_CONTAS` | Path of `contas.json` | see above |
| `QUADRO_MAQUINA` | Name of this machine on the board and in pairing | the file `maquina`, or the host name |
| `QUADRO_CLAUDE` | Full path of the `claude` that runs the sessions | the one in the SDK package |
| `QUADRO_TERMINAL` | Terminal app opened on macOS: `Terminal` or `iTerm` | `Terminal` |
| `QUADRO_SOQUETE` | Full path of the socket; `1` for the default path, `0` to turn it off (then `npm run entrar` needs `--confio-na-porta`) | see above; off with `QUADRO_SIMULAR=1` |
| `QUADRO_REGRAS_ACORDAR` | Path of the rules of **Acordar quando terminar**; `0` turns it off | `regras/acordar.yml` |
| `QUADRO_ISESSIONS` | Folder of iSessions' data; `0` ignores it | where iSessions keeps it |
| `QUADRO_OCIOSA_MIN` | Minutes without a message until a session's process is closed; `0` never closes it | `20` |
| `QUADRO_DIAS` | Days without activity after which a card is hidden | `14` |
| `QUADRO_SIMULAR` | `1`: actions only say what they would do | off |

## Design decisions

- **The conversation files belong to Claude Code.** Quadro doesn't edit them. Continuing in another account
  or on another machine works on a copy. So Quadro can stop or be removed, and `claude --resume` still
  works.
- **No approval by default.** A permission without an answer waits. There is no timer that approves, and the
  mode that skips all permissions isn't offered.
- **"I don't know" is an answer.** When `gh` doesn't respond, a process can't be checked or a reading is
  missing, the screen says so, and what depends on it doesn't go ahead.
- **Accounts by hand.** Quadro never picks an account because it has room left. It isn't meant to go past
  the limits of a plan.
- **The browser session isn't the local token.** If a session leaks, ending it is enough, and the token
  used by scripts doesn't change.
- **Two secrets for one session.** Browsers send a cookie to every port of `127.0.0.1`, so another local
  server can see it. `localStorage` is separated by port, and the cookie opens nothing without the secret
  kept there.
- **A Unix socket for pairing.** On a machine with other users, all of them can reach `127.0.0.1`. Only you
  can open a 0600 socket. The SSH tunnel goes from a socket here to a socket there (`ssh -N -L`). If the
  path in the data folder is too long, or has a space, as on macOS, the socket here goes to a temporary
  folder that only you can open.
- **Python for the terminal.** A pseudoterminal needs native code. Python's standard library has it, and so
  Quadro has no native module to compile. Without `python3`, only the terminals inside the page stop
  working.
- **Processes without a shell.** `git`, `gh`, `ssh` and `claude` are started with lists of arguments. A host
  is only the simple name of a `Host` in `~/.ssh/config`, so it can't become an option of `ssh`.
- **Pure functions in `compartilhado/`.** The rules shown on screen and applied by the server are the same
  code, and most tests need neither a server nor a browser.

## Testing

```bash
npm run build
npm test
```

The tests need no account and no network. Files called `*.test.ts` sit next to the code they test, and
`http.*.test.ts` and `*.app.test.ts` start a real server with a fake SDK and temporary folders. The page is
tested with jsdom. CI runs the build and the tests on Linux and macOS, with Node 24 and 26, for every push
and pull request to `main`.
