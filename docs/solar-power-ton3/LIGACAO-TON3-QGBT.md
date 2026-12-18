# Solar Power: ligação da TON3 no QGBT-1250A 800 Vca

**Usina:** STA_BRANCA / GO / SOLAR_POWER / UFV05
**Placa:** TON3, linha **V1** (MAC 28:37:2F:9D:8E:08, SN 000015)
**Painel:** QGBT-1250A 800VCA (projeto Ajel nº 470, folhas 6, 7 e 8)
**Disjuntor:** 6Q1, ABB Emax2 E1.2N 1250 A, Ekip Touch LSI + Ekip Com Modbus RS-485

O que a TON faz neste painel:

| Função | Como |
|---|---|
| Ler o disjuntor (correntes, tensões, potência, estado) | RS485 (Modbus) no Ekip Com |
| **Fechar** o disjuntor | Relé 1 da TON, em paralelo com o "LIGA DISJUNTOR" remoto |
| **Abrir** o disjuntor | Relé 2 da TON, em paralelo com o "DESLIGA DISJUNTOR" remoto |
| Alarmes do transformador (óleo, temperatura, pressão) | Entradas 1, 2 e 3 da TON, por contato seco dos relés 8KA1, 8KA2 e 8KA3 |
| Leitura dos inversores (Logger1000) | WiFi do Logger, sem cabo |

> ⚠️ **Nome repetido:** a TON tem bornes **X1, X2…** e o painel tem réguas **X1, X2…**. São coisas diferentes.
> Neste documento, borne da TON aparece como **TON·X1** e régua do painel como **PAINEL·X1**.

---

## 1. As réguas do painel

![Réguas do painel](foto-reguas-painel.jpg)

Na foto, **em cima** ficam os fios internos do painel e **embaixo** os cabos que vêm de fora.

| Régua | Bornes | O que é (projeto) | Tensão | A TON usa? |
|---|---|---|---|---|
| **PAINEL·X1** | 1 – 2 | Primário do transformador auxiliar 6T1 (folha 6) | ⚠️ **800 Vca** | **Não. Não encostar.** |
| **PAINEL·X2** | 1 (fio 0702) – 2 (fio 0704) | Saída do 6T1, 220 Vca, que alimenta todo o comando pelo 7F1 | 220 Vca | Não (a TON pega depois do 7F1, ver §4) |
| **PAINEL·X3** | 1 – 2 | **LIGA DISJUNTOR** remoto (contato NA → bobina de fechamento YC1) | 220 Vca | **Sim**, relé 1 |
| **PAINEL·X3** | 3 – 4 | **DESLIGA DISJUNTOR** remoto (contato NA → bobina de abertura YO1) | 220 Vca | **Sim**, relé 2 |
| **PAINEL·X4** | 1–2 / 3–4 / 5–6 | Contatos do transformador: óleo / temperatura / pressão → bobinas dos relés 8KA1/2/3 | ⚠️ 220 Vca | **Não. Nunca na entrada da TON.** |
| **PAINEL·XR1** | 1 (fio 0711) – 2 (fio 0712) | RS485 do Ekip Com: **1 = A (W1)**, **2 = B (W2)** | Sinal | **Sim**, TON·X9 |

O transformador auxiliar 6T1 é ligado **antes** do disjuntor 6Q1 (folha 6). Por isso a TON **continua ligada quando o disjuntor abre**: ela consegue avisar o desarme e receber o comando de fechar.

---

## 2. Os bornes da TON V1

![Bornes da TON V1](ton-v1-bornes.png)

Desenho simplificado (placa vista de cima, bornes que serão usados em **negrito** na tabela):

