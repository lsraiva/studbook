# Studbook — estudo da economia da Liga

1 de dezembro de 2026. Estudo para decisão do dono, feito antes de mudar o relógio dos cavalos registrados e de abrir a cruza na Liga.

**O que este documento é:** um modelo, não uma previsão. Ele usa as regras e as constantes reais do jogo (`server/league.mjs`, `server/world.mjs`) e responde "quem paga quem, e quanto sobra para cada um" sob premissas declaradas. Quantos jogadores virão, com que frequência correm e quão bem montam são entradas, não resultados. Nenhum número aqui é promessa de ganho para ninguém.

Todas as tabelas saem de `tools/economy-sim.mjs` (`node tools/economy-sim.mjs`), que tem testes próprios em `tests/economy.test.mjs`: o dinheiro gasto pelos jogadores fecha, centavo a centavo, com prêmios, donos de haras, tesouraria, queima e bolsa.

---

## 1. Veredito por participante

| Participante | Como está hoje | Com os ajustes da seção 9 |
|---|---|---|
| **Jogador do jogo gratuito** | não é afetado | não é afetado |
| **Jogador médio da Liga** | perde cerca de US$ 10 por mês; 1% termina o mês no positivo | perde US$ 4 a 5 por mês; 20 a 25% terminam no positivo |
| **Quem arrenda um cavalo** | mau negócio: com habilidade média, perde 30 de cada 50 $STUD de inscrição | perto do zero a zero; positivo para quem monta bem |
| **Dono de haras** | retorno muito alto no papel (127% ao ano a 75% de ocupação), mas 7% de ocupação se todos os haras forem vendidos para 200 jogadores | 40 a 60% ao ano a 75% de ocupação, com a ocupação protegida por regra |
| **Comprador de haras médio ou grande** | paga 2 e 4 vezes mais por baia que o pequeno, sem renda a mais | preço por baia alinhado, ou venda adiada até existir a renda extra |
| **Comprador de cavalo gênese** | fraco: paga US$ 25 a 150 por algo que o jogo gratuito entrega por US$ 1 de registro | com o royalty de linhagem da seção 10: cerca de 16 a 20% ao ano no caso base, 4 a 6% no conservador |
| **Detentor do token** | fraco: o uso do jogo sustenta um preço cerca de 30 vezes menor que a referência de US$ 0,01 com 5.000 jogadores, e cai 63% em três anos se a base não crescer | com recompra, reserva queimada e cauções, o preço de uso acompanha o crescimento da base e se sustenta sem ele; continua dependendo de a base crescer (seção 7) |
| **Empresa** | US$ 274 mil de venda primária, uma vez; recorrente de US$ 2 a 4 por jogador da Liga por mês | igual; a tabela anterior de US$ 7,54 por jogador era inviável (seção 8) |

**A conclusão em uma frase:** o ativo que se sustenta como investimento é o **haras**, desde que a venda de haras acompanhe o número de cavalos; o **token**, como está desenhado, é um meio de pagamento e não captura valor; e o **jogador médio paga para jogar** — "ganhar jogando" vale para a minoria que monta melhor que os outros, e isso precisa ser dito assim.

---

## 2. O circuito do dinheiro

Tudo o que alguém ganha na Liga foi pago por outro jogador. A única exceção é o prêmio do mês, e ele só devolve o que foi queimado (razão 1,0 desde a 0.76).

De cada 100 $STUD que os jogadores gastam num mês típico (1.000 jogadores, 2 cavalos cada, uma largada por cavalo a cada dois dias, aluguel padrão):

| Destino | $STUD | O que é |
|---|---|---|
| Voltam em prêmios de corrida | 49 | 80% das inscrições, mais o subsídio da bolsa |
| Voltam no prêmio do mês | 12 | a queima, devolvida |
| Donos de haras | 21 | 70% dos aluguéis das baias de jogadores |
| Tesouraria | 17 | 10% das inscrições, 15% dos aluguéis, e os aluguéis do Haras da Casa |
| Bolsa de prêmios (variação) | 0 | em regime, entra o que sai |

Ou seja: **61% voltam aos jogadores, 21% vão para os investidores de haras e 17% para a empresa.** O jogador médio gasta US$ 25 e recebe US$ 15,50 de volta.

Duas coisas saem dessa tabela e orientam o resto do estudo:

- **O aluguel é o maior custo do jogador e a renda inteira do investidor.** Quem corre pouco paga mais de aluguel do que de inscrição. Mexer no aluguel é mexer nos dois lados ao mesmo tempo (seção 5).
- **O token não sai nem entra.** Abaixo do teto, o que é queimado é reemitido. A oferta em circulação só muda com as liberações de equipe, reserva e tesouraria.

---

## 3. O jogador da Liga

### Quanto custa um mês

Premissas: 1.000 jogadores, 2 cavalos, 0,5 largada por cavalo por dia, corridas com divisões (seção 8), prêmio do mês pago a todos que pontuaram.

