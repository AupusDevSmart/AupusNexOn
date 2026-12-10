# Pivô Fockink Supremo Plus V2: como o painel funciona e o que muda na TON

Estudo de 10/12/2026 para o **Pivô 11 (Fazenda Chimarrão)**, a partir de quatro projetos Fockink:

| Documento | O que é |
|---|---|
| DE-000029-IR-PA rev 17, folhas 7 e 8 (`/var/www/_arquivo/DE-000029-IR-PA (1).pdf`) | Painel central "Supremo Plus V2": CLP, contatores, chaves |
| 442663 rev 06 | Painel TTS 15 kVA (trafo da parte aérea, contator **1K1**) |
| 445077 rev 02 | Caixa elétrica de torre **intermediária** Supremo 220 V |
| 445080 rev 02 | Caixa elétrica da **torre final** Supremo 220 V |

Os três últimos estão em `/var/www/service-nexon/arquivos/projeto pivo focking supreme/`.

> **Segurança elétrica:** as saídas do CLP chaveiam a **fase F (220 Vca)**; a folha 7 diz "SAÍDAS DIGITAIS MÁX. 220Vca". Os bornes XC, XP e XA e o cabo para as torres estão todos em 220 Vca. **Nenhum deles vai direto numa BI da TON (24 Vcc)**: use um relé auxiliar com bobina de 220 Vca e leve os 24 V da TON pelo contato dele.

---

## 1. Visão geral

```
 Painel TTS (trafo)              Painel central (CLP)                    Torres
 ┌──────────────┐  XP3 LIBERA   ┌─────────────────────┐  anel coletor  ┌──────────────────┐
 │ 1K1 ── força │◄──────────────│ 5KA1 + (2KA1|3KA1)  │                │ intermediárias:  │
 │ da parte     │  XP4 retorno  │                     │  XA6 = AM ────►│  inversor segue  │
 │ aérea        │──────────────►│ (emergência, dir,   │  (última torre)│  o sensor TPS    │
 └──────────────┘               │  esq, retorno)      │                │ final: K1 ← AM   │
                                └─────────────────────┘                └──────────────────┘
```

- **Torres intermediárias:** o inversor (Delta VFD4A2MS43) recebe só a força. Ele **segue o sensor de ângulo TPS** (entrada AVI) e se alinha com a torre de fora. Não recebe comando de sentido nem de anda/para.
- **Torre final:** o inversor tem um único comando. O fio **AM** ("comando última torre") energiza o relé **K1** (bobina 100–250 V CA/CC), e o contato 13-14 do K1 fecha a entrada **MI1**.
  - A entrada MI6 fica no DCM por jumper fixo ("seleção torre final").
  - A entrada MI3 fica no DCM por um jumper **provisório**: com ele, a torre fica "parada ou em modo alinhamento". Ele deve ser retirado na obra. **Confira em campo.**
- **Os fios de direita (CZ) e esquerda (MR) chegam às caixas Supremo e não vão a lugar nenhum.** Os bornes XP6/XP7 (direita/esquerda) do TTS só servem para "ATTS analógico e caixas Essencial".

**Conclusão:** no Supremo, **sentido e percentímetro saem por um único fio, o AM**. Os contatores 2KA1/3KA1 não definem o sentido das torres, mas **participam da liberação da parte aérea** (seção 3).

## 2. Cabo de 8 vias para as torres

A sigla de cada sinal é a cor do fio.

| Borne XP (caixa da torre) | Fio | Sinal |
|---|---|---|
| 1.1 / 1 | PT / VM | retorno / fase da **emergência** (laço série) |
| 2 | BR | retorno da linha de pressão (pressostato das torres) |
| 3 | LJ | comando bomba reforço |
| 4 | AZ | neutro |
| 6 | **AM** | **comando última torre** |
| 7 | CZ | comando direita (sem uso no Supremo) |
| 8 | MR | comando esquerda (sem uso no Supremo) |