```
                X11 (TR)         X7 (analóg.)     X12 (ENTRADAS)
             5   4   3   2   1    3   2   1    7    6    5    4    3    2    1
            GND TR1 TR2 TR3 TR4  AN1 GND AN2  OPT6 OPT5 OPT4 OPT3 OPT2 OPT1 GND
           ┌──────────────────────────────────────────────────────────────────────┐
           │                                                                      │
  USB-C ───┤                                                     [ LoRa / SMA ]   │
           │                                                                      │
  RJ45  ───┤                    ESP32                                    X8 PWM ├── 2
           │                                                                    ├── 1
           │                                                                      │
           │                                                          X9 RS485 ├── 2 = B
           │                                                                   ├── 1 = A
           │   RL1      RL2      RL3      RL4      RL5      RL6                   │
           │                                                          J1 5 Vcc ├── + / –
           └──────────────────────────────────────────────────────────────────────┘
             X1        X2        X3        X4        X5        X6
           1  2  3   1  2  3   1  2  3   1  2  3   1  2  3   1  2  3
           NA C  NF  NA C  NF  NA C  NF  NA C  NF  NA C  NF  NA C  NF
```

| Borne da TON | Pinos | Uso aqui |
|---|---|---|
| **TON·J1** | + / – | Fonte 5 Vcc |
| **TON·X9** | 1 = A · 2 = B | RS485 do disjuntor |
| **TON·X1** (relé 1) | 1 = NA · 2 = C · 3 = NF | **Fechar disjuntor** (usa C e NA) |
| **TON·X2** (relé 2) | 1 = NA · 2 = C · 3 = NF | **Abrir disjuntor** (usa C e NA) |
| **TON·X12** | 1 = **GND** · 2 = **OPT1** · 3 = **OPT2** · 4 = **OPT3** · 5–7 livres | Alarmes do transformador |
| TON·X3…X6, X7, X8, X11 | — | Não usados |

> **Regra das entradas (X12):** só **contato seco** entre a entrada (OPTn) e o **GND do próprio X12**. Fechado = 1, aberto = 0.
> **Nunca** colocar tensão (220 V, 24 V, nada) numa entrada da TON.
>
> **Siga o nome impresso na placa** (NA / C / NF, OPT1, GND). Antes de ligar os relés, confirme com o multímetro em continuidade, com a TON **desligada**: **C–NF fechado** e **C–NA aberto**.

---

## 3. Ligação ponto a ponto

### 3.1 RS485 do disjuntor → TON·X9

```
   PAINEL·XR1                          TON·X9
   ┌─────────┐                        ┌────────┐
   │ 1 (A) ──┼──── par trançado ──────┼── 1  A │
   │ 2 (B) ──┼──── par trançado ──────┼── 2  B │
   └─────────┘                        └────────┘
        malha (blindagem) → PE do painel, só deste lado
```

| De | Para |
|---|---|
| PAINEL·XR1-1 (fio 0711, W1 = A) | TON·X9-1 (A) |
| PAINEL·XR1-2 (fio 0712, W2 = B) | TON·X9-2 (B) |

- Ligar no **lado de baixo do XR1**, no lugar do cabo que vai hoje para outro aparelho. **Só a TON pode ficar lendo o Ekip**: antes de tirar o cabo atual, descubra para onde ele vai (ESP antigo? Logger?) e avise.
- Se não ler, **inverta A e B** no TON·X9.
- **Configurar o Ekip** (no display do Ekip Touch, menu de comunicação) **antes** do teste: **endereço 1**, **9600 bps**, **8 bits, sem paridade, 1 stop (8N1)**. De fábrica o Ekip vem com **paridade par (8E1) e endereço 247**, e assim a TON não recebe resposta.

### 3.2 Fechar o disjuntor → TON·X1 (relé 1)

```
   PAINEL·X3-1 (0701, fase 220 V) ──┬── contato LIGA remoto (já existe) ──┬── PAINEL·X3-2 (0709 → bobina YC1)
                                    │                                     │
                                    └── TON·X1-2 (C)    TON·X1-1 (NA) ────┘
```

