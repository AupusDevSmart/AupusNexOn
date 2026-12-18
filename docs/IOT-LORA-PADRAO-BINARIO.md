# Padrão LoRa binário (v1) e rede de manutenção

> **Status: especificação, não implementada** (18/12/2026).
> Regra decidida: **tudo que passa pelo LoRa é binário**. Entra por blocos, a cada ida a campo para regravar TONs (o Pivô 11 está longe).
> Junto, na mesma gravação: **rede WiFi de manutenção** (§9), para as próximas atualizações não exigirem visita.

## 1. Situação atual e o que deu errado

Rádio: E220-900T30D, modo transparente, half-duplex, MTU 200 B, AUX para CSMA.

| Mensagem | Formato hoje |
|---|---|
| Comando, ack, status do pivô, heartbeat, poll | JSON `{to,from,type,cmd_id,cmd,ttl,…}` com o comando em **texto** |
| Telemetria M160 / SSU | `"$B$"` + Base64(binário), **sem CRC** |
| Separação entre mensagens | **quebra de linha** (`readStringUntil('\n')`) |
| Repasse (multi-salto) | `ttl` (até 3), dedup por hash, jitter |

Falhas observadas (Pivô 11, dez/2026):

1. **Texto corrompido aceito como válido.** 17/12, `pivo__jgQndo` no lugar de `pivo_ligando`: o NexON leu como recusa, com o pivô irrigando. Provável causa: dois frames grudados ou um frame cortado no buffer da serial. Nada confere integridade.
2. **Ack perdido em colisão.** O frame JSON grande (90–150 B, ~1,7 s no ar na taxa atual) disputa o canal com o relatório de entradas e com o repasse de outras TONs.
3. **Enlace no limite de alcance.** Com frames grandes não dá para baixar a taxa no ar, que é o que dá alcance.

## 2. Princípios

1. **Nada de texto, JSON ou Base64 no ar.** A gateway converte binário ↔ JSON na borda do MQTT: **backend e app não mudam**.
2. **Frame inválido é descartado, nunca interpretado.** Quem garante a entrega é a camada de cima: reenvio, confirmação pelo status e idempotência. O servidor já faz a parte dele (bloco 0).
3. **Todo comando é idempotente:** "estado desejado", nunca "alterna". Receber duas vezes dá o mesmo resultado.
4. **Uma única tabela de tipos, opcodes e códigos**, gerada pelo gerador para o firmware (header C) e para o backend (JSON). Nunca escrita à mão em dois lugares.
5. **Convivência:** TON nova fala JSON com TON antiga. Binário só com par que anunciou suporte.

## 3. Enquadramento no fio

A quebra de linha não serve para binário, porque o byte `0x0A` aparece nos dados. Proposta:

**COBS + delimitador `0x00`.** O frame é codificado em COBS (custo de 1 byte a cada 254) e termina com `0x00`. O receptor lê byte a byte numa máquina de estados (sem `readStringUntil`) e decodifica ao achar `0x00`.

- Frame cortado ou dois frames grudados: o CRC falha e o frame é descartado. O próximo `0x00` ressincroniza.
- Convivência: JSON e `$B$` nunca contêm `0x00`. O receptor novo separa: linha que começa com `{` ou `$B$` vai para o parser antigo; o resto, para o COBS.
- A TON antiga que receber um frame binário só vê uma "linha" inválida e ignora. Por segurança, binário só é enviado a quem anunciou suporte.

## 4. Envelope

```
 0      1      2      3      4..7        8..11       12     13     14..15     16..(16+LEN-1)  +4 (opcional)  +2
| VER | REDE | TIPO | FLAG | ORIGEM(4) | DEST(4)   | TTL  | LEN  | SEQ(2)   | PAYLOAD        | MIC(4)        | CRC16 |
```

