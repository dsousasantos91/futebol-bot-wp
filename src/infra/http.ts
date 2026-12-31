import { createServer, type Server } from 'node:http';
import QRCode from 'qrcode';

interface Situacao {
  online: boolean;
  qr: string | null;
}

/** Página do QR Code e verificação de saúde. Quem vê o QR Code pode assumir a sessão: não exponha na internet. */
export function iniciarHttp(host: string, porta: number, situacao: () => Situacao): Server {
  const servidor = createServer(async (req, res) => {
    const { online, qr } = situacao();
    const caminho = req.url?.split('?')[0];
    if (caminho === '/') {
      res.writeHead(online ? 200 : 503, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ whatsapp: online ? 'conectado' : 'desconectado' }));
    } else if (caminho === '/qrcode') {
      const corpo = online
        ? '<p>WhatsApp já conectado.</p>'
        : qr
          ? `<img alt="QR Code" src="${await QRCode.toDataURL(qr, { width: 360 })}">`
          : '<p>QR Code ainda não foi gerado.</p>';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(`<!doctype html><html lang="pt-BR"><meta http-equiv="refresh" content="5"><title>Futebol Bot</title>${corpo}`);
    } else {
      res.writeHead(404).end();
    }
  });
  return servidor.listen(porta, host);
}
