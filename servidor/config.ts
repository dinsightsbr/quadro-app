import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ReinicioDoQuadro } from '../compartilhado/tipos.ts';
import { soqueteValido } from './maquinas/tunel.ts';

export type Config = {
  porta: number;
  /** QUADRO_SIMULAR=1: nenhuma ação roda de verdade; elas só descrevem o que fariam. */
  simular: boolean;
  /** A pasta que o Claude Code usa sem configuração (~/.claude): a da conta padrão, e a que o app do Claude lê. */
  pastaApp: string;
  /**
   * Registro de conversas do app do Claude (desktop), de onde sai a marca de arquivada: só leitura. O caminho de
   * verdade é o padrão no macOS; fora dele, null (não há app). `QUADRO_REGISTRO_APP` troca a pasta, e `0` desliga.
   */
  pastaRegistroApp: string | null;
  /** As pastas do iSessions, cada uma com accounts.json e history.jsonl, na ordem em que valem. `QUADRO_ISESSIONS` troca por uma só; `0` desliga. */
  pastasISessions: string[];
  /** Pasta de dados do Quadro: estado.json, acoes.log, cache/ e prompts/. */
  pastaDados: string;
  /** Pasta da interface já montada pelo Vite. */
  pastaWeb: string;
  terminal: 'Terminal' | 'iTerm';
  /**
   * A plataforma desta máquina (`darwin` no macOS, `linux` no Linux). Só no macOS o Quadro tem Terminal para
   * abrir e app do Claude: fora dele, as ações de terminal devolvem o comando para copiar.
   */
  plataforma: string;
  /** Sessão sem atividade há mais dias do que isto é "muito antiga" e some por padrão. */
  dias: number;
  /**
   * Nome desta máquina no Quadro e no pareamento (a outra ponta guarda um par por nome: com dois iguais, o segundo toma
   * o lugar do primeiro). Vem de `QUADRO_MAQUINA`, senão da primeira linha do arquivo `arquivoMaquina`, senão do nome do host.
   */
  maquina: string;
  /** Arquivo com o nome desta máquina: `maquina`, na pasta de configuração. */
  arquivoMaquina: string;
  /** Sessão do Quadro sem turno nem pedido por este tempo é encerrada (volta sob demanda). 0 desliga. */
  ociosaMs: number;
  /**
   * Teto da espera por uma tarefa em segundo plano da sessão (QUADRO_SEGUNDO_PLANO_MAX_H, em horas, de 1 a 168; padrão
   * 24): passado dele, a sessão parada entre turnos é fechada mesmo com a tarefa viva. Sem o campo, 24 h.
   */
  tetoSegundoPlanoMs?: number;
  /** QUADRO_CLAUDE com caminho absoluto: outro binário oficial do Claude Code para o SDK. null usa o do pacote. */
  sdkClaude: string | null;
  /** Contas cadastradas à mão, que valem junto com as do iSessions: `{ "contas": [{ "nome", "pasta", "id"? }] }`. */
  arquivoContas: string;
  /** Máquinas pareadas e os tokens entre servidores. Sempre com permissão 0600; nunca vai para o navegador. */
  arquivoMaquinas: string;
  /** O token local, `0600`: é com ele que um script desta máquina (`npm run entrar`, `scripts/parear.ts`) fala com `/api`. */
  arquivoTokenLocal: string;
  /** As sessões do navegador (só o hash de cada uma), `0600`. */
  arquivoSessoes: string;
  /**
   * Soquete Unix `0600` onde esta máquina também escuta, e o único lugar a que o túnel de outra máquina chega: só o
   * usuário dono dele o abre, e `127.0.0.1` é de qualquer usuário da máquina. null: sem soquete, e as rotas `/par/*`
   * valem pela porta TCP. `QUADRO_SOQUETE`: caminho absoluto, `1` ou `0` (desliga). O padrão é
   * `~/.quadro-app/quadro.sock` (com `QUADRO_DADOS`, `<dados>/quadro.sock`, se o caminho servir ao túnel) e, em
   * simular, nenhum.
   */
  soquete: string | null;
  /**
   * Acordar a conversa quando a espera termina (`QUADRO_REGRAS_ACORDAR`; padrão: `regras/acordar.yml`;
   * `0` desliga nesta máquina: null). Só leitura; sem o arquivo ou com erro nele, desligado.
   */
  arquivoRegrasAcordar: string | null;
  /**
   * "Atualizar": `pasta` é o checkout do Quadro de onde este servidor roda; `reinicio`, como ele volta com
   * o código novo (`QUADRO_REINICIO`; padrão `systemd` no Linux rodando como serviço, senão `manual`).
   */
  atualizar: { pasta: string; reinicio: ReinicioDoQuadro };
  /**
   * `python`: o python3 que roda o ajudante de pseudoterminal do terminal do cartão (`QUADRO_PYTHON`). `npm`: o do node
   * deste servidor (`QUADRO_NPM`; sob o systemd, o PATH não tem o do nvm). `systemctl`: `QUADRO_SYSTEMCTL`.
   */
  bin: { gh: string; git: string; claude: string; ps: string; lsof: string; osascript: string; ssh: string; python: string; npm: string; systemctl: string };
};

