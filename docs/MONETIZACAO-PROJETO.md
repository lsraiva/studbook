# Studbook — projeto de monetização

Versão para análise · 30/11/2026 · escrito a partir do jogo como ele está hoje (produção na 0.68; 0.69 e 0.70 em revisão)

> **Como ler os números.** Tudo o que está marcado como *hipótese* é ponto de partida para calibrar, não previsão. O que está marcado como *construído* existe no código e foi testado. Nada aqui é promessa de retorno.

---

## 1. Resumo

O Studbook passa a ter dois andares:

- **Térreo, grátis.** O jogo de hoje: criar, correr e negociar com guinéus (₲), sem carteira. É a porta de entrada e continua sem saque.
- **Liga Oficial.** Cavalos registrados como NFT, alojados em haras, correndo reuniões com hora marcada e prêmio em **$STUD**.

Três coisas são vendidas: **haras** (para quem quer operar um negócio dentro do jogo), **cavalos gênese** (para quem quer criar e competir) e **passe e cosméticos** (receita recorrente). O token **$STUD** é a moeda da Liga.

A regra que sustenta o desenho: **o que um jogador ganha foi pago por outros jogadores** (inscrições, aluguéis, compras de haras), não emitido do nada. A emissão do token existe, mas é pequena e amarrada ao que é queimado.

---

## 2. Os ativos

| Ativo | Tipo | Onde vive | Para que serve |
|---|---|---|---|
| **Guinéu (₲)** | moeda do jogo grátis | servidor, sem saque | rotina do térreo: inscrição, manutenção, cruza, mercado interno |
| **$STUD** | token ERC-20, oferta fixa | Polygon | moeda da Liga: inscrição, prêmio, aluguel de baia, serviços, registro, cruza |
| **Cavalo registrado** | NFT ERC-721 | Polygon | único que corre na Liga; carrega genética, pedigree e aparência |
| **Haras** | NFT ERC-721 | Polygon | baias, serviços e pista: o negócio do investidor |
| **Cobertura** | ERC-1155 | Polygon | direito de cruzar com um garanhão; quem tem o garanhão vende |

**Regra de separação.** Guinéu nunca vira $STUD e $STUD nunca vira guinéu. A única ponte entre os andares é o **registro** de um cavalo, pago em $STUD e queimado.

---

## 3. Haras: o negócio do investidor

### O que é

Um haras é um terreno com baias. **Todo cavalo registrado precisa de uma baia paga para correr na Liga.** Baia é escassa; é daí que vem a demanda.

### De onde vem a renda do dono

| Fonte | Como funciona | Situação |
|---|---|---|
| **Aluguel de baia** | por semana, preço definido pelo dono dentro de uma faixa | construído (teste) |
| **Cuidado na cruza** | taxa quando uma égua alojada é coberta | a construir |
| **Certificação** | serviço feito no haras: ficha datada com nota, classe e melhores pistas | no ar desde a 0.74 |
| **Preparo de potro** | não será vendido em $STUD (decisão do dono, 30/11/2026): ganho genético não se compra com o token; segue em GNS | fora do andar do token |
| **Sediar reuniões** | parte das inscrições das corridas (tier grande) | a construir |
| **Revenda do haras** | mercado secundário | etapa de rede |

### Divisão de cada pagamento

| Destino | Parte |
|---|---|
| Dono do haras | 70% |
| Tesouraria do jogo | 15% |
| Queima | 10% |
| Bolsa de prêmios | 5% |

O **Haras da Casa** existe, com poucas baias e cobrando o teto da faixa, para que o haras de um jogador seja sempre a melhor opção. O dono que aloja o próprio cavalo paga só a parte que não volta para ele.

### Tiers (*hipótese*)

| Tier | Baias | Diferencial | Oferta | Preço |
|---|---|---|---|---|
| Pequeno | 6 | aluguel e cruza | 500 | US$ 150 |
| Médio | 12 | pista de treino | 150 | US$ 600 |
| Grande | 24 | sedia reuniões | 30 | US$ 2.500 (leilão) |