| Diferença de habilidade entre jogadores | 10% piores | Mediana | 10% melhores | O melhor | Terminam no positivo |
|---|---|---|---|---|---|
| nenhuma (todos iguais) | −US$ 14,53 | −US$ 9,78 | −US$ 4,69 | +US$ 2,04 | 1% |
| pequena | −US$ 15,70 | −US$ 9,99 | −US$ 3,03 | +US$ 7,72 | 4% |
| média | −US$ 18,26 | −US$ 10,63 | +US$ 0,60 | +US$ 16,88 | 11% |
| grande | −US$ 20,76 | −US$ 11,93 | +US$ 5,13 | +US$ 25,34 | 18% |

A habilidade decide **quem** fica no positivo, não **quanto** volta: em todos os casos voltam 62% do que foi gasto. Não sei qual dessas linhas é a real, porque depende de quanto a montaria muda o resultado, e só há uma corrida da Liga disputada em produção até hoje.

### Poucos jogadores: o problema do começo

A casa completa o campo até 8 cavalos, e o prêmio que um cavalo da casa ganha fica na bolsa. Com poucos inscritos por corrida, a maior parte da bolsa da corrida não chega a ninguém:

| Jogadores | Inscritos humanos por corrida | Voltam em prêmio, de cada 100 de inscrição | Se a casa for mais forte que os jogadores |
|---|---|---|---|
| 50 | 1,3 | 73 | 46 |
| 1.000 | 6,0 | 83 | 83 |

Em regime o subsídio devolve isso, mas ele tem teto de 200 $STUD por corrida, e com um inscrito por corrida a bolsa acumula sem voltar. Hoje são 96 reuniões por dia para meia dúzia de cavalos: em produção, **das 25 reuniões mais recentes, 24 foram canceladas por falta de inscritos**, e na única disputada o jogador chegou em 6º e não recebeu nada.

### O prêmio do mês

| Regra | Teto | Premiados | Maior prêmio | Terminam no positivo |
|---|---|---|---|---|
| 10 primeiros (hoje) | 10.000 $STUD (hoje) | 10 | US$ 11,85 | 1% |
| todos que pontuaram | 10.000 $STUD | 1.000 | US$ 0,28 | 1% |
| 10 primeiros | sem teto de teste | 10 | US$ 363,12 | 1% |
| todos que pontuaram | sem teto de teste | 1.000 | US$ 8,72 | 9% |

Dois achados:

- **O teto de teste (10.000 $STUD) é atingido com cerca de 33 jogadores.** Acima disso o prêmio do mês vira US$ 100 no total e a economia de teste passa a destruir token todo mês, o que não é o que se quer observar. O teto real do cronograma (3,75 milhões por mês no primeiro ano) só é atingido entre 12.000 e 15.000 jogadores, conforme o aluguel.
- **Pagar só 10 haras concentra demais.** Com 1.000 jogadores, toda a queima do mês (US$ 3.065) iria para 10 contas, US$ 363 a primeira. Isso premia quem joga o dia inteiro ou opera várias contas, e deixa 99% dos jogadores sem nada.

---

## 4. Quem arrenda um cavalo

Hoje quem arrenda paga a inscrição inteira (50 $STUD) e fica com 20 a 70% do prêmio. Resultado esperado de uma inscrição, em $STUD, numa corrida cheia:

| Habilidade de quem monta | Vence | Parte de 50%, paga a inscrição toda | Parte de 70%, paga a inscrição toda | Parte de 50%, inscrição dividida |
|---|---|---|---|---|
| média | 13% | **−30,0** | −21,9 | −5,0 |
| 1,5 vez a média | 18% | −23,4 | −12,8 | +1,6 |
| 2 vezes | 22% | −18,3 | −5,6 | +6,7 |
| 3 vezes | 30% | −10,4 | +5,4 | +14,6 |

O dono do cavalo, que não paga nada, ganha de 12 a 40 $STUD por corrida nas mesmas linhas. **Como está, arrendar só vale para quem monta três vezes melhor que a média e ainda consegue 70%.** A porta de entrada para quem não tem cavalo, que era o objetivo, não funciona.

Dividir a inscrição na mesma proporção do prêmio resolve: os dois lados passam a ter o mesmo resultado por corrida e o mesmo interesse.

---

## 5. O dono de haras

É o participante com a melhor conta, e também o que mais depende de uma única variável: **ocupação**.

### Um haras pequeno (6 baias, US$ 150)

Renda do dono por mês, somando aluguel e uma estimativa modesta de certificados e cuidado na cruza:

| Ocupação | Aluguel de US$ 0,20/semana | US$ 1,10/semana (padrão de hoje) | US$ 2,00/semana (teto) |
|---|---|---|---|
| 20% | US$ 0,92 · 7% ao ano | US$ 4,22 · 34% | US$ 7,50 · 60% |
| 40% | US$ 1,84 · 15% | US$ 8,44 · 68% | US$ 14,99 · 120% |
| 60% | US$ 2,76 · 22% | US$ 12,66 · 101% | US$ 22,49 · 180% |
| 80% | US$ 3,68 · 29% | US$ 16,88 · 135% | US$ 29,98 · 240% |
| 100% | US$ 4,60 · 37% | US$ 21,10 · 169% | US$ 37,48 · 300% |

