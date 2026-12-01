# Studbook — plano de monetização P2E (haras, cavalos gênese e token)

## Contexto

O dono quer um jogo de blockchain "play to earn" de verdade: **vender haras**, **vender cavalos gênese** e **ter token próprio**. Informou que **já tem parecer jurídico** e que o jogo pode rodar e monetizar. O documento do Grok fica como referência, não como regra.

Este plano assume essa decisão e desenha a economia para que ela **se sustente**: o que derrubou Axie, StepN e Pegaxy não foi ter token, foi pagar recompensa emitida do nada, com um único lugar para gastar. Aqui a maior parte do que o jogador ganha vem do que outros jogadores pagaram.

O que o jogo já tem e será reaproveitado:

- **Corrida oficial ao vivo**, montada pelo jogador, com resultado decidido pelo servidor (0.63). É o que torna o ganho uma questão de habilidade e criação, não de sorteio.
- **Genética real** de desempenho e de aparência, com herança (0.65), e a **ficha oficial** como imagem do NFT (0.66).
- **Contratos** `HorseNFT` (ERC-721 com royalty), `CoveringToken` (ERC-1155), `HorseMarket`; mint simulado; vínculo de carteira; núcleo do token com 176 bits.
- **Sumidouros prontos**: manutenção, inscrição, cuidado na cruza (150/450), preparo (140), certificação (60), 5% do mercado. Hoje esse dinheiro é destruído; no plano, ele passa a ter dono.
- **Livro-caixa de partida dobrada** (`server/domain/ledger.mjs`), escrito e ainda não ligado.

O que falta e pesa (medido em 29/11): 20 contas, nenhuma verificada; cada conta numa sala só sua; 8 de 19 haras com saldo zero; salas rodando sozinhas com o jogador ausente; o cliente da corrida ao vivo recebe a projeção da corrida; estado dos mints só em memória.

## A economia

### Os ativos

| Ativo | Tipo | Para que serve |
|---|---|---|
| **$STUD** | Token ERC-20, oferta fixa de 1 bilhão | Moeda da Liga Oficial: inscrições, prêmios, aluguel de baia, serviços, cruzas, registro |
| **Cavalo registrado** | NFT ERC-721 | Único que corre na Liga Oficial e ganha $STUD. Gênese ou nascido de registrados |
| **Haras** | NFT ERC-721 | Baias, serviços e pista. É o negócio do investidor |
| **Cobertura** | ERC-1155 (já existe) | Direito de cruzar com um garanhão; o dono do garanhão vende |
| **GNS (₲)** | Off-chain, sem saque | Modo gratuito: aprende, cria e corre sem carteira. É a porta de entrada |

### Dois andares

- **Térreo, grátis (GNS):** o jogo de hoje. Ninguém precisa de carteira para jogar.
- **Liga Oficial ($STUD):** só cavalo registrado, alojado numa baia de haras. Reuniões com hora marcada, por classe, montadas ao vivo. Aqui se ganha e se gasta token.

A ponte entre os andares é o **registro**: um cavalo criado no térreo pode ser registrado pagando em $STUD (queimado), com limite por conta. GNS nunca vira $STUD.

### De onde vem o ganho do jogador (P2E)

| Fonte | Quem paga |
|---|---|
| **Prêmios das reuniões oficiais** | As inscrições dos próprios participantes (80% vira prêmio) |
| **Bônus da liga mensal** | Bolsa de recompensas do token, com teto |
| **Venda de potros e coberturas** | Outros jogadores |
| **Arrendar um cavalo** (o dono cede, o jóquei corre, dividem o prêmio) | O prêmio da corrida |

### Como o investidor de haras ganha

Todo cavalo registrado precisa de uma baia para correr na Liga. A baia é escassa: essa é a demanda.

1. **Aluguel de baia** por temporada, com preço definido pelo dono dentro de uma faixa.
2. **Taxa de cuidado na cruza** e **certificação** feitas no haras. (Preparo de potro não é vendido em $STUD: decisão do dono em 30/11/2026, para que ganho genético nunca seja comprado com o token. Ele continua existindo em GNS, no térreo.)
3. **Parte das inscrições** das reuniões que o haras sedia (tier grande).
4. **Revenda** do haras.

