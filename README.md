# Futebol-Bot-WP

Bot de WhatsApp para organizar a pelada: listas, sorteio, pagamentos e caixa, com os dados no Supabase.

> Usa o [Baileys](https://github.com/WhiskeySockets/Baileys), que não é oficial. O WhatsApp pode banir o número, então use um chip secundário.

**Para quem usa o bot:** [Manual dos comandos](#manual-dos-comandos)

**Para quem instala e mantém:** [Instalação](#instalação) · [Banco de dados](#banco-de-dados) · [Parâmetros](#parâmetros) · [Problemas comuns](#problemas-comuns) · [Código](#código)

## Manual dos comandos

### Regras gerais

- O comando precisa ser a primeira palavra da mensagem. Maiúsculas e minúsculas tanto faz.
- São 3 vagas de goleiro e 15 de jogador. Quem chega depois da 15ª vaga entra na lista de espera, por ordem de chegada.
- O bot atende o grupo da pelada e o grupo de administradores. No privado, só responde a administradores.
- Datas são sempre no formato `16/01/2025`.

### Nome dos jogadores

O nome vem da **etiqueta de membro** do grupo; sem ela, do nome do perfil. O bot conhece as etiquetas de duas formas:

- as que já existiam, pelo histórico que o WhatsApp envia quando o QR Code é lido;
- as novas ou alteradas, na hora, com o bot conectado. Quem já está na lista é renomeado.

Se a etiqueta de alguém não aparecer em `/usuario`, basta a pessoa editá-la de novo com o bot no ar.

### Comandos para todos

Cada pessoa só inscreve ou remove a si mesma. `/add`, `/rm`, `/addgol` e `/rmgol` funcionam com a lista aberta e não aceitam nada escrito depois deles. Com a lista fechada, só um administrador pode incluir ou remover alguém.

| Comando | O que faz | Regras |
|---|---|---|
| `/add` | Coloca você na lista de jogadores | Ocupa a primeira vaga livre. Com as 15 ocupadas, você vai para a espera. Não dá para entrar duas vezes |
| `/rm` | Tira você da lista de jogadores ou da espera | Se você estava entre os 15, o primeiro da espera assume a sua vaga. Não mexe na lista de goleiros |
| `/addgol` | Coloca você na lista de goleiros | Só há 3 vagas e não existe espera de goleiros. Quem é goleiro também pode estar na lista de jogadores |
| `/rmgol` | Tira você da lista de goleiros | Não mexe na lista de jogadores |
| `/ver` | Mostra as listas, a data e o horário | Funciona também com a lista fechada, mas aí a espera não aparece |
| `/usuario` | Mostra o nome que o bot usa para você | Diz se o nome veio da etiqueta ou do perfil. Funciona também com a lista fechada |

### Comandos só para administradores

Administrador é quem está na tabela `administradores`; ser administrador do grupo no WhatsApp não basta. Fora o `/caixa`, estes comandos funcionam nos dois grupos e no privado, com a lista aberta ou fechada.

#### Listas

| Comando | O que faz | Regras |
|---|---|---|
| `/addlista Ana, Beto` | Inclui um ou mais jogadores | Separe os nomes por vírgula. Sem vaga, vão para a espera. Nomes repetidos são recusados |
| `/addlistag Caio` | Inclui um ou mais goleiros | Separe os nomes por vírgula. Sem vaga, o bot avisa e não inclui |
| `/rmp 12` | Remove o jogador da posição 12 | Vale de 1 a 15. O primeiro da espera assume a vaga. Não remove quem está na espera |
| `/rmpgol 1` | Remove o goleiro da posição 1 | Vale de 1 a 3 |
| `/limpar` | Esvazia as três listas | Remove também os administradores fixos. Não abre nem fecha a lista |
| `/reiniciar` | Esvazia as três listas e recoloca os administradores fixos | Não muda a data, não abre nem fecha a lista e não avisa o grupo |

Quem foi incluído por `/addlista` não consegue sair com `/rm`, porque o bot só conhece o nome, não o número. Um administrador remove com `/rmp`. Se essa pessoa enviar `/add`, ela entra uma segunda vez.

#### Abertura, fechamento e sorteio

| Comando | O que faz | Regras |
|---|---|---|
| `/abrir` | Abre a lista da próxima pelada | Apaga as listas atuais, recoloca os administradores fixos, atualiza a data e avisa o grupo |
| `/fechar` | Fecha a lista | Bloqueia as inscrições, apaga a espera e avisa o grupo. Os 15 jogadores e os goleiros continuam |
| `/sortear` | Sorteia 3 times de 5 | Exige as 15 vagas de jogador ocupadas. Goleiros ficam fora. Cada envio faz um sorteio novo, e o resultado não fica salvo |

#### Pagamentos e caixa

| Comando | O que faz | Regras |
|---|---|---|
| `/pg 9` | Registra o pagamento do jogador da posição 9 na pelada atual | Goleiros não entram na cobrança |
| `/pg 9 16/01/2025` | Registra o pagamento de uma pelada passada | Só funciona se aquela data já tiver algum pagamento registrado |
| `/caixa` | Mostra quem pagou, quem deve e os totais da pelada atual | Só no grupo de administradores, e qualquer participante dele pode usar. Aparece depois do primeiro pagamento |
| `/caixa 16/01/2025` | Mostra o caixa de uma pelada passada | Mesmas regras do `/caixa` |

Para registrar um pagamento:

1. Envie `/pg` com a posição. No primeiro pagamento da pelada, use o número da lista de jogadores. Depois, use o número da lista de **pendentes** do último resumo.
2. Confira o nome que o bot mostrar.
3. Responda só com o número: `1` para Pix, `2` para dinheiro, `3` para cartão ou `4` para cancelar.

A resposta precisa vir de quem enviou o `/pg`, na mesma conversa e em até 3 minutos.

> **Atenção:** o primeiro pagamento congela a cobrança. Quem está entre os 15 naquele momento passa a dever, e mudanças posteriores na lista não alteram isso. Registre o primeiro só com a lista definida. Não há comando para desfazer um pagamento; a correção é feita no banco:
>
> ```sql
> update cobrancas set forma = null, pago_em = null
> where pelada = '2025-01-16' and jogador like 'Ana%';
> ```

### O que o bot faz sozinho

- Abre a lista no horário do parâmetro `abrir`, com o mesmo efeito do `/abrir`. Padrão: segunda, às 12h.
- Fecha a lista no horário do parâmetro `fechar`, com o mesmo efeito do `/fechar`. Padrão: quinta, às 17h.

O bot precisa estar ligado nesses horários. Se estiver desligado, um administrador usa `/abrir` ou `/fechar` depois.

## Instalação

Você precisa de Node.js 22.12 ou mais novo, uma conta no [Supabase](https://supabase.com) e um número de WhatsApp só para o bot.

1. Instale o PM2, que mantém o bot rodando: `npm install -g pm2`
2. Na pasta do projeto, rode `npm install`
3. Crie o banco e cadastre os administradores (veja [Banco de dados](#banco-de-dados))
4. Copie `.env.example` para `.env` e preencha
5. Coloque o número do bot no grupo da pelada e no grupo de administradores
6. Rode `npm start` (no Windows, `start.bat` também serve)
7. Leia o QR Code em http://localhost:3000/qrcode ou em `npm run logs`
8. Confira a tabela `parametros` (veja [Parâmetros](#parâmetros)) e envie `/ver` no grupo

| Comando no terminal | O que faz |
|---|---|
| `npm start` | Inicia ou reinicia o bot |
| `npm run logs` | Mostra os logs |
| `npm stop` | Para o bot |
| `npm run dev` | Roda sem PM2 e reinicia a cada alteração. Pare o PM2 antes: dois bots na mesma sessão derrubam um ao outro |
| `npm test` | Roda os testes |

**Vindo da versão 1:** no `.env`, troque as variáveis `GOOGLE_*` por `SUPABASE_URL` e `SUPABASE_SECRET_KEY`. É preciso ler o QR Code de novo, e os dados da planilha não são migrados.

## Banco de dados

1. Crie um projeto no [Supabase](https://supabase.com).
2. No SQL Editor, cole e execute [`supabase/schema.sql`](supabase/schema.sql).
3. Cadastre os administradores. O contato é 55 + DDD + número, só dígitos; `fixo` coloca a pessoa em toda lista nova.

   ```sql
   insert into administradores (nome, contato, fixo) values ('Fulano', '5561999998888', true);
   ```

4. Opcional: informe o saldo que o caixa já tem.

   ```sql
   insert into ajustes_caixa (data, descricao, valor) values ('2026-12-31', 'Saldo inicial', 500);
   ```

| Tabela | Conteúdo |
|---|---|
| `administradores` | Quem usa os comandos de administrador. O bot relê a cada minuto |
| `parametros` | Configurações do bot. Veja [Parâmetros](#parâmetros) |
| `vagas` | As três listas da pelada atual |
| `peladas` e `cobrancas` | Quem deve e quem pagou, por data |
| `ajustes_caixa` | Entradas e saídas fora das peladas (saldo inicial, bola, colete) |
| `resumo_caixa` | Visão calculada, usada pelo `/caixa` |

- **Caixa do dia** = total recebido - taxa do campo.
- **Fundo de caixa** = soma dos caixas do dia + ajustes, até a data consultada.

Só a chave secreta acessa os dados. Edições manuais em `vagas` só valem depois de reiniciar o bot.

O plano gratuito pausa projetos com pouca atividade em 7 dias. O bot consulta o banco a cada minuto enquanto está ligado; se ficar muito tempo desligado, talvez seja preciso retomar o projeto no painel.

## Parâmetros

Ficam na tabela `parametros` e podem ser mudados no Table Editor do Supabase com o bot no ar. Ele relê a tabela a cada minuto. Na primeira execução, o bot cria as linhas com os valores do `.env`; depois disso, só a tabela vale.

| Chave | Exemplo | Uso |
|---|---|---|
| `grupo` | `Pelada de Quinta` | Nome exato do grupo da pelada |
| `grupo_id` | vazio | Só se houver dois grupos com o mesmo nome |
| `grupo_admins_id` | `1203630...@g.us` | Grupo de administradores |
| `lista_aberta` | `true` | Se `/add` e `/rm` estão liberados. O bot muda ao abrir e fechar. Mudar na tabela não avisa o grupo nem limpa a lista; para isso, use `/abrir` e `/fechar` |
| `data_pelada` | `31/12/2026` | Data da pelada atual. O bot muda ao abrir a lista |
| `agenda_ativa` | `true` | `false` suspende a abertura e o fechamento automáticos |
| `abrir`, `fechar` | `0 12 * * 1` | Agenda em formato cron |
| `fuso` | `America/Sao_Paulo` | Fuso da agenda e das datas |
| `dia_pelada` | `4` | 0 = domingo ... 6 = sábado. Vale na próxima abertura |
| `horario` | `21:40` | Horário mostrado na lista |
| `taxa_participante`, `taxa_campo` | `20` | Em reais. Não alteram caixas já abertos |

Para descobrir o ID do grupo de administradores, inicie o bot com o número dele nesse grupo: se `grupo_admins_id` não bater com nenhum grupo, o log mostra o nome e o ID de todos.

Se algum valor for inválido, o bot mantém todos os anteriores e explica o erro em `npm run logs`.

No `.env` ficam só a conexão com o Supabase e o que é da máquina: `PORT`, `HOST`, `PASTA_DADOS` e `LOG_LEVEL`.

## Problemas comuns

| O que aparece | O que fazer |
|---|---|
| `'pm2' não é reconhecido` | Rode `npm install -g pm2` e abra outro terminal |
| `Invalid API key` | Copie de novo a chave secreta (`sb_secret_...`) do mesmo projeto da `SUPABASE_URL` |
| `Execute supabase/schema.sql` | Falta criar ou atualizar as tabelas. Execute o arquivo inteiro no SQL Editor; ele não apaga dados |
| `Cadastre na tabela parametros` | Preencha as chaves citadas na tabela |
| `Grupo "..." não encontrado` | Confira se o número do bot está no grupo e se o parâmetro `grupo` tem o nome exato |
| `Outro programa abriu esta mesma sessão` | Há dois bots abertos. Feche um e rode `npm start` |
| O bot não responde a um administrador | Confira o `contato` dele na tabela `administradores`: 55 + DDD + número, só dígitos |

## Código

- `src/dominio`: regras da pelada, sem WhatsApp nem banco
- `src/bot.ts`: comandos e permissões
- `src/infra`: WhatsApp, Supabase e página do QR Code
- `supabase/schema.sql`: tabelas, cálculos e permissões do banco
- `dados/`: sessão do WhatsApp e etiquetas conhecidas (não versionar)
