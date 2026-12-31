import { pino } from 'pino';
import { beforeEach, describe, expect, it } from 'vitest';
import { Bot } from '../src/bot.js';
import type { Caixa } from '../src/dominio/caixa.js';
import { Listas, type DadosListas } from '../src/dominio/listas.js';
import type { DadosEstado } from '../src/estado.js';
import type { Mensagem, NovoPagamento } from '../src/portas.js';

const ADM = '5561900000001';
const ANA = '5561900000002';
const BIA = '5561900000003';

const PADRAO = {
  grupo: 'Pelada', horario: '21:40', dia_pelada: 4, fuso: 'America/Sao_Paulo', taxa_participante: 20, taxa_campo: 150,
  lista_aberta: true, data_pelada: '24/12/2026',
};
let parametros: typeof PADRAO;
let agora: Date;
let listas: Listas;
let caixas: Map<string, Caixa>;
let pagos: NovoPagamento[];
let salvos: DadosListas[];
let anuncios: string[];
let dados: DadosEstado;
let bot: Bot;

beforeEach(() => {
  parametros = PADRAO;
  agora = new Date('2026-12-28T15:00:00Z');
  listas = new Listas();
  caixas = new Map();
  pagos = [];
  salvos = [];
  anuncios = [];
  dados = { etiquetas: {} };
  bot = new Bot({
    parametros: () => parametros,
    definirParametros: async (m) => { parametros = { ...parametros, ...m }; },
    listas,
    admins: [{ nome: 'Chefe', fixo: true, contato: ADM }],
    // O comportamento real do banco é testado em supabase.test.ts.
    repositorio: {
      buscarCaixa: async (data) => caixas.get(data) ?? null,
      registrarPagamento: async (p) => {
        const c = caixas.get(p.data) ?? novoCaixa(p);
        const i = c.pendentes.indexOf(p.jogador);
        if (i === -1) return false;
        c.pagos.push(...c.pendentes.splice(i, 1));
        c[p.forma] += p.valor;
        caixas.set(p.data, c);
        pagos.push(p);
        return true;
      },
    },
    salvador: { agendar: (d) => void salvos.push(d) },
    estado: {
      get dados() { return dados; },
      atualizar: (m) => { dados = { ...dados, ...m }; },
    },
    anunciar: async (t) => void anuncios.push(t),
    log: pino({ level: 'silent' }),
    agora: () => agora,
  });
});

function novoCaixa({ data, jogadores, taxaCampo }: NovoPagamento): Caixa {
  return {
    data, taxaCampo, pendentes: [...jogadores], pagos: [], pix: 0, cartao: 0, dinheiro: 0,
    totalRecebido: 0, totalPendente: 0, caixaDia: 0, fundoCaixa: 0,
  };
}

async function enviar(texto: string, id = ANA, extra: Partial<Mensagem> = {}): Promise<string | undefined> {
  let resposta: string | undefined;
  await bot.receber({
    chat: 'pelada', ids: [id], nomePerfil: `Perfil ${id.at(-1)}`, texto,
    responder: async (t) => { resposta = t; }, ...extra,
  });
  return resposta;
}

describe('inscrição', () => {
  it('adiciona, avisa duplicado e remove', async () => {
    const lista = await enviar('/ADD');
    expect(lista).toContain('1 - Perfil 2');
    expect(lista).not.toContain(ANA);
    expect(await enviar('/add')).toContain('já está registrado');
    expect(await enviar('/rm')).not.toContain('Perfil 2');
    expect(await enviar('/rm')).toContain('Você não está');
  });
  it('fechar a lista realmente bloqueia o /add, e abrir atualiza a data', async () => {
    await bot.fecharLista();
    expect(await enviar('/add')).toContain('Lista fechada');
    await bot.abrirLista();
    expect(anuncios.at(-2)).toContain('Quinta 31/12/2026 21:40');
    expect(anuncios.at(-2)).toContain('1 - Chefe');
    expect(await enviar('/add')).toContain('2 - Perfil 2');
  });
  it('ignora conversa, privado de não administradores e nega comandos de admin', async () => {
    expect(await enviar('bom dia')).toBeUndefined();
    expect(await enviar('/add', ANA, { chat: 'privado' })).toBeUndefined();
    expect(await enviar('/limpar')).toContain('Apenas administradores');
    expect(await enviar('/add fulano')).toContain('Comando não permitido');
  });
  it('/addlista aceita vários nomes e aponta repetidos', async () => {
    const r = await enviar('/addlista Zé da Silva, Caio,,Caio', ADM);
    expect(r).toContain('"Caio" já está');
    expect(r).toContain('1 - Zé da Silva\n2 - Caio\n3 -');
  });
  it('/reiniciar mantém os administradores fixos', async () => {
    await enviar('/add');
    expect(await enviar('/reiniciar', ADM)).toContain('1 - Chefe\n2 -\n');
    expect(listas.dados().principal[0]).toBe(`Chefe (${ADM})`);
  });
});

