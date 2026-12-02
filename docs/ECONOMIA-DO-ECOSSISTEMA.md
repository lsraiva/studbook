# Studbook — a economia do ecossistema

1 de dezembro de 2026. Documento de referência: explica como o dinheiro do jogo nasce, circula e some, quem paga quem, e por quê.

**Como ler.** Cada regra traz uma etiqueta do seu estado:

- **[no ar]** está em produção hoje, em https://studbook-luann.fly.dev, com **token de teste, sem valor**;
- **[contrato escrito]** existe como contrato testado, não publicado em rede nenhuma;
- **[decidido]** o dono decidiu, falta construir;
- **[proposto]** saiu do estudo de economia e **ainda não foi decidido**.

Nada aqui envolve dinheiro real. A rede principal e qualquer valor real dependem de auditoria e de nova autorização do dono. Os números de retorno e de preço são de um modelo (`docs/ESTUDO-ECONOMIA.md`, `tools/economy-sim.mjs`), não previsões, e não prometem ganho a ninguém.

---

## 1. A economia em uma página

O Studbook é um jogo de criação e corrida de cavalos com dois andares.

- **O térreo é gratuito** e roda em **guinéus (GNS)**, uma moeda de jogo que não sai do jogo. Ali o jogador cria, cruza, corre contra rivais da casa e negocia cavalos. É onde os cavalos nascem.
- **O andar de cima é a Liga Oficial**, que roda em **$STUD**. Só entra cavalo **registrado**, alojado numa **baia** de um **haras**. As reuniões têm hora marcada, são disputadas entre jogadores e montadas ao vivo. É onde se ganha e se gasta token.

Três ideias sustentam o desenho:

1. **O que um jogador ganha na Liga foi pago por outro jogador.** Prêmio de corrida vem das inscrições. A única criação de token para o jogo é o prêmio do mês, e ele só devolve o que foi queimado.
2. **O haras é o negócio de quem investe.** Todo cavalo registrado precisa de baia, baia é escassa, e o dono do haras recebe aluguel e taxas de serviço.
3. **Pagar em $STUD nunca melhora um cavalo.** Token compra acesso, registro e informação. Genética, nota e resultado não estão à venda.

De cada 100 $STUD que os jogadores gastam na Liga num mês típico do modelo, 61 voltam aos jogadores (49 em prêmios de corrida, 12 no prêmio do mês), 21 vão para os donos de haras e 17 para a empresa.

---

## 2. Os dois andares e a ponte entre eles

| | Térreo | Liga Oficial |
|---|---|---|
| Moeda | Guinéus (GNS) | $STUD |
| Custa para entrar | nada | registro do cavalo e baia |
| Contra quem se corre | rivais da casa, na própria sala | outros jogadores, e a casa completando o campo |
| Relógio | acelerado: uma temporada dura cerca de 8 minutos | tempo real: reuniões de 15 em 15 minutos, baia por semana, tabela por mês |
| O que se ganha | guinéus, que não saem do jogo | $STUD |
| Estado | **[no ar]** | **[no ar]**, com token de teste |

**A ponte é o registro.** Um cavalo criado no térreo entra na Liga pagando a taxa de registro em $STUD. **Guinéu nunca vira $STUD**: não há câmbio entre as duas moedas, em nenhum sentido. É isso que impede o jogo gratuito de ser uma fábrica de token.

**Um descompasso conhecido.** Os dois andares correm em relógios diferentes, e hoje o cavalo registrado continua envelhecendo no relógio rápido do térreo. Sua vida de corrida inteira dura cerca de 72 minutos de sala, o que dá no máximo umas duas reuniões da Liga. A correção em estudo está na seção 11.

---

## 3. Quem participa

