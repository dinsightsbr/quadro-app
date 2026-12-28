// O visor de anexos: clicar numa ficha ou numa miniatura (acima do campo, antes de enviar, ou na mensagem do fio) abre
// o arquivo por cima de tudo, com o nome que a pessoa deu e o tamanho. A imagem aparece grande (um clique amplia para o
// tamanho real e outro volta a caber na janela); o texto e o código aparecem como texto; o resto (PDF, planilha,
// pacote) fica com o nome, o tipo, o tamanho e "Baixar".
//
// Nada é executado: a imagem é a que o servidor conferiu pelos bytes; o texto é lido dos bytes da rota de anexos (que
// responde como download, com `nosniff`) e posto na página como texto, nunca como HTML; o PDF não abre dentro da página
// (a rota não o entrega como documento). Tudo pelo teclado: Esc fecha, as setas andam pelos anexos da mensagem, o Tab
// fica dentro do visor.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tamanhoLegivel } from '../../../compartilhado/anexos.ts';
import { ImagemDaApi, LinkDaApi } from '../comum/bytes.tsx';
import { Ic } from '../comum/icones.tsx';
import { pedirApi } from '../comum/pedirApi.ts';
import { MAX_TEXTO_NO_VISOR, podeSerTexto, textoDosBytes, tipoLegivel, vizinho, type ItemDoVisor } from './visor.ts';

type Leitura = { de: string; estado: 'lendo' } | { de: string; estado: 'texto'; texto: string; cortado: boolean } | { de: string; estado: 'binario' } | { de: string; estado: 'erro'; mensagem: string };

