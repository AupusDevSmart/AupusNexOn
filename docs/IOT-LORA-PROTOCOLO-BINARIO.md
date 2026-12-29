# IoT — Protocolo LoRa NexON binário (rev 16): implementação

Spec: `arquivos/NexON Protocolo LoRa pivo (3).md` (rev 16, 29/12/2026). Este doc diz **onde** cada parte
foi implementada e o que ficou de fora. Estado em 29/12/2026: código pronto, compilado e testado em host;
**nenhuma TON em campo está no binário** (a opção nasce desligada). Falta bancada com rádio real.

## Visão geral

```
NexON ──MQTT texto "lnx …"──▶ TM (TON gateway) ──quadros binários (E220)──▶ SL (pivô / bomba)
NexON ◀──<base TM>/lnx/evento── TM ◀──feedback / alarme / leituras──────── SL
```

- O NexON **não** monta quadro binário: manda a intenção em texto para a TM (`<base>/cmd`), a TM monta a
  máscara/quadro, faz a fila (§15), os reenvios (3 s × 3) e publica o resultado com o `id` do pedido.
- A SL não tem tópico MQTT. A lógica do pivô continua na lib `pivo_local` (a ordem binária vira o mesmo
  `pivo ligar …` que já é testado em campo); a bomba aciona relés direto.

## Firmware

| Peça | Onde | Teste |
|---|---|---|
| Quadro, CRC16, AES-128 + CMAC, montar/ler/separar, repetidora, janela de contador, proteção, duplicados, codecs | `firmware-libs/lora_nexon/lora_nexon.{h,cpp}` | `test_lora.cpp` 70/70 (exemplos da spec byte a byte, FIPS-197, RFC 4493) |
| Sessão: `Escravo` (SL) e `Mestre` (TM: fila por prioridade, 1 transação por vez, reenvio dos mesmos bytes, ressincronização pela identificação) | `lora_sessao.{h,cpp}` | `test_sessao.cpp` 66/66 (ponta a ponta TM↔SL, repetidora, replay, proteção, Parar para todas) |
| Glue na TON: UART2 por silêncio ≥10 ms, NVS, comandos `lnx …`, ponte pivô/bomba, eventos MQTT | `glue/lnx.{h,cpp}` | compilado com `pio run` em 3 firmwares reais (TM v1, SL pivô V2, SL bomba v1) |
| Acessor só-leitura do pivô (`pivo_info`) | `firmware-libs/pivo_local/glue/pivo.{h,cpp}` | `test_pivo` 118/118 |

Embutido nos geradores por `tools/sync-lora-lib.mjs` → `public/iot-firmware-lora.js` (`LoraNexonGen`),
carregado em `iot-diagram.tsx` e no `tools/fw-regress`. Conferir: `node tools/sync-lora-lib.mjs --check`.

### Como ligar numa TON

Diagrama IoT → propriedades da TON com LoRa → **Protocolo LoRa = Binário rev 16** e **Endereço LoRa**.
Gateway (com internet) vira TM; satélite (só rádio) vira SL — pivô se a TON tem pivô, senão bombeamento.
Sem a opção, o firmware sai **byte-idêntico** (conferido com o `fw-regress` nos 23 projetos: só mudou o
`pivo.cpp/.h` dos 2 firmwares de pivô, pelo acessor novo).

Define em `config.h`: `LNX_MODO` (1 TM · 2 SL), `LNX_DRIVER` (1 pivô · 2 bombeamento), `LNX_HW` (1 v1 · 2 V2),
`LNX_TON_PADRAO`. Na SL o `lora_send()` do JSON vira vazio (nada de JSON no ar); na TM o JSON antigo segue
para o tratamento de sempre (§16: binário primeiro pelo CRC, depois `{`/`$` até `\n`).

### Comandos (`lnx …`, Serial ou `<base>/cmd`)

| Onde | Comando | Efeito |
|---|---|---|
| TM e SL | `lnx chave <32 hexa>` | grava a chave na NVS (vale no próximo boot). Nunca impressa: o log mostra `lnx chave ****` |
| SL | `lnx end <1-30> [rede 0-3]` | endereço e rede local (NVS; vale no próximo boot) |
| SL bomba | `lnx perda <min>` | desliga a bomba sem TM (§8). **Nasce 0 = desligado** |
| TM | `lnx rede <0-3>` | rede local |
| TM | `lnx ton <n> [driver]` · `lnx tira <n>` · `lnx rota <n> <rep>` · `lnx par <pivô> <pump>` | cadastro (NVS) |
| TM | `lnx parar <n\|31>` · `lnx acionar <n> <hex>` · `lnx consulta <n>` · `lnx leituras <n> <0\|1>` · `lnx ident <n>` | pedido → `lnx_ok id=N`; resultado em `lnx/evento` |
| TM | `lnx ordem <n> <másc hex> <perc> <modo> <graus> <desl> <liga> <espera> <perda> <queda>` | ordem do pivô (código 16) |
| TM e SL | `lnx status` | contadores, chave presente, modo de proteção, TONs |

Evento (`<base TM>/lnx/evento`): `{"ev":"resposta|alarme|sem_resposta|ident|invalido","ton":11,"id":7,"cod":4,"bi":..,"bo":..,"mot":..,"ang":..}`
(+ `p_kw/q_kvar/fp/e_dir_kwh/e_rev_kwh` nas leituras 16 e `va..ic` nas 17 do bombeamento).

