import { config as carregarEnv } from 'dotenv';
import { z } from 'zod';

/** Só o que é secreto ou da máquina. O resto fica na tabela parametros (veja parametros.ts). */
const esquema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_SECRET_KEY: z
    .string()
    .min(1)
    .refine((chave) => !chave.startsWith('sb_publishable_'), 'use a chave secreta (sb_secret_...), não a publicável'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().default(3000),
  PASTA_DADOS: z.string().default('dados'),
  LOG_LEVEL: z.string().default('info'),
});

export type Config = z.infer<typeof esquema>;

export function lerConfig(): Config {
  carregarEnv({ quiet: true });
  const resultado = esquema.safeParse(process.env);
  if (!resultado.success) {
    throw new Error(`Configuração inválida no .env:\n${z.prettifyError(resultado.error)}`);
  }
  return resultado.data;
}
