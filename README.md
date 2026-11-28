# Lance 5

Uma sala de leilão para montar os times de um campeonato de League of Legends entre amigos. Requer Node.js 22.12 ou mais recente.

## Jogar pela internet

Abra [Lance 5 na StayCloud](https://camp.srv1113578.stayx.cloud/). Em **Criar sala**, escolha um nome e o tipo de acesso. **Privada** é a opção padrão e pede senha. Uma sala **Aberta** aparece na lista pública durante as inscrições e aceita jogadores sem senha. Informe seu nick, Riot ID no formato `Nome#TAG` e lane principal. Você entra como organizador e já aparece na lista de jogadores. O sistema gera um código aleatório para compartilhar com a galera.

Pelo link de convite, informe seu nick e Riot ID no formato `Nome#TAG`. Você entra como Fill e o organizador pode ajustar sua lane. Também é possível usar a lista de **Salas abertas** ou entrar pelo código, com senha quando a sala exigir. Nesse fluxo, você escolhe a lane no cadastro e o Riot ID é opcional. O navegador guarda seu acesso à sala.

## Abrir a sala

```powershell
npm install
npm run build
npm start
```

Abra [Lance 5](http://127.0.0.1:4173/). As salas antigas com acesso por conta estão disponíveis em **Acessar salas antigas**. Esse fluxo usa `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY`, com `AUTH_REQUIRED=true` onde o login legado é obrigatório.

1. Em **Convidar**, use **Copiar link** para enviar o convite de cadastro. Quem recebe esse link pode entrar na sala. Para convidar pelo código em uma sala protegida, compartilhe também a senha. O navegador que criou a sala guarda o acesso de organizador.
2. Em **Times**, o organizador pode escolher **Criar time**, definir um capitão e selecionar um escudo das ligas ou enviar uma logo própria. Também é possível definir capitães pela coroa em **Jogadores**, cadastrar jogadores manualmente, adicionar fotos e editar lanes. Escolha pelo menos dois capitães para liberar o leilão. A permissão de lance é associada ao capitão escolhido.
3. Clique em **Sortear e iniciar**. A ordem fica oculta e o leilão revela os jogadores um por vez. Cada capitão recebe 25 moedas e pode arrematar até quatro jogadores. O lance começa em uma moeda, sobe de moeda em moeda ou mais e preserva uma moeda para cada vaga restante.
4. Cada lote começa com **10 segundos**. Os capitães dão lances na ordem da tela, da esquerda para a direita e depois de volta. Cada lance válido reinicia o relógio. **Passar a vez** avança a ordem e mantém o tempo restante. O organizador pode agir pelo capitão da vez.
5. Quando o relógio zera, o maior lance vence automaticamente. Se ninguém deu lance, o jogador vai por sorteio para um time com vaga, sem gastar moedas. Abra **Times** para ver as escalações. O organizador pode editar o nome e o escudo de cada time pelo lápis, inclusive depois do leilão.

Na tela do leilão, ative **Som** para ouvir o início dos lotes, os lances, os últimos três segundos e o resultado. A preferência fica salva no navegador.

O servidor guarda salas e fotos em `.data/`. Para compartilhar na mesma rede, copie `.env.example` para `.env`, altere `HOST` para `0.0.0.0` e reinicie. Abra a sala pelo IP do computador na rede antes de copiar os convites. Para amigos fora da rede, execute o servidor em um endereço acessível ao grupo e use armazenamento persistente.

## Riot API e OP.GG

Os ícones de Top, Jungle, Mid, ADC e Suporte são da série Gold do pacote de posições ranqueadas distribuído pela Riot Games. [Arquivos oficiais para desenvolvedores](https://developer.riotgames.com/docs/lol#working-with-lol-apis_icons-and-emblems)

O Fill usa o ícone Specialist. [League of Legends Wiki](https://wiki.leagueoflegends.com/en-us/images/Specialist_icon.png)

Use **Buscar ícone** com o Riot ID completo, como `Nick#TAG`, para importar a imagem oficial do perfil brasileiro pelo Data Dragon. Com uma `RIOT_API_KEY` válida no `.env`, a busca dá preferência à API da Riot. Quando a chave está ausente, expirada ou o serviço está indisponível, o OP.GG MCP localiza o perfil. [Riot Developer Portal](https://developer.riotgames.com/docs/portal#api-keys) · [Documentação de League of Legends](https://developer.riotgames.com/docs/lol)

Depois de cadastrar um jogador com Riot ID, abra o perfil na lista de jogadores para consultar as filas ranqueadas, o histórico de elo, os campeões da temporada e até 20 partidas recentes com placar detalhado. A ficha mostra os dados disponíveis no MCP oficial do OP.GG para o servidor BR. O botão **Abrir no OP.GG** leva ao perfil completo no site. [OP.GG MCP](https://op.gg/pt/open-source/opgg-mcp)

Para trabalhar no código, use `npm run dev`. Rode `npm test` para verificar o servidor.

## Publicação automática

Cada push na `main` inicia a publicação. O GitHub Actions roda `npm ci`, testes e build antes de enviar o pacote à VPS por SSH. O servidor verifica o commit, a saúde do contêiner e a página antes de concluir a publicação. Em caso de falha, o script restaura a instância anterior.

A configuração do Supabase Auth e do Traefik está em `ops/`. A VPS guarda a configuração em `/srv/resenha-draft/shared/.env` e as salas e fotos em `/srv/resenha-draft/shared/data`. O Supabase Auth usa um banco PostgreSQL e um volume dedicados ao campeonato.
