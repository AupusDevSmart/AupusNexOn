# Padrão: tudo que passa pelo LoRa é binário

> Status: **proposta, no papel** (18/12/2026). Nada implementado no firmware.
> Depende de regravar fisicamente as TONs com LoRa (gateway e satélites); o Pivô 11 está longe, então entra por blocos.

## 1. Por que

Hoje, pelo rádio (E220-900T30D, modo transparente, MTU ~200 B):

| Mensagem | Formato atual | Tamanho típico |
|---|---|---|
| Comando gateway → satélite | JSON `{to,from,cmd_id,cmd,ts}` com o comando em texto (`pivo ligar … g 360`) | 90–150 B |
| Ack satélite → gateway | JSON `{to,from,cmd_id,status,msg}` | 70–110 B |
| Status do pivô, heartbeat, entradas | JSON | 60–180 B |
| Telemetria M160 / SSU | `"$B$"` + Base64(binário) | já compacto, mas **sem CRC** e +33 % do Base64 |

Problemas vistos no campo (Pivô 11, dez/2026):

- **Ack corrompido entregue como texto válido**: 17/12 16:50, `pivo__jgQndo` no lugar de `pivo_ligando`. O NexON leu como recusa e mostrou falha com o pivô irrigando. Não há verificação de integridade: um pedaço embaralhado chega e é interpretado.
- **Perda de ack por colisão**: o ack disputa o ar com o relatório de entradas e o repasse das outras TONs (half-duplex, ~1,7 s por frame grande). Frame grande = mais tempo no ar = mais colisão.
- **Alcance**: frames grandes obrigam a usar air data rate alto. Com frames pequenos dá para baixar a taxa no ar e ganhar sensibilidade (alcance) sem ficar lento.

## 2. O padrão

Todo frame no rádio, de qualquer tipo, tem o mesmo envelope:

```
| SYNC 0xA5 | VER | TIPO | LEN | ORIGEM (3 B) | DESTINO (3 B) | SEQ | PAYLOAD (LEN B) | CRC16 |
     1B       1B     1B    1B        3B              3B         1B       0–180 B        2B
```

- **SYNC + LEN + CRC16 (Modbus)**: o receptor acha o início, sabe onde termina e **descarta** frame corrompido em vez de entregar lixo. Frame descartado = sem ack, o servidor já trata isso: reenvia e confere o estado.
- **ORIGEM/DESTINO**: os 3 últimos bytes do MAC (o gateway mantém a tabela dos MACs completos). `FF FF FF` = broadcast.
- **SEQ**: substitui o `cmd_id` no rádio (dedup `origem|seq|tipo`). O gateway mapeia `seq ↔ cmd_id` do MQTT.
- **Sem texto, sem JSON, sem Base64 no ar.** O gateway converte binário ↔ JSON na borda do MQTT: **backend e app não mudam**.

### Tipos (proposta inicial)

| TIPO | Mensagem | Payload |
|---|---|---|
| 0x01 | Comando | opcode (1 B) + argumentos binários |
| 0x02 | Ack | seq do comando (1 B) + código de resultado (1 B) + dado opcional |
| 0x03 | Heartbeat / poll | flags |
| 0x04 | Entradas/saídas | bitmap BI (1 B) + bitmap BO (1 B) |
| 0x05 | Status do pivô | etapa, passo, permil, motivo, alarmes, ângulo, bo (≈ 10 B) |
| 0x10 | M160 | já existe (passa para o envelope novo) |
| 0x11 | SSU | já existe (passa para o envelope novo) |

**Códigos de resultado em vez de texto**: `pivo_ligando`, `pivo_ja_ligado`, `pivo_condicao_partida`… viram números (tabela única no firmware e no backend). Um número corrompido não passa no CRC; um texto corrompido passava como "código desconhecido".

Exemplo, `pivo ligar k1d3j5eo e 0 1000 0 g 360` (~40 B de texto, ~120 B com o JSON) vira:
`opcode LIGAR, id8 (4 B), sentido+água+canhão (1 B), permil (2 B), tipo parada (1 B), valor (2 B)` = **~11 B de payload, ~25 B no ar**.

## 3. Migração por blocos

| Bloco | O que | Precisa ir ao campo? |
|---|---|---|
| **0 (feito 17–18/12)** | Servidor: janela de 3 envios em 30 s + espera; confirma pelo status da TON; config de bomba persistida; ack com código desconhecido confere o estado. | Não |
| 1 | Gerador: envelope binário + CRC no gateway e na satélite, **convivendo** com o JSON (o receptor aceita os dois; o emissor usa binário se o par anunciou suporte no heartbeat). | Sim, regravar par a par |
| 2 | Comandos e acks do pivô e da bomba em binário (opcodes + códigos). | Sim |
| 3 | M160/SSU para o envelope novo (sai o Base64). | Sim |
| 4 | Baixar o air data rate do E220 nos enlaces longos (só depois de tudo binário). | Sim, os dois lados juntos |
| 5 | Remover o JSON do rádio. | Quando todas as TONs LoRa estiverem no bloco 1+ |

A convivência do bloco 1 é o que permite ir por partes: uma TON regravada continua falando JSON com uma antiga.

## 4. O que não resolve

Sinal fraco (distância, antena, obstáculo) continua sendo sinal fraco. O binário reduz colisão e permite taxa menor (mais alcance), mas antes de investir vale medir o RSSI do enlace do Pivô 11 e conferir antena e posição.
