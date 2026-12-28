// `npm run parear`, na máquina nova: pede ao Quadro desta máquina um código de pareamento de uso único e o mostra no
// terminal. Você digita esse código, e o caminho do soquete, no Quadro da outra máquina. Fala com o servidor só pelo
// soquete, com o token local (arquivo 0600 do próprio Quadro).

import { lerConfig } from '../servidor/config.ts';
import { pedirAoQuadro } from './pedirAoQuadro.ts';

const cfg = lerConfig(process.env);
// Sem opções: quem pede um token com menos poder não pode receber, calado, um que vale para tudo.
if (process.argv.length > 2) {
  console.error('Uso: npm run parear');
  process.exit(1);
}
if (!cfg.soquete) {
  console.error('Esta máquina está sem o soquete (QUADRO_SOQUETE=0): o túnel de outra máquina não chega a ela. Tire a variável e reinicie o Quadro.');
  process.exit(1);
}
const resposta = await pedirAoQuadro(cfg, '/api/maquinas/codigo');
if (!resposta) {
  console.error(`O Quadro está parado: ninguém respondeu no soquete ${cfg.soquete}. Suba com: npm start`);
  process.exit(1);
}
const codigo = resposta.dados?.codigo;
if (resposta.status !== 200 || typeof codigo !== 'string' || !/^\d{4}-\d{4}$/.test(codigo)) {
  console.error(`Não consegui o código (resposta ${resposta.status}).`);
  process.exit(1);
}
console.log(`Código de pareamento da máquina ${cfg.maquina}: ${codigo}`);
console.log(`Soquete: ${cfg.soquete}`);
console.log('O token deste código vale para tudo o que o par faz (quadro, terminal, Atualizar).');
console.log('Vale 10 minutos e uma única troca. No Quadro da outra máquina: Máquinas, "Parear outra máquina", com o nome do Host do ~/.ssh/config, o soquete e o código.');