Com o aluguel padrão e boa ocupação, o haras se paga em 7 a 9 meses. **Isso é alto demais para durar**: quem paga é o jogador, para quem o aluguel já é o maior custo, e um retorno desses faria o preço do haras no mercado secundário subir até o rendimento voltar ao normal. O número bonito no papel é sinal de parâmetro desalinhado, não de bom negócio.

### O aluguel visto pelos dois lados

1.000 jogadores, haras com 75% de ocupação:

| Aluguel por semana | Resultado médio do jogador por mês | Jogadores no positivo | Haras por mês | Retorno ao ano | Meses para se pagar |
|---|---|---|---|---|---|
| US$ 0,20 | −US$ 3,00 | 29% | US$ 3,45 | 28% | 43 |
| US$ 0,30 | −US$ 3,72 | 25% | US$ 4,80 | 38% | 31 |
| **US$ 0,50** | **−US$ 5,22** | **20%** | **US$ 7,59** | **61%** | **20** |
| US$ 0,80 | −US$ 7,44 | 13% | US$ 11,68 | 93% | 13 |
| US$ 1,10 (hoje) | −US$ 9,66 | 9% | US$ 15,82 | 127% | 10 |
| US$ 2,00 (teto) | −US$ 16,30 | 2% | US$ 28,11 | 225% | 5 |

Entre US$ 0,30 e 0,50 por semana o jogador perde metade do que perde hoje, um em cada quatro ou cinco termina o mês no positivo, e o haras ainda rende 38 a 61% ao ano. É a faixa em que os dois lados ficam.

### Oferta de baias contra cavalos procurando baia

Os 680 haras do plano somam **5.520 baias** (3.000 nos pequenos, 1.800 nos médios, 720 nos grandes).

| Jogadores da Liga | Cavalos | Ocupação se todos os haras estiverem vendidos | Ocupação só com os pequenos | Haras pequenos que cabem a 75% |
|---|---|---|---|---|
| 200 | 400 | 7% | 13% | 88 |
| 500 | 1.000 | 18% | 33% | 222 |
| 1.000 | 2.000 | 36% | 67% | 444 |
| 2.000 | 4.000 | 72% | 100% | 888 |
| 3.000 | 6.000 | 100% | 100% | 1.333 |

**Este é o risco central para o investidor.** Vender os 500 haras pequenos com 500 jogadores deixa cada dono com um terço das baias ocupadas, e a concorrência entre donos leva o aluguel ao piso da faixa: 20% de ocupação a US$ 0,20 rende 7% ao ano e leva 163 meses para se pagar. O que protege quem compra é uma regra pública de emissão: só se vende haras novo enquanto a ocupação geral estiver acima de um patamar.

### Os tiers

Mesmo aluguel (US$ 0,50) e mesma ocupação (75%):

| Tier | Baias | Preço | Preço por baia | Renda por mês | Retorno ao ano | Preço que daria o mesmo retorno do pequeno |
|---|---|---|---|---|---|---|
| Pequeno | 6 | US$ 150 | US$ 25 | US$ 7,59 | 61% | US$ 150 |
| Médio | 12 | US$ 600 | US$ 50 | US$ 15,17 | 30% | US$ 300 |
| Grande | 24 | US$ 2.500 | US$ 104 | US$ 30,35 | 15% | US$ 600 |

O médio custa o dobro por baia e o grande o quádruplo, e hoje nenhum dos dois tem renda que o pequeno não tenha. A "pista de treino" e o "sediar reuniões" do plano não existem. Para um grande igualar o pequeno só com parte das inscrições, os 30 grandes precisariam receber juntos cerca de 19% de todas as inscrições com 1.000 jogadores — mais do que os 10% que a tesouraria inteira recebe. **Como estão, médio e grande não são atrativos e não deveriam ser vendidos.**

---

## 6. O comprador de cavalo gênese

O que o plano oferece: um fundador com pelagem rara e moldura, coberturas para vender e 2% sobre a venda dos filhos.

- **Para correr**, o gênese não rende mais que qualquer cavalo: as classes igualam o nível, e o resultado esperado de uma inscrição é negativo para o jogador médio.
- **Para vender coberturas**, a conta não fecha para a maioria. Com 1.000 jogadores e carreira de 48 largadas, a Liga precisa de cerca de 625 potros novos por mês. Se metade dos 2.000 cavalos for garanhão e cada um liberar 5 coberturas por mês, a oferta é de 5.000: **oito vezes a procura.** A renda de cruza fica com os poucos melhores garanhões, como nas corridas de verdade.
- **Contra o registro**, o gênese perde: um cavalo criado no jogo gratuito entra na Liga por 100 $STUD (US$ 1). O gênese custa de 25 a 150 vezes isso.

Hoje o gênese é um item de coleção. Para ser mais que isso ele precisa de algo que o cavalo comum não tenha. As opções que vejo, em ordem de força:

