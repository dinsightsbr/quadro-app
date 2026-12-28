// "Clonar lá": o clone de um repositório que falta nesta máquina, para ela poder receber um assunto que vem de outra. O
// pedido chega do quadro daqui ou da máquina que passa o assunto, pelo repasse (`/api/m/<máquina>/cadastro/*`), com o
// token do par. Do pedido só vem a chave `dono/nome`; a pasta é sempre a dos clones desta máquina. Em simulação, nada
// roda: o clone só é descrito.

import type { ConsultaDoClone, ResultadoDoCloneUm } from '../../compartilhado/cadastro.ts';
import type { Registrar } from '../acoes/registro.ts';
import type { Rodar } from '../exec.ts';
import { clonarUm, estadoDoRepositorio, lugarDoClone, pastaDe } from './repositorios.ts';

export type DepsCadastro = {
  rodar: Rodar;
  simular: boolean;
  maquina: string;
  home: string;
  bin: { git: string; gh: string };
  registrar: Registrar;
  /** O clone novo, para a máquina passar a conhecê-lo como repositório. */
  aoClonar?: (pasta: string) => void | Promise<void>;
};

export type ServicoCadastro = ReturnType<typeof criarCadastro>;

export class ErroDoCadastro extends Error {
  readonly status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}

export function criarCadastro(d: DepsCadastro) {
  let clonando = false;
  const deps = { rodar: d.rodar, git: d.bin.git, home: d.home };

  return {
    /** O que esta máquina diz do repositório `chave`: o nome serve? Já está clonado? Só lê. */
    async consultarClone(chave: string): Promise<ConsultaDoClone> {
      const base = { maquina: d.maquina, simular: d.simular };
      const e = lugarDoClone(chave);
      if (!e) return { ...base, repo: chave.trim(), item: null };
      return { ...base, repo: e.repo, item: await estadoDoRepositorio(deps, e) };
    },
    /** Clona nesta máquina o repositório `chave`. `por`: quem pediu (o quadro daqui ou outra máquina, pelo par). */
    async clonarUm(chave: string, por: string): Promise<ResultadoDoCloneUm> {
      const e = lugarDoClone(chave);
      if (!e) {
        await d.registrar({ acao: 'clonar-um', alvo: chave.trim().slice(0, 201), resultado: 'recusado', simulado: d.simular, detalhe: { maquina: d.maquina, por, motivo: 'nome inválido' } });
        throw new ErroDoCadastro(400, 'O repositório precisa ser dono/nome, do GitHub.');
      }
      if (clonando) return { ok: false, simulado: d.simular, mensagem: `Já há um clone rodando em ${d.maquina}. Espere terminar e tente de novo.`, passos: [], item: null };
      clonando = true;
      try {
        const r = await clonarUm({ ...deps, gh: d.bin.gh, simular: d.simular }, e);
        if (!r.simulado && r.item?.estado === 'clonado') await d.aoClonar?.(pastaDe(d.home, e.caminho));
        await d.registrar({ acao: 'clonar-um', alvo: e.repo, resultado: r.simulado ? 'simulado' : r.ok ? 'feito' : 'falhou', simulado: r.simulado, detalhe: { maquina: d.maquina, caminho: e.caminho, por, estado: r.item?.estado ?? null } });
        return r;
      } finally {
        clonando = false;
      }
    },
  };
}
