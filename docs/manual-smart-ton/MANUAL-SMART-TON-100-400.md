# Smart TON 100 · 200 · 300 · 400 — Manual do usuário

**Aupus Energia** · Hardware V2 (placa rev. v1b) · Manual rev. 1.0 · dezembro/2026

> **Nota para o layout (remover na versão publicada):** marcadores `🖼 FIGURA` indicam onde entra uma imagem.
> Itens marcados com `⚠ CONFIRMAR` ainda não foram verificados em bancada e não devem ser impressos como estão
> (lista completa no fim do documento). Este manual é da **V2**; a linha V1 (Smart TON 1–4) tem manual próprio.

---

## 1. O que é a Smart TON

A Smart TON é o equipamento de campo da plataforma **NexON**. Ela fica no quadro elétrico do cliente e:

- **lê** inversores solares, medidores de energia, relés de proteção e outros equipamentos por Modbus (RS485 ou rede);
- **lê** contatos (entradas digitais), sinais analógicos e o medidor da concessionária (SSU);
- **comanda** cargas pelos relés e saídas (modelos 300 e 400);
- **envia** tudo para o NexON pela internet (Ethernet ou WiFi), ou por rádio LoRa até outra Smart TON que tenha internet (modelos 200 e 400).

A configuração é feita no NexON: o diagrama IoT da instalação define o que a TON lê e comanda, e o NexON gera e grava o firmware.

🖼 FIGURA: foto da Smart TON 400 montada no trilho, com bornes identificados.

## 2. Modelos

Todos os modelos usam a mesma placa; muda o que vem montado.

| Recurso | **100** | **200** | **300** | **400** |
|---|:-:|:-:|:-:|:-:|
| Ethernet + WiFi | ✔ | ✔ | ✔ | ✔ |
| RS485 (Modbus RTU) | ✔ | ✔ | ✔ | ✔ |
| Entradas digitais (contato seco) | 8 | 8 | 8 | 8 |
| Entradas analógicas 0–24 V | 2 | 2 | 2 | 2 |
| Entrada SU+ (medidor da concessionária / contato) | ✔ | ✔ | ✔ | ✔ |
| Saídas PWM (open-drain) | 8 | 8 | 8 | 8 |
| Saídas a transistor | 4 | 4 | 4 | 4 |
| **Rádio LoRa** | — | ✔ | — | ✔ |
| **Relés** | — | — | 8 | 8 |
| Cartão microSD (memória offline) | ✔ | ✔ | ✔ | ✔ |

**Como escolher:**
- Só leitura, com internet no local → **100**.
- Só leitura, sem internet no local (ou internet distante) → **200**, falando por LoRa com outra TON.
- Leitura e comando, com internet → **300**.
- Leitura e comando, sem internet → **400**.

## 3. Especificações técnicas

| Item | Valor |
|---|---|
| Processador | ESP32-S3, dual-core 240 MHz, 8 MB de flash |
| Alimentação | **5 V CC** (borne J1 ou USB-C). **Não ligar 12 V nem 24 V** |
| Fonte recomendada | **5 V / 5 A** (mínimo 3 A) |
| Ethernet | RJ45 10/100 Mbit/s |
| WiFi | 2,4 GHz, 802.11 b/g/n (não opera em 5 GHz). Até 4 redes cadastradas, troca automática |
| RS485 | half-duplex, proteção ESD ±15 kV, Modbus RTU mestre, padrão 9600 bps 8N1 |
| LoRa (200/400) | 850–930 MHz, até 30 dBm (1 W), antena SMA. Alcance típico de vários km com visada; até ~10 km em condições ideais |
| Relés (300/400) | 8 relés, bobina 5 V. Contato: ⚠ CONFIRMAR (datasheet cita 5 A / 250 V CA) |
| Entradas digitais | 8, optoacopladas, **contato seco** entre o borne e o GND da placa |
| Entradas analógicas | 2 (AN1, AN2), 0–24 V (máx. ~26 V), 12 bits, impedância ~25 kΩ |
| Entradas 4–20 mA | AN_C1, AN_C2 presentes na placa, **não disponíveis nesta revisão** |
| Saídas PWM | 8 canais open-drain (comutam o negativo da carga), 0–100 %. Limites de tensão/corrente: ⚠ CONFIRMAR |
| Saídas a transistor | 4 (TR1–TR4), coletor aberto, até 30 V / 300 mA por canal |
| Memória offline | microSD (até ~5 MB de mensagens guardadas sem conexão) |
| Dimensões | 120 × 100 mm, 4 furos de fixação |
| Temperatura de operação | 0 a 60 °C |
| Atualização de firmware | remota (OTA) pela internet, ou USB-C |

