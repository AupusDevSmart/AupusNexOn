# Padrão LoRa binário compacto (v1) e rede de manutenção

> **Status: especificação, não implementada** (18/12/2026).
> Regra decidida: **tudo que passa pelo LoRa é binário e codificado**: nada de texto, JSON ou Base64 no ar; cada mensagem com o mínimo de bytes.
> Entra por blocos, a cada ida a campo para regravar TONs (o Pivô 11 está longe).
> Na mesma gravação: **rede WiFi de manutenção** (§10).

## 1. Situação atual e o que deu errado

Rádio: E220-900T30D, modo transparente, half-duplex, MTU 200 B, AUX para CSMA.

| Mensagem | Formato hoje | Tamanho no ar |
|---|---|---|
| Comando | JSON `{to,from,type,cmd_id,cmd,ttl,rr,p2p}` + comando em texto | 110–150 B |
| Ack | JSON `{to,from,cmd_id,status,msg,ttl}` | 80–110 B |
| Status do pivô, entradas, heartbeat, poll | JSON | 60–180 B |
| M160 / SSU | `"$B$"` + Base64(binário) — **sem CRC**, +33 % do Base64 | 50–110 B |
| Separação entre mensagens | quebra de linha (`readStringUntil('\n')`) | — |

Problemas no campo (Pivô 11, dez/2026):

1. **Texto corrompido aceito como válido** (17/12: `pivo__jgQndo` no lugar de `pivo_ligando`). Ruído no fio serial ESP↔E220, fora do CRC do LoRa: ninguém confere a integridade de ponta a ponta.
2. **Subida da satélite E1:A0 perde mais da metade das mensagens** (§12). Mensagem longa no ar = mais chance de cair num pico de ruído ou queda de tensão.
3. **Ack perdido = comando "falhou"** mesmo executado, porque a resposta só tem uma chance.

## 2. Metas

| Meta | Como |
|---|---|
| Mensagem mínima | Endereço de 1 byte, cabeçalho de 4 bytes, campos em bits, códigos numéricos, só o que mudou (§4–§7) |
| Erro nunca vira dado | CRC16 de ponta a ponta, do ESP de origem ao ESP de destino (cobre o fio serial dos dois lados) |
| Ack nunca se perde de vez | **Ack redundante**: toda resposta a poll repete os últimos acks (§7.3) |
| Comando nunca executa 2× nem atrasado | SEQ + cache de respostas + validade (§7) |
| Ninguém de fora comanda | MIC nos comandos (§8) |
| Backend e app não mudam | A gateway traduz binário ↔ JSON na borda do MQTT |

## 3. Enquadramento no fio

**COBS + delimitador `0x00`.** O frame é codificado em COBS (custo de 1 byte a cada 254) e termina em `0x00`. O receptor lê byte a byte numa máquina de estados.

- Frame cortado ou grudado: o CRC falha, o frame é descartado e o próximo `0x00` ressincroniza.
- Convivência: JSON e `$B$` nunca têm `0x00`. Linha que começa com `{` ou `$B$` vai para o parser antigo; o resto, para o COBS. Binário só é enviado a par que anunciou suporte (heartbeat).

## 4. Cabeçalho compacto (4 bytes)

```
byte 0  | VVV TTTTT |  VER (3 bits) · TIPO (5 bits)
byte 1  | ORIGEM    |  id curto do nó (1–254)
byte 2  | DESTINO   |  id curto (255 = todos)
byte 3  | SEQ       |  sequência da origem (0–255)
...     | PAYLOAD   |
+0/4    | MIC       |  só em comandos e eventos de ação (§8)
+2      | CRC16     |  CRC-16/Modbus sobre tudo antes dele
```

**Overhead: 6 bytes** (10 com MIC) + 1–2 de COBS. Hoje: ~70 bytes de JSON.

O que saiu do cabeçalho, e para onde foi:

| Campo | Onde fica | Por quê |
|---|---|---|
| MAC (6 B por endereço) | **id curto de 1 byte**, atribuído pelo gerador por projeto; a gateway tem a tabela id ↔ MAC e traduz para o tópico MQTT | Uma rede LoRa tem poucas TONs; o MAC vai só no heartbeat |
| Rede da usina | **NETID / canal do próprio E220** (filtro no hardware) | O rádio descarta tráfego de outra rede sem gastar byte nem CPU |
| LEN | Implícito: tamanho do frame COBS | — |
| TTL e flags | Só no tipo "repasse" (§6), que tem um byte a mais | Hoje a maioria dos enlaces é direto (§9.2) |
| Contador de boot | Heartbeat (anúncio) | O par zera o dedup daquela origem ao ver um boot novo |

O id curto 0 é reservado; 1 = gateway por convenção. O gerador **recusa** projeto com id repetido.

## 5. Tipos (5 bits)

| TIPO | Mensagem | Direção | Payload típico |
|---|---|---|---|
| 0 | Poll | GW → sat | 0–1 B (máscara do que quer) |
| 1 | Resposta ao poll | sat → GW | acks pendentes + blocos que mudaram (§7.3) |
| 2 | Comando | GW → sat | opcode + args + MIC |
| 3 | Ack imediato | sat → GW | 2 B (SEQ do comando + código) |
| 4 | Evento urgente | sat → GW | 2–4 B + MIC; repete até ack |
| 5 | Heartbeat / anúncio | sat ↔ GW | MAC (6) · versão (2) · boot (1) · capacidades (1) · RSSI ouvido (1) |
| 6 | Repasse | qualquer | TTL+flags (1 B) + frame original |
| 7 | Troca de configuração do rádio | GW → sat | §9.3 |
| 16–23 | Reservado: OTA delta (§11) | — | — |

## 6. Blocos de dados (dentro da resposta ao poll)

A resposta ao poll leva **só os blocos que mudaram**, cada um precedido do seu código de 1 byte. Bloco sem mudança não vai, e a cada 5 min vai o bloco completo, como hoje.

| Código | Bloco | Codificação | Bytes |
|---|---|---|---|
| 0x01 | Entradas/saídas | BI bitmap (1) · BO bitmap (1) | 2 |
| 0x02 | Status do pivô | etapa 2 b · passo 3 b · motivo 5 b · alarmes 6 b · permil 10 b · ângulo 0,1° 12 b · canhão 1 b · água 1 b → empacotado | 5 |
| 0x03 | Encoder | contagem bruta 24 b | 3 |
| 0x04 | Analógicas | n × 12 b | 2–3 |
| 0x10 | M160 | grandezas em inteiros escalados (16 b), só as que mudaram além da banda morta, com máscara de 2 B | 4–40 |
| 0x11 | SSU | campos do bucket de 15 min (inteiros) | ~30 |

Exemplo: pivô girando, só o ângulo mudou → resposta ao poll = cabeçalho 4 + bloco 0x02 (1+5) + CRC 2 = **12 bytes** (hoje ~150).

## 7. Comandos, acks e entrega garantida

### 7.1 Comando (TIPO 2)

`OPCODE (1) · VALIDADE (1) · ARGS · MIC (4)`

| Opcode | Comando | Args | Payload |
|---|---|---|---|
| 0x10 | Ligar pivô | id da ordem 16 b · sentido 1 b · água 1 b · canhão 1 b · tipo parada 2 b · permil 10 b · valor parada 16 b · n trechos 3 b → 6 B + trechos (3 B cada: liga 12 b · desliga 12 b) | 8+ |
| 0x11 | Desligar pivô | — | 2 |
| 0x12 | Percentímetro | permil 10 b | 4 |
| 0x13 | Canhão | liga 1 b + trechos | 3+ |
| 0x14 | Config do pivô | campos binários + CRC da config (2) | ~18 |
| 0x15 | Bomba remota | id curto da TON da bomba (1) · BO liga 4 b · BO desliga 4 b · pulso 16 b | 6 |
| 0x16 | Pedir status | máscara | 3 |
| 0x20 | Relé, estado desejado | nº 4 b · estado 1 b | 3 |
| 0x21 | Relé, pulso | nº (1) · ms 16 b | 5 |
| 0x30 | WiFi de manutenção | liga 1 b · minutos (1) | 4 |