1. **Ascendência exigida:** só entra na Liga quem descende de um gênese (o plano já diz isso numa frase, mas a regra de registro não exige). Toda a criação passa a pagar ao comprador de gênese pela cobertura.
2. **Registro mais caro para quem não descende de gênese**, por exemplo US$ 10 a 15.
3. **Coberturas escassas de verdade:** liberar uma a cada cinco largadas, com teto de duas por mês.

Sem uma delas, vender 2.400 gênese a esses preços é vender uma expectativa que o desenho não sustenta.

---

## 7. O detentor do token

### O que o uso do jogo sustenta

As taxas são definidas em dólar e pagas em $STUD (decisão de 30/11). Isso é bom para o jogador e para o dono de haras, cuja renda fica estável em dólar. Mas tem uma consequência: **o jogo precisa de um valor fixo em dólares circulando, não de uma quantidade fixa de tokens.** Se o preço do token cair pela metade, o jogo passa a usar o dobro de tokens e nada mais muda.

Se cada jogador mantiver duas semanas de gasto como saldo, e só 150 milhões de tokens estiverem em circulação no lançamento (venda e comunidade, antes de qualquer liberação):

| Jogadores da Liga | Gasto por mês | Saldo de uso | Preço que só o uso sustenta |
|---|---|---|---|
| 1.000 | US$ 20 mil | US$ 10 mil | US$ 0,00007 |
| 5.000 | US$ 100 mil | US$ 50 mil | US$ 0,00033 |
| 20.000 | US$ 399 mil | US$ 200 mil | US$ 0,00133 |
| 100.000 | US$ 2 milhões | US$ 1 milhão | US$ 0,00666 |

A referência de US$ 0,01 usada para dimensionar as taxas **não é um preço de mercado**: ela avalia o total de tokens em US$ 10 milhões. Com 5.000 jogadores, o uso sustenta um preço 30 vezes menor. Acima disso, o preço seria especulação.

### Por que o token não captura valor

- **A queima é toda devolvida.** Com razão 1,0 e abaixo do teto, a oferta não encolhe.
- **Metade da oferta é de quem está dentro:** equipe (15%), reserva (15%) e tesouraria (20%) somam 500 milhões, que entram em circulação com o tempo. A equipe sozinha libera 4,2 milhões por mês a partir do 13º mês.
- **Nada trava token.** Aluguel, inscrição e serviços são fluxo: o token entra e sai. Não há nada que precise ficar parado.

### O que mudaria isso

| Mecanismo | Efeito | Custo |
|---|---|---|
| **Recompra com receita em dólar:** a empresa compromete uma parte fixa da receita (venda primária e tesouraria) para comprar e queimar | cria procura que não depende de especulação | reduz o caixa da empresa; precisa estar coberto pelo parecer |
| **Caução em $STUD por cavalo registrado**, devolvida quando ele sai da Liga | trava token em proporção ao número de cavalos | mais um custo de entrada para o jogador |
| **Razão do prêmio abaixo de 1,0** (por exemplo 0,7) | a oferta encolhe 30% da queima a cada mês | menos prêmio para o jogador |
| **Haras vendido só em $STUD** | grande procura pontual | contraria a decisão de vender em USDC e Pix |

Nenhuma está decidida. **Recomendo não vender token a ninguém antes de escolher uma**, e apresentar o haras, não o token, como o ativo de rendimento.

### Os mecanismos em três anos, com números

O dono perguntou pela valorização do $STUD. O modelo responde com uma única conta: **quanto valor precisa ficar parado em token, dividido por quantos tokens circulam.** É o preço que o uso do jogo sustenta, sem especulação nenhuma. Não é previsão de preço de mercado; serve para ver para que lado cada regra empurra.

Três trajetórias de crescimento da Liga em 36 meses, que são premissas: conservadora (200 para 1.000 jogadores), base (500 para 5.000) e otimista (1.000 para 20.000). Cada regra soma às anteriores.

| Regra | Parado por jogador | Em circulação no mês 36 | Conservadora | Base | Otimista |
|---|---|---|---|---|---|
| Como está hoje | US$ 9 | 400 milhões | 1,9 vez | 3,8 vezes | 7,5 vezes |
| + caução do dono de haras (US$ 50) e de gênese (US$ 10) | US$ 39 | 400 milhões | 1,9 | 3,8 | 7,5 |
| + caução por cavalo registrado (US$ 5) | US$ 49 | 400 milhões | 1,9 | 3,8 | 7,5 |
| + recompra: 50% da tesouraria e 20% da venda primária | US$ 49 | 173 milhões | 4,0 | 8,7 | 18,8 |
| + reserva queimada e equipe liberada em 48 meses | US$ 49 | 73 milhões | 9,2 | 20,6 | 45,7 |
| + prêmio do mês em 0,7 da queima | US$ 49 | 56 milhões | 12,3 | 27,0 | 58,8 |

(As três últimas colunas são quantas vezes o preço de uso do mês 36 é o do lançamento. A coluna de circulação é a da trajetória base.)

**Esses múltiplos são grandes porque o ponto de partida é minúsculo, e é assim que devem ser lidos.** O preço de uso no lançamento, na trajetória base e com todas as regras, é de US$ 0,00016 por token: o total de tokens avaliado em US$ 165 mil. Vinte vezes isso é US$ 0,003.

