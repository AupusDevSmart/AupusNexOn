# Ficha do Disjuntor (DJ) com relé de proteção — mudanças de 04 e 05/12/2026

**Para:** dev do app mobile
**Objetivo:** levar para o app o mesmo comportamento que a web passou a ter na ficha do DJ quando o status, a seletora e o comando vêm de um **relé de proteção lido por Modbus** (caso real: URP6000 na GYN COMÉRCIO, DJ-MED).

Referência de implementação na web: `src/features/supervisorio/v2/components/DisjuntorSheet.tsx` e `src/features/supervisorio/v2/hooks/useDisjuntorEstado.ts` (repo AupusNexOn, commits `abab3d1`, `16c12fc`, `ce35a30`, `89748e0`).

---

## Resumo do que mudou

| # | Mudança | Onde | O app precisa mexer? |
|---|---|---|---|
| 1 | Comandos Abrir/Fechar via relé (`modbus_bo`) agora vêm no bundle do DJ | Backend | **Sim** — não assumir que comando é sempre BO da TON |
| 2 | Seletora **Local / Remoto / Desligado** lida do relé (`sel_local` / `sel_remoto`) | Telemetria + ficha | **Sim** |
| 3 | **Fechar** bloqueado com a seletora em **Desligado** | Ficha | **Sim** |
| 4 | Leitura velha do relé (> 5 min) = **Sem comunicação / cinza**, não a última posição | Ficha + símbolo | **Sim** |
| 5 | Quadro **Proteções atuadas** + botão **Reset do relé** | Ficha | **Sim** |
| 6 | Atualização rápida: TON publica na hora quando um estado muda, backend grava na hora | Firmware + backend | Só reduzir o intervalo de polling (ver §6) |
| 7 | Catálogo URP6000: XB2 = Local, XB3 = Remoto; saída provisória "Fechar DIRETO no RL3" | Banco | Não |

---

## 1. Bundle do DJ — comandos pelo relé

`GET /api/v1/iot/disjuntor/:disjuntorId/scs-bundle`

O array `comandos` agora inclui também os pontos de comando ligados a uma **saída Modbus do relé** (`iot_vinculos.fonte_tipo = 'modbus_bo'`), além dos ligados a BO da TON (`ton_bo`).

```ts
comandos: Array<{
  ponto: string;      // nome do ponto: "Abrir", "Fechar", "Reset"…
  ponto_id: string;   // usar no POST de acionar
  bo_numero: number;  // ⚠️ 0 quando o comando é pelo relé (modbus_bo)
  pulso_ms: number;   // ⚠️ 0 quando o comando é pelo relé
  ton_id: string;     // ⚠️ quando modbus_bo, é o ID do RELÉ, não de uma TON
}>
```

**Não** use `bo_numero`, `pulso_ms` ou `ton_id` para decidir se o botão aparece ou para exibir algo. Na web o botão é resolvido **só pelo nome do ponto**:

| Botão | Regex no `ponto` |
|---|---|
| Abrir | `/abrir\|open/i` |
| Fechar | `/fechar\|close/i` |
| Reset do relé | `/reset\|rearm/i` |

O acionamento é o mesmo de sempre:

`POST /api/v1/equipamentos/:disjuntorId/pontos/:pontoId/acionar`

Resposta de sucesso traz `latency_ms`, `comando_tecnico`, `comando_semantico`, `pulso_ms`. Erros a tratar com mensagem própria:

| HTTP | Mensagem na web |
|---|---|
| 504 | TON não respondeu (offline ou sem rede) |
| 502 | TON recusou o comando |
| 503 | Broker MQTT desconectado |
| 400 | Configuração incompleta |
| 403 | Sem permissão para comandar |

---

## 2. Fonte do status e seletora

O bundle traz `status_fonte`:

```ts
status_fonte: {
  rele_equipamento_id: string;  // relé que lê os auxiliares do DJ
  rele_nome: string | null;
  campo_aberto: string | null;  // ex.: "dj_aberto"
  campo_fechado: string | null; // ex.: "dj_fechado"
} | null
```

Com ele, leia a última telemetria do relé:

