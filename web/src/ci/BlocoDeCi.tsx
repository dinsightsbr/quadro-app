// O bloco "CI" da vista Por estado. Duas partes:
// - por PR aberto dos assuntos à vista: quantos checks passaram, rodam, falharam e esperam, e há quanto tempo (sai do
//   quadro que a tela já tem, `Assunto.ci`);
// - por repositório com assunto vivo: os runs em fila e em andamento (`/api/ci` de cada máquina, a cada minuto).
// Só leitura: nada aqui roda workflow de novo, cancela run nem acorda sessão. O nome do workflow e a branch são texto
// do repositório: aparecem como texto.

import { useMemo } from 'react';
import { haTanto, linhasDeCi, resumoDoCi, tempoDoCi, textoDaContagem, textoDosRuns, type LinhaDeCi, type RunsDoRepo } from '../../../compartilhado/ci.ts';
import type { Quadro } from '../../../compartilhado/tipos.ts';
import { useAgora } from '../comum/relogio.ts';
import { LinkDeFora } from '../comum/LinkDeFora.tsx';
import { idGlobal, LOCAL } from '../quadro/juntar.ts';
import { useCi } from './api.ts';
import '../estilo/ci.css';

const ROTULO_DOS_CHECKS = { falhando: 'falhou', rodando: 'rodando', passando: 'passou', sem: 'sem checks' } as const;

const nomeCurto = (repo: string): string => repo.slice(repo.lastIndexOf('/') + 1);

function LinhaDoPr({ l, agora, aoAbrir }: { l: LinhaDeCi; agora: number; aoAbrir: (id: string) => void }) {
  const p = l.pr;
  const tempo = tempoDoCi(p, agora);
  const primeiro = l.assuntos[0]!;
  const idDe = (a: LinhaDeCi['assuntos'][number]) => (a.maquinaId && a.maquinaId !== LOCAL && a.id.startsWith(`${a.maquinaId}:`) ? a.id : idGlobal(a.maquinaId, a.id));
  return (
    <li className={`ci-pr ${p.checks}`} data-ci-pr={`${p.repo}#${p.numero}`} data-ci-checks={p.checks}>
      <span className="ci-est" title={p.commit ? `Os checks do commit ${p.commit.slice(0, 7)}, a ponta do PR` : undefined}>
        <i />
        {ROTULO_DOS_CHECKS[p.checks]}
      </span>
      <LinkDeFora className="ci-ref" href={p.url} title={`${p.repo}#${p.numero}${p.rascunho ? ' (rascunho)' : ''}`}>
        {nomeCurto(p.repo)}#{p.numero}
      </LinkDeFora>
      <span className="ci-ct">{textoDaContagem(p)}</span>
      <span className="ci-t">{tempo}</span>
      <button type="button" className="ci-as" onClick={() => aoAbrir(idDe(primeiro))} title={`Abrir o assunto: ${l.assuntos.map((a) => a.titulo).join('; ')}`}>
        {primeiro.titulo}
        {l.assuntos.length > 1 ? ` +${l.assuntos.length - 1}` : ''}
      </button>
    </li>
  );
}

function RunsDe({ r, agora }: { r: RunsDoRepo; agora: number }) {
  return (
    <li className="ci-repo" data-ci-repo={r.repo}>
      <span className="ci-rn">
        <b title={r.repo}>{nomeCurto(r.repo)}</b>
        <span className={r.lidoEm ? (r.erro ? 'aviso' : '') : 'naosei'} title={r.erro ? `A última leitura do gh falhou: ${r.erro}` : r.lidoEm ? `Lido ${haTanto(r.lidoEm, agora)}` : undefined}>
          {textoDosRuns(r)}
        </span>
      </span>
      {r.runs.length > 0 && (
        <ul className="ci-runs">
          {r.runs.map((x) => (
            <li key={x.id} className={x.estado} data-ci-run={x.estado}>
              <i />
              {x.url ? (
                <LinkDeFora href={x.url}>
                  {x.workflow}
                </LinkDeFora>
              ) : (
                <span>{x.workflow}</span>
              )}
              {x.ramo && <code>{x.ramo}</code>}
              <span className="ci-t">
                {x.estado === 'fila' ? 'na fila' : 'rodando'}
                {x.desde ? ` ${haTanto(x.desde, agora)}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * `visivel`: a tela que o mostra está à vista (só aí os runs são lidos). Sem PR aberto e sem repositório com assunto
 * vivo, o bloco não existe.
 */
export function BlocoDeCi({ quadro, visivel, aoAbrir }: { quadro: Quadro; visivel: boolean; aoAbrir: (id: string) => void }) {
  const agora = useAgora();
  const linhas = useMemo(() => linhasDeCi(quadro.assuntos.filter((a) => !a.foraDoAr)), [quadro.assuntos]);
  const ids = useMemo(() => (quadro.maquinas?.length ? quadro.maquinas.filter((m) => m.local || m.estado === 'ligada').map((m) => (m.local ? LOCAL : m.id)) : [LOCAL]), [quadro.maquinas]);
  const ci = useCi(ids, visivel);
  // Só o repositório com run em fila ou em andamento, ou cuja leitura falhou ("não sei" não some): o que está quieto
  // não ocupa uma linha.
  const repos = ci.repos.filter((r) => r.rodando + r.fila > 0 || r.erro !== null);
  if (!linhas.length && !repos.length) return null;
  const emAndamento = repos.reduce((n, r) => n + r.rodando + r.fila, 0);
  const resumo = [resumoDoCi(linhas) && `PRs: ${resumoDoCi(linhas)}`, ci.repos.length ? `runs: ${emAndamento ? `${emAndamento} em andamento ou na fila` : 'nenhum em andamento'}` : ''].filter(Boolean).join(' · ');
  return (
    <details className="ci" open data-ci>
      <summary>
        <b>CI</b>
        <span>{resumo}</span>
      </summary>
      {linhas.length > 0 && (
        <ul className="ci-prs" aria-label="Checks por PR aberto dos assuntos">
          {linhas.map((l) => (
            <LinhaDoPr key={l.pr.url} l={l} agora={agora} aoAbrir={aoAbrir} />
          ))}
        </ul>
      )}
      {repos.length > 0 && (
        <ul className="ci-repos" aria-label="Runs em fila e em andamento por repositório">
          {repos.map((r) => (
            <RunsDe key={r.repo} r={r} agora={agora} />
          ))}
        </ul>
      )}
      {ci.lendo && linhas.length > 0 && <p className="ci-nota">Lendo os runs de cada repositório…</p>}
      {ci.falhas.map((f) => (
        <p key={f.maquina} className="ci-nota naosei" data-ci-falha={f.maquina}>
          Não sei os runs lidos por {f.maquina === LOCAL ? 'esta máquina' : f.maquina}: {f.motivo}.
        </p>
      ))}
    </details>
  );
}
