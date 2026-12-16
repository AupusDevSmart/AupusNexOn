# Smart TON — Manual do usuário

> **Versão publicada (rev. 1.1, 16/12/2026):** `manual-publicado.template.html` → `python3 publicar.py` → `/manual/smart-ton` (QR das etiquetas). Itens ⚠ CONFIRMAR ficaram FORA da publicada (relé: capacidade e ordem C/NA/NF; A/B do RS485; pinos do X7; limites PWM; consumo; IP/garantia/Anatel; suporte). Ao confirmar um item, acrescente no template e rode o publicar.py.

**Aupus Energia** · Linhas **Smart TON 1 · 2 · 3 · 4** (hardware V1) e **Smart TON 100 · 200 · 300 · 400** (hardware V2) · Manual rev. 1.0 · dezembro/2026

> **Nota para o layout (remover na versão publicada):** marcadores `🖼 FIGURA` indicam onde entra uma representação visual (ilustração vetorial, não foto). As figuras prontas estão em `imagens/`.
> Itens marcados com `⚠ CONFIRMAR` ainda não foram verificados em bancada e não devem ser impressos como estão
> (lista completa no fim do documento). Onde as duas linhas diferem, o texto traz uma coluna ou um bloco para cada;
> sugestão de layout: cor/ícone próprio para "V1 (1–4)" e "V2 (100–400)".

---

## 1. O que é a Smart TON

A Smart TON é o equipamento de campo da plataforma **NexON**. Ela fica no quadro elétrico do cliente e:

- **lê** inversores solares, medidores de energia, relés de proteção e outros equipamentos por Modbus (RS485 ou rede);
- **lê** contatos (entradas digitais), sinais analógicos e, na linha 100–400, o medidor da concessionária (SSU);
- **comanda** cargas pelos relés (modelos 3, 4, 300 e 400);
- **envia** tudo para o NexON pela internet (Ethernet ou WiFi), ou por rádio LoRa até outra Smart TON que tenha internet (modelos 2, 4, 200 e 400).

A configuração é feita no NexON: o diagrama IoT da instalação define o que a TON lê e comanda, e o NexON gera e grava o firmware.

🖼 FIGURA (`imagens/fig-linhas.svg`): representação visual da Smart TON 4 e da Smart TON 400 lado a lado (entradas, relés e recursos de cada linha).

## 2. Linhas e modelos

Existem duas linhas de hardware. Dentro de cada linha, todos os modelos usam a mesma placa; muda o que vem montado.

| | **Linha 1–4 (V1)** | **Linha 100–400 (V2)** |
|---|---|---|
| Entradas digitais (contato seco) | 6 | 8 |
| Relés (modelos com comando) | 6 | 8 |
| Entradas analógicas 0–24 V | 2 | 2 |
| Saídas PWM | 1 | 8 |
| Saídas a transistor | 4 | 4 |
| Entrada SU+ (medidor da concessionária / contato) | — | ✔ |
| Ethernet + WiFi + RS485 + microSD | ✔ | ✔ |

O último dígito/centena indica o que vem montado, igual nas duas linhas:

| Modelo | V1 | V2 | Rádio LoRa | Relés | Uso |
|---|:-:|:-:|:-:|:-:|---|
| Leitura | **1** | **100** | — | — | Só leitura, com internet no local |
| Leitura + LoRa | **2** | **200** | ✔ | — | Só leitura, sem internet no local (fala por LoRa com outra TON) |
| Comando | **3** | **300** | — | ✔ | Leitura e comando, com internet |
| Comando + LoRa | **4** | **400** | ✔ | ✔ | Leitura e comando, sem internet |

**Qual linha escolher:** a **100–400** é a linha atual e atende tudo o que a 1–4 atende. Ela é obrigatória quando a
aplicação precisa de mais de 6 entradas ou relés, de saídas PWM, ou de leitura do medidor da concessionária (SSU).

## 3. Especificações técnicas

