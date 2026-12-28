// `npm run entrar`: pede ao Quadro que já roda um link novo para o navegador (vale 10 minutos e um uso).
// `npm run entrar -- --sair-de-todos`: encerra todas as sessões do navegador e troca o token local. Com o Quadro parado,
// apaga os dois.
// Fala só pelo soquete. Com `QUADRO_SOQUETE=0` só resta a porta, e aí a pessoa confirma com `--confio-na-porta`.

import fs from 'node:fs/promises';
import { lerConfig } from '../servidor/config.ts';
import { ehChaveDeEntrada, linkDeEntrada } from '../servidor/entrada.ts';
import { pedirAoQuadro } from './pedirAoQuadro.ts';

const cfg = lerConfig(process.env);
const argumentos = process.argv.slice(2);
const sairDeTodos = argumentos.includes('--sair-de-todos');
const pelaPorta = argumentos.includes('--confio-na-porta');
function parar(mensagem: string): never {
  console.error(mensagem);
  process.exit(1);
}
if (argumentos.some((a) => a !== '--sair-de-todos' && a !== '--confio-na-porta')) parar('Uso: npm run entrar [-- --sair-de-todos]');
if (!cfg.soquete && process.env.QUADRO_SOQUETE !== '0') {
  parar('Em simular, o Quadro sobe sem soquete, e este script só fala por ele. Use o link que o terminal do Quadro mostrou ao subir, ou suba com QUADRO_SOQUETE=1.');
}
if (!cfg.soquete && !pelaPorta) {
  const confirmar = sairDeTodos ? '--confio-na-porta --sair-de-todos' : '--confio-na-porta';
  parar(
    `Com QUADRO_SOQUETE=0, este pedido vai pela porta 127.0.0.1:${cfg.porta}, e não há como saber quem responde nela: com o Quadro parado, outro programa pode estar lá e ficar com o token local.\n` +
      `Se o Quadro está ligado e a porta é dele, confirme: npm run entrar -- ${confirmar}`,
  );
}

const r = await pedirAoQuadro(cfg, sairDeTodos ? '/api/sair/todos' : '/api/entrar/link', { pelaPorta });
if (r && r.status !== 200) parar(`O Quadro recusou o pedido (resposta ${r.status}).`);
if (sairDeTodos) {
  if (!r) for (const arquivo of [cfg.arquivoSessoes, cfg.arquivoTokenLocal]) await fs.rm(arquivo, { force: true });
  const n = r?.dados?.sessoes;
  console.log(r ? `Sessões encerradas: ${Number.isSafeInteger(n) ? Number(n) : 'todas'}. Para entrar de novo: npm run entrar` : 'O Quadro está parado; as sessões gravadas foram apagadas.');
} else {
  if (!r) parar(`O Quadro está parado: ninguém respondeu ${cfg.soquete ? `no soquete ${cfg.soquete}` : `em 127.0.0.1:${cfg.porta}`}. Suba com: npm start`);
  const porta = r.dados?.porta;
  const chave = r.dados?.chave;
  if (typeof porta !== 'number' || !Number.isInteger(porta) || porta < 1 || porta > 65535 || !ehChaveDeEntrada(chave)) {
    parar('O Quadro respondeu, mas sem uma chave de entrada. Reinicie o Quadro e tente de novo.');
  }
  console.log(`Abra este link para entrar (vale 10 minutos e um uso): ${linkDeEntrada(porta, chave)}`);
}