O que a tabela ensina:

- **Caução sobe o nível, não o crescimento.** Com as cauções o preço de uso começa cinco vezes mais alto, mas cresce no mesmo ritmo. Ela dá piso.
- **O que muda o crescimento é a oferta.** A recompra mais que dobra o múltiplo; queimar a reserva e alongar a liberação da equipe mais que dobra de novo. Juntas, as duas pesam mais do que todo o resto.
- **A razão 0,7 acrescenta cerca de 30%**, e custa US$ 0,76 por mês a cada jogador, que já é quem menos recebe.
- **Sem regra nenhuma, o crescimento de dez vezes na base vira menos de quatro no preço**, porque a oferta em circulação sobe de 150 para 400 milhões.

### Sem crescimento

| Jogadores, sem mudar em três anos | Como está hoje | Com cauções e recompra | Com todas as regras |
|---|---|---|---|
| 1.000 | cai para 0,37 do valor inicial | 0,64 | 1,93 |
| 5.000 | 0,37 | 0,64 | 1,93 |

Se a Liga parar de crescer, o desenho de hoje perde 63% do preço de uso só com as liberações de equipe e reserva. Com todas as regras, a recompra e a queima sustentam o preço mesmo sem crescimento.

### O preço de lançamento

| Trajetória | Jogadores no lançamento | Preço de uso hoje | Com todas as regras | Total de tokens a esse preço | A referência de US$ 0,01 está |
|---|---|---|---|---|---|
| Conservadora | 200 | US$ 0,00001 | US$ 0,00007 | US$ 66 mil | 152 vezes acima |
| Base | 500 | US$ 0,00003 | US$ 0,00016 | US$ 165 mil | 61 vezes acima |
| Otimista | 1.000 | US$ 0,00006 | US$ 0,00033 | US$ 329 mil | 30 vezes acima |

Um token lançado a US$ 0,01 com 500 jogadores estaria 61 vezes acima do que o uso sustenta. Não quer dizer que cairia 61 vezes, porque mercado tem especulação; quer dizer que tudo acima do preço de uso depende de alguém acreditar, e que a chance de queda logo depois do lançamento é alta. **Lançar perto do que o uso sustenta, com a base que existir, é o que deixa espaço para subir com o crescimento.** A consequência prática é desconfortável: com poucas centenas de jogadores, o token inteiro vale, pelo uso, menos do que a venda de haras e de gênese rende.

### O que o modelo do token não sabe

- **Especulação**, que move preço de token muito mais do que uso no curto prazo, para os dois lados.
- **Se a tesouraria vende os 200 milhões dela.** Supus que não; se vender, a oferta em circulação sobe na mesma medida.
- **Se a equipe e os compradores da venda vendem ao serem liberados.** Supus que tudo o que é liberado circula.
- **Liquidez.** A recompra num mercado raso move o preço mais do que o modelo diz, e a venda também.
- **O crescimento**, que é a premissa de tudo.

---

## 8. A empresa, e a capacidade da Liga

### A Liga não comporta o volume que a tabela de receita supunha

O documento do projeto estimou US$ 7,54 de receita recorrente por jogador supondo 2 largadas por cavalo por dia. Mas há uma reunião a cada 15 minutos com no máximo 8 inscritos: **768 largadas por dia no total.** Com 2 largadas por dia, isso atende 192 jogadores.

| 1.000 jogadores, largadas por cavalo por dia | Inscrições pedidas por dia | Recusadas hoje | Receita da tesouraria por mês, hoje | Com divisões |
|---|---|---|---|---|
| 0,25 | 500 | 3% | US$ 3.495 | US$ 3.518 |
| 0,5 | 1.000 | 27% | US$ 3.866 | US$ 4.268 |
| 1 | 2.000 | 62% | US$ 3.920 | US$ 5.768 |
| 2 | 4.000 | 81% | US$ 3.920 | US$ 8.768 |

"Divisões" é abrir, no mesmo horário, tantas corridas da classe quantas as inscrições pedirem. Sem isso a receita trava em cerca de US$ 3,9 mil por mês, não importa quantos jogadores cheguem.

### A conta da empresa

- **Venda primária:** US$ 342 mil se tudo for vendido, US$ 274 mil para a empresa. Entra uma vez, e a seção 5 mostra que vender tudo cedo prejudica quem comprou.
- **Recorrente:** de US$ 2 a 4 por jogador da Liga por mês, conforme o aluguel. Com 1.000 jogadores, US$ 2 a 4 mil por mês; com 5.000, US$ 10 a 21 mil.
- **Baixar o aluguel reduz a receita da empresa** (15% de cada aluguel): de US$ 4,27 para US$ 2,76 por jogador a US$ 0,50 por semana. É o preço de um jogo em que o jogador fica.

---

## 9. Recomendações, em ordem de importância

