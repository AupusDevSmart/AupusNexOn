// lnx.h — Protocolo LoRa NexON binario (rev 16) na TON. Glue gerado; logica em lora_nexon/lora_sessao.
// So' entra no firmware das TONs com "Protocolo LoRa = binario" no diagrama (LNX_MODO em config.h):
//   LNX_MODO 1 = TM (gateway, com internet) · 2 = SL (pivo ou bomba, so' radio).
// Fonte canonica: AupusNexOn/firmware-libs/lora_nexon/glue/. Doc: docs/IOT-LORA-PROTOCOLO-BINARIO.md
#ifndef LNX_H
#define LNX_H
#include <Arduino.h>

typedef void (*lnx_pub_fn)(const char* sub, const char* payload);
typedef void (*lnx_legado_fn)(const char* linha);

void lnx_init();                                     // NVS (chave, endereco, contadores) — depois do lora_init()
void lnx_loop(lnx_pub_fn pub, lnx_legado_fn legado); // radio + sessao; linhas JSON antigas vao para legado()
// "lnx ..." (Serial / <BASE>/cmd). -1 = nao e' comando lnx; 0 = recusado; 1 = ok.
int  lnx_cmd(const String& cmd, char* msg, size_t sz);
// SL de bombeamento: recebe a publicacao do medidor (mesmo JSON do MQTT) para as leituras 16/17.
void lnx_medidor(const char* sub, const char* payload);
#endif