Limite de 3 haras por carteira, no máximo 1 grande. Venda em lotes, começando pelos pequenos.

### Simulação de sensibilidade de um haras pequeno (*hipótese, não projeção*)

| Premissa | Valor |
|---|---|
| Preço | US$ 150 |
| Baias | 6 |
| Aluguel médio | US$ 1 por semana |
| Parte do dono | 70% |

| Ocupação | Receita bruta/mês | Parte do dono/mês | Meses para igualar o preço |
|---|---|---|---|
| 40% | US$ 10,40 | US$ 7,30 | 21 |
| 80% | US$ 20,80 | US$ 14,50 | 10 |
| 100% | US$ 26,00 | US$ 18,20 | 8 |

Sem contar taxa de cruza, preparo nem revenda. **A conta depende inteiramente de haver cavalos registrados procurando baia.** Com poucos jogadores, a ocupação é baixa e o haras não se paga.

---

## 4. Cavalos gênese

### O que são

Os fundadores do livro de registro: oferta fixa, vendidos em lotes. Todo cavalo registrado no futuro descende deles ou de fundadores do jogo grátis que forem registrados.

### O que o comprador recebe

- Um fundador registrado, com **pelagem e marcas herdáveis** (genes de aparência, construído na 0.65).
- **Moldura de fundador** na ficha oficial, que é a imagem do NFT (construído na 0.66).
- Se for garanhão: **coberturas para vender** a cada temporada (o jogo já limita a 5).
- **2% de criador** sobre toda venda dos filhos que criar (previsto no contrato).

### Oferta e preço (*hipótese*)

8 linhagens, 300 cavalos por linhagem, **2.400 no total**.

| Raridade | Por linhagem | Total | Preço | Receita |
|---|---|---|---|---|
| Comum | 200 | 1.600 | US$ 25 | US$ 40.000 |
| Raro | 80 | 640 | US$ 60 | US$ 38.400 |
| Lendário | 20 | 160 | US$ 150 | US$ 24.000 |
| **Total** | 300 | 2.400 | | **US$ 102.400** |

### O que a raridade muda, e o que não muda

- **Muda:** pelagens raras (as diluídas: palomino, baio, rosilho, isabelino são recessivas), marcas, moldura e um piso mínimo de qualidade genética.
- **Não muda:** as regras da corrida. A Liga é dividida em classes por nível, então o lendário não corre contra o comum.
- As probabilidades de cada raridade são publicadas antes da venda.

### Controle da oferta de cavalos

O que derrubou o Pegaxy foi cruza ilimitada. Aqui:

- égua com limite de potros na vida (*hipótese:* 5);
- garanhão com coberturas limitadas por temporada (já existe: 5);
- custo crescente a cada cruza da mesma égua;
- carreira com fim: o cavalo se aposenta e vira reprodutor;
- registro pago e com limite por conta.

---

## 5. O NFT do cavalo

### O que fica na blockchain

Uma palavra de 176 bits por cavalo (*construído*: `assets/token.js`, `contracts/HorsePacked.sol`):

| Campo | Bits | Conteúdo |
|---|---|---|
| Genoma | 48 | 12 genes de desempenho |
| Linhagem | 8 | 1 a 8 |
| Sexo | 8 | |
| Temporada de nascimento | 16 | |
| Pai e mãe | 32 + 32 | pedigree verificável |
| Versão das regras | 16 | |
| Aparência | 16 | cor base, diluição, marca da cara, meias |

Mais o endereço do criador, que recebe os 2%.

### O que fica no servidor

Treino, histórico de corridas, valor, comandos de corrida. Dependem da população viva do jogo e mudam o tempo todo.

### A imagem

A **ficha oficial** é montada por regra a partir do que o token guarda (linhagem, nascimento, genes de aparência): fundo de pista, pintura da linhagem em uma de três poses, pelagem, marcas e moldura. Qualquer pessoa pode refazer a mesma imagem. Não há geração por IA a cada cavalo.