| Participante | O que faz | De onde vem o ganho | O que paga |
|---|---|---|---|
| **Jogador gratuito** | cria e corre no térreo | guinéus | nada |
| **Jogador da Liga** | registra cavalos e disputa reuniões | prêmios de corrida, prêmio do mês | registro, baia, inscrição, serviços |
| **Jóquei (quem arrenda)** | monta o cavalo de outro | parte do prêmio | a inscrição |
| **Dono de cavalo que arrenda** | cede o cavalo | parte do prêmio | a baia |
| **Dono de haras** | aluga baias e vende serviços | aluguel, certificados, cuidado na cruza | o preço do haras |
| **Dono de gênese** | possui um fundador | o que o cavalo ganhar; mais o que a seção 12 propõe | o preço do gênese |
| **Empresa** | opera o jogo | venda de haras e de gênese, parte de aluguéis, serviços e inscrições | infraestrutura e operação |
| **A casa** | completa campos e mantém o Haras da Casa | nada: o que ela "ganha" fica na bolsa de prêmios ou vai para a tesouraria | — |

---

## 4. A economia do térreo, em guinéus **[no ar]**

É uma economia fechada de jogo: os guinéus são criados e destruídos pela casa, dentro da sala de cada jogador.

**De onde vêm os guinéus**

- **Banca inicial:** 2.000 GNS por haras novo.
- **Prêmios de corrida:** a bolsa de uma corrida é o número de inscritos vezes a inscrição (15 GNS) vezes 1,2. A casa acrescenta 20% ao que foi pago em inscrições. Os quatro primeiros recebem 45, 25, 18 e 12%.
- **Venda para a casa:** a casa compra qualquer cavalo pela metade da avaliação.
- **Venda a outros jogadores,** no mercado.

**Para onde vão**

- **Manutenção** de cada cavalo, que cresce com o talento do animal. Potro paga um quarto; aposentado, 30%.
- **Inscrição** em corrida: 15 GNS.
- **Cruza:** a cobertura, mais o cuidado opcional (nenhum, 150 ou 450 GNS), que melhora a chance de a égua emprenhar e um pouco o valor do potro.
- **Preparo de potro** (140 GNS) e **certificação** de um cavalo alheio (60 GNS).
- **Itens** da selaria: catálogo de vendas (45), ração (90) e passe de reunião (60).
- **Taxa de mercado:** 5% de cada venda entre jogadores.

**O que mantém isso em equilíbrio**

- Quem não consegue pagar a manutenção tem o cavalo mais barato vendido à força; se nada restar, a dívida é perdoada. Ninguém fica preso.
- A égua tem limite de 8 potros na vida e o garanhão produz 5 coberturas por temporada.
- Todo movimento de guinéus passa por um único caminho no código e fica num extrato por origem, de modo que a casa sabe quanto criou e quanto destruiu.

O indicador a acompanhar é a razão entre o que sai e o que entra: entre 70% e 100% é saudável. Abaixo disso sobra guinéu e os preços perdem sentido; acima, os jogadores quebram.

**Por que o térreo importa para a Liga.** Ele é a porta de entrada e a fábrica de cavalos. Sem jogadores criando no térreo, não há cavalo para registrar nem inquilino para os haras.

---

## 5. A economia da Liga, em $STUD

### 5.1 O princípio contábil **[no ar]**

O token só é **movido**, nunca criado ou apagado por fora das regras. Toda conta do mundo, somada, dá zero, e o servidor confere isso a cada mudança: se a soma não fecha, a mudança é recusada.

Além das contas dos jogadores, há sete contas do sistema:

| Conta | O que guarda |
|---|---|
| **torneira** | fica negativa pelo que distribuiu em token de teste. Só existe no teste |
| **recompensas** | fica negativa pelo que emitiu como prêmio do mês |
| **queima** | tudo o que foi destruído |
| **tesouraria** | a parte da empresa nas taxas |
| **bolsa de prêmios** | reserva que subsidia as corridas |
| **empresa** | o que entrou pela venda de haras |
| **cauções de inscrição** | inscrições pagas de reuniões ainda não corridas |

No teste, cada conta recebe 5.000 $STUD da torneira, uma única vez. É assim que se experimenta a economia sem dinheiro.

### 5.2 Registrar um cavalo **[no ar]**

- **Taxa de registro: 100 $STUD, inteiramente queimados.**
- Junto se paga a primeira semana de baia.
- Limite de 6 cavalos registrados por conta.
- O cavalo entra num registro permanente, que diz quem o registrou, quando e como.

