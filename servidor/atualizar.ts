// "Atualizar" o Quadro desta máquina: a versão em que ele roda e o avanço até a `origin/main`.
//
// É rodar código novo na máquina. Por isso: só a branch `main`, sem mudança local, só o `origin` que já existe no
// checkout (nenhuma URL vem do pedido), só fast-forward, e o merge vai até o commit exato que foi conferido. O build
// que falha não reinicia nada e devolve a pasta ao commit de antes. No Linux, quem reinicia é o systemd, pedido só
// depois de a resposta sair; sem ele, nada reinicia daqui. Em simular, só descreve.

import type { ReinicioDoQuadro, ResultadoAcao, VersaoDoQuadro } from '../compartilhado/tipos.ts';
import type { Registrar } from './acoes/registro.ts';
import type { ResultadoComando, Rodar } from './exec.ts';

/** A unidade de usuário do systemd. */
const UNIDADE_QUADRO = 'quadro-app';

/** Uma busca (`git fetch`) a cada 5 minutos no máximo: abrir a tela Máquinas várias vezes não martela o GitHub. */
const BUSCA_VALE_MS = 5 * 60_000;
/** Depois de a resposta sair: o systemd derruba este processo, e a resposta tem de já ter ido. */
const ESPERA_REINICIO_MS = 1500;
const PRAZO_GIT_MS = 30_000;
const PRAZO_FETCH_MS = 90_000;
const PRAZO_NPM_MS = 15 * 60_000;

export type DepsAtualizar = {
  /** O checkout do Quadro (a raiz do repositório de onde este servidor roda). */
  pasta: string;
  maquina: string;
  simular: boolean;
  reinicio: ReinicioDoQuadro;
  rodar: Rodar;
  bin: { git: string; npm: string; systemctl: string };
  /** O ambiente acrescentado ao npm: o PATH com a pasta do node deste servidor (o npm e o build rodam `#!/usr/bin/env node`). */
  envNpm?: Record<string, string>;
  registrar: Registrar;
  agora: () => number;
  agendar?: (fn: () => void, ms: number) => void;
  /** Por que reiniciar agora derrubaria algo (um turno em andamento, um terminal aberto); null: livre. */
  ocupado?: () => string | null;
};

const curto = (sha: string) => sha.slice(0, 12);
const primeiraLinha = (r: ResultadoComando): string => (r.erro || r.saida).trim().split('\n')[0]?.slice(0, 300) || `saiu com o código ${r.codigo}`;
/** O fim do que o npm escreveu (o erro do tsc ou do vite fica no fim): até 12 linhas e 1500 caracteres. */
function fimDaSaida(r: ResultadoComando): string {
  const linhas = `${r.saida}\n${r.erro}`
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== '');
  const fim = linhas.slice(-12).join('\n');
  return (fim.length > 1500 ? `…${fim.slice(-1500)}` : fim) || `saiu com o código ${r.codigo}`;
}

type Conferencia = { branch: string | null; alteracoes: string[] | null; temOrigin: boolean };

function impedimentoDe(c: Conferencia): string | null {
  if (c.branch !== 'main') return c.branch ? `O checkout do Quadro está na branch ${c.branch}, não na main: "Atualizar" só avança a main.` : 'O checkout do Quadro não está numa branch (HEAD solto): "Atualizar" só avança a main.';
  if (c.alteracoes === null) return 'O git não respondeu sobre as mudanças locais do checkout: na dúvida, nada é atualizado.';
  if (c.alteracoes.length) {
    const n = c.alteracoes.length;
    const exemplos = c.alteracoes.slice(0, 3).join(', ');
    return `O checkout do Quadro tem ${n === 1 ? '1 arquivo' : `${n} arquivos`} com mudança local (${exemplos}${n > 3 ? ', …' : ''}): guarde ou desfaça antes de atualizar.`;
  }
  if (!c.temOrigin) return 'O checkout do Quadro não tem o remoto origin: não há de onde buscar a versão nova.';
  return null;
}

