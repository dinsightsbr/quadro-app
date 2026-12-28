// `npm run confiar -- <pasta>`: "Você confia nesta pasta?" pelo terminal, para a máquina que não tem navegador (um servidor
// que recebe assuntos de outra). Mostra o que há na pasta que roda sozinho e só grava depois do sim. Com o Quadro ligado, a
// resposta vai pelo soquete, com a marca do que foi mostrado; parado, vai direto para o arquivo.

import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline/promises';
import { lerConfig } from '../servidor/config.ts';
import { abrirConfianca, arquivoDaConfianca, oQueRodaSozinho, rodarComConfianca } from '../servidor/confianca.ts';
import { rodar } from '../servidor/exec.ts';
import { pedirAoQuadro } from './pedirAoQuadro.ts';

function parar(mensagem: string): never {
  console.error(mensagem);
  process.exit(1);
}

const cfg = lerConfig(process.env);
const argumentos = process.argv.slice(2);
const sim = argumentos.includes('--sim');
const pastas = argumentos.filter((a) => a !== '--sim');
if (pastas.length !== 1 || pastas[0]!.startsWith('-')) parar('Uso: npm run confiar -- <pasta> [--sim]');
if (!cfg.soquete) parar('Este script só fala com o Quadro pelo soquete, e aqui ele está desligado. Responda na tela do Quadro.');

const confianca = await abrirConfianca({ arquivo: arquivoDaConfianca(cfg.pastaDados), agora: Date.now });
// O npm troca a pasta atual pela do projeto; a de quem chamou fica em INIT_CWD.
const pasta = path.resolve(process.env.INIT_CWD ?? process.cwd(), pastas[0]!);
const semProgramas = rodarComConfianca({ rodar, git: cfg.bin.git, confia: async () => false });
const ha = await oQueRodaSozinho({ rodar: semProgramas, git: cfg.bin.git, home: os.homedir() }, pasta);
if (!ha) parar('Esta pasta não existe.');
if (await confianca.confia(ha.pasta)) {
  console.log('Este repositório já é de confiança.');
  process.exit(0);
}

const numaLinha = (texto: string): string => texto.replace(/\s+/g, ' ');
console.log(`Repositório: ${ha.repo}`);
if (ha.itens.length === 0) console.log('Não achei nada nele que rode sozinho. A resposta vale também para o que entrar depois.');
else console.log('O que há nele que roda sozinho, ou muda o que roda:');
for (const i of ha.itens) console.log(`  ${numaLinha(i.origem)} · ${numaLinha(i.nome)}: ${numaLinha(i.detalhe)}`);
if (ha.mais) console.log(`  … e mais ${ha.mais}`);

if (!sim) {
  if (!process.stdin.isTTY) parar('Sem um terminal para perguntar. Se você confia, repita com --sim.');
  const leitor = readline.createInterface({ input: process.stdin, output: process.stdout });
  const resposta = (await leitor.question('Você confia nesta pasta? [s/N] ')).trim().toLowerCase();
  leitor.close();
  if (resposta !== 's' && resposta !== 'sim') parar('Nada foi gravado.');
}

const r = await pedirAoQuadro(cfg, '/api/confianca', { corpo: { pasta: ha.pasta, versao: ha.versao } });
if (r && r.status !== 200) parar(`O Quadro recusou o pedido (resposta ${r.status}).`);
if (r && r.dados?.ok !== true) parar('Nada foi gravado: a pasta mudou enquanto você lia. Rode de novo.');
if (r?.dados?.simulado === true) parar('O Quadro está em simular: nada foi gravado.');
if (!r) await confianca.confiar(ha.pasta);
console.log('Pronto: este repositório é de confiança neste Quadro. Para voltar atrás: Máquinas, na tela do Quadro.');