### Mercado

| Taxa | Parte | Destino |
|---|---|---|
| Taxa de mercado | 5% | metade tesouraria, metade empresa |
| Criador | 2% | quem criou o cavalo |

---

## 6. O token $STUD

### Para que serve

Inscrição em reunião, aluguel de baia, serviços de haras, registro de cavalo, cruza de registrados, melhoria de haras. Ganha-se correndo, criando, alugando baias ou arrendando cavalos.

### Oferta e distribuição (*hipótese*)

Oferta fixa de **1 bilhão**, cunhada uma vez.

| Parcela | % | Regra |
|---|---|---|
| Recompensas de jogo | 30% | liberadas em 5 anos, limitadas pela queima |
| Tesouraria | 20% | multisig com atraso obrigatório |
| Equipe | 15% | 12 meses travada, 36 de liberação |
| Reserva | 15% | travada 24 meses |
| Venda / apoiadores | 10% | conforme o parecer jurídico |
| Liquidez | 5% | pool com liquidez travada |
| Comunidade e testadores | 5% | retroativo, com liberação gradual |

### Emissão das recompensas

| Ano | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Milhões de $STUD | 45 | 75 | 75 | 60 | 45 |

**Trava:** a liga de cada mês distribui o menor valor entre o teto do cronograma e **o que foi queimado naquele mês** (razão 1,0; decisão do dono em 30/11/2026, antes 1,5, que deixava queima ÷ emissão em 0,67 por construção). Se ninguém gasta, quase nada é emitido. O que não sai volta para a bolsa.

### Onde o token é queimado

| Uso | Queima |
|---|---|
| Registro de cavalo | 100% |
| Melhoria de haras | 80% |
| Cruza de registrados | 50% |
| Toda inscrição em reunião | 10% |
| Todo aluguel e serviço de haras | 10% |

### Decisão em aberto: preço fixo em token ou atrelado ao dólar

Recomendo **taxas definidas em dólar e pagas em $STUD pela cotação**. Assim a inscrição custa sempre o mesmo para o jogador, e a quantidade queimada cai quando o token sobe e sobe quando ele cai, o que amortece as duas pontas. Taxa fixa em token é mais simples, mas fica cara demais ou barata demais conforme o preço oscila.

---

## 7. A Liga Oficial: de onde vem o ganho do jogador

### Como funciona (*construído em teste, 0.70*)

- Uma reunião a cada 15 minutos, alternando três classes (C, B, A) e sete pistas.
- Inscreve-se um cavalo registrado, com baia paga, da classe da reunião.
- A casa completa o campo até 8 cavalos.
- A corrida é **ao vivo e montada pelo jogador**: quem pilota melhor ganha mais. O servidor decide o resultado e só mostra à tela alguns segundos à frente, para ninguém ler a chegada.

### O dinheiro de uma reunião

| Das inscrições | Parte |
|---|---|
| Bolsa da corrida | 80% |
| Queima | 10% |
| Tesouraria | 10% |

A **bolsa de prêmios** soma um subsídio à bolsa da corrida: 5% do que ela guarda, com teto. É assim que os 5% de cada aluguel e os 20% de cada haras vendido voltam aos jogadores. A bolsa paga os quatro primeiros: **50, 25, 15 e 10%**. Prêmio de cavalo da casa fica na bolsa.

### Outras fontes de ganho

| Fonte | Quem paga | Situação |
|---|---|---|
| Prêmio de reunião | inscrições dos participantes | construído (teste) |
| Liga mensal (pontos 10, 6, 4, 2) | recompensas do token, com teto | pontos construídos; prêmio a construir |
| Venda de potros e coberturas | outros jogadores | mercado existe em guinéus |
| Arrendar um cavalo | divisão do prêmio com quem monta | a construir |

---

## 8. Receita da empresa

### Fontes

