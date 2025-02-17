const express = require('express');
const schedule = require('node-schedule');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const qrcodeBrowser = require('qrcode');
const FutebolEventManager = require('./FutebolEventManager');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

const ABRIR = process.env.ABRIR;
const FECHAR = process.env.FECHAR;
const GRUPO = process.env.GRUPO;
const FROM_ADMS = process.env.FROM_ADMS

let listaAberta = parseInt(process.env.LISTA_ABERTA);
let qrCodeData = null;
let dataPeladaAtual = process.env.DATA_PELADA_ATUAL;

const orientacoes = '\n\nUtilize os comandos abaixo para adicionar ou remover sua participação:\n' +
'\n- */add* _(Para adicionar na lista principal ou espera)_' +
'\n- */rm* _(Para remover da lista principal ou espera)_' +
'\n- */addgol* _(Para adicionar na lista de goleiros)_' +
'\n- */rmgol* _(Para remover da lista de goleiros)_'
;

const gerenciador = new FutebolEventManager();
gerenciador.init();

const client = new Client({
    authStrategy: new LocalAuth()
});

client.on('qr', qr => {
    qrcode.generate(qr, { small: true });
    qrCodeData = qr;
    console.log('QR RECEIVED', qr);
});

client.on('ready', () => {
    console.log('Tudo certo! WhatsApp conectado.');

    // Agendando a abertura da lista para segundas-feiras às 12h
    schedule.scheduleJob(ABRIR, async () => {
        const message = '⚠️ *ATENÇÃO* ⚠️\n' + 
        '\nEstá *ABERTA* a inscrição de jogadores da ' + GRUPO + orientacoes;

        const chat = await findGroupByName(GRUPO);
        if (chat) {
            setDataPeladaAtual();
            gerenciador.abrirLista();
            gerenciador.reiniciarListas();
            chat.sendMessage(gerenciador.exibirListas());
            chat.sendMessage(message);
            console.log(`Mensagem enviada para o grupo: ${GRUPO}`);
        } else {
            console.log(`Grupo com o nome "${GRUPO}" não foi encontrado.`);
        }
    });

    // Agendando o fechamento da lista para quintas-feiras às 17h
    schedule.scheduleJob(FECHAR, async () => {
        const message = '⚠️ *ATENÇÃO* ⚠️\n' + 
        '\nA lista de jogadores está *FECHADA*. Caso desista, entre em contato com um administrador.\n' + 
        '\n*Lembre-se:* desistências resultam em suspensão na pelada da próxima semana.';

        const chat = await findGroupByName(GRUPO);
        if (chat) {
            gerenciador.fecharLista();
            chat.sendMessage(message);
            console.log(`Mensagem enviada para o grupo: ${GRUPO}`);
        } else {
            console.log(`Grupo com o nome "${GRUPO}" não foi encontrado.`);
        }
    });

    console.log('Scheduler configurado com as mensagens para os grupos.');
});

