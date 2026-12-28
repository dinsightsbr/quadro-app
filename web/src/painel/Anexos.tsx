// Anexos no chat: as três entradas (o clipe, arrastar para o painel e colar), as fichas acima do campo, e as fichas da
// mensagem da pessoa no fio. O arquivo sobe assim que entra (a ficha mostra "enviando", o erro de limite ou de tipo, ou
// a miniatura que o servidor devolve) e espera a mensagem no servidor.

import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_ANEXOS_POR_MENSAGEM, MAX_BYTES_DO_ANEXO, recusaPeloTamanho, tamanhoLegivel, type AnexoDoFio } from '../../../compartilhado/anexos.ts';
import { api, maquinaDoAssunto } from '../api.ts';
import { ImagemDaApi } from '../comum/bytes.tsx';
import { Ic } from '../comum/icones.tsx';
import type { ItemDoVisor } from './visor.ts';
import { VisorDeAnexo } from './VisorDeAnexo.tsx';

export type Ficha = {
  chave: string;
  nome: string;
  tamanho: number;
  estado: 'enviando' | 'pronto' | 'erro' | 'simulado';
  /** O motivo do erro (limite, tipo, recusa do servidor) ou a nota da simulação. */
  nota?: string;
  /** O que o servidor guardou (com o id que vai na mensagem). */
  anexo?: AnexoDoFio;
};

export type Anexos = ReturnType<typeof useAnexos>;

/** Por que este assunto não recebe anexos por aqui: o de outra máquina (o arquivo não viaja pelo repasse). */
export function motivoSemAnexos(id: string): string | null {
  const maquina = maquinaDoAssunto(id);
  return maquina ? `Anexos só em assuntos desta máquina: o arquivo não viaja até a máquina ${maquina}. Para anexar, abra o Quadro de lá.` : null;
}

let serie = 0;

/**
 * Os anexos da próxima mensagem de um assunto. `bloqueio`: o terminal conduz a conversa (nada entra). O que já estava
 * esperando no servidor (o painel foi fechado, a página recarregou) volta como ficha: nada fica guardado às escondidas.
 */