Divisão de cada pagamento: **70% dono do haras · 15% tesouraria do jogo · 10% queima · 5% bolsa de prêmios**. O Haras da Casa existe, com poucas baias e preço no teto da faixa, para que haras de jogadores sejam a melhor opção.

### O que protege o token

- **Prêmio pago por inscrição**, não por emissão. A emissão é só o bônus da liga.
- **Emissão amarrada à queima:** a liga do mês distribui o menor valor entre o teto do cronograma e o que foi queimado naquele mês (razão 1,0; era 1,5 até a decisão do dono em 30/11/2026).
- **Queima em cada uso:** registro (100%), cruza (50%), melhoria de haras (80%), 10% de toda inscrição e de todo serviço.
- **Oferta de cavalos sob controle:** égua com limite de potros na vida, garanhão com coberturas limitadas por temporada (o jogo já limita a 5), custo crescente por cruza, carreira com fim.
- **Classes por nível**, para que cavalo mediano também tenha corrida que pode ganhar.
- **Nada de palpite de espectador:** só quem inscreve cavalo concorre ao prêmio.

### Distribuição do $STUD (hipótese)

| Parcela | % | Regra |
|---|---|---|
| Recompensas de jogo | 30% | 5 anos: 45 / 75 / 75 / 60 / 45 milhões, limitado pela queima |
| Tesouraria | 20% | Multisig com atraso obrigatório |
| Equipe | 15% | 12 meses travado, 36 de liberação |
| Reserva | 15% | Travada 24 meses |
| Venda / apoiadores | 10% | Conforme o parecer |
| Liquidez | 5% | Pool com liquidez travada |
| Comunidade e testadores | 5% | Retroativo, com liberação gradual |

## O que será vendido

| Venda | Oferta (hipótese) | Preço (hipótese) | Observação |
|---|---|---|---|
| **Cavalos gênese** | 2.400: 300 por linhagem, em 3 raridades | US$ 25 / 60 / 150 | Lotes; teto por carteira; moldura de fundador; 2% de criador nos descendentes |
| **Haras pequeno** (6 baias) | 500 | US$ 150 | Primeiro lote |
| **Haras médio** (12 baias, pista de treino) | 150 | US$ 600 | Segundo lote |
| **Haras grande** (24 baias, sedia reuniões) | 30 | US$ 2.500 | Leilão |
| **Passe de temporada e cosméticos** | recorrente | R$ 14,90 / mês | Molduras, fundos e poses da ficha, sedas, brasão |

Receita da empresa: venda primária (80%; 20% para a bolsa de prêmios e liquidez), 5% do mercado e royalty de revenda (metade), 15% dos serviços de haras, passe e cosméticos (100%).

Se todos os lotes forem vendidos pelos preços acima, a venda primária soma cerca de US$ 370 mil (cavalos cerca de US$ 130 mil, haras cerca de US$ 240 mil). **Isso é o teto do desenho, não uma previsão:** hoje há 20 contas. Os lotes saem aos poucos, acompanhando a base.

**Raridade do gênese sem quebrar o jogo:** a raridade define aparência (pelagens diluídas, marcas), moldura e um piso de qualidade genética, com probabilidades publicadas. As classes da Liga impedem que o raro corra contra o comum.

## Etapas

### Etapa 1 — Fundação (pré-requisito técnico de qualquer token)

Com token sacável, cada falha vira dinheiro para quem trapaceia.

- **Corrida blindada:** o servidor deixa de enviar a projeção completa da corrida ao vivo e passa a mandar só alguns segundos à frente (`server/index.mjs` `liveAnswer`, `assets/race/scene.js`).
- **Contas verificadas:** provedor de e-mail (hoje `deliver()` só escreve no log), uma carteira por conta, prêmio anulado entre contas ligadas.
- **Livro-caixa ligado** (`server/domain/ledger.mjs`): todo movimento registrado e idempotente; estado dos mints gravado em disco.
- **Salas ociosas pausam** (`tick` / `rearm`): para de cobrar manutenção de quem está ausente.
- **Métricas:** retenção, razão saída ÷ entrada, contas ligadas.
- **Páginas legais** com os termos do parecer.