## 4. Segurança

- **Alimente somente com 5 V CC.** A placa não tem conversor de 12/24 V: tensão maior queima o regulador e o processador. É o erro mais comum em quadro, onde a fonte disponível costuma ser de 24 V.
- **Entradas digitais são contato seco.** Não aplique tensão nos bornes das entradas: ligue apenas um contato (relé, chave, boia) entre a entrada e o GND da placa.
- **Relés comandados remotamente** podem ligar e desligar cargas sem aviso local. Sinalize o quadro (ver §12) e desenergize a carga antes de mexer na fiação.
- Instalação feita por profissional qualificado, com o quadro desenergizado.
- Não grave na Smart TON V2 um firmware feito para a V1 (Smart TON 1–4): a numeração dos relés é diferente e o relé errado seria acionado. O NexON gera o firmware certo pelo modelo escolhido no diagrama.

## 5. Bornes e conectores

🖼 FIGURA: vista superior da placa V2 com cada borne numerado (J1, X1–X8, X12, X11, X77, X14, X88, RS485, RJ45, USB-C, SMA, microSD, botões).

| Borne | Função | Observação |
|---|---|---|
| **J1** (+ / –) | Alimentação 5 V CC | Respeitar a polaridade |
| **USB-C** | Gravação e console | Também alimenta a placa (bancada) |
| **RJ45** | Ethernet | |
| **RS485** (A / B) | Barramento Modbus RTU | ⚠ CONFIRMAR qual borne é A e qual é B na serigrafia |
| **X1 … X8** | Relés 1 a 8 (300/400) | 3 terminais por relé: ⚠ CONFIRMAR ordem (comum / NA / NF) |
| **X12** | Entradas digitais 1 a 8 + GND | Contato seco entre a entrada e o GND |
| **X11** | Saídas a transistor TR1–TR4 + GND | Coletor aberto |
| **X77** | Analógicas | X77-3 = AN1 · X77-1 = AN2 · X77-2 = GND · X77-5 = AN_C1 · X77-4 = AN_C2 (4–20 mA, não disponíveis) |
| **X14** | SU+ | X14-2 = SU+ · X14-1 = GND |
| **X88** | Saídas PWM 1 a 8 | Open-drain |
| **SMA** | Antena LoRa (200/400) | Nunca transmitir sem antena |
| **microSD** | Cartão de memória | Guarda mensagens quando falta conexão |
| **RESET / BOOT** | Botões | RESET reinicia; BOOT é usado só em gravação manual |

> Atenção para quem conhece a V1: os nomes dos bornes mudaram. Na V2, **X8 é o relé 8**; as analógicas
> passaram para **X77** e o PWM para **X88**.

## 6. Instalação

### 6.1 Montagem
1. Fixe a TON no quadro (trilho ou placa de montagem), longe de contatores de potência e cabos de média tensão.
2. Nos modelos 200/400, instale a antena LoRa **antes de ligar**, fora do quadro metálico quando possível (o quadro fechado bloqueia o sinal).

