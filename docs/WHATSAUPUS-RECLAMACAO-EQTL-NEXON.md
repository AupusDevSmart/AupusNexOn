# NexON → WhatsAupus: reclamação de falta de energia na Equatorial

**Para:** dev do WhatsAupus (wpp.aupusenergia.com.br)
**Atualizado:** 22/12/2026
**Contrato anterior:** `/var/www/INTEGRACAO_NEXON_EQUATORIAL.md`. Este documento descreve exatamente o que o NexON manda e o que ele espera receber de volta. O resto (conversa com a Clara, fila, telas) é com o WhatsAupus.

---

## 1. Resumo

Para cada falta de energia confirmada numa usina, o NexON chama o WhatsAupus **no máximo duas vezes**:

| Chamada | Quando | Seção |
|---|---|---|
| **Abrir reclamação** | 3 min de falta sem a energia voltar | 3 |
| **Cancelar** | a energia voltou com a conversa da Clara ainda em andamento | 6 |

O WhatsAupus responde por **callback**, com o protocolo ou o motivo de não ter aberto (seção 5).

Primeira usina ligada: **UFV Aupus II** (Pires do Rio/GO).

---

## 2. Quando o pedido sai

```
Relé de subtensão (27) cai, ou uma fase some (medida pelos inversores)
   │
   ├── 0 s      NexON detecta a falta
   ├── 30 s     falta confirmada (não foi oscilação de leitura)
   │
   └── 3 min    contados da queda, sem a energia voltar
                └─► abre chamado interno ─► POST "abrir reclamação" no WhatsAupus
```

- **Espera de 3 min desde a queda.** Se a energia voltar antes, nada é enviado (piscada).
- **Falta de fase usa o mesmo caminho** que a falta de energia: mesmo endpoint, mesmo `ocorrencia.tipo = "falta_energia"`. Só o texto de `ocorrencia.descricao` pode variar.
- **Uma falta por unidade de cada vez.** Enquanto a falta está aberta, avisos repetidos da mesma unidade não geram novo POST.
- **Disjuntor caído** (rede normal, usina parada) **nunca** gera pedido. Só avisa a equipe.

O NexON **só envia** quando a instalação tem tudo o que a Clara pede:

| Exigência | Se faltar |
|---|---|
| UC da unidade (só dígitos, 5 a 20) | NexON marca "Abrir na mão" e **não chama** o WhatsAupus |
| Concessionária Equatorial **GO** (ou sem concessionária e UF = GO) | idem |
| Proprietário da planta com nome | idem |
| Telefone do proprietário (≥ 10 dígitos) | idem |

> ⚠️ A UFV Aupus II **ainda não tem UC cadastrada**. Até cadastrarem, nenhum pedido dela chega ao WhatsAupus.

---

## 3. Abrir reclamação (NexON → WhatsAupus)

```
POST https://wpp.aupusenergia.com.br/api/v1/webhook/nexon/falta-energia
Content-Type: application/json
x-api-key: <mesma chave usada no /external/send-suporte>
```

Timeout do lado do NexON: **20 s**.

### Corpo (exemplo; dados fictícios)

```json
{
  "eventId": "cmxxk2p0a00a1jq9z8u7v6t5s",
  "uc": "000333067801228",
  "referencia": "UFV Aupus II - Rod. GO-020 km 12 - Zona Rural - Pires do Rio/GO",
  "escopo": "Meu imóvel",
  "endereco": {
    "logradouro": "Rod. GO-020 km 12",
    "bairro": "Zona Rural",
    "cidade": "Pires do Rio",
    "uf": "GO",
    "cep": "75200000"
  },
  "cliente": {
    "nome": "Nome do Proprietário",
    "cpfCnpj": "00000000000191",
    "telefone": "64999990000"
  },
  "ocorrencia": {
    "tipo": "falta_energia",
    "inicio": "2026-12-21T14:05:12.000Z",
    "descricao": "Falta de energia detectada pela TON TON na planta UFV Aupus II (NexON)."
  },
  "callbackUrl": "https://aupus-nexon-api.aupusenergia.com.br/api/v1/falta-energia/whatsaupus/<token de 48 hex>"
}
```

### Campos