**Laço de emergência:**
- Começa na fase VM, que é a "saída emergência" XA5, alimentada pelo **retorno da parte aérea** (XP4 do TTS, depois do 1K1).
- Em cada torre passa pela chave liga/desliga **DS**, pelo botão de emergência **S1** e pelo **relé de falha do inversor** (RA-RC).
- Volta pelo PT, chega ao anel coletor XA1 e energiza o **7KA1**.

## 3. Painel central: saídas do CLP (folha 7)

| Saída | Contator / destino | Função |
|---|---|---|
| CQ1 | CLP-C | comum das saídas = **fase F** (só em AUTOMÁTICO, pela chave S1) |
| Q0 | CLP-Q0 → XC2 | "comando última torre": é o que vai no AM nas caixas **Essencial** |
| Q1 | 1KA1 | bombeamento: XL16, via 6KA1 13-14 e 1KA1 13-14 |
| Q2 | 2KA1 | direita (XA7) |
| Q3 | 3KA1 | esquerda (XA8) |
| Q4 | 4KA1 | canhão (XA3), só com a válvula aberta (6KA1 43-44) |
| Q5 | 5KA1 | **contator força** |
| Q6 | 6KA1 | válvula on-off (XB19) |
| Q7 | CLP-Q7 → XC3 | "última torre": é o que vai no AM nas caixas **Super/Supremo** |

**Jumper de configuração XC:**
- Supremo usa jumper **XC1–XC3**, ou seja, **AM = Q7**. Essencial usa XC1–XC2 (AM = Q0).
- XC1 vai ao XA6 (anel coletor, "última torre").
- Do XC1 ao neutro há o resistor **R2 de 2 kΩ / 25 W**, que descarrega o fio longo. Por isso o "baixo" mede uns 50 V e não 0 V.

**Liberação da parte aérea (XP3 → bobina do 1K1 no TTS):**

```
CLP-C ── 5KA1 13-14 (NA) ──┐
                            ├── ( 2KA1 43-44  OU  3KA1 43-44 ) ── XP3  LIBERA PARTE AÉREA
CLP-Q0 ─ 5KA1 31-32 (NF) ──┘
```

- **Automático:** a parte aérea tem força quando **Q5 (5KA1) está ligado E (2KA1 OU 3KA1) está ligado**.
- **Manual:** a liberação vem pelo barramento Q0 (com o 5KA1 desligado), que é alimentado pelo 7KA1 ou pelo bypass S4 (seção 4).
- **Desligar 2KA1 e 3KA1 juntos, ou o 5KA1, corta a força de todas as torres.** É a parada geral verdadeira.

## 4. Modo MANUAL (folha 8): confirma a lógica do AM

**Chave S1:** manual = "desliga CLP", automático = "liga CLP".
- Em manual, os relés **8KA1** e **9KA1** energizam e ligam as chaves frontais às linhas Q.
- Essas linhas são alimentadas pelo **7KA1** (emergência OK) ou pelo **S4 "bypass emergência"**.

| Chave S2 | O que energiza |
|---|---|
| DIREITA | Q2 → **2KA1** |
| ESQUERDA | Q3 → **3KA1** **e** Q7 → **AM (última torre)** |

**Ou seja, de fábrica: AM desligado = direita, AM ligado = esquerda.** Em manual não existe percentímetro: anda sempre a 100 %.

**Partida em manual:** o 7KA1 depende do laço de emergência, que depende da parte aérea energizada. Por isso o operador segura o **S4 (bypass)** para dar a partida. Depois que o laço fecha, o 7KA1 sustenta.

## 5. Entradas do CLP (folha 8) e a "segurança"

| Entrada | Sinal |
|---|---|
| I10 | **Emergência**: 7KA1 43-44, laço das torres fechado |
| I11 | pressostato do centro |
| I12 | falha de energia: TTS XP5, relé de falta/sequência de fase |
| I13 | linha de pressão: XA2, com o temporizador RT1 de 1,5 s |
| I14 | emergência: S4 bypass |
| COM2 (RS485) | **Encoder** (XE1–4: VCC, D−, D+, GND) |

