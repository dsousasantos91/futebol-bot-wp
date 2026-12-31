import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Caixa } from '../dominio/caixa.js';
import { deIso, paraIso } from '../dominio/datas.js';
import type { DadosListas } from '../dominio/listas.js';
import type { Admin, NovoPagamento, Parametro, Repositorio } from '../portas.js';

const TEMPO_LIMITE_MS = 15_000;

const vagas = z.array(
  z.object({ lista: z.enum(['goleiros', 'principal', 'espera']), posicao: z.number(), jogador: z.string() }),
);
const admins = z.array(z.object({ nome: z.string(), contato: z.string(), fixo: z.boolean() }));
const parametros = z.array(z.object({ chave: z.string(), valor: z.string() }));
const valor = z.coerce.number();
const resumo = z.object({
  data: z.string(),
  pix: valor,
  cartao: valor,
  dinheiro: valor,
  total_recebido: valor,
  total_pendente: valor,
  pagos: z.array(z.string()),
  pendentes: z.array(z.string()),
  taxa_campo: valor,
  caixa_dia: valor,
  fundo_caixa: valor,
});

export function conectarSupabase(url: string, chaveSecreta: string) {
  return createClient(url, chaveSecreta, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (entrada, opcoes) => fetch(entrada, { ...opcoes, signal: AbortSignal.timeout(TEMPO_LIMITE_MS) }),
    },
  });
}

type Cliente = ReturnType<typeof conectarSupabase>;

export class RepositorioSupabase implements Repositorio {
  constructor(private readonly banco: Pick<Cliente, 'from' | 'rpc'>) {}

  async carregarListas(): Promise<DadosListas> {
    const linhas = vagas.parse(
      conferir('ler as listas', await this.banco.from('vagas').select('lista, posicao, jogador').order('posicao')),
    );
    const dados: DadosListas = { goleiros: [], principal: [], espera: [] };
    for (const { lista, posicao, jogador } of linhas) {
      if (lista === 'espera') dados.espera.push(jogador);
      else dados[lista][posicao - 1] = jogador;
    }
    // Vagas sem linha no banco são vagas livres.
    return { ...dados, goleiros: preencher(dados.goleiros), principal: preencher(dados.principal) };
  }

  async salvarListas(dados: DadosListas): Promise<void> {
    const p_vagas = (['goleiros', 'principal', 'espera'] as const).flatMap((lista) =>
      dados[lista].flatMap((jogador, i) => (jogador ? [{ lista, posicao: i + 1, jogador }] : [])),
    );
    conferir('salvar as listas', await this.banco.rpc('salvar_listas', { p_vagas }));
  }

  async buscarAdmins(): Promise<Admin[]> {
    return admins.parse(
      conferir(
        'ler os administradores',
        await this.banco.from('administradores').select('nome, contato, fixo').order('id'),
      ),
    );
  }

  async buscarParametros(): Promise<Record<string, string>> {
    const linhas = parametros.parse(
      conferir('ler os parâmetros', await this.banco.from('parametros').select('chave, valor').order('chave')),
    );
    return Object.fromEntries(linhas.map(({ chave, valor }) => [chave, valor]));
  }

  async criarParametros(novos: Parametro[]): Promise<void> {
    conferir(
      'criar os parâmetros',
      await this.banco.from('parametros').upsert(novos, { onConflict: 'chave', ignoreDuplicates: true }),
    );
  }

  async salvarParametros(valores: Record<string, string>): Promise<void> {
    const linhas = Object.entries(valores).map(([chave, valor]) => ({ chave, valor }));
    conferir('salvar os parâmetros', await this.banco.from('parametros').upsert(linhas, { onConflict: 'chave' }));
  }

  async buscarCaixa(data: string): Promise<Caixa | null> {
    const linha = conferir(
      'ler o caixa',
      await this.banco.from('resumo_caixa').select('*').eq('data', paraIso(data)).maybeSingle(),
    );
    if (!linha) return null;
    const r = resumo.parse(linha);
    return {
      data: deIso(r.data),
      pix: r.pix,
      cartao: r.cartao,
      dinheiro: r.dinheiro,
      totalRecebido: r.total_recebido,
      totalPendente: r.total_pendente,
      pagos: r.pagos,
      pendentes: r.pendentes,
      taxaCampo: r.taxa_campo,
      caixaDia: r.caixa_dia,
      fundoCaixa: r.fundo_caixa,
    };
  }

  async registrarPagamento(p: NovoPagamento): Promise<boolean> {
    return z.boolean().parse(
      conferir(
        'registrar o pagamento',
        await this.banco.rpc('registrar_pagamento', {
          p_data: paraIso(p.data),
          p_jogador: p.jogador,
          p_forma: p.forma,
          p_jogadores: p.jogadores,
          p_valor: p.valor,
          p_taxa_campo: p.taxaCampo,
        }),
      ),
    );
  }
}

/** O cliente do Supabase devolve o erro em vez de lançar; ignorá-lo esconderia falhas. */
function conferir(acao: string, { data, error }: { data: unknown; error: { message: string; code?: string } | null }): unknown {
  if (error) {
    // Tabela ou função que o banco ainda não tem.
    const desatualizado = ['PGRST202', 'PGRST205', '42P01'].includes(error.code ?? '');
    const dica = desatualizado ? '. Execute supabase/schema.sql no SQL Editor do Supabase' : '';
    throw new Error(`Supabase: falha ao ${acao}: ${error.message}${dica}`, { cause: error });
  }
  return data;
}

function preencher(lista: (string | null)[]): (string | null)[] {
  return Array.from(lista, (jogador) => jogador ?? null);
}