Queimar o registro inteiro é deliberado: é o pedágio de entrada, e ninguém lucra com ele.

### 5.3 A baia **[no ar]**

- Paga por **semana**; pode ser adiantada até quatro semanas.
- O preço é do dono do haras, dentro de uma faixa: **20 a 200 $STUD por semana**. Um haras novo começa em 110.
- O **Haras da Casa** cobra o teto, 200, para que o haras de um jogador seja sempre a melhor opção.
- Se a baia vence, o cavalo não pode ser inscrito até renovar.

Divisão de cada aluguel, e de todo pagamento feito a um haras:

| Destino | Parte |
|---|---|
| Dono do haras | 70% |
| Tesouraria | 15% |
| Queima | 10% |
| Bolsa de prêmios | 5% |

Quem aloja o próprio cavalo no próprio haras paga só os 30% que não voltam para ele. No Haras da Casa, os 70% do dono vão para a tesouraria.

### 5.4 Os serviços do haras **[no ar]**

| Serviço | O que é | Faixa de preço | Padrão | Casa |
|---|---|---|---|---|
| **Cuidado na cruza** | pago por uma égua registrada; o próximo potro dela nasce registrado, sem a taxa de 100 | 30 a 150 | 80 | 150 |
| **Certificado** | ficha datada com a nota, a classe e as três melhores pistas do cavalo, assinada pelo haras | 20 a 100 | 50 | 100 |

Os dois seguem a divisão 70 / 15 / 10 / 5. O certificado aparece para quem for arrendar o cavalo, e não muda nada no animal.

O **preparo de potro não é vendido em $STUD [decidido]**: ele melhora um traço do animal, e ganho genético não se compra com o token. Continua existindo em guinéus, no térreo.

### 5.5 Uma reunião da Liga **[no ar]**

- Uma reunião a cada **15 minutos**, uma corrida cada, alternando três classes e sete pistas.
- **Classes pela nota do cavalo:** C abaixo de 5, B de 5 a 6,5, A acima. O cavalo forte não corre contra o fraco.
- **Inscrição: 50 $STUD**, para um cavalo registrado, da classe da reunião, com baia paga até o dia. Um cavalo por haras por reunião.
- As inscrições fecham um minuto antes da largada; até lá o cavalo pode ser retirado e a inscrição volta.
- **A casa completa o campo até 8 cavalos.**
- A corrida é **ao vivo e montada pelo jogador**. O servidor decide o resultado e mostra à tela só alguns segundos à frente, para ninguém ler a chegada antes.
- Reunião sem inscritos, ou interrompida por reinício do servidor, é cancelada e toda inscrição é devolvida.

**O dinheiro de uma reunião**

| Das inscrições | Parte |
|---|---|
| Bolsa da corrida | 80% |
| Queima | 10% |
| Tesouraria | 10% |

À bolsa da corrida soma-se um **subsídio da bolsa de prêmios**: 5% do que ela guarda, com teto de 200 $STUD por corrida. O total paga os quatro primeiros: **50, 25, 15 e 10%**.

**O prêmio de um cavalo da casa não sai da bolsa de prêmios.** A casa não ganha: o que os cavalos dela "vencem" volta para a reserva e reaparece como subsídio nas corridas seguintes.

**Um exemplo.** Seis jogadores inscritos, bolsa de prêmios com 1.000 $STUD:

- Inscrições: 6 × 50 = 300.
- Bolsa da corrida: 240. Queima: 30. Tesouraria: 30.
- Subsídio: 5% de 1.000 = 50. Total a pagar: 290.
- Prêmios: 146, 72, 43 e 29 (o vencedor fica com o que o arredondamento deixa).
- Se o segundo lugar for um cavalo da casa, os 72 ficam na bolsa de prêmios.

### 5.6 A bolsa de prêmios **[no ar]**

É a reserva que devolve aos jogadores o que entra por outros caminhos.

- **Entra:** 5% de cada aluguel e serviço de haras, 20% de cada haras vendido, e os prêmios ganhos por cavalos da casa.
- **Sai:** o subsídio de cada corrida.

