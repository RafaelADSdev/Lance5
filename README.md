<div align="center">
  <img src="public/lance5-mark.png" width="72" height="72" alt="" />
  <h1>Lance 5</h1>
  <p><strong>Monte os times da sua resenha de League of Legends em um leilão ao vivo.</strong></p>
  <p>
    <a href="https://camp.srv1113578.stayx.cloud/"><strong>Abrir o Lance 5</strong></a>
    · <a href="#como-jogar">Como jogar</a>
    · <a href="#rodar-localmente">Rodar localmente</a>
  </p>
</div>

![Leilão do Lance 5 com jogador em destaque, maior lance, cronômetro, escalações e resultados dos lotes](docs/auction-preview.webp)

*Leilão de exemplo com participantes fictícios.*

## Como jogar

1. **Crie a sala.** Escolha um nome e a visibilidade. Cadastre seu nick, Riot ID no formato `Nome#TAG` e lane principal. Você entra como organizador e já aparece na lista de jogadores.
2. **Chame a galera.** Sala **Aberta** aparece no diretório durante as inscrições e aceita entrada sem senha. Sala **Privada** pede senha para entrar pelo código. Pelo link de convite que o organizador copia em **Convidar**, basta preencher nick e Riot ID. Quem entra por esse link começa como Fill e pode ter a lane ajustada pelo organizador.
3. **Defina os capitães.** Em **Jogadores**, cadastre a galera e use a coroa para marcar os capitães. Em **Times**, crie equipes com escudos da LPL, LCK, LEC, CBLOL, LCS e APAC, ou envie uma imagem própria. Para iniciar, a sala precisa de pelo menos dois capitães, um jogador para leiloar e vagas para todos.
4. **Faça o draft.** Clique em **Sortear e iniciar**. Depois do último lote, abra **Times** para ver as escalações, os preços pagos e o saldo dos capitães. O organizador pode editar o nome e o escudo das equipes pelo lápis, inclusive depois do leilão.

Quem entra pelo código, pelo diretório ou pelo link comum da sala escolhe a lane no cadastro. Nesses caminhos, o Riot ID é opcional. O navegador guarda o acesso, inclusive o de organizador.

## Regras do leilão

| Regra | Como funciona |
| :--- | :--- |
| **50 moedas por capitão** | O lance começa em 1 moeda. O teto reserva 1 moeda para cada vaga que sobraria no time após a compra. |
| **5 jogadores por time** | Cada equipe tem um capitão e até quatro jogadores selecionados no leilão. |
| **Fila sorteada** | A ordem fica oculta. O leilão revela um jogador por vez. |
| **10 segundos por lote** | Cada lance válido reinicia o relógio. **Passar a vez** avança a ordem sem reiniciar a contagem. |
| **Turnos em ida e volta** | Os capitães seguem a ordem da tela, da esquerda para a direita e de volta. O organizador pode agir pelo capitão da vez. |
| **Arremate ou segunda chance** | Quando o tempo acaba, o maior lance vence. Sem lances na primeira vez, o jogador volta para o fim da fila. Se ficar sem lances de novo, vai por sorteio para um time com vaga, por 0 moedas. |

O botão **Som** no placar ativa os efeitos dos lances, dos últimos três segundos e dos resultados. A preferência fica salva no navegador. Quando o leilão de uma sala aberta começa, ela sai do diretório e o link continua disponível para quem quiser acompanhar como espectador.

## Riot ID e perfil no OP.GG

