// "Abrir no terminal" e "Continuar em outra conta" para um assunto de outra máquina. A janela abre nesta máquina
// (a que tem o Terminal) e roda `ssh -t -- <host> '<comando de retomar lá>'`. A divisão do trabalho:
//   - a máquina do assunto faz tudo o que não é abrir janela: as conferências de sempre e, em "Continuar em outra
//     conta", a cópia da transcrição entre as contas dela e o registro da conta nova. Devolve dados
//     (`DadosDeRetomada`), nunca uma linha de shell;
//   - esta máquina confere os dados, monta o comando com o mesmo `comandoRetomar`, embrulha para o ssh
//     (`comandoSsh`) e abre o Terminal.
// O host do ssh vem só do registro do pareamento desta máquina (`MaquinaPareada.host`, o mesmo do túnel): nunca do
// pedido do navegador nem da resposta da outra máquina. O servidor não executa `ssh` nenhum aqui: a linha vai para
// a janela da pessoa. Em modo simular, nenhuma máquina é consultada e nada abre.

import type { ResultadoAcao } from '../../compartilhado/tipos.ts';
import type { GerenteDeMaquinas } from '../maquinas/gerente.ts';
import { hostValido } from '../maquinas/tunel.ts';
import { ehUuid } from '../processos.ts';
import type { Registrar } from './registro.ts';
import { comandoRetomar, comandoSsh, lerDadosDeRetomada, type AbrirTerminal, type DadosDeRetomada } from './terminal.ts';

/** O que a máquina do assunto responde: os dados para retomar lá, ou por que não dá. */
export type RespostaDeRetomada = { ok: true; dados: DadosDeRetomada } | { ok: false; mensagem: string };

/** O que a máquina do assunto faz a pedido de outra (`pedidoPor`), pelas rotas `/par/terminal/*`. */
export type LadoTerminal = {
  /** "Abrir no terminal": só confere e devolve os dados. */
  retomar(id: string, pedidoPor: string): Promise<RespostaDeRetomada>;
  /** "Continuar em outra conta": confere, copia entre as contas desta máquina, registra a conta nova e devolve os dados. */
  continuar(id: string, contaId: string, pedidoPor: string): Promise<RespostaDeRetomada>;
};

export type DepsTerminalRemoto = {
  simular: boolean;
  maquinas: Pick<GerenteDeMaquinas, 'chamar' | 'nomeDe' | 'hostDe' | 'atualizar'>;
  /** Abre o terminal desta máquina. null: aqui não há Terminal (fora do macOS), e a linha volta para a pessoa copiar. */
  abrir: AbrirTerminal | null;
  /** O nome do terminal, para as mensagens ("Terminal" ou "iTerm"). */
  terminal: string;
  /** Binário do ssh (`cfg.bin.ssh`), como vai escrito na linha. */
  ssh: string;
  registrar: Registrar;
};

export type TerminalRemoto = ReturnType<typeof criarTerminalRemoto>;

const textoDoErro = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const semPonto = (t: string): string => t.replace(/[.\s]+$/, '');

