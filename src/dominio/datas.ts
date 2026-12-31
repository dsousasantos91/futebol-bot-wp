const DIA_MS = 24 * 60 * 60 * 1000;

function paraData(data: string): Date | null {
  const partes = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(data);
  if (!partes) return null;
  const [dia, mes, ano] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const resultado = new Date(Date.UTC(ano, mes - 1, dia));
  return resultado.getUTCDate() === dia && resultado.getUTCMonth() === mes - 1 ? resultado : null;
}

function formatar(data: Date): string {
  return data.toLocaleDateString('pt-BR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function dataValida(data: string): boolean {
  return paraData(data) !== null;
}

/** "31/12/2026" -> "2026-12-31" */
export function paraIso(data: string): string {
  return data.split('/').reverse().join('-');
}

/** "2026-12-31" -> "31/12/2026" */
export function deIso(data: string): string {
  return data.split('-').reverse().join('/');
}

/** "31/12/2026" -> "Quinta" */
export function diaDaSemana(data: string): string {
  const valor = paraData(data);
  if (!valor) return '';
  const nome = valor.toLocaleDateString('pt-BR', { timeZone: 'UTC', weekday: 'long' }).split('-')[0]!;
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

/** Próxima ocorrência do dia da semana (0 = domingo), contando hoje. */
export function proximaPelada(diaSemana: number, fuso: string, agora = new Date()): string {
  const hoje = paraData(
    agora.toLocaleDateString('pt-BR', { timeZone: fuso, day: '2-digit', month: '2-digit', year: 'numeric' }),
  )!;
  const faltam = (diaSemana - hoje.getUTCDay() + 7) % 7;
  return formatar(new Date(hoje.getTime() + faltam * DIA_MS));
}