| Item | Linha 1–4 (V1) | Linha 100–400 (V2) |
|---|---|---|
| Processador | ESP32-S3, dual-core 240 MHz, 8 MB de flash | igual |
| Alimentação | **5 V CC** (borne J1 ou USB-C). **Não ligar 12 V nem 24 V** | igual |
| Fonte recomendada | **5 V / 3 A** ou mais (mínimo 2 A) | **5 V / 5 A** (mínimo 3 A) |
| Ethernet | RJ45 10/100 Mbit/s | igual |
| WiFi | 2,4 GHz, 802.11 b/g/n (não opera em 5 GHz). Até 4 redes cadastradas, troca automática | igual |
| RS485 | half-duplex, ESD ±15 kV, Modbus RTU mestre, padrão 9600 bps 8N1 | igual |
| LoRa (2/4 · 200/400) | 850–930 MHz, até 30 dBm (1 W), antena SMA. Vários km com visada; até ~10 km em condições ideais | igual |
| Relés | 6, bobina 5 V | 8, bobina 5 V |
| Contato dos relés | ⚠ CONFIRMAR (datasheet cita 5 A / 250 V CA) | igual |
| Entradas digitais | 6, optoacopladas, **contato seco** | 8, optoacopladas, **contato seco** |
| Entradas analógicas | 2 (AN1, AN2), 0–24 V (máx. ~26 V), 12 bits | igual, impedância ~25 kΩ |
| Entradas 4–20 mA | — | AN_C1, AN_C2 presentes na placa, **não disponíveis nesta revisão** |
| Entrada SU+ | — | SSU do medidor (NBR 14522) ou contato seco |
| Saídas PWM | 1 canal (X8) | 8, open-drain, 0–100 %. Limites: ⚠ CONFIRMAR |
| Saídas a transistor | 4 (TR1–TR4), coletor aberto, até 30 V / 300 mA por canal | igual |
| Memória offline | microSD (até ~5 MB de mensagens guardadas sem conexão) | igual |
| Dimensões | 120 × 100 mm, 4 furos de fixação | igual |
| Temperatura de operação | 0 a 60 °C | igual |
| Atualização de firmware | remota (OTA) pela internet, ou USB-C | igual |

## 4. Segurança

- **Alimente somente com 5 V CC.** A placa não tem conversor de 12/24 V: tensão maior queima o regulador e o processador. É o erro mais comum em quadro, onde a fonte disponível costuma ser de 24 V.
- **Entradas digitais são contato seco.** Não aplique tensão nos bornes das entradas: ligue apenas um contato (relé, chave, boia) entre a entrada e o GND da placa.
- **Relés comandados remotamente** podem ligar e desligar cargas sem aviso local. Sinalize o quadro (ver §12) e desenergize a carga antes de mexer na fiação.
- Instalação feita por profissional qualificado, com o quadro desenergizado.
- **Não troque firmware entre as linhas.** Um firmware da linha 1–4 gravado numa TON 100–400 (ou o contrário) aciona o relé errado, porque a numeração dos relés e das entradas é diferente. O NexON gera o firmware certo pelo modelo escolhido no diagrama.

## 5. Bornes e conectores

🖼 FIGURA (`imagens/fig-placa-v1.svg`): representação visual da placa V1 vista de cima, desenhada a partir do layout da placa, com cada borne identificado (J1, X1–X6, X12, X11, X7, X8, X9, RJ45, USB-C, SMA, microSD, botões).

🖼 FIGURA (`imagens/fig-placa-v2.svg`): representação visual (ilustrativa) da placa V2 vista de cima, com cada borne identificado; posição e ordem dos pinos seguem a serigrafia (J1, X1–X8, X12, X11, X77, X14, X88, RS485, RJ45, USB-C, SMA, microSD, botões).

| Função | Linha 1–4 (V1) | Linha 100–400 (V2) | Observação |
|---|---|---|---|
| Alimentação 5 V CC | **J1** (+ / –) | **J1** (+ / –) | Respeitar a polaridade |
| Gravação e console | **USB-C** | **USB-C** | Também alimenta a placa (bancada) |
| Ethernet | **RJ45** | **RJ45** | |
| RS485 (A / B) | **X9** | borne **RS485** | ⚠ CONFIRMAR qual borne é A e qual é B na serigrafia |
| Relés | **X1 … X6** (modelos 3/4) | **X1 … X8** (modelos 300/400) | 3 terminais por relé: ⚠ CONFIRMAR ordem (comum / NA / NF) |
| Entradas digitais + GND | **X12** (1 a 6) | **X12** (1 a 8) | Contato seco entre a entrada e o GND |
| Saídas a transistor TR1–TR4 + GND | **X11** | **X11** | Coletor aberto |
| Analógicas | **X7** (AN1, AN2, GND — ⚠ CONFIRMAR ordem) | **X77**: X77-3 = AN1 · X77-1 = AN2 · X77-2 = GND · X77-5 = AN_C1 · X77-4 = AN_C2 | AN_C (4–20 mA) não disponíveis |
| SU+ | — | **X14**: X14-2 = SU+ · X14-1 = GND | |
| PWM | **X8** (1 canal) | **X88** (saídas 1 a 8, open-drain) | |
| Antena LoRa | **SMA** (modelos 2/4) | **SMA** (modelos 200/400) | Nunca transmitir sem antena |
| Cartão de memória | **microSD** | **microSD** | Guarda mensagens quando falta conexão |
| Botões | **RESET / BOOT** | **RESET / BOOT** | RESET reinicia; BOOT só em gravação manual |

