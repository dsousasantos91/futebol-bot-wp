import type { Logger } from 'pino';
import type { FormaPagamento } from './dominio/caixa.js';
import { dataValida, proximaPelada } from './dominio/datas.js';
import { chaveId, criarJogador, idDoJogador, limparNome, nomeDoJogador, temId, type Jogador } from './dominio/jogador.js';
import type { Listas, ResultadoAdicionar, ResultadoRemover } from './dominio/listas.js';
import { sortearTimes } from './dominio/sorteio.js';
import type { Estado } from './estado.js';
import * as msg from './mensagens.js';
import type { Parametros, Valores } from './parametros.js';
import type { Admin, Etiqueta, Mensagem, Repositorio } from './portas.js';
import type { Salvador } from './salvador.js';

interface Dependencias {
  /** Consultado a cada uso: os valores podem mudar com o bot no ar. */
  parametros(): Omit<Valores, 'grupo_id' | 'grupo_admins_id' | 'agenda_ativa' | 'abrir' | 'fechar'>;
  definirParametros: Parametros['definir'];
  listas: Listas;
  admins: Admin[];
  repositorio: Pick<Repositorio, 'buscarCaixa' | 'registrarPagamento'>;
  salvador: Pick<Salvador, 'agendar'>;
  estado: Estado;
  /** Envia uma mensagem no grupo da pelada. */
  anunciar(texto: string): Promise<void>;
  log: Logger;
  agora?: () => Date;
}

interface Contexto {
  mensagem: Mensagem;
  args: string[];
  /** Texto após o comando, sem alterações. */
  resto: string;
}

interface Comando {
  /** quem pode usar; "inscricao" exige lista aberta e nenhum argumento. */
  tipo: 'livre' | 'inscricao' | 'admin' | 'grupo-admins';
  executar(contexto: Contexto): string | Promise<string>;
}

interface PagamentoAguardando {
  jogador: Jogador;
  data: string;
  expiraEm: number;
}

const FORMAS: Record<string, FormaPagamento> = { '1': 'pix', '2': 'dinheiro', '3': 'cartao' };
const ESPERA_PAGAMENTO_MS = 3 * 60 * 1000;

export class Bot {
  private readonly comandos: Map<string, Comando>;
  private readonly aguardando = new Map<string, PagamentoAguardando>();
  private fila: Promise<void> = Promise.resolve();
  private admins: Admin[];

  constructor(private readonly d: Dependencias) {
    this.admins = d.admins;
    this.comandos = new Map<string, Comando>([
      ['/ver', { tipo: 'livre', executar: () => this.verListas() }],
      ['/usuario', { tipo: 'livre', executar: ({ mensagem }) => this.usuario(mensagem) }],
      ['/add', { tipo: 'inscricao', executar: ({ mensagem }) => this.inscrever(mensagem, false) }],
      ['/addgol', { tipo: 'inscricao', executar: ({ mensagem }) => this.inscrever(mensagem, true) }],
      ['/rm', { tipo: 'inscricao', executar: ({ mensagem }) => this.sair(mensagem, false) }],
      ['/rmgol', { tipo: 'inscricao', executar: ({ mensagem }) => this.sair(mensagem, true) }],
      ['/addlista', { tipo: 'admin', executar: ({ resto }) => this.adicionarVarios(resto, false) }],
      ['/addlistag', { tipo: 'admin', executar: ({ resto }) => this.adicionarVarios(resto, true) }],
      ['/rmp', { tipo: 'admin', executar: ({ args }) => this.removerPosicao(args[0], false) }],
      ['/rmpgol', { tipo: 'admin', executar: ({ args }) => this.removerPosicao(args[0], true) }],
      ['/limpar', { tipo: 'admin', executar: () => this.limpar() }],
      ['/reiniciar', { tipo: 'admin', executar: () => this.reiniciar() }],
      ['/sortear', { tipo: 'admin', executar: () => this.sortear() }],
      ['/abrir', { tipo: 'admin', executar: () => this.abrir() }],
      ['/fechar', { tipo: 'admin', executar: () => this.fechar() }],
      ['/pg', { tipo: 'admin', executar: ({ mensagem, args }) => this.iniciarPagamento(mensagem, args) }],
      ['/caixa', { tipo: 'grupo-admins', executar: ({ args }) => this.caixa(args[0], true) }],
    ]);
  }

