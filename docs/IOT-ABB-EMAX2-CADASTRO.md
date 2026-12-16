# ABB SACE Emax 2 (E1.2N 1250) — leitura e comando via Modbus RTU

Cadastro: `iot_device_modelos.id = iot_modelo_abbemax2_______`, `catalog_id = abb-emax2`, tipo **Relé de Proteção**
(o mesmo do URP6000 — assim o vínculo com o DJ do unifilar, o histórico do DJ e os botões Abrir/Fechar funcionam sem código novo).
Migração: `aupus-nexon-api/db/manual-migrations/2026-12-16_abb_emax2_ekip_com.sql`.

Fontes (em `docs/dj abb/`): 1SDH001140R0001-J (System Interface + planilha do mapa), 1SDH001330R1002 (manual do projetista,
cap. Ekip Com Modbus RTU p. 214 e Ekip Com Actuator p. 259), 1SDH001316R1002 (Ekip Touch), 1SDH000999R0002 (E1.2 instalação).

## Pré-requisitos no disjuntor (conferir em campo)

| Item | Por quê |
|---|---|
| Módulo **Ekip Com Modbus RTU** no terminal do DJ (logo após o Ekip Supply) | é a porta Modbus |
| **Ekip Supply** (alimentação auxiliar) | sem auxiliar o módulo não fala com o relé |
| **Local Bus = On** (Settings → Modules) | sem isso o relé não enxerga o módulo |
| Serial: **8,N,1** (padrão de fábrica é 8,E,1 — a TON só fala 8N1/8N2), baud 9600/19200/38400, endereço 1–247 (padrão 247) | igual ao diagrama |
| Para **comandar**: módulo **Ekip Com Actuator** (bobinas YO/YC) + relé em **Remote** (Modules → Local/Remote) | sem isso o comando responde exceção 06 |
| Medidas de tensão/potência/energia: pacote **Measuring** (Ekip Touch: opcional) | sem ele esses campos vêm com valor "indisponível" |
| Tensões fase-neutro (va/vb/vc): só DJ **4P ou 3P+N** | em 3P use vab/vbc/vca |
| Fiação: Belden 3105A; terminação 120 Ω = dips 1-2 do módulo | — |

## Leitura (FC04, endereço = protocolo base 0, 32 bits palavra baixa primeiro)

| Bloco | Regs | Campos publicados |
|---|---|---|
| Estatística | 20–25 | `desgaste_contato` (%), `n_manobras`, `n_aberturas_cmd`, `n_trips`, `n_trips_falha` |
| Status 40 (bits) | 40 | `dj_fechado` b0, `dj_inserido` b1, `dj_teste` b2, `dj_trip` b3, `pronto_fechar` b4, `dj_aberto` b6, `falha_trip_cmd` b7, `ekip_remoto` b8 (modo de escrita do Ekip — só informativo; NÃO é a seletora do painel, por isso não vira sel_local/sel_remoto, que travariam o comando na ficha do DJ), `alerta` b9, `alarme` b10, `trip_ativo` b12 |
| Trips 1 (50) | 50 | `f49_L` b0, `f51_S` b1, `f50_I` b2, `f51G` b3, `f50_Iinst` b4, `f47_IU` b6, `f27` b12, `f59` b13, `f51_S2` b14, `f51G_ext` b15 |
| Trips 2 (51) | 51 | `f67` b0, `f32` b3 (potência reversa), `f81u` b4, `f81o` b5, `trip_entrada_ext` b8 |
| Trips 3 (52) | 52 | `f27_2` b7, `f59_2` b8, `f81u_2` b9, `f81o_2` b10 |
| Correntes | 100–107 | `ia ib ic in` (U32 ×0,1 A) |
| Tensões | 150–156 | `va vb vc` (F-N), `vab vbc vca` (F-F) (×0,1 V) |
| Potências | 200–223 | `pa_total` (W), `pr_total` (var), `pap_total` (VA) — S32 ×0,1 k |
| FP / freq | 250–254 | `cosfi_a/b/c/total` (×0,001), `freq` (×0,01 Hz) |
| Energia | 300–311 | `kwh_pos/neg/total`, `kvarh_pos/neg/total` |

Trips 50–52 são **retidos** (latched) até o reset.

## Comando (FC16 no registrador 0, 2 palavras `[tipo, 0]`)

| Saída (bo_outputs) | Palavras | Efeito |
|---|---|---|
| `abrir` | [7, 0] | OPEN CB |
| `fechar` | [8, 0] | CLOSE CB |
| `reset` | [1, 0] | TRIP RESET |
| `reset_sinal` | [2, 0] | reset das sinalizações |

O gerador (V1 e TON-V2) ganhou FC16 "simples" (`{func:16, register, values:[…]}`) e, quando o comando vem do
vínculo do diagrama (que só guarda `func/register/bo_id`), busca as palavras na saída `bo_id` do catálogo.
Regressão: 16 diagramas reais byte-idênticos.

**Limite:** FC16 só no caminho **RS485 direto da TON**. Via conversor TCP (rtu_tcp) ou Ekip Com Modbus TCP a leitura
funciona, mas o comando não é gerado (o caminho TCP só tem FC05/06/15).

## Como montar no NexON

1. Editor IoT: nó **Relé de Proteção** ligado por **RS485** à TON, modelo "ABB Emax 2 (Ekip Com Modbus RTU)", endereço = o do Ekip.
2. **Configurar I/O**: status `dj_aberto` / `dj_fechado` → DJ do unifilar; comandos (pontos Abrir/Fechar/Reset do DJ) → saídas `abrir` / `fechar` / `reset`.
3. Gerar e gravar o firmware (ou OTA).
4. Conferir `TESTE`/MQTT: `dj_fechado`/`dj_aberto` coerentes com o painel, `sel_remoto=1` antes de testar comando.

## A validar em bancada

- Endereço base 0 (planilha "Modbus Address (DEC)"): se tudo vier deslocado/zerado, testar −1/+1.
- Sentinelas de "medida indisponível" (0xFFFF, 0x7FFF, 2³²−1) não são filtradas no firmware.

## Instalação de referência — UFV SOLAR POWER (QGBT AJEL 1250 A / 800 VCA)

- TON3 (tópico STA_BRANCA/GO/SOLAR_POWER/UFV05): RS485 → XR1 do Ekip; Ethernet → logger Sungrow 192.168.1.77.
- Comando pelos bornes do painel (sem Ekip Com Actuator): **RL1 → X3:1-2 Liga (52.1 Fechar)**, **RL2 → X3:3-4 Desliga (52.1 Abrir)**, pulso 1 s.
  YO/YC ≈ 300 VA de pico (< 100 ms) ≈ 1,4 A em 220 VCA; relé da TON MKB-1M-05 5 A/250 VCA.
- Status do 52.1 pelo Ekip (dj_aberto / dj_fechado / dj_trip).
- Sensores do trafo TR-02 pelos NF 21-22 de 8KA1/2/3 → **BI1 óleo, BI2 temperatura, BI3 pressão** (invertido: ponto = 1 em alarme; fio partido alarma).