> **Atenção: o mesmo nome de borne tem funções diferentes nas duas linhas.** Na V1, **X7 = analógicas e X8 = PWM**;
> na V2, **X8 é o relé 8**, as analógicas ficam no **X77** e o PWM no **X88**. Confira a linha na etiqueta antes de ligar.

## 6. Instalação

### 6.1 Montagem
1. Fixe a TON no quadro (trilho ou placa de montagem), longe de contatores de potência e cabos de média tensão.
2. Nos modelos com LoRa, instale a antena **antes de ligar**, fora do quadro metálico quando possível (o quadro fechado bloqueia o sinal).

### 6.2 Alimentação
1. Use uma fonte de trilho DIN de **5 V CC**: **5 A** na linha 100–400 (mínimo 3 A); **3 A ou mais** na linha 1–4. A fonte de 5 A serve para as duas.
2. Ligue com cabo curto e de bitola adequada. Com os relés ligados, a tensão no J1 deve ficar **acima de 4,8 V**.
3. Onde a TON precisa avisar falta de energia ou manter comando durante quedas, alimente a TON **e o roteador** por fonte com bateria ou nobreak.

### 6.3 Rede
- **Ethernet** é a conexão preferida. Sem cabo, a TON usa o WiFi automaticamente.
- **WiFi**: somente 2,4 GHz. As redes (até 4) são informadas no NexON e gravadas na TON.
- **Sem internet no local** (modelos com LoRa): a TON fala por LoRa com outra Smart TON LoRa que tenha internet (gateway). Ver §8.

### 6.4 RS485 (Modbus)
1. Par trançado blindado; A com A, B com B, em barramento (não em estrela).
2. Configure cada equipamento para **9600 bps, 8N1**, com endereço Modbus único no barramento.
3. **Nunca ligue a TON num RS485 que já tem outro mestre** (por exemplo, o datalogger do fabricante do inversor): os dois mestres colidem e um derruba o outro. Nesses casos a TON lê pelo datalogger, via rede (Modbus TCP).

### 6.5 Entradas digitais (X12)
Contato seco entre a entrada (1 a 6 na V1, 1 a 8 na V2) e o GND do X12: fechado = 1, aberto = 0. A inversão (contato NF) é configurada no NexON.

🖼 FIGURA: ligação de um contato seco (chave/boia) entre X12-n e GND.

### 6.6 Entradas analógicas (X7 na V1 · X77 na V2)
AN1 e AN2 medem tensão de 0 a 24 V em relação ao GND. Use para sensores com saída em tensão, sinais de presença de tensão CC, etc.

### 6.7 SU+ (X14) — medidor da concessionária · só linha 100–400
A entrada SU+ lê a **saída serial do usuário (SSU, NBR 14522)** do medidor da concessionária, para o NexON acompanhar energia e fator de potência no ponto de entrega. Sem medidor, a SU+ funciona como mais uma entrada de contato seco.

🖼 FIGURA: ligação da SSU do medidor no X14.

### 6.8 Relés (modelos 3/4 · 300/400)
Cada relé tem um conjunto de contatos livres de tensão. Use para comandar bobinas de contatoras, sinaleiros, etc. Para cargas maiores que a capacidade do contato, comande uma contatora.

### 6.9 Saídas a transistor (X11) e PWM (X88, só V2)
Saídas que **comutam o negativo** da carga (coletor aberto / open-drain): o positivo da carga vem da fonte externa e o negativo passa pela saída da TON.

## 7. Configuração no NexON

1. No **diagrama IoT** da unidade, adicione a Smart TON do modelo certo (1, 2, 3, 4 ou 100, 200, 300, 400).
2. Informe o **tópico** da instalação, a rede (WiFi/cabo) e ligue no diagrama os equipamentos que ela vai ler (inversores, medidores, relés).
3. Em **Configurar BOs / BIs / AIs** da TON, associe cada relé e cada entrada ao ponto do equipamento correspondente (ex.: relé 1 = "Bombeamento").
4. **Gere o firmware** e grave:
   - **primeira gravação:** pelo cabo USB-C, direto do navegador (Chrome ou Edge);
   - **depois:** pela internet (OTA), sem ir ao local.
5. Ao ligar, a TON aparece **online** no NexON e começa a enviar as leituras.

> O MAC da TON (impresso na etiqueta e mostrado no console USB ao ligar) é a identidade dela no NexON.

## 8. LoRa — TON sem internet (modelos 2/4 · 200/400)