| Campo | Tam. | Uso |
|---|---|---|
| VER | 1 | Versão do envelope (1). Versão desconhecida: descarta e conta no diagnóstico. |
| REDE | 1 | Id da rede LoRa da usina (gerado por projeto). Separa fazendas vizinhas no mesmo canal; frame de outra rede é descartado antes de qualquer coisa. |
| TIPO | 1 | §5 |
| FLAG | 1 | bit0 pede ack · bit1 é repasse · bit2 tem MIC · bit3 urgente (fura o mestre-puxa) · bits 4–7 reservados (devem ser 0) |
| ORIGEM / DEST | 4+4 | 4 últimos bytes do MAC STA. `FFFFFFFF` = broadcast. O gerador **recusa** projeto com duas TONs de mesmos 4 bytes. |
| TTL | 1 | Saltos restantes (máx. 3). O repasse decrementa; o dedup ignora o TTL. |
| LEN | 1 | Tamanho do payload (0–160). |
| SEQ | 2 | Sequência por origem, little-endian. Os 4 bits altos são o **contador de boot** (persistido na NVS), para que um reinício não gere SEQ "já visto". |
| PAYLOAD | LEN | §5 e §6 |
| MIC | 4 | Opcional (FLAG bit2): HMAC-SHA256 truncado, chave da rede (§7). Obrigatório em comandos. |
| CRC16 | 2 | CRC-16/Modbus sobre tudo antes dele. |

Overhead: 18 B (22 B com MIC) + COBS + delimitador. Um comando Ligar completo fica em **~35 B** (hoje ~120 B).

## 5. Tipos

| TIPO | Mensagem | Direção | Ack? |
|---|---|---|---|
| 0x01 | Comando (opcode + argumentos) | GW → sat | sim |
| 0x02 | Resposta (SEQ do comando + código + dados) | sat → GW | — |
| 0x03 | Heartbeat / anúncio (capacidades, versão, RSSI que ouve) | sat ↔ GW | não |
| 0x04 | Poll (mestre-puxa) | GW → sat | resposta = 0x05…0x0F |
| 0x05 | Entradas/saídas (bitmap BI, BO, analógicas) | sat → GW | não |
| 0x06 | Status do pivô (etapa, passo, permil, motivo, alarmes, ângulo, BO) | sat → GW | não |
| 0x07 | Evento urgente (trip, falha, alarme) | sat → GW | **sim** (repete até ack) |
| 0x10 | M160 | sat → GW | não |
| 0x11 | SSU | sat → GW | não |
| 0x20–0x2F | Reservado: OTA delta por LoRa (§10) | — | — |

**Resposta (0x02):** `SEQ_ORIG(2) · CODIGO(1) · dados`. Os códigos vêm da tabela única: 0 = ok, 1 = já estava (ok), 2 = recusado (o motivo fica nos dados, também numérico), 3 = opcode não suportado ("regrave a TON"), 4 = argumento inválido, 5 = expirado (§6), 6 = ocupado. Texto nunca.

## 6. Comandos

`OPCODE(1) · VALIDADE(1) · ARGS`

- **VALIDADE:** em segundos, quanto o comando ainda vale. Cada repassador **subtrai** o tempo que o frame ficou com ele. Comando que chega com validade 0 é descartado e respondido com "expirado". Isso evita um "Ligar" velho executado minutos depois, quando o operador já desistiu. Não precisa de relógio na satélite.
- **Idempotência:** a satélite guarda as últimas 16 respostas por (origem, SEQ). Comando repetido, por reenvio ou repasse duplicado, **não é executado de novo**: ela reenvia a resposta guardada.
- Exemplos:

| Opcode | Comando | Argumentos | Bytes |
|---|---|---|---|
| 0x10 | Ligar pivô | id8(4) · sentido/água/canhão(1) · permil(2) · tipo parada(1) · valor(2) · n trechos(1) · trechos(2×2×n) | 11+ |
| 0x11 | Desligar pivô | — | 0 |
| 0x12 | Percentímetro | permil(2) | 2 |
| 0x13 | Canhão | liga(1) · trechos | 1+ |
| 0x14 | Config do pivô | campos do `pivo cfg` + CRC16 da config | ~20 |
| 0x15 | Bomba remota | MAC da bomba(4) · BO liga(1) · BO desliga(1) · pulso(2) | 8 |
| 0x16 | Status (pergunta) | — | 0 |
| 0x20 | Relé (estado desejado) | n(1) · estado(1) | 2 |
| 0x21 | Relé pulso | n(1) · ms(2) | 3 |
| 0x30 | WiFi de manutenção (§9) | liga/desliga(1) · minutos(1) | 2 |

