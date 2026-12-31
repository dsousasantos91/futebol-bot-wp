import { randomInt } from 'node:crypto';
import type { Jogador } from './jogador.js';

export const TIMES = 3;
export const JOGADORES_POR_TIME = 5;

/** Sorteia 3 times de 5. Retorna null se a lista principal não estiver completa. */
export function sortearTimes(
  jogadores: readonly (Jogador | null)[],
  aleatorio: (maximo: number) => number = (maximo) => randomInt(maximo),
): Jogador[][] | null {
  const lista = jogadores.filter((j) => j !== null);
  if (lista.length < TIMES * JOGADORES_POR_TIME) return null;

  // Fisher-Yates: toda ordem tem a mesma chance, ao contrário de sort(() => Math.random() - 0.5).
  for (let i = lista.length - 1; i > 0; i--) {
    const j = aleatorio(i + 1);
    [lista[i], lista[j]] = [lista[j]!, lista[i]!];
  }
  return Array.from({ length: TIMES }, (_, time) => lista.filter((_, i) => i % TIMES === time));
}