- Uma Smart TON **com internet** funciona como **gateway**; as TONs **sem internet** (satélites) falam com ela por rádio.
- O gateway pergunta a cada satélite, em rodízio, pelas leituras e repassa ao NexON. Comandos do NexON fazem o caminho inverso.
- O satélite não tem relógio de internet: a hora das leituras é dada pelo gateway.
- Canal do rádio: na V1 é configurado pelo próprio firmware; na V2 os módulos vêm **configurados de fábrica** (mesmo canal em toda a rede).
- **Atualização remota (OTA) não passa pelo LoRa:** um satélite só é regravado pelo cabo USB.

## 9. Funcionamento

- **Leituras:** cada equipamento é lido a cada poucos segundos; o NexON recebe o resumo a cada minuto.
- **Entradas e relés:** qualquer mudança é enviada na hora.
- **Sem conexão:** as mensagens ficam no cartão microSD e são enviadas, com a hora certa, quando a conexão volta.
- **Hora:** sincronizada pela internet (NTP), inclusive pelo cabo Ethernet.
- **Auto-recuperação:** se perder o servidor por muito tempo, a TON se reinicia sozinha; o NexON também pode reiniciá-la remotamente (na linha 1–4, em firmwares gravados a partir de set/2026).
- **Atualização:** o NexON envia o firmware novo pela internet; a TON grava, reinicia e, se a versão nova não conectar, volta sozinha para a anterior.

## 10. Aplicações típicas

| Aplicação | Modelos |
|---|---|
| Monitoramento de usinas solares (inversores, medidores, relés de proteção) | todos |
| Repetição LoRa de leituras de locais sem internet | 2/4 · 200/400 |
| Controle de injeção e fator de potência de usinas | 3/4 · 300/400 |
| Automação de pivô de irrigação, com a sequência rodando na própria TON | 3/4 · 300/400 |
| Medição no ponto de entrega pela SSU do medidor da concessionária | 100–400 |
| Posto de combustível de fazenda com leitor RFID | 300/400 |
| Aviso de falta de energia da concessionária (com fonte nobreak) | 100–400 |

## 11. Solução de problemas

| Sintoma | Verifique |
|---|---|
| TON não liga | Fonte de 5 V no J1, polaridade, tensão ≥ 4,8 V |
| Reinicia sozinha, relés "piscando" | Fonte fraca ou cabo fino/longo: tensão cai quando os relés ligam ou o LoRa transmite. Use a fonte recomendada (§3) |
| Offline no NexON | Cabo de rede / sinal WiFi (só 2,4 GHz) / senha cadastrada / internet do local. Pelo USB, o console mostra a conexão. Firmware antigo da linha 1–4: desligar e ligar a alimentação |
| Equipamento RS485 sem leitura | A/B invertidos, 9600 8N1 no equipamento, endereço Modbus, outro mestre no barramento |
| Satélite LoRa sem dados | Antena, distância/obstáculos, gateway online, quadro metálico fechado |
| Relé errado aciona | Modelo errado no diagrama (linha 1–4 × 100–400) — regravar com o modelo certo |
| Entrada não muda | Contato ligado ao GND do X12? Não aplicar tensão na entrada |

**Console USB:** conecte o USB-C a um computador (115200 bps). Ao ligar, a TON mostra versão, MAC, rede e conexão com o servidor.

## 12. Identificação

Cada Smart TON tem uma etiqueta com:
- **SN** (número sequencial de 5 dígitos) e código completo (`modelo-versão-SN`, ex.: `4-V1-00007`, `400-V2-00042`);
- **MAC** (identidade de rede, usada no NexON);
- modelo e recursos montados;
- **aviso de alimentação: 5 V CC · NÃO ligar 12/24 V**.

No quadro, uma segunda etiqueta registra a instalação: cliente, função da TON, rede, fonte de alimentação e, quando há relés, o aviso **"COMANDO REMOTO — pode ligar/desligar sem aviso"**.

## 13. Suporte

Aupus Energia · ⚠ CONFIRMAR telefone/e-mail/site de suporte.

---

### Pendências antes de publicar (remover da versão final)

- [ ] Capacidade e tipo dos contatos dos relés (datasheet cita 5 A / 250 V CA, não conferido) e ordem dos 3 terminais (C / NA / NF), nas duas linhas.
- [ ] Serigrafia: A/B do RS485 (X9 na V1, borne RS485 na V2) e ordem dos pinos do X7 da V1.
- [ ] Limites de tensão/corrente das saídas PWM (X88) da V2.
- [ ] Consumo medido (TON 4 e TON 400 com todos os relés + LoRa transmitindo + Ethernet) para fixar a fonte mínima de cada linha.
- [ ] Grau de proteção / caixa, garantia, certificações (Anatel para o LoRa/WiFi).
- [ ] Contato de suporte.
- [ ] Código do SN com o nome novo (`400-V2-…` ou `4-V2-…`, como já impresso nas etiquetas atuais).