Com muitos jogadores por corrida, entra o que sai. Com poucos, a casa fica com a maior parte dos prêmios e a bolsa acumula, porque o subsídio tem teto.

### 5.7 O prêmio do mês **[no ar]**

É a **única emissão de token para o jogo**.

- Os quatro primeiros de cada reunião marcam **10, 6, 4 e 2 pontos** para o haras que inscreveu e montou.
- Quando o mês vira (UTC), a tabela fecha e **todos os haras que pontuaram** dividem um prêmio na proporção dos pontos. Os três primeiros ficam com o troféu do mês. (Até a 0.79 eram só os 10 primeiros.)
- **O prêmio é o menor entre o teto e o que foi queimado naquele mês.** Mês sem queima, ou sem ninguém pontuando, não emite nada.
- No teste o teto é 500.000 $STUD por mês, alto o bastante para não travar uma Liga pequena; o cronograma real está na seção 9.

Como a razão é 1,0, **abaixo do teto a Liga emite exatamente o que o jogo queimou**: a oferta em circulação não cresce pelo jogo. Até 30 de novembro a razão era 1,5; o dono a baixou porque, a 1,5, a queima seria sempre dois terços da emissão.

O primeiro mês a fechar foi novembro de 2026: 1.647 $STUD queimados, ninguém na tabela, prêmio zero.

### 5.8 Arrendamento **[no ar]**

- O dono oferece um cavalo registrado e define a **parte do prêmio de quem monta: 20 a 70%**.
- Outro jogador arrenda por **7 dias, sem pagar nada**. Cada conta monta no máximo 2 cavalos arrendados.
- Quem arrenda inscreve e monta. **A inscrição é dividida na mesma proporção do prêmio:** quem fica com 40% do prêmio paga 40% da inscrição, e o dono paga o resto. Se o dono não tiver saldo para a parte dele, a inscrição não é aceita. O dono não pode inscrever o cavalo nesse período, e continua pagando a baia.
- Cada prêmio é dividido pela parte gravada na inscrição. Os pontos do mês ficam com quem montou; o histórico fica com o cavalo.
- Qualquer um dos dois encerra, menos enquanto o cavalo está inscrito numa reunião não disputada.

O arrendamento não cria nem cobra nada novo: só decide quem paga a inscrição e quem recebe um prêmio que a Liga já paga. Com a inscrição dividida (0.80), os dois lados têm o mesmo resultado por corrida.

### 5.9 Troféus **[no ar]**

Marcos permanentes: a primeira e a quinta vitória de um cavalo na Liga, a vitória de um potro que nasceu registrado, e o pódio do mês. Cada haras também conta as vitórias dos cavalos alojados nele. **Troféu não move token nem altera cavalo.** Serve de reputação, e será atributo do NFT.

### 5.10 Onde o token é queimado

| Uso | Queima |
|---|---|
| Registro de cavalo | 100% |
| Aluguel de baia, cuidado na cruza, certificado | 10% |
| Inscrição em reunião | 10% |

---

## 6. Um mês da Liga, do começo ao fim

Um mês do modelo: 1.000 jogadores, 2 cavalos cada, uma largada por cavalo a cada dois dias, aluguel padrão de hoje.

Cada jogador gasta cerca de **US$ 25**: US$ 15 em inscrições, US$ 9,50 em baias e o resto em registros. (O modelo trabalha em dólar com a referência de que 50 $STUD de inscrição valem US$ 0,50.)

| Para onde vão os US$ 25 mil gastos por todos | Valor | Parte |
|---|---|---|
| Prêmios de corrida, de volta aos jogadores | US$ 12.461 | 49% |
| Prêmio do mês, de volta aos jogadores | US$ 3.065 | 12% |
| Donos de haras | US$ 5.392 | 21% |
| Tesouraria | US$ 4.268 | 17% |
| Variação da bolsa de prêmios | perto de zero | 0% |

Em palavras: **o jogador médio gasta US$ 25 e recebe US$ 15,50 de volta.** A diferença paga os donos de haras e a empresa.

