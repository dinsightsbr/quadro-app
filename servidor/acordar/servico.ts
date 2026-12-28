// Acordar a conversa quando a espera termina. O serviço: armar, desarmar e ligar (cliques da pessoa, pela trava do assunto)
// e o passo, que confere as esperas armadas e, quando uma termina, manda à sessão **uma** mensagem de texto fixo
// (`compartilhado/acordar.ts`), pelo mesmo caminho da mensagem da pessoa (a trava do assunto, uma instância por sessão, a
// trava por pasta).
//
// O que este serviço NUNCA faz: aprovar permissão, responder pergunta, seguir opção recomendada, acordar sessão com
// pedido de permissão ou pergunta pendente, acordar sessão que o Quadro não abriu, trocar de conta, mandar qualquer
// texto que não seja uma das formas fixas. Quando a espera termina e ele não pode acordar, desarma e deixa o motivo
// (fixo) em "Precisa de você". Só duas coisas fazem a acordada esperar e tentar de novo: o turno andando e a sessão
// esperando tarefa em segundo plano. Tudo vai para o `acoes.log` (`acordar…`) e fica à vista no fio.

import {
  chaveDaAcordada,
  chaveValida,
  destraveDaRevisao,
  destraveDoCi,
  horaValida,
  lerAcordarGravado,
  MAX_ARMADAS,
  mensagemDaAcordada,
  mensagemParaASessao,
  notaDoPush,
  oQueDestravou,
  SEGURADA_PELA_TAREFA,
  SEGURADA_PELO_TURNO,
  textoDaArmada,
  textoDoNaoAcordou,
  acordadaNaTela,
  type AcordadaArmada,
  type AcordarGravado,
  type Destrave,
  type RecusaDeAcordar,
} from '../../compartilhado/acordar.ts';
import { fimDoLimite, lerLimiteGravado } from '../../compartilhado/limiteDaConta.ts';
import type { Conta, RefPr, ResultadoAcao, StatusPr } from '../../compartilhado/tipos.ts';
import { diaNoFuso, instante, somarDias } from './tempo.ts';
import type { AssuntoInterno } from '../quadro.ts';
import type { EstadoViva } from '../sessoes/gerente.ts';
import type { RegrasLidasDeAcordar } from './regras.ts';

/** O que a pessoa pede ao armar: o tipo e, do PR, só o repositório e o número (conferidos contra os PRs do assunto). */
export type PedidoDeArmar = { tipo: 'ci' | 'revisao'; repo: string; numero: number } | { tipo: 'janela' } | { tipo: 'horario'; hora: string };

export type DepsDeAcordar = {
  simular: boolean;
  agora: () => number;
  fuso: () => string;
  regras: () => Promise<RegrasLidasDeAcordar>;
  /** Os assuntos com `acordar` gravado. */
  gravados: () => [string, unknown][];
  /** O assunto como o quadro o vê agora (com o `ci`, o `limite` e o `precisa`); undefined: não existe mais. */
  assunto: (id: string) => AssuntoInterno | undefined;
  mudar: (id: string, fn: (antes: AcordarGravado) => AcordarGravado) => Promise<void>;
  comTrava: <T>(id: string, fn: () => Promise<T>) => Promise<T>;
  conta: (id: string | null | undefined) => Conta | undefined;
  viva: (id: string) => EstadoViva | undefined;
  /** Por que o assunto está travado (passagem para outra máquina, terminal do cartão), como código; null: livre. */
  travado: (id: string, i: AssuntoInterno) => 'passagem' | 'terminal' | null;
  statusPr: (r: RefPr) => StatusPr | undefined;
  /** Relê os PRs que venceram, na fila de fundo do gh. */
  garantirPrs: (refs: RefPr[]) => Promise<unknown>;
  /**
   * Abre ou retoma a sessão com as conferências da mensagem da pessoa e manda o texto como "Quadro". null: enviada.
   * `processo`: outro processo está com a sessão ou com a pasta, ou o `ps` não respondeu. `falhou`: o resto.
   */
  entregar: (id: string, i: AssuntoInterno, paraASessao: string, noFio: string) => Promise<'processo' | 'falhou' | null>;
  /** "Esperar até" da janela (a marca de sempre): armar a acordada da janela é decidir esperar. */
  marcarEspera: (id: string) => Promise<void>;
  /** Uma nota do Quadro no fio do assunto (fica depois de a sessão sair). */
  nota: (id: string, txt: string) => Promise<void>;
  registrar: (r: { acao: string; alvo: string; resultado: string; simulado: boolean; detalhe?: Record<string, unknown> }) => Promise<void>;
  /** O assunto mudou: a tela relê. */
  mudou: (id: string) => void;
};