### 6.2 Alimentação
1. Use uma fonte de **5 V CC, 5 A** (mínimo 3 A), de trilho DIN.
2. Ligue com cabo curto e de bitola adequada. Com os relés ligados, a tensão no J1 deve ficar **acima de 4,8 V**.
3. Onde a TON precisa avisar falta de energia ou manter comando durante quedas, alimente a TON **e o roteador** por fonte com bateria ou nobreak.

### 6.3 Rede
- **Ethernet** é a conexão preferida. Sem cabo, a TON usa o WiFi automaticamente.
- **WiFi**: somente 2,4 GHz. As redes (até 4) são informadas no NexON e gravadas na TON.
- **Sem internet no local** (200/400): a TON fala por LoRa com outra Smart TON LoRa que tenha internet (gateway). Ver §8.

### 6.4 RS485 (Modbus)
1. Par trançado blindado; A com A, B com B, em barramento (não em estrela).
2. Configure cada equipamento para **9600 bps, 8N1**, com endereço Modbus único no barramento.
3. **Nunca ligue a TON num RS485 que já tem outro mestre** (por exemplo, o datalogger do fabricante do inversor): os dois mestres colidem e um derruba o outro. Nesses casos a TON lê pelo datalogger, via rede (Modbus TCP).

### 6.5 Entradas digitais (X12)
Contato seco entre a entrada (1 a 8) e o GND do X12: fechado = 1, aberto = 0. A inversão (contato NF) é configurada no NexON.

🖼 FIGURA: ligação de um contato seco (chave/boia) entre X12-n e GND.

### 6.6 Entradas analógicas (X77)
AN1 e AN2 medem tensão de 0 a 24 V em relação ao GND (X77-2). Use para sensores com saída em tensão, sinais de presença de tensão CC, etc.

### 6.7 SU+ (X14) — medidor da concessionária
A entrada SU+ lê a **saída serial do usuário (SSU, NBR 14522)** do medidor da concessionária, para o NexON acompanhar energia e fator de potência no ponto de entrega. Sem medidor, a SU+ funciona como mais uma entrada de contato seco.

🖼 FIGURA: ligação da SSU do medidor no X14.

### 6.8 Relés (300/400)
Cada relé tem um conjunto de contatos livres de tensão. Use para comandar bobinas de contatoras, sinaleiros, etc. Para cargas maiores que a capacidade do contato, comande uma contatora.

### 6.9 Saídas PWM (X88) e a transistor (X11)
Saídas que **comutam o negativo** da carga (open-drain / coletor aberto): o positivo da carga vem da fonte externa e o negativo passa pela saída da TON.

## 7. Configuração no NexON

1. No **diagrama IoT** da unidade, adicione a Smart TON do modelo certo (100, 200, 300 ou 400).
2. Informe o **tópico** da instalação, a rede (WiFi/cabo) e ligue no diagrama os equipamentos que ela vai ler (inversores, medidores, relés).
3. Em **Configurar BOs / BIs / AIs** da TON, associe cada relé e cada entrada ao ponto do equipamento correspondente (ex.: relé 1 = "Bombeamento").
4. **Gere o firmware** e grave:
   - **primeira gravação:** pelo cabo USB-C, direto do navegador (Chrome ou Edge);
   - **depois:** pela internet (OTA), sem ir ao local.
5. Ao ligar, a TON aparece **online** no NexON e começa a enviar as leituras.

> O MAC da TON (impresso na etiqueta e mostrado no console USB ao ligar) é a identidade dela no NexON.

## 8. LoRa — TON sem internet (200/400)

- Uma Smart TON **com internet** funciona como **gateway**; as TONs **sem internet** (satélites) falam com ela por rádio.
- O gateway pergunta a cada satélite, em rodízio, pelas leituras e repassa ao NexON. Comandos do NexON fazem o caminho inverso.
- O satélite não tem relógio de internet: a hora das leituras é dada pelo gateway.
- Os módulos LoRa da V2 vêm **configurados de fábrica** (mesmo canal em toda a rede).
- **Atualização remota (OTA) não passa pelo LoRa:** um satélite só é regravado pelo cabo USB.