Ligar completo: 4 (cabeçalho) + 8 + 4 (MIC) + 2 (CRC) = **18 bytes** (hoje ~130).

- **VALIDADE** (segundos): cada repassador subtrai o tempo que segurou o frame. Chegou com 0 → descarta e responde "expirado". Não precisa de relógio.
- **Idempotência:** a satélite guarda as últimas 16 respostas por (origem, SEQ). Comando repetido não executa de novo; ela devolve a resposta guardada.

### 7.2 Ack imediato (TIPO 3) e códigos

`SEQ do comando (1) · CÓDIGO (1)` → frame de **8 bytes**.

| Código | Significado |
|---|---|
| 0 | Aceito (vai executar) |
| 1 | Já estava assim (ok) |
| 2 | Expirado |
| 3 | Opcode não suportado → NexON: "regrave a TON" |
| 4 | Argumento inválido |
| 5 | Ocupado |
| 16–63 | Recusas do pivô: 16 condição de partida · 17 sem config · 18 IO incompleto · 19 sem encoder · 20 relés sem controle · 21 já ligado · 22 pivô girando pelo painel · 23 chave em Local · … |
| 64–127 | Recusas de canhão, percentímetro, bomba, oscilografia… |

**Nenhuma palavra no ar, nem "ok".** Os campos de texto de hoje (`status:"ok"`, `msg:"pivo_ligando"`, `"pong"`, `"cmd_ok"`, `"erro"`, nomes de etapa e motivo) somem. Tudo vira código de 1 byte (ou bits dentro de um bloco). O texto para a pessoa é montado só no backend, a partir da tabela. Ack de sucesso = `SEQ · 0x00`, 2 bytes de payload.

A tabela vive **num único arquivo** no gerador, que produz o header C do firmware e o JSON da gateway e do backend. Código fora da tabela: a gateway publica "desconhecido" e o backend confere o estado (como já faz desde 18/12).

### 7.3 Ack redundante (a peça que garante a entrega)

Toda **resposta ao poll** (TIPO 1) começa com os acks dos **últimos 3 comandos** recebidos nos últimos 2 min:

`n acks (1) · [SEQ (1) · CÓDIGO (1)] × n`

- Ack imediato perdido? Ele volta no próximo poll. A gateway já pergunta 3 s depois de um comando e a cada 30 s nas satélites de pivô.
- Custo: 3–7 bytes por resposta durante 2 min após um comando; zero no resto do tempo.
- A gateway só reenvia o comando se **nem o ack imediato nem os 2 polls seguintes** trouxerem a resposta. Na prática, o reenvio deixa de ser o caminho principal.

### 7.4 Ordem na satélite: responder antes de acionar

| Comando | Ordem |
|---|---|
| Ligar, percentímetro, canhão, config, bomba, relé comum | **valida** → **ack imediato** → espera o fim da transmissão (AUX alto) + 300 ms → aciona |
| **Desligar** e paradas de segurança | **aciona primeiro** → ack. Perda coberta pelo ack redundante e pelo status |

O resultado da execução (pressurizou, girou, falhou) vai nos blocos de status e nos eventos.

## 8. Segurança

- **MIC de 4 B** (HMAC-SHA256 truncado), chave por usina gerada pelo NexON, gravada na compilação e nunca exibida. Obrigatório em comando e em evento que dispara ação.
- **Antirrepetição:** SEQ crescente por origem dentro do boot anunciado; MIC válido com SEQ já vista (janela 16) é descartado.
- Telemetria sem MIC: o risco é dado falso, não ação.

## 9. Rádio e tráfego

### 9.1 Configuração do E220

- **Modo de transmissão fixa** com endereço e canal: filtro de rede no hardware (substitui o byte REDE).
- **Byte de RSSI por pacote** habilitado: cada lado mede o sinal do outro.
- **LBT** (escuta antes de transmitir) do E220 habilitado, além do AUX.
- Subpacote de 32 B (os frames cabem inteiros): menos latência e menos perda parcial.
- Configuração lida e reaplicada no boot e informada no heartbeat.

