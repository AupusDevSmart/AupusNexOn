// pivo.cpp — glue gerado: PIVO na TON (sequencia local, sem depender de internet).
// A logica (ligar/irrigar/paradas/desligar/seguranca) esta em pivo_local.cpp (lib pura,
// testada no host). Aqui: BI com polaridade por papel, BO por papel, ciclo do percentimetro,
// encoder -> angulo, NVS, comandos "pivo ..." e publicacao (status + eventos).
// Fonte canonica: AupusNexOn/firmware-libs/pivo_local/glue/. docs/IOT-PIVO-TON-LOCAL.md
//
// Comandos (minusculos; Serial ou <BASE>/cmd, tambem pelo LoRa):
//   pivo io <bo1..bo6> <bi1..bi6> <inv>   papeis BO: bomba valvula dir esq perc canhao
//                                         papeis BI: pressao tensao gir_dir gir_esq seguranca canhao
//                                         0 = nao ligado; inv = 6 digitos 0/1 (1 = BI ativa em baixo)
//   pivo tempos <espera_pressao> <confirma_giro> <confirma_canhao> <tol_pressao> <tol_tensao> <tol_lado> <sem_posicao> <janela_giro> <ciclo_perc>  (s)
//   pivo enc <resolucao> <inv 0|1> <zero_graus>      resolucao 0 = sem encoder (o NexON manda 360 0 0: valor BRUTO)
//   pivo ligar <id> <d|e> <agua 0|1> <permil> <canhao 0|1> <g|t> <valor> [f <de> <ate> ...]
//        g = graus a percorrer (voltas = 360 x n, no NexON) · t = segundos (provisorio, pivo sem encoder)
//        f = trechos sem canhao (graus do encoder 0..359, ate' 4 pares): dentro de [de, ate] o canhao fica OFF
//   pivo cfg <BOs 6 dig> <BIs 6 dig> <inv 6 dig> <9 tempos> <resolucao> [<bo_ligado> [<perfil> [<agua_min_s>]]]   (tudo de uma vez; o ack do status traz k<CRC16>)
//        perfil (10/12/2026): 0 = padrao, 1 = Fockink Supremo (BO "pivo ligado" = K5, sobe JUNTO com o sentido
//        depois da agua; seguranca so' com a parte aerea liberada; AM/percentimetro = pulso de 1 s com
//        intervalo 1,95 + 45,3 x fracao; 16 s de tempo morto ao religar). docs/IOT-PIVO-FOCKINK-SUPREMO.md
//   pivo ligado <bo>   BO de "pivo ligado" (alto o tempo todo da partida ate' parar; 0 = sem). Padrao 0 (sem). NVS "bl"
//   pivo bomba <MAC> <bo_liga> <bo_desliga> <pulso_ms> | pivo bomba 0
//        BOMBA REMOTA (03/12/2026, Pivo 11): a bomba fica em OUTRA TON (bombeamento). A sequencia segue aqui;
//        ligar/desligar a bomba vira "rN pulse <ms>" por LoRa (TON -> TON, repetido ate' o ack). Sem ack:
//        alerta 8 (bomba sem resposta) e segue tentando — NAO desliga o pivo (decisao 03/12). NVS "rb*".
//        pulso_ms = 0 -> BOMBA MANTIDA (08/12/2026, Pivo 11: o cabo unico de ligar/seguranca rompeu e a
//        BO01 da TON da bomba entrou no lugar dele): ligar = "rN on 90" (alta), parar/seguranca = "rN off";
//        bo_desliga pode ser 0. Com a bomba ligada renova o "on 240" a cada 15 s: se o radio ou esta TON
//        sumirem, a TON da bomba derruba a BO sozinha em 90 s (o cabo era fail-safe; o radio nao e').
//   pivo desligar | pivo perc <permil> | pivo canhao <0|1> [f <de> <ate> ...] (sem f = mantem os trechos) | pivo status | pivo mostrar
// Segurança (BI5): normal = 1 (spec); 0 ou sem sinal = atuou.
// Compatibilidade (sequencia ainda no servidor, ate' a Fase 3): com a sequencia local PARADA,
//   perc <bo> <permil> <ciclo_s> <mascara> | perc off   (igual ao firmware anterior; mascara = DINs
//   de "girando", bit0 = DIN1: o ciclo so' roda com alguma delas em 1). Nao fica na NVS.
#include "pivo.h"
#include "config.h"
#include "pivo_local.h"
#include "inputs.h"
#include "relays.h"
#include <Preferences.h>
#include <esp_system.h>
#include <esp_attr.h>
#include <math.h>
#include <string.h>
#include <ctype.h>
#include <stdlib.h>

using namespace pivo;

extern uint32_t diag_i2c_resets;   // relays.cpp: recuperacoes do barramento I2C dos reles

// Leitura imediata do encoder (gerada em modbus_meter.cpp quando ha' Encoder no RS485 desta TON).
// Fraca: firmware sem encoder nao define, e "pivo encler" responde pivo_sem_encoder.
extern bool pivo_encoder_amostrar() __attribute__((weak));
extern void bb_marcar_reinicio(const char* por) __attribute__((weak));   // blackbox (firmware)

// Bomba remota: o firmware da TON (gerador) envia o comando a outra TON pelo LoRa e devolve o ack
// em pivo_lora_ack(). Fraca: TON sem LoRa nao define -> bomba remota fica so' em alerta.
extern bool pivo_lora_cmd(const char* to_mac, const char* cmd_id, const char* cmd) __attribute__((weak));

enum { BO_BOMBA = 0, BO_VALVULA, BO_DIR, BO_ESQ, BO_PERC, BO_CANHAO };
#define A_BOMBA_REMOTA 8   // alerta (bit 8 de "al"/"a"): bomba remota sem confirmacao da outra TON

// ---- bomba remota (NVS "pivo": rbm/rbl/rbd/rbp/rbo) ----
static char     _rb_mac[18] = "";        // "" = bomba local (BO01 do mapa) ou sem bomba
static uint8_t  _rb_liga = 0, _rb_desl = 0;
static uint16_t _rb_pulso = 1000;
static int8_t   _rb_conf = -1;           // ultimo estado CONFIRMADO pela TON da bomba (-1 = desconhecido)
static int8_t   _rb_quer = -1;           // estado em envio (-1 = nada pendente)
static char     _rb_id[12] = "";         // base do cmd_id do envio pendente; cada tentativa = "<base>-<n>" (id novo:
                                         // as TONs repetidoras nao repassam um id ja' visto). Pulso repetido e' inofensivo.
static unsigned long _rb_env_ms = 0;     // ultimo envio
static unsigned long _rb_ini_ms = 0;     // inicio do envio pendente
static uint8_t  _rb_tent = 0;
static bool     _rb_alerta = false;
static bool _rbAtiva() { return _rb_mac[0] && _rb_liga && (_rb_desl || _rb_pulso == 0); }
// Bomba MANTIDA (pulso 0): "on <vida>" e' renovado enquanto a bomba deve rodar; a outra TON desliga
// sozinha se passar <vida> s sem renovar (fail-safe do cabo de seguranca que a BO substitui).
#define RB_VIDA_S     240     // 11/12/2026: era 90 — o radio perdia 3 renovacoes e a bomba caia (Pivo 11)
#define RB_RENOVA_MS  15000UL // 11/12/2026: era 30 s
static unsigned long _rb_renova_ms = 0;  // ultimo "on" (envio ou renovacao) da bomba mantida
// Valvula fecha DEPOIS da bomba (11/12/2026, Pivo 11): fechar a valvula com a bomba ainda empurrando
// agua estraga a adutora. Ao parar, a BO da valvula fica alta ate' a bomba confirmar que desligou
// (bomba remota: ack do "rN off" da TON da bomba; local com BI de pressao: pressao em 0) + margem,
// ou no maximo VALV_ESPERA_MAX_MS. Ligar de novo no meio cancela (a sequencia reassume a valvula).
#define VALV_ESPERA_MAX_MS 180000UL
#define VALV_POS_BOMBA_MS  10000UL
static unsigned long _valv_seg = 0;      // segurando a valvula desde (0 = nao)
static unsigned long _valv_bomba_off = 0; // bomba confirmada desligada em
static bool _valv_ant = false, _bomba_ant = false, _valv_on = false;
enum { BI_PRESSAO = 0, BI_TENSAO, BI_GIR_DIR, BI_GIR_ESQ, BI_SEGURANCA, BI_CANHAO };
#define PIVO_IO_MAX 8

// ---- configuracao (NVS "pivo"); sai da gravacao com o I/O PADRAO (BO01-06/BI01-06, ativo em alto):
// a TON ja' liga/desliga sozinha logo apos gravar. O NexON sobrescreve com "pivo io" se o mapa for outro.
static uint8_t  _bo[6] = {1, 2, 3, 4, 5, 6};
static uint8_t  _bi[6] = {1, 2, 3, 4, 5, 6};
// BO "pivo ligado" (26/11/2026, Pivo 11): alta enquanto a sequencia nao esta' PARADA (partindo ou girando).
// Fica FORA do mapa de 6 papeis: vem como 14o argumento OPCIONAL do "pivo cfg" (o NexON so' manda quando o
// pivo tem ponto "Pivo ligado" com BO) ou pelo comando "pivo ligado <n>". Padrao 0 = sem (config por pivo).
// Se o NexON puser outro papel na mesma BO, esta fica inerte (o papel do mapa ganha).
static uint8_t  _bo_lig = 0;
static int8_t   _apl_lig = -1;
static uint8_t  _perfil = PERFIL_PADRAO;   // 15o arg do "pivo cfg" (NVS "pf"); supremo exige BO "pivo ligado"
static uint16_t _agua_min = 0;             // 16o arg do "pivo cfg" (NVS "am", s): agua minima antes de girar; 0 = sem
static uint8_t  _inv = 0;                // bit k = BI do papel k ativa em baixo
// s: espera_pressao, confirma_giro, confirma_canhao, tol_pressao, tol_tensao, tol_lado, sem_posicao, janela_giro, ciclo_perc
#define PIVO_NTP 9
static uint32_t _tp[PIVO_NTP] = {60, 30, 5, 0, 0, 0, 30, 600, 60};   // tolerancias 0 = queda desliga na hora
static uint32_t _enc_res = 0;            // 0 = sem encoder
static bool     _enc_inv = false;
static float    _enc_zero = 0;
static bool     _cfg_ok = true;
static uint16_t _cfg_ck = 0;             // CRC16 (Modbus) dos argumentos do ultimo "pivo cfg" aplicado; 0 = desconhecido