| # | Mudança | Para quem melhora | Esforço |
|---|---|---|---|
| 1 | **Regra pública de emissão de haras:** só vender haras novo enquanto a ocupação geral estiver acima de 75%. Na prática, um haras pequeno para cada 4,5 cavalos registrados | investidor | regra de venda, sem código de jogo |
| 2 | **Baixar o aluguel:** padrão de US$ 0,50 por semana (hoje 1,10), faixa de 0,10 a 1,00 | jogador; o investidor continua com 40 a 60% ao ano | constantes |
| 3 | **Dividir a inscrição do arrendamento** na mesma proporção do prêmio | quem arrenda | pequeno |
| 4 | **Prêmio do mês para todos que pontuaram**, na proporção dos pontos, em vez de 10 haras; e subir o teto de teste para que ele não trave aos 33 jogadores | jogador médio; reduz o incentivo a várias contas | pequeno |
| 5 | **Menos reuniões enquanto há poucos jogadores, e divisões quando houver muitos:** o número de corridas acompanha as inscrições | jogador (campos cheios) e empresa (capacidade) | médio |
| 6 | **Carreira do cavalo em largadas** (48), como proposto: o registro cai de 8% para 2% do gasto do jogador, e a baia paga deixa de se perder | jogador e investidor (inquilino que fica) | médio; mexe no motor |
| 7 | **Dar ao gênese uma renda real** antes de vendê-lo: o royalty de linhagem da seção 10, pago da parte da tesouraria, e a venda de gênese acompanhando a Liga como a de haras | comprador de gênese | médio; a empresa abre mão de cerca de um quinto da receita recorrente |
| 8 | **Não vender haras médio e grande** até existir a renda que os diferencia, ou alinhar o preço por baia (US$ 300 e US$ 600) | investidor | decisão de venda |
| 9 | **Token: recompra com receita, reserva queimada e equipe em 48 meses, cauções de investidor**, e lançar perto do preço de uso. Decidir antes de qualquer venda de token | detentor do token | decisão, depois contrato; a empresa abre mão de metade da tesouraria e de um quinto da venda primária |
| 10 | **Coberturas escassas:** uma a cada cinco largadas, teto de duas por mês, em vez de cinco | criador e comprador de gênese | na fase B |

As recomendações 1, 2, 3 e 4 são baratas e mudam o veredito de três participantes. A 6 é a que estava em discussão antes deste estudo, e ele a confirma.

---

## 10. Os números para o comprador: três cenários

Esta seção responde a um pedido do dono: os números precisam convencer quem compra haras e quem compra gênese. A resposta honesta a isso não é apresentar melhor os números de hoje, e sim mudar o desenho até os números verdadeiros serem bons, e mostrá-los com o cenário ruim ao lado do bom. Um comprador que vê só o cenário otimista desconfia; um que vê os três, e a regra que o protege no pior, tem motivo para acreditar no do meio.

Os três casos são premissas sobre jogadores, não previsões:

| Caso | Jogadores da Liga | Largadas por cavalo por dia | Ocupação dos haras | Aluguel por semana | Cavalos da Liga que descendem de gênese |
|---|---|---|---|---|---|
| Conservador | 300 | 0,25 | 40% | US$ 0,30 | 50% |
| Base | 1.000 | 0,5 | 75% | US$ 0,50 | 80% |
| Otimista | 3.000 | 1 | 95% | US$ 0,80 | 95% |

### Haras pequeno (US$ 150, 6 baias)

| Caso | Venda de haras | Ocupação | Renda por mês | Retorno ao ano | Meses para se pagar |
|---|---|---|---|---|---|
| Conservador | acompanha a ocupação | 40% | US$ 2,56 | 20% | 59 |
| Conservador | todos os 680 vendidos | 11% | US$ 0,70 | 6% | 216 |
| Base | acompanha a ocupação | 75% | US$ 7,59 | 61% | 20 |
| Base | todos os 680 vendidos | 36% | US$ 3,67 | 29% | 41 |
| Otimista | acompanha a ocupação | 95% | US$ 14,80 | 118% | 10 |
| Otimista | todos os 680 vendidos | 100% | US$ 15,58 | 125% | 10 |

O que se pode dizer a um comprador, com base nisso: **no caso do meio o haras se paga em menos de dois anos; no caso ruim, em cinco, desde que a venda acompanhe a ocupação.** Sem a regra, o caso ruim são 18 anos. A regra de venda é o argumento, mais do que o retorno.

### Gênese, com um royalty de linhagem (proposto; não existe hoje)

**A regra:** 5% de cada inscrição na Liga de um cavalo que descende de gênese vai para os donos de gênese. Sai da parte da tesouraria (10% da inscrição hoje), então o jogador não paga nada a mais. Metade é repartida entre todos os gênese vendidos, por cotas proporcionais ao preço pago; a outra metade vai por linhagem, para os fundadores cujas linhas os criadores mais usam.

Retorno do comprador típico (a mediana, não a média), com a venda de gênese acompanhando a Liga, um gênese para cada 2,5 cavalos registrados:

| Caso | Gênese vendidos | Fundo por mês | Comum (US$ 25) | Raro (US$ 60) | Lendário (US$ 150) |
|---|---|---|---|---|---|
| Conservador | 240 | US$ 56 | US$ 1,62 ao ano · 6% | US$ 3,18 · 5% | US$ 6,59 · 4% |
| Base | 799 | US$ 600 | US$ 5,12 · 20% | US$ 9,79 · 16% | US$ 24,42 · 16% |
| Otimista | 2.400 | US$ 4.275 | US$ 11,96 · 48% | US$ 23,21 · 39% | US$ 55,18 · 37% |

Três coisas que a tabela não mostra e o comprador precisa saber:

- **Sem a regra de venda, dilui.** Com os 2.400 vendidos no caso base, o retorno médio cai de 21% para 7% ao ano; no conservador, para 1%.
- **A metade por linhagem é desigual por natureza.** No caso base, o melhor lendário recebe US$ 290 por ano, o lendário típico US$ 24 e um em cada dez menos de US$ 20. É o que dá ao gênese o lado de aposta; a metade repartida por cotas é o que garante um piso a todos.
- **A raridade só se justifica com as cotas.** Repartindo igual por cavalo, o comum rende 28% e o lendário 9%, porque pagou seis vezes mais pela mesma parte. Com cotas proporcionais ao preço, os três ficam entre 16 e 20%.

Como a parte fixa é repartida decide quem o gênese atende:

| Parte repartida entre todos | Comum típico | Melhor comum, por ano | Lendário típico | Melhor lendário, por ano | Comuns que se pagam em 5 anos |
|---|---|---|---|---|---|
| 0% (tudo por linhagem) | 20% | US$ 68 | 11% | US$ 548 | 49% |
| 50% | 28% | US$ 39 | 9% | US$ 278 | 100% |
| 100% (tudo igual) | 36% | US$ 9 | 6% | US$ 9 | 100% |

(Esta tabela reparte a parte fixa igual por cavalo, para isolar o efeito; com cotas os números do lendário sobem como na tabela anterior.)

### O que o royalty custa à empresa

Caso base, 1.000 jogadores:

| Royalty | Fundo por mês | Retorno médio do gênese | Receita recorrente da empresa | Depois do royalty | Abre mão de |
|---|---|---|---|---|---|
| 3% | US$ 360 | 13% | US$ 2.756 | US$ 2.396 | 13% |
| 5% | US$ 600 | 21% | US$ 2.756 | US$ 2.156 | 22% |
| 8% | US$ 960 | 34% | US$ 2.756 | US$ 1.796 | 35% |

A venda de gênese rende à empresa US$ 82 mil (80% de US$ 102 mil) uma vez; o royalty de 5% custa US$ 7 mil por ano com 1.000 jogadores e cresce com a base. É trocar receita recorrente por um ativo que se vende.

### Mais renda, e renda que varia: comissão do haras e prêmio do criador

O dono pediu que haras e gênese fossem mais lucrativos, e que o comprador de gênese visse possibilidade real de ganho. Dá para fazer isso de verdade, com dois mecanismos que existem nas corridas reais. Nenhum dos dois está construído.

**Comissão do haras.** O haras fica com uma parte de cada prêmio ganho por cavalo alojado nele, como um treinador, e com uma parte das inscrições desses cavalos. Isso faz um haras render mais que outro: quem atrai bons cavalos ganha mais.

| Caso | Desenho | Haras típico | Um em cada dez | O melhor | O décimo pior | Meses para se pagar |
|---|---|---|---|---|---|---|
| Conservador | só aluguel | 15% ao ano | 29% | 59% | 7% | 82 |
| Conservador | + 10% dos prêmios + 2% das inscrições | 22% | 46% | 79% | 9% | 55 |
| Base | só aluguel | 49% | 86% | 148% | 25% | 24 |
| Base | + 10% dos prêmios + 2% das inscrições | 82% | 134% | 210% | 35% | 15 |
| Base | + 15% dos prêmios + 3% das inscrições | 96% | 157% | 241% | 40% | 12 |
| Otimista | só aluguel | 118% | 176% | 274% | 59% | 10 |
| Otimista | + 10% dos prêmios + 2% das inscrições | 176% | 281% | 469% | 92% | 7 |

(Esta tabela distribui os cavalos pelos haras ao acaso e não conta certificados nem cuidado na cruza, por isso o "só aluguel" do caso base dá 49% e não os 61% da tabela anterior, que supõe ocupação exata e inclui serviços.)

**Prêmio do criador.** Uma parte de cada prêmio ganho por um descendente vai para os fundadores das linhagens dele. É o que dá ao gênese a chance de ganho grande: quem fundar a linhagem do campeão recebe a cada vitória dos descendentes.

