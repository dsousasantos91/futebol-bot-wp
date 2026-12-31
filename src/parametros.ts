import { setTimeout as esperar } from 'node:timers/promises';
import { Cron } from 'croner';
import type { Logger } from 'pino';
import { z } from 'zod';
import { dataValida, proximaPelada } from './dominio/datas.js';
import type { Parametro, Repositorio } from './portas.js';

const decimal = z.string().transform((texto, contexto) => {
  const valor = Number(texto.replace(',', '.'));
  if (texto !== '' && Number.isFinite(valor) && valor >= 0) return valor;
  contexto.addIssue({ code: 'custom', message: 'precisa ser um número, como 20 ou 12,50' });
  return z.NEVER;
});

const booleano = z
  .enum(['true', 'false', '1', '0'], 'use true ou false')
  .transform((texto) => texto === 'true' || texto === '1');

const cron = z.string().refine((expressao) => {
  try {
    return new Cron(expressao, { paused: true }).nextRun() !== null;
  } catch {
    return false;
  }
}, 'não é uma expressão cron válida, como "0 12 * * 1"');

const fuso = z.string().refine((nome) => {
  try {
    return !!new Intl.DateTimeFormat('pt-BR', { timeZone: nome });
  } catch {
    return false;
  }
}, 'não é um fuso válido, como America/Sao_Paulo');

const esquema = z.object({
  grupo: z.string().min(1, 'não pode ficar vazio'),
  grupo_id: z.union([z.literal(''), z.string().endsWith('@g.us')], 'precisa terminar em @g.us ou ficar vazio'),
  grupo_admins_id: z.string().regex(/@(g\.us|c\.us|s\.whatsapp\.net)$/, 'precisa terminar em @g.us'),
  lista_aberta: booleano,
  data_pelada: z.string().refine(dataValida, 'use o formato 31/12/2026'),
  agenda_ativa: booleano,
  abrir: cron,
  fechar: cron,
  fuso,
  dia_pelada: z.string().regex(/^[0-6]$/, 'use de 0 (domingo) a 6 (sábado)').transform(Number),
  horario: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use o formato 21:40'),
  taxa_participante: decimal.refine((valor) => valor > 0, 'precisa ser maior que zero'),
  taxa_campo: decimal,
});

export type Valores = Readonly<z.infer<typeof esquema>>;
type Chave = keyof Valores;

/** `env` é o nome antigo no .env, lido só para preencher a tabela na primeira vez. */
const DEFINICOES: Record<Chave, { env?: string; padrao?: string; descricao: string }> = {
  grupo: { env: 'GRUPO', descricao: 'Nome exato do grupo da pelada' },
  grupo_id: { env: 'GRUPO_ID', padrao: '', descricao: 'Só se houver dois grupos com o mesmo nome. Termina em @g.us' },
  grupo_admins_id: { env: 'FROM_ADMS', descricao: 'ID do grupo de administradores. Termina em @g.us' },
  lista_aberta: {
    env: 'LISTA_ABERTA',
    padrao: 'false',
    descricao: 'true aceita /add e /rm. O bot muda ao abrir e fechar; mudar aqui não avisa o grupo nem limpa a lista',
  },
  data_pelada: { env: 'DATA_PELADA_ATUAL', descricao: 'Data da pelada atual. O bot muda ao abrir a lista' },
  agenda_ativa: { padrao: 'true', descricao: 'false suspende a abertura e o fechamento automáticos' },
  abrir: { env: 'ABRIR', padrao: '0 12 * * 1', descricao: 'Quando abrir a lista (cron): minuto hora dia mês dia-da-semana' },
  fechar: { env: 'FECHAR', padrao: '0 17 * * 4', descricao: 'Quando fechar a lista (cron)' },
  fuso: { env: 'FUSO', padrao: 'America/Sao_Paulo', descricao: 'Fuso horário da agenda e das datas' },
  dia_pelada: { env: 'DIA_PELADA', padrao: '4', descricao: 'Dia da pelada: 0 = domingo ... 6 = sábado. Vale na próxima abertura' },
  horario: { env: 'HORARIO', padrao: '21:40', descricao: 'Horário mostrado na lista' },
  taxa_participante: { env: 'TAXA_PARTICIPANTE', descricao: 'Valor por jogador, em reais. Não altera caixas já abertos' },
  taxa_campo: { env: 'TAXA_CAMPO', descricao: 'Valor do campo, em reais. Não altera caixas já abertos' },
};
const TENTATIVAS = 3;
const CHAVES = Object.keys(DEFINICOES) as Chave[];