// CRC16 Modbus (o NexON calcula igual sobre o mesmo texto e so' reenvia a config se mudou)
static uint16_t _crc16(const char* s) {
    uint16_t crc = 0xFFFF;
    for (; *s; s++) {
        crc ^= (uint8_t)*s;
        for (int i = 0; i < 8; i++) crc = (crc & 1) ? (uint16_t)((crc >> 1) ^ 0xA001) : (uint16_t)(crc >> 1);
    }
    return crc;
}

// ---- estado do glue
static Maquina* _m = nullptr;
static int8_t   _apl[6] = {-1, -1, -1, -1, -1, -1};   // ultimo valor escrito por papel de BO
static unsigned long _perc_ini = 0;
static int16_t  _perc_pm_ciclo = -1;
static bool     _perc_on = false;
static volatile bool _enc_novo = false;
static float    _enc_bruto = 0;
static bool     _pub_agora = true;
static unsigned long _ult_pub = 0;
static uint8_t  _bi_ant = 0xFF;
static bool     _ativo_nvs = false;
// Satelite LoRa mestre-puxa: frame espontaneo colide com o POLL do gateway (e com as
// entradas, que mudam no mesmo instante). O status vai so' na resposta ao POLL.
static bool     _so_poll = false;
static unsigned long _reafirma_ms = 0;   // ultima reafirmacao das saidas do pivo
static uint8_t  _bi_sem_atual = 0;       // entradas semanticas do ultimo pivo_tick()
// Satelite: mudanca de ESTADO (parado/ligando/irrigando/desligando) vai na hora (1 frame) + 1 repeticao
// em 8 s (o 1o pode colidir). Rara: nao satura o radio como os eventos de cada passo.
static int8_t   _e_pub = -1;             // ultimo estado publicado espontaneamente
static unsigned long _e_reforco_ms = 0;  // 0 = sem repeticao pendente
// percentimetro LEGADO (comando "perc" do servidor), so' com a sequencia local parada
static uint8_t  _leg_bo = 0;
static int16_t  _leg_pm = -1;            // -1 = desligado
static uint32_t _leg_ciclo_ms = 60000UL;
static uint8_t  _leg_mask = 0;
static unsigned long _leg_ini = 0;
static int8_t   _leg_saida = -1;

// ---- retomada apos reinicio por WATCHDOG (spec 6.7) ----
// A ordem (Plano) e o andamento (graus percorridos a cada 10 graus; tempo a cada 60 s no provisorio
// sem encoder) ficam na NVS. Reinicio por watchdog: refaz a partida inteira com o que falta. Outra causa
// (energia, tensao, reset manual): nao retoma ("reinicio da slave"). 3 watchdogs em 1 h: nao retoma
// mais, tudo desligado, alerta "reinicios repetidos". A janela de 1 h conta o tempo LIGADO acumulado
// na RTC (sobrevive a reinicio por software; zera em queda de energia) — nao depende de relogio.
#define PIVO_WD_MAGIC 0x50574454UL
RTC_NOINIT_ATTR static uint32_t _rtcWdMagic;
RTC_NOINIT_ATTR static uint32_t _rtcWdCount;
RTC_NOINIT_ATTR static uint32_t _rtcWdFirst;   // tempo acumulado no 1o watchdog da janela
RTC_NOINIT_ATTR static uint32_t _rtcAcc;       // tempo ligado acumulado (ms) ate' agora
static uint32_t _accBase = 0;
static bool     _retomar = false;
static unsigned long _retomar_em = 0;
static Plano    _plano_salvo;
static float    _gp_salvo = 0;                 // graus ja' percorridos gravados na NVS
static uint32_t _ms_salvo = 0;                 // tempo ja' girado gravado (provisorio, por duracao)
static unsigned long _ult_ms_salvo = 0;

// ---- fila de eventos (o Ouvinte e' chamado dentro do tick; publica no loop)
struct EvPivo { char t[12]; char x[24]; char id[ID_LEN]; char e[12]; };
static EvPivo  _evq[12];
static uint8_t _evh = 0, _evn = 0;
static void _evPush(const char* t, const char* x) {
    EvPivo& v = _evq[(_evh + _evn) % 12];
    if (_evn == 12) _evh = (_evh + 1) % 12; else _evn++;   // cheia: descarta o mais velho
    strncpy(v.t, t, sizeof(v.t) - 1); v.t[sizeof(v.t) - 1] = 0;
    strncpy(v.x, x ? x : "", sizeof(v.x) - 1); v.x[sizeof(v.x) - 1] = 0;
    strncpy(v.id, _m ? _m->plano().id : "", sizeof(v.id) - 1); v.id[sizeof(v.id) - 1] = 0;
    strncpy(v.e, _m ? estadoNome(_m->estado()) : "", sizeof(v.e) - 1); v.e[sizeof(v.e) - 1] = 0;
}

static void _salvarAtivo(bool ativo) {
    if (ativo == _ativo_nvs) return;
    _ativo_nvs = ativo;
    Preferences pr;
    if (!pr.begin("pivo", false)) return;
    pr.putBool("at", ativo);
    if (ativo && _m) {
        pr.putString("id", _m->plano().id);
        pr.putBytes("pl", &_m->plano(), sizeof(Plano));   // a ordem inteira (retomada apos watchdog)
        pr.putFloat("gp", 0); pr.putUInt("ms", 0);
        _gp_salvo = 0; _ms_salvo = 0; _ult_ms_salvo = millis();
    }
    pr.end();
}

// Andamento: graus a cada 10 (poupa a flash, spec 6.7); tempo a cada 60 s (provisorio sem encoder).
static void _salvarAndamento(unsigned long now) {
    if (!_m || _m->estado() != GIRANDO) return;
    float gp = _m->percorrido();
    bool porGraus = gp - _gp_salvo >= 10.0f;
    bool porTempo = _m->plano().parada == POR_DURACAO && now - _ult_ms_salvo >= 60000UL;
    if (!porGraus && !porTempo) return;
    Preferences pr;
    if (!pr.begin("pivo", false)) return;
    if (porGraus) { pr.putFloat("gp", gp); _gp_salvo = gp; }
    if (porTempo) { _ms_salvo = _m->tempoGirandoMs(now); pr.putUInt("ms", _ms_salvo); _ult_ms_salvo = now; }
    pr.end();
}

struct OuvinteGlue : Ouvinte {
    void aoEvento(const char* tipo, const char* det) override {
        Serial.printf("[PIVO] %s %s\n", tipo, det ? det : "");
        _evPush(tipo, det);
        _pub_agora = true;
    }
    void aoMudarEstado(Estado de, Estado para) override {
        Serial.printf("[PIVO] %s -> %s\n", estadoNome(de), estadoNome(para));
        _salvarAtivo(para != PARADO);
        _pub_agora = true;
    }
};
static OuvinteGlue _ouv;

static bool _ligValida();
#define PIVO_ESPERA_LIBERA_MS 5000UL   // BO "pivo ligado" (libera parte aerea): espera tensao/seguranca (01/12)
#define PIVO_SUP_ESPERA_SEG_MS 15000UL // supremo: seguranca (7KA1) tem de subir em ate' isto depois de liberar

static Config _montarConfig() {
    Config c;
    // Com BO "pivo ligado": ela sobe no ligar SEM conferir tensao/seguranca; a lib espera as duas ate' 5 s.
    c.espera_libera_ms = _ligValida() ? PIVO_ESPERA_LIBERA_MS : 0;
    c.perfil = _perfil;
    c.agua_min_ms = (uint32_t)_agua_min * 1000UL;
    // Supremo: prazo da seguranca + retorno do sentido = confirma_giro da config (minimo 15 s).
    if (_perfil == PERFIL_SUPREMO) {
        uint32_t cg = _tp[1] * 1000UL;
        c.espera_libera_ms = cg > PIVO_SUP_ESPERA_SEG_MS ? cg : PIVO_SUP_ESPERA_SEG_MS;
    }
    c.tem_valvula   = _bo[BO_VALVULA] != 0;
    c.tem_canhao    = _bo[BO_CANHAO] != 0;
    c.tem_pressao   = _bi[BI_PRESSAO] != 0;
    c.tem_tensao    = _bi[BI_TENSAO] != 0;
    c.tem_gir_dir   = _bi[BI_GIR_DIR] != 0;
    c.tem_gir_esq   = _bi[BI_GIR_ESQ] != 0;
    c.tem_seguranca = _bi[BI_SEGURANCA] != 0;
    c.tem_canhao_st = _bi[BI_CANHAO] != 0;
    c.espera_pressao_ms  = _tp[0] * 1000UL;
    c.confirma_giro_ms   = _tp[1] * 1000UL;
    c.confirma_canhao_ms = _tp[2] * 1000UL;
    c.tol_pressao_ms     = _tp[3] * 1000UL;
    c.tol_tensao_ms      = _tp[4] * 1000UL;
    c.tol_lado_ms        = _tp[5] * 1000UL;
    c.sem_posicao_ms     = _tp[6] * 1000UL;
    c.janela_giro_ms     = _tp[7] * 1000UL;
    return c;
}

