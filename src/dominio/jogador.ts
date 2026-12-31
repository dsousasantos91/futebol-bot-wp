/**
 * No banco cada jogador é um texto: "Nome (5561999998888)" para quem entrou
 * pelo WhatsApp, ou só "Nome" para quem um administrador adicionou.
 * O número é a identidade; o nome pode mudar (ex.: nova etiqueta no grupo).
 */
export type Jogador = string;

export interface Pessoa {
  /** Telefone primeiro, quando conhecido; depois o LID (ID anônimo dos grupos). */
  ids: string[];
  nome: string;
}

const COM_ID = /^(.*?)\s*\((\d{6,})\)$/;

export function idDoJogador(jogador: Jogador): string | undefined {
  return COM_ID.exec(jogador.trim())?.[2];
}

/** Nome para mostrar no grupo, sem expor o telefone. */
export function nomeDoJogador(jogador: Jogador): string {
  return COM_ID.exec(jogador.trim())?.[1] || jogador.trim();
}

/** Vírgula separa nomes no /addlista e parênteses delimitam o número. */
export function limparNome(nome: string): string {
  return nome
    .replace(/[,()\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
    .trim();
}

export function criarJogador(pessoa: Pessoa): Jogador {
  const id = pessoa.ids[0] ?? '';
  return `${limparNome(pessoa.nome) || `@${id}`} (${id})`;
}

/** Celulares brasileiros podem aparecer com ou sem o nono dígito. */
export function chaveId(id: string): string {
  const digitos = id.replace(/\D/g, '');
  return /^55\d{2}9\d{8}$/.test(digitos) ? digitos.slice(0, 4) + digitos.slice(5) : digitos;
}

export function temId(ids: string[], id: string | undefined): boolean {
  if (!id) return false;
  const chave = chaveId(id);
  return chave !== '' && ids.some((outro) => chaveId(outro) === chave);
}

export function mesmoJogador(a: Jogador, b: Jogador): boolean {
  const idA = idDoJogador(a);
  const idB = idDoJogador(b);
  if (idA && idB) return chaveId(idA) === chaveId(idB);
  if (idA || idB) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