A habilidade de quem monta decide **quem** fica com os prêmios, não **quanto** volta. O jogador médio paga para jogar, e uma minoria que monta melhor termina o mês no positivo. Isso precisa ser dito com essas palavras a quem entra: "ganhar jogando" vale para quem joga melhor que os outros.

---

## 7. O haras como negócio

### O que é

Um terreno com baias. **[no ar]** existem 13 haras no mundo de teste: o Haras da Casa, com 12 baias, e 12 haras pequenos de 6 baias à venda por 3.000 $STUD de teste. Um jogador pode ter até 3.

Da venda de um haras, **80% vão para a empresa e 20% para a bolsa de prêmios**.

### De onde vem a renda

| Fonte | Estado |
|---|---|
| Aluguel de baia | **[no ar]** |
| Cuidado na cruza | **[no ar]** |
| Certificado | **[no ar]** |
| Comissão sobre os prêmios dos cavalos alojados | **[proposto]** |
| Parte das inscrições dos cavalos alojados | **[proposto]** |
| Taxa sobre coberturas vendidas por garanhões alojados | **[proposto]** |
| Revenda do haras | etapa de rede |

### O plano de venda **[decidido como base de teste; preços em aberto]**

| Tier | Baias | Oferta | Preço (hipótese) | Preço por baia |
|---|---|---|---|---|
| Pequeno | 6 | 500 | US$ 150 | US$ 25 |
| Médio | 12 | 150 | US$ 600 | US$ 50 |
| Grande | 24 | 30 | US$ 2.500 | US$ 104 |

Os três somam **5.520 baias**. O contrato **[contrato escrito]** fixa essas quantidades para sempre e limita cada carteira, na emissão, a três haras e um grande.

### O que decide o retorno: ocupação

O haras rende aluguel de baias ocupadas. Com o aluguel padrão de hoje e 75% de ocupação, um haras pequeno rende no modelo cerca de 127% ao ano; com 20% de ocupação e aluguel no piso, 7%.

O retorno de 127% é alto demais para durar: quem paga é o jogador, para quem o aluguel já é o maior custo. E a ocupação depende de quantos haras existem para quantos cavalos:

| Jogadores da Liga | Cavalos | Ocupação se os 680 haras estiverem vendidos |
|---|---|---|
| 200 | 400 | 7% |
| 1.000 | 2.000 | 36% |
| 3.000 | 6.000 | 100% |

**Este é o risco central de quem compra haras.** As propostas que o tratam estão na seção 12.

Outro ponto em aberto: o haras médio custa o dobro por baia e o grande o quádruplo, e hoje nenhum dos dois tem renda que o pequeno não tenha.

---

## 8. O cavalo: ciclo de vida, oferta e gênese

### Ciclo de vida **[no ar]**

Nasce no térreo, de uma cruza. Corre a partir dos 2 anos. O garanhão se aposenta depois dos 10, a égua depois dos 12. A nota do cavalo vem só da genética; a idade decide apenas quando ele corre e se aposenta.

### O que controla a oferta de cavalos

O que derrubou outros jogos do gênero foi cruza ilimitada. Aqui:

- a égua tem **8 potros** na vida;
- o garanhão produz **5 coberturas por temporada**;
- a **consanguinidade** reduz a nota e a fertilidade;
- a carreira tem fim;
- o registro custa token e tem limite por conta.

### O NFT do cavalo **[contrato escrito]**

O cavalo é um token com um núcleo de 176 bits gravado na rede: genoma, linhagem, sexo, temporada de nascimento, pai, mãe, versão das regras e genes de aparência. A imagem é a **ficha oficial** que o jogo já gera. Ao ser queimado, o registro do animal permanece, porque os filhos apontam para ele para sempre. O contrato prevê 2% de royalty ao criador nas revendas.

### Gênese **[decidido como base de teste; preços em aberto]**

Os fundadores do livro: **2.400 cavalos**, 300 por linhagem em 8 linhagens.

| Raridade | Quantidade | Preço (hipótese) |
|---|---|---|
| Comum | 1.600 | US$ 25 |
| Raro | 640 | US$ 60 |
| Lendário | 160 | US$ 150 |

A raridade muda a aparência (pelagens raras, marcas, moldura) e garante um piso de qualidade genética. Não muda as regras da corrida.

