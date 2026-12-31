import { join } from 'node:path';
import { Cron } from 'croner';
import { pino } from 'pino';
import qrcodeTerminal from 'qrcode-terminal';
import { Agenda } from './agenda.js';
import { Bot } from './bot.js';
import { lerConfig } from './config.js';
import { Listas } from './dominio/listas.js';
import { EstadoEmArquivo } from './estado.js';
import { iniciarHttp } from './infra/http.js';
import { conectarSupabase, RepositorioSupabase } from './infra/supabase.js';
import { WhatsApp } from './infra/whatsapp.js';
import { Parametros } from './parametros.js';
import { Salvador } from './salvador.js';

const config = lerConfig();
const log = pino({ level: config.LOG_LEVEL });

const repositorio = new RepositorioSupabase(conectarSupabase(config.SUPABASE_URL, config.SUPABASE_SECRET_KEY));
const estado = new EstadoEmArquivo(join(config.PASTA_DADOS, 'estado.json'));
const { listaAberta, dataPelada } = estado.dados;
// Se o banco não responder, o bot nem inicia: começar vazio apagaria as listas na próxima gravação.
const [listasSalvas, admins, parametros] = await Promise.all([
  repositorio.carregarListas(),
  repositorio.buscarAdmins(),
  Parametros.carregar(repositorio, log, {
    ...process.env,
    // Quem já usava o bot tem a situação da lista no arquivo, mais atual que o .env.
    ...(listaAberta !== undefined && { LISTA_ABERTA: String(listaAberta) }),
    ...(dataPelada !== undefined && { DATA_PELADA_ATUAL: dataPelada }),
  }),
]);
log.info({ admins: admins.length }, 'Dados carregados do Supabase');
if (!admins.length) log.warn('Nenhum administrador cadastrado na tabela administradores');

const salvador = new Salvador((dados) => repositorio.salvarListas(dados), log);
let qrAtual: string | null = null;

const bot = new Bot({
  parametros: () => parametros.valores,
  definirParametros: (mudanca) => parametros.definir(mudanca),
  listas: new Listas(listasSalvas),
  admins,
  repositorio,
  salvador,
  estado,
  anunciar: (texto) => whatsapp.anunciar(texto),
  log,
});

function grupos() {
  const { grupo, grupo_id, grupo_admins_id } = parametros.valores;
  return { pelada: grupo_id || grupo, admins: grupo_admins_id };
}

const whatsapp = new WhatsApp({
  grupos: grupos(),
  pastaSessao: join(config.PASTA_DADOS, 'sessao'),
  log,
  aoReceber: (mensagem) => bot.receber(mensagem),
  aoMudarEtiqueta: (etiqueta) => bot.atualizarEtiqueta(etiqueta),
  aoGerarQr: (qr) => {
    qrAtual = qr;
    if (!qr) return;
    log.info(`Leia o QR Code abaixo ou em http://localhost:${config.PORT}/qrcode`);
    qrcodeTerminal.generate(qr, { small: true });
  },
  aoSerSubstituido: () => {
    log.fatal('Outro programa abriu esta mesma sessão do WhatsApp. Feche-o e inicie o bot de novo');
    void encerrar(2);
  },
});

const agenda = new Agenda({ abrir: () => bot.abrirLista(), fechar: () => bot.fecharLista() }, log);
agenda.programar(parametros.valores);

// Relê parâmetros e administradores a cada minuto. No segundo 30, para não refazer
// a agenda no instante em que ela dispara.
const sincronizacao = new Cron(
  '30 * * * * *',
  { protect: true, catch: (erro) => log.warn({ err: erro }, 'Falha ao reler os parâmetros; valem os anteriores') },
  async () => {
    bot.definirAdmins(await repositorio.buscarAdmins());
    if (!(await parametros.atualizar())) return;
    agenda.programar(parametros.valores);
    whatsapp.definirGrupos(grupos());
  },
);

const servidor = iniciarHttp(config.HOST, config.PORT, () => ({ online: whatsapp.online, qr: qrAtual }));
await whatsapp.conectar();

let encerrando = false;
async function encerrar(codigo: number): Promise<void> {
  if (encerrando) return;
  encerrando = true;
  // Não deixa o processo preso se o banco estiver fora do ar.
  setTimeout(() => process.exit(codigo), 10_000).unref();
  sincronizacao.stop();
  agenda.parar();
  servidor.close();
  await whatsapp.encerrar();
  await salvador.concluir();
  process.exit(codigo);
}
process.on('SIGINT', () => void encerrar(0));
process.on('SIGTERM', () => void encerrar(0));
