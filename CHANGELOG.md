# Changelog

All notable changes to Quadro are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] (Unreleased)

First public version.

### Added

- **Espera você**: what the sessions need from you, in one list: permissions, questions, account limits,
  errors and turns that ended.
- **Assuntos**: one card per Claude Code conversation, on a map or by state, with title, goal, parent and
  children, colour, chapters, archive, close and reopen. New subjects get their own branch and worktree.
- **Conversation**: messages, attachments, artifacts, decisions, questions with options, permissions,
  interrupt, background tasks, a question on the side, model and effort.
- **Continuar aqui**, to bring in a conversation started outside Quadro.
- **Terminals** in the subject's folder. On macOS, also **Abrir no terminal** and **Abrir no app do
  Claude**.
- **Issues e PRs** and CI of the repositories cloned on this computer, through `gh`, and a subject opened
  from an issue, with the text marked as written by someone else.
- **Contas e custos**: usage and reset time of each account, accounts by API key with a monthly ceiling,
  and a cost book by subject, account, model and period. Accounts are always chosen by hand.
- **Esperar até** when a limit is reached, and **Acordar quando terminar**, armed by a click.
- **Other machines** over SSH: pairing by code, their subjects on the same board, moving a subject, and
  updating Quadro there.
- Sign-in by a link that works once, and a server that listens only on `127.0.0.1`.
- Command palette, keyboard shortcuts, theme, dense mode and browser notifications.
- `npm run demo`, which shows Quadro with made-up data.

[0.1.0]: https://github.com/dinsightsbr/quadro-app/commits/main
