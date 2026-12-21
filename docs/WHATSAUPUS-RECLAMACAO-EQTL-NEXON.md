# NexON → WhatsAupus: o que chega para abrir reclamação na Equatorial

**Para:** dev do WhatsAupus (wpp.aupusenergia.com.br)
**Data:** 21/12/2026
**Contrato de origem:** `/var/www/INTEGRACAO_NEXON_EQUATORIAL.md` (v1.1). Este documento descreve o que o NexON **de fato** manda hoje, e onde isso difere do contrato.

---

## 1. Resumo

Quando o NexON confirma falta de energia numa usina, ele faz **um POST** no WhatsAupus pedindo para o robô abrir a reclamação com a Clara (Equatorial Goiás). O WhatsAupus devolve o resultado por **callback**. É só isso: um pedido por falta, e um ou mais callbacks.

O NexON também manda, **por outro endpoint**, mensagens de aviso para pessoas da equipe (seção 7). Essas não têm nada a ver com a Clara.

Primeira usina ligada: **UFV Aupus II** (Pires do Rio/GO).

---

## 2. Quando o pedido sai

```
Relé de subtensão (27) cai na usina
   │  (ou uma fase some, medida pelos inversores)
   ▼
NexON detecta  ──30 s confirmando──►  falta registrada (status AGUARDANDO)
   │
   └─3 min sem a energia voltar──►  abre chamado interno  ──►  POST no WhatsAupus
                                                               (status NO_ROBO)
```

- **Falta de energia** e **falta de fase** abrem o mesmo tipo de pedido (`ocorrencia.tipo = "falta_energia"`). Hoje o pedido **não diz** se foi falta de fase. Ver a pergunta no item 1 da seção 8.
- Se a energia voltar **antes dos 3 min**, nada é enviado (piscada).
- Uma falta por unidade de cada vez: avisos repetidos da mesma unidade enquanto a falta está aberta **não** geram novo POST.
- **Disjuntor caído** (rede normal, usina parada) **nunca** gera pedido para a Equatorial. Só avisa a equipe.

O NexON **só envia** quando a instalação tem tudo o que a Clara pede:

| Exigência | Se faltar |
|---|---|
| UC da unidade (só dígitos, 5 a 20) | NexON marca "Abrir na mão" e **não chama** o WhatsAupus |
| Concessionária Equatorial **GO** (ou sem concessionária e UF = GO) | idem |
| Proprietário da planta com nome | idem |
| Telefone do proprietário (≥ 10 dígitos) | idem |

> ⚠️ A UFV Aupus II **ainda não tem UC cadastrada**. Até cadastrarem, nenhum pedido dela chega a vocês.

---

## 3. O pedido (NexON → WhatsAupus)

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
| `eventId` | sim | ID da falta no NexON (26 caracteres). **O mesmo em todas as tentativas** do mesmo evento: usem para deduplicar. |
| `uc` | sim | Só dígitos. |
| `referencia` | sim | "Ponto de referência" numa linha: nome da planta, logradouro, bairro, cidade/UF. Até 300 caracteres. |
| `escopo` | sim | Sempre `"Meu imóvel"`, **no nível de cima**, e não em `ocorrencia.escopo` como diz o contrato v1.1. Como o padrão do robô já é "Meu imóvel", hoje o resultado é o mesmo. |
| `endereco.*` | cada campo só se cadastrado | Pode vir sem `cep` ou sem `bairro`. |
| `cliente.nome` | sim | Proprietário da planta. |
| `cliente.cpfCnpj` | se cadastrado | Só dígitos. |
| `cliente.telefone` | sim | Só dígitos com DDD, **sem 55**. |
| `ocorrencia.tipo` | sim | Sempre `"falta_energia"`. |
| `ocorrencia.inicio` | sim | ISO 8601 em **UTC**: quando a energia caiu, não quando o pedido saiu (que é ~3 min depois). |
| `ocorrencia.descricao` | sim | Texto livre para o histórico. |
| `callbackUrl` | sim | Única por evento. Ver seção 5. |

### Resposta esperada

Qualquer **2xx** com JSON. O NexON lê:

| Campo | Uso |
|---|---|
| `complaintId` | Guardado no evento (até 40 caracteres). |
| `deduped` | Só registrado na auditoria. |

Qualquer outra coisa (não-2xx, timeout, corpo que não é JSON) conta como **falha** e o NexON tenta de novo.

---

## 4. Tentativas e duplicidade

