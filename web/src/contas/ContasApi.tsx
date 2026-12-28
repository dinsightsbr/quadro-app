// As contas API na tela Contas: sessões pagas por uso, pela chave da API da
// Anthropic, com teto de gasto por mês. Só do quadro desta máquina: a chave vai daqui para o servidor (campo de senha) e
// nunca volta; a tela só sabe se ela está configurada. Daqui a pessoa conecta, muda o teto, troca ou apaga a chave e remove.

import { useCallback, useEffect, useRef, useState } from 'react';
import { AVISO_PAGA_POR_USO, emDolares, lerNomeDaConta, recusaDaChave, tetoDoTexto, type ContaApiDaTela, type ContasApi as Leitura } from '../../../compartilhado/contaApi.ts';
import type { ResultadoAcao } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { GastoDaConta } from '../painel/Painel.tsx';
import { cssVar } from '../quadro/nos.tsx';
import { corDaConta } from '../comum/formatos.ts';

type Recado = { texto: string; ruim: boolean };
const textoDoErro = (e: unknown) => (e instanceof Error ? e.message : String(e));
const tetoParaOCampo = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace('.', ','));

export function ContasApi({ visivel, intervaloMs = 60_000 }: { visivel: boolean; intervaloMs?: number }) {
  const [leitura, setLeitura] = useState<Leitura | null>(null);
  const [semRota, setSemRota] = useState(false);
  const [recado, setRecado] = useState<Recado | null>(null);
  const [conectando, setConectando] = useState(false);

  const ler = useCallback(async () => {
    try {
      setLeitura(await api.contasApi());
      setSemRota(false);
    } catch {
      // Servidor de versão anterior (ou sem a rota): a seção não aparece.
      setSemRota(true);
    }
  }, []);

  useEffect(() => {
    if (!visivel) return;
    let vivo = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const passo = async () => {
      if (!document.hidden) await ler();
      if (vivo) t = setTimeout(() => void passo(), intervaloMs);
    };
    void passo();
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [visivel, intervaloMs, ler]);

  /** Roda a ação, mostra o que o servidor disse e relê. O recado nunca traz a chave: o servidor não a devolve. */
  const agir = useCallback(
    async (f: () => Promise<ResultadoAcao>): Promise<boolean> => {
      try {
        const r = await f();
        setRecado({ texto: [r.mensagem, ...(r.simulado ? r.passos : [])].join(' · '), ruim: !r.ok });
        await ler();
        return r.ok;
      } catch (e) {
        setRecado({ texto: textoDoErro(e), ruim: true });
        return false;
      }
    },
    [ler],
  );

  if (semRota || !leitura) return null;
  const cheio = leitura.contas.length >= leitura.maximo;
  return (
    <section className="cnt-sec cnt-api" data-contas-api>
      <div className="cnt-h">
        <h2>Contas API</h2>
        <small>
          {AVISO_PAGA_POR_USO} · teto por mês-calendário · só nesta máquina
        </small>
      </div>
      <p className="cnt-mini">
        Sessões do Quadro pagas pela chave da API da Anthropic, com teto por mês. Só entram quando você escolhe uma no "Novo assunto" ou em "Trocar de conta". No teto do mês, o Quadro não abre sessão nem manda mensagem nela.
        {leitura.simular ? ' Em simulação, nada é gravado: as ações só descrevem o que fariam.' : ''}
      </p>
      {!leitura.disponivel && leitura.motivo && (
        <div className="caixa" role="status">
          <div>{leitura.motivo}</div>
        </div>
      )}
      {recado && (
        <div className={recado.ruim ? 'caixa ruim' : 'caixa neutra'} role={recado.ruim ? 'alert' : 'status'} data-recado-api>
          <div>{recado.texto}</div>
        </div>
      )}
      {leitura.contas.length > 0 && (
        <ul className="cnt-api-l">
          {leitura.contas.map((c) => (
            <LinhaDaContaApi key={c.id} c={c} agir={agir} />
          ))}
        </ul>
      )}
      {conectando ? (
        <Conectar tetoPadrao={leitura.tetoPadraoUsd} agir={agir} aoFechar={() => setConectando(false)} />
      ) : (
        <button className="btn sm pri" disabled={!leitura.disponivel || cheio} title={cheio ? `Já há ${leitura.maximo} contas API nesta máquina, que é o limite.` : undefined} onClick={() => setConectando(true)} data-conectar-api>
          Conectar conta API
        </button>
      )}
    </section>
  );
}

/** O campo da chave: de senha, sem preenchimento automático, e esvaziado assim que o pedido sai. */
function CampoDaChave({ valor, aoMudar, id }: { valor: string; aoMudar: (v: string) => void; id: string }) {
  return <input id={id} type="password" autoComplete="off" spellCheck={false} autoCapitalize="off" autoCorrect="off" placeholder="sk-ant-…" value={valor} onChange={(e) => aoMudar(e.target.value.trim())} data-chave-api />;
}

function Conectar({ tetoPadrao, agir, aoFechar }: { tetoPadrao: number; agir: (f: () => Promise<ResultadoAcao>) => Promise<boolean>; aoFechar: () => void }) {
  const [nome, setNome] = useState('');
  const [teto, setTeto] = useState(tetoParaOCampo(tetoPadrao));
  const [chave, setChave] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const primeiro = useRef<HTMLInputElement>(null);
  useEffect(() => primeiro.current?.focus(), []);
  const tetoUsd = tetoDoTexto(teto);
  const nomeBom = lerNomeDaConta(nome);
  const forma = chave ? recusaDaChave(chave) : null;
  // A chave pode ficar para depois (quem prefere gravá-la à mão no arquivo): a conta nasce "sem chave" e não abre sessão até ganhar uma.
  const pode = Boolean(nomeBom) && tetoUsd !== null && !forma && !ocupado;
  const enviar = async () => {
    if (!pode || !nomeBom || tetoUsd === null) return;
    setOcupado(true);
    const valor = chave;
    // A chave sai do estado da tela antes de o pedido voltar.
    setChave('');
    const ok = await agir(() => api.conectarContaApi({ nome: nomeBom, tetoUsd, ...(valor ? { chave: valor } : {}) }));
    setOcupado(false);
    if (ok) aoFechar();
  };
  return (
    <form
      className="cnt-api-form"
      aria-label="Conectar conta API"
      onSubmit={(e) => {
        e.preventDefault();
        void enviar();
      }}
    >
      <label htmlFor="api-nome">
        Nome
        <input id="api-nome" ref={primeiro} maxLength={40} placeholder="API pessoal" value={nome} onChange={(e) => setNome(e.target.value)} />
      </label>
      <label htmlFor="api-teto">
        Teto do mês (US$)
        <input id="api-teto" inputMode="decimal" value={teto} onChange={(e) => setTeto(e.target.value)} aria-invalid={tetoUsd === null} />
      </label>
      <label htmlFor="api-chave" className="larga">
        Chave da API
        <CampoDaChave id="api-chave" valor={chave} aoMudar={setChave} />
      </label>
      {tetoUsd === null && <p className="note warn">O teto é um valor em dólares, de 1 a 10.000.</p>}
      {forma && <p className="note warn">Isto não parece uma chave da API: {forma}.</p>}
      <p className="note">
        A chave vai para um arquivo só desta máquina (0600) e não é mostrada de novo, nem em parte. Sem a chave aqui, a conta nasce sem chave, e você a grava depois: em "Gravar a chave", ou à mão no arquivo que aparece ali. O Quadro não testa a chave: se ela estiver errada, a primeira mensagem responde com o erro da Anthropic. O gasto que conta para o teto é o das sessões do Quadro nesta conta.
      </p>
      <div className="cnt-api-b">
        <button type="submit" className="btn sm pri" disabled={!pode}>
          Conectar
        </button>
        <button type="button" className="btn sm" onClick={aoFechar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function LinhaDaContaApi({ c, agir }: { c: ContaApiDaTela; agir: (f: () => Promise<ResultadoAcao>) => Promise<boolean> }) {
  const [teto, setTeto] = useState(tetoParaOCampo(c.gasto.tetoUsd));
  const [aberta, setAberta] = useState<'chave' | 'apagar' | 'remover' | null>(null);
  const [chave, setChave] = useState('');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => setTeto(tetoParaOCampo(c.gasto.tetoUsd)), [c.gasto.tetoUsd]);
  const tetoUsd = tetoDoTexto(teto);
  const mudouTeto = tetoUsd !== null && tetoUsd !== c.gasto.tetoUsd;
  const forma = chave ? recusaDaChave(chave) : null;
  const rodar = async (f: () => Promise<ResultadoAcao>) => {
    setOcupado(true);
    const ok = await agir(f);
    setOcupado(false);
    if (ok) setAberta(null);
  };
  return (
    <li className="cnt-api-c" data-conta-api={c.id} data-estado={c.gasto.estado} style={cssVar({ '--c': corDaConta(c) })}>
      <div className="cnt-api-topo">
        <span className="av">{c.sigla}</span>
        <b className="cnt-nome">{c.nome}</b>
        <GastoDaConta g={c.gasto} />
      </div>
      {c.gasto.motivo && <p className="note warn">{c.gasto.motivo}</p>}
      {c.gasto.semCusto > 0 && (
        <p className="note">
          {c.gasto.semCusto} {c.gasto.semCusto === 1 ? 'turno deste mês terminou' : 'turnos deste mês terminaram'} sem custo medido (a sessão caiu no meio): o gasto de verdade pode ser um pouco maior.
        </p>
      )}
      <div className="cnt-api-acoes">
        <label>
          Teto do mês (US$)
          <input inputMode="decimal" value={teto} onChange={(e) => setTeto(e.target.value)} aria-invalid={tetoUsd === null} aria-label={`Teto do mês da conta ${c.nome}, em dólares`} data-teto-api />
        </label>
        <button className="btn sm" disabled={!mudouTeto || ocupado} onClick={() => void rodar(() => api.alterarContaApi(c.id, { tetoUsd: tetoUsd! }))}>
          Salvar teto
        </button>
        <span className="cnt-api-chave" data-chave={c.gasto.chave ? 'configurada' : 'sem'}>
          {c.gasto.chave ? 'Chave configurada' : c.motivoDaChave ? `Chave recusada: ${c.motivoDaChave}` : 'Sem chave'}
        </span>
        <button className="btn sm" aria-expanded={aberta === 'chave'} disabled={ocupado} onClick={() => setAberta(aberta === 'chave' ? null : 'chave')}>
          {c.gasto.chave ? 'Trocar a chave' : 'Gravar a chave'}
        </button>
        <button className="btn sm" aria-expanded={aberta === 'apagar'} disabled={ocupado || (!c.gasto.chave && !c.motivoDaChave)} onClick={() => setAberta(aberta === 'apagar' ? null : 'apagar')}>
          Apagar a chave
        </button>
        <button className="btn sm" aria-expanded={aberta === 'remover'} disabled={ocupado || c.conversas > 0} title={c.conversas > 0 ? `A conta tem ${c.conversas} ${c.conversas === 1 ? 'conversa' : 'conversas'}: ela não é removida, para as conversas não sumirem do quadro. Para parar de gastar, apague a chave.` : undefined} onClick={() => setAberta(aberta === 'remover' ? null : 'remover')}>
          Remover
        </button>
      </div>
      {tetoUsd === null && <p className="note warn">O teto é um valor em dólares, de 1 a 10.000.</p>}
      {aberta === 'chave' && (
        <form
          className="cnt-api-conf"
          onSubmit={(e) => {
            e.preventDefault();
            if (!chave || forma) return;
            const valor = chave;
            setChave('');
            void rodar(() => api.gravarChaveDaContaApi(c.id, valor));
          }}
        >
          <label htmlFor={`chave-${c.id}`}>
            Chave nova
            <CampoDaChave id={`chave-${c.id}`} valor={chave} aoMudar={setChave} />
          </label>
          <button type="submit" className="btn sm pri" disabled={!chave || Boolean(forma) || ocupado}>
            Gravar
          </button>
          <button type="button" className="btn sm" onClick={() => (setChave(''), setAberta(null))}>
            Cancelar
          </button>
          {forma && <p className="note warn">Isto não parece uma chave da API: {forma}.</p>}
          {c.arquivoDaChave && (
            <p className="note">
              Ou grave à mão no arquivo <code>{c.arquivoDaChave}</code> só com a chave dentro. Ele precisa ser seu e ter a permissão 0600 (<code>chmod 600</code>).
            </p>
          )}
        </form>
      )}
      {aberta === 'apagar' && (
        <div className="cnt-api-conf" role="group" aria-label="Confirmar apagar a chave">
          <span>Apagar o arquivo da chave de {c.nome}? As sessões do Quadro abertas nela são encerradas, e a conta não abre sessão até ganhar outra chave. O gasto do mês ({c.gasto.gastoUsd === null ? 'não lido' : emDolares(c.gasto.gastoUsd)}) continua contado.</span>
          <button className="btn sm pri" disabled={ocupado} onClick={() => void rodar(() => api.apagarChaveDaContaApi(c.id))}>
            Apagar a chave
          </button>
          <button className="btn sm" onClick={() => setAberta(null)}>
            Cancelar
          </button>
        </div>
      )}
      {aberta === 'remover' && (
        <div className="cnt-api-conf" role="group" aria-label="Confirmar remover a conta">
          <span>Remover a conta API {c.nome}, com a chave dela?</span>
          <button className="btn sm pri" disabled={ocupado} onClick={() => void rodar(() => api.removerContaApi(c.id))}>
            Remover
          </button>
          <button className="btn sm" onClick={() => setAberta(null)}>
            Cancelar
          </button>
        </div>
      )}
    </li>
  );
}