### 9.2 Repasse só onde precisa

A gateway sabe, pelo RSSI dos heartbeats, quem ela ouve direto. Para esses, **ninguém repassa**. O repasse (TIPO 6, TTL ≤ 3) fica só para satélites marcadas no diagrama ou medidas como fora de alcance.

### 9.3 Troca de taxa no ar com volta automática

Mensagem pequena permite baixar a taxa no ar (mais alcance). Troca em 2 fases: a gateway anuncia "nova taxa a partir do SEQ X"; a satélite aplica e, **se não ouvir a gateway em 10 min, volta sozinha** para a taxa anterior.

### 9.4 Tempos

- Gateway: primeiro reenvio de comando em **6 s** (hoje 4 s), com jitter. Antes disso, os polls de confirmação (§7.3).
- Satélite: não manda relatório espontâneo logo após comando; espera o poll de confirmação.

## 10. Rede WiFi de manutenção

Na próxima gravação presencial de cada TON com LoRa:

- A TON ganha a rede **`AUPUS-MANUT`** (senha da empresa, não impressa), usando o suporte a várias redes WiFi que já existe.
- **Satélite:** WiFi **desligado** por padrão; liga por comando 0x30 (N minutos) ou sozinho por 2 min após cada boot procurando `AUPUS-MANUT`. O papel e o roteamento não mudam.
- **Uso:** alguém na fazenda liga o roteador do celular com esse nome perto da TON (ou reinicia a TON). Ela conecta, recebe o OTA normal (target_mac, partição dupla, rollback) e volta à LoRa.
- **Rede falsa com o mesmo nome:** não dá controle; a TON só fala com o nosso broker, e o OTA confere o MAC de destino.

## 11. OTA pela LoRa (futuro)

Só **delta** (~20–100 KB) e só com **rollback por silêncio** (o firmware novo precisa trocar heartbeat com a GW em 10 min, senão volta para a partição anterior). Fatias de ~128 B com SEQ, ack seletivo e retomada. Firmware inteiro (~1,3 MB) pela LoRa está fora de questão.

## 12. Diagnóstico do Pivô 11 (18/12/2026)

A perda é da **subida** dessa satélite, não do momento do ack. Mesma gateway (Chimarrão), últimas 24 h:

| Satélite | Intervalo típico recebido | Maior buraco |
|---|---|---|
| 28:37:2F:9D:82:C0 (bomba, power meter binário) | 1,5 min | 10 min |
| 28:37:2F:9D:8C:5C (Pivôs 1 e 2, power meters) | 1,6 min | 23 min |
| **98:A3:16:EB:E1:A0 (Pivô 11, status/encoder em JSON)** | **11 min** (esperado ≤ 5) | **70 min** |

- Buracos também de madrugada, com o pivô parado e sem relé ligado: perde **mesmo sem carga**.
- Com o pivô ligado (relés acionados) a fonte tem menos folga para o pico de TX: pode piorar justamente na operação.
- Suspeitos: placa E1:A0 (já tinha AN1 morta), antena/conector, fonte de 5 V, frames JSON longos.

**Checklist da visita (vale mesmo antes do binário):**
- Medir a fonte de 5 V **durante uma transmissão**, com o pivô **parado** e com o pivô **ligado**.
- Trocar a antena com a da TON da bomba (que funciona) para comparar.
- Supressor (RC ou varistor) nas bobinas dos contatores; fiação de força longe da TON e da antena.
- Anotar o RSSI nas duas pontas.
- Persistindo: trocar a placa.

## 13. Tabela de falhas