  /** Processa uma mensagem por vez, na ordem de chegada. */
  receber(mensagem: Mensagem): Promise<void> {
    return this.enfileirar(async () => {
      try {
        const resposta = await this.responderA(mensagem);
        if (resposta) await mensagem.responder(resposta);
      } catch (erro) {
        this.d.log.error({ err: erro, texto: mensagem.texto }, 'Erro ao processar mensagem');
        await mensagem.responder('Não consegui concluir agora. Confira com /ver ou /caixa e tente de novo.');
      }
    });
  }

  abrirLista(): Promise<void> {
    return this.enfileirar(async () => {
      await this.abrir();
    });
  }

  fecharLista(): Promise<void> {
    return this.enfileirar(async () => {
      await this.fechar();
    });
  }

  definirAdmins(admins: Admin[]): void {
    this.admins = admins;
  }

  atualizarEtiqueta(etiqueta: Etiqueta): Promise<void> {
    return this.enfileirar(async () => {
      const etiquetas = { ...this.d.estado.dados.etiquetas };
      const chaves = etiqueta.ids.map(chaveId).filter(Boolean);
      // O histórico pode chegar depois de uma mudança mais nova.
      if (!chaves.length || chaves.some((chave) => (etiquetas[chave]?.quando ?? -1) > etiqueta.quando)) return;

      const nome = limparNome(etiqueta.nome);
      for (const chave of chaves) etiquetas[chave] = { nome, quando: etiqueta.quando };
      this.d.estado.atualizar({ etiquetas });
      if (nome && this.d.listas.renomear({ ids: etiqueta.ids, nome })) this.salvar();
    });
  }

  private enfileirar(tarefa: () => Promise<void>): Promise<void> {
    const execucao = this.fila.then(tarefa);
    this.fila = execucao.catch((erro) => this.d.log.error({ err: erro }, 'Erro em tarefa do bot'));
    return this.fila;
  }

  private async responderA(mensagem: Mensagem): Promise<string | null> {
    const texto = mensagem.texto.trim();
    const [palavra = '', ...args] = texto.split(/\s+/);
    const comando = this.comandos.get(palavra.toLowerCase());
    const admin = this.ehAdmin(mensagem.ids);

    // No privado o bot só atende administradores.
    if (mensagem.chat === 'privado' && !admin) return null;
    if (!comando) return this.continuarPagamento(mensagem, texto);

    if (comando.tipo === 'admin' && !admin) return 'Apenas administradores podem executar o comando enviado.';
    if (comando.tipo === 'grupo-admins' && mensagem.chat !== 'admins') {
      return 'Executar comando no grupo de administradores.';
    }
    if (comando.tipo === 'inscricao') {
      if (args.length) return `⚠️ Comando não permitido.\n\n${msg.ORIENTACOES}`;
      if (!this.d.parametros().lista_aberta) {
        return 'Lista fechada. Entre em contato com um administrador do grupo.';
      }
    }
    return comando.executar({ mensagem, args, resto: texto.slice(palavra.length).trim() });
  }

  // --- Listas ---

  private verListas(): string {
    const { data_pelada, horario, lista_aberta } = this.d.parametros();
    return msg.listas(this.d.listas.dados(), data_pelada, horario, lista_aberta);
  }

  private usuario(mensagem: Mensagem): string {
    const origem = this.etiquetaDe(mensagem.ids) ? 'etiqueta do grupo' : 'nome do perfil';
    return `${nomeDoJogador(this.jogadorDe(mensagem))}\n_Origem: ${origem}_`;
  }

  private inscrever(mensagem: Mensagem, goleiro: boolean): string {
    const jogador = this.jogadorDe(mensagem);
    // Quem entrou só com o LID passa a constar pelo telefone, para não se inscrever duas vezes.
    if (this.d.listas.renomear({ ids: mensagem.ids, nome: nomeDoJogador(jogador) })) this.salvar();
    const resultado = goleiro ? this.d.listas.adicionarGoleiro(jogador) : this.d.listas.adicionar(jogador);
    const problema = problemaAoAdicionar(resultado, jogador);
    return problema ?? this.salvarEMostrar();
  }