static void _salvarCfg() {
    Preferences pr;
    if (!pr.begin("pivo", false)) return;
    pr.putBytes("bo", _bo, sizeof(_bo));
    pr.putBytes("bi", _bi, sizeof(_bi));
    pr.putUChar("inv", _inv);
    pr.putUChar("bl", _bo_lig);
    pr.putUChar("pf", _perfil);
    pr.putUShort("am", _agua_min);
    pr.putBytes("tp2", _tp, sizeof(_tp));   // "tp2": formato de 12/11 (o "tp" antigo e' ignorado)
    pr.putUInt("er", _enc_res);
    pr.putBool("ei", _enc_inv);
    pr.putFloat("ez", _enc_zero);
    pr.putBool("ok", _cfg_ok);
    pr.putUShort("ck", _cfg_ck);
    pr.end();
}

void pivo_init() {
    Preferences pr;
    char id[ID_LEN] = "";
    bool estava = false;
    bool temPlano = false;
    bool temCfg = false;   // ja' recebeu configuracao alguma vez (pivo cfg/io/tempos/enc)
    uint16_t cpSalvo = 0;  // CRC da configuracao EMBUTIDA ja' aplicada ("cp"); 0 = nenhuma
    if (pr.begin("pivo", true)) {
        temCfg = pr.isKey("tp2") || pr.isKey("ck");
        cpSalvo = pr.getUShort("cp", 0);
        if (pr.getBytesLength("pl") == sizeof(Plano)) { pr.getBytes("pl", &_plano_salvo, sizeof(Plano)); temPlano = true; }
        _gp_salvo = pr.getFloat("gp", 0);
        _ms_salvo = pr.getUInt("ms", 0);
        if (pr.getBytesLength("bo") == sizeof(_bo)) pr.getBytes("bo", _bo, sizeof(_bo));
        if (pr.getBytesLength("bi") == sizeof(_bi)) pr.getBytes("bi", _bi, sizeof(_bi));
        _inv = pr.getUChar("inv", 0);
        _bo_lig = pr.getUChar("bl", 0);
        _perfil = pr.getUChar("pf", PERFIL_PADRAO);
        _agua_min = pr.getUShort("am", 0);
        pr.getString("rbm", _rb_mac, sizeof(_rb_mac));
        _rb_liga = pr.getUChar("rbl", 0);
        _rb_desl = pr.getUChar("rbd", 0);
        _rb_pulso = pr.getUShort("rbp", 1000);
        _rb_conf = pr.getChar("rbo", -1);   // ligada por esta TON antes do reinicio? (1 = sim)
        if (pr.getBytesLength("tp2") == sizeof(_tp)) pr.getBytes("tp2", _tp, sizeof(_tp));
        _enc_res = pr.getUInt("er", 0);
        _enc_inv = pr.getBool("ei", false);
        _enc_zero = pr.getFloat("ez", 0);
        _cfg_ok = pr.getBool("ok", true);
        _cfg_ck = pr.getUShort("ck", 0);
        estava = pr.getBool("at", false);
        pr.getString("id", id, sizeof(id));
        pr.end();
    }
    for (int k = 0; k < 6; k++) { if (_bo[k] > PIVO_IO_MAX) _bo[k] = 0; if (_bi[k] > PIVO_IO_MAX) _bi[k] = 0; }
    if (_bo_lig > PIVO_IO_MAX) _bo_lig = 0;
    if (_perfil > PERFIL_SUPREMO) _perfil = PERFIL_PADRAO;
    if (_agua_min > 600) _agua_min = 0;
    static Maquina m(_montarConfig(), &_ouv);
    _m = &m;
    // Reles do pivo ja' saem desligados (RELAYS_RESTORE_ON_SW_RESET = 0): reinicio = pivo parado.
    // Contadores de watchdog na RTC: lixo depois de queda de energia -> zera.
    if (_rtcWdMagic != PIVO_WD_MAGIC) { _rtcWdMagic = PIVO_WD_MAGIC; _rtcWdCount = 0; _rtcWdFirst = 0; _rtcAcc = 0; }
    _accBase = _rtcAcc;
    esp_reset_reason_t rr = esp_reset_reason();
    bool porWatchdog = rr == ESP_RST_TASK_WDT || rr == ESP_RST_INT_WDT || rr == ESP_RST_WDT;
    if (porWatchdog) {
        if (_rtcWdCount == 0 || _accBase - _rtcWdFirst > 3600000UL) { _rtcWdCount = 1; _rtcWdFirst = _accBase; }
        else _rtcWdCount++;
    }
    if (estava) {
        _m->marcarMotivo(M_REINICIO);
        if (porWatchdog && temPlano && _rtcWdCount < 3) {
            // Retoma: a partida inteira de novo, com o que falta (spec 6.7). Espera as entradas assentarem.
            if (_plano_salvo.parada == POR_GRAUS) {
                uint32_t feito = (uint32_t)lroundf(_gp_salvo);
                _plano_salvo.graus = _plano_salvo.graus > feito + 1 ? _plano_salvo.graus - feito : 1;
            } else {
                uint32_t feito_s = _ms_salvo / 1000UL;
                _plano_salvo.duracao_s = _plano_salvo.duracao_s > feito_s + 60 ? _plano_salvo.duracao_s - feito_s : 60;
            }
            _retomar = true;
            _retomar_em = millis() + 5000UL;
            Serial.printf("[PIVO] reinicio por WATCHDOG (%lu na ultima hora): retomando a ordem %s em 5 s\n", (unsigned long)_rtcWdCount, _plano_salvo.id);
        } else if (porWatchdog && _rtcWdCount >= 3) {
            _m->marcarAlerta(A_REINICIOS);
            Serial.println("[PIVO] 3 reinicios por watchdog em 1 h: NAO retoma (reinicios repetidos)");
        }
        _evPush("parado", "reinicio_slave");
        strncpy(_evq[(_evh + _evn - 1) % 12].id, id, ID_LEN - 1);
        _ativo_nvs = true;
        _salvarAtivo(false);
    }
#ifdef PIVO_CFG_PADRAO
    // Configuracao do pivo EMBUTIDA na gravacao (29/12/2026): o gerador copia a Configuracao do pivo no
    // NexON. Necessario no LoRa binario, que nao tem mensagem de configuracao.
    // 30/12/2026: vale com a memoria vazia E sempre que a gravacao trouxer uma configuracao DIFERENTE da
    // ultima embutida aplicada (CRC em "cp") — regravar a TON com o cadastro novo ja' basta, sem Serial.
    // Mesma gravacao reiniciando nao reaplica: um "pivo cfg/io" posterior continua valendo.
    {
        const uint16_t cpNovo = _crc16(PIVO_CFG_PADRAO);
        if (!temCfg || cpSalvo != cpNovo) {
            char r[48];
            int ok = pivo_cmd(String("pivo cfg ") + PIVO_CFG_PADRAO, r, sizeof(r));
            Serial.printf("[PIVO] init: configuracao da gravacao %s: %s\n", ok == 1 ? "aplicada" : "RECUSADA", r);
            if (ok == 1) { Preferences pw; if (pw.begin("pivo", false)) { pw.putUShort("cp", cpNovo); pw.end(); } }
        }
    }
#endif
    Serial.printf("[PIVO] init: BO ligado=%u perfil=%s\n", _bo_lig, _perfil == PERFIL_SUPREMO ? "fockink_supremo" : "padrao");
    if (_rbAtiva()) Serial.printf("[PIVO] init: bomba REMOTA em %s (liga r%u, desliga r%u, pulso %u ms; 0 = mantida)%s\n",
        _rb_mac, _rb_liga, _rb_desl, _rb_pulso, _rb_conf == 1 ? " - estava ligada: desliga se o pivo nao retomar" : "");
    Serial.printf("[PIVO] init: cfg=%d BO %u/%u/%u/%u/%u/%u BI %u/%u/%u/%u/%u/%u inv=0x%02X enc=%lu%s\n",
        _cfg_ok, _bo[0], _bo[1], _bo[2], _bo[3], _bo[4], _bo[5], _bi[0], _bi[1], _bi[2], _bi[3], _bi[4], _bi[5],
        _inv, (unsigned long)_enc_res, estava ? " (estava irrigando: reinicio)" : "");
}

bool pivo_ocioso() { return !_m || _m->estado() == PARADO; }
void pivo_encoder_bruto(float bruto) { _enc_bruto = bruto; _enc_novo = true; }
void pivo_publicar_agora() { _pub_agora = true; _ult_pub = 0; }
void pivo_so_no_poll(bool so_poll) { _so_poll = so_poll; }

static bool _biPapel(uint8_t st, int papel) {
    uint8_t n = _bi[papel];
    if (!n) return false;
    bool v = (st >> (n - 1)) & 1;
    return (_inv >> papel) & 1 ? !v : v;
}

// BO "pivo ligado" vale se nao colide com uma BO do mapa
static bool _ligValida() {
    if (!_bo_lig) return false;
    for (int k = 0; k < 6; k++) if (_bo[k] == _bo_lig) return false;
    return true;
}
static void _setLig(bool on) {
    if (!_ligValida()) return;
    int8_t v = on ? 1 : 0;
    if (_apl_lig == v) return;
    _apl_lig = v;
    relay_set(_bo_lig, on);
}

static void _setBo(int papel, bool on) {
    uint8_t n = _bo[papel];
    if (!n) return;
    int8_t v = on ? 1 : 0;
    if (_apl[papel] == v) return;
    _apl[papel] = v;
    relay_set(n, on);
}