| Caso | Desenho | Comum típico | Comum, um em dez | Melhor comum | Lendário típico | Lendário, um em dez | Melhor lendário, por ano |
|---|---|---|---|---|---|---|---|
| Conservador | royalty 5% | 6% ao ano | 9% | 66% | 4% | 6% | US$ 13 |
| Conservador | + 5% dos prêmios dos descendentes | 12% | 19% | 167% | 6% | 9% | US$ 26 |
| Base | royalty 5% | 20% | 28% | 148% | 16% | 42% | US$ 290 |
| Base | + 5% dos prêmios dos descendentes | 36% | 56% | 367% | 25% | 92% | US$ 728 |
| Base | royalty 8% + 10% dos prêmios | 65% | 101% | 674% | 44% | 167% | US$ 1.340 |
| Otimista | royalty 5% | 48% | 65% | 403% | 37% | 91% | US$ 1.710 |
| Otimista | + 5% dos prêmios dos descendentes | 84% | 128% | 1.008% | 56% | 196% | US$ 4.386 |

### Quem paga por isso

Não existe renda nova sem alguém pagando. A comissão e o prêmio do criador saem do prêmio de quem ganha a corrida; a parte das inscrições e o royalty saem da empresa.

| Caso | Sem as duas taxas | Com 10% de comissão e 5% de prêmio do criador | Com 15% e 10% |
|---|---|---|---|
| Conservador: jogador médio por mês | −US$ 3,12 · 20% no positivo | −US$ 3,87 · 13% | −US$ 4,32 · 8% |
| Base | −US$ 5,22 · 20% | −US$ 6,93 · 11% | −US$ 8,02 · 6% |
| Otimista | −US$ 8,94 · 20% | −US$ 12,53 · 12% | −US$ 14,90 · 7% |
| De cada 100 gastos, voltam ao jogador (base) | 74 | 65 | 60 |

E a empresa abre mão de 11 a 12% da receita recorrente com os 2% das inscrições, mais os 22% do royalty.

**O limite está nesta tabela, não nas anteriores.** Cada ponto a mais para o investidor é um ponto a menos para o jogador, e o jogador é quem paga o aluguel, as inscrições e, no fim, o investidor. No desenho mais agressivo, só 6 em cada 100 jogadores terminam o mês no positivo e voltam 60 de cada 100 gastos. Um jogo assim perde jogadores, e com eles a ocupação que sustenta todos os números de cima. O retorno alto no papel se desfaz na prática.

Minha leitura: **10% de comissão e 5% de prêmio do criador** é o ponto em que o investidor ganha bem mais (haras típico de 49% para 82% ao ano, comum típico de 20% para 36%) e o jogador ainda recebe de volta 65 de cada 100. Acima disso o risco passa a ser a própria base.

### O que continua sendo premissa

- **A fração de cavalos da Liga que descende de gênese** (50, 80 e 95% nos três casos) é o número menos conhecido. Se os jogadores preferirem registrar cavalos do jogo gratuito sem sangue gênese, o fundo encolhe na mesma proporção. Nada no desenho obriga a usar gênese; o royalty só paga quando os criadores escolhem essas linhas.
- **Como as linhagens se concentram.** Supus que cavalos melhores têm mais chance de fundar linhas populares, e que linhas de garanhão concentram mais que linhas de égua. O jogo de verdade pode concentrar mais ou menos.
- **Tudo depende de haver Liga.** Com os 24 jogadores de hoje, o fundo é de centavos.

### Como apresentar isso a um comprador

- Mostrar os três casos, com as premissas de cada um na mesma página.
- Mostrar a mediana, não a média nem o melhor caso.
- Publicar as duas regras de venda (haras por ocupação, gênese por cavalos registrados) como compromisso, porque são elas que sustentam o caso conservador.
- Para mostrar a possibilidade de ganho alto, usar "um em cada dez" e "o melhor" ao lado do típico, com esses nomes. É verdadeiro e é o que o comprador quer ver; esconder o típico é o que não pode.
- Não escrever "rende X% ao ano" sem "se" na frente. O retorno é do aluguel e do royalty pagos por jogadores que ainda precisam chegar.

---

## 11. O que o modelo não sabe

- **Quantos jogadores virão e quanto ficam.** Hoje há 24 contas, 4 com token de teste. Tudo acima depende de uma base que ainda não existe; esse continua sendo o maior risco.
- **Quanto a montaria muda o resultado.** Define se 4% ou 18% dos jogadores terminam no positivo.
- **A força dos cavalos da casa** contra os dos jogadores. Com poucos jogadores isso decide se voltam 73 ou 46 de cada 100 de inscrição.
- **Quanto cada jogador corre.** Usei 0,5 largada por cavalo por dia; a única conta que usou a Liga a sério em produção gastou 36 vezes mais em baia, registro e serviços do que em inscrições.
- **O preço do token.** O modelo trabalha em dólar justamente porque as taxas são em dólar; ele não diz quanto o token vale, só quanto o uso sustenta.
- **Custos da empresa**, que não entram em nenhuma conta aqui.

## 12. O estado real, para comparar

Produção, 1 de dezembro de 2026, token de teste: 24 contas, 4 com token; 20.000 $STUD distribuídos pela torneira, 1.667 queimados, nenhum emitido; 1 haras comprado; 2.582 $STUD gastos em baias, 1.200 em registros, 1.314 em cuidado na cruza, 300 em certificados e 150 em inscrições; 1 reunião disputada e 24 canceladas; nenhum ponto marcado; novembro fechou com prêmio zero.