**Por que a "segurança" fica em 0 com o pivô parado:**
1. O laço de emergência é alimentado pela própria parte aérea (fase VM = retorno do TTS depois do 1K1).
2. Parado, a parte aérea está sem força, o 7KA1 cai e a segurança lê 0.
3. Ela só fecha **alguns segundos depois de liberar a parte aérea**, quando os inversores das torres ligam e fecham o relé de falha (RA-RC).

A TON já trata isso: com a saída "Pivo_ligado" (liberação), ela libera primeiro e espera a segurança e a tensão subirem. Hoje espera **5 s**; para o Supremo, sugiro **15 s**, porque os inversores precisam ligar.

**O encoder é lido pelo CLP na COM2.** Se a TON ler o mesmo encoder no mesmo barramento RS485, são **dois mestres** no barramento. Isso segue pendente: separar o barramento por contato quando estiver em modo CLP, ou só a TON ler.

## 6. Percentímetro: o que já foi medido e o que falta

O que o usuário mediu no XC1/XC3 (= Q7) com o CLP:
- Q7 alterna com o percentual. A 10 %, ia para 0 a cada ~6 s; a 50 %, ficava ~26–30 s em cada estado.
- **Q0 é o complemento de Q7.**

Modelo de trabalho, a partir da observação do usuário e coerente com o modo manual:

| Sentido | AM (Q7) desligado | AM (Q7) ligado |
|---|---|---|
| **Direita** | anda | freia |
| **Esquerda** | freia | anda |

Ciclo de **60 s** (a confirmar). A fração "anda" do ciclo = %.

**Dúvida ainda aberta:** um mesmo fio fazendo "esquerda" e "frear a direita" só funciona se, indo para a direita, o AM ligado **parar** a última torre, e não fizer ela andar para trás.
- Como o inversor da torre final transforma o MI1 em sentido/parada depende da parametrização do Delta, que não está no projeto.
- **O ensaio do `pulso 6` resolve isso:** CLP de 5 a 100 % nos dois sentidos, olhando a última torre no estado "freia".

Fatos em aberto que o ensaio responde:
- Período real do ciclo.
- O % do CLP casa com o tempo no estado "anda"?
- Com o pivô parado (5KA1 desligado), em que estado o CLP deixa o Q7?

### 6.1 Ensaio `pulso 6`, DIREITA (10/12, log `_arquivo/teste/log_teste_bi06_direita.txt`)

XC1 lido na BI06 por relé auxiliar, CLP girando para a direita. O número anotado é o valor da IHM em cada ajuste. Pelo usuário, o 1º ajuste foi o máximo aceito (100 %) e o último o mínimo; a unidade ainda não foi confirmada (lâmina em mm? horas por volta?).

| Ordem | Valor IHM | Alto (XC1 ligado) | Período | % alto | Valor × período |
|---|---|---|---|---|---|
| 1 (máximo, 100 %) | 3,79 | 1,01 s | 47,26 s | 2,1 % | 179 |
| 5 | 4,48 | 1,01 s | 40,26 s | 2,5 % | 180 |
| 4 | 5,95 | 1,01 s | 30,70 s | 3,3 % | 183 |
| 3 | 8,95 | 1,01 s | 21,14 s | 4,8 % | 189 |
| 2 | 14,32 | 1,01 s | 13,94 s | 7,2 % | 200 |
| 6 (mínimo) | 75,8 | 1,01 s | 4,23 s | 23,9 % | 320 |

O que o ensaio mostra:
- **Não é um ciclo fixo de 60 s com fração variável.** O XC1 dá sempre um **pulso de 1,0 s**; o que muda é o **intervalo** entre os pulsos, de 4,2 s a 47 s. O tempo é muito estável (±0,02 s).
- Quanto mais lento o ajuste, **mais frequentes** os pulsos. Na direita, o pulso é o evento de "frear/parar", coerente com AM ligado = freia.
- O intervalo é ≈ inversamente proporcional ao valor da IHM (valor × período ≈ 180–200), exceto no mínimo (320), onde o pulso pode ter batido num limite mínimo de intervalo.
- Um pulso de 1 s não explica, sozinho, uma diferença de 20× de velocidade (2 % × 24 % de tempo em "freia"). Logo, **cada pulso deve disparar uma parada mais longa que o próprio pulso** (temporização no inversor da torre final ou parada até a torre realinhar). Isso só se confirma olhando a última torre.
- A medição antiga (§6: "a 50 % ~26–30 s em cada estado") não bate com esta e deve ser descartada; esta é por cronômetro da TON.