export function criarAtualizador(d: DepsAtualizar) {
  const git = (args: string[], prazoMs = PRAZO_GIT_MS) => d.rodar(d.bin.git, args, { cwd: d.pasta, timeoutMs: prazoMs, env: { GIT_TERMINAL_PROMPT: '0' } });
  const npm = (args: string[]) => d.rodar(d.bin.npm, args, { cwd: d.pasta, timeoutMs: PRAZO_NPM_MS, ...(d.envNpm ? { env: d.envNpm } : {}) });
  const agendar = d.agendar ?? ((fn, ms) => void setTimeout(fn, ms).unref?.());
  const iso = () => new Date(d.agora()).toISOString();

  /** O commit que este processo carregou ao subir (lido uma vez, antes de qualquer atualização). */
  let commitDoProcesso: string | null = null;
  let iniciado: Promise<void> | null = null;
  let buscadoEm: number | null = null;
  let erroBusca: string | null = null;
  let atualizando = false;
  let ultima: VersaoDoQuadro['ultima'] = null;

  const lerHead = async (): Promise<string | null> => {
    const r = await git(['rev-parse', 'HEAD']);
    const sha = r.saida.trim();
    return r.codigo === 0 && /^[0-9a-f]{40,64}$/.test(sha) ? sha : null;
  };
  const lerOrigem = async (): Promise<string | null> => {
    const r = await git(['rev-parse', '--verify', 'origin/main^{commit}']);
    const sha = r.saida.trim();
    return r.codigo === 0 && /^[0-9a-f]{40,64}$/.test(sha) ? sha : null;
  };

  async function conferir(): Promise<Conferencia> {
    const [b, s, o] = await Promise.all([git(['symbolic-ref', '--quiet', '--short', 'HEAD']), git(['status', '--porcelain']), git(['remote'])]);
    return {
      branch: b.codigo === 0 ? b.saida.trim() || null : null,
      alteracoes: s.codigo === 0 ? s.saida.split('\n').filter((l) => l.trim() !== '').map((l) => l.slice(3).trim()) : null,
      temOrigin: o.codigo === 0 && o.saida.split('\n').some((l) => l.trim() === 'origin'),
    };
  }

  /** `git fetch` do `origin` que já está no checkout, só da `main`: muda só a `origin/main`, nunca a pasta. */
  async function buscar(): Promise<boolean> {
    const r = await git(['fetch', '--quiet', '--no-tags', 'origin', 'main'], PRAZO_FETCH_MS);
    if (r.codigo !== 0) {
      erroBusca = r.codigo === 124 ? 'o git fetch passou do prazo' : primeiraLinha(r);
      return false;
    }
    buscadoEm = d.agora();
    erroBusca = null;
    return true;
  }

  const iniciar = (): Promise<void> => {
    iniciado ??= lerHead().then((sha) => void (commitDoProcesso = sha));
    return iniciado;
  };

  async function versao(o: { buscar: boolean }): Promise<VersaoDoQuadro> {
    await iniciar();
    // Em simulação, nada vai à rede: vale a origin/main da última busca que alguém fez.
    if (o.buscar && !d.simular && !atualizando && (buscadoEm === null || d.agora() - buscadoEm > BUSCA_VALE_MS)) await buscar();
    const [checkout, c, data, atras] = await Promise.all([
      lerHead(),
      conferir(),
      git(['log', '-1', '--format=%cI', 'HEAD']),
      git(['rev-list', '--count', 'HEAD..origin/main']),
    ]);
    return {
      maquina: d.maquina,
      simular: d.simular,
      commit: commitDoProcesso,
      checkout,
      data: data.codigo === 0 ? data.saida.trim() || null : null,
      branch: c.branch,
      atras: atras.codigo === 0 && /^\d+$/.test(atras.saida.trim()) ? Number(atras.saida.trim()) : null,
      alteracoes: c.alteracoes?.length ?? null,
      erroBusca,
      reinicio: d.reinicio,
      impedimento: impedimentoDe(c),
      atualizando,
      ultima,
    };
  }

  const recusa = (mensagem: string, passos: string[] = []): ResultadoAcao => ({ ok: false, simulado: false, mensagem, passos });

  async function reiniciar(): Promise<void> {
    // Registrado antes: o systemd encerra este processo logo depois do último pedido.
    await d.registrar({ acao: 'reiniciar-quadro', alvo: d.maquina, resultado: 'pedido', simulado: false, detalhe: { unidades: [UNIDADE_QUADRO] } }).catch(() => {});
    // `--no-block`: o pedido entra na fila do systemd e o systemctl volta na hora; o reinício não depende deste processo.
    const r = await d.rodar(d.bin.systemctl, ['--user', '--no-block', 'restart', UNIDADE_QUADRO], { timeoutMs: PRAZO_GIT_MS });
    if (r.codigo !== 0) {
      const erro = primeiraLinha(r);
      ultima = { em: iso(), ok: false, mensagem: `Atualizado, mas o systemctl não reiniciou o Quadro: ${erro}. Reinicie à mão: systemctl --user restart quadro.` };
      atualizando = false;
      await d.registrar({ acao: 'reiniciar-quadro', alvo: UNIDADE_QUADRO, resultado: 'falhou', simulado: false, detalhe: { erro } }).catch(() => {});
    }
  }

  async function atualizar(por: string): Promise<ResultadoAcao> {
    if (atualizando) return recusa('O Quadro desta máquina já está atualizando: espere a resposta.');
    atualizando = true;
    let reiniciando = false;
    const registrar = (resultado: string, detalhe: Record<string, unknown>) =>
      d.registrar({ acao: 'atualizar-quadro', alvo: d.maquina, resultado, simulado: resultado === 'simulado', detalhe: { por, ...detalhe } }).catch(() => {});
    const terminar = (r: ResultadoAcao): ResultadoAcao => {
      ultima = { em: iso(), ok: r.ok, mensagem: r.mensagem };
      return r;
    };
    try {
      await iniciar();
      const c = await conferir();
      const impedimento = impedimentoDe(c);
      if (impedimento) {
        await registrar('recusado', { motivo: impedimento });
        return terminar(recusa(impedimento));
      }
      if (!d.simular && !(await buscar())) {
        await registrar('falhou', { passo: 'fetch', erro: erroBusca });
        return terminar(recusa(`Não consegui buscar a versão nova (git fetch origin main): ${erroBusca}. Nada mudou.`));
      }
      const [antes, novo] = await Promise.all([lerHead(), lerOrigem()]);
      if (!antes || !novo) {
        await registrar('falhou', { passo: 'rev-parse' });
        return terminar(recusa('Não consegui ler o commit do checkout ou o da origin/main: nada mudou.'));
      }
      if (antes === novo) {
        await registrar('feito', { de: curto(antes), para: curto(novo), nada: true });
        return terminar({ ok: true, simulado: d.simular, mensagem: `O Quadro de ${d.maquina} já está em dia com a origin/main (${curto(antes)}).`, passos: [] });
      }
      const ff = await git(['merge-base', '--is-ancestor', antes, novo]);
      if (ff.codigo !== 0) {
        const motivo = ff.codigo === 1 ? `A main do checkout (${curto(antes)}) não é ancestral da origin/main (${curto(novo)}): não é fast-forward. Resolva à mão.` : `O git não conseguiu conferir o fast-forward: ${primeiraLinha(ff)}`;
        await registrar('recusado', { de: curto(antes), para: curto(novo), motivo });
        return terminar(recusa(motivo));
      }
      const diff = await git(['diff', '--name-only', antes, novo]);
      if (diff.codigo !== 0) {
        await registrar('falhou', { passo: 'diff', erro: primeiraLinha(diff) });
        return terminar(recusa(`Não consegui ver o que muda entre ${curto(antes)} e ${curto(novo)}: ${primeiraLinha(diff)}`));
      }
      const arquivos = diff.saida.split('\n').filter((l) => l.trim() !== '');
      const lock = arquivos.includes('package-lock.json');
      const passos = [
        `Avançar a main de ${curto(antes)} para ${curto(novo)} (git merge --ff-only, só até o commit conferido)`,
        lock ? 'Instalar as dependências (npm ci): o package-lock.json mudou' : 'Sem npm ci: o package-lock.json não mudou',
        'Compilar (npm run build)',
        d.reinicio === 'systemd'
          ? `Reiniciar: systemctl --user restart ${UNIDADE_QUADRO}`
          : 'Não reinicia daqui: reinicie o servidor à mão',
      ];
      const detalhe = { de: curto(antes), para: curto(novo), arquivos: arquivos.length, npmCi: lock };
      if (d.simular) {
        await registrar('simulado', detalhe);
        return terminar({ ok: true, simulado: true, mensagem: `Simulação: nada mudou. O Quadro de ${d.maquina} iria de ${curto(antes)} para ${curto(novo)} (${arquivos.length} ${arquivos.length === 1 ? 'arquivo' : 'arquivos'}).`, passos });
      }
      const ocupado = d.reinicio === 'systemd' ? (d.ocupado?.() ?? null) : null;
      if (ocupado) {
        await registrar('recusado', { ...detalhe, motivo: ocupado });
        return terminar(recusa(`Agora não: ${ocupado}, e o reinício derrubaria. Tente quando terminar.`, passos));
      }

      const merge = await git(['merge', '--ff-only', novo], 120_000);
      if (merge.codigo !== 0) {
        await registrar('falhou', { ...detalhe, passo: 'merge', erro: primeiraLinha(merge) });
        return terminar(recusa(`O git merge --ff-only falhou: ${primeiraLinha(merge)}. Nada reiniciou.`, passos));
      }
      /** Volta a pasta ao commit de antes (sem mudança local, `--keep` só move o HEAD) e refaz o que o de antes precisa. */
      const voltar = async (): Promise<boolean> => {
        if ((await lerHead()) !== novo) return false;
        if ((await git(['reset', '--keep', antes], 120_000)).codigo !== 0) return false;
        if (lock && (await npm(['ci'])).codigo !== 0) return false;
        return (await npm(['run', 'build'])).codigo === 0;
      };
      const falhou = async (passo: 'npm ci' | 'build', r: ResultadoComando) => {
        const motivo = r.codigo === 124 ? `o ${passo} passou do prazo` : fimDaSaida(r);
        const voltou = await voltar();
        await registrar('falhou', { ...detalhe, passo, erro: motivo.split('\n').at(-1)!.slice(0, 300), voltou });
        const depois = voltou ? `A pasta voltou para ${curto(antes)}, e nada reiniciou.` : `Não consegui voltar a pasta para ${curto(antes)}: confira o checkout antes de reiniciar. Nada reiniciou.`;
        return terminar(recusa(`O ${passo} falhou:\n${motivo}\n${depois}`, passos));
      };
      if (lock) {
        const ci = await npm(['ci']);
        if (ci.codigo !== 0) return await falhou('npm ci', ci);
      }
      const build = await npm(['run', 'build']);
      if (build.codigo !== 0) return await falhou('build', build);

      await registrar('feito', detalhe);
      if (d.reinicio === 'systemd') {
        reiniciando = true;
        agendar(() => void reiniciar().catch(() => {}), ESPERA_REINICIO_MS);
        return terminar({ ok: true, simulado: false, mensagem: `Atualizado para ${curto(novo)}. O Quadro de ${d.maquina} reinicia em instantes.`, passos });
      }
      return terminar({ ok: true, simulado: false, mensagem: `Atualizado para ${curto(novo)}; reinicie o servidor do Quadro para valer.`, passos });
    } finally {
      // Com o reinício pedido, continua "atualizando" até o systemd encerrar este processo.
      if (!reiniciando) atualizando = false;
    }
  }

  return { iniciar, versao, atualizar };
}