  private sair(mensagem: Mensagem, goleiro: boolean): string {
    const { listas } = this.d;
    const resultado = goleiro ? listas.removerGoleiro(mensagem.ids) : listas.remover(mensagem.ids);
    if (resultado === 'nao-encontrado') {
      return goleiro ? 'Você não está na lista de goleiros.' : 'Você não está na lista de jogadores.';
    }
    return this.salvarEMostrar();
  }

  private adicionarVarios(resto: string, goleiros: boolean): string {
    const nomes = resto.split(/[,\n]/).map(limparNome).filter(Boolean);
    if (!nomes.length) return `Nome não informado. *Exemplo: ${goleiros ? '/addlistag' : '/addlista'} jogador1,jogador2*`;

    const problemas = nomes
      .map((nome) =>
        problemaAoAdicionar(goleiros ? this.d.listas.adicionarGoleiro(nome) : this.d.listas.adicionar(nome), nome),
      )
      .filter((problema) => problema !== null);
    return [...problemas, this.salvarEMostrar()].join('\n\n');
  }

  private removerPosicao(argumento: string | undefined, goleiro: boolean): string {
    if (!argumento) return `Posição não informada. *Exemplo: ${goleiro ? '/rmpgol' : '/rmp'} 1*`;
    const posicao = Number(argumento);
    const resultado: ResultadoRemover = goleiro
      ? this.d.listas.removerPosicaoGoleiro(posicao)
      : this.d.listas.removerPosicao(posicao);
    if (resultado === 'posicao-invalida') return `Posição inválida. Escolha uma posição entre 1 e ${goleiro ? 3 : 15}.`;
    if (resultado === 'vazia') return `Não há ${goleiro ? 'goleiro' : 'jogador'} nesta posição para remover.`;
    return this.salvarEMostrar();
  }

  private limpar(): string {
    this.d.listas.reiniciar();
    this.salvar();
    return 'Limpeza da lista realizada com sucesso!!!';
  }

  private reiniciar(): string {
    this.d.listas.reiniciar(this.fixos());
    this.salvar();
    return `Listas reiniciadas com sucesso!!!\n\n${this.verListas()}`;
  }

  private sortear(): string {
    const sorteados = sortearTimes(this.d.listas.dados().principal);
    return sorteados
      ? msg.times(sorteados)
      : 'Não há jogadores suficientes na lista principal para formar 3 times de 5 jogadores.';
  }

  private async abrir(): Promise<string> {
    const { listas, anunciar } = this.d;
    const { grupo, dia_pelada, fuso } = this.d.parametros();
    const data_pelada = proximaPelada(dia_pelada, fuso, this.d.agora?.());
    await this.d.definirParametros({ lista_aberta: true, data_pelada });
    listas.reiniciar(this.fixos());
    this.salvar();
    await anunciar(this.verListas());
    await anunciar(msg.listaAberta(grupo));
    return `Lista aberta para ${data_pelada}.`;
  }

  private async fechar(): Promise<string> {
    await this.d.definirParametros({ lista_aberta: false });
    this.d.listas.limparEspera();
    this.salvar();
    await this.d.anunciar(msg.LISTA_FECHADA);
    return 'Lista fechada.';
  }

  // --- Pagamentos e caixa ---

  private async iniciarPagamento(mensagem: Mensagem, args: string[]): Promise<string> {
    if (!args[0]) return 'Posição não informada. *Exemplo: /pg 1*';
    const posicao = Number(args[0]);
    const data = args[1] ?? this.d.parametros().data_pelada;
    if (!dataValida(data)) return 'Data inválida. *Exemplo: /pg 9 16/01/2025*';

    const caixa = await this.d.repositorio.buscarCaixa(data);
    // Só a pelada atual pode abrir um caixa: a lista em memória é a dela.
    if (!caixa && data !== this.d.parametros().data_pelada) return `Nenhum registro encontrado para a data ${data}.`;

    // Sem pagamentos ainda, a posição é a da lista principal (que pode ter vagas vazias).
    // Depois do primeiro, é a da lista de pendentes, como o resumo do caixa mostra.
    const opcoes = caixa ? caixa.pendentes : this.d.listas.dados().principal;
    const jogador = opcoes[posicao - 1];
    if (!jogador) {
      return `Posição inválida. Confira a ${caixa ? 'lista de pendentes no resumo do caixa' : 'lista de jogadores com /ver'}.`;
    }
    this.aguardando.set(chaveConversa(mensagem), { jogador, data, expiraEm: this.agoraMs() + ESPERA_PAGAMENTO_MS });
    return msg.escolherPagamento(jogador, data);
  }