it('reconhece administrador cadastrado com o bot no ar', async () => {
  expect(await enviar('/limpar', BIA)).toContain('Apenas administradores');
  bot.definirAdmins([{ nome: 'Bia', fixo: false, contato: BIA }]);
  expect(await enviar('/limpar', BIA)).toContain('sucesso');
});

it('usa parâmetros alterados com o bot no ar', async () => {
  parametros = { ...PADRAO, horario: '20:00', dia_pelada: 3, taxa_participante: 25 };
  await bot.abrirLista();
  expect(anuncios[0]).toContain('Quarta 30/12/2026 20:00');
  await enviar('/pg 1', ADM);
  await enviar('1', ADM);
  expect(pagos[0]).toMatchObject({ valor: 25, data: '30/12/2026' });
});

describe('etiquetas de membro', () => {
  it('usa a etiqueta no lugar do perfil e renomeia quem já está na lista', async () => {
    await enviar('/add');
    await bot.atualizarEtiqueta({ ids: [ANA, '123456789012345'], nome: 'Ana Souza', quando: 100 });
    expect(listas.dados().principal[0]).toBe(`Ana Souza (${ANA})`);
    await enviar('/rm');
    expect(await enviar('/add')).toContain('1 - Ana Souza');
    expect(await enviar('/usuario')).toContain('etiqueta do grupo');
  });
  it('não troca uma etiqueta nova por uma antiga do histórico, e volta ao perfil se removida', async () => {
    await bot.atualizarEtiqueta({ ids: [ANA], nome: 'Nova', quando: 200 });
    await bot.atualizarEtiqueta({ ids: [ANA], nome: 'Velha', quando: 100 });
    expect(await enviar('/usuario')).toContain('Nova');
    await bot.atualizarEtiqueta({ ids: [ANA], nome: '', quando: 300 });
    expect(await enviar('/usuario')).toContain('Perfil 2');
  });
  it('reconhece quem entrou pelo LID quando o telefone aparece depois', async () => {
    await enviar('/add', '123456789012345');
    expect(await enviar('/add', ANA, { ids: [ANA, '123456789012345'] })).toContain('já está');
  });
});

describe('pagamentos', () => {
  beforeEach(() => enviar('/addlista A,B,C', ADM));

  it('só a resposta de quem pediu vale, e conversa não cancela', async () => {
    expect(await enviar('/pg 2', ADM)).toContain('Pagamento de B');
    expect(await enviar('1', BIA)).toBeUndefined();
    expect(await enviar('peraí', ADM)).toBeUndefined();
    expect(await enviar('1', ADM)).toContain('registrado com sucesso: Pix');
    expect(caixas.get('24/12/2026')).toMatchObject({ pix: 20, pendentes: ['A', 'C'], pagos: ['B'] });
    expect(pagos).toEqual([
      { data: '24/12/2026', jogador: 'B', forma: 'pix', jogadores: ['A', 'B', 'C'], valor: 20, taxaCampo: 150 },
    ]);
    // A partir do primeiro pagamento, a posição é a dos pendentes.
    expect(await enviar('/pg 2', ADM)).toContain('Pagamento de C');
  });
  it('não cobra duas vezes se dois admins escolherem o mesmo jogador', async () => {
    await enviar('/pg 1', ADM);
    await enviar('/pg 1', ADM, { chat: 'admins' });
    await enviar('1', ADM);
    expect(await enviar('2', ADM, { chat: 'admins' })).toContain('não está mais pendente');
    expect(pagos).toHaveLength(1);
  });
  it('cancela, expira e recusa posição ou data sem registro', async () => {
    await enviar('/pg 1', ADM);
    expect(await enviar('4', ADM)).toContain('cancelada');
    await enviar('/pg 1', ADM);
    agora = new Date(agora.getTime() + 4 * 60_000);
    expect(await enviar('1', ADM)).toBeUndefined();
    expect(await enviar('/pg 9', ADM)).toContain('Posição inválida');
    expect(await enviar('/pg 1 01/01/2020', ADM)).toContain('Nenhum registro');
    expect(caixas.size).toBe(0);
  });
  it('/caixa só no grupo de administradores', async () => {
    expect(await enviar('/caixa', ADM)).toContain('grupo de administradores');
    await enviar('/pg 1', ADM); await enviar('2', ADM);
    expect(await enviar('/caixa', BIA, { chat: 'admins' })).toContain('*Taxa Campo*: R$ 150,00');
  });
});