const recusa = (mensagem: string): ResultadoAcao => ({ ok: false, simulado: false, mensagem, passos: [] });
const feito = (mensagem: string): ResultadoAcao => ({ ok: true, simulado: false, mensagem, passos: [] });
const maiuscula = (t: string): string => (t ? `${t[0]!.toLocaleUpperCase('pt-BR')}${t.slice(1)}` : t);
const PR_ABERTO: ReadonlySet<string> = new Set(['rascunho', 'aberto', 'aprovado']);
/** O horário marcado que passou há mais do que isto (o Quadro estava parado, ou a acordada ficou segurada) não acorda mais. */
export const ATRASO_MAXIMO_MS = 30 * 60_000;

export type Acordar = {
  armar(id: string, p: PedidoDeArmar): Promise<ResultadoAcao>;
  /** `chave`: a de uma acordada armada, ou `aviso` (dispensa o "o Quadro não acordou"). */
  desarmar(id: string, chave: string): Promise<ResultadoAcao>;
  ligar(id: string, ligado: boolean): Promise<ResultadoAcao>;
  /** Confere as esperas armadas, uma vez. Em simular, e com o acordar desligado nas regras, não faz nada. */
  passo(): Promise<void>;
  /** A mensagem da pessoa saiu: o aviso "o Quadro não acordou" e a acordada da janela deixam de valer. */
  aoMensagemDoDono(id: string): Promise<void>;
  /** O push com o CI do commit anterior ainda rodando: a nota no fio dos assuntos do Quadro donos do PR. */
  aoEmpurrar(ref: RefPr, donos: string[]): Promise<void>;
};

