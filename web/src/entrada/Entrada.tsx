// A porta da página: troca a chave do link por uma sessão, ou diz como entrar. Sem sessão, o Quadro nem é montado: não há
// leitura, evento nem tentativa em laço por trás desta tela, que fica parada até a pessoa abrir um link novo.

import { useEffect, useState, type ReactNode } from 'react';
import { copiarTexto } from '../comum/copiar.ts';
import { entrarComChave, jaEntrou, ouvirSaida, tirarChaveDoEndereco } from './sessao.ts';
import '../estilo/entrada.css';

const COMANDO = 'npm run entrar';

type Estado = { fase: 'vendo' } | { fase: 'dentro' } | { fase: 'fora'; motivo: string | null };

/** `chave`: a do endereço, já tirada dele antes da primeira pintura (main.tsx). */
export function Entrada({ chave, children }: { chave: string | null; children: ReactNode }) {
  const [estado, setEstado] = useState<Estado>({ fase: 'vendo' });
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    let vivo = true;
    const entrar = async (c: string) => {
      const motivo = await entrarComChave(c);
      if (!vivo) return;
      // A chave já usada num navegador que está dentro (a página recarregada, por exemplo) não tira ninguém.
      if (motivo && !(await jaEntrou())) return void (vivo && setEstado({ fase: 'fora', motivo }));
      if (vivo) setEstado({ fase: 'dentro' });
    };
    if (chave) void entrar(chave);
    else void jaEntrou().then((sim) => vivo && setEstado(sim ? { fase: 'dentro' } : { fase: 'fora', motivo: null }));
    // O link novo colado nesta mesma aba só muda o fragmento: a página não recarrega.
    const aoMudarOEndereco = () => {
      const nova = tirarChaveDoEndereco();
      if (nova) void entrar(nova);
    };
    window.addEventListener('hashchange', aoMudarOEndereco);
    const parar = ouvirSaida(() => setEstado((e) => (e.fase === 'fora' ? e : { fase: 'fora', motivo: null })));
    return () => {
      vivo = false;
      window.removeEventListener('hashchange', aoMudarOEndereco);
      parar();
    };
  }, [chave]);

  if (estado.fase === 'dentro') return children;
  if (estado.fase === 'vendo') return null;
  return (
    <main className="entrada" data-entrada>
      <h1>Entre no Quadro</h1>
      {estado.motivo && (
        <p className="entrada-motivo" role="alert">
          {estado.motivo}
        </p>
      )}
      <p>Este navegador ainda não entrou. Num terminal desta máquina, na pasta do Quadro, rode:</p>
      <p className="entrada-comando">
        <code>{COMANDO}</code>
        <button type="button" className="btn sm" onClick={() => void copiarTexto(COMANDO).then(setCopiado)}>
          {copiado ? 'Copiado' : 'Copiar'}
        </button>
      </p>
      <p>Depois abra o link que aparecer. Ele vale 10 minutos e um uso; a entrada dura 30 dias.</p>
    </main>
  );
}