**Fórmula (unidade confirmada: lâmina em mm).** Com % = lâmina a 100 % ÷ lâmina = 3,79 ÷ lâmina, os seis pontos caem numa reta com erro < 0,5 %:

> **intervalo entre pulsos ≈ 1,95 s + 45,3 s × %** (pulso de 1,0 s em cada intervalo)

| Lâmina | % | Intervalo calculado | Medido |
|---|---|---|---|
| 3,79 | 100 % | 47,26 | 47,26 |
| 4,48 | 84,6 % | 40,28 | 40,26 |
| 5,95 | 63,7 % | 30,81 | 30,70 |
| 8,95 | 42,3 % | 21,13 | 21,14 |
| 14,32 | 26,5 % | 13,94 | 13,94 |
| 75,8 | 5,0 % | 4,22 | 4,23 |

Ou seja: o mínimo da IHM é 5 % e o "cerca de 80 %" era 84,6 %. Para a TON imitar o CLP na direita basta: **pulso de 1 s no XC1 a cada (1,95 + 45,3 × %) s**. Não se sabe o que a torre faz entre os pulsos, porque não dá para ver a última torre, mas também não é preciso: reproduzir o sinal do CLP reproduz o comportamento.

### 6.2 Ensaio `pulso 6`, ESQUERDA e troca de sentido (10/12, logs `log_teste_bi06_esquerda` e `log_teste_bi06_troca_esq_dir`)

**Esquerda = espelho exato da direita:** o XC1 fica **ligado** e cai para 0 por **1,0 s** a cada intervalo. O intervalo segue a **mesma fórmula** (1,95 + 45,3 × %):

| Lâmina | % | Alto | Baixo | Período |
|---|---|---|---|---|
| 3,79 | 100 % | 46,26 s | 1,00 s | 47,26 s |
| 4,48 | 84,6 % | 39,27 s | 1,00 s | 40,26 s |
| 5,97 | 63,5 % | 29,71 s | 1,00 s | 30,70 s |
| 8,95 | 42,3 % | 20,15 s | 1,00 s | 21,14 s |
| 14,32 | 26,5 % | 12,95 s | 1,00 s | 13,94 s |
| 75,8 | 5,0 % | 3,23 s | 1,00 s | 4,23 s |

(No trecho do 14,32 apareceram três linhas de 4,23 s copiadas do fim do log da direita; foram ignoradas.)

**Troca esquerda → direita a 7,16 mm (52,9 % → 25,92 s pela fórmula; medido 25,92 s):**

| Momento (log) | O que aconteceu |
|---|---|
| 0–104 s | Esquerda: alto 24,92 s / baixo 1,00 s |
| 107,7 s | Pedida a troca: o CLP desliga **todos os contatores** e o XC1 vai a 0 |
| ~16 s depois | Liga 5KA1 (libera parte aérea) e quase junto 2KA1 (direita); a 7KA1 (segurança) sobe sozinha, pelo retorno da parte aérea |
| 125,7 s (18,0 s após o desligamento, ~3 s após os contatores) | XC1 dá o **primeiro pulso de 1 s** e começa o ciclo da direita: alto 1,00 s / baixo 24,91 s |

Na troca **direita → esquerda** (observada, sem log) a sequência é a mesma: desliga tudo, ~16 s, 5KA1 + 3KA1, segurança sobe, ~3 s depois o XC1 **liga e fica ligado**, e começa o ciclo da esquerda.

