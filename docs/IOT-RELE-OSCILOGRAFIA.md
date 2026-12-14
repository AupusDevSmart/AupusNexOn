# Oscilografia do relé (URP6000) — firmware, API e tela

Estado em 14/12/2026: **firmware (gerador V1), servidor e API prontos**. Falta:

- **Tela:** com o dev do app/web, seguindo os mockups do modal do DJ.
- **Regravar a TON do relé do GYN COMERCIO** (TON1_RELE, `HELCIO/GO/GYN/RELE`).
- **Primeiro teste em campo**, que decide a escala e o nome dos bits (seção 6).

## 1. O que é

O URP6000 grava na própria memória a forma de onda em torno de cada trip, com:

- 48 ciclos, 16 amostras por ciclo (768 amostras, cerca de 800 ms);
- correntes IA/IB/IC/ID e tensões VA/VB/VC/VAS;
- 112 bits de estado (partidas, trips, entradas, saídas).

A memória não se perde sem energia. A TON lê essa memória pelo mesmo Modbus que já usa e manda tudo ao NexON.

Fonte: manual do relé, cap. 20 (Tab. 20.29, 20.30 e 20.33) e cap. 21 (21.2).

## 2. Como funciona

```
NexON ──"osc lista 1"──▶ TON ──Modbus──▶ relé (0785 qtd, 0796 seleciona, 35000.. janela)
TON ──<base>/osc {osc:"lista", itens:[[idx,ok,w0,w1,w2]...]}──▶ NexON
NexON: o que não está no banco vira linha "pendente"
NexON ──"osc ler 1 <idx>"──▶ TON ──▶ <base>/osc {osc:"inicio"} · {osc:"dados", off, n, hex} × 26 · {osc:"fim", soma}
NexON confere cobertura + soma + carimbo → grava o BRUTO (rele_oscilografias.dados)
```

- **Uma gravação por vez por relé.** Um pedaço que se perde é pedido de novo só na faixa que faltou. Se a soma vier diferente, a faixa inteira é pedida de novo.
- **A TON manda os registradores brutos.** Escala, nome dos bits e formato da amostra são decididos no servidor, a partir do catálogo. Dá para corrigir sem regravar a TON.
- **A memória do relé gira.** O índice de uma gravação pode mudar entre a lista e o download. Por isso a identidade da gravação é o carimbo da 1ª amostra (48 bits, em ms, no relógio do relé), e não o índice.
- **Busca por evento:** quando um alarme de proteção do relé abre (bandeirola atuada, ex.: 59), o servidor espera 1 min (o relé termina de gravar os ciclos pós-falta), lista a memória e baixa o que for novo. Várias funções atuando juntas viram uma busca só.
- **Botão "Baixar do relé"** (`POST …/baixar`): força a busca na hora e dá nova chance às oscilografias que tinham ficado em `erro`.
- **Varredura de segurança:** a cada 6 h (`RELE_OSC_VARREDURA_H`) e no boot da API, para pegar gravação que não abriu alarme (partida sem trip, disparo pelo painel). Se a TON responder `unknown_cmd` (firmware antigo), o servidor espera 6 h antes de tentar de novo. Desliga busca por evento e varredura com `RELE_OSC_AUTO=off`.

## 3. Firmware (gerador V1 — `public/iot-firmware-generator.v2.js`)

O bloco só é gerado quando o modelo do relé no catálogo tem a chave `oscilografia`, que hoje só o URP6000 tem. A TON precisa ter rede, e o relé precisa estar no RS485 da própria TON. Para todas as outras TONs o firmware sai byte a byte igual ao de antes: a regressão (`tools/fw-regress`) foi conferida nos 31 firmwares.

| Comando (MQTT `<base>/cmd` ou Serial) | Faz | Ack |
|---|---|---|
| `osc lista <addr>` | publica a lista: quantidade, config de disparo e carimbo de cada gravação | `osc_lista_iniciada <job>` |
| `osc ler <addr> <idx> [off] [n]` | baixa a janela da gravação `idx` (ou uma faixa dela) | `osc_ler_iniciada <job>` |
| `osc disparar <addr>` | coil 0053: o relé grava uma oscilografia agora; não atua nenhuma saída | `osc_disparada` |
| `osc relogio <addr> aa mm dd hh mi ss` | acerta o relógio do relé (hora local, registradores 0790–0795) | `osc_relogio_ok` |
| `osc cancelar` | para o download em curso | `osc_cancelada` |

- **Sem travar o loop:** o download faz uma transação Modbus por volta do loop, então o MQTT e a leitura normal do relé seguem.
- **Duração:** uma gravação tem 12.288 registradores e leva cerca de 1 min no RS485 a 9600 bps.
- **Tamanho:** cada mensagem MQTT leva 480 registradores em hex (cerca de 2 KB).

## 4. API (para a tela)