// Ciclo do percentimetro: a BO anda permil/1000 do ciclo. So' roda com o lado confirmado
// (BI girando do lado, ou o comando do lado quando nao ha BI). Troca de % vale no proximo ciclo.
static bool _percSaida(int16_t pm, bool ladoOk, unsigned long now) {
    if (pm < 0) { _perc_ini = 0; _perc_pm_ciclo = -1; return false; }
    if (!ladoOk) { _perc_ini = 0; return false; }
    if (_perfil == PERFIL_SUPREMO) {
        // Fio AM: pulso de 1 s a cada T(%), alto na direita / baixo na esquerda; comeca em alto (borda).
        if (!_perc_ini || now - _perc_ini >= periodoSupremoMs(_perc_pm_ciclo)) { _perc_ini = now ? now : 1; _perc_pm_ciclo = pm; }
        return amSupremo(_m->plano().dir, _perc_pm_ciclo, (uint32_t)(now - _perc_ini));
    }
    uint32_t ciclo = _tp[8] * 1000UL;
    if (!_perc_ini || now - _perc_ini >= ciclo) { _perc_ini = now ? now : 1; _perc_pm_ciclo = pm; }
    uint32_t on_ms = (uint32_t)(((uint64_t)ciclo * (uint32_t)_perc_pm_ciclo) / 1000ULL);
    return (now - _perc_ini) < on_ms;
}

static float _anguloDe(float bruto) {
    double r = fmod((double)bruto, (double)_enc_res);
    if (r < 0) r += _enc_res;
    float g = (float)(r * 360.0 / (double)_enc_res);
    if (_enc_inv) g = 360.0f - g;
    g += _enc_zero;
    while (g >= 360.0f) g -= 360.0f;
    while (g < 0.0f) g += 360.0f;
    return g;
}

static void _publicarStatus(pivo_publish_fn pub) {
    const Saidas& o = _m->saidas();
    const Entradas& in = _m->entradas();
    // Status (spec 7.3), compacto: o satelite LoRa aceita ate' ~73 B de conteudo (ver abaixo).
    //   o = id da ordem · i = entradas (bit0 BI1 pressao, 1 BI2 tensao, 2 BI3 dir, 3 BI4 esq, 4 BI5 seguranca, 5 BI6 canhao)
    //   et = etapa (0 parado, 1 aguardando pressao/giro, 2 girando) · p = passo da partida (1 pressao, 2 giro)
    //   an = angulo BRUTO do encoder (null = sem leitura) · gp = graus percorridos · al = graus da parada
    //   pm = percentimetro em permil (-1 = desligado) · mo = motivo da ultima parada · at = alertas
    //   (bit0 erro de posicao, 1 falha no canhao, 2 reinicios repetidos) · bo = saidas (bit0 bomba .. 5 canhao, 6 girando)
    uint8_t bi = (in.pressao ? 1 : 0) | (in.tensao ? 2 : 0) | (in.gir_dir ? 4 : 0) | (in.gir_esq ? 8 : 0) | (in.seguranca ? 16 : 0) | (in.canhao ? 32 : 0);
    uint8_t bo = (o.bomba ? 1 : 0) | (_valv_on ? 2 : 0) | (o.dir ? 4 : 0) | (o.esq ? 8 : 0) | (_perc_on ? 16 : 0) | (o.canhao ? 32 : 0);
    if (_m->girando(millis())) bo |= 64;
    char an[8] = "";                       // vazio = sem leitura do encoder
    if (_m->temPosicao()) snprintf(an, sizeof(an), "%ld", (long)lroundf(_m->angulo()));
    const Plano& p = _m->plano();
    // POSICIONAL numa string so' (12/11, bancada): o envelope LoRa do satelite gasta ~127 B
    // (to/from/type/cmd_id/subtopic/ttl) e sobram ~73 B de payload no MTU 200. O JSON com
    // chaves (108 B) era DESCARTADO no satelite ("envelope montagem falhou") e o NexON so'
    // via o pivo pela consulta de reserva. Pior caso deste formato: ~58 B.
    //   s = "et,p,i,bo,an,gp,al,pm,mo,at,d,a,o"   (o backend aceita os dois formatos)
    char payload[96];
    snprintf(payload, sizeof(payload), "{\"s\":\"%d,%d,%u,%u,%s,%ld,%lu,%d,%u,%u,%c,%d,%s\"}",
        (int)_m->estado(), (int)_m->passo(), bi, bo, an, (long)lroundf(_m->percorrido()),
        (unsigned long)_m->alvo(), (int)o.perc_pm, (unsigned)_m->motivo(), (unsigned)(_m->alertas() | (_rb_alerta ? A_BOMBA_REMOTA : 0)),
        p.dir, p.com_agua ? 1 : 0, _m->estado() == PARADO ? "" : p.id);
    if (pub) pub("pivo", payload);
}

void pivo_publicar(pivo_publish_fn publish) {
    if (!_m || !publish) return;
    _pub_agora = false;
    _ult_pub = millis() ? millis() : 1;
    _publicarStatus(publish);
    _e_pub = (int8_t)_m->estado();   // o POLL ja' levou este estado
}

// Controle do pivo: entradas -> maquina -> saidas. Sem radio/MQTT: e' chamado logo apos o
// inputs_scan() (a BO bate no mesmo ciclo em que a BI mudou) e de novo no pivo_loop().
static void _rbGravarConf(int8_t v) {
    if (_rb_conf == v) return;
    _rb_conf = v;
    Preferences pr;
    if (pr.begin("pivo", false)) { pr.putChar("rbo", v); pr.end(); }
}

// Confirmacao da outra TON (chamada pelo firmware ao receber um "ack" LoRa enderecado a mim).
// ok/duplicate = o pulso foi dado (repeticao com o mesmo cmd_id devolve o resultado do original).
void pivo_lora_ack(const char* cmd_id, const char* status) {
    size_t nb = strlen(_rb_id);
    if (_rb_quer < 0 || !cmd_id || strncmp(cmd_id, _rb_id, nb) || cmd_id[nb] != '-') return;
    bool ok = status && (!strcmp(status, "ok") || !strcmp(status, "duplicate"));
    Serial.printf("[PIVO] bomba remota: %s confirmado pela %s (%s)\n", _rb_quer ? "LIGAR" : "DESLIGAR", _rb_mac, status ? status : "?");
    if (!ok) return;   // erro na outra TON: segue repetindo (e em alerta)
    _rbGravarConf(_rb_quer);
    if (_rb_quer == 1) _rb_renova_ms = millis() ? millis() : 1;
    _rb_quer = -1;
    _rb_alerta = false;
    pivo_publicar_agora();
}

// Estado que a sequencia quer na bomba -> comando para a TON da bomba, so' na MUDANCA. Repete a
// cada 4 s ate' o ack, depois a cada 15 s; sem ack em 20 s -> alerta (nao desliga o pivo). Pulso de
// selo repetido (ligar com a bomba ligada / desligar desligada) nao muda nada no painel.
static void _rbTick(bool quer, unsigned long now) {
    if (!_rbAtiva()) { _rb_quer = -1; _rb_alerta = false; return; }
    int8_t q = quer ? 1 : 0;
    // Ja' esta' assim. Estado desconhecido (-1) e parado: NAO manda desligar — a bomba e' do
    // bombeamento e pode estar com o outro pivo (Pivo 3); so' desliga o que esta TON ligou.
    const bool mant = _rb_pulso == 0;
    if (mant && _rb_quer < 0 && _rb_conf == 1 && q == 1) {
        // Mantida e ligada (confirmado): renova a vida da BO na outra TON. Sem ack (a proxima vem
        // em 30 s e a vida e' 90 s: perde 2 seguidas antes de cair).
        if (_rb_renova_ms && now - _rb_renova_ms < RB_RENOVA_MS) return;
        _rb_renova_ms = now ? now : 1;
        char rc[24], rid[16];
        snprintf(rc, sizeof(rc), "r%u on %u", (unsigned)_rb_liga, (unsigned)RB_VIDA_S);
        snprintf(rid, sizeof(rid), "pv%06lx", (unsigned long)(esp_random() & 0xFFFFFF));
        bool foi = pivo_lora_cmd && pivo_lora_cmd(_rb_mac, rid, rc);
        Serial.printf("[PIVO] bomba remota: renova -> %s \"%s\"%s\n", _rb_mac, rc, foi ? "" : " (sem LoRa nesta TON)");
        return;
    }
    if (_rb_quer < 0 && (_rb_conf == q || (_rb_conf < 0 && !q))) return;
    if (_rb_quer != q) {                                   // pedido novo (ou mudou no meio do envio)
        _rb_quer = q;
        snprintf(_rb_id, sizeof(_rb_id), "pb%06lx", (unsigned long)(esp_random() & 0xFFFFFF));
        _rb_ini_ms = now ? now : 1;
        _rb_env_ms = 0;
        _rb_tent = 0;
    }
    unsigned long passo = _rb_tent < 5 ? 4000UL : 15000UL;
    if (_rb_env_ms && now - _rb_env_ms < passo) {
        if (!_rb_alerta && now - _rb_ini_ms >= 20000UL) {
            _rb_alerta = true;
            Serial.printf("[PIVO] ALERTA: bomba remota (%s) sem confirmacao ha' 20 s - seguindo tentando\n", _rb_mac);
            pivo_publicar_agora();
        }
        return;
    }
    char c[24];
    if (mant) snprintf(c, sizeof(c), q ? "r%u on %u" : "r%u off", (unsigned)_rb_liga, (unsigned)RB_VIDA_S);
    else snprintf(c, sizeof(c), "r%u pulse %u", (unsigned)(q ? _rb_liga : _rb_desl), (unsigned)_rb_pulso);
    if (_rb_tent < 255) _rb_tent++;
    char idt[16];
    snprintf(idt, sizeof(idt), "%s-%u", _rb_id, (unsigned)_rb_tent);
    bool foi = pivo_lora_cmd && pivo_lora_cmd(_rb_mac, idt, c);
    _rb_env_ms = now ? now : 1;
    Serial.printf("[PIVO] bomba remota: %s -> %s \"%s\" id=%s%s\n", q ? "LIGAR" : "DESLIGAR", _rb_mac, c, idt,
                  foi ? "" : " (sem LoRa nesta TON)");
}

