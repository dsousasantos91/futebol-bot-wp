import type { Caixa, FormaPagamento } from './dominio/caixa.js';
import { diaDaSemana } from './dominio/datas.js';
import { nomeDoJogador, type Jogador } from './dominio/jogador.js';
import type { DadosListas } from './dominio/listas.js';

export const NOMES_PAGAMENTO: Record<FormaPagamento, string> = {
  pix: 'Pix',
  dinheiro: 'Dinheiro',
  cartao: 'Cartão',
};

export const ORIENTACOES = [
  'Utilize os comandos abaixo para adicionar ou remover sua participação:',
  '',
  '- */add* _(Para adicionar na lista principal ou espera)_',
  '- */rm* _(Para remover da lista principal ou espera)_',
  '- */addgol* _(Para adicionar na lista de goleiros)_',
  '- */rmgol* _(Para remover da lista de goleiros)_',
  '',
  '_Dica: coloque seu nome na sua etiqueta de membro do grupo. É ele que aparece na lista._',
].join('\n');

export const LISTA_FECHADA = [
  '⚠️ *ATENÇÃO* ⚠️',
  '',
  'A lista de jogadores está *FECHADA*. Caso desista, entre em contato com um administrador.',
  '',
  '*Lembre-se:* desistências resultam em suspensão na pelada da próxima semana.',
].join('\n');

export function listaAberta(grupo: string): string {
  return `⚠️ *ATENÇÃO* ⚠️\n\nEstá *ABERTA* a inscrição de jogadores da ${grupo}\n\n${ORIENTACOES}`;
}

function numerar(jogadores: readonly (Jogador | null)[]): string[] {
  return jogadores.map((jogador, i) => `${i + 1} - ${jogador ? nomeDoJogador(jogador) : ''}`.trimEnd());
}

function numerarOuNenhum(jogadores: readonly Jogador[]): string[] {
  return jogadores.length ? numerar(jogadores) : ['Nenhum'];
}

export function listas(dados: DadosListas, data: string, horario: string, aberta: boolean): string {
  const linhas = [
    'Lista Pelada',
    `${diaDaSemana(data)} ${data} ${horario}`,
    '',
    '*🥅 Goleiros:*',
    ...numerar(dados.goleiros),
    '',
    '*📋 Jogadores:*',
    ...numerar(dados.principal),
  ];
  if (aberta) {
    const espera = dados.espera.length ? numerar(dados.espera) : ['_A lista de espera está vazia._'];
    linhas.push('', '*⏳ Lista de espera*', ...espera);
  }
  return linhas.join('\n');
}

export function times(sorteados: Jogador[][]): string {
  const blocos = sorteados.map((time, i) =>
    [`*Time ${i + 1}:*`, ...time.map((jogador) => `- ${nomeDoJogador(jogador)}`)].join('\n'),
  );
  return ['*Times Sorteados:*', ...blocos].join('\n\n');
}

export function escolherPagamento(jogador: Jogador, data: string): string {
  return [
    `*Pagamento de ${nomeDoJogador(jogador)}* (${data})`,
    '',
    'Responda com o número da forma de pagamento:',
    '1. Pix',
    '2. Dinheiro',
    '3. Cartão',
    '4. Cancelar',
  ].join('\n');
}

function reais(valor: number): string {
  return `R$ ${valor.toFixed(2).replace('.', ',')}`;
}

export function resumoCaixa(caixa: Caixa, completo: boolean): string {
  const linhas = [
    `*Resumo do Caixa do Dia ${caixa.data}:*`,
    '',
    '💲 *Pagos*:',
    ...numerarOuNenhum(caixa.pagos),
    '',
    `🔄 *Pix*: ${reais(caixa.pix)}`,
    `💳 *Cartão*: ${reais(caixa.cartao)}`,
    `💵 *Dinheiro*: ${reais(caixa.dinheiro)}`,
    '',
    `🪙 *Total Recebido*: ${reais(caixa.totalRecebido)}`,
    '',
    '📋 *Pendentes*:',
    ...numerarOuNenhum(caixa.pendentes),
    '',
    `💸 *Total pendente*: ${reais(caixa.totalPendente)}`,
  ];
  if (completo) {
    linhas.push(
      '',
      `⚽ *Taxa Campo*: ${reais(caixa.taxaCampo)}`,
      `💰 *Caixa do Dia*: ${reais(caixa.caixaDia)}`,
      `🏦 *Fundo de Caixa*: ${reais(caixa.fundoCaixa)}`,
    );
  }
  return linhas.join('\n');
}