`:equipamentoId` aceita o **id do DJ** (o que a ficha do DJ já tem) ou o id do relé. Todas as rotas passam pelo escopo por dono.

### `GET /api/v1/rele-oscilografia/equipamento/:equipamentoId`

Alimenta a lista "Oscilografias · N salvas no NexON".

```json
{ "data": {
  "rele": { "id": "06b8…", "nome": "Rele", "dj_id": "cmx67pmse…", "ton": "TON1" },
  "baixando": { "idx": 0, "progresso": 40 },
  "na_fila": 1,
  "memoria_rele": { "em": "2026-12-14T16:00:00.000Z", "qtd": 3, "hab": 256, "trip": 0, "part": 0 },
  "oscilografias": [
    { "id": "a1b2…", "ts_inicio": "2026-12-13T14:32:17.427", "status": "completa", "nova": true,
      "motivo": "TRIP · Sobretensão (59)", "analisada": false, "tem_analise": false, "erro": null,
      "baixada_em": "2026-12-14T16:01:10.000Z" }
  ]
} }
```

- `ts_inicio` = hora do **relógio do relé**, sem fuso. Mostrar como está.
- `status`:
  - `completa`: abre o detalhe;
  - `pendente` ou `baixando`: mostrar "Pendente", como no mockup;
  - `erro`: mostrar `erro`.
- `nova` = completa e ainda não aberta, que é o selo **"Nova"** do mockup. Abrir o detalhe marca como vista.
- `motivo`: vem do alerta de proteção do relé mais próximo (±15 min), por exemplo "TRIP · Sobretensão (59)". Sem alerta, fica "Registro do relé".
- **Ícone de onda com ponto vermelho no topo do modal:** existe alguma com `nova: true`.
- **Se o DJ não tem relé com oscilografia:** a rota responde **404**. Nesse caso esconda o ícone.

### `POST /api/v1/rele-oscilografia/equipamento/:equipamentoId/baixar`

É o botão **"Baixar do relé"**. Lê a memória do relé (pode levar até ~30 s) e põe na fila o que o NexON ainda não tem.

```json
{ "data": { "iniciado": true, "na_memoria": 3, "novas": 1 } }
```

- **Resposta antes do fim:** volta assim que a lista chega. O download continua em segundo plano. Recarregue a lista a cada 5–10 s enquanto houver `baixando` ou `na_fila` > 0.
- **Recusas:**
  - `iniciado: false` quando já está baixando;
  - 400 quando a TON não devolve a lista;
  - 403 para operador.

### `GET /api/v1/rele-oscilografia/:id`

Alimenta a tela de formas de onda.

```json
{ "data": {
  "id": "a1b2…", "rele": { "id": "06b8…", "nome": "Rele", "dj_id": "cmx67…" },
  "ts_inicio": "2026-12-13T14:32:17.427", "motivo": "TRIP · Sobretensão (59)",
  "analise": "", "analisada_em": null, "analisada_por": null,
  "amostras": 768, "amostras_por_ciclo": 16, "freq_hz": 60,
  "hora_relogio_ok": true,
  "t_ms": [-41.6, -40.6, "…", 0, "…", 758.3],
  "gatilho_idx": 40,
  "canais": [
    { "id": "va", "nome": "VA", "tipo": "V", "unidade": "V", "fator": 0.1784, "escala_fonte": "telemetria",
      "valores": [0, 12.5, "…"], "rms_pre": 127.1, "rms_falta": 140.3 }
  ],
  "bits": [ { "n": 5, "nome": "Bit 5", "nomeado": false, "transicoes": [[0, 0], [40, 1], [600, 0]] } ],
  "fasores": { "pre":   [ { "canal": "va", "modulo": 127.1, "angulo": 0 }, { "canal": "vb", "modulo": 127.3, "angulo": -120 } ],
               "falta": [ "…" ] },
  "escala_pendente": false, "bits_sem_nome": true
} }
```

Como montar cada parte da tela:

- **Eixo X:** `t_ms[i]`, em ms, com **0 = início da falta** (`gatilho_idx`). A faixa "Pré-falta" do mockup vai de `t_ms[0]` até 0.
- **Curvas:** `canais[].valores[i]`, na `unidade` do canal.
- **Botão RMS:** janela móvel de `amostras_por_ciclo` sobre `valores`, calculada na tela.
- **Linha "Digitais":** um traço por item de `bits`. `transicoes` = `[amostra, valor]` a partir da amostra 0, e o traço fica ligado onde o valor é 1. Use o `nome`. Quando `nomeado: false`, aparece "Bit N" até o mapa de bits ser preenchido (seção 6).
- **Cursores C1/C2:** leitura direta de `valores` no índice.
- **Fasores:** `fasores.pre` / `fasores.falta`. `modulo` é RMS, na unidade do canal. `angulo` é em graus, relativo a VA.
- **`escala_fonte` de cada canal:**
  - `catalogo`: fator cadastrado no catálogo;
  - `telemetria`: fator estimado pela leitura do relé no mesmo minuto;
  - `nenhuma`: os valores estão em **contagens**. Mostre a unidade "contagens" e um aviso discreto.

  Corrente com o DJ aberto (0 A na telemetria) não dá para estimar, então fica em `nenhuma` até o fator entrar no catálogo.