/** O npm que vem com o node deste servidor (o do nvm, por exemplo); sem ele, o do PATH. */
function npmDoNode(): string {
  const junto = path.join(path.dirname(process.execPath), 'npm');
  return fs.existsSync(junto) ? junto : 'npm';
}

/** Sem `QUADRO_REINICIO`: no Linux, o systemd marca o serviço com `INVOCATION_ID`. */
function reinicioDe(env: NodeJS.ProcessEnv, plataforma: string): ReinicioDoQuadro {
  const v = env.QUADRO_REINICIO;
  if (v === 'systemd' || v === 'manual') return v;
  return plataforma === 'linux' && env.INVOCATION_ID ? 'systemd' : 'manual';
}

export const PORTA_PADRAO = 4327;
/** O nome das pastas do Quadro: a de dados e a de configuração. */
export const NOME_DAS_PASTAS = 'quadro-app';
export const DIAS_PADRAO = 14;

export function expandirTil(caminho: string, home: string): string {
  if (caminho === '~') return home;
  if (caminho.startsWith('~/')) return path.join(home, caminho.slice(2));
  return caminho;
}

function inteiro(valor: string | undefined, min: number, max: number, padrao: number): number {
  if (!valor || !/^\d+$/.test(valor)) return padrao;
  const n = Number(valor);
  return n >= min && n <= max ? n : padrao;
}

/** Lê um arquivo pequeno de texto; null se não existe ou não dá para ler. */
function lerTexto(caminho: string): string | null {
  try {
    return fs.readFileSync(caminho, 'utf8');
  } catch {
    return null;
  }
}

/**
 * O nome de máquina que vale: a primeira linha, sem espaços nas pontas e com até 60 caracteres (o mesmo corte do
 * pareamento). Vazio ou com caractere de controle não vale (null): o nome vai para a tela, o log e a outra máquina.
 */
export function nomeDeMaquina(bruto: string | null | undefined): string | null {
  const linha = (bruto ?? '').split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  const limpo = linha.trim().slice(0, 60);
  if (!limpo || /[\u0000-\u001f\u007f-\u009f]/.test(limpo)) return null;
  return limpo;
}

/**
 * No macOS os dados ficam em `~/Library/Application Support/quadro-app`. Nas outras máquinas (Linux) seguem o XDG:
 * `$XDG_DATA_HOME/quadro-app`. A configuração (`contas.json`, `maquina`, `chaves/`) fica em `~/.config/quadro-app` nas
 * duas, ou em `$XDG_CONFIG_HOME/quadro-app`. Variável XDG com caminho relativo é ignorada, como manda a especificação.
 */