| # | Falha | Tratamento |
|---|---|---|
| 1 | Bit trocado no ar | CRC do LoRa + CRC16 de ponta a ponta |
| 2 | Ruído no fio serial ESP↔E220 (caso `pivo__jgQndo`) | CRC16 de ponta a ponta (o do LoRa não cobre esse trecho) |
| 3 | Frame cortado ou grudado | COBS + CRC16; ressincroniza no `0x00` |
| 4 | Colisão | Frames de 8–20 B, LBT + AUX + jitter, mestre-puxa, sem repasse desnecessário |
| 5 | Ack perdido | Ack redundante nos 2 min seguintes (§7.3) + status confirma |
| 6 | Comando duplicado | Idempotente + cache de 16 respostas por (origem, SEQ) |
| 7 | Comando atrasado | VALIDADE decrementada por salto → "expirado" |
| 8 | TON reinicia, SEQ volta a 0 | Heartbeat com contador de boot zera o dedup daquela origem |
| 9 | Fazenda vizinha no mesmo canal | NETID/endereço do E220 + MIC |
| 10 | Frame forjado ou repetido | MIC + antirrepetição |
| 11 | Opcode ou versão desconhecidos | Código 3 → "regrave a TON", não timeout |
| 12 | Tabela de códigos divergente | Arquivo único gerado para firmware, gateway e backend + vetores de teste |
| 13 | Frame maior que o MTU | Verificado no gerador (não compila); maior frame previsto ~50 B |
| 14 | Id curto repetido | Gerador recusa o projeto |
| 15 | ESP ocupado perde bytes | Buffer RX de 1 KB, leitura em tarefa própria |
| 16 | Rádios com configuração diferente | Config reaplicada no boot e anunciada no heartbeat |
| 17 | Troca de taxa deixa um lado surdo | Volta automática em 10 min (§9.3) |
| 18 | Tempestade de repasse | Repasse só onde precisa, TTL ≤ 3, dedup |
| 19 | Evento urgente perdido | TIPO 4 com ack, repete com recuo até 10 min; status como rede de segurança |
| 20 | Gateway sem internet | Lógica local segue; status no buffer da GW |
| 21 | Queda de energia no meio do frame | CRC descarta; comandos idempotentes |
| 22 | Binário ilegível para depurar | Firmware imprime decodificado no Serial; tópico MQTT de diagnóstico opcional; decodificador no NexON |
| 23 | Par antigo + par novo | Capacidade "bin v1" no heartbeat; GW guarda o modo por par |
| 24 | Evolução de campos | VER no cabeçalho; campos novos no fim; leitor ignora sobra |
| 25 | Enlace fraco de verdade | Mensagem curta + taxa menor ajudam; **hardware (§12) resolve** |

## 14. Blocos de implantação

| Bloco | O que | Campo? |
|---|---|---|
| **0 (feito 17–18/12)** | Servidor: janela 3 envios/30 s + espera; confirma pelo status; config de bomba persistida; ack com código desconhecido confere o estado | Não |
| 1 | Gerador: COBS + cabeçalho compacto + CRC16; ids curtos; tabela única de códigos; heartbeat com capacidades, boot e RSSI; config do E220 (fixo, RSSI, LBT); **rede de manutenção** | Regravar par a par |
| 2 | Comandos, ack imediato, **ack redundante**, MIC, validade, cache de respostas, ordem responder-antes-de-acionar | Mesma visita |
| 3 | Blocos de dados (status, encoder, entradas, M160, SSU) só-o-que-mudou | Mesma visita |
| 4 | Baixar a taxa no ar onde o RSSI pedir (com volta automática) | Não |
| 5 | Remover JSON e `$B$` do rádio | Quando todas as TONs LoRa estiverem no bloco 1+ |
| 6 | OTA delta pela LoRa | Não |

**Pivô 11 (TON4v2 do pivô + TON4-3 da bomba):** primeiro candidato. Na mesma visita: checklist de hardware (§12), blocos 1–3 e rede de manutenção.

## 15. Testes antes do campo

- Vetores fixos (mensagem → bytes) idênticos no firmware, na gateway e no backend, na regressão do gerador (`tools/fw-regress`).
- Bancada com 3 TONs (GW, repetidora, satélite): perda forçada de ack (o ack redundante tem que fechar), frames grudados, reinício no meio de uma sequência, par antigo + par novo, troca de taxa com volta automática, ruído de relé chaveando perto da placa.
- Medir no ar: tamanho real, tempo no ar por taxa e taxa de entrega em 1 h, antes e depois.