### Etapa 2 — Liga Oficial e haras, com token de teste

- **Mundo compartilhado:** reuniões oficiais com hora marcada, por classe, fora das salas individuais; inscrição e prêmio em $STUD de teste.
- **Haras como objeto do mundo:** tier, baias, tabela de preços, inquilinos, painel do dono. Os sumidouros de `assets/engine.js` (manutenção, `CARE_COST`, `PREP_COST`, `CERTIFY_COST`, `ENTRY_FEE`, `MARKET_RAKE`) passam a creditar o dono, usando o diário de transferências que já existe (`server/transfer-store.mjs`).
- **Arrendamento de cavalo** com divisão de prêmio.
- **Liga mensal** e troféus.

### Etapa 3 — Rede de teste (Polygon Amoy)

- Contratos novos: `StudToken` (ERC-20) e `HarasNFT`. `HorseNFT` ganha `tokenURI` apontando para a ficha oficial e para os metadados.
- Vínculo de carteira real, registro de cavalo, mercado com 5% + 2%, saque e depósito de $STUD de teste.
- Página de venda (lotes, lista de espera, teto por carteira), testada com valores sem valor.

### Etapa 4 — Auditoria e rede principal

- Auditoria externa dos contratos (regra do próprio projeto antes de dinheiro real).
- Venda do lote 1 de gênese e de haras pequenos.
- Lançamento do $STUD com a liquidez reservada; abertura da Liga Oficial valendo.

### Etapa 5 — Operação

- Lotes seguintes conforme a base cresce; haras médios e grandes; recompra com receita, se o parecer permitir; ajuste de taxas e emissão com os números reais.

## Riscos que continuam, mesmo com o parecer

- **Base pequena:** haras vendido sem inquilino é baia vazia, e token sem jogador não tem quem compre. O ritmo dos lotes precisa seguir os jogadores ativos.
- **Trapaça com valor:** bots, contas múltiplas e leitura da corrida. A Etapa 1 existe para isso.
- **Contratos não auditados:** `contracts/README.md` diz para não usar com valor real antes de auditoria.
- **Pressão de venda do token:** controlada pela emissão amarrada à queima e pelos prazos de equipe e reserva; não é eliminada.
- **Dependência de jogador novo:** o desenho evita (prêmio vem de inscrição), mas a venda primária é finita. A receita recorrente precisa cobrir o custo.

## Decisões do dono que travam etapas

1. Rede e moeda da venda: Polygon com USDC e Pix, ou outra.
2. Oferta e preços da tabela de vendas.
3. Distribuição do token e quem são os apoiadores.
4. O que o parecer jurídico permite sobre recompra, renda de haras e venda do token (preciso dos pontos principais para ajustar o desenho).
5. Quem faz a auditoria e o orçamento para ela.

## Primeiro passo de implementação

**Etapa 1, começando pela corrida blindada e pelo livro-caixa**, que são o que mais custa caro se ficar para depois.

Arquivos principais: `server/index.mjs` (`liveAnswer`, `tick`, `rearm`, `issueMints`, `deliver`), `assets/race/scene.js` e `assets/race/live.js` (tocar a corrida sem conhecer o final), `server/domain/ledger.mjs` e `db/schema.sql` (ligar), `assets/engine.js` (lançamentos por fonte e sumidouro), `assets/ui.js` (extrato), páginas legais e `server/public-files.mjs`.

## Verificação

- `npm test`: a resposta da corrida ao vivo nunca contém quadros além da janela; o resultado gravado continua igual ao da corrida montada; todo movimento fecha no livro-caixa; sala ociosa não avança nem cobra.
- Navegador, contra o servidor real: corrida oficial ao vivo do começo ao fim sem a projeção, no computador e no celular.
- Sonda nos dados restaurados de produção: nenhum saldo muda ao ligar o livro-caixa.
- A cada etapa: backup com restauração testada, CI verde e publicação com aprovação, como hoje.
