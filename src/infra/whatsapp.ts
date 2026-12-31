import { rm } from 'node:fs/promises';
import { setTimeout as esperar } from 'node:timers/promises';
import {
  DisconnectReason,
  isJidGroup,
  jidNormalizedUser,
  makeCacheableSignalKeyStore,
  makeWASocket,
  normalizeMessageContent,
  useMultiFileAuthState,
  type GroupMetadata,
  type WAMessage,
  type WASocket,
} from 'baileys';
import type { Logger } from 'pino';
import type { Etiqueta, Mensagem } from '../portas.js';

/** Mensagens recebidas com o bot fora do ar só são atendidas se forem recentes. */
const IDADE_MAXIMA_S = 10 * 60;
const ESPERA_CONEXAO_MS = 5 * 60 * 1000;

export interface Grupos {
  /** Nome ou ID (…@g.us) do grupo da pelada. */
  pelada: string;
  /** ID do grupo de administradores. */
  admins: string;
}

interface Opcoes {
  grupos: Grupos;
  pastaSessao: string;
  log: Logger;
  aoReceber(mensagem: Mensagem): Promise<void>;
  aoMudarEtiqueta(etiqueta: Etiqueta): Promise<void>;
  aoGerarQr(qr: string | null): void;
  /** Outro programa abriu a mesma sessão. */
  aoSerSubstituido(): void;
}

export class WhatsApp {
  private sock: WASocket | null = null;
  private conectado = false;
  private encerrando = false;
  private tentativas = 0;
  private grupo = '';
  private grupoId: string | null = null;
  private chatAdmins = '';
  private readonly grupos = new Map<string, GroupMetadata>();
  private readonly processadas = new Set<string>();

  constructor(private readonly o: Opcoes) {
    this.definirGrupos(o.grupos);
  }

  /** Pode ser chamado com o bot no ar, se os parâmetros mudarem. */
  definirGrupos({ pelada, admins }: Grupos): void {
    this.chatAdmins = admins.replace('@c.us', '@s.whatsapp.net');
    if (pelada === this.grupo) return;
    this.grupo = pelada;
    this.grupoId = isJidGroup(pelada) ? pelada : null;
    if (this.conectado && this.sock) void this.localizarGrupos(this.sock);
  }

  get online(): boolean {
    return this.conectado;
  }