**O ponto fraco de hoje:** um cavalo criado no térreo entra na Liga por 100 $STUD de registro, e o gênese custa de 25 a 150 vezes isso sem ter renda própria. A proposta que trata disso está na seção 12.

---

## 9. O token $STUD

### Para que serve

É a moeda da Liga: registro, baia, serviços, inscrições e prêmios. **[decidido]** as taxas serão definidas em dólar e pagas em $STUD pela cotação, para que a inscrição custe sempre o mesmo ao jogador.

### Oferta e distribuição **[contrato escrito]**

**Um bilhão, criado uma única vez.** O contrato não tem função para criar mais.

| Parcela | Tokens | % | Regra |
|---|---|---|---|
| Recompensas de jogo | 300 milhões | 30% | num cofre; saem só como prêmio do mês |
| Tesouraria | 200 milhões | 20% | — |
| Equipe | 150 milhões | 15% | 12 meses travada, depois 36 de liberação |
| Reserva | 150 milhões | 15% | travada 24 meses |
| Venda | 100 milhões | 10% | — |
| Liquidez | 50 milhões | 5% | — |
| Comunidade | 50 milhões | 5% | — |

Essa tabela foi aceita em 30 de novembro como base para os contratos de teste. O estudo de economia recomenda revê-la (seção 12).

### Emissão e queima

- O **cofre de recompensas [contrato escrito]** paga o prêmio de um mês com dois limites: o teto do cronograma (45, 75, 75, 60 e 45 milhões por ano, em cinco anos) e **o que foi queimado desde o último pagamento**. Vale o menor.
- O token conta no próprio contrato tudo o que já foi queimado.
- Abaixo do teto, a oferta em circulação não muda pelo jogo. Ela cresce com as liberações de equipe, reserva e tesouraria.

### O que sustenta o preço

O modelo usa uma conta só: **quanto valor precisa ficar parado em token, dividido por quantos tokens circulam.** É o preço que o uso do jogo sustenta, sem especulação.

- Hoje quase nada fica parado: aluguel, inscrição e serviço são fluxo. Só o saldo de uso do jogador fica, cerca de US$ 9.
- Com 500 jogadores, isso sustenta cerca de **US$ 0,00003 por token**. A referência de US$ 0,01 usada para dimensionar as taxas **não é um preço de mercado**.
- Se a base não crescer, o desenho de hoje perde 63% do preço de uso em três anos, só com as liberações.

**O token, como está, é um meio de pagamento.** O que lhe daria valor está na seção 12.

### O que falta construir

O contrato de custódia (depósito e saque entre a carteira e o jogo, que é quem queimará na rede o que o jogo queima), a venda primária e os documentos de metadados dos NFTs.

---

## 10. A receita da empresa

| Fonte | Parte da empresa | Tipo |
|---|---|---|
| Venda de haras | 80% | uma vez |
| Venda de gênese | 80% (hipótese) | uma vez |
| Aluguéis e serviços de haras | 15% | recorrente |
| Inscrições da Liga | 10% | recorrente |
| Aluguéis do Haras da Casa | 85% | recorrente |
| Mercado de cavalos e coberturas | 5% de taxa | recorrente, etapa de rede |
| Passe de temporada e cosméticos | 100% | recorrente, a construir |

- **Venda primária:** US$ 342 mil se tudo for vendido aos preços de hipótese, US$ 274 mil para a empresa. Entra uma vez.
- **Recorrente:** de **US$ 2 a 4 por jogador da Liga por mês**, conforme o aluguel. Com 1.000 jogadores, US$ 2 a 4 mil por mês.

A receita recorrente é pequena por jogador. O negócio depende da base de jogadores, e a venda primária não deve ser tratada como renda.

---

## 11. O que ainda não fecha

O estudo de economia encontrou sete pontos em que o desenho de hoje não se sustenta. Todos têm proposta na seção 12.

