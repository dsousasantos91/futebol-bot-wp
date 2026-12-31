import { pino } from 'pino';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Agenda } from '../src/agenda.js';
import { Parametros } from '../src/parametros.js';
import type { Parametro } from '../src/portas.js';

const mudo = pino({ level: 'silent' });
const ENV = { GRUPO: 'Pelada', FROM_ADMS: '3@g.us', TAXA_PARTICIPANTE: '20', TAXA_CAMPO: '150', HORARIO: '20:30' };
let tabela: Record<string, string>;
const repo = {
  buscarParametros: async () => ({ ...tabela }),
  salvarParametros: async (v: Record<string, string>) => { Object.assign(tabela, v); },
  criarParametros: async (novos: Parametro[]) => { for (const p of novos) tabela[p.chave] ??= p.valor; },
};
beforeEach(() => { tabela = {}; });
afterEach(() => { vi.useRealTimers(); });

it('na primeira vez leva o .env para a tabela; depois a tabela manda', async () => {
  const p = await Parametros.carregar(repo, mudo, ENV);
  expect(p.valores).toMatchObject({ grupo: 'Pelada', horario: '20:30', taxa_campo: 150, dia_pelada: 4, agenda_ativa: true });
  expect(Object.keys(tabela)).toHaveLength(13);
  tabela.taxa_participante = '12,50';
  const depois = await Parametros.carregar(repo, mudo, { ...ENV, GRUPO: 'Outro' });
  expect(depois.valores).toMatchObject({ grupo: 'Pelada', taxa_participante: 12.5 });
});

it('diz o que falta e não grava nada pela metade', async () => {
  await expect(Parametros.carregar(repo, mudo, {})).rejects.toThrow('grupo, grupo_admins_id, taxa_participante, taxa_campo');
  await expect(Parametros.carregar(repo, mudo, { ...ENV, ABRIR: 'segunda' })).rejects.toThrow('cron');
  expect(tabela).toEqual({});
});

it('aplica mudanças e ignora valores inválidos ou linhas apagadas', async () => {
  const p = await Parametros.carregar(repo, mudo, ENV);
  expect(await p.atualizar()).toBe(false);
  tabela.horario = ' 19:00 ';
  expect(await p.atualizar()).toBe(true);
  for (const [chave, valor] of [['horario', '25:00'], ['taxa_campo', 'abc'], ['fuso', 'Marte'], ['dia_pelada', '7'], ['fechar', '99 * * * *'], ['agenda_ativa', 'talvez']] as const) {
    const antes = tabela[chave]!;
    tabela[chave] = valor;
    expect(await p.atualizar(), chave).toBe(false);
    tabela[chave] = antes;
  }
  delete tabela.horario;
  expect(await p.atualizar()).toBe(false);
  expect(p.valores.horario).toBe('19:00');
});

it('lista_aberta e data_pelada vêm do .env antigo e o bot as atualiza na tabela', async () => {
  const p = await Parametros.carregar(repo, mudo, { ...ENV, LISTA_ABERTA: '1', DATA_PELADA_ATUAL: '31/12/2026' });
  expect(p.valores).toMatchObject({ lista_aberta: true, data_pelada: '31/12/2026' });
  await p.definir({ lista_aberta: false });
  expect(tabela.lista_aberta).toBe('false');
  expect(p.valores.lista_aberta).toBe(false);
  tabela.lista_aberta = 'true';
  expect(await p.atualizar()).toBe(true);
  expect(p.valores.lista_aberta).toBe(true);
});

it('uma releitura em andamento não desfaz a mudança do bot', async () => {
  let liberar = () => {};
  const lento = {
    ...repo,
    buscarParametros: async () => {
      const foto = { ...tabela };
      await new Promise<void>((r) => { liberar = r; });
      return foto;
    },
  };
  const carregando = Parametros.carregar(lento, mudo, { ...ENV, LISTA_ABERTA: '1' });
  liberar();
  const p = await carregando;
  const releitura = p.atualizar();
  await new Promise((r) => setTimeout(r, 5));
  const mudanca = p.definir({ lista_aberta: false });
  liberar();
  await Promise.all([releitura, mudanca]);
  expect(p.valores.lista_aberta).toBe(false);
});

it('se o banco recusar, a mudança não vale', async () => {
  const falha = vi.fn(async () => { throw new Error('fora do ar'); });
  const p = await Parametros.carregar({ ...repo, salvarParametros: falha }, mudo, { ...ENV, LISTA_ABERTA: '1' });
  await expect(p.definir({ lista_aberta: false })).rejects.toThrow('fora do ar');
  expect(falha).toHaveBeenCalledTimes(3);
  expect(p.valores.lista_aberta).toBe(true);
});

it('refaz a agenda sem disparar a antiga, e a suspende', async () => {
  vi.useFakeTimers({ now: new Date('2026-12-28T14:58:30Z') }); // segunda, 11:58:30 em São Paulo
  const { valores } = await Parametros.carregar(repo, mudo, ENV);
  const abrir = vi.fn(async () => {});
  const agenda = new Agenda({ abrir, fechar: async () => {} }, mudo);
  agenda.programar(valores);
  expect(agenda.proximas()[0]).toEqual(new Date('2026-12-28T15:00:00Z'));
  agenda.programar({ ...valores, abrir: '5 12 * * 1' });
  await vi.advanceTimersByTimeAsync(3 * 60_000);
  expect(abrir).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(abrir).toHaveBeenCalledOnce();
  agenda.programar({ ...valores, agenda_ativa: false });
  expect(agenda.proximas()).toEqual([]);
});