export function criarAcordar(d: DepsDeAcordar): Acordar {
  const iso = () => new Date(d.agora()).toISOString();
  const hoje = () => diaNoFuso(d.agora(), d.fuso());
  const gravado = (i: AssuntoInterno) => lerAcordarGravado(i.salvo.acordar);
  const semArmada = (g: AcordarGravado, chave: string): AcordarGravado => {
    const armadas = (g.armadas ?? []).filter((x) => chaveDaAcordada(x) !== chave);
    const { armadas: _a, ...resto } = g;
    return armadas.length ? { ...resto, armadas } : resto;
  };
  const alvoDe = (a: AcordadaArmada) => acordadaNaTela(a).alvo;

  /** Por que não se arma (nem se liga) nada neste assunto; null: pode. */
  function naoArma(i: AssuntoInterno): string | null {
    if (!i.salvo.sdk) return 'Só a sessão que o Quadro abriu pode ser acordada: esta foi aberta por fora (terminal ou app).';
    if (i.fechado) return 'O assunto está arquivado.';
    if (i.salvo.passado || i.salvo.passando || i.salvo.chegando) return 'O assunto está em passagem entre máquinas: a acordada se arma na máquina que o conduz.';
    const conta = d.conta(i.salvo.contaAtual ?? i.assunto.contaId);
    if (conta?.api) return `A conta ${conta.nome} é uma conta API (paga por uso): o Quadro não manda mensagem sozinho nela.`;
    return null;
  }

  async function armar(id: string, p: PedidoDeArmar): Promise<ResultadoAcao> {
    return d.comTrava(id, async () => {
      const i = d.assunto(id);
      if (!i) return recusa('Assunto não encontrado.');
      const motivo = naoArma(i);
      if (motivo) return recusa(motivo);
      const r = await d.regras();
      if (!r.regras.ligado) return recusa(`O acordar está desligado nas regras desta máquina${r.motivo ? ` (${r.motivo})` : ' (regras/acordar.yml)'}.`);
      const g = gravado(i);
      if (g.desligado) return recusa('O acordar está desligado neste assunto. Ligue de novo para armar.');
      const armadaEm = iso();
      let nova: AcordadaArmada;
      if (p.tipo === 'ci' || p.tipo === 'revisao') {
        // O PR sai dos PRs abertos do próprio assunto: do pedido só vêm o repositório e o número, para achá-lo.
        const pr = i.assunto.ci?.find((x) => x.repo === p.repo && x.numero === p.numero);
        if (!pr) return recusa(`O PR #${p.numero} não é um PR aberto deste assunto.`);
        // A espera que a sessão registrou (bloco `espera`) também se arma, com o clique da pessoa, antes de o
        // Quadro ver o CI rodando ou a revisão pedida: quem diz que ela vale é a lista de esperas do assunto.
        const registrada = (i.assunto.esperas ?? []).some((x) => x.registrada && x.tipo === p.tipo && x.pr?.repo === pr.repo && x.pr.numero === pr.numero);
        if (p.tipo === 'ci' && pr.checks !== 'rodando' && !registrada) return recusa(`O CI do PR #${pr.numero} não está rodando agora: não há espera para armar.`);
        if (p.tipo === 'revisao' && (pr.revisao !== 'pedida' || pr.rascunho) && !registrada) return recusa(`O PR #${pr.numero} não está esperando revisão agora: não há espera para armar.`);
        nova = { tipo: p.tipo, repo: pr.repo, numero: pr.numero, armadaEm };
        // O resultado que o Quadro já tinha é de antes do registro (o do commit anterior): não é ele que acorda.
        if (p.tipo === 'ci' && registrada && (pr.checks === 'passando' || pr.checks === 'falhando') && pr.commit) nova.entregue = pr.commit;
      } else if (p.tipo === 'janela') {
        const corte = lerLimiteGravado(i.salvo.sdk?.semLimite);
        const contaAtual = i.salvo.contaAtual ?? i.assunto.contaId;
        const fim = corte && corte.conta === contaAtual ? fimDoLimite(corte) : null;
        if (!corte || corte.conta !== contaAtual) return recusa('Este assunto não está parado pelo limite da conta: não há espera para armar.');
        if (fim === null) return recusa('O Claude Code não disse quando o limite da conta volta: sem a hora, não dá para armar a acordada.');
        if (fim <= d.agora()) return recusa('O limite da conta já voltou: não há o que esperar.');
        nova = { tipo: 'janela', conta: corte.conta, armadaEm };
      } else {
        if (p.tipo !== 'horario') return recusa('Tipo de acordada desconhecido.');
        if (!horaValida(p.hora)) return recusa('A hora precisa ser HH:MM (de 00:00 a 23:59).');
        // A próxima vez que o relógio desta máquina marca essa hora: hoje, ou amanhã se já passou.
        const dia = hoje();
        let quando = instante(dia, p.hora, d.fuso());
        if (quando <= d.agora() + 30_000) quando = instante(somarDias(dia, 1), p.hora, d.fuso());
        nova = { tipo: 'horario', quando: new Date(quando).toISOString(), hora: p.hora, armadaEm };
      }
      const chave = chaveDaAcordada(nova);
      const ja = (g.armadas ?? []).find((x) => chaveDaAcordada(x) === chave);
      // A mesma espera já armada: fica como está (o horário é trocado pelo novo).
      if (ja && nova.tipo !== 'horario') return feito(`${textoDaArmada(acordadaNaTela(ja), r.regras.correcoesMax)}: já estava armada.`);
      if (!ja && (g.armadas?.length ?? 0) >= MAX_ARMADAS) return recusa(`Este assunto já tem ${MAX_ARMADAS} acordadas armadas: cancele uma antes.`);
      const texto = textoDaArmada(acordadaNaTela(nova), r.regras.correcoesMax);
      const passos = [`Guardar no assunto a acordada (${alvoDe(nova)}): quando a espera terminar, o Quadro manda à sessão uma mensagem de texto fixo`];
      if (d.simular) return { ok: true, simulado: true, mensagem: 'Simulação: nada foi armado.', passos };
      await d.mudar(id, (antes) => ({ ...semArmada(antes, chave), armadas: [...(semArmada(antes, chave).armadas ?? []), nova] }));
      if (nova.tipo === 'janela') await d.marcarEspera(id).catch(() => {});
      await d.registrar({ acao: 'acordar-armar', alvo: id, resultado: 'feito', simulado: false, detalhe: { tipo: nova.tipo, ...(nova.repo ? { repo: nova.repo, numero: nova.numero } : {}), ...(nova.hora ? { hora: nova.hora, quando: nova.quando } : {}) } }).catch(() => {});
      await d.nota(id, `Você armou a acordada: o Quadro ${texto[0]!.toLocaleLowerCase('pt-BR')}${texto.slice(1)}, com uma mensagem de texto fixo. Dá para cancelar até lá.`).catch(() => {});
      d.mudou(id);
      return { ok: true, simulado: false, mensagem: `${texto}. O Quadro manda uma mensagem de texto fixo; ele não aprova nada nem responde pergunta.`, passos };
    });
  }

  async function desarmar(id: string, chave: string): Promise<ResultadoAcao> {
    return d.comTrava(id, async () => {
      const i = d.assunto(id);
      if (!i) return recusa('Assunto não encontrado.');
      const g = gravado(i);
      if (chave === 'aviso') {
        if (!g.precisa) return recusa('Não há aviso do Quadro para dispensar neste assunto.');
        if (d.simular) return { ok: true, simulado: true, mensagem: 'Simulação: nada foi gravado.', passos: ['Tirar do assunto o aviso de que o Quadro não acordou a sessão'] };
        await d.mudar(id, ({ precisa: _p, ...resto }) => resto);
        await d.registrar({ acao: 'acordar-desarmar', alvo: id, resultado: 'aviso-dispensado', simulado: false }).catch(() => {});
        d.mudou(id);
        return feito('Aviso dispensado.');
      }
      if (!chaveValida(chave)) return recusa('Acordada inválida.');
      const a = (g.armadas ?? []).find((x) => chaveDaAcordada(x) === chave);
      if (!a) return recusa('Esta acordada não está mais armada (já acordou, ou foi cancelada).');
      const passos = [`Tirar do assunto a acordada (${alvoDe(a)}): nada é enviado quando a espera terminar`];
      if (d.simular) return { ok: true, simulado: true, mensagem: 'Simulação: nada foi desarmado.', passos };
      await d.mudar(id, (antes) => semArmada(antes, chave));
      await d.registrar({ acao: 'acordar-desarmar', alvo: id, resultado: 'feito', simulado: false, detalhe: { tipo: a.tipo, ...(a.repo ? { repo: a.repo, numero: a.numero } : {}) } }).catch(() => {});
      await d.nota(id, `Você cancelou a acordada (${alvoDe(a)}): o Quadro não manda nada quando essa espera terminar.`).catch(() => {});
      d.mudou(id);
      return { ok: true, simulado: false, mensagem: 'Acordada cancelada: nada será enviado.', passos };
    });
  }

  async function ligar(id: string, ligado: boolean): Promise<ResultadoAcao> {
    return d.comTrava(id, async () => {
      const i = d.assunto(id);
      if (!i) return recusa('Assunto não encontrado.');
      const motivo = naoArma(i);
      if (motivo) return recusa(motivo);
      const g = gravado(i);
      if (ligado === !g.desligado) return feito(ligado ? 'O acordar já está ligado neste assunto.' : 'O acordar já está desligado neste assunto.');
      const passos = [ligado ? 'Ligar de novo o acordar neste assunto (nada fica armado: cada espera se arma com um clique)' : 'Desligar o acordar neste assunto e cancelar as acordadas armadas'];
      if (d.simular) return { ok: true, simulado: true, mensagem: 'Simulação: nada foi gravado.', passos };
      const quantas = g.armadas?.length ?? 0;
      // Desligar cancela as armadas; ligar de novo não arma nada (cada espera se arma com um clique).
      await d.mudar(id, ({ armadas, desligado: _d, ...resto }) => (ligado ? { ...resto, ...(armadas ? { armadas } : {}) } : { ...resto, desligado: true }));
      await d.registrar({ acao: 'acordar-ligar', alvo: id, resultado: 'feito', simulado: false, detalhe: { ligado, canceladas: ligado ? 0 : quantas } }).catch(() => {});
      await d.nota(id, ligado ? 'Você ligou de novo o acordar neste assunto.' : `Você desligou o acordar neste assunto${quantas ? ` (${quantas === 1 ? '1 acordada cancelada' : `${quantas} acordadas canceladas`})` : ''}: o Quadro não manda mensagem sozinho aqui.`).catch(() => {});
      d.mudou(id);
      return { ok: true, simulado: false, mensagem: ligado ? 'Acordar ligado neste assunto.' : 'Acordar desligado neste assunto.', passos };
    });
  }

  /** A espera desta acordada terminou? `sumiu`: a espera deixou de existir (o PR fechou, a pessoa já seguiu). */
  function destrave(a: AcordadaArmada, i: AssuntoInterno): { d: Destrave; commit?: string | null } | 'sumiu' | null {
    if (a.tipo === 'ci' || a.tipo === 'revisao') {
      const ref = i.prs.find((p) => p.repo === a.repo && p.numero === a.numero);
      const status = ref ? d.statusPr(ref) : undefined;
      // Sem o status (o gh não respondeu), "não sei": espera. O PR que fechou ou foi mergeado não tem mais o que esperar.
      if (!ref || !status || status.situacao === 'desconhecido') return null;
      if (!PR_ABERTO.has(status.situacao)) return 'sumiu';
      const pr = i.assunto.ci?.find((x) => x.repo === a.repo && x.numero === a.numero);
      const dv = a.tipo === 'ci' ? destraveDoCi(a, pr) : destraveDaRevisao(a, pr);
      return dv ? { d: dv, commit: pr?.commit ?? null } : null;
    }
    if (a.tipo === 'janela') {
      const corte = lerLimiteGravado(i.salvo.sdk?.semLimite);
      // A pessoa já mandou mensagem ou trocou de conta: a espera pela janela acabou sem o Quadro.
      if (!corte || corte.conta !== a.conta || corte.conta !== (i.salvo.contaAtual ?? i.assunto.contaId)) return 'sumiu';
      const fim = fimDoLimite(corte);
      return fim !== null && fim <= d.agora() ? { d: { tipo: 'janela', janela: corte.janela } } : null;
    }
    const quando = Date.parse(a.quando ?? '');
    if (!Number.isFinite(quando) || !a.hora) return 'sumiu';
    return quando <= d.agora() ? { d: { tipo: 'horario', hora: a.hora } } : null;
  }

  /** Por que o Quadro não acorda esta sessão agora (a recusa, que desarma), ou o que só segura (tenta de novo), ou null. */
  async function impedimento(id: string, i: AssuntoInterno, a: AcordadaArmada, dv: Destrave, g: AcordarGravado, r: RegrasLidasDeAcordar): Promise<{ recusa: RecusaDeAcordar } | { segura: string } | null> {
    const sdk = i.salvo.sdk;
    if (!sdk) return { recusa: { codigo: 'processo' } };
    const travado = d.travado(id, i);
    if (travado) return { recusa: { codigo: travado } };
    const conta = d.conta(i.salvo.contaAtual ?? i.assunto.contaId);
    if (!conta) return { recusa: { codigo: 'sem-conta' } };
    if (conta.api) return { recusa: { codigo: 'conta-api' } };
    const viva = d.viva(id);
    const motivos = [...(viva?.precisa ?? []), ...(i.assunto.precisa ?? [])];
    // Pedido de permissão ou pergunta pendente: nunca acorda (e nunca responde pela pessoa).
    if ((viva?.aprovacoes ?? 0) > 0 || i.assunto.aprovacoes > 0 || motivos.some((m) => m.tipo === 'permissao')) return { recusa: { codigo: 'permissao' } };
    if (viva?.emTurno) return { segura: SEGURADA_PELO_TURNO };
    // A pergunta vem antes da tarefa em segundo plano: a registrada espera a pessoa também com tarefa viva, e o Quadro
    // nunca acorda por cima dela.
    const ultimo = i.principal?.ultimo;
    if (viva?.pergunta || motivos.some((m) => m.tipo === 'pergunta') || (!viva && ((ultimo?.tipo === 'claude' && ultimo.pergunta) || i.principal?.perguntas?.length))) return { recusa: { codigo: 'pergunta' } };
    // Com tarefa em segundo plano viva, o cartão esconde a pergunta só em texto do fim do turno: o Quadro não fala por
    // cima dela. O fim da tarefa acorda a sessão (o Claude Code), e a acordada é conferida de novo depois desse turno.
    if (viva && viva.segundoPlano.length > 0) return { segura: SEGURADA_PELA_TAREFA };
    if (sdk.avisoInterrompidas || motivos.some((m) => m.tipo === 'retomar')) return { recusa: { codigo: 'retomar' } };
    // O que só vai na frente da mensagem da pessoa (o objetivo novo, a chegada de outra máquina, a promoção) espera por
    // ela.
    if (sdk.objetivoPendente || sdk.avisoChegada || sdk.avisoPromocao) return { recusa: { codigo: 'aviso' } };
    // A conta sem limite (o turno cortado e a janela ainda fechada): quem decide é a pessoa.
    const limite = i.assunto.limite;
    if (limite?.fase === 'cortado' && dv.tipo !== 'janela') return { recusa: { codigo: 'sem-limite', conta: conta.nome } };
    const n = g.dia === hoje() ? (g.n ?? 0) : 0;
    if (n >= r.regras.tetoPorDia) return { recusa: { codigo: 'teto', n } };
    if (dv.tipo === 'ci' && dv.resultado === 'falhou' && (a.rodadas ?? 0) >= r.regras.correcoesMax) return { recusa: { codigo: 'correcoes', numero: dv.numero, n: a.rodadas ?? 0 } };
    return null;
  }

  const detalheDe = (a: AcordadaArmada, dv: Destrave) => ({ tipo: a.tipo, ...(a.repo ? { repo: a.repo, numero: a.numero } : {}), ...('resultado' in dv ? { resultado: dv.resultado } : {}), ...(dv.tipo === 'horario' ? { hora: dv.hora } : {}) });

  /** A espera terminou e o Quadro não acorda: desarma, deixa o motivo em "Precisa de você" e conta no fio. */
  async function naoAcordar(id: string, a: AcordadaArmada, dv: Destrave, rec: RecusaDeAcordar): Promise<void> {
    const texto = textoDoNaoAcordou(dv, rec);
    await d.mudar(id, (antes) => ({ ...semArmada(antes, chaveDaAcordada(a)), precisa: { texto, desde: iso() } }));
    await d.registrar({ acao: 'acordar', alvo: id, resultado: 'nao-acordou', simulado: false, detalhe: { ...detalheDe(a, dv), motivo: rec.codigo } }).catch(() => {});
    await d.nota(id, `${maiuscula(texto)}. A acordada foi desarmada; nada foi enviado.`).catch(() => {});
    d.mudou(id);
  }

  /** Um assunto: no máximo uma acordada por passo (depois dela o turno anda, e as outras esperam). */
  async function conferir(id: string, r: RegrasLidasDeAcordar): Promise<void> {
    await d.comTrava(id, async () => {
      // Tudo é relido dentro da trava: o cancelamento da pessoa vale até o último instante.
      const i = d.assunto(id);
      if (!i) return;
      const g = gravado(i);
      if (!g.armadas?.length || g.desligado) return;
      if (i.fechado || !i.salvo.sdk || i.salvo.passado) {
        // O assunto foi arquivado ou passou para outra máquina: as acordadas saem, sem mandar nada.
        await d.mudar(id, ({ armadas: _a, ...resto }) => resto);
        await d.registrar({ acao: 'acordar-desarmar', alvo: id, resultado: 'sozinha', simulado: false, detalhe: { motivo: i.fechado ? 'arquivado' : 'passou' } }).catch(() => {});
        return;
      }
      for (const a of g.armadas) {
        const chave = chaveDaAcordada(a);
        const achado = destrave(a, i);
        if (achado === null) continue;
        if (achado === 'sumiu') {
          await d.mudar(id, (antes) => semArmada(antes, chave));
          await d.registrar({ acao: 'acordar-desarmar', alvo: id, resultado: 'sozinha', simulado: false, detalhe: { tipo: a.tipo, ...(a.repo ? { repo: a.repo, numero: a.numero } : {}), motivo: 'a espera acabou sem o Quadro' } }).catch(() => {});
          if (a.tipo === 'ci' || a.tipo === 'revisao') await d.nota(id, `A acordada (${alvoDe(a)}) foi desarmada: o PR não está mais aberto. Nada foi enviado.`).catch(() => {});
          d.mudou(id);
          continue;
        }
        const dv = achado.d;
        // O horário que passou há muito tempo (o Quadro estava parado) não acorda de madrugada: vira aviso.
        if (dv.tipo === 'horario' && d.agora() - Date.parse(a.quando ?? '') > ATRASO_MAXIMO_MS) {
          await naoAcordar(id, a, dv, { codigo: 'atrasada' });
          continue;
        }
        const imp = await impedimento(id, i, a, dv, g, r);
        if (imp && 'recusa' in imp) {
          await naoAcordar(id, a, dv, imp.recusa);
          continue;
        }
        if (imp) {
          if (a.segurada !== imp.segura) {
            await d.mudar(id, (antes) => ({ ...antes, armadas: (antes.armadas ?? []).map((x) => (chaveDaAcordada(x) === chave ? { ...x, segurada: imp.segura } : x)) }));
            await d.registrar({ acao: 'acordar', alvo: id, resultado: 'segurada', simulado: false, detalhe: { ...detalheDe(a, dv), motivo: imp.segura === SEGURADA_PELO_TURNO ? 'turno' : imp.segura === SEGURADA_PELA_TAREFA ? 'tarefa' : 'maquina' } }).catch(() => {});
            d.mudou(id);
          }
          // O turno andando segura todas as deste assunto: as outras ficam para o próximo passo.
          if (imp.segura === SEGURADA_PELO_TURNO || imp.segura === SEGURADA_PELA_TAREFA) return;
          continue;
        }
        // Antes de mandar, o estado já diz que esta acordada foi gasta: se o servidor cair no meio, ela não se repete.
        const dia = hoje();
        const n = (g.dia === dia ? (g.n ?? 0) : 0) + 1;
        const corrige = dv.tipo === 'ci' && dv.resultado === 'falhou';
        await d.mudar(id, (antes) => {
          const { precisa: _p, ...sem } = semArmada(antes, chave);
          const { segurada: _s, ...limpa } = a;
          const fica: AcordadaArmada[] = corrige ? [{ ...limpa, rodadas: (a.rodadas ?? 0) + 1, ...(achado.commit ? { entregue: achado.commit } : {}) }] : [];
          const armadas = [...(sem.armadas ?? []), ...fica];
          const { armadas: _a, ...resto } = sem;
          return { ...resto, ...(armadas.length ? { armadas } : {}), dia, n };
        });
        const falha = await d.entregar(id, i, mensagemParaASessao(dv), mensagemDaAcordada(dv));
        if (falha) {
          // Não foi: a acordada sai (também a de correção, que ficaria esperando um commit que ninguém vai fazer) e a
          // pessoa fica sabendo.
          const texto = textoDoNaoAcordou(dv, { codigo: falha });
          await d.mudar(id, (antes) => {
            const { dia: _d, n: _n, ...resto } = semArmada(antes, chave);
            return { ...resto, ...(n > 1 ? { dia, n: n - 1 } : {}), precisa: { texto, desde: iso() } };
          });
          await d.registrar({ acao: 'acordar', alvo: id, resultado: 'nao-acordou', simulado: false, detalhe: { ...detalheDe(a, dv), motivo: falha } }).catch(() => {});
          await d.nota(id, `${maiuscula(texto)}. A acordada foi desarmada; nada foi enviado.`).catch(() => {});
          d.mudou(id);
          return;
        }
        await d.registrar({ acao: 'acordar', alvo: id, resultado: 'feito', simulado: false, detalhe: { ...detalheDe(a, dv), hoje: n, teto: r.regras.tetoPorDia, ...(corrige ? { rodada: (a.rodadas ?? 0) + 1, correcoesMax: r.regras.correcoesMax } : {}), oQue: oQueDestravou(dv) } }).catch(() => {});
        d.mudou(id);
        return;
      }
    });
  }

  async function umPasso(): Promise<void> {
    const ids = d.gravados().filter(([, v]) => (lerAcordarGravado(v).armadas?.length ?? 0) > 0).map(([id]) => id);
    if (!ids.length) return;
    const r = await d.regras();
    // Desligado nas regras: o que estava armado fica parado, à vista; nada acorda.
    if (!r.regras.ligado) return;
    // Os PRs das esperas armadas são relidos quando vencem, mesmo com o assunto fora da tela.
    const refs: RefPr[] = [];
    for (const id of ids) {
      const i = d.assunto(id);
      for (const a of i ? (gravado(i).armadas ?? []) : []) {
        const ref = a.repo ? i!.prs.find((p) => p.repo === a.repo && p.numero === a.numero) : undefined;
        if (ref) refs.push(ref);
      }
    }
    if (refs.length) await d.garantirPrs(refs).catch(() => {});
    for (const id of ids) await conferir(id, r).catch((e: unknown) => console.error(`Aviso: o passo de acordar falhou num assunto: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`));
  }

  // Um passo de cada vez. Quem pede com um em curso espera por ele e roda mais um (no máximo um na espera): o pedido
  // que chega depois de o GitHub mudar não se perde atrás do passo que já tinha lido o estado de antes.
  let emCurso: Promise<void> | null = null;
  let seguinte: Promise<void> | null = null;
  function passo(): Promise<void> {
    if (d.simular) return Promise.resolve();
    if (!emCurso) {
      emCurso = umPasso().finally(() => {
        emCurso = null;
      });
      return emCurso;
    }
    seguinte ??= emCurso.then(
      () => ((seguinte = null), passo()),
      () => ((seguinte = null), passo()),
    );
    return seguinte;
  }

  async function aoMensagemDoDono(id: string): Promise<void> {
    const i = d.assunto(id);
    if (!i) return;
    const g = gravado(i);
    const janela = (g.armadas ?? []).some((x) => x.tipo === 'janela');
    if (!g.precisa && !janela) return;
    await d.mudar(id, (antes) => {
      const { precisa: _p, ...resto } = semArmada(antes, 'janela');
      return resto;
    });
  }

  async function aoEmpurrar(ref: RefPr, donos: string[]): Promise<void> {
    if (d.simular || !donos.length) return;
    const r = await d.regras();
    if (!r.regras.avisoDePush) return;
    for (const id of donos) {
      await d.nota(id, notaDoPush(ref.numero)).catch(() => {});
      await d.registrar({ acao: 'push-com-ci-rodando', alvo: id, resultado: 'avisado', simulado: false, detalhe: { repo: ref.repo, numero: ref.numero } }).catch(() => {});
      d.mudou(id);
    }
  }

  return { armar, desarmar, ligar, passo, aoMensagemDoDono, aoEmpurrar };
}