| # | Problema | O número |
|---|---|---|
| 1 | ~~Os relógios dos dois andares não combinam~~ | resolvido na 0.78: a carreira do cavalo registrado é contada em largadas da Liga |
| 2 | **O aluguel pesa demais no jogador** | é o maior custo de quem corre pouco; o jogador médio perde US$ 10 por mês |
| 3 | ~~O arrendamento não compensa para quem monta~~ | resolvido na 0.80: a inscrição é dividida como o prêmio |
| 4 | ~~O prêmio do mês concentra~~ | resolvido na 0.80: todos que pontuaram recebem, e o teto de teste subiu |
| 5 | ~~A Liga tem capacidade fixa~~ | resolvido na 0.79: uma corrida por classe em cada horário, com divisões acima de 8 inscritos. As reuniões canceladas tinham também outra causa: a máquina de produção reiniciando a cada 5 minutos |
| 6 | **O gênese não tem renda** | custa de 25 a 150 vezes o registro de um cavalo comum |
| 7 | **O token não captura valor** | a queima é toda devolvida e metade da oferta é de quem está dentro |

---

## 12. Propostas em estudo — nenhuma decidida

Tudo nesta seção é **[proposto]**. Os números são do modelo, no caso base (1.000 jogadores).

### Para o jogador

| Proposta | Efeito no modelo |
|---|---|
| ~~Carreira do cavalo contada em corridas da Liga~~ | **feito na 0.78:** um ano a cada 6 largadas; um potro de 2 anos tem 54 |
| **Aluguel padrão de US$ 0,50 por semana** (hoje US$ 1,10) | o jogador médio perde metade; um em cada cinco termina o mês no positivo |
| ~~Dividir a inscrição do arrendamento~~ | **feito na 0.80** |
| ~~Prêmio do mês para todos que pontuaram~~ | **feito na 0.80** |
| ~~Número de corridas acompanha as inscrições~~ | **feito na 0.79**, na parte das divisões e de haver corrida de toda classe em todo horário |

### Para o dono de haras

| Proposta | Efeito no modelo |
|---|---|
| **Regra pública de venda:** só emitir haras novo com ocupação geral acima de 75% | no pior caso o haras se paga em 5 anos; sem a regra, em 18 |
| **Comissão do haras:** 10% dos prêmios dos cavalos alojados e 2% das inscrições deles | haras típico de 49% para 82% ao ano; um haras passa a render diferente do outro |
| **Não vender médio e grande** até terem renda própria, ou alinhar o preço por baia | — |

### Para o dono de gênese

| Proposta | Efeito no modelo |
|---|---|
| **Royalty de linhagem:** 5% de cada inscrição de descendente de gênese, pago da parte da tesouraria; metade repartida por cotas, metade por linhagem | comum típico: 20% ao ano; 6% no caso conservador |
| **Prêmio do criador:** 5% dos prêmios ganhos por descendentes | comum típico: 36%; o melhor fundador ganha muito mais que o típico |
| **Venda de gênese acompanhando a Liga:** um gênese para cada 2,5 cavalos registrados | sem ela, o retorno médio cai a um terço |

### Para o token

| Proposta | Efeito no modelo |
|---|---|
| **Cauções em $STUD** do dono de haras, do dono de gênese e por cavalo registrado | o valor parado por jogador sobe de US$ 9 para US$ 49: dá piso |
| **Recompra com receita:** metade da tesouraria e um quinto da venda primária | mais que dobra o crescimento do preço de uso |
| **Reserva queimada e equipe liberada em 48 meses** | mais que dobra de novo; é o que mais pesa |
| **Lançar perto do preço que o uso sustenta** | deixa espaço para subir com o crescimento |

### O limite de tudo isso

Cada ponto a mais para o investidor sai do prêmio do jogador ou da receita da empresa. No modelo, com comissão de 10% e prêmio do criador de 5%, o jogador recebe de volta 65 de cada 100 gastos, em vez de 74. Com 15% e 10%, recebe 60, e só 6 em cada 100 jogadores terminam o mês no positivo.

O jogador é quem paga o aluguel, as inscrições e, no fim, o investidor. Um desenho que o esvazia perde a ocupação que sustenta todos os outros números.

---

## 13. O que protege a economia

