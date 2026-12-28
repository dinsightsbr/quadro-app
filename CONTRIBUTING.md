# Contributing to Quadro

Thanks for your interest in Quadro! Bug reports, ideas, fixes and translations are all welcome. You can
write in **English or Portuguese**.

By participating you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

> **Never paste a token, an API key, a sign-in link, an e-mail address or a real conversation** in an
> issue, a pull request, a test or a screenshot. If a key was exposed, revoke it now.

## Ways to help

- **Report a bug** with the [bug report form](https://github.com/dinsightsbr/quadro-app/issues/new?template=bug_report.yml).
  Include the commit, your system, the Node version and the steps to reproduce.
- **Suggest a feature** with the [feature request form](https://github.com/dinsightsbr/quadro-app/issues/new?template=feature_request.yml).
  For anything large, please open an issue to discuss it before writing code.
- **Translate the interface.** It is in Brazilian Portuguese only, and the texts are still in the code.
  Open an issue first, so we can agree on the approach.
- **Try it on Linux distributions and on WSL**, and tell us what happened.
- **Security issues** go through private reporting, not public issues: see [SECURITY.md](SECURITY.md).

## What Quadro will not do

These limits are on purpose. Please don't send changes that make it:

- switch accounts by itself, rotate them, or suggest another one when a limit is reached;
- approve a permission or answer a question without a click;
- offer Claude Code's mode that skips all permissions;
- read, copy or store a Claude login, or ask for a subscription token;
- listen on anything other than `127.0.0.1` and its own Unix socket;
- collect any kind of telemetry.

## Setting up

You need Node 24 or later, `git` and, for the terminal tests, `python3` 3.9 or later. You don't need a
Claude account to work on the interface.

```bash
git clone https://github.com/dinsightsbr/quadro-app.git
cd quadro-app
npm ci
npm run build
npm run demo        # made-up data, in a temporary folder
```

| Command | What it does |
| --- | --- |
| `npm start` | runs Quadro with your real accounts and conversations |
| `npm run demo` | runs it with made-up data |
| `npm run build` | checks the types of the server and of the page, and builds the page into `dist/web` |
| `npm test` | runs all the tests |
| `npx vitest run servidor/estado.test.ts` | runs one test file |
| `npm run dev:servidor` | runs the server in simulation (`QUADRO_SIMULAR=1`: actions only say what they would do) and restarts it when a file changes |
| `npm run dev:web` | serves the page with Vite, for work on the interface, next to `dev:servidor` |

To work on the page, run `dev:servidor` and `dev:web` in two terminals. `dev:servidor` prints a link when it starts:
open it with port `4328` in place of `4327`. The sign-in is separate for each port.

Simulation still reads your real conversations. For screenshots, use the demo.

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the map of the code, the path of a message and the
reasons behind the main decisions.

## Making a change

1. Fork the repository and create a branch from `main`.
2. Keep the change focused: one fix or feature per pull request.
3. Make sure `npm run build` and `npm test` pass. CI runs both on Linux and macOS, with Node 24 and 26.
4. Add or update tests. They use temporary folders and fake versions of the SDK, `gh` and `ssh`: no test
   may read `~/.claude`, need an account or use the network. Fixtures use made-up names only.
5. For visual changes, attach before and after screenshots, taken with `npm run demo`.
6. Update `README.md`, `README.pt-BR.md` and `CHANGELOG.md` (under the version marked **Unreleased**) when
   the change is visible to users.
7. Open the pull request and fill in the template.

## Security rules for the code

- **A new route** goes into `servidor/politicaDeRotas.ts`, with who may call it. The tests fail without
  it.
- **Don't loosen** a check of `Host`, `Origin`, cookie, token, path or Content Security Policy, or the test
  of one, to make something work. Open an issue instead.
- **Processes** are started with a list of arguments, never with a shell string. Text that has to go to a
  terminal is quoted, and control characters are refused.
- **Secrets** never go to a log, an error message, an answer of the API or the arguments of a process.
- **Files with user data** are written atomically, and those with secrets have permission 0600.
- **When Quadro doesn't know, it says so.** A failed reading never becomes "zero", "none" or "allowed".

## Code style

- TypeScript that Node runs directly, without a build step on the server: only syntax that can be erased
  (no `enum`, no parameter properties), and imports with the `.ts` extension.
- Names and comments are in Portuguese, like the rest of the code. Comments explain *why*, not *what*.
- The server uses Node's own modules, without a web framework.
- Two-space indentation, single quotes.
- A new dependency needs a strong reason and a discussion first. If one is added, update
  [THIRD_PARTY.md](THIRD_PARTY.md).

## Commit messages

A short subject line, in Portuguese or English, with a body explaining what and why when it isn't obvious.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