void pivo_tick() {
    if (!_m) return;
    unsigned long now = millis();
    _rtcAcc = _accBase + (uint32_t)now;              // tempo ligado acumulado (janela dos watchdogs)
    if (_retomar && (long)(now - _retomar_em) >= 0) {
        _retomar = false;
        char mot[40];
        if (_m->ligar(_plano_salvo, now, mot, sizeof(mot))) Serial.println("[PIVO] ordem retomada apos watchdog");
        else { _m->marcarMotivo(M_REINICIO); Serial.printf("[PIVO] retomada recusada (%s)\n", mot); }
    }
    uint8_t st = inputs_get_state();
    Entradas in;
    in.pressao     = _biPapel(st, BI_PRESSAO);
    in.tensao      = _biPapel(st, BI_TENSAO);
    in.gir_dir     = _biPapel(st, BI_GIR_DIR);
    in.gir_esq     = _biPapel(st, BI_GIR_ESQ);
    in.seguranca   = _biPapel(st, BI_SEGURANCA);   // 1 = ok (spec); 0 ou sem sinal = atuou
    in.canhao      = _biPapel(st, BI_CANHAO);

    if (_enc_novo) {
        _enc_novo = false;
        if (_enc_res) _m->posicao(_anguloDe(_enc_bruto), now);
    }
    _m->tick(now, in);
    _salvarAndamento(now);

    // Expansor de reles sem controle (I2C): o rele pode estar preso em qualquer estado. Pivo
    // ligado -> desliga com falha; parado -> recusa ligar (pivo_cmd). Nao da' para confiar na saida.
    if (relays_io_fault()) {
        if (_m->estado() != PARADO) {
            _m->desligar(M_FALHA_RELES, now);
            Serial.println("[PIVO] FALHA: reles sem controle (I2C) - desligando o pivo");
        }
        // Sem controle por 10 s: o rele pode estar PRESO LIGADO (canhao/sentido) e o desligar nao
        // chega nele. Reinicia a TON: no boot do firmware de pivo todos os reles voltam em OFF
        // (RELAYS_RESTORE_ON_SW_RESET=0) e o I2C e' reinicializado do zero. Reinicio por software
        // nao retoma a ordem (so' watchdog retoma) -> motivo "reinicio" no status.
        if (relays_io_fault_ms() > 10000UL) {
            Serial.println("[PIVO] reles sem controle ha' 10 s - reiniciando a TON (reles voltam em OFF)");
            Serial.flush();
            if (bb_marcar_reinicio) bb_marcar_reinicio("reles");   // motivo no heartbeat apos o boot
            esp_restart();
        }
    }
    // Pivo em operacao: reafirma TODAS as saidas a cada 1 s (nao confia no cache: escrita perdida
    // ou rele mexido por fora volta ao estado que a sequencia quer em ate' 1 s).
    // PARADO: as saidas vao para OFF UMA vez (ao parar / no boot) e ficam livres para comando
    // manual (rN on pela serial, aba Comando do NexON) — bancada 12/11: o "r1 on" voltava a OFF
    // em menos de 1 s. So' o intertravamento direita/esquerda continua valendo.
    // Ao PARAR (e no boot) reafirma o OFF por mais 5 s: e' justamente quando a bomba abre que o
    // pico no I2C perde escritas (incidente 11/11, direita+esquerda presas).
    static uint8_t _e_ant = 0xFF;
    static unsigned long _parou_ms = 0;
    if (_m->estado() == PARADO && _e_ant != PARADO) _parou_ms = now ? now : 1;
    // Saiu de PARADO (ligar): a sequencia assume TODAS as saidas na hora (rele ligado a mao cai ja').
    if (_m->estado() != PARADO && _e_ant == PARADO) { for (int k = 0; k < 6; k++) _apl[k] = -1; _apl_lig = -1; }
    _e_ant = (uint8_t)_m->estado();
    bool reafirmar = _m->estado() != PARADO || (now - _parou_ms) < 5000UL;
    if (reafirmar) {
        if (now - _reafirma_ms >= 1000UL) {
            _reafirma_ms = now ? now : 1;
            for (int k = 0; k < 6; k++) _apl[k] = -1;
            _apl_lig = -1;
        }
    } else if (_bo[BO_DIR] && _bo[BO_ESQ] && relay_get(_bo[BO_DIR]) && relay_get(_bo[BO_ESQ])) {
        relay_set(_bo[BO_DIR], false); relay_set(_bo[BO_ESQ], false);
        _apl[BO_DIR] = 0; _apl[BO_ESQ] = 0;
        Serial.println("[PIVO] direita e esquerda ligadas juntas por comando manual - as duas em OFF");
    }
    // Saidas (mantidas) + ciclo do percentimetro. Ordem: DESLIGA antes de ligar, e os dois
    // sentidos nunca em alto juntos (intertravamento por software alem da lib).
    const Saidas& o = _m->saidas();
    bool qDir = o.dir, qEsq = o.esq;
    if (qDir && qEsq) { qDir = false; qEsq = false; Serial.println("[PIVO] BUG: dir e esq pedidos juntos - os dois em OFF"); }
    // Valvula depois da bomba (ver VALV_ESPERA_MAX_MS)
    bool qValv = o.valvula;
    if (o.valvula || o.bomba) _valv_seg = 0;
    else if (_valv_ant && _bomba_ant && _bo[BO_VALVULA]) {
        _valv_seg = now ? now : 1; _valv_bomba_off = 0;
        Serial.println("[PIVO] parada: valvula segue aberta ate' a bomba desligar (max 3 min)");
    }
    if (_valv_seg) {
        bool parou = _rbAtiva() ? (_rb_conf == 0) : (_bi[BI_PRESSAO] ? !in.pressao : false);
        if (parou && !_valv_bomba_off) _valv_bomba_off = now ? now : 1;
        bool fim = (_valv_bomba_off && now - _valv_bomba_off >= VALV_POS_BOMBA_MS) || now - _valv_seg >= VALV_ESPERA_MAX_MS;
        if (fim) {
            Serial.printf("[PIVO] valvula fechada %s\n", _valv_bomba_off ? "(bomba confirmou que desligou)" : "(3 min sem confirmacao da bomba)");
            _valv_seg = 0;
        } else qValv = true;
    }
    _valv_ant = o.valvula; _bomba_ant = o.bomba; _valv_on = qValv;
    if (!qDir) _setBo(BO_DIR, false);
    if (!qEsq) _setBo(BO_ESQ, false);
    if (!o.bomba) _setBo(BO_BOMBA, false);
    if (!qValv) _setBo(BO_VALVULA, false);
    if (!o.canhao) _setBo(BO_CANHAO, false);
    // BO "pivo ligado": padrao = alta da partida ate' parar; supremo = so' com a parte aerea liberada (K5 + sentido)
    const bool qLig = _perfil == PERFIL_SUPREMO ? o.libera : _m->estado() != PARADO;
    if (!qLig) _setLig(false);
    if (qDir) _setBo(BO_DIR, true);   // o oposto ja' foi para OFF acima (e e' reafirmado a cada 1 s)
    if (qEsq) _setBo(BO_ESQ, true);
    if (o.bomba) _setBo(BO_BOMBA, true);
    if (qValv) _setBo(BO_VALVULA, true);
    if (o.canhao) _setBo(BO_CANHAO, true);
    if (qLig) _setLig(true);
    // Bomba remota: a mesma decisao da sequencia (o.bomba). Esperando a retomada por watchdog,
    // nao desliga (a partida vai pedir a bomba de novo em 5 s; desligar e religar = golpe).
    if (!_retomar) _rbTick(o.bomba, now);
    bool ladoOk = (o.dir && (!_bi[BI_GIR_DIR] || in.gir_dir)) || (o.esq && (!_bi[BI_GIR_ESQ] || in.gir_esq));
    if (_m->estado() == PARADO && _leg_pm >= 0 && _leg_bo) {
        // Percentimetro legado (servidor): ciclo na BO pedida, so' com DIN de girando em 1.
        bool gir = !_leg_mask || (st & _leg_mask);
        bool on = false;
        if (!gir) _leg_ini = 0;
        else {
            if (!_leg_ini || now - _leg_ini >= _leg_ciclo_ms) _leg_ini = now ? now : 1;
            on = (now - _leg_ini) < (uint32_t)(((uint64_t)_leg_ciclo_ms * (uint32_t)_leg_pm) / 1000ULL);
        }
        if (_leg_saida != (on ? 1 : 0)) { _leg_saida = on ? 1 : 0; relay_set(_leg_bo, on); }
        _perc_on = on;
        for (int k = 0; k < 6; k++) if (_bo[k] == _leg_bo) _apl[k] = -1;   // a sequencia local reescreve ao assumir
    } else {
        if (_leg_pm >= 0 && _m->estado() != PARADO) { _leg_pm = -1; _leg_saida = -1; }   // sequencia local assumiu
        _perc_on = _percSaida(o.perc_pm, ladoOk, now);
        _setBo(BO_PERC, _perc_on);
    }
    _bi_sem_atual = (in.pressao ? 1 : 0) | (in.tensao ? 2 : 0) | (in.gir_dir ? 4 : 0) | (in.gir_esq ? 8 : 0) | (in.seguranca ? 16 : 0) | (in.canhao ? 32 : 0);
}