**Conclusões que fecham o percentímetro:**
- Os dois sentidos usam o mesmo intervalo **T = 1,95 + 45,3 × %** e um "dente" de 1,0 s: na direita o dente é **alto** (XC1 ligado), na esquerda é **baixo**.
- O ciclo **começa ~3 s depois da liberação**, sempre com uma **borda de subida no XC1**: na direita, o pulso de 1 s; na esquerda, o XC1 ligando. Isso apoia a **T1** (§7.1): o inversor da torre final precisa ver o MI1 mudar depois de energizado. Na direita o CLP gera essa borda com o próprio pulso.
- Na troca de sentido o CLP espera **~16 s** com tudo desligado: tempo morto para os inversores apagarem.
- A 100 % (o máximo da IHM) ainda há dente: 1 s a cada 47,26 s.

Pendente:
- (Dispensado: observar a última torre. Não é visível do painel; a fórmula basta para imitar o CLP.)
- Log da troca direita → esquerda (só observada).

## 7. Por que a inversão pela TON falhou (teste de 10/12)

No teste foram mandados `r7 on`, `r3 on`, `r5 on` e depois `r3 off` / `r4 on`.
- A liberação (2KA1 **ou** 3KA1) nunca caiu, porque sempre havia um dos dois ligado.
- O AM não mudou.
- A parte aérea continuou energizada e com o mesmo comando no AM, então o pivô seguiu para o mesmo lado.

O CLP, ao contrário, **desliga tudo e religa** na troca de sentido. Isso derruba o 1K1, os inversores das torres reiniciam e a torre final relê o sentido.

## 7.1 Testes pela serial da TON (10/12) e teorias

Neste documento, **"XC1 (r5)"** = fio amarelo AM = comando última torre. Na TON é a BO05 (`r5`).

| Teste | Ordem dos comandos | Resultado |
|---|---|---|
| A | `r7 on`, `r4 on` (com `r3` dá no mesmo), **`r5 on` por último** | girou para a **esquerda** logo |
| B | tudo desligado; `r7 on` + `r3 on`, **sem mexer no r5** | **demorou e não andou** |
| B2 | (continuação do B) um pulso no `r5` | **depois de um tempo** girou para a **direita** |

O teste A bate com o modo manual da folha 8: ESQUERDA energiza o Q7, ou seja, XC1 ligado = esquerda.

O B/B2 tem três explicações possíveis. **Os projetos não decidem entre elas**: mostram a ligação (K1 → MI1, jumpers MI3/MI6), mas não a parametrização do inversor Delta da torre final.

**T1: o inversor precisa de uma borda no MI1 depois de ligar.**
- É comum um inversor ignorar um comando que já estava presente quando ele energizou (proteção contra partida inesperada).
- No A, o r5 subiu **depois** da liberação e deu a borda.
- No B, o XC1 ficou parado e não houve borda; o pulso do B2 seria a borda que faltava.
- Explicaria também por que o CLP "desliga tudo e religa" na troca de sentido.
- **Se for isso:** a partida para a direita precisa de um pulso no XC1 depois da liberação, e a esquerda precisa ligar o XC1 só depois da liberação.

**T2: não tem relação com o pulso, só demorou.** Depois de liberar a parte aérea:
1. o 1K1 do TTS fecha;
2. os inversores das torres ligam;
3. o laço de emergência fecha pelos relés de falha (RA-RC) de cada torre;
4. a torre final parte com rampa;
5. as intermediárias só andam quando o TPS vê o desalinhamento.

Até se ver movimento, pode levar dezenas de segundos. No A pode ter parecido imediato porque o pivô já vinha de um movimento, ou porque houve mais tempo entre os comandos.

**T3: o inversor só "conhece" uma partida a partir do MI1 ligado.** Por exemplo, o MI1 seria o "habilita/anda" e a direção viria de outro lugar, com o XC1 desligado como estado de repouso. Isso contradiz a direita andando com o XC1 desligado depois do pulso, então é menos provável. Fica anotado porque a parametrização não é conhecida.

**Observação do usuário:** na troca da esquerda para a direita (B), ele desligou tudo e religou. Isso **não derruba a T1**:
- Ao religar com r7 + r3 e o r5 desligado, o inversor da torre final energiza **já com o XC1 parado em desligado**, que é o comando de "direita".
- Se o inversor tiver a proteção de partida, ele ignora esse comando até ver uma mudança no MI1. Desligar e religar não gera essa mudança; o pulso gerou.
- Ressalva: se o tempo desligado foi curto, o inversor pode nem ter apagado (os capacitores seguram alguns segundos). Nos ensaios, **desligado ≥ 20 s**.

