import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './estilo/fontes.css';
import './estilo/tokens.css';
import './estilo/app.css';
import { App } from './App.tsx';
import { LimiteDeErro } from './comum/LimiteDeErro.tsx';
import { Entrada } from './entrada/Entrada.tsx';
import { tirarChaveDoEndereco } from './entrada/sessao.ts';
import { QuadroAtualizado } from './comum/QuadroAtualizado.tsx';

// Antes de tudo: a chave do link sai do endereço, e só vive na memória até ser trocada.
const chave = tirarChaveDoEndereco();
const tema = localStorage.getItem('quadro-tema');
if (tema === 'light' || tema === 'dark') document.documentElement.dataset.theme = tema;
// O modo denso (paleta/denso.ts) também entra antes da primeira pintura.
if (localStorage.getItem('quadro-denso') === '1') document.documentElement.dataset.denso = '1';

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    {/* Um erro ao desenhar a tela não deixa a página em branco: diz o que houve e oferece recarregar. */}
    <LimiteDeErro>
      <Entrada chave={chave}>
        <App />
      </Entrada>
      {/* O servidor já serve um build mais novo do que o desta página: avisa, sem recarregar sozinho. */}
      <QuadroAtualizado />
    </LimiteDeErro>
  </StrictMode>,
);
