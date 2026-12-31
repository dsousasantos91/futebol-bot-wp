import { EventEmitter } from 'node:events';
import { pino } from 'pino';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Etiqueta, Mensagem } from '../src/portas.js';

const falso = vi.hoisted(() => ({ socks: [] as any[] }));
vi.mock('baileys', async (original) => ({
  ...(await original<typeof import('baileys')>()),
  useMultiFileAuthState: async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {} }),
  makeCacheableSignalKeyStore: () => ({}),
  makeWASocket: (opcoes: any) => {
    const sock = {
      opcoes,
      ev: new EventEmitter(),
      enviados: [] as any[],
      sendMessage: async (...args: any[]) => void sock.enviados.push(args),
      groupFetchAllParticipating: async () => ({
        a: { id: '1@g.us', subject: 'Pelada', participants: [{ id: '222222222222222@lid', phoneNumber: '5561900000002@s.whatsapp.net' }] },
        b: { id: '2@g.us', subject: 'Família', participants: [] },
        c: { id: '3@g.us', subject: 'Adms', participants: [] },
      }),
      signalRepository: { lidMapping: { getPNForLID: async (l: string) => (l.startsWith('333') ? '5561900000003:0@s.whatsapp.net' : null) } },
      end: async () => {},
    };
    falso.socks.push(sock);
    return sock;
  },
}));
const { WhatsApp } = await import('../src/infra/whatsapp.js');

let recebidas: Mensagem[];
let etiquetas: Etiqueta[];
let substituido: ReturnType<typeof vi.fn>;
let wa: InstanceType<typeof WhatsApp>;
let sock: any;
const tick = () => new Promise((r) => setTimeout(r, 20));
const agora = () => Math.floor(Date.now() / 1000);
const mensagem = (chat: string, id: string, extra = {}, quando = agora()) => ({
  key: { remoteJid: chat, id, participant: '222222222222222@lid', ...extra },
  message: { conversation: '/add' }, messageTimestamp: quando, pushName: 'Ana',
});

beforeEach(async () => {
  falso.socks.length = 0; recebidas = []; etiquetas = []; substituido = vi.fn();
  wa = new WhatsApp({
    grupos: { pelada: 'Pelada', admins: '3@g.us' }, pastaSessao: '/tmp/nao-existe-bot', log: pino({ level: 'silent' }),
    aoReceber: async (m) => void recebidas.push(m), aoMudarEtiqueta: async (e) => void etiquetas.push(e),
    aoGerarQr: () => {}, aoSerSubstituido: substituido as never,
  });
  await wa.conectar();
  sock = falso.socks[0];
});
const abrir = async () => { sock.ev.emit('connection.update', { connection: 'open' }); await tick(); };

it('atende só os grupos configurados, uma vez, e descobre o telefone pelo LID', async () => {
  await abrir();
  const m = mensagem('1@g.us', 'X');
  sock.ev.emit('messages.upsert', { messages: [
    m, m, mensagem('2@g.us', 'Y'), mensagem('1@g.us', 'VELHA', {}, agora() - 3600),
    mensagem('1@g.us', 'MINHA', { fromMe: true }), mensagem('3@g.us', 'Z', { participant: '333333333333333@lid' }),
  ] });
  await tick();
  expect(recebidas.map((r) => [r.chat, r.ids[0]])).toEqual([['pelada', '5561900000002'], ['admins', '5561900000003']]);
  expect(sock.opcoes.shouldIgnoreJid('2@g.us')).toBe(true);
  await recebidas[0]!.responder('ok');
  expect(sock.enviados[0]).toEqual(['1@g.us', { text: 'ok' }, { quoted: m }]);
});

it('lê etiquetas do histórico, antes de conhecer o ID do grupo, e as novas', async () => {
  sock.ev.emit('messaging-history.set', { chats: [
    { id: '1@g.us', name: 'Pelada', participant: [{ userJid: '333333333333333@lid', memberLabel: { label: 'Bia', labelTimestamp: 50 } }, { userJid: '444@lid' }] },
    { id: '2@g.us', name: 'Família', participant: [{ userJid: '333333333333333@lid', memberLabel: { label: 'Tia' } }] },
  ] });
  await abrir();
  sock.ev.emit('group.member-tag.update', { groupId: '1@g.us', participant: '222222222222222@lid', label: 'Ana Souza', messageTimestamp: 60 });
  sock.ev.emit('group.member-tag.update', { groupId: '2@g.us', participant: '222222222222222@lid', label: 'Mãe' });
  await tick();
  expect(etiquetas).toEqual([
    { ids: ['5561900000003', '333333333333333'], nome: 'Bia', quando: 50 },
    { ids: ['5561900000002', '222222222222222'], nome: 'Ana Souza', quando: 60 },
  ]);
});

it('troca de grupo com o bot no ar', async () => {
  await abrir();
  wa.definirGrupos({ pelada: 'Família', admins: '3@g.us' });
  await tick();
  sock.ev.emit('messages.upsert', { messages: [mensagem('1@g.us', 'A'), mensagem('2@g.us', 'B')] });
  await tick();
  expect(recebidas.map((r) => r.chat)).toEqual(['pelada']);
  await wa.anunciar('oi');
  expect(sock.enviados[0][0]).toBe('2@g.us');
});

it('reconecta após queda, mas não quando a sessão foi aberta em outro lugar', async () => {
  const fechar = (statusCode: number) =>
    falso.socks.at(-1).ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode } } } });
  fechar(515); await tick();
  expect(falso.socks).toHaveLength(2);
  fechar(440); await tick();
  expect(falso.socks).toHaveLength(2);
  expect(substituido).toHaveBeenCalledOnce();
});
