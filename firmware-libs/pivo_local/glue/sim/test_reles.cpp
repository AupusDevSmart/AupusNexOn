// Simulador do glue do pivo NA BANCADA (mesmo pivo.cpp + lib da TON), com falha injetada:
// quando o rele da bomba ABRE, as 4 escritas de rele seguintes se perdem (pico no I2C).
// Incidente 12/11/2026: no firmware antigo os reles ficavam presos (esq+dir juntos depois);
// com a reafirmacao a cada 1 s tudo volta ao estado pedido. Sai 1 se algo ficar preso.
#include "Arduino.h"
#include "pivo.h"   // g++ -std=c++17 -w -Isim/stub -I. -I.. -o /tmp/t sim/test_reles.cpp pivo.cpp ../pivo_local.cpp && /tmp/t
unsigned long g_millis = 100000; SerialT Serial;
bool R[9] = {false}; bool forceBI1zero = false; bool forceBI1one = false; int perder = 0;   // escritas a perder (glitch I2C)
uint32_t diag_i2c_resets = 0;
bool supremo = false;   // painel Fockink Supremo: seguranca (BI5) so' com K5 (R7) + sentido (R3/R4)
uint8_t inputs_get_state() { bool d1 = (R[1] || forceBI1one) && !forceBI1zero; bool seg = supremo ? (R[7] && (R[3] || R[4])) : true;
  return (d1?1:0)|2|(R[3]?4:0)|(R[4]?8:0)|(seg?16:0)|32; }   // BI5 seguranca = 1 (normal)
