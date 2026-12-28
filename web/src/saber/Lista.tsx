// A lista por estado: os assuntos de todas as máquinas em precisa de você, pronto para revisar, rodando e parado.
// Clicar abre o cartão no quadro.
//
// Escala: cada linha é um componente `memo`. O quadro novo reaproveita os assuntos que não mudaram
// (quadro/reaproveitar.ts), e a hora relativa anda de minuto em minuto: a cada aviso do servidor, só a linha do assunto
// que mudou é refeita, não as centenas da lista.

import { memo } from 'react';
import type { Assunto, Quadro } from '../../../compartilhado/tipos.ts';
import { textoDaEsperaComTempo } from '../../../compartilhado/segundoPlano.ts';
import { corDaConta, haQuanto, plural } from '../comum/formatos.ts';
import { estadoDaMaquina, PontoDaMaquina } from '../comum/maquina.tsx';
import { cssVar } from '../quadro/nos.tsx';
import { idGlobal, LOCAL } from '../quadro/juntar.ts';
import { agruparNaLista } from './logica.ts';
import { LinhasDoPrecisa } from '../comum/Precisa.tsx';
import { ciQueFalhou } from '../../../compartilhado/ci.ts';
import { soEsperaDeFora } from '../../../compartilhado/esperas.ts';
import { LinhaDasEsperas } from '../comum/Espera.tsx';
import { esperasNoCartao } from '../quadro/cartao.ts';
import { BlocoDeCi } from '../ci/BlocoDeCi.tsx';
import '../estilo/saber.css';

type Conta = Quadro['contas'][number];

const LinhaDaLista = memo(function LinhaDaLista({ a, conta, maquina, pai, agora, aoAbrir }: { a: Assunto; conta: Conta | undefined; maquina: string; pai: string | null; agora: number; aoAbrir: (id: string) => void }) {
  const abertos = a.prs.total - a.prs.mergeados;
  // O que o assunto espera de fora, numa linha azul. Quem só espera não é "aguardando sua mensagem".
  const esperas = a.foraDoAr ? [] : esperasNoCartao(a);
  const ciRuim = ciQueFalhou(a.ci);
  const sub = [a.aprovacoes > 0 && !a.precisa?.length ? plural(a.aprovacoes, 'pedido de permissão', 'pedidos de permissão') : '', a.estado === 'aguardando-mensagem' && !soEsperaDeFora(a) ? 'aguardando sua mensagem' : '', a.segundoPlano ? textoDaEsperaComTempo(a.segundoPlano, agora) : '', pai ? `filha de ${pai}` : '', a.foraDoAr ? 'máquina fora do ar' : ''].filter(Boolean).join(' · ');
  return (
    <button type="button" className="le-r" style={cssVar({ '--c': corDaConta(conta) })} onClick={() => aoAbrir(a.maquinaId && a.maquinaId !== LOCAL && a.id.startsWith(`${a.maquinaId}:`) ? a.id : idGlobal(a.maquinaId, a.id))}>
      <b>
        {a.titulo}
        {a.estado === 'esperando' && <LinhasDoPrecisa precisa={a.precisa} classe="precisa le-precisa" />}
        {esperas.length > 0 && <LinhaDasEsperas esperas={esperas} classe="le-espera" />}
        {ciRuim && (
          <small className="le-ci" data-ci-falhou title="Os checks do commit da ponta falharam. Não vira &quot;Precisa de você&quot; sozinho.">
            {ciRuim.texto}
          </small>
        )}
        {sub && <small>{sub}</small>}
      </b>
      <span className={a.foraDoAr ? 'c maq fora' : 'c maq'} title={a.foraDoAr ? `${maquina}: fora do ar` : maquina}>
        <PontoDaMaquina e={estadoDaMaquina({ foraDoAr: a.foraDoAr })} />
        {maquina}
      </span>
      <span className="c conta">
        <i className="pt" />
        {conta?.nome ?? a.contaId}
      </span>
      <span className="n">{a.prs.total ? `${abertos ? plural(abertos, 'aberto', 'abertos') : ''}${abertos && a.prs.mergeados ? ' · ' : ''}${a.prs.mergeados ? plural(a.prs.mergeados, 'mergeado', 'mergeados') : ''}` : 'sem PR'}</span>
      <span className="n">{haQuanto(a.ultimaData, agora)}</span>
    </button>
  );
});

export function ListaPorEstado({ quadro, aoAbrir }: { quadro: Quadro; aoAbrir: (id: string) => void }) {
  const grupos = agruparNaLista(quadro.assuntos);
  // De minuto em minuto: "há 3 min" não muda no meio do minuto, e a linha que não mudou fica como estava.
  const agora = Math.floor(Date.now() / 60_000) * 60_000;
  const nomeDaMaquina = (id: string | undefined) => (!id || id === LOCAL ? (quadro.maquinas?.find((m) => m.local)?.nome ?? quadro.maquina) : (quadro.maquinas?.find((m) => m.id === id)?.nome ?? id));
  const titulos = new Map(quadro.assuntos.map((a) => [a.id, a.titulo]));
  const contas = new Map(quadro.contas.map((c) => [c.id, c]));
  if (!grupos.length)
    return (
      <div className="lista-estado vazia" data-lista-vazia>
        <b>Nenhum assunto à vista com estes filtros.</b>
        <p>A vista Por estado mostra o mesmo que o Mapa: troque a máquina na barra de Assuntos, ligue Headless ou Arquivadas, ou aumente os dias na barra do Mapa.</p>
      </div>
    );
  return (
    <div className="lista-estado" role="region" aria-label="Assuntos por estado">
      {/* O CI à vista, acima dos grupos (os checks de cada PR aberto e os runs de cada repositório). */}
      <BlocoDeCi quadro={quadro} visivel aoAbrir={aoAbrir} />
      <div className="le-hd" aria-hidden="true">
        <span>Assunto</span>
        <span>Máquina</span>
        <span>Conta</span>
        <span>PRs</span>
        <span>Atividade</span>
      </div>
      {grupos.map((g) => (
        <section key={g.grupo} aria-label={g.rotulo}>
          <h3 className="le-gh">
            <span className={`st ${g.classe}`}>
              <i />
              {g.rotulo}
            </span>
            <small>{g.assuntos.length}</small>
          </h3>
          {g.assuntos.map((a) => (
            <LinhaDaLista key={a.id} a={a} conta={contas.get(a.contaId)} maquina={nomeDaMaquina(a.maquinaId)} pai={a.pai ? (titulos.get(a.pai) ?? null) : null} agora={agora} aoAbrir={aoAbrir} />
          ))}
        </section>
      ))}
    </div>
  );
}