`GET /api/v1/equipamentos/:rele_equipamento_id/dados/atual` → `dado.dados` (objeto) e `dado.timestamp_dados`.

Exemplo real (URP6000, trecho):

```json
{ "dj_aberto": 0, "dj_fechado": 1, "sel_local": 1, "sel_remoto": 0,
  "f27a": 1, "f27b": 1, "f27c": 1, "f86": 0, "fba": 0,
  "va": 127.4, "vb": 128.5, "vc": 128.4, "freq": 59.99 }
```

### Posição

- `campo_fechado = 1` ou `campo_aberto = 0` → **Fechado**
- `campo_aberto = 1` ou `campo_fechado = 0` → **Aberto**
- os dois iguais (0/0 ou 1/1) → **indeterminado** (cinza)

### Seletora — 3 posições

Os campos são lidos **pelo nome fixo** na telemetria do relé; **não** dependem dos pontos "Local"/"Remoto" estarem vinculados no Configurar I/O.

Prioridade: `local`/`remoto` (catálogos antigos) e, se ausentes, `sel_local`/`sel_remoto` (URP6000).

| `sel_local` | `sel_remoto` | Exibir |
|---|---|---|
| 1 | 0 | **Local** |
| 0 | 1 | **Remoto** |
| 0 | 0 | **Desligado** (seletora na posição 0) |
| campos ausentes | | "—" |

Regra de "Desligado": só vale se `sel_local` **existir** na telemetria e os dois estiverem em 0.

### Mola

Campo `mola_carregada` (1/0). O URP6000 **não** publica mola → mostrar "—".

---

## 3. Regras dos botões

Avaliar **nesta ordem** (a primeira que casar vale):

| Situação | Comportamento |
|---|---|
| **Sem comunicação** com o relé (§4: leitura > 5 min ou nenhuma) | **Nenhum comando**: botão único desabilitado "Comando indisponível" + texto "Sem comunicação com o relé: comando bloqueado até a leitura voltar." Vale para Abrir, Fechar e Reset |
| Seletora em **Local** | Sem Abrir/Fechar; mostrar "Modo local — comando remoto bloqueado". **O Reset do relé continua disponível** (§5) |
| **86 bloqueado** (`lib_86 = 0`, §5) | **Fechar desabilitado** + texto vermelho "86 bloqueado: dê o Reset do relé antes de fechar."; Abrir liberado |
| Seletora em **Desligado** | **Fechar desabilitado** ("o fechamento está bloqueado no painel"); **Abrir continua liberado** (trip não passa pela seletora) |
| Posição Fechado | Só **Abrir** |
| Posição Aberto | Só **Fechar** |
| Posição indefinida (0/0 ou 1/1, **com** comunicação) | Abrir e Fechar |
| Usuário sem capacidade `comandar` | Nenhum botão |

Sempre com diálogo de confirmação antes de enviar. Após sucesso, reler a telemetria do relé em ~1,2 s, 3 s e 6 s (o relé publica a posição nova logo após a manobra).

---

## 4. Sem comunicação = cinza (não a última posição)

Antes, se a TON/relé caía, o símbolo e a ficha continuavam mostrando a **última** posição (ex.: vermelho/Fechado de horas atrás). Agora:

- Se `timestamp_dados` do relé tiver **mais de 5 minutos** (ou não existir):
  - **símbolo do DJ no unifilar: cinza** (mesma cor de "indeterminado");
  - **ficha:** status **"Sem comunicação"**, texto `Relé sem leitura há X · última posição: Fechado`;
  - posição exibida como `Fechado?` em cinza;
  - seletora, mola e proteções **não** são exibidas a partir do dado velho;
  - **comandos bloqueados** (ver §3) — sem leitura não dá para confirmar seletora nem posição, e a TON provavelmente não responde.
- ⚠️ `timestamp_dados` pode vir **sem fuso**; ele é UTC. Na web: se não tiver `Z`/offset, trocar o espaço por `T` e acrescentar `Z` antes de fazer o parse.

Cores do símbolo do DJ (inalteradas, só ganhou o caso novo): fechado = vermelho `#ef4444`, aberto = verde `#22c55e`, indeterminado / sem fonte / **sem comunicação** = cinza `#9ca3af`.

