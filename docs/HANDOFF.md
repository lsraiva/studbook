# Studbook — continuidade em outro modelo

**Publicado:** https://studbook.fly.dev (app `studbook`, conta Fly paga do proprietário, região gru). **Mudou em 2026-12-03:** o app `studbook-luann` (gru) ficava numa conta em período de teste, que terminou e tirou a produção do ar; os dados foram restaurados do backup `20261202T222546Z` no app `studbook`, e o que foi jogado entre esse backup e a queda ficou no volume da conta antiga. Os dados que o app `studbook` tinha antes (0.40, 10 contas, 25/11) estão guardados em `studbook-backups/ams-old-20261203T154510Z` no computador do proprietário. No mesmo dia a máquina saiu de Amsterdã para São Paulo: volume novo `vol_4y8mwoepjwg3m5jr` em gru, com os dados do backup `20261203T155747Z` (tirado em manutenção, hashes iguais nas duas máquinas). O volume antigo de Amsterdã foi apagado a pedido do proprietário; o que havia nele está nos backups locais `20261203T155747Z` e `ams-old-20261203T154510Z`. O token de deploy fica num arquivo fora do repositório, na máquina do proprietário; nunca em texto no chat ou no código. Ver `/api/health` e [RELEASE-0.41](execution/RELEASE-0.41.md) (inclui a migração de 2026-11-26). O app antigo `studbook` parou quando o trial da conta original acabou. Publicar só com `npm run deploy:fly` (lê o app do `fly.toml`) a partir de `main` limpa, depois de backup verificado.

