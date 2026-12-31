*Comandos para Usuários Participantes*

*Seu nome na lista* vem da sua etiqueta de membro. Para definir, abra os dados do grupo, toque no seu nome e adicione a etiqueta. Sem etiqueta, vale o nome do seu perfil.

Utilize os comandos abaixo para gerenciar sua participação:

- *`/add`*
  - Adicione-se à lista principal ou de espera.

- *`/rm`*
  - Remova-se da lista principal ou de espera.

- *`/addgol`*
  - Adicione-se à lista de goleiros.

- *`/rmgol`*
  - Remova-se da lista de goleiros.

- *`/usuario`*
  - Veja o nome que o bot usa para você.

- *`/ver`*
  - Veja todas as listas.


*Comandos para Administradores do Grupo*

*Gerenciamento de Listas*

- *`/addlista`*
  - Adicione um jogador ou uma lista de jogadores separados por vírgula.
  
  *Exemplo:*
  ```
  /addlista jogador1
  /addlista jogador1,jogador2,jogador3
  ```

- *`/addlistag`*
  - Adicione um goleiro ou uma lista de goleiros separados por vírgula.

  *Exemplo:*
  ```
  /addlistag goleiro1
  /addlistag goleiro1,goleiro2,goleiro3
  ```

- *`/rmp`*
  - Remova um jogador da lista principal por posição.

  *Exemplo:*
  ```
  /rmp 12
  ```

- *`/rmpgol`*
  - Remova um goleiro da lista de goleiros por posição.

  *Exemplo:*
  ```
  /rmpgol 1
  ```

- *`/limpar`*
  - Limpe todas as listas, removendo todos os jogadores.

  *Exemplo:*
  ```
  /limpar
  ```

- *`/reiniciar`*
  - Limpe todas as listas e retorne a principal ao estado inicial com os administradores.

  *Exemplo:*
  ```
  /reiniciar
  ```

*Abertura e Fechamento*

- *`/abrir`*
  - Abra a lista agora, com a data da próxima pelada. Reinicia as listas e avisa o grupo.

- *`/fechar`*
  - Feche a lista agora, limpe a espera e avise o grupo.

*Sorteio de Times*

- *`/sortear`*
  - Realize o sorteio dos times seguindo a regra: 3 times de 5 jogadores.

  *Exemplo:*
  ```
  /sortear
  ```

*Pagamentos*

- *`/pg`*
  - Informe o pagamento realizado por um jogador. *_(Se for uma pendência de uma pelada passada, informar a data do evento.)_*

  *Exemplo:*
  ```
  /pg 9
  /pg 9 16/01/2025
  ```
  1. Escolha a forma de pagamento dentre as opções apresentadas:
     1. Pix
     2. Dinheiro
     3. Cartão
     4. Cancelar

*Caixa*

- *`/caixa`*
  - Consulte o caixa de uma pelada passada ou da pelada atual. *_(Se deseja consultar o caixa de uma pelada passada, informar a data do evento)_*

  *Exemplo:*
  ```
  /caixa
  /caixa 16/01/2025
  ```