## 9. Funcionamento

- **Leituras:** cada equipamento é lido a cada poucos segundos; o NexON recebe o resumo a cada minuto.
- **Entradas e relés:** qualquer mudança é enviada na hora.
- **Sem conexão:** as mensagens ficam no cartão microSD e são enviadas, com a hora certa, quando a conexão volta.
- **Hora:** sincronizada pela internet (NTP), inclusive pelo cabo Ethernet.
- **Auto-recuperação:** se perder o servidor por muito tempo, a TON se reinicia sozinha; o NexON também pode reiniciá-la remotamente.
- **Atualização:** o NexON envia o firmware novo pela internet; a TON grava, reinicia e, se a versão nova não conectar, volta sozinha para a anterior.

## 10. Aplicações típicas

- Monitoramento de usinas solares (inversores, medidores, relés de proteção).
- Medição no ponto de entrega pela SSU do medidor da concessionária.
- Controle de injeção e fator de potência de usinas (300/400).
- Automação de pivô de irrigação, com a sequência rodando na própria TON (300/400).
- Posto de combustível de fazenda com leitor RFID (300/400).
- Aviso de falta de energia da concessionária (com fonte nobreak).

## 11. Solução de problemas

| Sintoma | Verifique |
|---|---|
| TON não liga | Fonte de 5 V no J1, polaridade, tensão ≥ 4,8 V |
| Reinicia sozinha, relés "piscando" | Fonte fraca ou cabo fino/longo: tensão cai quando os relés ligam ou o LoRa transmite. Use 5 V / 5 A |
| Offline no NexON | Cabo de rede / sinal WiFi (só 2,4 GHz) / senha cadastrada / internet do local. Pelo USB, o console mostra a conexão |
| Equipamento RS485 sem leitura | A/B invertidos, 9600 8N1 no equipamento, endereço Modbus, outro mestre no barramento |
| Satélite LoRa sem dados | Antena, distância/obstáculos, gateway online, quadro metálico fechado |
| Relé errado aciona | Modelo errado no diagrama (V1 × V2) — regravar com o modelo certo |
| Entrada não muda | Contato ligado ao GND do X12? Não aplicar tensão na entrada |

**Console USB:** conecte o USB-C a um computador (115200 bps). Ao ligar, a TON mostra versão, MAC, rede e conexão com o servidor.

## 12. Identificação

Cada Smart TON tem uma etiqueta com:
- **SN** (número sequencial de 5 dígitos) e código completo (`modelo-versão-SN`, ex.: `400-V2-00042`);
- **MAC** (identidade de rede, usada no NexON);
- modelo e recursos montados;
- **aviso de alimentação: 5 V CC · NÃO ligar 12/24 V**.

No quadro, uma segunda etiqueta registra a instalação: cliente, função da TON, rede, fonte de alimentação e, quando há relés, o aviso **"COMANDO REMOTO — pode ligar/desligar sem aviso"**.

## 13. Suporte

Aupus Energia · ⚠ CONFIRMAR telefone/e-mail/site de suporte.

---

### Pendências antes de publicar (remover da versão final)

- [ ] Capacidade e tipo dos contatos dos relés (datasheet cita 5 A / 250 V CA, não conferido) e ordem dos 3 terminais (C / NA / NF).
- [ ] Serigrafia do RS485: qual borne é A e qual é B.
- [ ] Limites de tensão/corrente das saídas PWM (X88).
- [ ] Consumo medido (TON 400 com 8 relés + LoRa transmitindo + Ethernet) para fixar a fonte mínima.
- [ ] Significado dos LEDs da placa (se houver indicação para o usuário).
- [ ] Grau de proteção / caixa, garantia, certificações (Anatel para o LoRa/WiFi).
- [ ] Contato de suporte.
- [ ] Código do SN com o nome novo (`400-V2-…` ou `4-V2-…`, como já impresso nas etiquetas atuais).
