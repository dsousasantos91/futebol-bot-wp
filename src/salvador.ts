import { setTimeout as esperar } from 'node:timers/promises';
import type { Logger } from 'pino';
import type { DadosListas } from './dominio/listas.js';

/**
 * Salva as listas em segundo plano, uma escrita por vez. Se chegarem várias
 * mudanças durante uma escrita, só a mais recente é enviada em seguida.
 */
export class Salvador {
  private pendente: DadosListas | null = null;
  private execucao: Promise<void> | null = null;

  constructor(
    private readonly salvar: (dados: DadosListas) => Promise<void>,
    private readonly log: Logger,
    private readonly intervaloMs = 2_000,
  ) {}

  agendar(dados: DadosListas): void {
    this.pendente = dados;
    this.execucao ??= this.executar().finally(() => {
      this.execucao = null;
    });
  }

  async concluir(): Promise<void> {
    await this.execucao;
  }

  private async executar(): Promise<void> {
    let falhas = 0;
    while (this.pendente) {
      const dados = this.pendente;
      this.pendente = null;
      try {
        await this.salvar(dados);
        falhas = 0;
      } catch (erro) {
        this.pendente ??= dados;
        falhas++;
        this.log.error({ err: erro, falhas }, 'Falha ao salvar listas no banco; vou tentar de novo');
        await esperar(Math.min(this.intervaloMs * 2 ** (falhas - 1), 60_000));
      }
    }
  }
}