export function useAnexos({ id, bloqueio }: { id: string; bloqueio?: string | null }) {
  const [fichas, setFichas] = useState<Ficha[]>([]);
  // A lista vale também fora da pintura: quem anexa, tira e recebe a resposta do envio lê e muda por aqui, e os envios
  // começam fora do atualizador de estado (que o React pode rodar duas vezes).
  const atuais = useRef<Ficha[]>([]);
  const mudar = useCallback((fn: (antes: Ficha[]) => Ficha[]) => {
    atuais.current = fn(atuais.current);
    setFichas(atuais.current);
  }, []);
  const envios = useRef(new Map<string, AbortController>());
  const assunto = useRef(id);
  const motivo = bloqueio ?? motivoSemAnexos(id);
  const remoto = motivoSemAnexos(id) !== null;

  useEffect(() => {
    assunto.current = id;
    for (const c of envios.current.values()) c.abort();
    envios.current.clear();
    mudar(() => []);
    if (remoto) return;
    let vale = true;
    void api
      .anexosPendentes(id)
      .then((r) => {
        const lista = Array.isArray(r?.anexos) ? r.anexos : [];
        if (vale && lista.length) mudar((antes) => [...lista.map((a): Ficha => ({ chave: a.id, nome: a.nome, tamanho: a.tamanho, estado: 'pronto', anexo: a })), ...antes.filter((f) => !lista.some((a) => a.id === f.anexo?.id))]);
      })
      .catch(() => {});
    return () => {
      vale = false;
    };
  }, [id, remoto, mudar]);

  const adicionar = useCallback(
    (arquivos: File[]) => {
      if (motivo || arquivos.length === 0) return;
      const doAssunto = id;
      const trocar = (chave: string, mudanca: Partial<Ficha>) => mudar((antes) => antes.map((f) => (f.chave === chave ? { ...f, ...mudanca } : f)));
      const novas: Ficha[] = [];
      let validas = atuais.current.filter((f) => f.estado !== 'erro').length;
      for (const arquivo of arquivos) {
        serie += 1;
        const chave = `f${serie}`;
        const base = { chave, nome: arquivo.name || 'arquivo', tamanho: arquivo.size };
        // Os limites são conferidos aqui e de novo no servidor, pelo conteúdo que chegar.
        const recusa = recusaPeloTamanho(arquivo.size) ?? (validas >= MAX_ANEXOS_POR_MENSAGEM ? `No máximo ${MAX_ANEXOS_POR_MENSAGEM} arquivos por mensagem.` : null);
        if (recusa) {
          novas.push({ ...base, estado: 'erro', nota: recusa });
          continue;
        }
        validas += 1;
        novas.push({ ...base, estado: 'enviando' });
        const controle = new AbortController();
        envios.current.set(chave, controle);
        void api
          .enviarAnexo(doAssunto, arquivo, base.nome, controle.signal)
          .then((r) => {
            if (assunto.current !== doAssunto) return;
            if (r.anexo) trocar(chave, { estado: 'pronto', anexo: r.anexo, nome: r.anexo.nome, tamanho: r.anexo.tamanho });
            else trocar(chave, r.simulado ? { estado: 'simulado', nota: r.mensagem ?? 'Simulação: o anexo não foi guardado.' } : { estado: 'erro', nota: r.mensagem ?? 'O servidor não guardou o arquivo.' });
          })
          .catch((e: Error) => {
            if (assunto.current === doAssunto && e.name !== 'AbortError') trocar(chave, { estado: 'erro', nota: e.message });
          })
          .finally(() => envios.current.delete(chave));
      }
      mudar((antes) => [...antes, ...novas]);
    },
    [id, motivo, mudar],
  );

  /** O X da ficha: para o envio em curso, tira do servidor o que já estava guardado, e a ficha some. */
  const tirar = useCallback(
    (chave: string) => {
      envios.current.get(chave)?.abort();
      const f = atuais.current.find((x) => x.chave === chave);
      if (f?.anexo) void api.descartarAnexo(id, f.anexo.id).catch(() => {});
      mudar((antes) => antes.filter((x) => x.chave !== chave));
    },
    [id, mudar],
  );

  /** A mensagem saiu: as fichas somem (as com erro também). */
  const limpar = useCallback(() => mudar(() => []), [mudar]);

  return {
    fichas,
    adicionar,
    tirar,
    limpar,
    /** Por que não dá para anexar aqui (a dica do clipe desligado); null: dá. */
    motivo,
    /** Os ids que vão na mensagem. */
    prontos: fichas.flatMap((f) => (f.estado === 'pronto' && f.anexo ? [f.anexo.id] : [])),
    enviando: fichas.some((f) => f.estado === 'enviando'),
  };
}

export const DICA_DO_CLIPE = `Anexar arquivos: imagens, PDFs e outros, até ${tamanhoLegivel(MAX_BYTES_DO_ANEXO)} cada e ${MAX_ANEXOS_POR_MENSAGEM} por mensagem. Também dá para arrastar para o painel ou colar (⌘V).`;

/** O clipe no canto do campo: abre o seletor de arquivos do sistema (no telefone, a câmera e a galeria). */
export function BotaoAnexar({ anexos, desligado }: { anexos: Anexos; desligado?: boolean }) {
  const entrada = useRef<HTMLInputElement>(null);
  const motivo = anexos.motivo;
  return (
    <>
      <button type="button" className="ib sm anexar-btn" aria-label="Anexar arquivos" title={motivo ?? DICA_DO_CLIPE} disabled={Boolean(motivo) || desligado} onClick={() => entrada.current?.click()}>
        <Ic n="clipe" t={15} />
      </button>
      <input
        ref={entrada}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-hidden="true"
        data-anexar=""
        onChange={(e) => {
          anexos.adicionar([...(e.target.files ?? [])]);
          // O mesmo arquivo pode ser escolhido de novo depois de tirado.
          e.target.value = '';
        }}
      />
    </>
  );
}