client.on('message', async msg => {
    const comando = msg.body.toLowerCase().split(' ')[0];
    const args = msg.body.split(' ').slice(1);

    // Obter informações do contato
    const contato = await msg.getContact();
    const numero = msg.author ? msg.author.split('@')[0] : msg.from.split('@')[0];
    const nomeUsuario = contato.pushname || contato.name || `@${numero}`;

    const comandosListas = [
        "/add",
        "/rm",
        "/addgol",
        "/rmgol",
        "/usuario"
    ];

    const comandosAdmins = [
        "/addlista",
        "/addlistag",
        "/rmp",
        "/rmpgol",
        "/limpar",
        "/reiniciar",
        "/sortear",
        "/pg"
    ];

    if (comandosListas.includes(comando) && args[0]) {
        msg.reply("⚠️ Comando não permitido." + orientacoes);
        return;
    }

    if (comandosListas.includes(comando) && !listaAberta) {
        msg.reply("Lista fechada. Entre em contato com um administrador do grupo.");
        return;
    }

    if (comandosAdmins.includes(comando) && !gerenciador.getAdms().map(adm => adm.contato).includes(`${numero}`)) {
        msg.reply("Apenas administradores podem executar o comando enviado.");
        return;
    }

    if (comando === "/caixa" && FROM_ADMS !== msg.from) {
        msg.reply("Executar comando no grupo de administradores.");
        return;
    }

    if(comando === "/usuario") {
        msg.reply(`${nomeUsuario} (${numero})`);
        return;
    }

    if(comando === "/add") {
        const respostaAdd = gerenciador.adicionarJogador(`${nomeUsuario} (${numero})`);
        msg.reply(respostaAdd);
        return;
    }
        

    if(comando === "/rm") {
        const respostaRemover = gerenciador.removerJogador(`${nomeUsuario} (${numero})`);
        msg.reply(respostaRemover);
        return;
    }

    if(comando === "/addgol") {
        const respostaAdd = gerenciador.adicionarJogador(`${nomeUsuario} (${numero})`, true);
        msg.reply(respostaAdd);
        return;
    }
        
    if(comando === "/rmgol") {
        const respostaRemover = gerenciador.removerJogador(`${nomeUsuario} (${numero})`, true);
        msg.reply(respostaRemover);
        return;
    }

    if(comando === "/ver") {
        const listas = gerenciador.exibirListas();
        if (listas.length < 1) {
            msg.reply("Lista vazia.\nNenhuma jogador add.")
            return;
        }
        msg.reply(listas);
        return;
    }

    if(comando === "/addlista") {
        const lista = args.join(' ').split(',').map(nome => nome.trim());
        gerenciador.adicionarListaCompleta(lista);
        msg.reply(gerenciador.exibirListas());
        return;
    }

    if(comando === "/addlistag") {
        const lista = args.join(' ').split(',').map(nome => nome.trim());
        gerenciador.adicionarListaCompleta(lista, true);
        msg.reply(gerenciador.exibirListas());
        return;
    }

    if(comando === "/rmp") {
        if (!args[0]) {
            msg.reply("Posição não informada. *Exemplo: /rmp 1*");
            return;
        }
        const respostaRemover = gerenciador.removerJogadorPosicao(parseInt(args[0]));
        msg.reply(respostaRemover);
        return;
    }

    if(comando === "/rmpgol") {
        if (!args[0]) {
            msg.reply("Posição não informada. *Exemplo: /rmpgol 1*");
            return;
        }
        const respostaRemover = gerenciador.removerJogadorPosicao(parseInt(args[0]), true);
        msg.reply(respostaRemover);
        return;
    }

    if(comando === "/limpar") {
        gerenciador.limparListas();
        msg.reply("Limpeza da lista realizada com sucesso!!!");
        return;
    }

    if(comando === "/reiniciar") {
        gerenciador.reiniciarListas();
        msg.reply("Listas reiniciadas com sucesso!!!");
        return;
    }


    if(comando === "/sortear") {
        const resultadoTimes = gerenciador.sortearTimes();
        msg.reply(resultadoTimes);
        return;
    }

    if (comando === "/pg") {
        if (!args[0]) {
            msg.reply("Posição não informada. *Exemplo: /pg 1*");
            return;
        }

        // Criar botões para selecionar o método de pagamento
        const opcoes = '*Escolha o método de pagamento:*\n\n' +
            ['1. Pix', '2. Dinheiro', '3. Cartão', '4. Cancelar'].join('\n') +
            '\n\nMétodo de Pagamento' +
            '\nSelecione uma das opções acima';

        // Enviar os botões para o usuário
        msg.reply(opcoes);

        // Adicionar listener para capturar a resposta do botão
        const listener = async (buttonResponse) => {
            if (buttonResponse.author === msg.author || buttonResponse.from === msg.from) {
                const resposta = buttonResponse.body; // O texto do botão clicado
                const posicao = parseInt(args[0]);

                if (resposta === '4') {
                    msg.reply('Operação cancelada.');
                    client.off('message', listener);
                    return;
                }

                // Chamar o método informarPagamento com base na resposta
                const respostaValida = ['1', '2', '3'].includes(resposta)
                if (respostaValida) {
                    let respostaPagamento = '';
                    respostaPagamento = await gerenciador.informarPagamento(args[0], args[1] || dataPeladaAtual, resposta.toLowerCase());
                    msg.reply(respostaPagamento);
                    const respostaCaixa = await gerenciador.resumoCaixa(args[1] || dataPeladaAtual, msg.from);
                    msg.reply(respostaCaixa); 
                }

                if (!respostaValida) {
                    msg.reply('Método de pagamento inválido.');
                }

                // Remover o listener após capturar a resposta
                client.off('message', listener);
            }
        };

        // Adicionar o listener ao client
        client.on('message', listener);

        return;
    }

    if(comando === "/caixa") {
        const respostaCaixa = await gerenciador.resumoCaixa(args[0] || dataPeladaAtual, msg.from);
        msg.reply(respostaCaixa);
        return;
    }
});

async function findGroupByName(name) {
    const chats = await client.getChats();
    return chats.find(chat => chat.name === name);
}

function setDataPeladaAtual() {
    const dataComTresDias = new Date(new Date());
    dataComTresDias.setDate(dataComTresDias.getDate() + 3);
    dataPeladaAtual = dataComTresDias.toLocaleDateString('pt-BR');    
}

client.initialize();

// Rota principal
app.get('/', (req, res) => {
    res.send('Bot do WhatsApp está ativo!');
});


app.get(`/qrcode`, (req, res) => {
    if (!qrCodeData) {
        return res.send('QR Code ainda não foi gerado.');
    }

    qrcodeBrowser.toDataURL(qrCodeData, (err, url) => {
        if (err) return res.send('Erro ao gerar QR Code.');
        res.send(`<img src="${url}" />`);
    });
});

// Iniciar o servidor Express
app.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}`);
});