export function criarTerminalRemoto(d: DepsTerminalRemoto) {
  /** Sem `contaId` é "Abrir no terminal"; com ele, "Continuar em outra conta" (a conta é uma das contas de lá). */
  async function executar(o: { maquina: string; id: string; contaId?: string }): Promise<ResultadoAcao> {
    const recusa = (mensagem: string, passos: string[] = []): ResultadoAcao => ({ ok: false, simulado: false, mensagem, passos });
    const nome = d.maquinas.nomeDe(o.maquina);
    const host = d.maquinas.hostDe(o.maquina);
    if (!nome || !host) return recusa('Máquina desconhecida: ela não está pareada com este Quadro.');
    if (!ehUuid(o.id)) return recusa('Esta sessão não tem um id que o Quadro saiba retomar.');
    if (!hostValido(host)) return recusa(`O nome de host SSH guardado para a máquina ${nome} é inválido. Esqueça a máquina e pareie de novo.`);

    const continuar = o.contaId !== undefined;
    const acao = continuar ? 'continuar' : 'abrir-terminal';
    const alvo = { maquina: nome, host };
    const pedido = continuar
      ? `Pedir à máquina ${nome} que confira a sessão, copie a transcrição para a conta escolhida (entre as contas dela) e registre a conta nova`
      : `Pedir à máquina ${nome} que confira a sessão (id, pasta, sessão em uso) e devolva a pasta, a conta e o caminho do claude de lá`;
    const onde = d.abrir ? `Abrir o ${d.terminal} desta máquina com` : 'Mostrar para você copiar (esta máquina não tem Terminal para o Quadro abrir)';
    const passos = (linha: string): string[] => [pedido, `${onde}: ${linha}`];
    // Antes de a outra máquina responder, a linha só pode ser descrita.
    const esboco = comandoSsh({ ssh: d.ssh, host, comando: `<comando de retomar na máquina ${nome}>` });

    if (d.simular) {
      await d.registrar({ acao, alvo: o.id, resultado: 'simulado', simulado: true, detalhe: alvo });
      return {
        ok: true,
        simulado: true,
        mensagem: `Simulação: nenhuma máquina foi consultada e nada foi ${continuar ? 'copiado nem aberto' : 'aberto'}. A conversa da máquina ${nome} abriria num terminal daqui, por ssh.`,
        passos: passos(esboco),
      };
    }

    const r = await d.maquinas.chamar(o.maquina, {
      metodo: 'POST',
      caminho: continuar ? '/par/terminal/continuar' : '/par/terminal/retomar',
      corpo: continuar ? { id: o.id, contaId: o.contaId } : { id: o.id },
      // A cópia de uma conversa grande entre as contas de lá pode demorar.
      prazoMs: continuar ? 300_000 : 20_000,
    });
    if (!r.ok) {
      if (r.status === null) {
        const semResposta = `A máquina ${nome} não respondeu (${semPonto(r.motivo)}).`;
        if (!continuar) return recusa(semResposta, passos(esboco));
        // "Não sei" não vira "nada foi feito": a cópia pode ter acontecido antes de a resposta se perder.
        await d.registrar({ acao, alvo: o.id, resultado: 'falhou', simulado: false, detalhe: { ...alvo, erro: semResposta } });
        return recusa(`${semResposta} Se a cópia chegou a ser feita lá, o assunto já aparece na conta nova: use "Abrir no terminal".`, passos(esboco));
      }
      if (r.status === 404 && r.motivo === 'rota desconhecida') {
        return recusa(`O Quadro da máquina ${nome} ainda não conhece esta ação. Atualize o Quadro de lá (git pull) e reinicie o serviço.`, passos(esboco));
      }
      return recusa(`A máquina ${nome} recusou: ${r.motivo}`, passos(esboco));
    }
    const resposta = r.dados as { ok?: unknown; mensagem?: unknown; dados?: unknown } | null;
    if (resposta?.ok !== true) {
      // A recusa de lá (sessão em uso, pasta que não existe mais…) é texto da outra máquina: aparece como texto.
      const dela = resposta?.ok === false && typeof resposta.mensagem === 'string' && resposta.mensagem.trim() ? resposta.mensagem.slice(0, 600) : null;
      return recusa(dela ?? `A máquina ${nome} respondeu sem os dados da sessão.`, passos(esboco));
    }

    let linha: string;
    try {
      const dados = lerDadosDeRetomada(resposta.dados, o.id);
      linha = comandoSsh({ ssh: d.ssh, host, comando: comandoRetomar({ cwd: dados.pasta, pastaConta: dados.pastaConta, sessionId: dados.sessionId, claude: dados.claude, ...(dados.confia ? {} : { semProjeto: true }) }) });
    } catch (e) {
      const motivo = `A máquina ${nome} respondeu com dados que não viram comando (${semPonto(textoDoErro(e))}).${continuar ? ' Ela diz que já copiou a conversa e registrou a conta nova: confira lá.' : ''}`;
      await d.registrar({ acao, alvo: o.id, resultado: 'falhou', simulado: false, detalhe: { ...alvo, erro: motivo } });
      return recusa(motivo, passos(esboco));
    }
    const detalhe = { ...alvo, comando: linha, ...(continuar ? { conta: o.contaId } : {}) };
    // A conta do assunto mudou lá: o quadro de lá é relido já, em vez de esperar o próximo ciclo.
    if (continuar) await d.maquinas.atualizar().catch(() => {});

    if (!d.abrir) {
      await d.registrar({ acao, alvo: o.id, resultado: 'feito', simulado: false, detalhe: { ...detalhe, copiar: true } });
      return {
        ok: true,
        simulado: false,
        mensagem: `${continuar ? `A conversa foi copiada na máquina ${nome}. ` : ''}Esta máquina não tem Terminal para o Quadro abrir: copie o comando e rode num terminal daqui para entrar na conversa da máquina ${nome}, por ssh.`,
        passos: passos(linha),
        comando: linha,
        copiar: true,
      };
    }
    try {
      await d.abrir(linha);
    } catch (e) {
      await d.registrar({ acao, alvo: o.id, resultado: 'falhou', simulado: false, detalhe: { ...detalhe, erro: textoDoErro(e) } });
      const antes = continuar ? `A conversa já foi copiada e a conta nova registrada na máquina ${nome}, mas a janela` : 'A janela';
      return { ok: false, simulado: false, mensagem: `${antes} não abriu (${semPonto(textoDoErro(e))}). Copie o comando e rode num terminal daqui.`, passos: passos(linha), comando: linha, copiar: true };
    }
    await d.registrar({ acao, alvo: o.id, resultado: 'feito', simulado: false, detalhe });
    return {
      ok: true,
      simulado: false,
      mensagem: continuar ? `A conversa foi copiada na máquina ${nome} e aberta no ${d.terminal} daqui, por ssh, na conta nova.` : `Conversa da máquina ${nome} aberta no ${d.terminal} daqui, por ssh.`,
      passos: passos(linha),
      comando: linha,
    };
  }

  return {
    /** "Abrir no terminal" de um assunto da máquina pareada `maquina`. */
    abrir: (maquina: string, id: string): Promise<ResultadoAcao> => executar({ maquina, id }),
    /** "Continuar em outra conta" de um assunto da máquina pareada `maquina`, numa conta de lá. */
    continuar: (maquina: string, id: string, contaId: string): Promise<ResultadoAcao> => executar({ maquina, id, contaId }),
  };
}