| Campo | Sempre vem? | Observação |
|---|---|---|
| `eventId` | sim | ID da falta no NexON (até 26 caracteres). **O mesmo em todas as tentativas** e no cancelamento: chave para deduplicar e para achar a conversa. |
| `uc` | sim | Só dígitos. |
| `referencia` | sim | "Ponto de referência" numa linha: nome da planta, logradouro, bairro, cidade/UF. Até 300 caracteres. |
| `escopo` | sim | Sempre `"Meu imóvel"`, no nível de cima do JSON. |
| `endereco.*` | cada campo só se cadastrado | Pode vir sem `cep` ou sem `bairro`. |
| `cliente.nome` | sim | Proprietário da planta. |
| `cliente.cpfCnpj` | se cadastrado | Só dígitos. |
| `cliente.telefone` | sim | Só dígitos com DDD, **sem 55**. |
| `ocorrencia.tipo` | sim | Sempre `"falta_energia"`, inclusive para falta de fase. |
| `ocorrencia.inicio` | sim | ISO 8601 em **UTC**: quando a energia caiu, não quando o pedido saiu (que é 3 min depois). |
| `ocorrencia.descricao` | sim | Texto livre para o histórico. |
| `callbackUrl` | sim | Única por evento. Ver seção 5. |

### Resposta esperada

Qualquer **2xx** com JSON. O NexON lê:

| Campo | Uso |
|---|---|
| `complaintId` | Guardado no evento (até 40 caracteres). Volta no cancelamento. |
| `deduped` | Só registrado na auditoria. |

Qualquer outra coisa (não-2xx, timeout, corpo que não é JSON) conta como **falha**, e o NexON tenta de novo.

---

## 4. Tentativas e duplicidade

- Até **5 tentativas** por evento, com espera de **0, 1, 2, 4 e 8 min** entre elas.
- Depois da 5ª falha, o NexON desiste e manda a equipe "abrir na mão". **Não** chega mais nada desse evento.
- Se a energia voltar enquanto o NexON ainda está tentando entregar, ele **para de tentar** e não manda nada.
- A equipe pode clicar em **Reenviar** no NexON. Sai um novo POST com o **mesmo `eventId`** e uma **`callbackUrl` nova**, e o token antigo deixa de valer. Se o WhatsAupus deduplicar por `eventId`, deve guardar a `callbackUrl` **mais recente**.
- Se a API do NexON reiniciar entre uma tentativa e outra, a tentativa seguinte também troca o token da `callbackUrl`. Mesma regra: vale a mais recente.

---

## 5. Callback (WhatsAupus → NexON)

```
POST <callbackUrl>
Content-Type: application/json
(sem autenticação: o token na URL é a credencial e vale só para esse evento)
```

### Campos que o NexON lê

| Campo | Observação |
|---|---|
| `status` | `completed`, `failed`, `needs_human`, `in_progress`, `cancelled` (sem diferença de maiúscula/minúscula; `canceled` também vale). |
| `protocoloEquatorial` (ou `protocolo`) | Só letras, números e `-` são guardados; até 40 caracteres. |
| `errorMessage` | Até 500 caracteres; aparece para a equipe. |
| `complaintId` | Opcional. |
| `ucNova` | Opcional. Se a Clara informar a UC no padrão novo da ANEEL, a equipe é avisada para atualizar o cadastro. |
| `previsao` | Opcional, texto livre ("até 18h"). Vai para o chamado. |

### O que o NexON faz com cada status

| `status` | Efeito no NexON |
|---|---|
| `completed` **com** protocolo | Grava o protocolo, e o chamado vai para "Em andamento". Repetir o mesmo callback é inofensivo (responde `repetido: true`). |
| `completed` **sem** protocolo | Tratado como falha: "Abrir na mão". |
| `failed` | "Abrir na mão", com o `errorMessage` no chamado. |
| `needs_human` | Nota "Atendente do WhatsAupus assumiu: <errorMessage>". **Espera** um callback final depois (`completed`, `failed` ou `cancelled`) pela mesma URL. |
| `cancelled` | Resposta ao cancelamento (seção 6): o evento fica "cancelado" e o chamado ganha a nota "nenhuma reclamação foi aberta". |
| `in_progress` (ou outro) | Só registra o horário. |

