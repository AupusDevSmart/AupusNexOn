# Smart TON 1 · 2 · 3 · 4 — Manual do usuário

**Aupus Energia** · Hardware V1 (placa rev. v1a) · Manual rev. 1.0 · dezembro/2026

> **Nota para o layout (remover na versão publicada):** marcadores `🖼 FIGURA` indicam onde entra uma imagem.
> Itens marcados com `⚠ CONFIRMAR` ainda não foram verificados em bancada e não devem ser impressos como estão
> (lista completa no fim do documento). Este manual é da **V1**; a linha V2 (Smart TON 100–400) tem manual próprio.

---

## 1. O que é a Smart TON

A Smart TON é o equipamento de campo da plataforma **NexON**. Ela fica no quadro elétrico do cliente e:

- **lê** inversores solares, medidores de energia, relés de proteção e outros equipamentos por Modbus (RS485 ou rede);
- **lê** contatos (entradas digitais) e sinais analógicos;
- **comanda** cargas pelos relés (modelos 3 e 4);
- **envia** tudo para o NexON pela internet (Ethernet ou WiFi), ou por rádio LoRa até outra Smart TON que tenha internet (modelos 2 e 4).

A configuração é feita no NexON: o diagrama IoT da instalação define o que a TON lê e comanda, e o NexON gera e grava o firmware.

🖼 FIGURA: foto da Smart TON 4 montada, com bornes identificados.

## 2. Modelos

Todos os modelos usam a mesma placa; muda o que vem montado.

| Recurso | **1** | **2** | **3** | **4** |
|---|:-:|:-:|:-:|:-:|
| Ethernet + WiFi | ✔ | ✔ | ✔ | ✔ |
| RS485 (Modbus RTU) | ✔ | ✔ | ✔ | ✔ |
| Entradas digitais (contato seco) | 6 | 6 | 6 | 6 |
| Entradas analógicas 0–24 V | 2 | 2 | 2 | 2 |
| Saídas a transistor | 4 | 4 | 4 | 4 |
| **Rádio LoRa** | — | ✔ | — | ✔ |
| **Relés** | — | — | 6 | 6 |
| Cartão microSD (memória offline) | ✔ | ✔ | ✔ | ✔ |

**Como escolher:**
- Só leitura, com internet no local → **1**.
- Só leitura, sem internet no local (ou internet distante) → **2**, falando por LoRa com outra TON.
- Leitura e comando, com internet → **3**.
- Leitura e comando, sem internet → **4**.

> Precisa de mais entradas/relés, saídas PWM ou leitura do medidor da concessionária (SSU)? Use a linha
> **Smart TON 100–400** (V2): 8 entradas, 8 relés, 8 PWM e entrada SU+.

## 3. Especificações técnicas

| Item | Valor |
|---|---|
| Processador | ESP32-S3, dual-core 240 MHz, 8 MB de flash |
| Alimentação | **5 V CC** (borne J1 ou USB-C). **Não ligar 12 V nem 24 V** |
| Fonte recomendada | **5 V / 3 A** ou mais (a fonte 5 V / 5 A da linha 100–400 também serve). Mínimo 2 A |
| Ethernet | RJ45 10/100 Mbit/s |
| WiFi | 2,4 GHz, 802.11 b/g/n (não opera em 5 GHz). Até 4 redes cadastradas, troca automática |
| RS485 | half-duplex, proteção ESD ±15 kV, Modbus RTU mestre, padrão 9600 bps 8N1 |
| LoRa (2/4) | 850–930 MHz, até 30 dBm (1 W), antena SMA. Alcance típico de vários km com visada; até ~10 km em condições ideais |
| Relés (3/4) | 6 relés, bobina 5 V. Contato: ⚠ CONFIRMAR (datasheet cita 5 A / 250 V CA) |
| Entradas digitais | 6, optoacopladas, **contato seco** entre o borne e o GND da placa |
| Entradas analógicas | 2 (AN1, AN2), 0–24 V (máx. ~26 V), 12 bits |
| Saídas a transistor | 4 (TR1–TR4), coletor aberto, até 30 V / 300 mA por canal |
| Saída PWM (X8) | 1 canal na placa, **não habilitado no firmware atual** |
| Memória offline | microSD (até ~5 MB de mensagens guardadas sem conexão) |
| Dimensões | 120 × 100 mm, 4 furos de fixação |
| Temperatura de operação | 0 a 60 °C |
| Atualização de firmware | remota (OTA) pela internet, ou USB-C |

## 4. Segurança

