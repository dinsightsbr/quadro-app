#!/usr/bin/env node
// Um `claude` de mentira para o teste do adaptador do SDK (servidor/sessoes/sdk.test.ts). Fala só o começo do protocolo
// do Claude Agent SDK (uma linha JSON por mensagem, pela entrada e pela saída padrão): responde "certo" a todo pedido de
// controle (`initialize`, `apply_flag_settings`, …) e anota, no arquivo de `REGISTRO_DO_CLAUDE_FALSO`, os argumentos com
// que foi lançado e cada pedido de controle que recebeu. Com `RECUSAR_NO_CLAUDE_FALSO=<subtipo>`, responde com erro aos
// pedidos desse subtipo (como um Claude Code antigo, que não o conhece). Com `TURNO_DO_CLAUDE_FALSO=<arquivo>`, devolve
// a cada mensagem do usuário as linhas desse arquivo (um turno roteirizado). Com `CHAMADA_DO_CLAUDE_FALSO=<arquivo .json>`
// (`{ tool_name, tool_input, tool_use_id }`), cada mensagem do usuário vira uma chamada de ferramenta como o Claude Code
// a faz chegar ao SDK: primeiro os ganchos `PreToolUse` que o `initialize` registrou (`hook_callback`), depois, se
// nenhum negou, o pedido de permissão (`can_use_tool`) com a entrada que o gancho devolveu (`updatedInput`), e anota as
// duas respostas. `IGNORAR_REESCRITA_NO_CLAUDE_FALSO=1` faz o pedido de permissão ir com a entrada original, como um
// Claude Code que não aplicasse a entrada do gancho. Não chama modelo, não lê conta nem rede, e sai quando a entrada fecha.

import fs from 'node:fs';
import readline from 'node:readline';

const registro = process.env.REGISTRO_DO_CLAUDE_FALSO;
const recusar = process.env.RECUSAR_NO_CLAUDE_FALSO ?? '';
const turno = process.env.TURNO_DO_CLAUDE_FALSO ?? '';
const chamada = process.env.CHAMADA_DO_CLAUDE_FALSO ?? '';
const ignorarReescrita = process.env.IGNORAR_REESCRITA_NO_CLAUDE_FALSO === '1';
// Com `MODELOS_DO_CLAUDE_FALSO=<arquivo .json>`, a resposta do `initialize` leva a lista de modelos desse arquivo, e
// com `VERSAO_DO_CLAUDE_FALSO`, a versão do Claude Code (o teste da leitura de modelos do adaptador).
const modelos = process.env.MODELOS_DO_CLAUDE_FALSO ? JSON.parse(fs.readFileSync(process.env.MODELOS_DO_CLAUDE_FALSO, 'utf8')) : [];
const versao = process.env.VERSAO_DO_CLAUDE_FALSO ?? '';
/** Os ganchos `PreToolUse` que o SDK registrou no `initialize`. */
let ganchos = [];
/** Os pedidos de controle que este `claude` de mentira fez ao SDK e ainda esperam resposta. */
const esperando = new Map();
let pedidos = 0;
const pedirAoSdk = (request) =>
  new Promise((ok) => {
    pedidos += 1;
    const id = `falso-${pedidos}`;
    esperando.set(id, ok);
    process.stdout.write(`${JSON.stringify({ type: 'control_request', request_id: id, request })}\n`);
  });

/** Uma chamada de ferramenta, do jeito que chega ao SDK: os ganchos e, se ninguém negou, o pedido de permissão. */
async function chamar() {
  const c = JSON.parse(fs.readFileSync(chamada, 'utf8'));
  let entrada = c.tool_input;
  for (const callback of ganchos) {
    const r = await pedirAoSdk({ subtype: 'hook_callback', callback_id: callback, tool_use_id: c.tool_use_id, input: { hook_event_name: 'PreToolUse', session_id: 'sessao-falsa', transcript_path: '', cwd: process.cwd(), tool_name: c.tool_name, tool_input: entrada, tool_use_id: c.tool_use_id } });
    anotar({ tipo: 'gancho', resposta: r });
    const saida = r?.response?.hookSpecificOutput;
    if (saida?.permissionDecision === 'deny') return;
    if (saida?.updatedInput && !ignorarReescrita) entrada = saida.updatedInput;
  }
  const r = await pedirAoSdk({ subtype: 'can_use_tool', tool_name: c.tool_name, input: entrada, tool_use_id: c.tool_use_id });
  anotar({ tipo: 'permissao', pedido: entrada, resposta: r });
}

const anotar = (o) => {
  if (registro) fs.appendFileSync(registro, `${JSON.stringify(o)}\n`);
};
const responder = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);

anotar({ tipo: 'argv', argv: process.argv.slice(2) });

readline
  .createInterface({ input: process.stdin })
  .on('line', (linha) => {
    let m;
    try {
      m = JSON.parse(linha);
    } catch {
      return;
    }
    // A mensagem do usuário: só a forma do conteúdo (o tipo de cada bloco e o tamanho), para o teste dos anexos.
    if (m?.type === 'user') {
      const c = m.message?.content;
      const forma = typeof c === 'string' ? [{ type: 'string', tamanho: c.length }] : (c ?? []).map((b) => ({ type: b.type, media: b.source?.media_type, fonte: b.source?.type, tamanho: (b.source?.data ?? b.text ?? '').length, titulo: b.title }));
      anotar({ tipo: 'usuario', forma });
      // Com `TURNO_DO_CLAUDE_FALSO=<arquivo .jsonl>`, cada mensagem do usuário recebe de volta as linhas desse arquivo,
      // como estão (o teste do limite da conta: o `rate_limit_event`, a fala com erro e o resultado).
      if (chamada) void chamar();
      if (turno) for (const l of fs.readFileSync(turno, 'utf8').split('\n').filter(Boolean)) process.stdout.write(`${l}\n`);
      return;
    }
    // A resposta do SDK a um pedido deste `claude` de mentira (o gancho, a permissão).
    if (m?.type === 'control_response') {
      const id = m.response?.request_id;
      esperando.get(id)?.(m.response);
      esperando.delete(id);
      return;
    }
    if (m?.type !== 'control_request') return;
    const subtipo = m.request?.subtype;
    if (subtipo === 'initialize') ganchos = (m.request.hooks?.PreToolUse ?? []).flatMap((h) => h.hookCallbackIds ?? []);
    anotar({ tipo: 'controle', pedido: m.request });
    if (subtipo && subtipo === recusar) {
      responder({ type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: `Unsupported control request subtype: ${subtipo}` } });
      return;
    }
    const resposta = subtipo === 'initialize' ? { commands: [], agents: [], output_style: 'default', available_output_styles: ['default'], models: modelos, account: {}, ...(versao ? { claude_code_version: versao } : {}) } : {};
    responder({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: resposta } });
  })
  .on('close', () => process.exit(0));
