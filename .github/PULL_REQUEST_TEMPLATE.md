## What and why

<!-- What does this change, and why? Link the issue it addresses, e.g. "Fixes #12". -->

## How it was tested

<!-- Tests added or updated, and what you checked by hand (system, Node version, browser). -->

## Screenshots

<!-- For visual changes, before/after. Take them with `npm run demo`, so they show no real account,
     project or conversation. -->

## Checklist

- [ ] `npm run build` and `npm test` pass
- [ ] Logic changes come with tests, and no test needs an account, the network or `~/.claude`
- [ ] User-visible changes are in `CHANGELOG.md` (Unreleased) and in both READMEs when relevant
- [ ] No token, key, e-mail address or real conversation in the code, fixtures, screenshots or this text
- [ ] Nothing new happens without a click: no permission approved, no account switched, no message sent
- [ ] New routes are in `servidor/politicaDeRotas.ts`, and no security check or its test was loosened
- [ ] No new dependency, network destination or telemetry
