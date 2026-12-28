// O que o navegador abre por endereço, sem cabeçalho: a imagem, o quadro do artefato e os links "Abrir em janela" e "Baixar".
// A tela pede antes um endereço com bilhete (servidor/entrada.ts), que vale 60 segundos, só para aquele arquivo e só neste
// navegador. O que venceu antes de abrir é trocado sozinho.

import { useCallback, useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { conferirSessao } from '../entrada/sessao.ts';
import { pedirApi } from './pedirApi.ts';

/** O link troca de endereço antes de o bilhete vencer (60 s no servidor). */
export const TROCAR_O_LINK_MS = 40_000;
/** Depois disto, o clique no link espera um endereço novo. */
const LINK_VELHO_MS = 55_000;
/** A imagem que falha pede outro endereço, no máximo tantas vezes seguidas: pode ser o arquivo que não existe mais. */
const MAX_TROCAS_DA_IMAGEM = 2;

/** O endereço com bilhete de um arquivo de `/api/…`; null: o servidor não deu. */
export async function pedirEndereco(caminho: string): Promise<string | null> {
  try {
    const r = await pedirApi('/api/bilhete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caminho }) });
    const dados = (await r.json().catch(() => null)) as { endereco?: unknown } | null;
    conferirSessao(r.status, dados);
    return r.ok && typeof dados?.endereco === 'string' && dados.endereco.startsWith('/api/') ? dados.endereco : null;
  } catch {
    return null;
  }
}

/** O endereço de agora de `caminho` (null enquanto não chega) e como trocá-lo. */
function useEndereco(caminho: string): { url: string | null; idade: () => number; trocar: () => Promise<boolean> } {
  const [atual, setAtual] = useState<{ caminho: string; url: string } | null>(null);
  const quando = useRef(0);
  const pedido = useRef(0);
  const trocar = useCallback(async () => {
    const meu = (pedido.current += 1);
    const url = await pedirEndereco(caminho);
    // Outro pedido passou à frente, ou a tela saiu.
    if (meu !== pedido.current || url === null) return false;
    quando.current = Date.now();
    setAtual({ caminho, url });
    return true;
  }, [caminho]);
  // O primeiro endereço: sem resposta do servidor (reiniciando, por exemplo), tenta de novo, cada vez mais devagar.
  useEffect(() => {
    let espera = 2000;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let vivo = true;
    const primeiro = async () => {
      if ((await trocar()) || !vivo) return;
      timer = setTimeout(() => void primeiro(), espera);
      espera = Math.min(30_000, espera * 2);
    };
    void primeiro();
    return () => {
      vivo = false;
      pedido.current += 1;
      if (timer !== null) clearTimeout(timer);
    };
  }, [trocar]);
  return { url: atual?.caminho === caminho ? atual.url : null, idade: () => Date.now() - quando.current, trocar };
}

export function ImagemDaApi({ caminho, ...resto }: Omit<ComponentPropsWithoutRef<'img'>, 'src' | 'onError' | 'onLoad'> & { caminho: string }) {
  const { url, trocar } = useEndereco(caminho);
  const trocas = useRef(0);
  return (
    <img
      {...resto}
      src={url ?? undefined}
      onLoad={() => {
        trocas.current = 0;
      }}
      onError={() => {
        if (url === null || trocas.current >= MAX_TROCAS_DA_IMAGEM) return;
        trocas.current += 1;
        void trocar();
      }}
    />
  );
}

/** O quadro nasce já com o endereço novo, e não troca depois: trocar recarregaria a página de dentro. */
export function QuadroDaApi({ caminho, title, ...resto }: Omit<ComponentPropsWithoutRef<'iframe'>, 'src' | 'sandbox'> & { caminho: string }) {
  const { url } = useEndereco(caminho);
  // `sandbox` vazio: sem scripts, sem a origem do Quadro, sem formulários, popups nem navegação do topo.
  return url === null ? <div className={resto.className} aria-hidden="true" /> : <iframe {...resto} title={title} sandbox="" src={url} referrerPolicy="no-referrer" />;
}

/** Um link para os bytes. O endereço é trocado enquanto o link está à vista; o que ficou velho, no clique. */
export function LinkDaApi({ caminho, children, ...resto }: Omit<ComponentPropsWithoutRef<'a'>, 'href' | 'onClick'> & { caminho: string }) {
  const { url, idade, trocar } = useEndereco(caminho);
  const ancora = useRef<HTMLAnchorElement>(null);
  const [clicar, setClicar] = useState(0);
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== 'hidden') void trocar();
    }, TROCAR_O_LINK_MS);
    return () => clearInterval(t);
  }, [trocar]);
  // Depois de pintar o endereço novo: o clique que ficou esperando segue.
  useEffect(() => {
    if (clicar > 0) ancora.current?.click();
  }, [clicar]);
  return (
    <a
      {...resto}
      ref={ancora}
      // Sem endereço ainda, o link continua clicável e no caminho do Tab.
      href={url ?? '#'}
      onClick={(e) => {
        if (url !== null && idade() < LINK_VELHO_MS) return;
        e.preventDefault();
        void trocar().then((ok) => ok && setClicar((n) => n + 1));
      }}
    >
      {children}
    </a>
  );
}