| De | Para |
|---|---|
| PAINEL·X3-1 | TON·X1-2 (**C**) |
| PAINEL·X3-2 | TON·X1-1 (**NA**) |

### 3.3 Abrir o disjuntor → TON·X2 (relé 2)

```
   PAINEL·X3-3 (0701, fase 220 V) ──┬── contato DESLIGA remoto (já existe) ──┬── PAINEL·X3-4 (0710 → bobina YO1)
                                    │                                        │
                                    └── TON·X2-2 (C)    TON·X2-1 (NA) ───────┘
```

| De | Para |
|---|---|
| PAINEL·X3-3 | TON·X2-2 (**C**) |
| PAINEL·X3-4 | TON·X2-1 (**NA**) |

Sobre 3.2 e 3.3:
- A TON entra **em paralelo** com o que já está ligado embaixo do PAINEL·X3. Na foto já existe um cabo de 4 vias ali (comando remoto). **Não tirar.**
- O fio sai do **lado de cima** (interno) ou do lado de baixo junto com o cabo existente, mas sempre **no mesmo borne**: C no borne da fase (X3-1 / X3-3), NA no borne que vai para a bobina (X3-2 / X3-4).
- O relé da TON chaveia **220 Vca** da bobina. A TON dá **pulso de 1 s** (não fica fechado).
- **Não mexer** nos fios dos contatos 13-14 dos 8KA, que também chegam no X3-4: eles abrem o disjuntor sozinhos quando o transformador dá alarme.
- Usar o **NA**, nunca o NF: no NF o disjuntor receberia comando de abrir/fechar com a TON desligada.

### 3.4 Alarmes do transformador → TON·X12

O transformador (TR-02) fecha um contato em cada alarme. Esse contato chega no **PAINEL·X4** com **220 V** e liga as bobinas dos relés **8KA1, 8KA2, 8KA3** (folha 8). A TON lê o **contato NF 21-22** de cada um desses relés, que está **livre** no projeto e é seco (sem tensão).

```
                      8KA1 (óleo)      8KA2 (temperatura)   8KA3 (pressão)
                       21 ─┐ NF          21 ─┐ NF             21 ─┐ NF
   TON·X12-1 (GND) ────────┼─────────────────┼────────────────────┘
                           │                 │
                       22 ─┘             22 ─┘                22 ─┐
                        │                 │                       │
   TON·X12-2 (OPT1) ────┘                 │                       │
   TON·X12-3 (OPT2) ──────────────────────┘                       │
   TON·X12-4 (OPT3) ──────────────────────────────────────────────┘
```

| De | Para | Ponto no NexON |
|---|---|---|
| TON·X12-1 (**GND**) | **21** do 8KA1, 8KA2 e 8KA3 (jumper entre os três) | comum |
| **22** do 8KA1 | TON·X12-2 (**OPT1**) | Nível de óleo baixo |
| **22** do 8KA2 | TON·X12-3 (**OPT2**) | Temperatura alta |
| **22** do 8KA3 | TON·X12-4 (**OPT3**) | Pressão alta |

- Normal: relé 8KA desligado → 21-22 **fechado** → entrada = 1.
- Alarme: 8KA liga → 21-22 **abre** → entrada = 0. No NexON essas entradas ficam marcadas como **NF (invertidas)**.
- **Confira no relé** que os bornes 21 e 22 estão **vazios** antes de usar.
- **Na foto, a parte de baixo do PAINEL·X4 está vazia:** os contatos do transformador ainda não chegaram ao painel. Enquanto não forem ligados, os 8KA nunca acionam e as três entradas ficam sempre "normal".

---

## 4. Alimentação da TON (5 Vcc)

```
 PAINEL·X2 (220 V do 6T1) → 7F1 (2P 10 A) → fios 0701 (F) / 0703 (N)
                                              │
                                              └→ disjuntor 2 A (novo) → fonte 5 Vcc (trilho DIN) → TON·J1 (+ / –)
```

