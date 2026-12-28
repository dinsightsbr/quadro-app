// `npm start`: confere a versão do Node antes de carregar o servidor (o Node antigo não lê TypeScript, e o erro dele não
// diz o que fazer).

const MINIMA = 24;
const versao = Number(process.versions.node.split('.')[0]);
if (versao < MINIMA) {
  console.error(`O Quadro precisa do Node ${MINIMA} ou mais novo; este é o ${process.versions.node}. Instale em https://nodejs.org e tente de novo.`);
  process.exit(1);
}
await import('../servidor/main.ts');
