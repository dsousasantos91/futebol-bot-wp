import { criarJogador, idDoJogador, mesmoJogador, temId, type Jogador, type Pessoa } from './jogador.js';

export const VAGAS_GOLEIROS = 3;
export const VAGAS_PRINCIPAL = 15;

type Vaga = Jogador | null;

export interface DadosListas {
  goleiros: Vaga[];
  principal: Vaga[];
  espera: Jogador[];
}

export type ResultadoAdicionar = 'goleiros' | 'principal' | 'espera' | 'duplicado' | 'cheio';
export type ResultadoRemover = 'removido' | 'nao-encontrado' | 'posicao-invalida' | 'vazia';

function normalizar(vagas: readonly (Vaga | undefined)[]): Vaga[] {
  return vagas.map((vaga) => vaga?.trim() || null);
}

function completar(vagas: Vaga[], tamanho: number): Vaga[] {
  return Array.from({ length: tamanho }, (_, i) => vagas[i] ?? null);
}

export class Listas {
  private goleiros: Vaga[];
  private principal: Vaga[];
  private espera: Jogador[];

  constructor(dados: Partial<DadosListas> = {}) {
    const principal = normalizar(dados.principal ?? []);
    this.goleiros = completar(normalizar(dados.goleiros ?? []), VAGAS_GOLEIROS);
    this.principal = completar(principal, VAGAS_PRINCIPAL);
    // Linhas além da 15ª, editadas à mão, vão para a espera em vez de sumir.
    this.espera = [...principal.slice(VAGAS_PRINCIPAL), ...normalizar(dados.espera ?? [])].filter(
      (jogador) => jogador !== null,
    );
  }

  dados(): DadosListas {
    return { goleiros: [...this.goleiros], principal: [...this.principal], espera: [...this.espera] };
  }

  adicionar(jogador: Jogador): ResultadoAdicionar {
    if ([...this.principal, ...this.espera].some((j) => j && mesmoJogador(j, jogador))) return 'duplicado';
    if (ocupar(this.principal, jogador)) return 'principal';
    this.espera.push(jogador);
    return 'espera';
  }

  adicionarGoleiro(jogador: Jogador): ResultadoAdicionar {
    if (this.goleiros.some((j) => j && mesmoJogador(j, jogador))) return 'duplicado';
    return ocupar(this.goleiros, jogador) ? 'goleiros' : 'cheio';
  }

  remover(ids: string[]): ResultadoRemover {
    const indice = this.principal.findIndex((j) => j && temId(ids, idDoJogador(j)));
    if (indice !== -1) {
      this.liberar(indice);
      return 'removido';
    }
    const naEspera = this.espera.findIndex((j) => temId(ids, idDoJogador(j)));
    if (naEspera === -1) return 'nao-encontrado';
    this.espera.splice(naEspera, 1);
    return 'removido';
  }

  removerGoleiro(ids: string[]): ResultadoRemover {
    const indice = this.goleiros.findIndex((j) => j && temId(ids, idDoJogador(j)));
    if (indice === -1) return 'nao-encontrado';
    this.goleiros[indice] = null;
    return 'removido';
  }

  removerPosicao(posicao: number): ResultadoRemover {
    if (!posicaoValida(posicao, VAGAS_PRINCIPAL)) return 'posicao-invalida';
    if (!this.principal[posicao - 1]) return 'vazia';
    this.liberar(posicao - 1);
    return 'removido';
  }

  removerPosicaoGoleiro(posicao: number): ResultadoRemover {
    if (!posicaoValida(posicao, VAGAS_GOLEIROS)) return 'posicao-invalida';
    if (!this.goleiros[posicao - 1]) return 'vazia';
    this.goleiros[posicao - 1] = null;
    return 'removido';
  }

  /** Atualiza o nome de quem já está nas listas. Retorna se algo mudou. */
  renomear(pessoa: Pessoa): boolean {
    const novo = criarJogador(pessoa);
    let mudou = false;
    const trocar = <T extends Vaga>(vaga: T): T | Jogador => {
      if (!vaga || vaga === novo || !temId(pessoa.ids, idDoJogador(vaga))) return vaga;
      mudou = true;
      return novo;
    };
    this.goleiros = this.goleiros.map(trocar);
    this.principal = this.principal.map(trocar);
    this.espera = this.espera.map(trocar);
    return mudou;
  }

  limparEspera(): void {
    this.espera = [];
  }

  reiniciar(fixos: Jogador[] = []): void {
    this.goleiros = completar([], VAGAS_GOLEIROS);
    this.principal = completar(fixos.slice(0, VAGAS_PRINCIPAL), VAGAS_PRINCIPAL);
    this.espera = [];
  }

  /** Abre a vaga e promove o primeiro da espera para ela. */
  private liberar(indice: number): void {
    this.principal[indice] = this.espera.shift() ?? null;
  }
}

function ocupar(vagas: Vaga[], jogador: Jogador): boolean {
  const livre = vagas.indexOf(null);
  if (livre === -1) return false;
  vagas[livre] = jogador;
  return true;
}

function posicaoValida(posicao: number, maximo: number): boolean {
  return Number.isInteger(posicao) && posicao >= 1 && posicao <= maximo;
}