void pivo_loop(pivo_publish_fn publish) {
    if (!_m) return;
    pivo_tick();
    // Posicao do encoder pelo RS485 a cada 5 s, SEMPRE (ligado ou parado: o pivo pode ser girado
    // a mao numa manutencao). Independe do rodizio dos outros devices do RS485. (decisao 12/11)
    {
        static unsigned long _enc_ms = 0;
        unsigned long t = millis();
        if (pivo_encoder_amostrar && (!_enc_ms || t - _enc_ms >= 5000UL)) {
            _enc_ms = t ? t : 1;
            if (pivo_encoder_amostrar()) pivo_tick();   // posicao nova ja' na sequencia
        }
    }
    unsigned long now = millis();

    // Publicacao: eventos na hora; status na mudanca (min 1 s) e a cada 30 s ligado / 60 s parado
    if (_bi_sem_atual != _bi_ant) { _bi_ant = _bi_sem_atual; _pub_agora = true; }
    // Satelite LoRa: eventos NAO vao pelo radio (cada frame trava o loop ~0,5-0,8 s esperando o
    // radio e ocupa o canal dos comandos). Estado/passo/falha vao no status do POLL e no ack do
    // "pivo status". Descarta a fila.
    if (_so_poll) _evn = 0;
    while (_evn && publish) {
        EvPivo& v = _evq[_evh];
        char ev[128];
        snprintf(ev, sizeof(ev), "{\"t\":\"%s\",\"x\":\"%s\",\"e\":\"%s\",\"id\":\"%s\"}", v.t, v.x, v.e, v.id);
        publish("pivo/evento", ev);
        _evh = (_evh + 1) % 12; _evn--;
    }
    unsigned long periodo = _m->estado() == PARADO ? 60000UL : 30000UL;
    if (_so_poll) {
        // satelite mestre-puxa: status no POLL; so' a MUDANCA DE ESTADO sai na hora
        int8_t e = (int8_t)_m->estado();
        if (_e_pub < 0) _e_pub = e;                        // boot: o 1o POLL leva o estado
        if (e != _e_pub && publish) {
            _e_pub = e;
            _publicarStatus(publish);
            _e_reforco_ms = now + 8000UL; if (!_e_reforco_ms) _e_reforco_ms = 1;
        } else if (_e_reforco_ms && (long)(now - _e_reforco_ms) >= 0 && publish) {
            _e_reforco_ms = 0;
            _publicarStatus(publish);
        }
        return;
    }
    if ((_pub_agora && now - _ult_pub >= 1000UL) || !_ult_pub || now - _ult_pub >= periodo) {
        _pub_agora = false;
        _ult_pub = now ? now : 1;
        _publicarStatus(publish);
    }
}

// ---------------------------------------------------------------- comandos

static int _ok(char* msg, size_t sz, const char* m) { snprintf(msg, sz, "%s", m); return 1; }
static int _erro(char* msg, size_t sz, const char* m) { snprintf(msg, sz, "%s", m); return 0; }

// Trechos sem canhao "<de> <ate> [<de> <ate> ...]" (depois do "f"), ate' MAX_FAIXAS pares 0..359.
// Devolve quantos (0 = "f" sozinho, limpa) ou -1 se invalido.
static int _lerFaixas(char*& sv, uint16_t* de, uint16_t* ate) {
    int n = 0;
    for (;;) {
        const char* a = strtok_r(nullptr, " ", &sv);
        if (!a) return n;
        const char* b = strtok_r(nullptr, " ", &sv);
        if (!b || n >= MAX_FAIXAS) return -1;
        char *ea, *eb;
        long va = strtol(a, &ea, 10), vb = strtol(b, &eb, 10);
        if (*ea || *eb || va < 0 || va > 359 || vb < 0 || vb > 359) return -1;
        de[n] = (uint16_t)va; ate[n] = (uint16_t)vb; n++;
    }
}

static int _cmdLigar(char* args, char* msg, size_t sz) {
    if (!_cfg_ok) return _erro(msg, sz, "pivo_sem_config");
    if (relays_io_fault()) return _erro(msg, sz, "pivo_falha_reles");
    Plano p;
    char* sv = nullptr;
    char* tok = strtok_r(args, " ", &sv);
    if (!tok) return _erro(msg, sz, "pivo_ligar_invalido");
    strncpy(p.id, tok, ID_LEN - 1);
    const char* d = strtok_r(nullptr, " ", &sv);
    const char* ag = strtok_r(nullptr, " ", &sv);
    const char* pm = strtok_r(nullptr, " ", &sv);
    const char* cn = strtok_r(nullptr, " ", &sv);
    const char* pt = strtok_r(nullptr, " ", &sv);
    const char* pv = strtok_r(nullptr, " ", &sv);
    if (!d || !ag || !pm || !cn || !pt || !pv) return _erro(msg, sz, "pivo_ligar_invalido");
    p.dir = (d[0] == 'e') ? 'E' : (d[0] == 'd') ? 'D' : '?';
    p.com_agua = atoi(ag) != 0;
    p.pm = (int16_t)atoi(pm);
    p.canhao = atoi(cn) != 0;
    if (pt[0] == 'g') { p.parada = POR_GRAUS; p.graus = (uint32_t)strtoul(pv, nullptr, 10); }
    else if (pt[0] == 't') { p.parada = POR_DURACAO; p.duracao_s = (uint32_t)strtoul(pv, nullptr, 10); }
    else return _erro(msg, sz, "pivo_parada_invalida");
    const char* f = strtok_r(nullptr, " ", &sv);
    if (f && f[0] == 'f') {
        int n = _lerFaixas(sv, p.faixa_de, p.faixa_ate);
        if (n < 0) return _erro(msg, sz, "pivo_faixa_invalida");
        p.n_faixas = (uint8_t)n;
    }
    // I/O minimo para o plano. Com agua: bomba propria, bomba remota (JSON) ou so' a valvula — 30/12/2026,
    // LoRa binario: a bomba fica em OUTRA TON e quem a liga e' o NexON (pela TM) antes da ordem; esta TON
    // abre a valvula e espera a pressao normalmente.
    if ((p.dir == 'D' && !_bo[BO_DIR]) || (p.dir == 'E' && !_bo[BO_ESQ]) || !_bo[BO_PERC] ||
        (p.com_agua && !_bo[BO_BOMBA] && !_bo[BO_VALVULA] && !_rbAtiva()))
        return _erro(msg, sz, "pivo_io_incompleto");
    if (_perfil == PERFIL_SUPREMO && !_ligValida()) return _erro(msg, sz, "pivo_io_incompleto");   // supremo sem K5
    if ((p.parada == POR_GRAUS || p.temFaixa()) && !_enc_res) return _erro(msg, sz, "pivo_sem_encoder");
    char mot[40];
    if (!_m->ligar(p, millis(), mot, sizeof(mot))) { snprintf(msg, sz, "pivo_%s", mot); return 0; }
    return _ok(msg, sz, "pivo_ligando");
}

// "perc ..." do firmware anterior (sequencia no servidor). -1 = nao e' perc.
static int _cmdPercLegado(const String& cmd, char* msg, size_t sz) {
    if (!cmd.startsWith("perc")) return -1;
    if (_m && _m->estado() != PARADO) return _erro(msg, sz, "perc_pivo_local_ligado");
    if (cmd.indexOf("off") >= 0) {
        if (_leg_bo) relay_set(_leg_bo, false);
        _leg_pm = -1; _leg_ini = 0; _leg_saida = -1; _perc_on = false;
        for (int k = 0; k < 6; k++) if (_bo[k] == _leg_bo) _apl[k] = -1;
        return _ok(msg, sz, "perc_off");
    }
    int bo = 0, pm = -1, cy = 60, mk = 0;
    if (sscanf(cmd.c_str(), "perc %d %d %d %d", &bo, &pm, &cy, &mk) < 2 || bo < 1 || bo > PIVO_IO_MAX || pm < 0 || pm > 1000 || cy < 5 || cy > 600 || mk < 0 || mk > 255)
        return _erro(msg, sz, "perc_invalido");
    if (_leg_bo && _leg_bo != bo) relay_set(_leg_bo, false);
    bool emCiclo = _leg_pm >= 0 && _leg_bo == bo && _leg_ini;
    _leg_bo = (uint8_t)bo; _leg_ciclo_ms = (uint32_t)cy * 1000UL; _leg_mask = (uint8_t)mk; _leg_pm = (int16_t)pm;
    if (!emCiclo) { _leg_ini = 0; _leg_saida = -1; }
    Serial.printf("[PIVO] perc legado: BO%d %d.%d%% ciclo %ds mascara 0x%02X\n", bo, pm / 10, pm % 10, cy, mk);
    snprintf(msg, sz, "perc_%d_%d", bo, pm);
    return 1;
}

