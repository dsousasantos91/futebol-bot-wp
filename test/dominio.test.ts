import { describe, expect, it } from 'vitest';
import { dataValida, deIso, diaDaSemana, paraIso, proximaPelada } from '../src/dominio/datas.js';
import { criarJogador, mesmoJogador, nomeDoJogador, temId } from '../src/dominio/jogador.js';
import { Listas } from '../src/dominio/listas.js';
import { sortearTimes } from '../src/dominio/sorteio.js';

const nomes = (n: number) => Array.from({ length: n }, (_, i) => `J${i + 1}`);

describe('jogador', () => {
  it('limpa caracteres que quebrariam as listas e usa o número sem nome', () => {
    expect(criarJogador({ ids: ['5561999998888'], nome: 'Zé, o (craque)' })).toBe('Zé o craque (5561999998888)');
    expect(nomeDoJogador(criarJogador({ ids: ['5561999998888'], nome: ' ' }))).toBe('@5561999998888');
  });
  it('identifica pelo número, com ou sem nono dígito', () => {
    expect(mesmoJogador('Ana (5561999998888)', 'Aninha (556199998888)')).toBe(true);
    expect(mesmoJogador('Ana (5561999998888)', 'Ana (5561911112222)')).toBe(false);
    expect(temId(['5561999998888'], '')).toBe(false);
  });
});

describe('listas', () => {
  it('reaproveita vaga vazia no meio da lista carregada do banco', () => {
    const listas = new Listas({ principal: ['A', undefined as never, 'C'] });
    expect(listas.adicionar('B')).toBe('principal');
    expect(listas.dados().principal.slice(0, 3)).toEqual(['A', 'B', 'C']);
  });
  it('manda o 16º para a espera e o promove quando abre vaga', () => {
    const listas = new Listas();
    nomes(15).forEach((n) => listas.adicionar(n));
    expect(listas.adicionar('Reserva (5561911112222)')).toBe('espera');
    expect(listas.removerPosicao(4)).toBe('removido');
    expect(listas.dados().principal[3]).toBe('Reserva (5561911112222)');
    expect(listas.dados().espera).toEqual([]);
  });
  it('não perde linhas excedentes', () => {
    expect(new Listas({ principal: nomes(17), espera: ['X'] }).dados().espera).toEqual(['J16', 'J17', 'X']);
  });
  it('remover goleiro não mexe na lista principal, e vice-versa', () => {
    const ids = ['5561999998888'];
    const listas = new Listas();
    listas.adicionar('Ana (5561999998888)');
    expect(listas.removerGoleiro(ids)).toBe('nao-encontrado');
    listas.adicionarGoleiro('Ana (5561999998888)');
    expect(listas.adicionarGoleiro('Ana (5561999998888)')).toBe('duplicado');
    expect(listas.remover(ids)).toBe('removido');
    expect(listas.dados().goleiros[0]).toBe('Ana (5561999998888)');
  });
  it('rejeita posições inválidas', () => {
    const listas = new Listas();
    for (const p of [0, 16, 1.5, NaN]) expect(listas.removerPosicao(p)).toBe('posicao-invalida');
    expect(listas.removerPosicaoGoleiro(3)).toBe('vazia');
  });
});

describe('sorteio e datas', () => {
  it('forma 3 times de 5 sem repetir ninguém', () => {
    const times = sortearTimes(nomes(15))!;
    expect(times.map((t) => t.length)).toEqual([5, 5, 5]);
    expect(new Set(times.flat()).size).toBe(15);
    expect(sortearTimes([...nomes(14), null])).toBeNull();
  });
  it('calcula a próxima quinta no fuso certo', () => {
    expect(proximaPelada(4, 'America/Sao_Paulo', new Date('2026-12-28T15:00:00Z'))).toBe('31/12/2026');
    // 01:00 UTC de sexta ainda é quinta em São Paulo.
    expect(proximaPelada(4, 'America/Sao_Paulo', new Date('2027-01-01T01:00:00Z'))).toBe('31/12/2026');
    expect(diaDaSemana('31/12/2026')).toBe('Quinta');
    expect(diaDaSemana('02/01/2027')).toBe('Sábado');
    expect(dataValida('31/02/2026')).toBe(false);
  });
  it('converte datas para o formato do banco e de volta', () => {
    expect(paraIso('31/12/2026')).toBe('2026-12-31');
    expect(deIso('2026-12-31')).toBe('31/12/2026');
  });
});