function IconeDoAnexo({ classe }: { classe: AnexoDoFio['classe'] | undefined }) {
  return <Ic n={classe === 'imagem' ? 'imagem' : 'documento'} t={15} />;
}

/**
 * As fichas acima do campo: a miniatura (imagem) ou o ícone, o nome, o tamanho e o X; o erro aparece na ficha. A ficha
 * do arquivo já guardado é um botão que abre o visor: dá para conferir o que vai antes de enviar.
 */
export function FichasDoCompositor({ id, anexos }: { id: string; anexos: Anexos }) {
  const [aberto, setAberto] = useState<string | null>(null);
  const fechar = useCallback(() => setAberto(null), []);
  if (anexos.fichas.length === 0) return null;
  const itens: ItemDoVisor[] = anexos.fichas.flatMap((f) => (f.estado === 'pronto' && f.anexo ? [{ ...f.anexo, url: api.urlDoAnexo(id, f.anexo.id) }] : []));
  const indiceAberto = aberto === null ? -1 : itens.findIndex((i) => i.id === aberto);
  return (
    <ul className="anexos-comp" aria-label="Anexos desta mensagem">
      {anexos.fichas.map((f) => {
        const pronta = f.estado === 'pronto' && f.anexo ? f.anexo : null;
        const corpo = (
          <>
            {pronta?.classe === 'imagem' ? <ImagemDaApi className="anexo-mini" caminho={api.urlDoAnexo(id, pronta.id)} alt="" /> : <IconeDoAnexo classe={f.anexo?.classe} />}
            <span className="anexo-txt">
              <b title={f.nome}>{f.nome}</b>
              {f.estado === 'erro' ? (
                <small role="alert">{f.nota}</small>
              ) : (
                <small>
                  {f.estado === 'enviando' ? 'Enviando… ' : ''}
                  {tamanhoLegivel(f.tamanho)}
                  {f.estado === 'simulado' ? ` · ${f.nota}` : ''}
                </small>
              )}
            </span>
          </>
        );
        return (
          <li key={f.chave} className={`anexo-ficha ${f.estado}`} data-estado={f.estado}>
            {pronta ? (
              <button type="button" className="anexo-ver" aria-label={`Ver ${f.nome}`} title={`${f.nome} · ${tamanhoLegivel(f.tamanho)} (clique para ver o que vai ser enviado)`} onClick={() => setAberto(pronta.id)}>
                {corpo}
              </button>
            ) : (
              corpo
            )}
            <button type="button" className="ib sm" aria-label={`Tirar ${f.nome}`} title="Tirar este anexo" onClick={() => anexos.tirar(f.chave)}>
              <Ic n="x" t={12} />
            </button>
          </li>
        );
      })}
      {indiceAberto >= 0 && <VisorDeAnexo itens={itens} inicial={indiceAberto} aoFechar={fechar} />}
    </ul>
  );
}

const trazArquivos = (e: DragEvent): boolean => [...(e.dataTransfer?.types ?? [])].includes('Files');

/**
 * Arrastar arquivos para o painel do assunto: enquanto o arraste passa por cima, o painel inteiro vira a área de soltar
 * (a classe `soltando`, que o CSS destaca). `ancora` é qualquer elemento de dentro do painel.
 */