- **Resultado decidido pelo servidor.** A corrida oficial é calculada no servidor, e a tela recebe só alguns segundos à frente. O jogador não consegue ler a chegada nem fabricar um resultado.
- **Contabilidade que fecha.** Toda mudança no mundo é conferida: a soma das contas tem de dar zero.
- **Emissão amarrada à queima.** Não se cria token para pagar recompensa sem que o jogo tenha sido usado.
- **Oferta de cavalos limitada** por regras de criação, não por preço.
- **Classes por nível,** para que o cavalo mediano tenha corrida que pode ganhar.
- **Nenhuma aposta de espectador:** só quem inscreve cavalo concorre ao prêmio.
- **Nada de pressa artificial:** sem contagem regressiva de oferta e sem promessa de ganho na comunicação com o jogador.
- **Token nunca compra desempenho.**

O que ainda falta para dinheiro real: contas verificadas (hoje nenhuma é), para conter contas múltiplas; a auditoria externa dos contratos; e o livro-caixa definitivo em banco de dados.

---

## 14. Os riscos, em ordem

1. **Base pequena.** Hoje são 24 contas, 4 com token de teste. Tudo neste documento depende de jogadores que ainda precisam chegar. É o maior risco, e nenhum desenho o resolve.
2. **Vender ativos antes da base.** Haras e gênese vendidos sem jogadores rendem pouco a quem comprou.
3. **Jogador esvaziado.** Se o jogador médio perder demais, ele sai, e leva a ocupação junto.
4. **Trapaça com valor.** Contas múltiplas e robôs passam a valer a pena quando o token valer algo.
5. **Token lançado acima do que o uso sustenta.**
6. **Contratos não auditados.**
7. **Linguagem de venda.** Prometer lucro ou valorização a quem compra é o que mais chama a atenção de reguladores. O parecer jurídico do dono precisa cobrir o material de venda, não só a venda.

---

## 15. Onde cada coisa está

| Peça | Estado |
|---|---|
| Jogo gratuito, corrida ao vivo, genética, ficha oficial | no ar |
| Mundo, token de teste, haras, baias (0.69) | no ar, teste |
| Liga Oficial (0.70) | no ar, teste |
| Cuidado na cruza (0.71), arrendamento (0.72), prêmio do mês (0.73, razão 1,0 na 0.76), certificado (0.74), troféus (0.75) | no ar, teste |
| Câmera no cavalo montado e escolha do cavalo (0.77) | no ar |
| Contratos do token, do cofre de recompensas e do NFT de haras | escritos e testados; não publicados |
| Custódia, venda primária, metadados dos NFTs | a construir |
| Contas verificadas, páginas legais, banco de dados | dependem de decisões do dono |
| Propostas da seção 12 | em estudo |
| Auditoria, rede principal, dinheiro real | exigem nova autorização |

Documentos relacionados: `docs/MONETIZATION-PLAN.md` (o plano aprovado), `docs/MONETIZACAO-PROJETO.md` (o projeto e as decisões), `docs/ESTUDO-ECONOMIA.md` (o estudo e os números), `contracts/README.md` (os contratos).

---

## 16. Glossário

- **Baia:** a vaga de um cavalo num haras. Sem baia paga, o cavalo não corre na Liga.
- **Bolsa da corrida:** o que uma corrida paga aos quatro primeiros.
- **Bolsa de prêmios:** a reserva do sistema que subsidia as corridas.
- **Casa:** o próprio jogo, quando age como participante: completa campos e mantém um haras.
- **Classe:** a faixa de nível de uma reunião (C, B ou A).
- **Cobertura:** o direito de cruzar uma égua com um garanhão.
- **Gênese:** um dos 2.400 cavalos fundadores.
- **Guinéu (GNS):** a moeda do jogo gratuito. Não sai do jogo.
- **Preço de uso:** o preço do token que o uso do jogo sustenta, sem especulação.
- **Queima:** destruição de token.
- **Registro:** o que torna um cavalo do térreo um cavalo da Liga.
- **Reunião:** uma corrida da Liga, com hora marcada.
- **Tesouraria:** a conta da empresa dentro do mundo.
- **Torneira:** a conta que distribui token de teste. Não existirá fora do teste.