  async conectar(): Promise<void> {
    const { state, saveCreds } = await useMultiFileAuthState(this.o.pastaSessao);
    const logBaileys = this.o.log.child({ modulo: 'baileys' }, { level: 'warn' });
    const sock = makeWASocket({
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logBaileys) },
      logger: logBaileys,
      markOnlineOnConnect: false,
      cachedGroupMetadata: async (jid) => this.grupos.get(jid),
      shouldIgnoreJid: (jid) => this.ignorar(jid),
    });
    this.sock = sock;

    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', ({ connection, qr, lastDisconnect }) => {
      if (qr) this.o.aoGerarQr(qr);
      if (connection === 'open') void this.aoConectar(sock);
      if (connection === 'close') {
        const codigo = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
        void this.aoDesconectar(codigo);
      }
    });

    sock.ev.on('messages.upsert', ({ messages }) => {
      for (const mensagem of messages) {
        this.tratar(sock, mensagem).catch((erro) => this.o.log.error({ err: erro }, 'Erro ao ler mensagem'));
      }
    });

    // Etiqueta criada, trocada ou removida com o bot conectado.
    sock.ev.on('group.member-tag.update', ({ groupId, participant, participantAlt, label, messageTimestamp }) => {
      if (groupId !== this.grupoId) return;
      void this.publicarEtiqueta(sock, [participantAlt, participant], label, messageTimestamp ?? agoraS());
    });

    // Etiquetas que já existiam vêm no histórico, enviado quando o QR Code é lido.
    sock.ev.on('messaging-history.set', ({ chats }) => {
      for (const chat of chats) {
        const doGrupo = this.grupoId ? chat.id === this.grupoId : chat.name === this.grupo;
        if (!doGrupo) continue;
        for (const { userJid, memberLabel } of chat.participant ?? []) {
          if (!userJid || !memberLabel?.label) continue;
          void this.publicarEtiqueta(sock, [userJid], memberLabel.label, Number(memberLabel.labelTimestamp ?? 0));
        }
      }
    });

    sock.ev.on('groups.update', (mudancas) => {
      for (const { id } of mudancas) if (id) this.grupos.delete(id);
    });
    sock.ev.on('group-participants.update', ({ id }) => this.grupos.delete(id));
  }

  async anunciar(texto: string): Promise<void> {
    const limite = Date.now() + ESPERA_CONEXAO_MS;
    while (!this.conectado || !this.grupoId) {
      if (Date.now() > limite) throw new Error(`Sem conexão ou grupo "${this.grupo}" não encontrado`);
      await esperar(1_000);
    }
    await this.sock!.sendMessage(this.grupoId, { text: texto });
  }

  async encerrar(): Promise<void> {
    this.encerrando = true;
    await this.sock?.end(undefined);
  }

  private async aoConectar(sock: WASocket): Promise<void> {
    this.conectado = true;
    this.tentativas = 0;
    this.o.aoGerarQr(null);
    this.o.log.info('WhatsApp conectado');
    await this.localizarGrupos(sock);
  }

  private async localizarGrupos(sock: WASocket): Promise<void> {
    try {
      const grupos = Object.values(await sock.groupFetchAllParticipating());
      if (!this.grupoId) {
        const encontrados = grupos.filter((grupo) => grupo.subject === this.grupo);
        if (encontrados.length > 1) {
          const ids = encontrados.map((grupo) => grupo.id);
          this.o.log.error({ ids }, 'Há mais de um grupo com esse nome. Coloque o ID certo no parâmetro grupo_id');
        } else if (encontrados[0]) {
          this.grupoId = encontrados[0].id;
        }
      }
      for (const grupo of grupos) if (this.atendido(grupo.id)) this.grupos.set(grupo.id, grupo);
      if (this.grupoId) this.o.log.info({ grupo: this.grupo, id: this.grupoId }, 'Grupo da pelada encontrado');
      const disponiveis = grupos.map((g) => ({ nome: g.subject, id: g.id }));
      if (!this.grupoId) this.o.log.error({ disponiveis }, `Grupo "${this.grupo}" não encontrado`);
      if (isJidGroup(this.chatAdmins) && !grupos.some((g) => g.id === this.chatAdmins)) {
        this.o.log.warn({ disponiveis }, 'Grupo de administradores não encontrado; corrija o parâmetro grupo_admins_id');
      }
    } catch (erro) {
      this.o.log.error({ err: erro }, 'Erro ao buscar grupos');
    }
  }

  private async aoDesconectar(codigo: number | undefined): Promise<void> {
    this.conectado = false;
    if (this.encerrando) return;
    if (codigo === DisconnectReason.connectionReplaced) {
      this.o.aoSerSubstituido();
      return;
    }
    if (codigo === DisconnectReason.loggedOut) {
      this.o.log.warn('Sessão removida no celular. Um novo QR Code será gerado');
      await rm(this.o.pastaSessao, { recursive: true, force: true });
    }
    // Logo após ler o QR Code o WhatsApp pede um reinício; aí não há por que esperar.
    const espera =
      codigo === DisconnectReason.restartRequired ? 0 : Math.min(1_000 * 2 ** this.tentativas++, 60_000);
    this.o.log.warn({ codigo, espera }, 'WhatsApp desconectado; reconectando');
    await esperar(espera);
    if (this.encerrando) return;
    try {
      await this.conectar();
    } catch (erro) {
      this.o.log.error({ err: erro }, 'Falha ao reconectar');
      void this.aoDesconectar(undefined);
    }
  }

  private async tratar(sock: WASocket, mensagem: WAMessage): Promise<void> {
    const { key } = mensagem;
    const chat = key.remoteJid;
    if (!chat || key.fromMe || !key.id || this.ignorar(chat)) return;
    if (agoraS() - Number(mensagem.messageTimestamp ?? 0) > IDADE_MAXIMA_S) return;

    const conteudo = normalizeMessageContent(mensagem.message);
    const texto = conteudo?.conversation || conteudo?.extendedTextMessage?.text;
    if (!texto) return;
    const grupo = isJidGroup(chat);
    if (grupo && !this.atendido(chat)) return;
    if (!this.primeiraVez(`${chat}|${key.id}`)) return;

    const jids = grupo ? [key.participantAlt, key.participant] : [key.remoteJidAlt, chat];
    const ids = await this.resolverIds(sock, jids);
    if (!ids.length) return;

    await this.o.aoReceber({
      chat: chat === this.grupoId ? 'pelada' : this.ehChatAdmins(chat, ids) ? 'admins' : 'privado',
      ids,
      nomePerfil: mensagem.pushName ?? undefined,
      texto,
      responder: async (resposta) => {
        await this.sock!.sendMessage(chat, { text: resposta }, { quoted: mensagem });
      },
    });
  }

  private async publicarEtiqueta(
    sock: WASocket,
    jids: (string | null | undefined)[],
    nome: string,
    quando: number,
  ): Promise<void> {
    try {
      await this.o.aoMudarEtiqueta({ ids: await this.resolverIds(sock, jids), nome, quando });
    } catch (erro) {
      this.o.log.error({ err: erro }, 'Erro ao atualizar etiqueta');
    }
  }

  /** Telefone primeiro, LID depois. Em grupos o WhatsApp costuma mandar só o LID. */
  private async resolverIds(sock: WASocket, jids: (string | null | undefined)[]): Promise<string[]> {
    const conhecidos = jids.filter((jid) => !!jid).map((jid) => jidNormalizedUser(jid!));
    const lid = conhecidos.find((jid) => jid.endsWith('@lid'));
    let telefone = conhecidos.find((jid) => jid.endsWith('@s.whatsapp.net'));
    if (!telefone && lid) {
      const mapeado = await sock.signalRepository.lidMapping.getPNForLID(lid);
      telefone = mapeado ? jidNormalizedUser(mapeado) : this.telefoneNoGrupo(lid);
    }
    return [telefone, lid].filter((jid) => !!jid).map((jid) => jid!.split('@')[0]!);
  }

  private telefoneNoGrupo(lid: string): string | undefined {
    for (const grupo of this.grupos.values()) {
      const pessoa = grupo.participants.find((p) => p.id === lid || p.lid === lid);
      if (pessoa?.phoneNumber) return jidNormalizedUser(pessoa.phoneNumber);
    }
    return undefined;
  }

  private ehChatAdmins(chat: string, ids: string[]): boolean {
    return chat === this.chatAdmins || (!isJidGroup(chat) && ids.includes(this.chatAdmins.split('@')[0]!));
  }

  private atendido(grupo: string): boolean {
    return grupo === this.grupoId || grupo === this.chatAdmins;
  }

  /** Outros grupos, canais e status nem chegam a ser descriptografados. */
  private ignorar(jid: string): boolean {
    if (jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) return true;
    return !!isJidGroup(jid) && this.grupoId !== null && !this.atendido(jid);
  }

  private primeiraVez(chave: string): boolean {
    if (this.processadas.has(chave)) return false;
    this.processadas.add(chave);
    if (this.processadas.size > 1_000) this.processadas.delete(this.processadas.values().next().value!);
    return true;
  }
}

function agoraS(): number {
  return Math.floor(Date.now() / 1000);
}