/** Parâmetros da tabela `parametros`, relidos com o bot no ar. */
export class Parametros {
  private erroAnterior = '';
  private fila: Promise<unknown> = Promise.resolve();

  private constructor(
    private readonly repositorio: Pick<Repositorio, 'buscarParametros' | 'salvarParametros'>,
    private readonly log: Logger,
    private textos: Record<string, string>,
    private atuais: Valores,
  ) {}

  static async carregar(
    repositorio: Pick<Repositorio, 'buscarParametros' | 'criarParametros' | 'salvarParametros'>,
    log: Logger,
    env: NodeJS.ProcessEnv,
  ): Promise<Parametros> {
    const textos = await repositorio.buscarParametros();
    const novos: Parametro[] = [];
    const semValor: string[] = [];
    for (const chave of CHAVES) {
      if (textos[chave] !== undefined) continue;
      const { env: nomeEnv, padrao, descricao } = DEFINICOES[chave];
      const valor = (nomeEnv && env[nomeEnv]?.trim()) || (chave === 'data_pelada' ? dataInicial(textos, env) : padrao);
      if (valor === undefined) semValor.push(chave);
      else novos.push({ chave, valor, descricao });
    }
    if (semValor.length) throw new Error(`Cadastre na tabela parametros: ${semValor.join(', ')}`);

    for (const { chave, valor } of novos) textos[chave] = valor;
    const resultado = interpretar(textos);
    if (!resultado.success) throw new Error(`Valores inválidos nos parâmetros:\n${z.prettifyError(resultado.error)}`);
    if (novos.length) {
      await repositorio.criarParametros(novos);
      log.info({ chaves: novos.map((p) => p.chave) }, 'Parâmetros criados no Supabase');
    }
    return new Parametros(repositorio, log, textos, resultado.data);
  }

  get valores(): Valores {
    return this.atuais;
  }

  /** Grava uma mudança feita pelo próprio bot. Só passa a valer se o banco aceitar. */
  definir(mudanca: Partial<Pick<Valores, 'lista_aberta' | 'data_pelada'>>): Promise<void> {
    return this.emOrdem(async () => {
      const textos = Object.fromEntries(Object.entries(mudanca).map(([chave, valor]) => [chave, String(valor)]));
      for (let tentativa = 1; ; tentativa++) {
        try {
          await this.repositorio.salvarParametros(textos);
          break;
        } catch (erro) {
          if (tentativa === TENTATIVAS) throw erro;
          await esperar(tentativa * 1_000);
        }
      }
      this.textos = { ...this.textos, ...textos };
      this.atuais = { ...this.atuais, ...mudanca };
    });
  }

  /** Relê a tabela. Com algum valor inválido, mantém todos os anteriores e avisa no log. */
  atualizar(): Promise<boolean> {
    return this.emOrdem(() => this.reler());
  }

  /** Sem isto, uma leitura iniciada antes de uma gravação poderia desfazê-la na memória. */
  private emOrdem<T>(tarefa: () => Promise<T>): Promise<T> {
    const execucao = this.fila.then(tarefa);
    this.fila = execucao.catch(() => {});
    return execucao;
  }

  private async reler(): Promise<boolean> {
    // Uma linha apagada mantém o último valor conhecido.
    const textos = { ...this.textos, ...(await this.repositorio.buscarParametros()) };
    const resultado = interpretar(textos);
    if (!resultado.success) {
      const erro = z.prettifyError(resultado.error);
      if (erro !== this.erroAnterior) this.log.error(`Parâmetros ignorados; valem os anteriores:\n${erro}`);
      this.erroAnterior = erro;
      return false;
    }
    this.erroAnterior = '';
    const alterados = CHAVES.filter((chave) => resultado.data[chave] !== this.atuais[chave]);
    this.textos = textos;
    if (!alterados.length) return false;
    this.atuais = resultado.data;
    this.log.info({ alterados }, 'Parâmetros atualizados');
    return true;
  }
}

function dataInicial(textos: Record<string, string>, env: NodeJS.ProcessEnv): string {
  const zona = textos.fuso ?? env.FUSO ?? DEFINICOES.fuso.padrao!;
  const dia = Number(textos.dia_pelada ?? env.DIA_PELADA ?? DEFINICOES.dia_pelada.padrao);
  return fuso.safeParse(zona).success && Number.isInteger(dia) ? proximaPelada(dia, zona) : '';
}

function interpretar(textos: Record<string, string>) {
  return esquema.safeParse(Object.fromEntries(CHAVES.map((chave) => [chave, textos[chave]?.trim()])));
}