### Ensaio 2 (decide a T1), passo a passo

Objetivo: ver se o pivô parte para a **esquerda** quando o XC1 (r5) **já está ligado antes** de liberar a parte aérea, isto é, sem borda depois de o inversor ligar.

Preparação:
- Pivô parado, chave do painel em modo TON, bomba e pressão como no teste A. Se o teste A foi sem água, repetir sem água.
- Serial aberta na TON do Pivô 11, com um relógio ou cronômetro à mão.
- Se possível, alguém vendo a torre final (ou o display do inversor dela) por rádio ou telefone.

| Passo | Comando / ação | Esperar | Anotar |
|---|---|---|---|
| 1 | `r3 off`, `r4 off`, `r5 off`, `r7 off` | **≥ 20 s** (display do inversor da torre final apagado, se visível) | hora |
| 2 | `r5 on` (XC1 ligado ANTES de tudo) | 2 s | — |
| 3 | `r7 on` | 2 s | — |
| 4 | `r4 on`: a parte aérea é liberada nesse momento | **3 min**, olhando se a torre final anda | hora do `r4 on`; anda? quando? |
| 5a | **Se andou para a esquerda sozinho** nos 3 min | — | tempo até andar → **T1 descartada** |
| 5b | **Se NÃO andou:** `r5 off`, 2 s, `r5 on` | 3 min | tempo até andar depois do `r5 on` → se andar, **T1 confirmada** |
| 6 | `r4 off`, `r5 off`, `r7 off` (desliga) | — | — |

Leitura:
- **5a:** o inversor aceita o comando presente na energização. O atraso da direita no teste B foi demora (**T2**), não falta de borda.
- **5b, andando só depois da troca do r5:** o inversor exige uma mudança no MI1 depois de energizar (**T1**). O driver Supremo dá um pulso no XC1 na partida para a direita e só liga o XC1 depois da liberação na partida para a esquerda.
- **5b sem andar nem depois da troca:** nenhuma das teorias. Verificar o jumper MI3 e o display do inversor.

### Ensaio 1 (direita, mede a demora)

| Passo | Comando / ação | Esperar | Anotar |
|---|---|---|---|
| 1 | tudo `off` | ≥ 20 s | — |
| 2 | `r7 on`, depois `r3 on` (r5 desligado) | **3 min** | anda? em quanto tempo? |
| 3 | se não andou: `r5 pulse 1000` | 3 min | tempo até andar depois do pulso |
| 4 | tudo `off` | — | — |

Andar no passo 2 dentro de 3 min → T2, e o tempo anotado é a demora natural da partida. Só andar depois do passo 3 → reforça T1.

**Ensaio que separa as teorias**, resumo:
1. `r7 on` + `r3 on` com o r5 desligado. Esperar **3 min**.
   - Se andar sozinho → **T2** (só demorou; anotar o tempo).
   - Se não andar → `r5 pulse 1000` e cronometrar até andar.
2. Desligar tudo e esperar 20 s. `r5 on` **primeiro**, depois `r7 on` + `r4 on`. Esperar 3 min.
   - Se **não** andar e só andar depois de `r5 off`/`r5 on` → **T1** confirmado.
   - Se andar para a esquerda sozinho → T1 descartado.
3. Pelo CLP, com o `pulso 6` iniciado **antes** da partida (BI06 pelo relé auxiliar): ver se o CLP dá um pulso no Q7 logo depois da partida para a direita. Se der, reforça T1.

**Outras coisas a conferir em campo:**
- Jumper **MI3** da torre final ("C/ jump: torre parada ou modo alinhamento"): se ainda estiver lá, explica comportamento estranho.
- Parametrização do Delta da torre final (grupo das entradas MI1/MI3/MI6 e da proteção de partida ao energizar): se der para ler no display do inversor, resolve a dúvida de vez.

## 8. Driver "Fockink Supremo" proposto para a TON

