// Regrava `docs/seguranca/rotas.md` a partir da política declarada em `servidor/politicaDeRotas.ts`. O teste
// `servidor/politicaDeRotas.test.ts` falha quando o documento fica para trás.

import fs from 'node:fs/promises';
import path from 'node:path';
import { documentoDaPolitica } from '../servidor/politicaDeRotas.ts';

const arquivo = path.join(import.meta.dirname, '..', 'docs', 'seguranca', 'rotas.md');
await fs.mkdir(path.dirname(arquivo), { recursive: true });
await fs.writeFile(arquivo, documentoDaPolitica());
console.log(`Gravei ${path.relative(process.cwd(), arquivo)}.`);