uint8_t relays_get_state() { uint8_t s=0; for (int n=1;n<=7;n++) if (R[n]) s |= 1<<n; return s; }
void relay_set(uint8_t n, bool on) {
  if (perder > 0) { perder--; printf("   t=%6.1fs  R%u -> %s  ** ESCRITA PERDIDA (I2C) **\n", (g_millis-100000)/1000.0, n, on?"ON":"off"); return; }
  bool mudou = R[n] != on;
  if (mudou) printf("   t=%6.1fs  R%u -> %s\n", (g_millis-100000)/1000.0, n, on?"ON":"off");
  R[n] = on;
  if (n == 1 && !on && mudou) perder = 4;   // a bomba ABRE -> pico -> as proximas 4 escritas se perdem
}
bool relays_io_fault() { return false; }
unsigned long relays_io_fault_ms() { return 0; }
bool relay_get(uint8_t n) { return n >= 1 && n <= 8 && R[n]; }
int g_amostras = 0;   // leituras do encoder pedidas pelo glue (percentimetro 0->1)
extern void pivo_encoder_bruto(float bruto);
bool pivo_encoder_amostrar() { g_amostras++; pivo_encoder_bruto(130.0f); return true; }
#include <esp_system.h>
esp_reset_reason_t esp_reset_reason() { return ESP_RST_POWERON; }
void esp_restart() { puts("esp_restart"); exit(1); }
static void pub(const char*, const char*) {}
static void ciclo(int n=1) { for (int i=0;i<n;i++) { g_millis += 50; pivo_tick(); pivo_loop(pub); } }
static char g_resp[96];
static void cmd(const char* c) { char* m = g_resp; int r = pivo_cmd(String(c), m, sizeof g_resp); (void)r; printf("%7.1fs CMD \"%s\" -> %s\n", (g_millis-100000)/1000.0, c, m); }
static void rel(const char* q) { printf("   [%s] RELES: bomba=%d valv=%d DIR=%d ESQ=%d perc=%d canhao=%d\n", q, R[1],R[2],R[3],R[4],R[5],R[6]); }
int main() {
  pivo_init(); pivo_so_no_poll(true); ciclo(5);
  cmd("pivo cfg 123456 123456 000000 60 30 5 0 0 0 30 600 60 0"); cmd("pivo status");
  cmd("pivo ligar aaaa1111 e 1 600 1 t 36600"); ciclo(100); rel("esquerda irrigando");
  puts("-- operador tira a pressao (BI1 = 0)"); forceBI1zero = true; ciclo(60); rel("3 s depois");
  ciclo(1300); rel("65 s depois");
  forceBI1zero = false;
  int a0 = g_amostras;
  cmd("pivo ligar bbbb2222 d 1 500 1 t 43920"); ciclo(60); rel("depois de ligar DIREITA");
  (void)a0;
  int a1 = g_amostras; ciclo(400);   // 20 s
  printf("   leituras do encoder em 20 s: %d\n", g_amostras - a1);
  if (g_amostras - a1 < 4 || g_amostras - a1 > 5) { puts("FALHOU: encoder nao foi lido a cada 5 s"); return 1; }
  bool ok = R[1] && R[3] && !R[4];
  puts(ok ? "OK: so a direita ligada (esquerda desligada)" : "FALHOU: rele preso");
  if (!ok) return 1;
  // Parado: comando manual (rN on) fica; direita+esquerda juntas caem (bancada 12/11)
  cmd("pivo desligar"); ciclo(240); rel("12 s depois de desligar (valvula fecha 10 s apos a bomba)");
  if (R[1] || R[3] || R[6]) { puts("FALHOU: saida ligada depois de desligar"); return 1; }
  relay_set(2, true); relay_set(6, true); ciclo(200); rel("r2 on + r6 on, 10 s depois");
  if (!R[2] || !R[6]) { puts("FALHOU: comando manual com o pivo parado voltou a OFF"); return 1; }
  relay_set(3, true); relay_set(4, true); ciclo(2); rel("r3 on + r4 on");
  if (R[3] || R[4]) { puts("FALHOU: direita e esquerda juntas"); return 1; }
  puts("OK: parado, manual fica; direita+esquerda juntas caem");
  // Trechos sem canhao (16/11): encoder em 130 (bruto = graus com "enc 360")
  for (int k = 1; k <= 6; k++) relay_set(k, false);
  cmd("pivo enc 360 0 0");
  cmd("pivo ligar cccc3333 d 1 1000 1 g 90 f 1 2 3"); if (strcmp(g_resp, "pivo_faixa_invalida")) { puts("FALHOU: par incompleto aceito"); return 1; }
  cmd("pivo ligar cccc3333 d 1 1000 1 g 90 f 1 2 3 4 5 6 7 8 9 10"); if (strcmp(g_resp, "pivo_faixa_invalida")) { puts("FALHOU: 5 trechos aceitos"); return 1; }
  cmd("pivo ligar cccc3333 d 1 1000 1 g 90 f 350 10 120 140"); ciclo(200); rel("girando em 130, trecho 120-140");
  if (!R[3] || R[6]) { puts("FALHOU: canhao ligado dentro do trecho"); return 1; }
  cmd("pivo canhao 1"); ciclo(40); rel("canhao 1 sem f (mantem trechos)");
  if (R[6]) { puts("FALHOU: 'pivo canhao 1' apagou os trechos"); return 1; }
  cmd("pivo canhao 1 f 300 310"); ciclo(40); rel("trechos trocados p/ 300-310");
  if (!R[6]) { puts("FALHOU: canhao nao ligou fora do trecho novo"); return 1; }
  cmd("pivo canhao 1 f 125 135 300 310"); ciclo(40); rel("trecho 125-135 de novo");
  if (R[6]) { puts("FALHOU: canhao ligado dentro do trecho novo"); return 1; }
  cmd("pivo canhao 1 f"); ciclo(40); rel("f sozinho limpa");
  if (!R[6]) { puts("FALHOU: f sozinho nao limpou"); return 1; }
  cmd("pivo canhao 1 f 400 10"); if (strcmp(g_resp, "pivo_faixa_invalida")) { puts("FALHOU: trecho fora de 0..359 aceito"); return 1; }
  cmd("pivo desligar"); ciclo(40);
  puts("OK: trechos sem canhao (ligar e ajuste)");
  // ---- Valvula fecha DEPOIS da bomba (11/12/2026): pressao (BI1) cai com a bomba -> +10 s
  puts("-- VALVULA DEPOIS DA BOMBA");
  for (int k = 1; k <= 6; k++) relay_set(k, false);
  cmd("pivo ligar ffff6666 d 1 1000 0 t 3600"); ciclo(200); rel("irrigando");
  if (!R[1] || !R[2]) { puts("FALHOU: bomba/valvula nao ligaram"); return 1; }
  cmd("pivo desligar"); ciclo(20); rel("1 s depois do desligar");
  if (R[1] || !R[2] || R[3]) { puts("FALHOU: a valvula deveria seguir aberta com a bomba recem-desligada"); return 1; }
  ciclo(240); rel("13 s depois");
  if (R[2]) { puts("FALHOU: a valvula deveria fechar 10 s depois da pressao cair"); return 1; }
  // Sem confirmacao (pressao presa em 1): fecha em 3 min
  cmd("pivo ligar gggg7777 d 1 1000 0 t 3600"); ciclo(200);
  forceBI1one = true;
  cmd("pivo desligar"); ciclo(20 * 170); rel("170 s depois (pressao presa)");
  if (!R[2]) { puts("FALHOU: valvula fechou antes de 3 min sem a bomba confirmar"); return 1; }
  ciclo(20 * 15); rel("185 s depois");
  if (R[2]) { puts("FALHOU: valvula deveria fechar em 3 min"); return 1; }
  forceBI1one = false;
  // Ligar de novo durante a espera: a sequencia reassume a valvula (nao fecha no meio)
  cmd("pivo ligar hhhh8888 d 1 1000 0 t 3600"); ciclo(200);
  forceBI1one = true; cmd("pivo desligar"); ciclo(40);
  cmd("pivo ligar iiii9999 d 1 1000 0 t 3600"); forceBI1one = false; ciclo(20 * 200); rel("religou na espera, 200 s");
  if (!R[1] || !R[2]) { puts("FALHOU: religar durante a espera deveria manter bomba+valvula"); return 1; }
  cmd("pivo desligar"); ciclo(20 * 15);
  puts("OK: valvula fecha depois da bomba (pressao + 10 s, max 3 min, religar cancela)");
  // ---- Fockink Supremo (10/12/2026): K5 = BO7, perfil 1 no "pivo cfg"
  puts("-- SUPREMO");
  cmd("pivo desligar"); ciclo(200);
  for (int k = 1; k <= 7; k++) relay_set(k, false);
  supremo = true;
  cmd("pivo cfg 123456 123456 000000 60 30 5 0 0 0 30 600 60 0 7 1"); if (strncmp(g_resp, "pivo_cfg_ok", 11)) { puts("FALHOU: cfg supremo"); return 1; }
  cmd("pivo ligar dddd4444 d 0 1000 0 t 3600"); ciclo(2);
  if (!R[7] || !R[3] || R[5]) { puts("FALHOU: supremo sem agua deveria liberar K5 + direita na hora, AM desligado"); return 1; }
  // AM: borda de subida ~3 s depois da seguranca; alto 1 s, periodo 47,25 s (100 %)
  unsigned long t0 = g_millis, sobe1 = 0, desce1 = 0, sobe2 = 0; bool ant = R[5];
  while (g_millis - t0 < 60000) { ciclo(1); if (R[5] != ant) { ant = R[5]; if (ant && !sobe1) sobe1 = g_millis; else if (!ant && !desce1) desce1 = g_millis; else if (ant && !sobe2) sobe2 = g_millis; } }
  printf("   AM: 1a subida %.2f s apos ligar, alto %.2f s, periodo %.2f s\n", (sobe1-t0)/1000.0, (desce1-sobe1)/1000.0, (sobe2-sobe1)/1000.0);
  if (!sobe1 || sobe1 - t0 < 2900 || sobe1 - t0 > 3400) { puts("FALHOU: AM deveria subir ~3 s depois da seguranca"); return 1; }
  if (desce1 - sobe1 < 950 || desce1 - sobe1 > 1100) { puts("FALHOU: dente da direita deveria ser 1 s alto"); return 1; }
  if (sobe2 - sobe1 < 47200 || sobe2 - sobe1 > 47350) { puts("FALHOU: periodo a 100 % deveria ser 47,25 s"); return 1; }
  // Troca para a esquerda: tudo cai, 16 s de tempo morto, depois K5 + esquerda e AM alto quase o ciclo todo
  cmd("pivo desligar"); ciclo(2);
  if (R[7] || R[3] || R[5]) { puts("FALHOU: desligar supremo"); return 1; }
  cmd("pivo ligar eeee5555 e 1 529 0 t 3600"); ciclo(15 * 20);
  if (R[7] || R[4]) { puts("FALHOU: liberou dentro do tempo morto"); return 1; }
  ciclo(2 * 20);
  if (!R[7] || !R[4]) { puts("FALHOU: nao liberou depois do tempo morto"); return 1; }
  t0 = g_millis; sobe1 = desce1 = sobe2 = 0; ant = R[5];
  while (g_millis - t0 < 60000) { ciclo(1); if (R[5] != ant) { ant = R[5]; if (ant && !sobe1) sobe1 = g_millis; else if (!ant && !desce1) desce1 = g_millis; else if (ant && !sobe2) sobe2 = g_millis; } }
  printf("   AM esquerda 52,9 %%: alto %.2f s, baixo %.2f s\n", (desce1-sobe1)/1000.0, (sobe2-desce1)/1000.0);
  if (desce1 - sobe1 < 24800 || desce1 - sobe1 > 25000 || sobe2 - desce1 < 950 || sobe2 - desce1 > 1100) { puts("FALHOU: esquerda deveria ser alto ~24,9 s / baixo 1 s"); return 1; }
  cmd("pivo desligar"); ciclo(2);
  puts("OK: supremo (K5 + sentido, AM 3 s depois, pulso 1 s, tempo morto 16 s)");
  return 0;
}
