import type { Jogador } from './jogador.js';

export type FormaPagamento = 'pix' | 'dinheiro' | 'cartao';

export interface Caixa {
  data: string;
  pix: number;
  cartao: number;
  dinheiro: number;
  totalRecebido: number;
  totalPendente: number;
  /** Quem já pagou, na ordem dos pagamentos. */
  pagos: Jogador[];
  pendentes: Jogador[];
  taxaCampo: number;
  caixaDia: number;
  fundoCaixa: number;
}
