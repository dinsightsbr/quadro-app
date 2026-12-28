// Barra da sessão aberta pelo Quadro, nos Detalhes: "Novo capítulo" e "Encerrar sessão". E os nomes e as opções que o
// campo da conversa e o "Novo assunto" usam nos seletores de modelo, de esforço e de modo.

import type { AcordarDoAssunto } from '../../../compartilhado/acordar.ts';
import { AcordarAs } from './Acordar.tsx';
import { ROTULO_ESFORCO } from '../../../compartilhado/esforcos.ts';
import { MODOS_DO_QUADRO, modoNaLeitura } from '../../../compartilhado/modos.ts';
import { dicaDosModelos, lerModelosDaConta, modelosVistos, nomeParaMostrar, opcoesDeModelo, type ModeloDoQuadro, type ModelosDaConta, type OpcaoDeModelo } from '../../../compartilhado/modelos.ts';
import type { Esforco, ModoPermissao, ResultadoAcao, SessaoQuadro, UsoConta } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';

export const ROTULO_MODO: Record<ModoPermissao, string> = { auto: 'Automático', default: 'Pedir permissão', acceptEdits: 'Aceitar edições', plan: 'Planejar' };
export const DICA_MODO: Record<ModoPermissao, string> = {
  auto: 'O classificador do Claude Code aprova ou nega cada chamada; o que ele não decide vem para você. A guarda do Quadro vale antes: a sessão não mexe nos próprios settings.',
  default: 'Cada comando e cada escrita pedem sua aprovação.',
  acceptEdits: 'As edições de arquivo passam sem perguntar; os comandos pedem sua aprovação.',
  plan: 'A sessão só planeja: não roda comando nem escreve.',
};

/** O que a filha de leitura não pode: o porquê dos modos desligados no seletor dela. */
export const DICA_MODO_NA_LEITURA = 'Filha de leitura: roda na pasta do pai, e os modos de aceitar edições e automático ficam desligados.';

/** O Quadro da máquina do assunto é de uma versão que ainda não escolhe o esforço: o seletor fica desligado com isto. */
export const DICA_SEM_ESFORCO = 'O Quadro desta máquina ainda não escolhe o esforço: atualize-o (Máquinas → Atualizar).';

/** "alto" → "Alto": o nome do nível no começo de uma opção. */
const comMaiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * A lista de modelos da conta como a tela a usa: conferida de novo na forma (ela pode vir do Quadro de outra máquina) e
 * com os "vistos em uso" que ela ainda não tem. `lida` null: sem lista do servidor (versão anterior, ou máquina sem
 * leitura nenhuma), e vale a reserva fixa.
 */
export function modelosNaTela(modelos: ModelosDaConta | null | undefined, vistos?: readonly ModeloDoQuadro[] | null): { lida: ModelosDaConta | null; vistos: ModeloDoQuadro[] } {
  const lida = modelos ? lerModelosDaConta(modelos) : null;
  return { lida, vistos: lida ? modelosVistos((vistos ?? []).map((v) => v.id), lida.modelos) : [] };
}

/** A dica do seletor de modelo: de quando é a lista e de que Claude Code veio. */
export const dicaDoSeletorDeModelo = (modelos: ModelosDaConta | null | undefined): string => dicaDosModelos(modelosNaTela(modelos).lida);

/** "Padrão da conta (Opus 5.5)": o que o padrão quer dizer nesta conta, quando a lista dela disse. */
export const nomeDoPadrao = (modelos: ModelosDaConta | null | undefined): string | null => modelosNaTela(modelos).lida?.padrao?.nome ?? null;

/**
 * As opções de modelo do "Novo assunto" e do compositor (depois da opção "Padrão da conta", que fica com quem chama):
 * a lista da conta, que vem do Claude Code dela (`modelos`; sem ela, a reserva fixa do Quadro), com o que a conta não
 * tem à vista e desligado, com o motivo, e o modelo atual que não está na lista (o apelido de uma sessão antiga) no
 * começo. Os modelos anteriores e os vistos em uso nesta máquina ficam cada um no seu grupo. O nome de cada modelo é
 * texto (o que veio de fora nunca vira HTML).
 */