O pulso é o único não idempotente por natureza: a dedup por SEQ resolve o reenvio.

### 6.1 Ordem: responder antes de acionar

A ida (comando) chega quase sempre; a volta (ack) falha. Isso porque a resposta sai no pior instante: relés e contatores chaveando (ruído no fio serial ESP↔E220, ver o `pivo__jgQndo` de 17/12), o rádio puxando ~0,6 A a 1 W com a fonte de 5 V caída pelos relés, o relatório de entradas da própria satélite, os repasses do comando por outras TONs (1,5–3 s) e o reenvio da gateway (4 s). Regra:

| Comando | Ordem na satélite |
|---|---|
| Ligar, percentímetro, canhão, config, bomba, relé comum | **valida** (pré-condições) → **responde** "aceito" ou "recusado + motivo" → espera o fim da transmissão (AUX alto) **+ 300 ms** → aciona |
| **Desligar** e paradas de segurança | **aciona primeiro** → responde. A perda do ack é coberta pelo reenvio idempotente ("já parado") e pelo status |

O resultado da execução (pressurizou, girou, falhou) segue pelo status (0x06) e pelos eventos (0x07). O ack diz só "aceito/recusado", nunca espera a execução.

### 6.2 Tráfego em volta do ack

- **Repasse por rota, não às cegas:** a gateway sabe, pelo RSSI dos heartbeats, quais satélites ouve direto. Para essas, o comando sai com TTL 1 e **nenhuma outra TON repassa**. O repasse fica só para satélites que precisam de salto, definido no diagrama ou medido.
- **Reenvio da gateway com folga:** o primeiro reenvio sai **6 s** depois (hoje 4 s), com jitter. Nunca transmitir por cima da janela esperada do ack.
- **Sem relatório espontâneo logo após o comando:** a satélite segura o relatório de entradas até o poll de confirmação da gateway (que já sai ~3 s após o ack), para não disputar o ar com a própria resposta.
- **RSSI nas duas direções:** habilitar no E220 o byte de RSSI por pacote recebido. A satélite informa no heartbeat o RSSI com que ouve a gateway; a gateway mede o da satélite. Assimetria grande = hardware (antena, fonte, ruído local), não protocolo.

## 7. Segurança

Hoje qualquer pessoa com um E220 no mesmo canal pode mandar "ligar bomba". O binário fecha isso:

- **MIC obrigatório em comandos (0x01)** e em eventos que disparam ação: HMAC-SHA256 truncado em 4 B, com chave por usina gerada pelo NexON, gravada na compilação e nunca exibida.
- **Contra repetição de um frame capturado:** a SEQ com contador de boot é estritamente crescente por origem; a satélite rejeita MIC válido com SEQ ≤ última vista (janela de 16 para reordenação de repasse).
- Telemetria sem MIC (economiza 4 B): o risco é dado falso, não ação.
- Troca de chave exige regravar. Chave vazada: regrava a usina.

## 8. Tabela de falhas