- **Alimente somente com 5 V CC.** A placa não tem conversor de 12/24 V: tensão maior queima o regulador e o processador. É o erro mais comum em quadro, onde a fonte disponível costuma ser de 24 V.
- **Entradas digitais são contato seco.** Não aplique tensão nos bornes das entradas: ligue apenas um contato (relé, chave, boia) entre a entrada e o GND da placa.
- **Relés comandados remotamente** podem ligar e desligar cargas sem aviso local. Sinalize o quadro (ver §12) e desenergize a carga antes de mexer na fiação.
- Instalação feita por profissional qualificado, com o quadro desenergizado.
- Não grave na Smart TON V1 um firmware feito para a V2 (Smart TON 100–400), nem o contrário: a numeração dos relés e das entradas é diferente. O NexON gera o firmware certo pelo modelo escolhido no diagrama.

## 5. Bornes e conectores

🖼 FIGURA: vista superior da placa V1 com cada borne numerado (J1, X1–X6, X12, X11, X7, X8, X9, RJ45, USB-C, SMA, microSD, botões).

| Borne | Função | Observação |
|---|---|---|
| **J1** (+ / –) | Alimentação 5 V CC | Respeitar a polaridade |
| **USB-C** | Gravação e console | Também alimenta a placa (bancada) |
| **RJ45** | Ethernet | |
| **X9** | RS485 (A / B) | ⚠ CONFIRMAR ordem A/B na serigrafia |
| **X1 … X6** | Relés 1 a 6 (3/4) | 3 terminais por relé: ⚠ CONFIRMAR ordem (comum / NA / NF) |
| **X12** | Entradas digitais 1 a 6 + GND | Contato seco entre a entrada e o GND |
| **X11** | Saídas a transistor TR1–TR4 + GND | Coletor aberto |
| **X7** | Analógicas AN1, AN2 + GND | ⚠ CONFIRMAR ordem dos pinos |
| **X8** | PWM | Reservado (não habilitado) |
| **SMA** | Antena LoRa (2/4) | Nunca transmitir sem antena |
| **microSD** | Cartão de memória | Guarda mensagens quando falta conexão |
| **RESET / BOOT** | Botões | RESET reinicia; BOOT é usado só em gravação manual |

> Atenção: os bornes da V2 têm nomes parecidos com outra função. Na V1, **X7 = analógicas e X8 = PWM**;
> na V2, **X8 é o relé 8**. Confira a versão na etiqueta antes de ligar.

## 6. Instalação

### 6.1 Montagem
1. Fixe a TON no quadro, longe de contatores de potência e cabos de média tensão.
2. Nos modelos 2/4, instale a antena LoRa **antes de ligar**, fora do quadro metálico quando possível (o quadro fechado bloqueia o sinal).

### 6.2 Alimentação
1. Use uma fonte de **5 V CC, 3 A ou mais**, de trilho DIN.
2. Ligue com cabo curto e de bitola adequada. Com os relés ligados, a tensão no J1 deve ficar **acima de 4,8 V**.
3. Onde a TON precisa avisar falta de energia ou manter comando durante quedas, alimente a TON **e o roteador** por fonte com bateria ou nobreak.

### 6.3 Rede
- **Ethernet** é a conexão preferida. Sem cabo, a TON usa o WiFi automaticamente.
- **WiFi**: somente 2,4 GHz. As redes (até 4) são informadas no NexON e gravadas na TON.
- **Sem internet no local** (2/4): a TON fala por LoRa com outra Smart TON LoRa que tenha internet (gateway). Ver §8.

### 6.4 RS485 (Modbus)
1. Par trançado blindado; A com A, B com B, em barramento (não em estrela).
2. Configure cada equipamento para **9600 bps, 8N1**, com endereço Modbus único no barramento.
3. **Nunca ligue a TON num RS485 que já tem outro mestre** (por exemplo, o datalogger do fabricante do inversor): os dois mestres colidem e um derruba o outro. Nesses casos a TON lê pelo datalogger, via rede (Modbus TCP).

### 6.5 Entradas digitais (X12)
Contato seco entre a entrada (1 a 6) e o GND do X12: fechado = 1, aberto = 0. A inversão (contato NF) é configurada no NexON.

🖼 FIGURA: ligação de um contato seco (chave/boia) entre X12-n e GND.

### 6.6 Entradas analógicas (X7)
AN1 e AN2 medem tensão de 0 a 24 V em relação ao GND. Use para sensores com saída em tensão, sinais de presença de tensão CC, etc.

### 6.7 Relés (3/4)
Cada relé tem um conjunto de contatos livres de tensão. Use para comandar bobinas de contatoras, sinaleiros, etc. Para cargas maiores que a capacidade do contato, comande uma contatora.

### 6.8 Saídas a transistor (X11)
Saídas que **comutam o negativo** da carga (coletor aberto): o positivo da carga vem da fonte externa e o negativo passa pela saída da TON.

## 7. Configuração no NexON