### Decisões de implementação (a spec não fixa)

- Reenvio da TM = os mesmos bytes (mesmo contador e seq). A SL reconhece o quadro idêntico em 10 s e
  reenvia a resposta guardada; Parar executa de novo.
- Identificação: pergunta e resposta com contador fixo 0; o desafio entra na assinatura da resposta.
- Quadro com rota: o destino só aceita a cópia **já repetida** (senão gastaria o contador duas vezes).
- Parar passa na frente: a transação em curso volta para a fila e o Parar sai no mesmo tick.
- TON não sincronizada: a TM identifica antes de qualquer pedido (com a mesma prioridade do pedido).
- A TM **não** grava contadores: identifica todas as TONs no boot (espaçadas) e adota os contadores delas.
- Parar para todas (31) não tem resposta (as SLs colidiriam).
- SL: alarme ativo quando a sequência local para por segurança; repete 3× a cada ~2 s até a TM consultar.
- Respostas de acionar/parar/ordem 1 s depois (o feedback já mostra o estado depois do comando).
- `BI mud./BO mud.`: comparação com a última consulta de seq novo.

### Ponte pivô (SL driver 1)

- Máscara → papéis pelo mapa do `pivo io` gravado na TON: direita/esquerda, bomba/válvula = com água,
  canhão. Percentímetro inteiro (×10 em permil).
- Modo 0 (percorrer) → `g <graus>`; modo 2 (até o ângulo) → graus calculados do ângulo atual;
  **modo 1 (vai e volta) → motivo 6** (a sequência local ainda não faz).
- Ordem com o pivô girando: ajusta percentímetro e canhão, **não reinicia a contagem de graus**, motivo 20.
- Espera/perda de pressão e queda de tensão da ordem: **ainda não aplicados** (vale o `pivo tempos` da TON).
- A config do pivô (`pivo io/tempos/enc`) **não vai pelo LoRa binário**: fica na NVS. TONs em campo
  já têm; TON nova: gravar pela Serial (ou pelo JSON antes de trocar de protocolo).

### Ponte bomba (SL driver 2)

- Acionar = estado final das BOs pela máscara; Parar = todas em 0. v1 recusa BO7/BO8 (motivo 6).
- Leituras 16/17 vêm da média do medidor a cada 15 s (`modbus_publish_all(lnx_medidor)`, mesmos campos
  do JSON: `pt` W, `qt` var, `fp_t`, `phf`/`phr` kWh, `va..vc`, `ia..ic`). Sem leitura há 60 s = "sem leitura".
- Energia reversa só se o medidor publicar `phr` (M160/PD666 publicam o consumo do intervalo, não o acumulado).
- Bomba por pulso (`rN pulse`) não existe no binário: só ON/OFF mantido.

## Backend (aupus-nexon-api)

| Peça | Onde |
|---|---|
| Tabelas `iot_lora_redes` (chave por TM), `iot_lora_tons` (SL → TM + endereço), `iot_lora_eventos` | `db/manual-migrations/2026-12-29b_lora_binario.sql` (aplicada) |
| Assinatura de `<base>/lnx/evento` | `shared/mqtt/mqtt.service.ts` (`setLnxHook`) |
| Chave, cadastro, pedido com espera pelo `id`, histórico | `modules/pivos/lora-binario.service.ts` |
| API `GET /iot/lora/:tmId` · `POST :tmId/configurar` · `GET :tmId/chave` (só admin, fica no log) · `POST/DELETE :tmId/tons` · `POST ton/:tonId/:acao` | `lora-binario.controller.ts` |
| Pivô: TON cadastrada em `iot_lora_tons` → Ligar = `lnx ordem`, Desligar = `lnx parar`; feedback vira o mesmo `StatusTon` (bits por papel) | `pivo-ton.service.ts` (`executarBinario`, `statusDoLnx`) |

Limites do caminho binário no pivô: parada só por graus (precisa de encoder), até 4095° por ordem, um
trecho sem canhão. Bomba em outra TON: precisa estar cadastrada na mesma TM (o NexON aciona o pump antes
da ordem e para depois do Parar).

## Passo a passo de uma rede nova (bancada primeiro)

1. Diagrama: marcar TM e SLs como "Binário rev 16", endereço de cada SL; gerar e gravar.
2. `POST /iot/lora/<TM>/configurar {"rede":0}` → reiniciar a TM.
3. `GET /iot/lora/<TM>/chave` → na Serial de cada SL: `lnx chave …` e `lnx end <n> 0` → reiniciar.
4. `POST /iot/lora/<TM>/tons {"ton_id":…, "endereco":n, "driver":1|2, "par_endereco":…}` para cada SL.
5. `POST /iot/lora/ton/<SL>/consulta` e conferir o evento; depois Ligar/Desligar pelo NexON.

## Pendências

- **Bancada com rádio real**: tempos no ar, separação por silêncio, junção de pacotes, alarme com colisão.
- Tela no NexON para a rede LoRa (hoje só API).
- Código 7 (Wi-Fi/OTA) **bloqueado** na TM até existir verificação de assinatura do firmware no OTA.
- Código 9 (rádio) reservado; perfil B (RSSI/LBT) não usado ainda (`rssi=false`).
- Rotas: só a rota fixa cadastrada (`lnx rota`); sem rota reserva nem escolha por taxa de resposta.
- Vai e volta; espera/perda/queda por ordem; nova contagem de graus com o pivô girando.
- Troca da chave depois de instalada (spec §20).
