// As máquinas pareadas com este servidor, nos dois papéis. Como quem liga: guarda host, soquete e token de cada
// máquina, mantém a ligação (o túnel SSH) e o último quadro que ela devolveu. Como quem recebe (a máquina nova): mostra
// o código de uso único, troca por um token e confere o token dos pares. Em modo simular nenhuma ligação é aberta e
// nada é enviado.

import type { MaquinaInfo, Quadro, ResultadoAcao } from '../../compartilhado/tipos.ts';
import { bearer } from './acessoLocal.ts';
import { gravarCofre, lerCofre, type Cofre, type MaquinaPareada, type Par } from './cofre.ts';
import { chamarPar, type Ligacao, type PedidoPar, type RespostaPar } from './par.ts';
import { criarPareamento, tokenConfere } from './pareamento.ts';
import { hostValido, soqueteValido } from './tunel.ts';

export const MAQUINA_LOCAL = 'local';
/**
 * O host vira o id da máquina, e a interface monta o id do cartão como `<maquina>:<id>`. `local` é esta máquina e
 * `tarefa:` é um prefixo reservado da interface: uma máquina com um desses nomes se confundiria com eles.
 */
const HOSTS_RESERVADOS = new Set([MAQUINA_LOCAL, 'tarefa']);
const PARADO = 'fora do ar: o servidor está parando';
const SIMULACAO = 'Simulação: o túnel SSH não é aberto e nada é enviado a outra máquina.';

export type DepsMaquinas = {
  /** `maquinas.json`, sempre 0600. */
  arquivo: string;
  /** Nome desta máquina (`cfg.maquina`). */
  nome: string;
  /** O soquete desta máquina (`cfg.soquete`): vai junto do código, porque a outra pede os dois. */
  soquete: string | null;
  simular: boolean;
  agora: () => number;
  /** Abre a ligação com uma máquina: o túnel SSH; nos testes, um soquete daqui. */
  ligar: (m: { host: string; soquete: string }) => Ligacao;
  /** O quadro de alguma máquina (ou o estado dela) mudou. */
  aoMudar: () => void;
};

type Remota = {
  ligacao: Ligacao;
  quadro: Quadro | null;
  vistoEm: string | null;
  estado: 'ligada' | 'fora do ar';
  motivo: string | null;
  /** Filtros do quadro que a interface pediu por último (`headless=…&dias=…`). */
  consulta: string;
  assinatura: string;
};

export type AcessoMaquina = { soquete: string; token: string; nome: string } | { erro: string; status: number };
export type GerenteDeMaquinas = Awaited<ReturnType<typeof criarGerenteDeMaquinas>>;

