// O clone de um repositório na máquina para onde um assunto vai passar. O de uma pareada vai pelo repasse
// (`/api/m/<máquina>/cadastro/…`): quem confere e clona é o servidor de lá. Do pedido só vai a chave
// `dono/nome`; a pasta é a dos clones de lá.

import type { ConsultaDoClone, ResultadoDoCloneUm } from '../../../compartilhado/cadastro.ts';
import { pedirJson } from '../comum/pedirJson.ts';
import { LOCAL } from '../quadro/juntar.ts';

const naMaquina = (maquina: string, resto: string) => (maquina === LOCAL ? `/api${resto}` : `/api/m/${encodeURIComponent(maquina)}${resto}`);

export const apiClone = {
  consultar: (maquina: string, repo: string) => pedirJson<ConsultaDoClone>(naMaquina(maquina, `/cadastro/clone?repo=${encodeURIComponent(repo)}`)),
  clonar: (maquina: string, repo: string) => pedirJson<ResultadoDoCloneUm>(naMaquina(maquina, '/cadastro/clonar-um'), { repo }),
};
