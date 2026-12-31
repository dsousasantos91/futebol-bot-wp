import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import type { DadosListas } from '../src/dominio/listas.js';
import { EstadoEmArquivo } from '../src/estado.js';
import { Salvador } from '../src/salvador.js';

const mudo = pino({ level: 'silent' });
const vazias: DadosListas = { goleiros: [], principal: [], espera: [] };

describe('persistência', () => {
  it('as etiquetas sobrevivem a um reinício', () => {
    const arquivo = join(mkdtempSync(join(tmpdir(), 'bot-')), 'sub', 'estado.json');
    const etiquetas = { '55619': { nome: 'Ana', quando: 1 } };
    new EstadoEmArquivo(arquivo).atualizar({ etiquetas });
    expect(new EstadoEmArquivo(arquivo).dados).toEqual({ etiquetas });
  });
  it('tenta de novo após falha e junta mudanças seguidas', async () => {
    const salvar = vi.fn(async (_: DadosListas) => {});
    salvar.mockRejectedValueOnce(new Error('fora do ar'));
    const salvador = new Salvador(salvar, mudo, 1);
    for (const espera of [['1'], ['2'], ['3']]) salvador.agendar({ ...vazias, espera });
    await salvador.concluir();
    expect(salvar.mock.calls.map(([d]) => d.espera[0])).toEqual(['1', '3']);
  });
});