- Ao criar uma sala ou entrar com um Riot ID do servidor BR, o Lance 5 busca o ícone do perfil em segundo plano após o cadastro. O organizador também pode usar **Buscar ícone** ao cadastrar ou editar um jogador. A busca dá preferência à Riot API quando há uma chave válida, usa o OP.GG quando a chave está ausente ou a Riot está indisponível e carrega o ícone pelo Data Dragon. [Riot Developer Portal](https://developer.riotgames.com/docs/lol)
- Abra o perfil de um jogador cadastrado para ver as filas ranqueadas, o histórico de elo, os campeões da temporada e até 20 partidas recentes com placar detalhado, conforme os dados disponíveis. O botão **Abrir no OP.GG** leva ao perfil completo. [Documentação do OP.GG MCP](https://github.com/opgginc/opgg-mcp/blob/main/README.pt-BR.md)
- As cinco rotas usam os ícones Gold da Riot. O Fill usa o ícone Specialist. [Ícones de posições da Riot](https://developer.riotgames.com/docs/lol#working-with-lol-apis_icons-and-emblems) · [Specialist na League of Legends Wiki](https://wiki.leagueoflegends.com/en-us/File:Specialist_icon.png)

## Rodar localmente

Você precisa do **Node.js 22.12 ou superior** e do **npm**.

```sh
git clone https://github.com/RafaelADSdev/camp.git
cd camp
npm ci
npm run dev
```

Abra o endereço que o Vite imprimir no terminal, normalmente [http://localhost:5173/](http://localhost:5173/). O Vite encaminha as chamadas da interface para a API Node.js.

| Comando | O que faz |
| :--- | :--- |
| `npm run dev` | Inicia a interface e reinicia a API quando os arquivos do servidor mudam. |
| `npm test` | Roda os testes automatizados do servidor. |
| `npm run build` | Gera a interface compilada em `dist/`. |
| `npm start` | Serve a interface compilada e a API em [http://127.0.0.1:4173/](http://127.0.0.1:4173/) com a configuração padrão. |

### Configuração opcional

O fluxo por código e convite funciona com os padrões do projeto. Para personalizar a instalação, copie o [`.env.example`](.env.example) para `.env`.

| Variável | Uso |
| :--- | :--- |
| `HOST` e `PORT` | Endereço e porta da API Node.js. Os padrões são `127.0.0.1` e `4173`. |
| `ROOM_DATA_DIR` | Diretório de salas e fotos. O padrão é `.data/`. |
| `RIOT_API_KEY` | Chave opcional para a busca de perfis pela Riot API. Fica no servidor. |
| `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` | Habilitam o login em **Acessar salas antigas**. Use `AUTH_REQUIRED=true` nas instalações que exigem autenticação nesse fluxo legado. |

Para jogar com amigos na mesma rede, defina `HOST=0.0.0.0`, rode `npm run build` e `npm start`, e abra o endereço da máquina na rede antes de copiar os convites.

## Estrutura do projeto

A interface em **React** consulta o estado da sala pela API HTTP. O servidor **Node.js** valida os turnos, controla o cronômetro e encerra os lotes mesmo sem espectadores conectados. As salas e os arquivos enviados ficam em disco. O **Supabase Auth** atende ao acesso por conta das salas antigas.

| Caminho | Conteúdo |
| :--- | :--- |
| [`src/`](src/) | Portal, cadastro, placar, jogadores, times e perfis. |
| [`server/`](server/) | Rotas HTTP, salas, regras do leilão, integrações e testes. |
| [`public/`](public/) | Identidade visual, arte do portal e escudos. |
| [`ops/`](ops/) | Configuração do Supabase Auth e do Traefik. |

## Publicação na VPS

Cada push na `main` dispara o [workflow de publicação](.github/workflows/deploy.yml). O GitHub Actions instala as dependências, roda os testes e compila a interface antes de enviar a versão para a StayCloud. O [script de deploy](scripts/deploy-vps.sh) testa a nova versão e confere o HTML e o commit em `/api/health`. Se a troca falhar, ele restaura a instância anterior.

As salas e as fotos ficam no volume persistente da aplicação. O PostgreSQL atende ao Supabase Auth, provisionado separadamente da publicação do código.

---

Projeto de comunidade. League of Legends e os ícones de rota pertencem à Riot Games. Os escudos pertencem às respectivas equipes.