Respostas do NexON:

| HTTP | Quando |
|---|---|
| `200 {"ok": true}` | Callback aceito. |
| `404` | Token desconhecido ou trocado por um reenvio. Não adianta tentar de novo nessa URL. |

### Sugestão: repetir o callback quando o NexON não responder

Se o NexON estiver fora no momento do callback, hoje o protocolo se perde e a equipe vê "Conversando com a concessionária" para sempre. Sugestão:

- Repetir o callback quando a resposta **não for 2xx** e **não for 404**, ou quando der timeout (por exemplo, 10 s).
- Esperas sugeridas: **1, 2, 5, 10 e 30 min, e depois de hora em hora até 24 h**.
- **Não** repetir em 404: é token trocado por um reenvio, e o WhatsAupus deve usar a `callbackUrl` mais recente que recebeu.
- Repetir é seguro do lado do NexON: o mesmo `completed` com o mesmo protocolo é aceito uma vez só, e as repetições respondem `repetido: true`.

---

## 6. Cancelar (energia voltou durante a conversa)

O NexON manda este pedido **só** quando:
1. o pedido de abrir já foi aceito pelo WhatsAupus (2xx), **e**
2. ainda não chegou callback final (`completed`, `failed` ou `cancelled`), **e**
3. a energia da usina voltou.

```
POST https://wpp.aupusenergia.com.br/api/v1/webhook/nexon/falta-energia/cancelar
Content-Type: application/json
x-api-key: <mesma chave>
```

```json
{
  "eventId": "cmxxk2p0a00a1jq9z8u7v6t5s",
  "complaintId": "01MAD3AMDA8NMYQ6SPW3YS8C9M",
  "uc": "000333067801228",
  "motivo": "energia_voltou",
  "inicio": "2026-12-21T14:05:12.000Z",
  "fim": "2026-12-21T14:31:40.000Z",
  "duracaoMin": 26
}
```

| Campo | Sempre vem? | Observação |
|---|---|---|
| `eventId` | sim | O mesmo do pedido de abrir. |
| `complaintId` | se o WhatsAupus devolveu na abertura | Pode faltar se a resposta da abertura não trouxe. |
| `uc` | sim, na prática | Só dígitos. |
| `motivo` | sim | Hoje sempre `"energia_voltou"`. |
| `inicio` / `fim` | sim | Quando a energia caiu e quando voltou (ISO 8601, UTC). |
| `duracaoMin` | sim | Minutos sem energia, arredondado. |

**Resposta:** qualquer 2xx serve. O NexON não lê o corpo. Tentativas iguais às da abertura (até 5, com espera de 0, 1, 2, 4 e 8 min). Depois da 5ª falha, ele desiste e deixa nota no chamado.

**O que o NexON espera depois do cancelamento**, pela mesma `callbackUrl`:

| Situação no WhatsAupus | Callback esperado |
|---|---|
| Conversa encerrada sem abrir reclamação | `cancelled` |
| A Clara já tinha dado o protocolo | `completed` com o protocolo (o NexON guarda e anota "a energia já tinha voltado") |
| Não deu para cancelar (atendente no meio etc.) | o callback que acontecer de fato (`completed`, `failed` ou `needs_human`) |

> Enquanto o WhatsAupus não tiver o endpoint `/cancelar`, o NexON recebe 404, tenta 5 vezes e desiste. Nenhum efeito além da nota no chamado. Pode subir quando estiver pronto.

---

## 7. Avisos para a equipe (não é a Clara)

Além dos pedidos acima, o NexON avisa pessoas da equipe (escolhidas em **Configurações › Notificações**) por WhatsApp, e-mail e push. No WhatsApp, esses avisos saem por outro endpoint, que já existe:

```
POST https://wpp.aupusenergia.com.br/api/v1/external/send-suporte
x-api-key: <mesma chave>
{ "phone": "5564999990000", "texto": "...", "contatoNome": "Nome" }
```

São mensagens de texto prontas, para pessoas da Aupus. Não precisam de nenhum tratamento do robô. Uma mensagem de teste foi enviada por esse caminho em 21/12/2026 (HTTP 201).