const FOCAVEIS = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function VisorDeAnexo({ itens, inicial, aoFechar }: { itens: ItemDoVisor[]; inicial: number; aoFechar: () => void }) {
  const [indice, setIndice] = useState(() => vizinho(inicial, 0, itens.length));
  const [ampliada, setAmpliada] = useState(false);
  const [leitura, setLeitura] = useState<Leitura | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const fechar = useRef<HTMLButtonElement>(null);
  const item = itens[vizinho(indice, 0, itens.length)];
  const total = itens.length;

  // O foco entra no visor e volta para onde estava ao fechar. O Esc fecha só o visor (o painel por baixo não ouve).
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    fechar.current?.focus();
    return () => antes?.focus?.();
  }, []);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        aoFechar();
        return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && total > 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setAmpliada(false);
        setIndice((i) => vizinho(i, e.key === 'ArrowLeft' ? -1 : 1, total));
        return;
      }
      if (e.key === 'Tab') {
        // O Tab não sai do visor para a página que está por baixo.
        const focaveis = [...(raiz.current?.querySelectorAll<HTMLElement>(FOCAVEIS) ?? [])];
        if (focaveis.length === 0) return;
        const primeiro = focaveis[0]!;
        const ultimo = focaveis.at(-1)!;
        const atual = document.activeElement;
        if (!raiz.current?.contains(atual) || (e.shiftKey && atual === primeiro) || (!e.shiftKey && atual === ultimo)) {
          e.preventDefault();
          (e.shiftKey ? ultimo : primeiro).focus();
        }
      }
      // As outras teclas não chegam aos atalhos do quadro enquanto o visor está aberto.
      e.stopPropagation();
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [aoFechar, total]);

  // O arquivo que pode ser texto é lido da rota de anexos e conferido pelos bytes; nada dele vira HTML.
  const url = item?.url ?? null;
  const tentarTexto = item ? podeSerTexto(item) : false;
  useEffect(() => {
    if (!url || !tentarTexto) return;
    let vale = true;
    const controle = new AbortController();
    setLeitura({ de: url, estado: 'lendo' });
    pedirApi(url, { signal: controle.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(`o servidor respondeu ${r.status}`);
        const lido = textoDosBytes(new Uint8Array(await r.arrayBuffer()));
        if (vale) setLeitura(lido ? { de: url, estado: 'texto', ...lido } : { de: url, estado: 'binario' });
      })
      .catch((e: Error) => {
        if (vale && e.name !== 'AbortError') setLeitura({ de: url, estado: 'erro', mensagem: e.message });
      });
    return () => {
      vale = false;
      controle.abort();
    };
  }, [url, tentarTexto]);

  if (!item) return null;
  const lida = leitura?.de === item.url ? leitura : null;
  const ir = (passo: number) => {
    setAmpliada(false);
    setIndice((i) => vizinho(i, passo, total));
  };
  return createPortal(
    <div ref={raiz} className="ver-imagem visor" role="dialog" aria-modal="true" aria-label={`Anexo: ${item.nome}`} onClick={aoFechar}>
      <header className="visor-cab" onClick={(e) => e.stopPropagation()}>
        <Ic n={item.classe === 'imagem' ? 'imagem' : 'documento'} t={15} />
        <span className="visor-nome">
          <b title={item.nome}>{item.nome}</b>
          <small>
            {tipoLegivel(item)} · {tamanhoLegivel(item.tamanho)}
            {total > 1 ? ` · ${indice + 1} de ${total}` : ''}
          </small>
        </span>
        <span className="sp" />
        {total > 1 && (
          <>
            <button type="button" className="btn sm" disabled={indice === 0} aria-label="Anexo anterior" title="Anexo anterior (seta para a esquerda)" onClick={() => ir(-1)}>
              ‹
            </button>
            <button type="button" className="btn sm" disabled={indice === total - 1} aria-label="Próximo anexo" title="Próximo anexo (seta para a direita)" onClick={() => ir(1)}>
              ›
            </button>
          </>
        )}
        {item.classe === 'imagem' && (
          <button type="button" className="btn sm" aria-pressed={ampliada} title={ampliada ? 'Voltar a caber na janela' : 'Ver no tamanho real (ou clique na imagem)'} onClick={() => setAmpliada(!ampliada)}>
            {ampliada ? 'Ajustar à janela' : 'Tamanho real'}
          </button>
        )}
        <LinkDaApi className="btn sm" caminho={item.url} download={item.nome} title="Baixa o arquivo como foi anexado">
          Baixar
        </LinkDaApi>
        <button ref={fechar} type="button" className="btn sm" title="Fechar (Esc)" onClick={aoFechar}>
          Fechar
        </button>
      </header>
      <div className={ampliada ? 'visor-corpo ampliada' : 'visor-corpo'}>
        {item.classe === 'imagem' ? (
          <button
            type="button"
            className="visor-img"
            aria-label={ampliada ? `${item.nome}: voltar a caber na janela` : `${item.nome}: ver no tamanho real`}
            onClick={(e) => {
              e.stopPropagation();
              setAmpliada(!ampliada);
            }}
          >
            <ImagemDaApi caminho={item.url} alt={item.nome} />
          </button>
        ) : lida?.estado === 'texto' ? (
          <div className="visor-texto" onClick={(e) => e.stopPropagation()}>
            {/* Texto, e só texto: o conteúdo do arquivo nunca entra na página como HTML. */}
            <pre tabIndex={0} role="group" aria-label={`Conteúdo de ${item.nome}`}>
              {lida.texto}
            </pre>
            {lida.cortado && <p className="visor-nota">Mostrando o começo ({tamanhoLegivel(MAX_TEXTO_NO_VISOR)}). Baixe para ver o arquivo inteiro.</p>}
          </div>
        ) : (
          <div className="visor-ficha" onClick={(e) => e.stopPropagation()}>
            <Ic n="documento" t={34} />
            <b>{item.nome}</b>
            <span>
              {tipoLegivel(item)} · {tamanhoLegivel(item.tamanho)}
            </span>
            <p role={lida?.estado === 'erro' ? 'alert' : undefined}>
              {lida?.estado === 'lendo'
                ? 'Lendo o arquivo…'
                : lida?.estado === 'erro'
                  ? `Não consegui ler o arquivo para mostrar (${lida.mensagem}). Dá para baixar.`
                  : item.classe === 'pdf'
                    ? 'O Quadro não abre PDF dentro da página (nada do arquivo é executado aqui). Baixe para ver.'
                    : 'Este tipo de arquivo não tem visualização no Quadro. Baixe para ver.'}
            </p>
            <LinkDaApi className="btn pri" caminho={item.url} download={item.nome}>
              Baixar
            </LinkDaApi>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
