import { Cron } from 'croner';
import type { Logger } from 'pino';
import type { Valores } from './parametros.js';

/** Abertura e fechamento automáticos, refeitos quando os parâmetros mudam. */
export class Agenda {
  private tarefas: Cron[] = [];
  private assinatura = '';

  constructor(
    private readonly acoes: { abrir(): Promise<void>; fechar(): Promise<void> },
    private readonly log: Logger,
  ) {}

  programar({ agenda_ativa, abrir, fechar, fuso }: Valores): void {
    const assinatura = JSON.stringify([agenda_ativa, abrir, fechar, fuso]);
    if (assinatura === this.assinatura) return;
    this.parar();
    this.assinatura = assinatura;
    if (!agenda_ativa) {
      this.log.warn('Agenda suspensa (agenda_ativa = false). Use /abrir e /fechar');
      return;
    }
    const opcoes = { timezone: fuso, catch: (erro: unknown) => this.log.error({ err: erro }, 'Erro na agenda') };
    this.tarefas = [
      new Cron(abrir, opcoes, () => this.acoes.abrir()),
      new Cron(fechar, opcoes, () => this.acoes.fechar()),
    ];
    const [abre, fecha] = this.proximas();
    this.log.info({ abre, fecha }, 'Agenda configurada');
  }

  proximas(): (Date | null)[] {
    return this.tarefas.map((tarefa) => tarefa.nextRun());
  }

  parar(): void {
    for (const tarefa of this.tarefas) tarefa.stop();
    this.tarefas = [];
    this.assinatura = '';
  }
}