- Até **5 tentativas** por evento, com espera de **0, 1, 2, 4 e 8 min** entre elas.
- Depois da 5ª falha: o NexON desiste e manda a equipe "abrir na mão". **Não** chega mais nada desse evento.
- A equipe pode clicar em **Reenviar** no NexON. Sai um novo POST com o **mesmo `eventId`** e uma **`callbackUrl` nova** (o token antigo deixa de valer). Se vocês deduplicarem por `eventId`, guardem a `callbackUrl` **mais recente**.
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
| `status` | `completed`, `failed`, `needs_human`, `in_progress` (sem diferença de maiúscula/minúscula). |
| `protocoloEquatorial` (ou `protocolo`) | Só letras, números e `-` são guardados; até 40 caracteres. |
| `errorMessage` | Até 500 caracteres; aparece para a equipe. |
| `complaintId` | Opcional. |
| `ucNova` | Opcional. Se a Clara informar a UC no padrão novo da ANEEL, a equipe é avisada para atualizar o cadastro. |
| `previsao` | Opcional, texto livre ("até 18h"). Vai para o chamado. |

### O que o NexON faz com cada status

| `status` | Efeito no NexON |
|---|---|
| `completed` **com** protocolo | Grava o protocolo, o chamado vai para "Em andamento". Repetir o mesmo callback é inofensivo (responde `repetido: true`). |
| `completed` **sem** protocolo | Tratado como falha: "Abrir na mão". |
| `failed` | "Abrir na mão", com o `errorMessage` no chamado. |
| `needs_human` | Nota "Atendente do WhatsAupus assumiu: <errorMessage>". **Espera** um callback final depois (`completed` ou `failed`) pela mesma URL. |
| `in_progress` (ou outro) | Só registra o horário. |

Respostas do NexON:

| HTTP | Quando |
|---|---|
| `200 {"ok": true}` | Callback aceito. |
| `404` | Token desconhecido ou trocado por um reenvio. Não adianta tentar de novo nessa URL. |

---

## 6. Energia voltou

Quando a energia volta, o NexON **não avisa o WhatsAupus**. Ele só fecha o próprio chamado como resolvido.

Na prática:
- Se a conversa com a Clara **já terminou**, nada muda.
- Se a conversa **ainda está rolando** quando a energia volta, o robô continua e abre a reclamação mesmo assim. O NexON aceita o protocolo e anota "a energia já tinha voltado".

---

## 7. Avisos para a equipe (não é a Clara)

Além do pedido acima, o NexON manda mensagens para pessoas escolhidas em **Configurações › Notificações** (WhatsApp, e-mail e push). No WhatsApp, elas saem por:

```
POST https://wpp.aupusenergia.com.br/api/v1/external/send-suporte
x-api-key: <mesma chave>
{ "phone": "5564999990000", "texto": "...", "contatoNome": "Nome" }
```

Exemplos de texto:

```
⚠️ UFV Aupus II · Falta de energia na rede
Desde 21/12 11:05.
A reclamação na concessionária está sendo aberta.
```
```
✅ UFV Aupus II · Energia normalizada
21/12 12:40, depois de 1 h 35 min.
```

Falta de fase sai como "Falta de fase na rede". Disjuntor caído sai como "Disjuntor caiu (rede OK, usina sem tensão)", com "confira o disjuntor" e **sem** reclamação. Cada falta gera **um** aviso de início e **um** de normalização por pessoa.

Uma mensagem de teste foi enviada por esse caminho em 21/12/2026 (HTTP 201).

---

## 8. Perguntas para o WhatsAupus

1. **Falta de fase:** a Clara tem um caminho diferente para "falta de fase" (energia fraca, uma fase só)? Se tiver, o NexON pode mandar `ocorrencia.tipo = "falta_fase"`, ou um campo a mais. Digam qual preferem.
2. **Energia voltou durante a conversa:** querem um aviso para cancelar a conversa? Por exemplo, um POST com o mesmo `eventId` e `"ocorrencia": {"tipo": "retorno"}`. Hoje não existe.
3. **`escopo`:** podemos passar a mandar em `ocorrencia.escopo = "meu_imovel"` (como no v1.1) e tirar do nível de cima. Confirmem.
4. **Retry de callback:** o contrato diz que o WhatsAupus não repete o callback. Se o NexON estiver fora nessa hora, o protocolo se perde e a equipe vê "Conversando com a concessionária" para sempre. Conseguem repetir algumas vezes em caso de não-2xx (exceto 404)?