  private async continuarPagamento(mensagem: Mensagem, texto: string): Promise<string | null> {
    const chave = chaveConversa(mensagem);
    const pedido = this.aguardando.get(chave);
    if (!pedido) return null;
    if (pedido.expiraEm < this.agoraMs()) {
      this.aguardando.delete(chave);
      return null;
    }
    // Conversa normal no meio do caminho não cancela o pagamento.
    if (!/^[1-4]$/.test(texto)) return null;
    this.aguardando.delete(chave);

    const forma = FORMAS[texto];
    if (!forma) return 'Operação cancelada.';
    return this.registrarPagamento(pedido, forma, mensagem.chat === 'admins');
  }

  private async registrarPagamento(
    { jogador, data }: PagamentoAguardando,
    forma: FormaPagamento,
    completo: boolean,
  ): Promise<string> {
    const { listas, repositorio } = this.d;
    const { data_pelada, taxa_participante, taxa_campo } = this.d.parametros();
    const atual = data === data_pelada;
    const registrado = await repositorio.registrarPagamento({
      data,
      jogador,
      forma,
      jogadores: atual ? listas.dados().principal.filter((j) => j !== null) : [],
      valor: taxa_participante,
      taxaCampo: taxa_campo,
    });
    if (!registrado) return `${nomeDoJogador(jogador)} não está mais pendente em ${data}.`;

    const confirmacao = `Pagamento de ${nomeDoJogador(jogador)} registrado com sucesso: ${msg.NOMES_PAGAMENTO[forma]}.`;
    return `${confirmacao}\n\n${await this.caixa(data, completo)}`;
  }

  private async caixa(argumento: string | undefined, completo: boolean): Promise<string> {
    const data = argumento ?? this.d.parametros().data_pelada;
    if (!dataValida(data)) return 'Data inválida. *Exemplo: /caixa 16/01/2025*';
    const caixa = await this.d.repositorio.buscarCaixa(data);
    if (!caixa) return `Nenhum registro encontrado para a data ${data}.`;
    return msg.resumoCaixa(caixa, completo);
  }

  // --- Apoio ---

  private salvar(): void {
    this.d.salvador.agendar(this.d.listas.dados());
  }

  private salvarEMostrar(): string {
    this.salvar();
    return this.verListas();
  }

  private ehAdmin(ids: string[]): boolean {
    return this.admins.some((admin) => temId(ids, admin.contato));
  }

  private etiquetaDe(ids: string[]): string | undefined {
    for (const id of ids) {
      const nome = this.d.estado.dados.etiquetas[chaveId(id)]?.nome;
      if (nome) return nome;
    }
    return undefined;
  }

  private jogadorDe(mensagem: Mensagem): Jogador {
    return criarJogador({ ids: mensagem.ids, nome: this.etiquetaDe(mensagem.ids) ?? mensagem.nomePerfil ?? '' });
  }

  private fixos(): Jogador[] {
    return this.admins
      .filter((admin) => admin.fixo)
      .map(({ nome, contato }) => {
        const id = idDoJogador(nome) ?? contato.replace(/\D/g, '');
        if (id.length < 6) return nome;
        return criarJogador({ ids: [id], nome: this.etiquetaDe([id]) ?? nomeDoJogador(nome) });
      });
  }

  private agoraMs(): number {
    return (this.d.agora?.() ?? new Date()).getTime();
  }
}

function chaveConversa({ chat, ids }: Mensagem): string {
  return `${chat}|${chaveId(ids[0] ?? '')}`;
}

function problemaAoAdicionar(resultado: ResultadoAdicionar, jogador: Jogador): string | null {
  if (resultado === 'duplicado') return `O jogador "${nomeDoJogador(jogador)}" já está registrado em uma das listas.`;
  if (resultado === 'cheio') return `Não há espaço disponível para novos goleiros ("${nomeDoJogador(jogador)}").`;
  return null;
}