---

## 5. Proteções atuadas + Reset do relé

### Leitura

Campos de bandeirola publicados pelo relé, valor `1` = atuada. Agrupar por função, com fase pelo sufixo (`a`/`b`/`c`/`n`):

| Campo(s) | Nome exibido |
|---|---|
| `f27a/b/c` | 27 · Subtensão |
| `f59a/b/c/n` | 59 · Sobretensão |
| `f50a/b/c/n` | 50 · Sobrecorrente instantânea |
| `f51a/b/c/n` | 51 · Sobrecorrente temporizada |
| `f67a/b/c/n` | 67 · Direcional de sobrecorrente |
| `f32a/b/c` | 32 · Direcional de potência |
| `f46` | 46 · Desequilíbrio de corrente |
| `f47` | 47 · Sequência de fase |
| `f78` | 78 · Salto vetorial |
| `f81` | 81 · Frequência |
| `f86` | 86 · Bloqueio (selo de trip) |
| `fba` | Falha da bobina de abertura |

Exemplo: `f27a=f27b=f27c=1` → linha "27 · Subtensão — Fase A, B, C".

### Bloqueio 86 do painel (RL2) — campo `lib_86`

Além da bandeirola interna `f86`, o **86 do painel** vem do estado físico da saída **RL2** do relé (reg 0779, bit D9), publicado como `lib_86`:

| `lib_86` | Significado | Exibir |
|---|---|---|
| 1 | RL2 atuado → 86 **liberado** | nada |
| 0 | RL2 caído → 86 **BLOQUEADO** | linha "86 · Bloqueio do painel (RL2) — BLOQUEADO" no quadro de proteções (primeira da lista), status "Proteção atuada", **Fechar desabilitado** |
| ausente | relé/catálogo sem esse campo | ignorar |

Atenção à lógica **invertida**: 1 é o estado normal.

### Exibição

Quando houver ao menos uma atuada:

- **Status do topo** vira **"Proteção atuada"** (tom vermelho/`bad`), texto = códigos das funções + posição (ex.: `27 · Fechado`). Prioridade: Sem comunicação > Proteção atuada > demais estados.
- **Quadro vermelho "Proteções atuadas no relé"** com a lista acima.
- Dentro do quadro, botão **"Reset do relé"** (com confirmação: "Envia o Reset remoto ao relé (limpa bandeirolas/selo 86 já normalizados).").
  - Aparece só se existir ponto de comando com nome `/reset|rearm/i` no bundle **e** o usuário puder comandar.
  - O Reset fica liberado em **qualquer** posição da seletora (inclusive Local) — só some sem comunicação.
  - Se o ponto não existir, mostrar a dica: *"Para resetar daqui: crie um ponto de comando 'Reset' neste disjuntor e vincule em Configurar I/O do relé → 'Resetar LEDs' (Reset remoto)."*
- Nota fixa no quadro: *"O reset só limpa o que já normalizou — se a condição continuar (ex.: tensão ainda abaixo do ajuste do 27), a proteção volta a atuar."*

O Reset usa o **mesmo** `POST …/pontos/:pontoId/acionar` dos outros comandos.

---

## 6. Atualização rápida (latência)

Antes, a troca Remoto → Local levava ~65 s para aparecer. Causa e correção:

| Camada | Antes | Agora |
|---|---|---|
| TON (firmware) | lia o relé a cada ~4 s, mas publicava a cada 60 s | publica **na hora** quando um campo de estado (bit) muda, mínimo 2 s entre publicações |
| Backend (MQTT) | guardava a telemetria em buffer e gravava a cada 60 s | grava **na hora** quando `dj_aberto`, `dj_fechado`, `sel_local`, `sel_remoto`, `local`, `remoto`, `mola_carregada` ou `lib_86` muda |
| Ficha web | polling de 15 s | polling de **5 s** do `dados/atual` do relé |

**No app:** com a ficha do DJ aberta, faça polling do `dados/atual` do relé a cada **~5 s** (e o refresh pós-comando do §3). O símbolo do unifilar pode ficar em ~15 s.

