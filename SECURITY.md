# Security Policy

## Supported versions

Quadro is young. Until there is a release, only the `main` branch receives security fixes; after that,
only the latest release does.

| Version | Supported |
| --- | --- |
| 0.1.x | ✅ |

## Reporting a vulnerability

**Please don't open a public issue for security problems.** Report them privately through GitHub: go to
the repository's **Security** tab and click **Report a vulnerability**
([direct link](https://github.com/dinsightsbr/quadro-app/security/advisories/new)).

**Never paste a token or a key**, not even in a private report. That includes an Anthropic API key, the
contents of Claude Code's `.credentials.json`, Quadro's `token-local` file, a sign-in link that still
works, a pairing code, and any `Authorization` or `Cookie` header. Replace it with something like
`<token>`. If one of yours was exposed, revoke it now and don't wait for our answer: an API key in the
Claude Console, a Claude Code login by signing out and in again, and Quadro's browser sessions with
`npm run entrar -- --sair-de-todos`.

Please include the Quadro version or commit, the system, the Node version, what an attacker could do, and
the steps to reproduce. Reports in English or Portuguese are welcome.

We'll acknowledge the report as soon as we can, keep you posted while we investigate, and credit you in
the advisory and the changelog unless you prefer otherwise. Please give us a reasonable time to release a
fix before disclosing the issue.

## Threat model

Quadro runs Claude Code, and Claude Code runs commands on your computer. Whoever controls Quadro can do
what you can do in a terminal. This section says, in plain words, what protects that and what doesn't.

### What the server listens on

- **Only `127.0.0.1`**, port 4327 by default. Other computers on your network can't reach it. Don't put it
  behind a proxy or a public tunnel: it wasn't made for that.
- **A Unix socket** with permission 0600, which only your user can open. It is there for a Quadro paired
  over SSH.

Every request has its `Host` checked, and its `Origin` when there is one, so a site open in your browser
can't read your board or click for you. Requests to `/api` that the browser marks as coming from another
site, or from another port of this computer, are refused. So are the ones it would open as a page, a frame
or a script: `/api` serves data, and only an artifact or an attachment opens on screen.

### How a browser gets in

- When it starts in a terminal, or when you run `npm run entrar`, Quadro makes a link with a random
  256-bit key. The key works **once** and for **10 minutes**. It is in the part of the address after `#`,
  which browsers don't send to servers, and the page erases it from the address bar.
- In exchange, the browser gets two secrets, valid for 30 days: a cookie with a random session id
  (`HttpOnly`, `SameSite=Strict`), and a second 256-bit secret that the page keeps in `localStorage` and
  sends in a header. One without the other opens nothing. The disk has only a hash of each, and there are
  at most 10 sessions.
- An image, a frame or a link can't send a header. For these, the page asks for an address that works for
  60 seconds, only for that file and only with that session's cookie.
- **Sair deste navegador** (Sign out of this browser), in the command palette, ends this one.
  `npm run entrar -- --sair-de-todos` ends all of them and changes the local token.
- `npm run entrar` talks to Quadro only through its socket, and it builds the link itself. With the socket
  turned off (`QUADRO_SOQUETE=0`), only the port is left, and nobody can tell which program answers there:
  the script stops and asks you to confirm with `--confio-na-porta`.

Whoever gets the link before you use it gets in. Don't send it to anyone.

### What a program running as you can already do

Quadro does **not** protect you from a program that runs as your own user. Such a program can read
Quadro's local token (`token-local`) and use the whole API. It can also read your conversations, your API
key files and your SSH keys, and run Claude Code itself, with or without Quadro. The file permissions
(0600) and the local token are there for the **other** users of the same machine. The token changes every
time Quadro starts.

### Other programs on local ports

Browsers don't separate cookies by port. After you sign in, your browser also sends Quadro's cookie to any
other server that you open at `127.0.0.1`, such as a development server. The cookie alone isn't enough:
the second secret is in `localStorage`, which browsers do separate by port.

What this doesn't cover is a program that takes **Quadro's own port** while Quadro is stopped. To the
browser it is the same address, and a Quadro tab left open sends it both secrets. On a machine with other
users, close the tab when you stop Quadro. If `npm start` says that another program is on the port, and it
isn't Quadro, run `npm run entrar -- --sair-de-todos` before you use Quadro again.

### A paired machine

**Pairing is the same as giving a terminal on that machine.** The Quadro that holds the
pairing token can open sessions, answer permissions, use terminals and update Quadro there. If someone
takes over one of the two machines, consider the other one reached too.

- The pairing code works once, expires in 10 minutes, and is cancelled after a few wrong tries.
- The connection goes through your own `ssh`, with your keys and your `~/.ssh/config`. Both ends of the
  tunnel are Unix sockets that only your user can open. There is no local port for another user to take.
- The tokens are in `maquinas.json`, with permission 0600, and never go to the browser.
- What the other machine answers is treated as data. Only JSON and events pass, with headers written by
  this server, so it can't put a page or a script of its own in your browser. A link that points to Quadro
  itself, in a conversation or in a pull request, is shown as text.
- A subject that arrives from another machine always starts in the mode that asks for permission, whatever
  the mode was there. In a repository you trust, the project's settings come from the main checkout of this
  machine, so a branch can't bring new hooks with it.
- To undo it, forget the machine in **Máquinas**. If the other side can't be reached at that moment, the
  token stays valid there: stop Quadro on that machine and delete its `maquinas.json`, which undoes all of
  its pairings.

### A folder that came from someone else

A project can bring programs that run without asking: Claude Code hooks, the servers of `.mcp.json`,
plugins, git hooks and commands in the git configuration. The first time you use a repository, Quadro asks
**Você confia nesta pasta?** (Do you trust this folder?) and lists what it found. Until you answer, nothing
from the project runs.

- **Confiar** (Trust) is valid for the repository and its worktrees. Everything in the project's
  configuration runs as in Claude Code, including what arrives later, for example with a `git pull`.
- **Abrir sem a configuração do projeto** (Open without the project's settings) starts the session in the
  folder itself, with only your own settings and no MCP servers. The session doesn't read the project's
  `CLAUDE.md`, agents or skills either.
- In a repository you don't trust, Quadro runs only `git` commands that read, with hooks, `fsmonitor`,
  filters and the network turned off. A new worktree, a fetch and **Passar** need your trust.
- The answers are in `confianca.json` (0600), by repository. If Quadro can't read the file, no repository is
  trusted. **Máquinas** shows the list and lets you take a repository out of it.
- Only the machine that has the folder can trust it: on its page or, without a browser, with
  `npm run confiar -- <folder>` in its terminal. A paired machine can't.

This is about what runs by itself. It is not a sandbox: a session you open there can still read the files and
run what you approve. **Abrir no app** hands the conversation to the Claude app, which has its own rules, and
a terminal you open in the folder runs your shell as usual.

### Text written by other people

The text of an issue is written by someone else, and in a public repository it can be anyone. It can hide
instructions for the model (*prompt injection*). When you open a subject from an issue, Quadro shows the
author and the text first. It sends the text to the session between marks that say it came from someone
else and isn't your request, and the text can't close those marks by itself.

**This lowers the risk and doesn't remove it.** The model can still follow what it read. The same goes for
files, web pages and command output that a session reads. Keep the mode that asks for permission in these
subjects, and read each command before you approve it.

In the browser, the page's Content Security Policy loads scripts, styles and images only from Quadro
itself, and HTML files made by a session open in a sandbox, without scripts and without network.

### What a permission request shows

A request shows every field of the tool call, whole, with control, invisible and text direction characters
written out (`⟨U+202E⟩`). If something doesn't fit, Quadro says how much is missing and lets you refuse the
request, but not approve it.

### The guard on commands

Quadro refuses a tool call that would change Claude Code's own permission files
(`.claude/settings*.json`) or the list of MCP servers (`.mcp.json`), in every mode, so a session doesn't
raise its own permissions by accident. It follows links before it compares the path. For shell commands, it
looks for patterns in the text.

**It prevents accidents. It is not a sandbox.** A command written to get around it can get around it. What
a session may do depends on the mode you chose, on what you approve and on Claude Code's own rules. To
isolate a session, run Quadro in a container, in a virtual machine or as another user.

### Secrets

- **Your Claude login.** Quadro doesn't read it. It starts Claude Code with the account's folder, and
  Claude Code uses its own login.
- **API keys.** One file per account, with permission 0600, in a folder with permission 0700. The value
  goes only to the environment of that account's sessions. It never goes to the browser, to a log or to
  another machine. The keys are not encrypted on disk.
- **Moving a subject to another machine** makes a commit and pushes the branch. Quadro first lists the
  commits and the files the remote doesn't have yet, including a file that came and went in the commits in
  between, and refuses names that look like secrets (`.env`, `*.pem`, `id_rsa` and others). It checks names,
  not contents. Read the list. What the remote already has comes from the last `git fetch`.

### Updating

**Atualizar** (Update) brings new code from this repository's `main` branch, installs its dependencies and
builds it. It runs only when you click; the **Máquinas** screen only asks the remote, with `git fetch`, if
there is a new version. Updating means trusting this repository and the npm packages in
`package-lock.json`.

## Scope

The areas where a vulnerability would matter most are:

- **Getting in without the link, the cookie or the token**: from another site, from another user of the
  machine or from the network.
- **An action without the click it needs**: a permission approved, an account switched, a message sent.
- **Secrets that leak**: an API key, the local token, a session id or a pairing token in a log, in an
  error, in the page, in the arguments of a process or on another machine.
- **A folder that runs something before the answer**: a hook, an MCP server or a git program of a repository
  the person didn't trust, or a folder that passes for a trusted one.
- **Text that becomes a command**: a title, a path, a host, a branch or an issue that reaches a shell, or
  that runs as code in the page.
- **Leaving the folder**: a path that makes Quadro read, write or delete a file it shouldn't, including
  when it closes a subject or receives one from another machine.
- **Doing more than the pairing allows**, or using a pairing that was forgotten.

Out of scope: what a program that already runs as your user can do; the limits
described above, unless you found a way to make them worse; a model that followed instructions in a text,
when Quadro's marks and permissions worked as described; and vulnerabilities in Claude Code, in the Agent
SDK or in Anthropic's services, which should be reported to Anthropic.
