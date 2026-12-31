import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { RepositorioSupabase } from '../src/infra/supabase.js';

const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
let pg: PGlite;
let repo: RepositorioSupabase;

/** Imita o cliente do Supabase sobre um Postgres embutido, com o papel da chave secreta. */
function cliente() {
  const consultar = async (sql: string, valores: unknown[], extrair: (linhas: any[]) => unknown) => {
    try {
      await pg.exec('set role service_role');
      // row_to_json devolve datas e números como a API faz.
      const { rows } = await pg.query<any>(sql, valores);
      return { data: extrair(rows), error: null };
    } catch (erro) {
      return { data: null, error: { message: (erro as Error).message } };
    } finally {
      await pg.exec('reset role');
    }
  };
  return {
    rpc: (nome: string, args: Record<string, unknown>) =>
      consultar(
        `select to_json(public.${nome}(${Object.keys(args).map((k, i) => `${k} => $${i + 1}`)})) as r`,
        Object.values(args),
        (l) => l[0].r,
      ),
    from: (tabela: string) => ({
      upsert: (linhas: object[], { ignoreDuplicates = false } = {}) =>
        consultar(
          `insert into public.${tabela} (${Object.keys(linhas[0]!)}) select ${Object.keys(linhas[0]!)}
           from jsonb_populate_recordset(null::public.${tabela}, $1)
           on conflict (chave) do ${ignoreDuplicates ? 'nothing' : 'update set valor = excluded.valor'}`,
          [linhas],
          () => null,
        ),
      select: (colunas: string) => ({
        order: (coluna: string) =>
          consultar(`select row_to_json(t) as r from (select ${colunas} from public.${tabela} order by ${coluna}) t`, [], (l) => l.map((x) => x.r)),
        eq: (coluna: string, valor: unknown) => ({
          maybeSingle: () =>
            consultar(`select row_to_json(t) as r from public.${tabela} t where ${coluna} = $1`, [valor], (l) => l[0]?.r ?? null),
        }),
      }),
    }),
  };
}

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec('create role anon; create role authenticated; create role service_role bypassrls;');
  await pg.exec(schema);
  await pg.exec(schema); // pode ser executado de novo
});
beforeEach(async () => {
  await pg.exec('truncate administradores, parametros, vagas, peladas, cobrancas, ajustes_caixa');
  repo = new RepositorioSupabase(cliente() as never);
});

const pagamento = (data: string, jogador: string, forma: 'pix' | 'dinheiro' | 'cartao', jogadores = ['A', 'B', 'C']) =>
  repo.registrarPagamento({ data, jogador, forma, jogadores, valor: 20, taxaCampo: 30 });

it('guarda e recupera as listas com as vagas vazias no lugar', async () => {
  await repo.salvarListas({ goleiros: [null, 'G'], principal: ['A', null, 'C'], espera: ['X', 'Y'] });
  await repo.salvarListas({ goleiros: [null, 'G'], principal: ['A', null, "D'Ávila"], espera: ['Y'] });
  expect(await repo.carregarListas()).toEqual({ goleiros: [null, 'G'], principal: ['A', null, "D'Ávila"], espera: ['Y'] });
});

it('uma gravação com erro não apaga o que já existia', async () => {
  await repo.salvarListas({ goleiros: [], principal: ['A'], espera: [] });
  const { error } = await cliente().rpc('salvar_listas', { p_vagas: [{ lista: 'outra', posicao: 1, jogador: 'B' }] });
  expect(error).not.toBeNull();
  expect((await repo.carregarListas()).principal).toEqual(['A']);
});

it('registra pagamentos, calcula o caixa e não cobra duas vezes', async () => {
  expect(await repo.buscarCaixa('24/12/2026')).toBeNull();
  expect(await pagamento('24/12/2026', 'B', 'pix')).toBe(true);
  expect(await pagamento('24/12/2026', 'B', 'pix')).toBe(false);
  // A lista mudou depois do primeiro pagamento: quem deve continua sendo quem estava nela.
  expect(await pagamento('24/12/2026', 'A', 'dinheiro', ['A', 'Z'])).toBe(true);
  expect(await repo.buscarCaixa('24/12/2026')).toEqual({
    data: '24/12/2026', pix: 20, cartao: 0, dinheiro: 20, totalRecebido: 40, totalPendente: 20,
    pagos: ['B', 'A'], pendentes: ['C'], taxaCampo: 30, caixaDia: 10, fundoCaixa: 10,
  });
});

it('acumula o fundo de caixa, com ajustes e pagamentos atrasados', async () => {
  await pg.exec("insert into ajustes_caixa (data, descricao, valor) values ('2026-12-01', 'Saldo inicial', 500), ('2026-12-28', 'Bola', -100)");
  await pagamento('24/12/2026', 'A', 'pix');
  await pagamento('31/12/2026', 'A', 'cartao');
  expect((await repo.buscarCaixa('24/12/2026'))!.fundoCaixa).toBe(490);
  expect((await repo.buscarCaixa('31/12/2026'))!.fundoCaixa).toBe(380);
  await pagamento('24/12/2026', 'B', 'pix', []);
  expect((await repo.buscarCaixa('31/12/2026'))!.fundoCaixa).toBe(400);
});

it('não cria caixa de data passada', async () => {
  expect(await pagamento('01/01/2020', 'A', 'pix', [])).toBe(false);
  expect(await repo.buscarCaixa('01/01/2020')).toBeNull();
});

it('lê administradores e recusa contato inválido', async () => {
  await pg.exec("insert into administradores (nome, contato, fixo) values ('Chefe', '5561900000001', true)");
  expect(await repo.buscarAdmins()).toEqual([{ nome: 'Chefe', contato: '5561900000001', fixo: true }]);
  await expect(pg.exec("insert into administradores (nome, contato) values ('X', '(61) 9000-0001')")).rejects.toThrow();
});

it('cria parâmetros sem sobrescrever os que já existem', async () => {
  await repo.criarParametros([{ chave: 'horario', valor: '21:40', descricao: 'x' }]);
  await repo.criarParametros([{ chave: 'horario', valor: '10:00', descricao: 'y' }, { chave: 'grupo', valor: 'P', descricao: '' }]);
  expect(await repo.buscarParametros()).toEqual({ horario: '21:40', grupo: 'P' });
  await repo.salvarParametros({ horario: '19:00', lista_aberta: 'true' });
  expect(await repo.buscarParametros()).toEqual({ horario: '19:00', grupo: 'P', lista_aberta: 'true' });
  const { rows } = await pg.query("select descricao from parametros where chave = 'horario'");
  expect(rows).toEqual([{ descricao: 'x' }]);
});

it('nada fica acessível para as chaves públicas', async () => {
  for (const papel of ['anon', 'authenticated']) {
    for (const alvo of ['administradores', 'parametros', 'vagas', 'peladas', 'cobrancas', 'ajustes_caixa', 'resumo_caixa']) {
      await expect(pg.exec(`set role ${papel}; select * from public.${alvo}`)).rejects.toThrow(/permission denied/);
      await pg.exec('reset role');
    }
    await expect(pg.exec(`set role ${papel}; select public.salvar_listas('[]')`)).rejects.toThrow(/permission denied/);
    await pg.exec('reset role');
  }
});