export function useSoltarNoPainel(ancora: React.RefObject<HTMLElement | null>, anexos: Anexos) {
  const { adicionar, motivo } = anexos;
  useEffect(() => {
    const painel = ancora.current?.closest<HTMLElement>('.panel') ?? ancora.current;
    if (!painel) return;
    let dentro = 0;
    const marcar = (sim: boolean) => {
      painel.classList.toggle('soltando', sim);
      if (sim) painel.dataset.soltar = motivo ?? 'Solte para anexar à mensagem';
      else delete painel.dataset.soltar;
      painel.classList.toggle('soltando-nao', sim && Boolean(motivo));
    };
    const entrou = (e: DragEvent) => {
      if (!trazArquivos(e)) return;
      e.preventDefault();
      dentro += 1;
      marcar(true);
    };
    const sobre = (e: DragEvent) => {
      if (!trazArquivos(e)) return;
      // Sem isto o navegador não deixa soltar (e abriria o arquivo no lugar do Quadro).
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = motivo ? 'none' : 'copy';
    };
    const saiu = (e: DragEvent) => {
      if (!trazArquivos(e)) return;
      dentro = Math.max(0, dentro - 1);
      if (dentro === 0) marcar(false);
    };
    const soltou = (e: DragEvent) => {
      if (!trazArquivos(e)) return;
      e.preventDefault();
      dentro = 0;
      marcar(false);
      adicionar([...(e.dataTransfer?.files ?? [])]);
    };
    painel.addEventListener('dragenter', entrou);
    painel.addEventListener('dragover', sobre);
    painel.addEventListener('dragleave', saiu);
    painel.addEventListener('drop', soltou);
    return () => {
      marcar(false);
      painel.removeEventListener('dragenter', entrou);
      painel.removeEventListener('dragover', sobre);
      painel.removeEventListener('dragleave', saiu);
      painel.removeEventListener('drop', soltou);
    };
  }, [ancora, adicionar, motivo]);
}

/**
 * Os arquivos de uma colagem (⌘V) no campo: a captura de tela, a imagem copiada, o arquivo copiado no Finder. Colagem
 * que traz texto de verdade (uma planilha copiada vem com o texto e uma imagem dele) continua sendo texto.
 */
export function arquivosDaColagem(dados: DataTransfer | null): File[] {
  const arquivos = [...(dados?.files ?? [])];
  if (arquivos.length === 0) return [];
  const texto = (dados?.getData('text/plain') ?? '').trim();
  return !texto || arquivos.some((a) => a.name === texto) ? arquivos : [];
}

/**
 * Os anexos de uma mensagem da pessoa no fio: a imagem em miniatura e o resto como ficha, com o nome e o tamanho.
 * Clicar abre o visor: a imagem grande, o texto como texto, e o resto com "Baixar". Num assunto de outra máquina o
 * arquivo não viaja: fica só a ficha.
 */
export function AnexosNoFio({ assuntoId, anexos }: { assuntoId?: string; anexos: AnexoDoFio[] }) {
  const [aberto, setAberto] = useState<number | null>(null);
  const fechar = useCallback(() => setAberto(null), []);
  const fora = assuntoId ? maquinaDoAssunto(assuntoId) : null;
  const itens: ItemDoVisor[] = assuntoId && !fora ? anexos.map((a) => ({ ...a, url: api.urlDoAnexo(assuntoId, a.id) })) : [];
  return (
    <ul className="anexos-fio" aria-label="Anexos da mensagem">
      {anexos.map((a, i) => {
        const onde = itens[i]?.url ?? null;
        const legenda = `${a.nome} · ${tamanhoLegivel(a.tamanho)}`;
        if (a.classe === 'imagem' && onde) {
          return (
            <li key={a.id} className="anexo-img">
              <button type="button" aria-label={`Abrir a imagem ${a.nome}`} title={`${legenda} (clique para ver maior)`} onClick={() => setAberto(i)}>
                <ImagemDaApi caminho={onde} alt={a.nome} loading="lazy" />
              </button>
            </li>
          );
        }
        const corpo = (
          <>
            <IconeDoAnexo classe={a.classe} />
            <span className="anexo-txt">
              <b>{a.nome}</b>
              <small>{tamanhoLegivel(a.tamanho)}</small>
            </span>
          </>
        );
        return (
          <li key={a.id} className="anexo-ficha" title={fora ? `${legenda}. O arquivo está na máquina ${fora}.` : `${legenda} (clique para ver)`}>
            {onde ? (
              <button type="button" className="anexo-ver" aria-label={`Ver ${a.nome}`} onClick={() => setAberto(i)}>
                {corpo}
              </button>
            ) : (
              corpo
            )}
          </li>
        );
      })}
      {aberto !== null && itens.length > 0 && <VisorDeAnexo itens={itens} inicial={aberto} aoFechar={fechar} />}
    </ul>
  );
}