É um perfil de painel escolhido no modal do pivô (**Padrão** ou **Fockink Supremo**). Os painéis antigos seguem com a lógica atual.

| TON | Contator do painel (no lugar do CLP) | No perfil Supremo |
|---|---|---|
| Bombeamento (BO01 da TON4-3, por LoRa) | 1KA1 / partida da bomba | igual a hoje |
| BO02 | 6KA1 (Q6, válvula) | igual |
| BO03 | 2KA1 (Q2) | **ligada enquanto anda para a direita**: libera a parte aérea |
| BO04 | 3KA1 (Q3) | **ligada enquanto anda para a esquerda**: libera a parte aérea. Mantém as indicações do painel iguais às do CLP e do manual |
| BO05 | XC3/Q7 → AM | **sentido + percentímetro** (tabela da seção 6) |
| BO06 | 4KA1 (Q4, canhão) | igual |
| BO07 "Pivo_ligado" | 5KA1 (Q5, contator força) | ligada enquanto o pivô está ligado |

**Sequências:**
- **Ligar** (igual ao CLP, §6.2):
  1. Bomba e pressão, como hoje.
  2. AM (BO05) **desligado**.
  3. BO07 + BO03 ou BO04: libera a parte aérea.
  4. Espera a **segurança (7KA1)** subir, **dentro da TON**, em até ~15 s.
  5. **~3 s** depois, inicia o ciclo no AM com T = 1,95 + 45,3 × % (s):
     - direita: AM **liga 1,0 s**, desliga (T − 1) s, repete;
     - esquerda: AM **liga (T − 1) s**, desliga 1,0 s, repete.
     Os dois começam com a **borda de subida** do AM.
- **Trocar sentido** (igual ao CLP):
  1. Tudo desligado: BO03, BO04, BO07 e AM.
  2. **Tempo morto de 16 s**, configurável, para os inversores apagarem.
  3. Sequência de Ligar a partir do passo 3, com o novo sentido.
- **Desligar:** BO03/BO04 e BO07 desligadas, AM desligado, depois bomba e válvula.
- **Confirmar giro:** BI03/BI04 vindas de contatos do 2KA1/3KA1 só confirmam que a TON comandou. O giro real é confirmado pelo **encoder** (ângulo andando no sentido certo). A calibração já está em andamento: resolução 360 e anti-horário, porque indo para a direita a contagem cai.
- **Segurança caindo com o pivô girando:** desliga na hora e alarma, como hoje.

**Implementado em 10/12/2026** (falta regravar a TON do Pivô 11 e testar em campo):
- Firmware: perfil `PERFIL_SUPREMO` na lib `pivo_local` + glue (15º argumento do `pivo cfg` = 1; NVS "pf"). Testes no PC: lib 110/110, simulador do glue (AM subindo ~3 s depois da segurança, dente de 1,00 s, período 47,25 s a 100 %, esquerda 24,95/1,00 s a 52,9 %, tempo morto 16 s).
- Sequência na TON: água (bomba + válvula, espera pressão) → BO07 (K5) + BO03/BO04 juntos → segurança e retorno do sentido em até 15 s → 3 s → AM. Segurança só é cobrada depois da liberação. Segurança que não sobe → desliga com motivo "seguranca"; sentido que não confirma → "nao_girou".
- Backend: `pivo_config.parametros.painel_modelo = 'fockink_supremo'` manda o perfil; sem o ponto "Pivô ligado" em BO a partida recusa com mensagem clara.
- Tela: Configuração do pivô → **Modelo do painel** (Padrão | Fockink Supremo).
- Jumper MI3 da torre final: ninguém mexeu nem foi lá; o pivô anda normal pelo CLP, então não é pendência.

**Pendências (originais):**
1. ~~Ensaio `pulso 6`~~ **feito (§6.1/6.2)**: percentímetro e troca de sentido medidos.
2. Confirmar o que cada BO da TON aciona no painel do Pivô 11 (a tabela acima é a ligação proposta).
3. Confirmar o jumper MI3 da torre final retirado.
4. Decidir o barramento RS485 do encoder (CLP × TON).
