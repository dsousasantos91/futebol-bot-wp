import type { Caixa, FormaPagamento } from './dominio/caixa.js';
import type { Jogador } from './dominio/jogador.js';
import type { DadosListas } from './dominio/listas.js';

export interface Admin {
  nome: string;
  fixo: boolean;
  contato: string;
}

export interface Parametro {
  chave: string;
  valor: string;
  descricao: string;
}

export interface NovoPagamento {
  /** dd/mm/aaaa */
  data: string;
  jogador: Jogador;
  forma: FormaPagamento;
  /** Quem deve pagar, usado só se a pelada ainda não tem caixa. Vazio = não criar. */
  jogadores: Jogador[];
  valor: number;
  taxaCampo: number;
}

/** Onde as listas e o caixa ficam guardados. */
export interface Repositorio {
  carregarListas(): Promise<DadosListas>;
  salvarListas(dados: DadosListas): Promise<void>;
  buscarAdmins(): Promise<Admin[]>;
  buscarParametros(): Promise<Record<string, string>>;
  /** Não altera os que já existem. */
  criarParametros(parametros: Parametro[]): Promise<void>;
  salvarParametros(valores: Record<string, string>): Promise<void>;
  buscarCaixa(data: string): Promise<Caixa | null>;
  /** Retorna false se o jogador não está pendente. */
  registrarPagamento(pagamento: NovoPagamento): Promise<boolean>;
}

export interface Mensagem {
  chat: 'pelada' | 'admins' | 'privado';
  /** IDs do autor: telefone primeiro, quando conhecido. */
  ids: string[];
  /** Nome do perfil do WhatsApp. */
  nomePerfil?: string;
  texto: string;
  responder(texto: string): Promise<void>;
}

export interface Etiqueta {
  ids: string[];
  /** Vazio quando a pessoa removeu a etiqueta. */
  nome: string;
  /** Segundos desde 1970. */
  quando: number;
}