| De | Para |
|---|---|
| Saída do 7F1: fio 0701 (fase) e 0703 (neutro) | Disjuntor novo de 2 A, só da TON |
| Disjuntor novo | Entrada da fonte 5 Vcc (100–240 Vca) |
| Fonte + / – | TON·J1 + / – (respeitar a polaridade) |

- **Nunca 220 V no J1.** Só 5 Vcc. Não usar 12 V nem 24 V.
- Medir a fonte antes de ligar a TON: entre 5,0 e 5,2 V.
- Sem nobreak por enquanto. Se faltar a rede de 800 V, a TON desliga junto (decisão de 17/12; nobreak fica para depois).

---

## 5. Rede (comunicação com o NexON)

Nenhum cabo de rede. A TON usa o **WiFi do Logger1000 / roteador da usina** (configurado no firmware) e lê os inversores pelo Logger1000B (192.168.1.77, porta 502).

> **Antes de ligar a TON, desligue o ESP antigo.** Os dois não podem ficar lendo o Logger ao mesmo tempo (foi isso que travou a porta 502 do Logger em dezembro).
> Hoje a TON3 só lê o inversor 1. A correção do gerador para ler os inversores 2 e 3 (ligados em cadeia) ainda está pendente: regravar a TON por OTA depois.

---

## 6. Ordem de montagem

1. Desligar o **7F1** (comando 220 V). Os bornes PAINEL·X3 e PAINEL·X4 ficam sem tensão.
2. Fixar a TON e a fonte 5 V no trilho, longe dos cabos de 800 V.
3. Ligar a **alimentação** (§4) com a TON ainda **sem** o J1 conectado; ligar o 7F1 e medir 5 V; desligar de novo.
4. Ligar **RS485** (§3.1), **relés** (§3.2 e §3.3) e **entradas** (§3.4).
5. Conferir tudo com o multímetro em continuidade (ver §7, item 1).
6. Desligar o **ESP antigo**.
7. Configurar o **Ekip** em endereço 1, 9600, 8N1.
8. Conectar o J1 e ligar o 7F1.

## 7. Testes antes de entregar

| # | Teste | Resultado esperado |
|---|---|---|
| 1 | Continuidade (TON desligada): TON·X1 C–NA e TON·X2 C–NA | Aberto |
| 2 | TON ligada, NexON mostra a TON online | Dado chegando a cada minuto |
| 3 | Leitura do disjuntor | Correntes, tensões e estado aparecem no NexON (Relay_1 sem erro de comunicação) |
| 4 | Entradas: tirar o fio do OPT1 | Alarme "Nível de óleo baixo" no NexON; recolocar → volta ao normal. Repetir com OPT2 e OPT3 |
| 5 | **Abrir** pelo NexON (com a usina avisada e a carga sem risco) | Disjuntor abre, estado no NexON muda para aberto |
| 6 | **Fechar** pelo NexON | Disjuntor fecha (mola precisa estar carregada), estado muda para fechado |
| 7 | Inversores | Os 3 inversores com dado (o 2 e o 3 só depois da regravação, ver §5) |

---

## Referências

- Projeto do painel: [3) QGBT-1250A 800VCA.pdf](../dj%20abb/3%29%20QGBT-1250A%20800VCA.pdf)
  - Folha 6, força: ![Folha 6](projeto-folha6-forca.png)
  - Folha 7, comando (X2, X3, XR1, bobinas YC1/YO1): ![Folha 7](projeto-folha7-comando.png)
  - Folha 8, alarmes do transformador (X4, 8KA1–3): ![Folha 8](projeto-folha8-alarmes.png)
- Cadastro do disjuntor no NexON: [IOT-ABB-EMAX2-CADASTRO.md](../IOT-ABB-EMAX2-CADASTRO.md)
- Manual da TON: [MANUAL-SMART-TON.md](../manual-smart-ton/MANUAL-SMART-TON.md)