export function OpcoesDeModelo({ uso, atual, modelos, vistos }: { uso: UsoConta | null | undefined; atual: string; modelos?: ModelosDaConta | null; vistos?: readonly ModeloDoQuadro[] | null }) {
  const tela = modelosNaTela(modelos, vistos);
  const lista = opcoesDeModelo(uso, tela.lida?.modelos, tela.vistos);
  const opcao = (o: OpcaoDeModelo) => (
    <option key={o.id} value={o.id} disabled={!o.pode} title={o.motivo ?? undefined}>
      {o.rotulo}
    </option>
  );
  const anteriores = lista.filter((o) => o.grupo === 'anteriores');
  const emUso = lista.filter((o) => o.grupo === 'vistos');
  return (
    <>
      {atual && !lista.some((o) => o.id === atual) && <option value={atual}>{nomeParaMostrar(atual, tela.lida?.modelos)}</option>}
      {lista.filter((o) => o.grupo === 'atuais').map(opcao)}
      {anteriores.length > 0 && <optgroup label="Anteriores">{anteriores.map(opcao)}</optgroup>}
      {emUso.length > 0 && <optgroup label="Vistos em uso nesta máquina">{emUso.map(opcao)}</optgroup>}
    </>
  );
}

/**
 * As opções de esforço (depois da opção padrão, que fica com quem chama). `comNome`: "Esforço alto", para o seletor do
 * campo da conversa, que não tem rótulo ao lado; sem ele, só o nível ("Alto"), como no "Novo assunto".
 */
export function OpcoesDeEsforco({ lista, comNome }: { lista: readonly Esforco[]; comNome?: boolean }) {
  return (
    <>
      {lista.map((e) => (
        <option key={e} value={e}>
          {comNome ? `Esforço ${ROTULO_ESFORCO[e]}` : comMaiuscula(ROTULO_ESFORCO[e])}
        </option>
      ))}
    </>
  );
}

/** As opções de modo: os do Quadro (ou os que o servidor oferece), com o que a filha de leitura não pode desligado. */
export function OpcoesDeModo({ lista = MODOS_DO_QUADRO, leitura }: { lista?: readonly ModoPermissao[]; leitura?: boolean }) {
  return (
    <>
      {lista.map((m) => (
        <option key={m} value={m} title={DICA_MODO[m]} disabled={Boolean(leitura) && modoNaLeitura(m) !== m}>
          {ROTULO_MODO[m]}
        </option>
      ))}
    </>
  );
}

type Props = { id: string; sessao: SessaoQuadro; avisar: (texto: string, erro?: boolean) => void; avisarAcao: (r: ResultadoAcao) => void; recarregar: () => void; /** Acordar quando a espera termina: com ele ligado, os Detalhes oferecem o "Acordar às HH:MM". */ acordar?: AcordarDoAssunto };

export function Sessao({ id, sessao, avisar, avisarAcao, recarregar, acordar }: Props) {
  const falha = (e: Error) => avisar(e.message, true);
  // O modelo, o esforço e o modo ficam no compositor, ao lado do campo de mensagem: aqui, só o capítulo e o encerrar.
  return (
    <div className="sess" role="group" aria-label="Sessão aberta pelo Quadro">
      {sessao.leitura && (
        <span className="leit" title="Esta filha roda na pasta do pai. Ela não tem as ferramentas de escrita, e os modos de aceitar edições e automático ficam desligados. Para escrever, crie uma filha com worktree próprio.">
          Filha de leitura: não escreve na pasta do pai
        </span>
      )}
      <button className="btn sm" disabled={sessao.emTurno} title="Começa um capítulo novo a partir daqui; a próxima mensagem dá o título" onClick={() => void api.novoCapitulo(id).catch(falha).finally(recarregar)}>
        Novo capítulo
      </button>
      {sessao.viva && (
        <button className="btn sm" disabled={sessao.emTurno} title="Encerra o processo da sessão; a próxima mensagem a retoma" onClick={() => void api.encerrarSessao(id).then(avisarAcao).catch(falha).finally(recarregar)}>
          Encerrar sessão
        </button>
      )}
      <AcordarAs id={id} acordar={acordar} avisarAcao={avisarAcao} recarregar={recarregar} />
    </div>
  );
}
