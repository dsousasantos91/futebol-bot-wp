import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';

const esquema = z.object({
  // Hoje ficam na tabela parametros. São lidos daqui só para preenchê-la na primeira vez.
  listaAberta: z.boolean().optional(),
  dataPelada: z.string().optional(),
  /** Chave: ID do participante (telefone ou LID). */
  etiquetas: z.record(z.string(), z.object({ nome: z.string(), quando: z.number() })).default({}),
});

export type DadosEstado = z.infer<typeof esquema>;

export interface Estado {
  readonly dados: DadosEstado;
  atualizar(mudanca: Partial<DadosEstado>): void;
}

/** Guarda em disco as etiquetas conhecidas, que o WhatsApp só envia uma vez. */
export class EstadoEmArquivo implements Estado {
  dados: DadosEstado;

  constructor(
    private readonly arquivo: string,
  ) {
    this.dados = this.ler() ?? { etiquetas: {} };
  }

  atualizar(mudanca: Partial<DadosEstado>): void {
    this.dados = { ...this.dados, ...mudanca };
    mkdirSync(dirname(this.arquivo), { recursive: true });
    // Grava ao lado e renomeia: uma queda no meio não corrompe o arquivo atual.
    const temporario = `${this.arquivo}.tmp`;
    writeFileSync(temporario, JSON.stringify(this.dados, null, 2));
    renameSync(temporario, this.arquivo);
  }

  private ler(): DadosEstado | null {
    try {
      return esquema.parse(JSON.parse(readFileSync(this.arquivo, 'utf8')));
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw new Error(`Não foi possível ler ${this.arquivo}. Corrija ou apague o arquivo.`, { cause: erro });
    }
  }
}
