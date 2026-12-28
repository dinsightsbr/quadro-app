# Third-party software

Quadro's own code is under the [MIT License](LICENSE). It depends on the packages below, which have their
own licenses. **None of them is in this repository**: `npm ci` downloads them from npm to your computer.

This list was made from `package-lock.json` and has 260 packages, counting the ones for systems other than
yours, which npm does not install. The license is the one each package declares. The text that counts is
the one inside each package, in `node_modules`.

## Claude Agent SDK: not open source

| Package | Version | License |
| --- | --- | --- |
| [@anthropic-ai/claude-agent-sdk](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk) | 0.3.357 | Anthropic's own terms |
| @anthropic-ai/claude-agent-sdk-darwin-arm64 | 0.3.357 | Anthropic's own terms |
| @anthropic-ai/claude-agent-sdk-darwin-x64 | 0.3.357 | Anthropic's own terms |
| @anthropic-ai/claude-agent-sdk-linux-arm64 | 0.3.357 | Anthropic's own terms |
| @anthropic-ai/claude-agent-sdk-linux-arm64-musl | 0.3.357 | Anthropic's own terms |
| @anthropic-ai/claude-agent-sdk-linux-x64 | 0.3.357 | Anthropic's own terms |
| @anthropic-ai/claude-agent-sdk-linux-x64-musl | 0.3.357 | Anthropic's own terms |
| @anthropic-ai/claude-agent-sdk-win32-arm64 | 0.3.357 | Anthropic's own terms |
| @anthropic-ai/claude-agent-sdk-win32-x64 | 0.3.357 | Anthropic's own terms |

Quadro runs Claude Code through this package, and doesn't work without it. The packages with the name of a
system contain a copy of Claude Code; npm installs the one for yours.

The `LICENSE.md` file inside the SDK says:

> © Anthropic PBC. All rights reserved. Use is subject to the Legal Agreements outlined here:
> https://code.claude.com/docs/en/legal-and-compliance.

So:

- Quadro's MIT license **does not** cover the SDK or Claude Code, and gives you no right over them.
- Installing and using them is between you and Anthropic, under Anthropic's terms. Please read them.
- If you redistribute Quadro with `node_modules` inside, as in a container image, you redistribute the SDK
  too. Check Anthropic's terms before you do that.

## Direct dependencies

### When Quadro runs