**Na main (PRs #3 e #4):** F1-06, F1-07, F2-01 (sem efeito em produção) e motor de corrida F4 (não ligado). Ver `docs/execution/STATUS.md`, `F2-SCHEMA.md` e `F4-RACE-ENGINE.md`. Variáveis opcionais: `AUTH_IP_LIMIT` (60), `LOGIN_FAIL_LIMIT` (5), `AUTH_WINDOW_MS` (15 min), `CODE_ATTEMPTS` (5).

## Pedido do proprietário

Continuar o Studbook existente, economizando créditos e sem recomeçar o projeto. O proprietário autorizou publicar a página de entrada e a prévia 3D no Fly. Não autorizou compras externas de assets, dinheiro real, mainnet ou criação indiscriminada de infraestrutura.

## Onde trabalhar

- Repositório: https://github.com/lsraiva/studbook
- Produção: https://studbook.fly.dev
- GitHub Pages de referência: https://lsraiva.github.io/studbook/
- **Motor de corrida (desde a 0.56):** `STUDBOOK_RACE_ENGINE = 'causal'` no `fly.toml` faz os resultados oficiais saírem do motor causal (`params/2`). Para voltar: trocar para `'legacy'` e publicar. Apagar a linha não desfaz, porque cada sala guarda o motor em uso. Ver [RELEASE-0.56](execution/RELEASE-0.56.md).
- **Corridas oficiais ao vivo (desde a 0.63):** quando o relógio de uma reunião zera com um jogador inscrito esperando na sala de espera, a sala vai para a largada (`state.post` guarda a semente), a corrida é disputada no relógio do servidor (`GET /api/race/live`, `POST /api/race/live/order`) e o resultado sai dessa mesma corrida com as ordens dadas. Sem ninguém esperando, a reunião fecha na hora, como antes. Durante a corrida a sala recusa qualquer outra ação. Não publique nem reinicie com uma corrida em andamento sem necessidade: a sala é fechada no piloto automático a partir da semente salva. Ver [RELEASE-0.63](execution/RELEASE-0.63.md), incluindo os limites a resolver antes de dinheiro real.
- **Aparência hereditária (desde a 0.65):** pelagem, diluição, marca da cara e meias são genes (`horse.look`, 4 loci) que o potro herda do pai e da mãe; ficam em 16 bits do núcleo do token (`look`). Cavalos nascidos antes não guardam genes: os genes deles são derivados, sempre do mesmo jeito, da aparência que o id já dava (`legacyLook` em `assets/phenotype.js`), que por isso **nunca pode mudar**. A página recebe só o que aparece (`view.looks`), nunca os genes. Ver [RELEASE-0.65](execution/RELEASE-0.65.md).
- **Monetização (decisão do dono em 2026-11-29):** jogo P2E com token próprio ($STUD), venda de haras e de cavalos gênese; GNS continua grátis, off-chain e sem saque. Plano aprovado em [MONETIZATION-PLAN](MONETIZATION-PLAN.md), em etapas: 1 fundação, 2 Liga Oficial e haras com token de teste, 3 rede de teste, 4 auditoria e rede principal. O dono informou ter parecer jurídico. **Continua valendo:** auditoria dos contratos e nova autorização explícita antes de rede principal ou dinheiro real.
- **Corrida ao vivo cega e salas que esperam (desde a 0.67):** o servidor conta à tela só alguns segundos da corrida oficial à frente de agora (`liveWindow`, `LIVE_AHEAD_MS`), nunca a chegada; sala com um só humano para quando ele some por `ROOM_IDLE_MS` (15 min) e recomeça o relógio quando volta. Ver [RELEASE-0.67](execution/RELEASE-0.67.md).
- **Livros e métricas (desde a 0.68):** todo movimento de saldo passa por `book()` em `assets/engine.js`; **nunca altere `guineas` diretamente** (um teste lê o código e falha). `stable.books` guarda totais por tipo e temporada; `booksBalance` confere. Métricas do operador só na máquina: `fly ssh console -a studbook -C "wget -qO- http://127.0.0.1:8080/api/metrics"`. O estado dos mints fica em `mints.json`. Ver [RELEASE-0.68](execution/RELEASE-0.68.md).
- **O mundo acima das salas (desde a 0.69, desligado por padrão):** `server/world.mjs` guarda o $STUD de teste, os haras e os cavalos registrados para a Liga; só existe com `STUDBOOK_WORLD=test`. Todo movimento do token passa por `move` entre contas nomeadas e a soma de todas é sempre zero (`audit`); o servidor não grava um mundo que não fecha. Ver [RELEASE-0.69](execution/RELEASE-0.69.md).
- **Liga Oficial (desde a 0.70, dentro do mundo):** `server/league.mjs` cuida de reuniões por classe a cada 15 min, inscrição em $STUD de teste, bolsa (80% das inscrições mais subsídio da bolsa de prêmios) e pontos do mês; a corrida é ao vivo, pelo mesmo caminho da corrida oficial das salas. Reunião encontrada na largada após reinício é cancelada e as inscrições voltam. Ver [RELEASE-0.70](execution/RELEASE-0.70.md).
- **Cuidado na cruza (desde a 0.71, dentro do mundo):** segundo serviço pago ao dono de haras. `World.payCare` cobra a taxa do haras onde a égua registrada está (faixa 30–150, divisão 70/15/10/5) e `World.bornRegistered` registra o potro seguinte sem taxa, "ao pé da mãe" (linha em `stalls` com `atFoot`, sem ocupar baia). O servidor procura esses potros a cada `GET /api/world`. `world.registry` guarda todo cavalo já registrado e como. Ver [RELEASE-0.71](execution/RELEASE-0.71.md).
- **Arrendamento (desde a 0.72, dentro do mundo):** `server/lease.mjs` (puro). O dono oferece um cavalo registrado com a parte de quem monta (20–70%); outro jogador arrenda por 7 dias sem custo, inscreve e monta; `League.settle` divide o prêmio pela parte gravada na inscrição (`entry.ownerId`, `entry.share`). O cavalo continua no pátio e na baia do dono: no servidor, `leagueField` busca o cavalo pelo dono e o corre em nome de quem monta. Ver [RELEASE-0.72](execution/RELEASE-0.72.md).
- **Prêmio do mês (desde a 0.73, dentro do mundo):** única emissão de token para jogo. `League.closeMonth` roda no tick: quando o mês (UTC) vira, paga aos 10 primeiros haras da tabela, na proporção dos pontos, o menor valor entre o teto (`MONTH_CAP`, 10.000 em escala de teste) e 1,5 vez o queimado no mês. Sai da conta `rewards` (negativa, como a torneira); `World.supply` informa `emitted`. `world.league.season` guarda o mês em jogo e a queima no início dele. Ver [RELEASE-0.73](execution/RELEASE-0.73.md).
- **Certificado (desde a 0.74, dentro do mundo):** terceiro serviço do haras. `World.certify` cobra a taxa do haras (faixa 20–100, divisão 70/15/10/5) e grava em `world.registry[cavalo].cert` a ficha que o servidor lê do cavalo: nota, classe, idade e três melhores pistas. Aparece para o dono e no mercado de arrendamento; não altera o cavalo. **Preparo de potro não será oferecido em $STUD** (decisão do dono, 30/11/2026): na sala ele aumenta um traço do potro por guinéus, e ganho genético não deve ser comprado com o token. Vale como regra para qualquer serviço futuro: nada pago em $STUD altera genes, nota ou resultado de um cavalo. Ver [RELEASE-0.74](execution/RELEASE-0.74.md).
- **Troféus (desde a 0.75, dentro do mundo):** `League.settle` e `League.closeMonth` gravam em `world.league.trophies` a primeira e a quinta vitória de um cavalo, a vitória de um nascido registrado e o pódio do mês; `world.league.harasWins` conta vitórias por haras. Não movem token nem alteram cavalo. Com isso a Etapa 2 está completa. Ver [RELEASE-0.75](execution/RELEASE-0.75.md).
- **Decisões do dono em 30/11/2026 (base da Etapa 3):** distribuição do token e ofertas de gênese e haras conforme `docs/MONETIZACAO-PROJETO.md` (seção 12); taxas em dólar pagas em $STUD; prêmio do mês com razão 1,0 (0.76, era 1,5); a carteira que publica na rede de teste é do dono, e a chave nunca passa pelo assistente nem pelo repositório. Ver [RELEASE-0.76](execution/RELEASE-0.76.md).
- **Etapa 3, contratos (escritos, não publicados em rede nenhuma):** `contracts/StudToken.sol` (1 bilhão cunhado uma vez nas sete parcelas, sem função de cunhagem, queima contada), `contracts/RewardsVault.sol` (paga o prêmio do mês, limitado ao menor entre o teto do cronograma e a queima desde o último pagamento), `contracts/HarasNFT.sol` (tiers com oferta fixa 500/150/30) e `tokenURI` no `HorseNFT`. Testes Foundry em `contracts/Stage3.t.sol`, rodados no job `contracts` do CI. Falta: contrato de custódia (depósito e saque), venda primária, documentos de metadados, e a publicação na Amoy pela carteira do dono. Ver `contracts/README.md`.
- **Estudo da economia (1/12/2026):** `docs/ESTUDO-ECONOMIA.md`, com o modelo em `tools/economy-sim.mjs` (`npm run economy`) e testes em `tests/economy.test.mjs`. Conclusões que pedem decisão do dono antes de mexer no relógio dos cavalos: o haras só é bom investimento se a venda acompanhar a ocupação; o aluguel padrão está alto para o jogador; o arrendamento não compensa para quem monta; o prêmio do mês concentra em 10 contas; a Liga comporta 768 largadas por dia; gênese e token não têm, hoje, o que sustente o preço.
- **Câmera e escolha do cavalo (0.77):** a câmera da corrida acompanha o cavalo que o jogador monta (`RaceScene.focusOf`), não mais o líder; com mais de um corredor próprio o jogador escolhe qual montar até dar a primeira ordem (`chooseRide`, `lockRide`). O servidor não mudou: ele já prendia o jóquei ao cavalo da primeira ordem. Ver [RELEASE-0.77](execution/RELEASE-0.77.md).
- **Documento de referência da economia (1/12/2026):** `docs/ECONOMIA-DO-ECOSSISTEMA.md` explica os dois andares, cada fluxo de dinheiro com sua divisão, o haras, o cavalo, o token e a receita, com etiqueta de estado em cada regra (no ar, contrato escrito, decidido, proposto). Ao mudar uma constante de `server/world.mjs`, `server/league.mjs` ou `server/lease.mjs`, atualizar esse documento.
- **Carreira na Liga (0.78):** o cavalo registrado, com baia paga, fica `away` no motor (`leagueAway`, só chamado pelo servidor): não envelhece, não corre na sala, não cruza e não custa manutenção. `syncLeagueHorses` no servidor reconcilia cada cavalo com o mundo a cada tick. A carreira é contada em largadas (`League.startsLeft`, um ano a cada 6); ao voltar para casa os anos são gravados na idade uma única vez (`registry.yearsHome`). Cavalo não registrado se comporta exatamente como antes, provado nos dados de produção. Ver [RELEASE-0.78](execution/RELEASE-0.78.md) e o plano em `docs/PLANO-DO-APP.md`.
- **Uma corrida por classe em cada horário, e divisões (0.79):** `League.ensureMeetings` cria três reuniões por horário (`L<horário>-<classe>`); um haras inscreve um cavalo por horário; `League.divide` reparte uma reunião com mais de 8 inscritos em corridas próprias (`.2`, `.3`), e `League.divisionFor` acha a divisão de um jogador. O painel mostra só as reuniões das classes do jogador. Ver [RELEASE-0.79](execution/RELEASE-0.79.md).
- **Correções do QA rodada 10 (0.81):** uma cobertura comprada entre salas leva o registro do garanhão para o arquivo (`state.gone`, marcado `foreign`) da sala de quem compra (`archiveSire` no motor, chamado por `buyAcrossRooms`); `repairForeignStraws` conserta na partida do servidor as que vieram sem. Botão que gasta pede dois toques (`confirmPay` / `payButton` em `assets/ui.js`): os testes de navegador precisam clicar duas vezes. O painel da Liga só é redesenhado quando o HTML muda e devolve as escolhas dos formulários. Égua cruza a partir de `MARE_MIN_AGE` (2). A revelação do potro guarda todos os momentos já mostrados (`seenFoals`). Do mesmo relatório ficaram abertos: R10-21 (tokens voltando a sem carteira após reinício), R10-24 (entrar na sala de outro jogador), R10-11 (tempos negativos no registro da corrida).
- **Telas da Liga (0.82):** a Liga e os haras têm aba própria (`#league`, `#haras`), oferecidas só onde o servidor tem a Liga; a Carteira (`#ledger`) abre com os dois saldos e um extrato único. `renderWorld` desenha `#world` e `#world-haras` (classe `.world-host`, cada um só quando muda); `renderWallet` desenha `#wallet` e `#statement-stud`, online e offline. Os testes de navegador abrem `/play#league` ou `/play#haras` conforme o que testam. Da rodada 11 do QA ficaram: atributos do cavalo na espera e na corrida, filtros nos mercados, menu de celular, conta e perfil.
- **Painel da Liga para o operador (0.83):** `server/league.mjs` escreve um livro diário em `world.league.days` (60 dias): reuniões corridas, canceladas e vazias, largadas que correram e que se perderam, inscrições, prêmios e a parte de cada jogador. `League.report` e `League.allTime` alimentam a seção `league` de `/api/metrics` (só de dentro da máquina). Para ler em português, com os dois critérios de saída da Fase 1: `fly ssh console -a studbook -C "wget -qO- http://127.0.0.1:8080/api/metrics" | node tools/league-report.mjs`. O livro começou vazio em 2026-12-03; os critérios de 30 dias só valem depois de um mês de registro.
- **Itens abertos do QA rodada 10 (0.84):** um cavalo que chega a uma conta com carteira já nasce `pending` em `issueMints` (antes ficava `unclaimed` para sempre), e `/api/mints` emite a intenção de um cavalo recém-comprado na hora. A mesa online mostra o código da sala (`#table-online`) e a recusa de troca fica na página; `planRoomTransfer` diz em que temporada e reunião cada sala está. A regra não mudou: só troca de sala quem está no mesmo ponto do calendário; alinhar relógios mexeria na idade dos cavalos e é decisão do dono. Os colocados de uma corrida levam `behindLengths` na visão (o número cru da corrida causal é negativo e não é tempo).
- **Corrida, atributos e celular (0.85):** ao fim de uma corrida a cena ganha a classe `finished` (`assets/race/scene.js`): as rédeas saem e os botões laterais vão para baixo do resultado. `traitBars` mostra nome e número de cada atributo; `horseType` diz velocista, fundista ou equilibrado; `horseBrief` é o cartão do cavalo na espera da corrida oficial. No celular (até 640 px) `#tabs` é uma barra fixa no rodapé com quatro telas (`PHONE_MAIN`) e o botão `#tab-more`, que abre `#more-sheet` com as demais, o som e a saída da conta. **Teste de navegador em largura de celular que precise de uma tela fora da barra abre o `#tab-more` primeiro.** Teste de largura sempre com o jogador logado também: o cabeçalho de quem está online é mais largo que o offline.
- **Mercados, conta e glossário (0.86):** os dois mercados têm barra de filtros (`marketFilters`, `marketPick`, `marketFilterBar` em `assets/ui.js`; hosts `#filter-studs` e `#filter-horses`, montados uma vez para não perder o que se digita). `#account-online` na Carteira mostra e-mail, nome do estábulo, troca de senha e saída; `POST /api/password` pede a senha atual e encerra as outras sessões da conta. **Trocar e-mail não existe:** depende de e-mail de verdade (Fase 3, provedor a contratar com aprovação do dono). O glossário do rodapé explica as palavras da Liga. Da rodada 11 do QA ficaram de fora: histórico de preços, avatar, idioma, perfil público, estatísticas e tutorial guiado.
- **A máquina de produção é desligada a cada 5 minutos (visto em 2/12/2026).** Os registros da Fly dizem: `Trial machine stopping. To run for longer than 5m0s, add a credit card`. A conta está em período de teste; a máquina reinicia a cada 5 minutos, religada pelo próximo acesso. Efeitos: toda reunião da Liga que está na largada no momento do reinício é cancelada (com devolução das inscrições), a corrida ao vivo de uma sala é interrompida, e o `uptime` do `/api/health` nunca passa de 300 s. Não é defeito do código e não se resolve com código: depende de o dono cadastrar um meio de pagamento na Fly, o que é contratação de infraestrutura e exige a aprovação dele.
- `GET /api/health` público mostra só `ok`, `version` e `maintenance` (desde a 0.51). A revisão e o número de contas só respondem de dentro da máquina: `fly ssh console -a studbook -C "wget -qO- http://127.0.0.1:8080/api/health"`. Não assuma que HEAD e produção são iguais.
- Trabalho desta linha começou no PR #2, branch `fix/foundation-gates-20261123`. Verifique estado atual do PR/branches antes de continuar.

## Arquitetura real

Aplicação Node 22, módulos JavaScript, HTML/CSS, sem framework obrigatório e sem build de frontend principal. Fly atende API e arquivos públicos. `assets/engine.js` é a regra, `assets/ui.js` é a interface, `server/index.mjs` contém API/contas/calendário. Dados ainda ficam em JSON no volume `/data`; Postgres NÃO foi implementado.

O renderer 3D usa Three.js. Fonte em `visual-source/`; build `npm run build:visual`; artefatos servidos em `horse-3d.html`, `assets/horse-viewer-v032.*` e `assets/models/`. O build do Docker recebe COMMIT_SHA e o expõe em `/api/health` para rastreabilidade.

## O que já existe

- Correções de clique duplicado, calendário autoritativo e reset online proibido.
- Allowlist de arquivos públicos, proteção contra traversal/symlink e testes.
- Correções de overflow mobile e testes Playwright.
- Transferências elegíveis de estábulo preservam saldo/IDs/genoma/cobertura por journal durável de um único escritor. Leia `docs/execution/ROOM-TRANSFER.md` antes de mexer.
- Página de entrada `welcome.html`, com CTAs para jogar e abrir 3D. No Fly, `/` abre essa página; `/play` ou `/index.html` abre o jogo; `/horse-3d` ou `/horse-3d.html` abre a prévia.
- Botão no estábulo envia o ID do cavalo ao viewer. No online, os dados vêm de `/api/me` autenticado; no offline, são explicitamente dados de demonstração. Tokens NÃO vão na URL.
- O modelo 3D ainda é compartilhado entre os cavalos. Não alegar que cada NFT já possui aparência genética única.
- Dois perfis: Leve 8,91 MB (1K) e Alta 18,44 MB (2K). Rig de 116 ossos, seis movimentos e morph Original/Estudo.
- O modelo tem base de cavalo de tração com refinamento conservador; ainda não é um puro-sangue final. Performance em hardware físico não foi certificada.
- Nada de corrida 3D ao vivo integrado ainda. A corrida atual do jogo é resolvida pelo motor existente e apresentada em replay.

## Testes e comandos

```text
npm ci
npm test
npx playwright install chromium
npm run test:browser
npm run contracts
npm run build:visual
```

`npm test` inclui regras, packing, UI, carteira simulada, servidor, transferências e falhas de storage. CI também testa navegador e compila contratos. Compilar não equivale a auditoria EVM.

Para rodar: `node server/index.mjs` (API + site) ou `node tools/serve.mjs` (somente demo estática). Não colocar fixtures no volume real. `STUDBOOK_MAINTENANCE=1` pausa POSTs e o scheduler para validação/restauração isolada; não deixe ligado em produção por engano.

## Proteção dos dados e deploy

Antes desta publicação foi criado backup cifrado AES-256-GCM fora do Fly e testada a restauração local com os arquivos do aplicativo. Foram encontrados 6 usuários e 5 estábulos/salas; uma conta já estava sem sala antes da alteração. Não recriar nem apagar patrimônio automaticamente para esconder esse estado legado.

Backup cifrado: https://d2ol7oe51mr4n9.cloudfront.net/user_3KyFSDOS9fOAEJYue9ZEhXEnxpo/bc7fadb9-d8d9-40d6-8e0c-96e385f3a578.zip
A chave está sob um secret do Fly chamado `STUDBOOK_BACKUP_KEY_20261124`, não neste documento. O ZIP não contém a chave. Restaurar primeiro em diretório/ambiente isolado; nunca sobrescrever `/data` sem novo backup e conciliação.

Topologia observada: uma máquina shared CPU, 256 MB, região ams, volume criptografado de 1 GB. Não aumentar recursos nem criar réplica/serviços pagos sem orçamento aprovado. O journal atual depende de um único processo escritor; não escalar horizontalmente antes do Postgres.

## Plano completo e tarefas

Veja `docs/execution/PLAN-INDEX.md`, `docs/execution/STATUS.md` e os documentos completos vinculados ali. São 10 fases F0–F9 e 61 tarefas; não trate toda a F1 ou F3 como concluída.

Próximas prioridades:
1. Conferir o deploy real e o fluxo entrar -> estábulo -> 3D -> voltar em aparelhos físicos.
2. Revisar detalhes da entrada/estábulo com feedback do proprietário, sem novas gerações desnecessárias.
3. F1-06/F1-07: rate limit de autenticação, recuperação de senha/email real, tratamento de falhas de gravação e isolamento cloud/offline.
4. F2: Postgres, ownership global, ledger/transações/idempotência/outbox, importação reconciliada e réplica antes de dinheiro real.
5. F3: silhueta atlética final, identidade visual por animal e LOD/performance física. Licença dos modelos continua aplicável.
6. F4/F5: motor de corrida contínuo e determinístico, posições/fadiga/tática/ultrapassagem; chegada determina resultado. Só depois apresentação completa na pista.
7. F6: multiplayer live com reconnect/fencing/snapshots. Liga por prazo usa estratégias fechadas e não dá vantagem oculta por presença online.
8. F7: alpha com jogadores, carga, recuperação e observabilidade.
9. F8/F9: testnet, reconciliação e auditoria externa; mainnet/dinheiro real exigem nova autorização.

## Regras que não devem mudar silenciosamente

Preservar criação/genética/pedigree e o plantel existente. Mercado em GNS com taxa de 5%; beneficiário do royalty de criação de 2% definido pelo dono da égua no parto; claim de 12 meses para elegíveis sem carteira, com política detalhada antes da ativação. Não prometer valorização financeira.

A licença do modelo 3D permite uso dentro do projeto, não revenda do GLB como asset/NFT isolado nem falsa autoria. Leia `assets/models/NOTICE.txt`. A licença MIT do código não substitui a do modelo.

## Acessos

O proprietário forneceu credenciais temporárias na conversa e deve revogá-las/substituí-las. NÃO copie chaves de histórico, documentos ou prompts. Use integração segura/segredos de escopo mínimo. Nenhuma credencial é necessária para ler este repositório público e executar testes locais.

## Prompt para entregar ao próximo modelo

“Continue o Studbook em https://github.com/lsraiva/studbook. Leia primeiro docs/HANDOFF.md, docs/execution/STATUS.md e PLAN-INDEX.md. Confira HEAD, PRs e /api/health antes de alterar. Reaproveite código, assets e testes; não recomece nem declare plano como implementação. Trabalhe em lotes pequenos, preserve dados e respeite os gates do plano. Não faça compras, migrações ou novas operações financeiras sem aprovação. Quero gráficos 3D de realismo estilizado premium e corrida causal ao vivo, mantendo o jogo de criação. Relate resultados e bloqueios de forma curta, com economia de tokens.”