- **`hora_relogio_ok: false`:** o relógio do relé está errado. O eixo vira tempo sintético e a hora de `ts_inicio` não vale; mostre um aviso.

### `GET /api/v1/rele-oscilografia/:id/comtrade`

É o ícone de download. Devolve um `.zip` com `.cfg` e `.dat` (COMTRADE 1999, ASCII), que abre em qualquer visualizador de oscilografia. Os analógicos vão em contagens, com o fator no `.cfg`.

### `PATCH /api/v1/rele-oscilografia/:id/analise`

É o quadro "Análise" e o botão "Marcar como analisada".

Corpo: `{ "analise": "texto", "analisada": true }`. `analisada: false` desmarca; sem `analisada`, só salva o texto.

### `POST /api/v1/rele-oscilografia/equipamento/:equipamentoId/disparar`

Só para a equipe Aupus (teste). O relé grava uma oscilografia agora, sem atuar nenhuma saída. **Não precisa de botão no app**: é para o comissionamento.

## 5. Catálogo (`iot_device_modelos.mapeamento.oscilografia`, URP6000)

Migração: `aupus-nexon-api/db/manual-migrations/2026-12-14b_rele_oscilografia.sql`.

```json
{ "inicio": 35000, "regs": 12288, "regs_por_amostra": 16, "amostras_por_ciclo": 16,
  "reg_qtd": 785, "reg_sel": 796, "reg_status": 783, "coil_disparo": 53, "reg_relogio": 790,
  "reg_hab": 631, "reg_trip": 632, "reg_part": 635, "max_idx": 16,
  "canais": [ {"id":"ia","nome":"IA","tipo":"I","reg":3}, "… va reg 7 …" ],
  "escala": {}, "bits": {} }
```

- `escala.fatores`: unidade por contagem, por canal, por exemplo `{"va": 0.1784, "ia": 0.0123}`.
- `escala.formato`: `"deslocamento"` (−2048) ou `"complemento2"`. Sem ele, o servidor escolhe o formato que deixa a onda contínua.
- `bits`: nome de cada bit, por exemplo `{"5": "Partida 59", "12": "TRIP 59"}`. Os bits vão de 0 a 79 (registradores 11 a 15) e de 80 a 111 (bits D12–D15 dos registradores 3 a 10).

**Mudou `escala` ou `bits`?** Todas as oscilografias já salvas passam a sair corrigidas. A TON não precisa ser regravada.

## 6. Primeiro teste em campo (GYN COMERCIO)

1. **Regravar a TON1_RELE** com o firmware gerado agora: Ctrl+F5 no editor IoT, depois "Gerar firmware". Na Serial deve aparecer `[OSC]` ao usar os comandos.
2. **Conferir a habilitação:** na Serial, ou pelo MQTT, `osc lista 1` mostra `hab` (registrador 0631). `256` = habilitado. Se vier `0`, habilitar "Hab Osc" no app da Pextron (pasta SAÍDAS). Isso é uma mudança de ajuste do relé: combinar com o responsável antes.
3. **Disparar uma gravação de teste:** `POST …/disparar`, ou `osc disparar 1` na Serial. Depois, "Baixar do relé".
4. **Baixar a mesma gravação pelo app da Pextron** (pasta MEMÓRIA, "ler oscilografia do relé") e comparar com o detalhe do NexON:
   - pico e RMS de cada tensão e corrente: preencher `escala.fatores`;
   - quais bits ligam no disparo e no trip: preencher `bits`;
   - hora do relé: se estiver errada, usar `osc relogio 1 …` (precisa de OK, porque mexe no relé).
5. **Ver a quantidade de oscilografias guardadas:** o manual se contradiz (80 ou 16). Por isso o firmware lista os índices 0 a 15. Se o relé guardar mais, aumente `max_idx` no catálogo e regrave a TON.

## 7. Pendências conhecidas

- **Só gerador V1 (`ton1`…`ton4`).** A TON-V2 ainda não tem o bloco: copiar `_genOscCpp` e os ganchos.
- **Só RS485 direto na TON.** Não funciona com relé por Modbus TCP (USR/MBAP) nem com TON satélite LoRa (24 KB pelo rádio levariam minutos).
- **Eventos do URP6000** (registradores 48000 a 60287, com hora em ms) ainda não são lidos. Ficam para a próxima etapa (lista de eventos com horário, como no 7SR).