| Package | Version | License | What for |
| --- | --- | --- | --- |
| [@fontsource/geist](https://www.npmjs.com/package/@fontsource/geist) | 5.3.0 | OFL-1.1 | Text font of the page |
| [@fontsource/geist-mono](https://www.npmjs.com/package/@fontsource/geist-mono) | 5.3.0 | OFL-1.1 | Fixed-width font of the page |
| [@fontsource/instrument-serif](https://www.npmjs.com/package/@fontsource/instrument-serif) | 5.3.0 | OFL-1.1 | Title font of the page |
| [@xterm/addon-fit](https://www.npmjs.com/package/@xterm/addon-fit) | 0.11.0 | MIT | Size of the terminals |
| [@xterm/xterm](https://www.npmjs.com/package/@xterm/xterm) | 6.0.0 | MIT | Terminals inside the page |
| [@xyflow/react](https://www.npmjs.com/package/@xyflow/react) | 13.0.3 | MIT | The map of subjects |
| [react](https://www.npmjs.com/package/react) | 19.3.1 | MIT | The page |
| [react-dom](https://www.npmjs.com/package/react-dom) | 19.3.1 | MIT | The page |
| [yaml](https://www.npmjs.com/package/yaml) | 2.9.1 | ISC | Reads the files in `regras/` |

### To build and test

| Package | Version | License | What for |
| --- | --- | --- | --- |
| [@types/node](https://www.npmjs.com/package/@types/node) | 26.6.10 | MIT | Types |
| [@types/react](https://www.npmjs.com/package/@types/react) | 19.3.3 | MIT | Types |
| [@types/react-dom](https://www.npmjs.com/package/@types/react-dom) | 19.3.0 | MIT | Types |
| [@vitejs/plugin-react](https://www.npmjs.com/package/@vitejs/plugin-react) | 6.3.0 | MIT | Builds the page |
| [jsdom](https://www.npmjs.com/package/jsdom) | 31.0.1 | MIT | Tests of the page |
| [typescript](https://www.npmjs.com/package/typescript) | 7.0.2 | Apache-2.0 | Checks the types |
| [vite](https://www.npmjs.com/package/vite) | 8.3.8 | MIT | Builds the page |
| [vitest](https://www.npmjs.com/package/vitest) | 5.1.2 | MIT | Runs the tests |

## If you redistribute the built page

`npm run build` puts parts of React, React Flow (`@xyflow/react`), xterm.js and their dependencies, and the
font files, inside `dist/web`. That folder is not in this repository. If you publish it, keep the copyright
notices those licenses ask for. The fonts (Geist, Geist Mono and Instrument Serif) are under the SIL Open
Font License 1.1, which has conditions of its own.

## All packages, by license

The Agent SDK packages, listed above, are not repeated here.

### When Quadro runs (129)

**MIT** (103): @babel/runtime 7.29.15, @hono/node-server 2.1.11, @modelcontextprotocol/sdk 1.32.2, @stablelib/base64 1.0.1, @types/d3-color 3.1.3, @types/d3-drag 3.0.7, @types/d3-interpolate 3.0.4, @types/d3-selection 3.0.13, @types/d3-transition 3.0.9, @types/d3-zoom 3.0.9, @xterm/addon-fit 0.11.0, @xterm/xterm 6.0.0, @xyflow/react 13.0.3, @xyflow/system 1.0.1, accepts 2.0.0, ajv 8.20.0, ajv-formats 3.0.1, body-parser 2.4.0, bytes 3.1.2, call-bind-apply-helpers 1.0.2, call-bound 1.0.4, classcat 5.0.5, content-disposition 2.0.1, content-type 1.0.5, content-type 2.1.0, cookie 0.7.2, cookie-signature 1.2.2, cors 2.8.6, cross-spawn 7.1.2, debug 4.4.3, depd 2.0.0, dunder-proto 1.0.1, ee-first 1.1.1, encodeurl 2.0.3, es-define-property 1.0.1, es-errors 1.3.0, es-object-atoms 1.1.2, escape-html 1.0.3, etag 1.8.1, eventsource 3.0.7, eventsource-parser 3.1.1, express 5.3.0, express-rate-limit 8.7.5, fast-deep-equal 3.1.3, finalhandler 2.1.1, forwarded 0.2.0, fresh 2.0.0, function-bind 1.1.2, get-intrinsic 1.3.0, get-proto 1.0.1, gopd 1.2.0, has-symbols 1.1.0, hasown 2.0.4, hono 4.13.28, http-errors 2.0.1, iconv-lite 0.7.3, ip-address 10.7.6, ipaddr.js 1.9.1, is-promise 4.0.0, jose 6.2.18, json-schema-to-ts 3.1.1, json-schema-traverse 1.0.0, math-intrinsics 1.1.0, media-typer 1.1.1, merge-descriptors 2.0.0, mime-db 1.54.0, mime-types 3.0.2, ms 2.1.3, negotiator 1.1.0, object-assign 4.1.1, object-inspect 1.14.0, on-finished 2.4.2, parseurl 1.3.3, path-key 3.1.1, path-to-regexp 8.4.2, pkce-challenge 5.0.2, proxy-addr 2.0.8, range-parser 1.3.0, raw-body 3.0.2, react 19.3.1, react-compiler-runtime 1.0.0, react-dom 19.3.1, require-from-string 2.0.2, router 2.3.0, safer-buffer 2.1.2, scheduler 0.28.0, send 1.2.1, serve-static 2.2.1, shebang-command 2.0.0, shebang-regex 3.0.0, side-channel 1.1.1, side-channel-list 1.0.1, side-channel-map 1.0.1, side-channel-weakmap 1.0.2, standardwebhooks 1.3.0, statuses 2.0.2, toidentifier 1.0.1, ts-algebra 2.0.0, type-is 2.1.0, unpipe 1.0.0, vary 1.1.2, zod 4.6.7, zustand 5.1.0.

**ISC** (16): d3-color 3.1.1, d3-dispatch 3.0.2, d3-drag 3.0.1, d3-interpolate 3.0.2, d3-selection 3.0.1, d3-timer 3.0.2, d3-transition 3.0.2, d3-zoom 3.0.1, inherits 2.0.4, isexe 2.0.0, once 1.4.0, setprototypeof 1.2.0, which 2.0.2, wrappy 1.0.2, yaml 2.9.1, zod-to-json-schema 3.25.2.

**BSD-3-Clause** (3): d3-ease 3.0.2, fast-uri 3.1.9, qs 6.17.1.

**OFL-1.1** (3): @fontsource/geist 5.3.0, @fontsource/geist-mono 5.3.0, @fontsource/instrument-serif 5.3.0.

**Apache-2.0** (2): @anthropic-ai/sdk 1.14.0, @opentelemetry/api 1.10.0.

**BSD-2-Clause** (1): json-schema-typed 8.0.2.

**Unlicense** (1): fast-sha256 1.3.0.

### To build and test (122)

**MIT** (78): @emnapi/core 2.0.0-beta.2, @emnapi/runtime 2.0.0-beta.2, @emnapi/wasi-threads 2.2.0, @exodus/bytes 1.16.0, @jridgewell/resolve-uri 3.1.3, @jridgewell/sourcemap-codec 1.6.0, @jridgewell/trace-mapping 0.3.31, @napi-rs/wasm-runtime 1.2.6, @oxc-project/types 0.156.0, @rolldown/binding-android-arm-eabi 1.2.19, @rolldown/binding-android-arm64 1.2.19, @rolldown/binding-darwin-arm64 1.2.19, @rolldown/binding-darwin-x64 1.2.19, @rolldown/binding-freebsd-x64 1.2.19, @rolldown/binding-linux-arm-gnueabihf 1.2.19, @rolldown/binding-linux-arm64-gnu 1.2.19, @rolldown/binding-linux-arm64-musl 1.2.19, @rolldown/binding-linux-ppc64-gnu 1.2.19, @rolldown/binding-linux-s390x-gnu 1.2.19, @rolldown/binding-linux-x64-gnu 1.2.19, @rolldown/binding-linux-x64-musl 1.2.19, @rolldown/binding-openharmony-arm64 1.2.19, @rolldown/binding-wasm32-wasi 1.2.19, @rolldown/binding-win32-arm64-msvc 1.2.19, @rolldown/binding-win32-x64-msvc 1.2.19, @rolldown/pluginutils 1.1.1, @tybys/wasm-util 0.10.5, @types/chai 5.2.3, @types/deep-eql 4.0.2, @types/estree 1.0.11, @types/node 26.6.10, @types/react 19.3.3, @types/react-dom 19.3.0, @vitejs/plugin-react 6.3.0, @vitest/mocker 5.1.2, @vitest/spy 5.1.2, assertion-error 2.0.1, bcp-47 2.1.2, bcp-47-match 2.0.3, chai 6.3.0, csstype 3.2.4, data-urls 8.0.0, decimal.js 10.6.0, es-module-lexer 2.3.2, estree-walker 3.0.3, fdir 6.5.0, fsevents 2.3.3, html-encoding-sniffer 7.0.0, is-alphabetical 2.0.1, is-alphanumerical 2.0.1, is-decimal 2.0.1, is-potential-custom-element-name 1.0.1, jsdom 31.0.1, magic-string 1.4.5, nanoid 3.3.20, obug 3.0.0, parse5 8.1.1, parse5-parser-stream 8.1.1, picomatch 4.0.7, postcss 8.5.33, punycode 2.3.1, rolldown 1.2.19, std-env 4.3.0, tinybench 6.2.5, tinyexec 1.4.0, tinyglobby 0.2.17, tldts 7.6.0, tldts-core 7.6.0, tr46 7.0.0, undici 8.13.1, undici-types 8.9.0, vite 8.3.8, vitest 5.1.2, w3c-xmlserializer 6.0.0, whatwg-mimetype 5.0.0, whatwg-url 17.3.0, why-is-node-running 3.2.1, xmlchars 2.2.0.

**Apache-2.0** (24): @typescript/typescript-aix-ppc64 7.0.2, @typescript/typescript-darwin-arm64 7.0.2, @typescript/typescript-darwin-x64 7.0.2, @typescript/typescript-freebsd-arm64 7.0.2, @typescript/typescript-freebsd-x64 7.0.2, @typescript/typescript-linux-arm 7.0.2, @typescript/typescript-linux-arm64 7.0.2, @typescript/typescript-linux-loong64 7.0.2, @typescript/typescript-linux-mips64el 7.0.2, @typescript/typescript-linux-ppc64 7.0.2, @typescript/typescript-linux-riscv64 7.0.2, @typescript/typescript-linux-s390x 7.0.2, @typescript/typescript-linux-x64 7.0.2, @typescript/typescript-netbsd-arm64 7.0.2, @typescript/typescript-netbsd-x64 7.0.2, @typescript/typescript-openbsd-arm64 7.0.2, @typescript/typescript-openbsd-x64 7.0.2, @typescript/typescript-sunos-x64 7.0.2, @typescript/typescript-win32-arm64 7.0.2, @typescript/typescript-win32-x64 7.0.2, detect-libc 2.1.2, expect-type 1.4.0, typescript 7.0.2, xml-name-validator 5.0.0.

**MPL-2.0** (12): lightningcss 1.33.0, lightningcss-android-arm64 1.33.0, lightningcss-darwin-arm64 1.33.0, lightningcss-darwin-x64 1.33.0, lightningcss-freebsd-x64 1.33.0, lightningcss-linux-arm-gnueabihf 1.33.0, lightningcss-linux-arm64-gnu 1.33.0, lightningcss-linux-arm64-musl 1.33.0, lightningcss-linux-x64-gnu 1.33.0, lightningcss-linux-x64-musl 1.33.0, lightningcss-win32-arm64-msvc 1.33.0, lightningcss-win32-x64-msvc 1.33.0.

**BSD-2-Clause** (2): entities 9.0.0, webidl-conversions 8.0.1.

**BSD-3-Clause** (2): source-map-js 1.2.4, tough-cookie 6.1.0.

**ISC** (2): picocolors 1.1.1, saxes 6.0.0.

**0BSD** (1): tslib 2.9.1.

**BlueOak-1.0.0** (1): lru-cache 11.5.3.

## Keeping this list up to date

Change this file in the same pull request that changes the dependencies in `package-lock.json`.
