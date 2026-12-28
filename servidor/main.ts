// Ponto de entrada: `npm start` (scripts/iniciar.mjs confere a versão do Node e chama este arquivo). Com QUADRO_SIMULAR=1
// nenhuma ação é executada.

import os from 'node:os';
import { criarApp } from './app.ts';
import { lerConfig } from './config.ts';
import { lerContasComAvisos } from './contas.ts';
import { abrirEntrada, linkDeEntrada } from './entrada.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { gravarTokenLocal, sortearTokenLocal } from './maquinas/acessoLocal.ts';
import { conferirPartida } from './partida.ts';
import { escutarNoSoquete } from './soquete.ts';

const cfg = lerConfig(process.env);
const partida = await conferirPartida(cfg, process.env);
for (const aviso of partida.avisos) console.error(aviso);
if (partida.impede) process.exit(1);
for (const aviso of (await lerContasComAvisos(cfg, os.homedir())).avisos) console.error(`Aviso: ${aviso}`);
const app = await criarApp(cfg);
// Os scripts só falam pelo soquete, ou pela porta com `QUADRO_SOQUETE=0` à mão. Fora disso (simular sem soquete), ninguém leria
// o token, e ele fica só na memória.
const arquivoToken = cfg.soquete || process.env.QUADRO_SOQUETE === '0' ? cfg.arquivoTokenLocal : null;
const tokenLocal = sortearTokenLocal();
const entrada = await abrirEntrada({ tokenLocal, arquivo: cfg.arquivoSessoes, arquivoToken });
const servidor = criarServidorHttp(app, cfg, { entrada });
// Onde há soquete, o túnel do par chega só a ele (0600); por TCP as rotas /par respondem 403.
const servidorSoquete = cfg.soquete ? criarServidorHttp(app, cfg, { entrada, viaSoquete: true }) : null;
let fecharSoquete: (() => Promise<void>) | null = null;

try {
  if (cfg.soquete && servidorSoquete) fecharSoquete = await escutarNoSoquete(servidorSoquete, cfg.soquete);
  const { port } = await escutar(servidor, cfg.porta);
  // Só depois de escutar: a partida que falha porque o Quadro já está ligado não estraga o token dele.
  if (arquivoToken) await gravarTokenLocal(arquivoToken, tokenLocal);
  console.log(`Quadro (${cfg.maquina}) em http://127.0.0.1:${port}${cfg.simular ? ' (modo simular: nenhuma ação é executada)' : ''}`);
  // O link traz a chave de entrada: só vai para um terminal, onde quem lê é a pessoa, nunca para um arquivo de log.
  if (process.stdout.isTTY) console.log(`Abra este link para entrar (vale 10 minutos e um uso): ${linkDeEntrada(port, entrada.novaChave().chave)}`);
  else if (cfg.soquete) console.log('Para entrar pelo navegador, rode na pasta do Quadro: npm run entrar');
  else if (arquivoToken) console.log('Para entrar pelo navegador, rode na pasta do Quadro, com QUADRO_SOQUETE=0: npm run entrar -- --confio-na-porta');
  else console.log('Sem soquete, o link de entrada só sai num terminal. Para usar npm run entrar em simular, suba com QUADRO_SOQUETE=1.');
} catch (e) {
  const ocupada = (e as NodeJS.ErrnoException).code === 'EADDRINUSE';
  console.error(`Não consegui subir: ${ocupada ? `outro programa está na porta ${cfg.porta}. Se for o próprio Quadro, ele já está ligado; senão, troque a porta com QUADRO_PORTA.` : e instanceof Error ? e.message : String(e)}`);
  await fecharSoquete?.().catch(() => {});
  process.exit(1);
}
app.iniciar();

let saindo = false;
for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sinal, () => {
    if (saindo) return;
    saindo = true;
    servidor.close();
    servidor.closeAllConnections();
    void (fecharSoquete?.() ?? Promise.resolve())
      .catch(() => {})
      .then(() => app.parar())
      .finally(() => process.exit(0));
  });
}