export function lerConfig(
  env: NodeJS.ProcessEnv,
  home: string = os.homedir(),
  plataforma: string = process.platform,
  nomeDoHost: string = os.hostname(),
  lerArquivo: (caminho: string) => string | null = lerTexto,
): Config {
  const pasta = (valor: string | undefined, padrao: string) => (valor ? path.resolve(expandirTil(valor, home)) : padrao);
  const suporte = path.join(home, 'Library', 'Application Support');
  const mac = plataforma === 'darwin';
  const xdg = (valor: string | undefined, padrao: string) => path.join(valor && path.isAbsolute(valor) ? valor : padrao, NOME_DAS_PASTAS);
  const pastaDados = pasta(env.QUADRO_DADOS, mac ? path.join(suporte, NOME_DAS_PASTAS) : xdg(env.XDG_DATA_HOME, path.join(home, '.local', 'share')));
  const pastaConfig = xdg(env.XDG_CONFIG_HOME, path.join(home, '.config'));
  const arquivoMaquina = path.join(pastaConfig, 'maquina');
  // A variável só vale inteira (sem quebra de linha); o arquivo vale pela primeira linha.
  const daVariavel = env.QUADRO_MAQUINA && !/[\r\n]/.test(env.QUADRO_MAQUINA.trim()) ? nomeDeMaquina(env.QUADRO_MAQUINA) : null;
  const maquina = daVariavel ?? nomeDeMaquina(lerArquivo(arquivoMaquina)) ?? nomeDeMaquina(nomeDoHost.replace(/\.(?:local|lan|home)$/i, '')) ?? (mac ? 'Mac' : 'Linux');
  const soqueteBruto = env.QUADRO_SOQUETE;
  // O túnel do par só aceita caminho sem espaço (`soqueteValido`). Dados noutra pasta, soquete junto deles: dois Quadros
  // com dados separados não disputam o mesmo soquete.
  const comOsDados = path.join(pastaDados, 'quadro.sock');
  const soquetePadrao = env.QUADRO_DADOS && soqueteValido(comOsDados) ? comOsDados : path.join(home, '.quadro-app', 'quadro.sock');
  // Caminho relativo é ignorado (vale o padrão): o túnel e o `parear.ts` precisam de um caminho absoluto.
  const soquete =
    soqueteBruto === '0'
      ? null
      : soqueteBruto && soqueteBruto !== '1' && path.isAbsolute(soqueteBruto)
        ? path.normalize(soqueteBruto)
        : soqueteBruto === '1' || env.QUADRO_SIMULAR !== '1'
          ? soquetePadrao
          : null;
  const porta = inteiro(env.QUADRO_PORTA, 1, 65535, PORTA_PADRAO);
  return {
    plataforma,
    soquete,
    arquivoRegrasAcordar: env.QUADRO_REGRAS_ACORDAR === '0' ? null : pasta(env.QUADRO_REGRAS_ACORDAR, path.resolve(import.meta.dirname, '..', 'regras', 'acordar.yml')),
    arquivoContas: pasta(env.QUADRO_CONTAS, path.join(pastaConfig, 'contas.json')),
    arquivoMaquinas: path.join(pastaDados, 'maquinas.json'),
    arquivoTokenLocal: path.join(pastaDados, 'token-local'),
    arquivoSessoes: path.join(pastaDados, 'sessoes-do-navegador.json'),
    porta,
    simular: env.QUADRO_SIMULAR === '1',
    pastaApp: pasta(env.QUADRO_PASTA_APP, path.join(home, '.claude')),
    pastaRegistroApp:
      env.QUADRO_REGISTRO_APP === '0' ? null : env.QUADRO_REGISTRO_APP ? pasta(env.QUADRO_REGISTRO_APP, '') : mac ? path.join(suporte, 'Claude', 'claude-code-sessions') : null,
    pastasISessions: env.QUADRO_ISESSIONS === '0' ? [] : env.QUADRO_ISESSIONS ? [pasta(env.QUADRO_ISESSIONS, '')] : [path.join(suporte, 'br.dinsights.isessions'), path.join(suporte, 'iSessions')],
    pastaDados,
    pastaWeb: pasta(env.QUADRO_WEB, path.resolve(import.meta.dirname, '..', 'dist', 'web')),
    terminal: env.QUADRO_TERMINAL === 'iTerm' ? 'iTerm' : 'Terminal',
    dias: inteiro(env.QUADRO_DIAS, 1, 3650, DIAS_PADRAO),
    maquina,
    arquivoMaquina,
    ociosaMs: inteiro(env.QUADRO_OCIOSA_MIN, 0, 1440, 20) * 60_000,
    tetoSegundoPlanoMs: inteiro(env.QUADRO_SEGUNDO_PLANO_MAX_H, 1, 168, 24) * 3_600_000,
    sdkClaude: env.QUADRO_CLAUDE && path.isAbsolute(env.QUADRO_CLAUDE) ? env.QUADRO_CLAUDE : null,
    bin: {
      gh: env.QUADRO_GH || 'gh',
      git: env.QUADRO_GIT || 'git',
      claude: env.QUADRO_CLAUDE || 'claude',
      ps: 'ps',
      lsof: 'lsof',
      osascript: 'osascript',
      ssh: env.QUADRO_SSH || 'ssh',
      python: env.QUADRO_PYTHON || 'python3',
      npm: env.QUADRO_NPM || npmDoNode(),
      systemctl: env.QUADRO_SYSTEMCTL || 'systemctl',
    },
    atualizar: { pasta: path.resolve(import.meta.dirname, '..'), reinicio: reinicioDe(env, plataforma) },
  };
}
