// As cenas da demonstração: um SDK de mentira que responde sozinho a pedidos conhecidos, para mostrar cada estado de um
// assunto sem abrir nenhuma sessão do Claude Code. Tudo aqui é inventado: a loja, os arquivos, os números e os custos.

import { PREFIXO_DO_QUADRO } from '../../compartilhado/acordar.ts';
import { consultaDeMentira, assistente, eventoDeLimiteSdk, inicio, resultado, tarefaComecou, tarefaTerminou, turnoCortadoPeloLimite, type ConsultaFalsa } from '../../testes/sdkFalso.ts';
import type { AbrirConsulta } from '../../servidor/sessoes/sdk.ts';

/** A lista de modelos que o "Claude Code" da demonstração oferece. */
const MODELOS = [
  { value: 'default', resolvedModel: 'claude-opus-5-6', displayName: 'Default (recommended)' },
  { value: 'fable', resolvedModel: 'claude-fable-5-2', displayName: 'Fable 5.2' },
  { value: 'opus', resolvedModel: 'claude-opus-5-6', displayName: 'Opus 5.6' },
  { value: 'sonnet', resolvedModel: 'claude-sonnet-5-6', displayName: 'Sonnet 5.6' },
  { value: 'haiku', resolvedModel: 'claude-haiku-5-5', displayName: 'Haiku 5.5' },
  { value: 'claude-opus-5-5', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5' },
];
const MODELO_PADRAO = 'claude-opus-5-6';

const bloco = (lingua: 'decisao' | 'artefato' | 'pergunta', o: object) => `\`\`\`${lingua}\n${JSON.stringify(o)}\n\`\`\``;

// ---------- os pedidos que cada cena reconhece ----------

export const PEDIDO_LEITURA = 'Cruze as regras de agendamento com as telas e diga o que não bate.';
export const PEDIDO_ABAS = 'Só os aplicativos primeiro. Antes, monte a tela de agendamento para eu ver.';
export const PEDIDO_PERGUNTA = 'Quero avisar o cliente quando o pedido atrasar. Veja onde o aviso cabe.';
export const PEDIDO_LIMITE = 'Termine a migração dos horários das duas lojas que faltam e rode os testes.';
export const PEDIDO_SEGUNDO_PLANO = 'Compile os dois aplicativos em segundo plano e me avise quando terminarem.';
export const PEDIDO_TRABALHO_LONGO = 'Rode a suíte inteira dos aplicativos e conserte o que quebrar.';
/** Os arquivos que a cena das abas "grava": quem os escreve em disco é a demonstração. */
export const ARQUIVOS_DAS_ABAS = { tela: 'docs/tela-agendamento.html', mapa: 'docs/regras-agendamento.md', fluxo: 'docs/fluxo-agendamento.svg' } as const;

const TEXTO_DA_LEITURA = [
  '## O que encontrei',
  '',
  'Cruzei as **31 regras** com as **12 telas**:',
  '',
  '- 26 regras batem em todas;',
  '- 3 falham de um jeito que o cliente percebe;',
  '- 2 só existem no site e podem ficar assim.',
  '',
  '| Falha | Regra | Onde falha |',
  '| --- | --- | --- |',
  '| `F002` | Reagendar não confere o bloqueio de agenda | site e aplicativos |',
  '| `F003` | Cancelar fora do prazo não cobra a taxa | site |',
  '| `F028` | O lembrete sai no fuso do servidor | aplicativos |',
  '',
  'A F002 nasce aqui, em `regras.ts`:',
  '',
  '```ts',
  '// linha 212: o conflito olha as consultas e esquece os bloqueios',
  "if (temConflito(horario, agenda.consultas)) return recusar('conflito');",
  '```',
].join('\n');
const PERGUNTA_DA_LEITURA = { titulo: 'O que corrigir primeiro', opcoes: ['As três falhas', 'Só os aplicativos primeiro'], padrao: 'As três falhas', porque: 'As três nascem no mesmo arquivo.' };

const DECISOES = [
  { titulo: 'Biblioteca de datas', opcoes: ['Manter date-fns', 'Trocar por Temporal'], escolhida: 'Manter date-fns', porque: 'Trocar agora aumentaria o PR sem relação com o pedido.' },
  { titulo: 'Ordem do trabalho', opcoes: ['Mapear tudo antes', 'Corrigir conforme acha'], escolhida: 'Mapear tudo antes', porque: 'Você pediu para cruzar regras e telas; corrigir vem depois.' },
  { titulo: 'Onde guardar o mapa das regras', opcoes: [ARQUIVOS_DAS_ABAS.mapa, 'Comentário no PR', 'Só na conversa'], escolhida: ARQUIVOS_DAS_ABAS.mapa, porque: 'O repositório já tem a pasta docs/.' },
];

const PERGUNTA = { titulo: 'Onde mostrar o aviso de atraso', opcoes: ['No e-mail', 'Na página do pedido', 'Nos dois'], padrao: 'Na página do pedido', porque: 'O cliente já abre essa página para acompanhar a entrega.' };
const TEXTO_DA_PERGUNTA = [
  'Olhei os dois lugares. O aviso cabe em qualquer um, e a escolha muda o que eu vou mexer:',
  '',
  '1. **No e-mail**: sai junto com a atualização da entrega.',
  '2. **Na página do pedido**: aparece no alto, com a nova data.',
  '3. **Nos dois**: mais trabalho, e dois textos para manter iguais.',
  '',
  'Recomendo a página do pedido. Só começo com o seu ok.',
  '',
  bloco('pergunta', PERGUNTA),
].join('\n');

const RESPOSTA_AO_LADO = ['Escolhi cruzar primeiro as **regras** e só depois as telas porque três das falhas nascem no mesmo núcleo:', '', '- a `F002` está em `regras.ts`, linha 212;', '- a `F003` e a `F028` dependem dela.'].join('\n');

const tarefas = (nomes: string[], feitas: number) => ({ todos: nomes.map((content, i) => ({ content, activeForm: content, status: i < feitas ? 'completed' : i === feitas ? 'in_progress' : 'pending' })) });
const TAREFAS_DA_LEITURA = ['Ler as regras de agendamento', 'Cruzar as regras com as telas', 'Escrever o que não bate'];
const TAREFAS_DAS_ABAS = ['Guardar o mapa das regras', 'Montar a tela de agendamento', 'Corrigir os aplicativos'];

/** O SDK da demonstração. `passoMs`: o ritmo das cenas. */
export function roteiro(passoMs: number): AbrirConsulta {
  const esperar = () => new Promise((ok) => setTimeout(ok, passoMs));
  let n = 0;
  return (opcoes) => {
    // Custo e uso inventados, acumulados na consulta como o SDK manda (a medida do Quadro tira a diferença).
    let turnos = 0;
    const modelo = opcoes.modelo ?? MODELO_PADRAO;
    const fim = (extra: object = {}) => {
      turnos += 1;
      return resultado({ total_cost_usd: Math.round(0.137 * turnos * 1000) / 1000, modelUsage: { [modelo]: { inputTokens: 4200 * turnos, outputTokens: 900 * turnos, cacheReadInputTokens: 18_000 * turnos, cacheCreationInputTokens: 2600 * turnos } }, ...extra });
    };

    const responder = async (c: ConsultaFalsa, texto: string): Promise<void> => {
      n += 1;
      let acoes = 0;
      const diz = (text: string) => c.emitir(assistente([{ type: 'text', text }]));
      const usa = (name: string, input: object, o: { semFim?: boolean; saida?: string } = {}): string => {
        const id = `acao-${n}-${(acoes += 1)}`;
        c.emitir(assistente([{ type: 'tool_use', id, name, input }]));
        if (!o.semFim) c.emitir({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: o.saida ?? 'ok' }] } });
        return id;
      };
      await esperar();
      if (opcoes.efemera) {
        c.emitir(inicio(modelo, 'plan'));
        await esperar();
        diz(RESPOSTA_AO_LADO);
        c.emitir(resultado({ result: RESPOSTA_AO_LADO, total_cost_usd: 0.018, modelUsage: { [modelo]: { inputTokens: 40, outputTokens: 120, cacheReadInputTokens: 21_000, cacheCreationInputTokens: 0 } } }));
        return;
      }
      const esforco = c.esforcos.length ? c.esforcos.at(-1) : opcoes.esforco;
      c.emitir({ ...inicio(modelo, c.modos.at(-1) ?? opcoes.modo), ...(esforco ? { effort: esforco } : {}) });

      if (texto === PEDIDO_TRABALHO_LONGO) {
        // Um turno que não acaba sozinho: só o "Interromper" (ou o fim da demonstração) o encerra.
        diz('Vou rodar a suíte inteira e consertar o que quebrar.');
        usa('Bash', { command: 'npm test', description: 'Roda a suíte inteira' }, { semFim: true });
        return;
      }
      if (texto === PEDIDO_LIMITE) {
        for (const file_path of ['src/horarios.ts', 'migracoes/0042_horarios.sql']) usa('Read', { file_path });
        await esperar();
        diz('Li a migração. Faltam duas lojas com o fuso antigo; vou corrigir e rodar os testes.');
        await esperar();
        const zeraEm = new Date(Math.round((Date.now() + 90 * 60_000) / 60_000) * 60_000).toISOString();
        c.emitir(eventoDeLimiteSdk('rejected', { tipo: 'five_hour', zeraEm, janelas: { h5: 1, h5ZeraEm: zeraEm, semana: 0.41, semanaZeraEm: new Date(Date.now() + 3000 * 60_000).toISOString() } }));
        for (const m of turnoCortadoPeloLimite()) c.emitir(m);
        return;
      }
      if (texto === PEDIDO_SEGUNDO_PLANO) {
        const id = usa('Bash', { command: 'npm run compilar:apps', description: 'Compila os dois aplicativos', run_in_background: true }, { saida: 'Command running in background' });
        c.emitir(tarefaComecou(id, 'Compila os dois aplicativos'));
        await esperar();
        diz('Os dois estão compilando em segundo plano. Quando terminarem, confiro o resultado e conto aqui.');
        c.emitir(fim());
        return;
      }
      if (texto === PEDIDO_PERGUNTA) {
        for (const file_path of ['src/pedido/pagina.tsx', 'src/emails/entrega.ts']) usa('Read', { file_path });
        await esperar();
        diz(TEXTO_DA_PERGUNTA);
        c.emitir(fim());
        return;
      }
      const respondida = [PERGUNTA, PERGUNTA_DA_LEITURA].find((p) => texto.startsWith(`${p.titulo} → `));
      if (respondida) {
        const escolhida = texto.slice(respondida.titulo.length + 3).split('\n')[0]!.trim();
        await esperar();
        diz(`Combinado: ${escolhida}. Vou começar por aí.\n\n${bloco('decisao', { titulo: respondida.titulo, opcoes: respondida.opcoes, escolhida, porque: 'Você escolheu.', por: 'dono' })}`);
        c.emitir(fim());
        return;
      }
      if (texto === PEDIDO_LEITURA) {
        for (const feitas of [0, 1]) {
          usa('TodoWrite', tarefas(TAREFAS_DA_LEITURA, feitas));
          await esperar();
        }
        diz(TEXTO_DA_LEITURA);
        usa('TodoWrite', tarefas(TAREFAS_DA_LEITURA, 3));
        diz(`O núcleo de horários segue as regras; faltam as três falhas da tabela.\n\n${bloco('pergunta', PERGUNTA_DA_LEITURA)}`);
        c.emitir(fim());
        return;
      }
      if (texto === PEDIDO_ABAS) {
        const grava = (arquivo: string) => usa('Write', { file_path: `${opcoes.cwd}/${arquivo}`, content: '' });
        usa('TodoWrite', tarefas(TAREFAS_DAS_ABAS, 0));
        diz(`Antes de montar a tela, duas escolhas que fiz sozinho:\n\n${bloco('decisao', DECISOES[0]!)}\n\n${bloco('decisao', DECISOES[1]!)}`);
        await esperar();
        grava(ARQUIVOS_DAS_ABAS.mapa);
        usa('TodoWrite', tarefas(TAREFAS_DAS_ABAS, 1));
        diz(`Guardei o mapa das regras.\n\n${bloco('decisao', DECISOES[2]!)}`);
        await esperar();
        grava(ARQUIVOS_DAS_ABAS.tela);
        grava(ARQUIVOS_DAS_ABAS.fluxo);
        usa('TodoWrite', tarefas(TAREFAS_DAS_ABAS, 2));
        diz(`Montei a tela de agendamento e o fluxo, para você olhar e comentar:\n\n${bloco('artefato', { arquivo: ARQUIVOS_DAS_ABAS.tela, titulo: 'Tela de agendamento' })}\n\n${bloco('artefato', { arquivo: ARQUIVOS_DAS_ABAS.fluxo, titulo: 'Fluxo do agendamento' })}`);
        c.emitir(fim());
        return;
      }
      if (texto.startsWith(PREFIXO_DO_QUADRO)) {
        diz('Vi o aviso do Quadro. Conferi o PR: os checks do último commit terminaram e não há o que corrigir.');
        c.emitir(fim());
        return;
      }
      // Qualquer outro pedido: uma frase, uma ação que pede permissão e o fim do turno.
      diz('Entendi o pedido. Vou rodar os testes antes de mexer.');
      await esperar();
      const comando = { command: 'npm test', description: 'Roda os testes' };
      const id = usa('Bash', comando, { semFim: true });
      const aprovado = await c.pedir('Bash', comando);
      await esperar();
      c.emitir({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: !aprovado, content: aprovado ? 'ok' : 'negado' }] } });
      diz(aprovado ? 'Os testes passaram. O trabalho está pronto para você olhar.' : 'Sem a permissão, parei aqui.');
      c.emitir(fim());
    };

    const { consulta, falsa } = consultaDeMentira(opcoes, (c, texto) => void responder(c, texto), { modelos: MODELOS, versao: '2.1.357' });
    falsa.aoPararTarefa = (tarefaId) => {
      falsa.emitir(tarefaTerminou(tarefaId, 'stopped'));
      void (async () => {
        await esperar();
        falsa.emitir(inicio(modelo, falsa.modos.at(-1) ?? opcoes.modo));
        falsa.emitir(assistente([{ type: 'text', text: 'A tarefa em segundo plano foi parada. Sigo sem o resultado dela.' }]));
        falsa.emitir(fim());
      })();
    };
    return consulta;
  };
}
