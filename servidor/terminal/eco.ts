// O programa inofensivo do terminal simulado (QUADRO_SIMULAR=1 e `npm run demo`): no lugar do `claude`, o terminal do
// cartão roda isto. Ele só repete o que se digita e diz o tamanho da janela. Não executa nada do que recebe, não lê nem
// grava arquivo e não fala com a rede. Sai com "sair", Ctrl+D ou Ctrl+C duas vezes.

const saida = process.stdout;
const tamanho = () => `${saida.columns ?? 0} x ${saida.rows ?? 0}`;
const escrever = (texto: string) => void saida.write(texto);
const PEDIDO = '> ';
let linha = '';
let ultimoCtrlC = 0;

function sair(): never {
  escrever('\r\nFim do terminal simulado.\r\n');
  process.exit(0);
}

// O título em cor RGB de 24 bits, como o `claude` pinta: o renderizador do xterm põe essa cor num `style` da célula, o
// que a Content-Security-Policy da página tem de aceitar.
escrever(`\u001b[38;2;125;211;252mTerminal simulado do Quadro.\u001b[0m Nada do que você digita é executado: ele só repete.\r\nTamanho: ${tamanho()}. Para sair: "sair", Ctrl+D ou Ctrl+C duas vezes.\r\n${PEDIDO}`);
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.resume();
saida.on('resize', () => escrever(`\r\n[tamanho ${tamanho()}]\r\n${PEDIDO}${linha}`));
process.stdin.on('end', sair);
process.stdin.on('data', (dados: Buffer) => {
  // Sequências de controle (setas, respostas do terminal) não têm o que repetir.
  // eslint-disable-next-line no-control-regex
  const texto = dados.toString('utf8').replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b[O()][A-Za-z0-9]|\u001b./g, '');
  for (const letra of texto) {
    if (letra === '\u0003') {
      if (Date.now() - ultimoCtrlC < 2000) sair();
      ultimoCtrlC = Date.now();
      linha = '';
      escrever(`\r\n(Ctrl+C de novo para sair)\r\n${PEDIDO}`);
    } else if (letra === '\u0004') {
      if (!linha) sair();
    } else if (letra === '\r' || letra === '\n') {
      if (linha.trim() === 'sair') sair();
      escrever(`\r\neco: ${linha}\r\n${PEDIDO}`);
      linha = '';
    } else if (letra === '\u0015') {
      // Ctrl+U limpa a linha, como no shell: é o que o Quadro manda antes de escrever outro comando no mesmo terminal.
      escrever('\b \b'.repeat([...linha].length));
      linha = '';
    } else if (letra === '\u007f' || letra === '\b') {
      if (linha) {
        linha = [...linha].slice(0, -1).join('');
        escrever('\b \b');
      }
    } else if (letra >= ' ') {
      linha += letra;
      escrever(letra);
    }
  }
});