| Fonte | Parte da empresa | Tipo |
|---|---|---|
| Venda primária de gênese e haras | 80% (20% vão para prêmios e liquidez) | uma vez |
| Taxa de mercado de 5% e revenda | metade | recorrente |
| Aluguéis e serviços de haras | 15% (tesouraria) | recorrente |
| Inscrições da Liga | 10% (tesouraria) | recorrente |
| Passe de temporada | 100% | recorrente |
| Cosméticos | 100% | recorrente |

### Venda primária, se todos os lotes forem vendidos (*hipótese*)

| Item | Receita |
|---|---|
| Cavalos gênese | US$ 102.400 |
| Haras pequenos (500) | US$ 75.000 |
| Haras médios (150) | US$ 90.000 |
| Haras grandes (30) | US$ 75.000 |
| **Total** | **US$ 342.400** |
| Parte da empresa (80%) | US$ 273.900 |
| Prêmios e liquidez (20%) | US$ 68.500 |

É o **teto do desenho**, e é dinheiro que entra uma vez. Os lotes saem aos poucos, acompanhando a base de jogadores.

### Receita recorrente por jogador ativo da Liga (*hipótese*)

Premissas: 2 cavalos registrados por jogador, baia a US$ 1 por semana, 2 inscrições por dia por cavalo a US$ 0,50, 8% compram o passe a US$ 3.

| Fonte | Por jogador, por mês |
|---|---|
| 15% dos aluguéis | US$ 1,30 |
| 10% das inscrições | US$ 6,00 |
| Passe | US$ 0,24 |
| **Total** | **US$ 7,54** |

| Jogadores ativos na Liga | Receita recorrente por mês |
|---|---|
| 500 | US$ 3.800 |
| 2.000 | US$ 15.100 |
| 10.000 | US$ 75.400 |

Sem contar taxa de mercado nem cosméticos. **Hoje há 22 contas.** A distância entre isso e qualquer linha da tabela é o principal risco do projeto.

### Passe e cosméticos

- **Passe mensal** (*hipótese:* R$ 14,90): molduras, fundos e poses extras da ficha oficial, escolha das sedas do jóquei, brasão do haras.
- **Cosméticos avulsos:** troca de nome, molduras de edição limitada.
- Nada disso mexe na corrida.

---

## 9. O que já existe e o que falta

### Em produção

| Item | Versão |
|---|---|
| Corrida oficial ao vivo, montada, decidida pelo servidor | 0.63 |
| Aparência hereditária, guardada no token | 0.65 |
| Ficha oficial (a imagem do NFT), com arte de 8 linhagens | 0.66 |
| Corrida ao vivo que não revela a chegada ao navegador | 0.67 |
| Salas que param quando o jogador sai | 0.67 |
| Livros: todo movimento de saldo registrado; extrato; métricas do operador | 0.68 |
| Estado dos registros de token gravado em disco | 0.68 |

### Em revisão, com token de teste e desligado por padrão

| Item | Versão |
|---|---|
| $STUD de teste, haras à venda, aluguel de baia, registro de cavalo | 0.69 |
| Liga Oficial: reuniões por classe, inscrição, bolsa, pontos do mês | 0.70 |

### A construir

| Etapa | Itens |
|---|---|
| **2, resto** | serviços de haras (cruza, certificado; preparo fica fora do token), arrendamento de cavalo, prêmio da liga mensal, troféus, classificação mundial dos cavalos |
| **1, resto** | contas verificadas (precisa de provedor de e-mail), páginas legais, banco de dados para o livro-caixa definitivo |
| **3** | contratos `StudToken` e `HarasNFT`; `tokenURI` da ficha oficial; carteira real; mercado; página de venda; tudo em rede de teste (Polygon Amoy) |
| **4** | auditoria dos contratos; rede principal; venda do lote 1; lançamento do token com liquidez |
| **5** | lotes seguintes, haras médios e grandes, ajuste de taxas e emissão |

---

## 10. Riscos