| # | Falha | Como aparece | Tratamento |
|---|---|---|---|
| 1 | Bit trocado no ar | — | O CRC do próprio LoRa já descarta; o CRC16 pega o que escapar |
| 2 | Frame cortado ou grudado no buffer da serial | Era o `pivo__jgQndo` | COBS + CRC16: descarta e ressincroniza no próximo `0x00` |
| 3 | Colisão (duas TONs falando juntas) | Comando ou ack some | Frame curto, CSMA no AUX + jitter, mestre-puxa (só a GW inicia; satélite fala sozinha só em urgente), reenvio do servidor (bloco 0) |
| 4 | Comando chegou, ack perdeu | Servidor acha que falhou | Status (0x06) confirma; reenvio cai na dedup e devolve a resposta guardada |
| 5 | Comando duplicado (reenvio ou dois repassadores) | Executar 2x | Idempotente + cache de respostas por (origem, SEQ) |
| 6 | Comando atrasado (fila, repasse) | Liga minutos depois | VALIDADE decrementada por salto → "expirado" |
| 7 | TON reinicia e a SEQ volta a 0 | Comando novo visto como repetido | Contador de boot nos bits altos da SEQ; dedup expira em 10 min |
| 8 | Fazenda vizinha no mesmo canal | Frames estranhos, comando de outro | Byte REDE + MIC; descarta cedo |
| 9 | Frame forjado ou repetido de propósito | Bomba liga sozinha | MIC + SEQ crescente (§7) |
| 10 | Versão ou opcode desconhecido | Timeout mudo | Resposta código 3 "não suportado" → NexON mostra "regrave a TON", não "sem resposta" |
| 11 | Tabela de códigos divergente entre firmware e backend | Código lido errado | Tabela única gerada para os dois + teste de vetores fixos no CI |
| 12 | Frame maior que o MTU | Hoje é descartado no envio, em silêncio | Tamanho máximo verificado **no gerador** (não compila); payload ≤ 160 B |
| 13 | Endereço de 4 B repetido no projeto | Comando vai para a TON errada | Gerador recusa o projeto |
| 14 | ESP ocupado (Modbus travado) perde bytes | Frames truncados | Buffer RX de 1 KB, leitura em tarefa própria; o back-off do Modbus já existe |
| 15 | Rádios com configuração diferente (canal, taxa, rede do E220) | Silêncio total | Configuração vem do diagrama e é conferida no boot (lê os registradores e reaplica); heartbeat informa a configuração |
| 16 | Troca de taxa no ar deixa um lado surdo | TON isolada | Troca em 2 fases: GW manda "nova taxa a partir do SEQ X"; a satélite aplica e, **se não ouvir a GW em 10 min, volta sozinha** para a taxa anterior |
| 17 | Repasse em cadeia gerando tempestade de frames | Canal saturado | TTL ≤ 3, dedup que ignora o TTL, jitter, repassador cancela se ouvir o destino responder (já existe) |
| 18 | Evento urgente perdido (trip) | NexON não sabe do trip | Tipo 0x07 com ack: repete com recuo até o ack (máx. 10 min); status periódico como rede de segurança |
| 19 | Gateway sem internet | Comandos não chegam | A lógica local da satélite segue (pivô na TON); status fica no buffer da GW e sobe quando voltar |
| 20 | Queda de energia no meio de um frame | Frame truncado | CRC descarta; comandos são idempotentes |
| 21 | Binário ilegível para quem depura | Diagnóstico difícil | Firmware imprime o frame decodificado no Serial; tópico MQTT de diagnóstico opcional com o hex + decodificado; ferramenta de decodificação no NexON |
| 22 | Par antigo e par novo no mesmo enlace | Um não entende o outro | Capacidade "bin v1" no heartbeat; a GW guarda o modo por par; binário só para quem anunciou |
| 23 | Mudança futura de campos | Quebra quem não atualizou | VER no envelope + versão por tipo; campos novos sempre no fim; leitor ignora sobra |
| 24 | Alcance insuficiente | Perda constante | O binário permite baixar a taxa no ar (bloco 4). **Antes de tudo, medir o RSSI** (vem no heartbeat) e conferir a antena |

## 9. Rede WiFi de manutenção

Na próxima gravação presencial de cada TON com LoRa:

- A TON ganha a rede **`AUPUS-MANUT`**, com senha da empresa (não impressa em etiqueta), usando o suporte a várias redes WiFi que já existe.
- **Satélite:** o WiFi fica **desligado** por padrão (o papel continua "satélite", sem mudar o roteamento). Ele só liga:
  - por comando 0x30 vindo pela LoRa (liga por N minutos), **ou**
  - sozinho, procurando `AUPUS-MANUT` por 2 min após cada boot.
- **Gateway:** já tem internet; a rede de manutenção vira só mais uma alternativa.
- **Uso:** alguém na fazenda liga o roteador do celular com esse nome perto da TON, ou reinicia a TON com o roteador ligado. A TON conecta, fala com o broker e recebe o OTA normal, com as proteções de sempre (target_mac, partição dupla, rollback). Depois desliga o WiFi e volta à LoRa.
- **Riscos:** alguém criar um `AUPUS-MANUT` falso. Isso não dá controle: a TON só aceita o nosso broker, e o OTA confere o MAC de destino. O pior caso é a TON tentar e não atualizar.

