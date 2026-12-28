// A tela "Contas": as contas do Claude Code desta máquina e das pareadas, com o uso da janela de 5 h e da semana e quando
// cada uma zera, do quadro que a tela já tem. Só mostra: a conta de cada assunto é a pessoa quem escolhe, no "Novo
// assunto" ou no menu do assunto. Embaixo, as contas API desta máquina.

import type { ContaComUso } from '../../../compartilhado/tipos.ts';
import { corDaConta } from '../comum/formatos.ts';
import { useAgora } from '../comum/relogio.ts';
import { classeDaVista, Titulo, type ModoCabeca } from '../navegacao/Cabeca.tsx';
import { cssVar } from '../quadro/nos.tsx';
import { horaDoLimite } from '../../../compartilhado/limiteDaConta.ts';
import { ContasApi } from './ContasApi.tsx';
import { faltam, idadeDaLeitura } from './formatos.ts';
import '../estilo/contas.css';

const pct = (n: number): number => Math.max(0, Math.min(100, n));

export function Contas({ contas, visivel, cabecalho }: { contas: readonly ContaComUso[]; visivel: boolean; cabecalho?: ModoCabeca }) {
  const agora = useAgora();
  // A conta API tem o gasto do mês no lugar das janelas: fica na seção dela.
  const assinaturas = contas.filter((c) => !c.api);
  return (
    <div className={classeDaVista(cabecalho, 'cnt')}>
      <div className="iw gut">
        <Titulo modo={cabecalho}>Contas</Titulo>
        {assinaturas.length === 0 ? (
          <p className="cnt-mini" data-sem-contas>
            Nenhuma conta do Claude Code por aqui ainda: entre numa com <code>claude</code> no terminal, e ela aparece.
          </p>
        ) : (
          <div className="cnt-rolar">
            <table className="cnt-tab">
              <thead>
                <tr>
                  <th>Conta</th>
                  <th>Janela de 5 h</th>
                  <th>Semana</th>
                  <th>Leitura</th>
                </tr>
              </thead>
              <tbody>
                {assinaturas.map((c) => (
                  <LinhaDaConta key={c.id} c={c} agora={agora} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {/* As contas API são do quadro desta máquina: a chave não viaja entre máquinas. */}
        <ContasApi visivel={visivel} />
      </div>
    </div>
  );
}

function Janela({ valor, zeraEm, agora, rotulo }: { valor: number | null | undefined; zeraEm: string | null | undefined; agora: number; rotulo: string }) {
  if (valor == null) return <span className="cnt-mudo">sem leitura</span>;
  const falta = faltam(zeraEm, agora);
  return (
    <>
      <span className="cnt-med">
        <span className="cnt-barra" role="img" aria-label={`${rotulo} em ${Math.round(valor)}%`}>
          <i style={{ width: `${pct(valor)}%` }} className={valor >= 90 ? 'cheia' : undefined} />
        </span>
        <span className="mono">{Math.round(valor)}%</span>
      </span>
      <small>{!falta ? 'sem hora de zerar' : falta === 'já passou' ? 'já zerou' : `zera ${horaDoLimite(zeraEm!, agora)} · faltam ${falta}`}</small>
    </>
  );
}

function LinhaDaConta({ c, agora }: { c: ContaComUso; agora: number }) {
  const u = c.uso;
  const idade = idadeDaLeitura(u?.lidoEm, agora);
  return (
    <tr data-conta={c.id} className={u ? undefined : 'sem'} style={cssVar({ '--c': corDaConta(c) })}>
      <td>
        <span className="cnt-quem">
          <span className="av">{c.sigla}</span>
          <b className="cnt-nome">{c.nome}</b>
        </span>
        {c.app && <small>~/.claude</small>}
      </td>
      <td data-janela5h>
        <Janela valor={u?.h5} zeraEm={u?.h5ZeraEm} agora={agora} rotulo="janela de 5 h" />
      </td>
      <td data-semana>
        <Janela valor={u?.semana} zeraEm={u?.semanaZeraEm} agora={agora} rotulo="semana" />
        {u?.outras.map((o) => (
          <small key={o.rotulo}>
            {o.rotulo} {Math.round(o.uso)}%
          </small>
        ))}
      </td>
      <td data-leitura>
        <span className={idade ? undefined : 'cnt-mudo'}>{idade ?? 'sem leitura'}</span>
      </td>
    </tr>
  );
}