| Risco | O que o desenho faz | O que sobra |
|---|---|---|
| **Base pequena** (22 contas) | lotes saem aos poucos; térreo grátis como entrada | sem jogadores, haras fica vazio e o token não tem comprador |
| **Token cair por excesso de oferta** | prêmio vem de inscrição; emissão amarrada à queima; equipe e reserva travadas | pressão de venda existe e não é eliminada |
| **Fábrica de cavalos** | limite de cruzas, custo crescente, registro pago, aposentadoria | precisa calibrar com dados reais |
| **Trapaça com valor em jogo** | servidor decide a corrida e não revela a chegada; livros conferem cada saldo | contas múltiplas: hoje nenhuma conta é verificada |
| **Classes pouco comparáveis** | classes por nível | o nível de um cavalo é medido dentro da sala dele; falta uma classificação mundial antes de valer dinheiro |
| **Contratos com falha** | auditoria antes da rede principal | custo e prazo da auditoria |
| **Venda primária é finita** | receita recorrente de taxas, passe e cosméticos | a recorrente precisa cobrir o custo sozinha |
| **Encerramento do jogo** | imagem refeita a partir do token; política pública | NFT de jogo vale o que o jogo vale |

---

## 11. Indicadores e portões

Acompanhar desde já (o painel do operador já mostra os quatro primeiros):

| Indicador | Sinal de alerta |
|---|---|
| Retenção em 1, 7 e 30 dias | queda depois de pagamentos |
| Guinéus: saída ÷ entrada | fora de 70% a 100% por semanas |
| Haras sem dinheiro para uma inscrição | hoje 8 de 21 |
| Contas verificadas | hoje 0 de 22 |
| $STUD: queima ÷ emissão | abaixo de 1 por vários meses |
| Ocupação das baias | haras vazios |
| Concentração de haras | poucas carteiras com a maioria |
| Gastam ou só resgatam | maioria só resgata e vende |

**Portões sugeridos antes da rede principal:** retenção de 30 dias medida e aceitável, economia de guinéus equilibrada, contas verificadas, auditoria concluída.

---

## 12. Decisões que dependem de você

**Decididas em 30/11/2026** (base para os contratos na rede de teste; preços e datas continuam em aberto):

| # | Decisão | O que ficou |
|---|---|---|
| 1 | Oferta de gênese e de haras | 2.400 gênese em três raridades; haras 500 pequenos, 150 médios, 30 grandes. Preços ficam para a Etapa 4 |
| 2 | Distribuição do token | a tabela da seção 6 (30 / 20 / 15 / 15 / 10 / 5 / 5), com os prazos de liberação dela |
| 3 | Taxas em dólar ou em quantidade fixa de token | em dólar, pagas em $STUD pela cotação |
| 7 | Quando ligar a Liga de teste em produção | ligada na 0.70 |
| 8 | Rede e moeda da venda primária | Polygon, USDC e Pix |
| 11 | Razão do prêmio do mês | 1,0 vez a queima do mês (era 1,5) |
| 12 | Preparo de potro em $STUD | não oferecer: nada pago no token altera um cavalo |
| 13 | Carteira que publica os contratos na rede de teste | criada e guardada pelo dono; a chave não passa pelo assistente nem pelo repositório |

**Em aberto:**

| # | Decisão | Minha proposta | Quando pesa |
|---|---|---|---|
| 4 | Há apoiadores ou venda privada do token? | definir com o parecer | Etapa 4 |
| 5 | Quem audita e com que orçamento | cotar quando os contratos estiverem na rede de teste | Etapa 4 |
| 6 | Provedor de e-mail e banco de dados | contratar para fechar a Etapa 1 | antes de qualquer saque |
| 9 | Nível de verificação de conta para sacar | e-mail e telefone; documento acima de um valor | antes de qualquer saque |
| 10 | Uso comercial da arte da Higgsfield como mídia de NFT | confirmar nos termos do seu plano | antes da rede principal |
| 14 | Texto das páginas legais | conforme o parecer jurídico | antes de qualquer saque |