## 10. OTA pela LoRa (futuro, depois do v1)

Só **delta** (diferença entre o firmware atual e o novo, ~20–100 KB) e só com **rollback por silêncio**: o firmware novo precisa trocar heartbeat com a GW em 10 min, senão o ESP volta para a partição anterior. Fatias de ~128 B com SEQ, ack seletivo e retomada, em janela de baixa atividade. Tipos 0x20–0x2F reservados. O firmware inteiro (~1,3 MB) pela LoRa está **fora de questão**: horas de rádio ocupado num enlace que já perde frames curtos.

## 11. Blocos de implantação

| Bloco | O que | Campo? |
|---|---|---|
| **0 (feito 17–18/12)** | Servidor: janela 3 envios/30 s + espera; confirma pelo status; config de bomba persistida; ack com código desconhecido confere o estado | Não |
| 1 | Gerador: COBS + envelope + CRC, convivendo com JSON; heartbeat com "bin v1", RSSI e config do rádio; tabela única de códigos; **rede de manutenção (§9)** | Regravar par a par |
| 2 | Comandos e respostas em binário (§6) + MIC (§7) + validade + cache de respostas | Mesma visita do bloco 1, se possível |
| 3 | Status do pivô, entradas e eventos urgentes em binário; M160/SSU saem do Base64 | Idem |
| 4 | Baixar a taxa no ar onde o RSSI pedir (troca com volta automática, falha 16) | Não, se o bloco 1 já estiver gravado |
| 5 | Remover JSON e `$B$` do rádio | Quando todas as TONs LoRa estiverem no bloco 1+ |
| 6 | OTA delta pela LoRa (§10) | Não |

**Checklist de hardware na visita (vale mesmo antes do binário):**
- Fonte de 5 V da TON aguenta o pico de transmissão (1 W, ~0,6 A) **junto** com os relés acionando. Medir a queda no instante do Ligar.
- Supressor (RC ou varistor) nas bobinas dos contatores comandados pela TON. Fiação de força longe da TON, do cabo do rádio e da antena.
- Antena: tipo, altura, linha de visada, conector. RSSI anotado nas duas pontas.

**Diagnóstico do Pivô 11 (18/12/2026):** a perda é da **subida** dessa satélite, não do momento do ack. Mesma gateway (Chimarrão), últimas 24 h:

| Satélite | Intervalo típico recebido | Maior buraco |
|---|---|---|
| 28:37:2F:9D:82:C0 (bomba, power meter binário) | 1,5 min | 10 min |
| 28:37:2F:9D:8C:5C (Pivôs 1 e 2, power meters) | 1,6 min | 23 min |
| **98:A3:16:EB:E1:A0 (Pivô 11, status/encoder em JSON)** | **11 min** (esperado ≤ 5) | **70 min** |

Buracos também de madrugada, com o pivô parado. Mais da metade do que a E1:A0 transmite se perde, em rajadas de 20–70 min. Suspeitos: a placa E1:A0 (já tinha a AN1 morta), antena/conector, fonte de 5 V no pico de TX e frames JSON maiores. Na visita: trocar a antena com a da bomba para comparar, medir a fonte, e trocar a placa se persistir.

**Pivô 11 (TON4v2 do pivô + TON4-3 da bomba):** primeiro candidato. Gravar os blocos 1–3 e a rede de manutenção na mesma visita. A partir daí, as próximas atualizações vão pela rede de manutenção.

## 12. Testes antes do campo

- Vetores fixos (frame → bytes) iguais no firmware e no backend, rodando na regressão do gerador (`tools/fw-regress`).
- Bancada com 3 TONs (GW, repetidora, satélite): perda forçada (desligar a satélite no meio), frames grudados (dois envios sem pausa), reinício no meio de uma sequência, par antigo + par novo, troca de taxa com volta automática.
- Medir no ar: tamanho real dos frames, tempo no ar por taxa e taxa de entrega por 1 h.