const textoDoErro = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export async function criarGerenteDeMaquinas(d: DepsMaquinas) {
  /** O cofre existe e não deu para ler: nada é gravado por cima dele, e parear recusa com este motivo. */
  let problema: string | null = null;
  let cofre: Cofre = await lerCofre(d.arquivo).catch((e: unknown) => {
    problema = textoDoErro(e);
    return { maquinas: [], pares: [] };
  });
  const pareamento = criarPareamento({ agora: d.agora });
  const remotas = new Map<string, Remota>();
  /** Depois de `parar`, nenhuma ligação nova abre: um túnel aberto depois sobraria como processo órfão. */
  let parado = false;

  let fila: Promise<unknown> = Promise.resolve();
  /** Uma gravação de cada vez: a alteração é aplicada sobre o cofre como ele estiver na vez dela. */
  function gravar(alterar: (c: Cofre) => Cofre): Promise<void> {
    if (problema) return Promise.reject(new Error(problema));
    const passo = fila.then(async () => {
      const novo = alterar(cofre);
      await gravarCofre(d.arquivo, novo);
      cofre = novo;
    });
    fila = passo.catch(() => {});
    return passo;
  }

  const nova = (ligacao: Ligacao): Remota => ({ ligacao, quadro: null, vistoEm: null, estado: 'fora do ar', motivo: 'ainda não respondeu', consulta: '', assinatura: '' });
  function remota(m: MaquinaPareada): Remota {
    let r = remotas.get(m.id);
    if (!r) {
      r = nova(d.ligar({ host: m.host, soquete: m.soquete }));
      remotas.set(m.id, r);
    }
    return r;
  }
  const pareada = (id: string): MaquinaPareada | undefined => cofre.maquinas.find((m) => m.id === id);

  const local = (): MaquinaInfo => ({ id: MAQUINA_LOCAL, nome: d.nome, local: true, estado: 'ligada', vistoEm: null, host: null, motivo: null });
  function info(m: MaquinaPareada): MaquinaInfo {
    const base = { id: m.id, nome: m.nome, local: false, host: m.host };
    if (d.simular) return { ...base, estado: 'simulada', vistoEm: null, motivo: SIMULACAO };
    const r = remotas.get(m.id);
    return { ...base, estado: r?.estado ?? 'fora do ar', vistoEm: r?.vistoEm ?? null, motivo: r?.estado === 'ligada' ? null : (r?.motivo ?? 'ainda não respondeu') };
  }

  async function chamar(id: string, p: PedidoPar): Promise<RespostaPar> {
    const m = pareada(id);
    if (!m) return { ok: false, status: 404, motivo: 'máquina desconhecida' };
    if (d.simular) return { ok: false, status: 409, motivo: SIMULACAO };
    if (parado) return { ok: false, status: null, motivo: PARADO };
    return chamarPar(remota(m).ligacao, m.token, p);
  }

  let atualizando: Promise<void> | null = null;
  let proxima: Promise<void> | null = null;
  /**
   * Pede o quadro de cada máquina, com prazo curto e todas ao mesmo tempo. Quem não responde fica "fora do
   * ar" com o último quadro. Uma rodada de cada vez: quem chama no meio de uma espera por outra, inteira,
   * que começa depois (a resposta nunca é mais velha que o pedido).
   */
  function atualizar(): Promise<void> {
    if (d.simular || parado) return Promise.resolve();
    if (atualizando) {
      proxima ??= atualizando.then(() => {
        proxima = null;
        return atualizar();
      });
      return proxima;
    }
    atualizando = (async () => {
      let mudou = false;
      await Promise.all(
        cofre.maquinas.map(async (m) => {
          const r = remota(m);
          const resposta = await chamarPar(r.ligacao, m.token, { caminho: `/par/api/quadro${r.consulta ? `?${r.consulta}` : ''}`, prazoMs: 4000 });
          if (resposta.ok) {
            r.quadro = resposta.dados as Quadro;
            r.estado = 'ligada';
            r.motivo = null;
            r.vistoEm = new Date(d.agora()).toISOString();
          } else {
            r.estado = 'fora do ar';
            r.motivo = resposta.status === 401 ? 'a máquina recusou o token: pareie de novo' : resposta.motivo;
          }
          const assinatura = JSON.stringify([r.estado, r.motivo, r.quadro ? { ...r.quadro, geradoEm: '' } : null]);
          if (assinatura !== r.assinatura) {
            r.assinatura = assinatura;
            mudou = true;
          }
        }),
      );
      if (mudou) d.aoMudar();
    })().finally(() => {
      atualizando = null;
    });
    return atualizando;
  }

  return {
    nome: d.nome,
    /** Esta máquina e as pareadas, sem o quadro delas. O token nunca sai daqui. */
    lista: (): MaquinaInfo[] => [local(), ...cofre.maquinas.map(info)],
    /** O mesmo, com o último quadro de cada pareada. Nunca espera a rede: o que mudar chega pelo `aoMudar`. */
    quadros(consulta: string): MaquinaInfo[] {
      return [
        local(),
        ...cofre.maquinas.map((m) => {
          if (d.simular) return { ...info(m), quadro: null };
          if (parado) return { ...info(m), quadro: remotas.get(m.id)?.quadro ?? null };
          const r = remota(m);
          if (r.consulta !== consulta) {
            r.consulta = consulta;
            void atualizar();
          }
          return { ...info(m), quadro: r.quadro };
        }),
      ];
    },
    nomeDe: (id: string): string | null => pareada(id)?.nome ?? null,
    /** O Host do `~/.ssh/config` guardado no pareamento (o mesmo do túnel). É a única fonte do host de um `ssh` para a máquina. */
    hostDe: (id: string): string | null => pareada(id)?.host ?? null,
    chamar,
    atualizar,
    /** Soquete e token para falar direto com a máquina (repasse e envio de arquivos). Fica só no servidor. */
    async acesso(id: string): Promise<AcessoMaquina> {
      const m = pareada(id);
      if (!m) return { erro: 'máquina desconhecida', status: 404 };
      if (d.simular) return { erro: SIMULACAO, status: 409 };
      if (parado) return { erro: PARADO, status: 502 };
      try {
        return { soquete: await remota(m).ligacao.soquete(), token: m.token, nome: m.nome };
      } catch (e) {
        return { erro: `A máquina ${m.nome} está fora do ar (${textoDoErro(e).replace(/^fora do ar: /, '')}).`, status: 502 };
      }
    },

    /** A pessoa digitou aqui o código que a máquina nova mostrou. */
    async parear(p: { host: string; soquete: string; codigo: string }): Promise<ResultadoAcao> {
      const passos = [
        `Abrir o túnel: ssh -N -L <soquete daqui>:${p.soquete} -- ${p.host}`,
        'Trocar o código de uso único por um token entre os dois servidores',
        `Guardar o token em ${d.arquivo}, com permissão 0600`,
      ];
      const recusa = (mensagem: string): ResultadoAcao => ({ ok: false, simulado: false, mensagem, passos });
      if (!hostValido(p.host)) return recusa('Nome de host SSH inválido: use o nome de um Host do ~/.ssh/config.');
      if (HOSTS_RESERVADOS.has(p.host.toLowerCase())) return recusa(`O nome "${p.host}" é reservado pelo Quadro e não serve de id de máquina. Dê outro nome ao Host no ~/.ssh/config.`);
      if (!soqueteValido(p.soquete)) return recusa('Caminho do soquete inválido: use o caminho absoluto que a outra máquina mostrou junto com o código, como /home/voce/.quadro-app/quadro.sock.');
      if (!/^\d{4}[- ]?\d{4}$/.test(p.codigo.trim())) return recusa('O código tem 8 dígitos, como 1234-5678.');
      if (problema) return recusa(problema);
      if (d.simular) return { ok: true, simulado: true, mensagem: `Simulação: nenhum túnel foi aberto e nenhum código foi trocado. A máquina ${p.host} seria pareada.`, passos };
      const ligacao = d.ligar({ host: p.host, soquete: p.soquete });
      const r = await chamarPar(ligacao, null, { metodo: 'POST', caminho: '/par/parear', corpo: { codigo: p.codigo.trim(), nome: d.nome }, prazoMs: 20_000 });
      const dados = r.ok ? (r.dados as { token?: unknown; maquina?: unknown } | null) : null;
      const token = typeof dados?.token === 'string' ? dados.token : '';
      if (!r.ok || !token) {
        await ligacao.parar();
        return recusa(r.ok ? 'A outra máquina respondeu sem token. Nada foi guardado.' : `Não consegui parear com ${p.host}: ${r.motivo}`);
      }
      const nome = typeof dados?.maquina === 'string' && dados.maquina.trim() ? dados.maquina.trim().slice(0, 60) : p.host;
      // Dois nomes iguais se atropelam (a outra máquina guarda um par por nome). O token recém-trocado é
      // devolvido à outra máquina, e nada é guardado aqui.
      const comparavel = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
      const repetida = [d.nome, ...cofre.maquinas.filter((m) => m.id !== p.host).map((m) => m.nome)].find((n) => comparavel(n) === comparavel(nome));
      if (repetida !== undefined) {
        await chamarPar(ligacao, token, { metodo: 'POST', caminho: '/par/esquecer', corpo: {}, prazoMs: 4000 });
        await ligacao.parar();
        const quem = repetida === d.nome ? 'esta máquina' : 'outra máquina pareada';
        return recusa(`A máquina de ${p.host} se chama "${nome}", o mesmo nome de ${quem}. Dê a ela um nome único (Máquinas, "Cadastrar máquina", ou QUADRO_MAQUINA) e pareie de novo. Nada foi guardado.`);
      }
      try {
        await gravar((c) => ({ ...c, maquinas: [...c.maquinas.filter((m) => m.id !== p.host), { id: p.host, nome, host: p.host, soquete: p.soquete, token }] }));
      } catch (e) {
        await ligacao.parar();
        return recusa(`A máquina respondeu, mas não consegui guardar o token: ${textoDoErro(e)}`);
      }
      await remotas.get(p.host)?.ligacao.parar();
      remotas.set(p.host, nova(ligacao));
      await atualizar();
      d.aoMudar();
      return { ok: true, simulado: false, mensagem: `Máquina ${nome} pareada.`, passos };
    },

    async esquecer(id: string): Promise<ResultadoAcao> {
      const m = pareada(id);
      if (!m) return { ok: false, simulado: false, mensagem: 'Máquina desconhecida.', passos: [] };
      const passos = ['Pedir à outra máquina que esqueça o token deste servidor', 'Fechar o túnel SSH', `Apagar a máquina e o token de ${d.arquivo}`];
      if (d.simular) return { ok: true, simulado: true, mensagem: `Simulação: nada foi apagado. A máquina ${m.nome} seria esquecida.`, passos };
      const r = remota(m);
      const revogado = await chamarPar(r.ligacao, m.token, { metodo: 'POST', caminho: '/par/esquecer', corpo: {}, prazoMs: 4000 });
      await r.ligacao.parar();
      remotas.delete(id);
      await gravar((c) => ({ ...c, maquinas: c.maquinas.filter((x) => x.id !== id) }));
      d.aoMudar();
      const resto = revogado.ok ? '' : ` Ela não respondeu: o token continua guardado lá até ser apagado de ${m.nome}.`;
      return { ok: true, simulado: false, mensagem: `Máquina ${m.nome} esquecida.${resto}`, passos };
    },

    // ---------- o lado que recebe ----------

    /** Código de uso único para a máquina nova mostrar (`scripts/parear.ts`). */
    abrirCodigo: (): { codigo: string; expiraEm: number; soquete: string | null } => ({ ...pareamento.abrir(), soquete: d.soquete }),
    async trocarCodigo(codigo: string, nome: string): Promise<{ token: string; maquina: string } | { erro: string }> {
      if (problema) return { erro: problema };
      const r = pareamento.trocar(codigo);
      if ('erro' in r) return r;
      const limpo = nome.trim().slice(0, 60) || 'par';
      await gravar((c) => ({ ...c, pares: [...c.pares.filter((x) => x.nome !== limpo), { nome: limpo, token: r.token, desde: new Date(d.agora()).toISOString() }] }));
      return { token: r.token, maquina: d.nome };
    },
    /** O par dono do token do cabeçalho `Authorization`, ou null. */
    parDoToken: (autorizacao: string | string[] | undefined): Par | null => tokenConfere(cofre, bearer(autorizacao)),
    revogar: (par: Par): Promise<void> => gravar((c) => ({ ...c, pares: c.pares.filter((x) => x.token !== par.token) })),

    async parar(): Promise<void> {
      parado = true;
      await atualizando?.catch(() => {});
      for (const r of remotas.values()) await r.ligacao.parar().catch(() => {});
      remotas.clear();
    },
  };
}