Latência esperada ponta a ponta: típico 3–6 s, pior caso ~11 s.

---

## 6b. Medição vinda do relé — normalizar os nomes

Quando a medição do DJ é o próprio relé (medição `ied`, ou PM apontando para o relé — caso do DJ-MED "PM Rele"), a telemetria vem com os nomes do relé, não do medidor. Sem normalizar, potência/tensão/corrente/frequência aparecem "—".

Aplicar **só se** a telemetria **não** tiver `Pt` **e** tiver `pa_total`, `va` ou `ia`; nunca sobrescrever um campo que já exista:

| Contrato do medidor | Vem do relé como | Observação |
|---|---|---|
| `Pt` (W) | `pa_total` | já em W |
| `Qt` (var) | `pr_total` | já em var |
| `St` (VA) | — | calcular `√(Pt² + Qt²)` |
| `FPt` | — | `Pt / St` se `St > 0`; senão média de `cosfi_a/b/c` |
| `Freq` | `freq` | |
| `Ia`, `Ib`, `Ic`, `In` | `ia`, `ib`, `ic`, `in` | |
| `Va`, `Vb`, `Vc` | `va`, `vb`, `vc` | tensões FN; FF calculada como no medidor |

Aplicar também em cada ponto do **histórico** do gráfico. Energia consumida/injetada do dia **não** vem do relé (fica "—").

Referência: `medicaoNormalizada()` em `DisjuntorSheet.tsx`.

## 7. Só para contexto (nada a fazer no app)

- **Alarmes de proteção (07/12):** cada proteção atuada no relé (e o 86 do painel pelo RL2) vira um **alarme ativo** em `logs_mqtt` (`tipo = 'alerta'`, `dados_snapshot.kind = 'protecao_rele'`, `dados_snapshot.codigo` = `27`, `51`, `86`, `86_painel`, `fba`…), severidade CRITICA (falha de bobina = ALTA), mensagem tipo `Rele: 27 · Subtensão atuada (fases A, B, C)`. Resolve sozinho quando a bandeirola volta a 0. Vem pelo **mesmo endpoint de alarmes** que o app já usa — só confirmar que aparece.

- **Catálogo URP6000:** `sel_local` = bit 1 e `sel_remoto` = bit 2 do reg 0779 (XB2 = LOCAL, XB3 = REMOTO, fiação da GYN).
- **Saída provisória "Fechar DIRETO no RL3"** (coil 42, pulso 1 s): enquanto o 27 estiver atuado o relé bloqueia o CLOSE normal; esse comando aciona o RL3 direto. Para o app é transparente — continua sendo o ponto "Fechar".
- **Configurar I/O do relé:** passou a gravar a duração do pulso (`rearm_ms`) da saída do catálogo.
- **Firmware:** comando de teste `mbw <addr> <coil> <0|1>` pela Serial USB (bancada/campo).

---

## Checklist para o app

- [ ] Botões resolvidos pelo **nome do ponto** (Abrir / Fechar / Reset), sem depender de `bo_numero`/`ton_id`.
- [ ] Seletora Local / Remoto / **Desligado** pelos campos do relé.
- [ ] **Fechar desabilitado** em Desligado; **nenhum comando** em Local.
- [ ] Leitura do relé > 5 min → **Sem comunicação**, símbolo **cinza**, sem seletora/proteções do dado velho e **sem nenhum comando** (Abrir/Fechar/Reset desabilitados).
- [ ] `timestamp_dados` sem fuso tratado como **UTC**.
- [ ] Quadro **Proteções atuadas** + status "Proteção atuada".
- [ ] Botão **Reset do relé** (quando houver ponto Reset; vale também em Local) + dica quando não houver.
- [ ] **86 pelo RL2** (`lib_86`): 0 = bloqueado → linha no quadro de proteções + **Fechar desabilitado**.
- [ ] Polling de ~5 s na ficha aberta + releitura pós-comando.
- [ ] Medição do relé normalizada para o contrato do medidor (§6b), inclusive no gráfico.
- [ ] Mensagens de erro do comando por HTTP status (504/502/503/400/403).