1. No **diagrama IoT** da unidade, adicione a Smart TON do modelo certo (1, 2, 3 ou 4).
2. Informe o **tópico** da instalação, a rede (WiFi/cabo) e ligue no diagrama os equipamentos que ela vai ler (inversores, medidores, relés).
3. Em **Configurar BOs / BIs / AIs** da TON, associe cada relé e cada entrada ao ponto do equipamento correspondente (ex.: relé 1 = "Bombeamento").
4. **Gere o firmware** e grave:
   - **primeira gravação:** pelo cabo USB-C, direto do navegador (Chrome ou Edge);
   - **depois:** pela internet (OTA), sem ir ao local.
5. Ao ligar, a TON aparece **online** no NexON e começa a enviar as leituras.

> O MAC da TON (impresso na etiqueta e mostrado no console USB ao ligar) é a identidade dela no NexON.

## 8. LoRa — TON sem internet (2/4)

- Uma Smart TON **com internet** funciona como **gateway**; as TONs **sem internet** (satélites) falam com ela por rádio.
- O gateway pergunta a cada satélite, em rodízio, pelas leituras e repassa ao NexON. Comandos do NexON fazem o caminho inverso.
- O satélite não tem relógio de internet: a hora das leituras é dada pelo gateway.
- Na V1 o módulo LoRa é configurado pelo próprio firmware (canal da rede).
- **Atualização remota (OTA) não passa pelo LoRa:** um satélite só é regravado pelo cabo USB.

## 9. Funcionamento

- **Leituras:** cada equipamento é lido a cada poucos segundos; o NexON recebe o resumo a cada minuto.
- **Entradas e relés:** qualquer mudança é enviada na hora.
- **Sem conexão:** as mensagens ficam no cartão microSD e são enviadas, com a hora certa, quando a conexão volta.
- **Hora:** sincronizada pela internet (NTP), inclusive pelo cabo Ethernet.
- **Auto-recuperação:** se perder o servidor por muito tempo, a TON se reinicia sozinha; o NexON também pode reiniciá-la remotamente (em firmwares gravados a partir de set/2026).
- **Atualização:** o NexON envia o firmware novo pela internet; a TON grava, reinicia e, se a versão nova não conectar, volta sozinha para a anterior.

## 10. Aplicações típicas

- Monitoramento de usinas solares (inversores, medidores, relés de proteção).
- Controle de injeção e fator de potência de usinas (3/4).
- Automação de pivô de irrigação, com a sequência rodando na própria TON (3/4).
- Repetição LoRa de leituras de locais sem internet (2/4).

## 11. Solução de problemas

| Sintoma | Verifique |
|---|---|
| TON não liga | Fonte de 5 V no J1, polaridade, tensão ≥ 4,8 V |
| Reinicia sozinha, relés "piscando" | Fonte fraca ou cabo fino/longo: tensão cai quando os relés ligam ou o LoRa transmite. Use 5 V / 3 A ou mais |
| Offline no NexON | Cabo de rede / sinal WiFi (só 2,4 GHz) / senha cadastrada / internet do local. Pelo USB, o console mostra a conexão. Firmware antigo: desligar e ligar a alimentação |
| Equipamento RS485 sem leitura | A/B invertidos, 9600 8N1 no equipamento, endereço Modbus, outro mestre no barramento |
| Satélite LoRa sem dados | Antena, distância/obstáculos, gateway online, quadro metálico fechado |
| Relé errado aciona | Modelo errado no diagrama (V1 × V2) — regravar com o modelo certo |
| Entrada não muda | Contato ligado ao GND do X12? Não aplicar tensão na entrada |

**Console USB:** conecte o USB-C a um computador (115200 bps). Ao ligar, a TON mostra versão, MAC, rede e conexão com o servidor.

## 12. Identificação

Cada Smart TON tem uma etiqueta com:
- **SN** (número sequencial de 5 dígitos) e código completo (`modelo-versão-SN`, ex.: `4-V1-00007`);
- **MAC** (identidade de rede, usada no NexON);
- modelo e recursos montados;
- **aviso de alimentação: 5 V CC · NÃO ligar 12/24 V**.

No quadro, uma segunda etiqueta registra a instalação: cliente, função da TON, rede, fonte de alimentação e, quando há relés, o aviso **"COMANDO REMOTO — pode ligar/desligar sem aviso"**.

## 13. Suporte

Aupus Energia · ⚠ CONFIRMAR telefone/e-mail/site de suporte.

---

### Pendências antes de publicar (remover da versão final)

- [ ] Capacidade e tipo dos contatos dos relés (datasheet cita 5 A / 250 V CA, não conferido) e ordem dos 3 terminais (C / NA / NF).
- [ ] Serigrafia: ordem A/B do X9 e ordem dos pinos do X7.
- [ ] Consumo medido (TON 4 com 6 relés + LoRa transmitindo + Ethernet) para fixar a fonte mínima.
- [ ] Significado dos LEDs da placa (se houver indicação para o usuário).
- [ ] Grau de proteção / caixa, garantia, certificações (Anatel para o LoRa/WiFi).
- [ ] Contato de suporte.
- [ ] Manter ou não a menção à saída PWM (X8) não habilitada.