int pivo_cmd(const String& cmd, char* msg, size_t sz) {
    { int r = _cmdPercLegado(cmd, msg, sz); if (r >= 0) return r; }
    if (!cmd.startsWith("pivo ") && cmd != "pivo") return -1;
    if (!_m) return _erro(msg, sz, "pivo_nao_iniciado");
    char buf[200];
    String a = cmd.substring(4); a.trim();
    strncpy(buf, a.c_str(), sizeof(buf) - 1); buf[sizeof(buf) - 1] = 0;
    char* sv = nullptr;
    char* verbo = strtok_r(buf, " ", &sv);
    char* resto = sv;
    if (!verbo) return _erro(msg, sz, "pivo_cmd_vazio");

    if (!strcmp(verbo, "ligar")) return _cmdLigar(resto ? resto : (char*)"", msg, sz);

    if (!strcmp(verbo, "desligar")) {
        // Parar = desligar: SEMPRE desliga (spec 2.3/6.6), tudo LOW de uma vez.
        Estado e = _m->estado();
        // Valvula com a bomba ligada (ou ja' esperando a bomba): fica para o pivo_tick fechar depois da bomba.
        const bool segura = _bo[BO_VALVULA] && (_valv_seg || (_valv_ant && _bomba_ant));
        _m->desligar(M_COMANDO, millis());
        // Alem da sequencia: BOs do pivo ligadas por fora (rN on, percentimetro legado) tambem caem.
        for (int k = 0; k < 6; k++) if (_bo[k] && !(segura && k == BO_VALVULA)) { relay_set(_bo[k], false); _apl[k] = 0; }
        if (_ligValida()) { relay_set(_bo_lig, false); _apl_lig = 0; }
        if (_leg_bo) relay_set(_leg_bo, false);
        _leg_pm = -1; _leg_ini = 0; _leg_saida = -1; _perc_on = false;
        pivo_publicar_agora();
        return _ok(msg, sz, e == PARADO ? "pivo_ja_parado" : "pivo_parada_executada");
    }
    if (!strcmp(verbo, "perc")) {
        char mot[32];
        int pm = resto ? atoi(resto) : -1;
        if (!_m->ajustarPercentimetro((int16_t)pm, mot, sizeof(mot))) { snprintf(msg, sz, "pivo_%s", mot); return 0; }
        snprintf(msg, sz, "pivo_perc_%d", pm);
        return 1;
    }
    if (!strcmp(verbo, "canhao")) {
        // "pivo canhao <0|1> [f <de> <ate> ...]" — ajuste em operacao (spec 2.2/6.5).
        // Sem "f": os trechos sem canhao seguem os da ordem; "f" sozinho limpa.
        char mot[32];
        char buf[96];
        snprintf(buf, sizeof(buf), "%s", resto ? resto : "");
        char* sv = nullptr;
        const char* on_s = strtok_r(buf, " ", &sv);
        if (!on_s || (strcmp(on_s, "0") && strcmp(on_s, "1"))) return _erro(msg, sz, "pivo_canhao_invalido");
        int on = on_s[0] == '1';
        int nf = -1;
        uint16_t fde[MAX_FAIXAS], fate[MAX_FAIXAS];
        const char* f = strtok_r(nullptr, " ", &sv);
        if (f) {
            if (strcmp(f, "f")) return _erro(msg, sz, "pivo_canhao_invalido");
            nf = _lerFaixas(sv, fde, fate);
            if (nf < 0) return _erro(msg, sz, "pivo_faixa_invalida");
        }
        if (!_m->ajustarCanhao(on != 0, nf, fde, fate, millis(), mot, sizeof(mot))) {
            snprintf(msg, sz, "pivo_canhao_%s", mot); return 0;
        }
        _apl[BO_CANHAO] = -1;   // reescreve a BO06
        return _ok(msg, sz, on ? "pivo_canhao_on" : "pivo_canhao_off");
    }
    if (!strcmp(verbo, "status")) {
        // Estado no proprio ack (chega mesmo no satelite LoRa, onde o status so' sai no POLL):
        // "pivo_st <etapa> <passo> <permil> <motivo> a<alertas> ..." — etapa 0 parado, 1 aguardando pressao/giro, 2 girando.
        pivo_publicar_agora();
        const char* f = motivoNome(_m->motivo());
        // + diagnostico: r<estado dos reles no driver, hex: bit n = Rn> i<recuperacoes do I2C dos reles> x<1 = reles sem controle> o<saidas pedidas: bit0 bomba..5 canhao> b<1 = bomba remota configurada>
        const Saidas& so = _m->saidas();
        uint8_t ob = (so.bomba ? 1 : 0) | (so.valvula ? 2 : 0) | (so.dir ? 4 : 0) | (so.esq ? 8 : 0) | (_perc_on ? 16 : 0) | (so.canhao ? 32 : 0);
        snprintf(msg, sz, "pivo_st %d %d %d %s a%u k%04X r%02X i%lu x%d o%02X b%d", (int)_m->estado(), (int)_m->passo(), (int)so.perc_pm, f,
                 (unsigned)(_m->alertas() | (_rb_alerta ? A_BOMBA_REMOTA : 0)), (unsigned)_cfg_ck, (unsigned)relays_get_state(), (unsigned long)diag_i2c_resets, relays_io_fault() ? 1 : 0, (unsigned)ob, _rbAtiva() ? 1 : 0);
        return 1;
    }
    if (!strcmp(verbo, "bomba")) {
        // "pivo bomba <MAC> <bo_liga> <bo_desliga> <pulso_ms>" | "pivo bomba 0" (bomba local/sem)
        char* sv2 = nullptr;
        const char* mac = strtok_r(resto ? resto : (char*)"", " ", &sv2);
        if (!mac) return _erro(msg, sz, "pivo_bomba_invalido");
        char nm[18] = "";
        uint8_t l = 0, d = 0; uint16_t pm = 1000;
        if (strcmp(mac, "0")) {
            const char* ls = strtok_r(nullptr, " ", &sv2);
            const char* ds = strtok_r(nullptr, " ", &sv2);
            const char* ps = strtok_r(nullptr, " ", &sv2);
            int li = ls ? atoi(ls) : 0, di = ds ? atoi(ds) : 0, pi = ps ? atoi(ps) : 1000;
            // pulso 0 = bomba MANTIDA: bo_desliga opcional (0)
            bool okp = pi == 0 ? (di >= 0 && di <= 16) : (di >= 1 && di <= 16 && pi >= 100 && pi <= 10000);
            if (strlen(mac) != 17 || li < 1 || li > 16 || !okp || li == di)
                return _erro(msg, sz, "pivo_bomba_invalido");
            snprintf(nm, sizeof(nm), "%s", mac);
            for (char* q = nm; *q; q++) *q = toupper((unsigned char)*q);
            l = (uint8_t)li; d = (uint8_t)di; pm = (uint16_t)pi;
        }
        bool mudou = strcmp(nm, _rb_mac) || l != _rb_liga || d != _rb_desl || pm != _rb_pulso;
        if (mudou) {
            if (_m->estado() != PARADO) return _erro(msg, sz, "pivo_ligado");
            snprintf(_rb_mac, sizeof(_rb_mac), "%s", nm);
            _rb_liga = l; _rb_desl = d; _rb_pulso = pm;
            _rb_quer = -1; _rb_alerta = false; _rb_conf = -1;
            Preferences pr;
            if (pr.begin("pivo", false)) {
                pr.putString("rbm", _rb_mac); pr.putUChar("rbl", l); pr.putUChar("rbd", d); pr.putUShort("rbp", pm); pr.putChar("rbo", -1);
                pr.end();
            }
        }
        if (!_rb_mac[0]) return _ok(msg, sz, "pivo_bomba_ok local");
        snprintf(msg, sz, "pivo_bomba_ok %s %u %u %u", _rb_mac, _rb_liga, _rb_desl, _rb_pulso);
        return 1;
    }
    if (!strcmp(verbo, "encler")) {
        // Calibracao do angulo (NEXON-103): 5 leituras Modbus SEGUIDAS do encoder, so' com o pivo parado
        // (a leitura bloqueia o loop). Tudo no proprio ack, que chega ate' pelo LoRa:
        //   "pivo_el <v1> <v2> <v3> <v4> <v5>"  as 5 leituras boas (contagem crua)
        //   "pivo_el_erro <n>"                  falhou depois de n leituras boas (erro ou timeout)
        // Quem decide se vale (iguais ou +-1) e' o NexON. Devolve 1 nos dois casos: a TON respondeu.
        if (_m->estado() != PARADO) return _erro(msg, sz, "pivo_ligado");
        if (!pivo_encoder_amostrar) return _erro(msg, sz, "pivo_sem_encoder");
        size_t n = (size_t)snprintf(msg, sz, "pivo_el");
        for (int k = 0; k < 5; k++) {
            if (k) delay(60);
            _enc_novo = false;
            if (!pivo_encoder_amostrar() || !_enc_novo) { snprintf(msg, sz, "pivo_el_erro %d", k); return 1; }
            if (n < sz) n += (size_t)snprintf(msg + n, sz - n, " %lu", (unsigned long)lroundf(_enc_bruto));
        }
        return 1;
    }
    if (!strcmp(verbo, "mostrar")) {   // imprime a configuracao na Serial
        Serial.printf("[PIVO] BO ligado=%u%s perfil=%s\n", _bo_lig, _bo_lig && !_ligValida() ? " (inerte: BO usada no mapa)" : "", _perfil == PERFIL_SUPREMO ? "fockink_supremo" : "padrao");
        Serial.printf("[PIVO] cfg=%d BO %u %u %u %u %u %u | BI %u %u %u %u %u %u inv=0x%02X | tempos %lu %lu %lu %lu %lu %lu %lu %lu %lu | enc %lu inv=%d zero=%.1f\n",
            _cfg_ok, _bo[0], _bo[1], _bo[2], _bo[3], _bo[4], _bo[5], _bi[0], _bi[1], _bi[2], _bi[3], _bi[4], _bi[5], _inv,
            (unsigned long)_tp[0], (unsigned long)_tp[1], (unsigned long)_tp[2], (unsigned long)_tp[3], (unsigned long)_tp[4],
            (unsigned long)_tp[5], (unsigned long)_tp[6], (unsigned long)_tp[7], (unsigned long)_tp[8],
            (unsigned long)_enc_res, _enc_inv, _enc_zero);
        return _ok(msg, sz, "pivo_cfg_printed");
    }

    // Configuracao: so' com o pivo parado (trocar I/O com saida ligada deixaria rele preso).
    bool cfgCmd = !strcmp(verbo, "cfg") || !strcmp(verbo, "ligado") || !strcmp(verbo, "io") || !strcmp(verbo, "tempos") || !strcmp(verbo, "enc");
    if (cfgCmd && _m->estado() != PARADO) return _erro(msg, sz, "pivo_ligado");

    if (!strcmp(verbo, "ligado")) {   // "pivo ligado <bo>" (0 = sem saida de pivo ligado)
        int n = resto ? atoi(resto) : -1;
        if (!resto || n < 0 || n > PIVO_IO_MAX) return _erro(msg, sz, "pivo_ligado_invalido");
        if (_ligValida()) relay_set(_bo_lig, false);
        _bo_lig = (uint8_t)n; _apl_lig = -1;
        _salvarCfg();
        _m->configurar(_montarConfig());
        snprintf(msg, sz, "pivo_ligado_bo %d%s", n, n && !_ligValida() ? " inerte" : "");
        return 1;
    }
    if (!strcmp(verbo, "cfg")) {
        // Configuracao inteira num comando (cabe no LoRa): "pivo cfg <BOs> <BIs> <inv> <9 tempos> <resolucao> [<bo_ligado>]"
        //   BOs/BIs = 6 digitos (0 = nao ligado; papeis na ordem do "pivo io"), inv = 6 digitos 0/1
        //   tempos = os 9 do "pivo tempos"; resolucao do encoder (0 = sem encoder; angulo BRUTO).
        // Guarda o CRC16 do texto: o "pivo status" devolve "k<crc>" e o NexON so' reenvia se mudou.
        char bs[8] = "", is[8] = "", inv[8] = "";
        unsigned long t[PIVO_NTP], res = 0, blig = 0, pf = 0, am = 0;
        int nargs = resto ? sscanf(resto, "%7s %7s %7s %lu %lu %lu %lu %lu %lu %lu %lu %lu %lu %lu %lu %lu", bs, is, inv,
                &t[0], &t[1], &t[2], &t[3], &t[4], &t[5], &t[6], &t[7], &t[8], &res, &blig, &pf, &am) : 0;
        if ((nargs < 13 || nargs > 16) || blig > PIVO_IO_MAX || pf > PERFIL_SUPREMO || am > 600
            || strlen(bs) != 6 || strlen(is) != 6 || strlen(inv) != 6)
            return _erro(msg, sz, "pivo_cfg_invalido");
        static const unsigned long lo[PIVO_NTP] = {5,    5,   1,   0,  0,  0,  10,   30,   5};
        static const unsigned long hi[PIVO_NTP] = {1800, 600, 120, 60, 60, 60, 3600, 3600, 600};
        uint8_t nb[6], ni[6], m = 0;
        for (int k = 0; k < 6; k++) {
            if (bs[k] < '0' || bs[k] > '0' + PIVO_IO_MAX || is[k] < '0' || is[k] > '0' + PIVO_IO_MAX || (inv[k] != '0' && inv[k] != '1'))
                return _erro(msg, sz, "pivo_cfg_faixa");
            nb[k] = (uint8_t)(bs[k] - '0'); ni[k] = (uint8_t)(is[k] - '0');
            for (int j = 0; j < k; j++) if (nb[k] && nb[k] == nb[j]) return _erro(msg, sz, "pivo_bo_repetida");
            if (inv[k] == '1') m |= (1 << k);
        }
        for (int k = 0; k < PIVO_NTP; k++) if (t[k] < lo[k] || t[k] > hi[k]) return _erro(msg, sz, "pivo_cfg_faixa");
        if (res != 0 && (res < 2 || res > 1000000UL)) return _erro(msg, sz, "pivo_cfg_faixa");
        for (int k = 0; k < 6; k++) if (_bo[k] && _bo[k] != nb[k]) relay_set(_bo[k], false);   // mapa mudou: BO antiga em OFF
        for (int k = 0; k < 6; k++) { _bo[k] = nb[k]; _bi[k] = ni[k]; _apl[k] = -1; }
        // BO "pivo ligado" (14o arg; ausente = 0 = sem). Trocou: a antiga vai para OFF.
        if (_ligValida() && _bo_lig != (uint8_t)blig) relay_set(_bo_lig, false);
        _bo_lig = (uint8_t)blig; _apl_lig = -1;
        _perfil = (uint8_t)pf;   // ausente = 0 = padrao
        _agua_min = (uint16_t)am; // ausente = 0 = sem minimo (11/12/2026, Pivo 11: BI01 no RT1 sobe com a valvula)
        _inv = m;
        for (int k = 0; k < PIVO_NTP; k++) _tp[k] = (uint32_t)t[k];
        _enc_res = (uint32_t)res; _enc_inv = false; _enc_zero = 0;
        _cfg_ok = true;
        String args = String(resto); args.trim();
        _cfg_ck = _crc16(args.c_str());
        _salvarCfg();
        _m->configurar(_montarConfig());
        pivo_publicar_agora();
        snprintf(msg, sz, "pivo_cfg_ok k%04X", (unsigned)_cfg_ck);
        return 1;
    }
    if (!strcmp(verbo, "io")) {
        int b[6], i[6]; char inv[8] = "";
        if (!resto || sscanf(resto, "%d %d %d %d %d %d %d %d %d %d %d %d %7s",
                &b[0], &b[1], &b[2], &b[3], &b[4], &b[5], &i[0], &i[1], &i[2], &i[3], &i[4], &i[5], inv) != 13 || strlen(inv) != 6)
            return _erro(msg, sz, "pivo_io_invalido");
        for (int k = 0; k < 6; k++) {
            if (b[k] < 0 || b[k] > PIVO_IO_MAX || i[k] < 0 || i[k] > PIVO_IO_MAX) return _erro(msg, sz, "pivo_io_faixa");
            for (int j = 0; j < k; j++) if (b[k] && b[k] == b[j]) return _erro(msg, sz, "pivo_bo_repetida");
            if (inv[k] != '0' && inv[k] != '1') return _erro(msg, sz, "pivo_inv_invalido");
        }
        // Desliga as BOs antigas antes de trocar o mapa
        for (int k = 0; k < 6; k++) if (_bo[k]) relay_set(_bo[k], false);
        uint8_t m = 0;
        for (int k = 0; k < 6; k++) { _bo[k] = (uint8_t)b[k]; _bi[k] = (uint8_t)i[k]; if (inv[k] == '1') m |= (1 << k); _apl[k] = -1; }
        _inv = m;
        _cfg_ok = true;
        _cfg_ck = 0;   // mexeu por fora do "pivo cfg": o NexON reenvia a config inteira na proxima partida
        _salvarCfg();
        _m->configurar(_montarConfig());
        pivo_publicar_agora();
        return _ok(msg, sz, "pivo_io_ok");
    }
    if (!strcmp(verbo, "tempos")) {
        unsigned long t[PIVO_NTP];
        if (!resto || sscanf(resto, "%lu %lu %lu %lu %lu %lu %lu %lu %lu", &t[0], &t[1], &t[2], &t[3], &t[4], &t[5], &t[6], &t[7], &t[8]) != PIVO_NTP)
            return _erro(msg, sz, "pivo_tempos_invalido");
        //                                       espera giro canhao tolP tolT tolL sempos janela ciclo
        static const unsigned long lo[PIVO_NTP] = {5,    5,   1,     0,   0,   0,   10,    30,    5};
        static const unsigned long hi[PIVO_NTP] = {1800, 600, 120,   60,  60,  60,  3600,  3600,  600};
        for (int k = 0; k < PIVO_NTP; k++) if (t[k] < lo[k] || t[k] > hi[k]) return _erro(msg, sz, "pivo_tempos_faixa");
        for (int k = 0; k < PIVO_NTP; k++) _tp[k] = (uint32_t)t[k];
        _cfg_ck = 0;
        _salvarCfg();
        _m->configurar(_montarConfig());
        return _ok(msg, sz, "pivo_tempos_ok");
    }
    if (!strcmp(verbo, "enc")) {
        unsigned long res = 0; int inv = 0; float zero = 0;
        if (!resto || sscanf(resto, "%lu %d %f", &res, &inv, &zero) != 3 || (res != 0 && (res < 2 || res > 1000000UL)) || !(zero >= -360.0f && zero <= 360.0f))
            return _erro(msg, sz, "pivo_enc_invalido");
        _enc_res = (uint32_t)res; _enc_inv = inv != 0; _enc_zero = zero;
        _cfg_ck = 0;
        _salvarCfg();
        return _ok(msg, sz, "pivo_enc_ok");
    }
    return _erro(msg, sz, "pivo_cmd_desconhecido");
}

// Protocolo LoRa binario (lnx.cpp, so' nas TONs com o protocolo novo): leitura do estado sem
// passar pelo texto do "pivo status". So' le; quem comanda continua sendo o pivo_cmd.
void pivo_info(PivoInfo* o) {
    if (!o) return;
    memset(o, 0, sizeof(*o));
    o->angulo = -1;
    if (!_m) return;
    o->estado = (uint8_t)_m->estado();
    o->motivo = _m->motivo();
    o->alertas = _m->alertas();
    if (_m->temPosicao()) o->angulo = (int16_t)(lroundf(_m->angulo()) % 360);
    for (int k = 0; k < 6; k++) o->bo[k] = _bo[k];
    o->bo_lig = _ligValida() ? _bo_lig : 0;
    o->bomba_remota = _rbAtiva();
}
