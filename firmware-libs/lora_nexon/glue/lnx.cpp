// lnx.cpp — glue gerado: Protocolo LoRa NexON binario (rev 16) na TON. Ver lnx.h.
// Radio: E220 transparente na UART2; quadro fechado por silencio (>= 10 ms sem byte).
// Convive com o JSON antigo (§16): linha que comeca com '{' ou '$' e nao e' quadro binario
// valido vai para o tratamento antigo (so' na TM; a SL binaria nao fala JSON).
//
// Chave (16 B) e endereco ficam na NVS ("lnx"), gravados por comando — nunca no firmware,
// nunca pelo LoRa, nunca impressos:
//   lnx chave <32 hexa>          · lnx end <ton 1-30> [rede 0-3]  (SL)   · lnx rede <0-3> (TM)
// TM (comandos que chegam do NexON por <BASE>/cmd; resposta "lnx_ok id=N", resultado em lnx/evento):
//   lnx ton <n> [0|1|2]          cadastra a TON n (driver 0 = descobrir pela identificacao) · lnx tira <n>
//   lnx parar <n|31>             · lnx acionar <n> <mascara hex>   · lnx consulta <n>
//   lnx leituras <n> <0|1>       · lnx ident <n>                   · lnx rota <n> <repetidora|0>
//   lnx ordem <n> <mascara hex> <perc> <modo 0-2> <graus> <desliga> <liga> <espera> <perda> <queda>
//   lnx par <pivo> <bomba|0>     pump do pivo (a TM para o pump quando o pivo manda alarme)
//   lnx status
// SL: lnx perda <min|0> (bomba: desliga sem TM, nasce 0) · lnx status
#include "lnx.h"
#include "config.h"
#include "hal.h"
#include "relays.h"
#include "inputs.h"
#include "lora_nexon.h"
#include "lora_sessao.h"
#include <Preferences.h>
#include <esp_system.h>
#include <string.h>
#if LNX_MODO == 2 && LNX_DRIVER == 1
#include "pivo.h"
#include "pivo_local.h"
#endif

using namespace lnx;

#ifndef LNX_HW
#define LNX_HW 2
#endif
#ifndef LNX_TON_PADRAO
#define LNX_TON_PADRAO 0
#endif
#define LNX_NBO (LNX_HW == 1 ? 6 : 8)     // BOs da placa (v1 6 · V2 8)

static const uint8_t LNX_FW_MAIOR = 1, LNX_FW_MENOR = 0;

static uint8_t _chave[16];
static bool _temChave = false;
static uint8_t _rede = 0;
static lnx_pub_fn _pub = nullptr;

// ------------------------------------------------------------------ radio
static uint8_t _rx[256];
static size_t _nrx = 0;
static uint32_t _trx = 0;

static void _tx(const uint8_t* b, size_t n) {
    if (!n || sequenciaReservada(b, n)) return;
    uint32_t t = millis();
    while (!digitalRead(LORA_AUX) && millis() - t < 1000) delay(1);
    Serial2.write(b, n);
    Serial2.flush();
    delay(12);                         // silencio entre quadros (o receptor separa por >= 10 ms)
    Serial.printf("[LNX] TX %u B cod %u ton %u\n", (unsigned)n, b[1] & 0x1F, b[0] & 0x1F);
}

static void _hex(const char* tag, const uint8_t* b, size_t n) {
    char s[3 * 40 + 1]; size_t k = 0;
    for (size_t i = 0; i < n && i < 40; i++) k += snprintf(s + k, sizeof(s) - k, "%02X ", b[i]);
    s[k] = 0;
    Serial.printf("[LNX] %s %s\n", tag, s);
}

static uint8_t _bis() { return (uint8_t)(inputs_get_state() & (LNX_HW == 1 ? 0x3F : 0xFF)); }
static uint8_t _bos() {
    uint8_t m = 0;
    for (uint8_t n = 1; n <= LNX_NBO; n++) if (relay_get(n)) m |= (uint8_t)(1 << (n - 1));
    return m;
}

static bool _hex16(const char* s, uint8_t out[16]) {
    if (!s || strlen(s) != 32) return false;
    for (int i = 0; i < 16; i++) {
        unsigned v;
        char d[3] = { s[2 * i], s[2 * i + 1], 0 };
        if (!isxdigit((unsigned char)d[0]) || !isxdigit((unsigned char)d[1]) || sscanf(d, "%2x", &v) != 1) return false;
        out[i] = (uint8_t)v;
    }
    return true;
}

static int _ok(char* m, size_t sz, const char* t) { snprintf(m, sz, "%s", t); return 1; }
static int _erro(char* m, size_t sz, const char* t) { snprintf(m, sz, "%s", t); return 0; }

static void _nvsChave(const uint8_t k[16]) {
    Preferences p;
    if (p.begin("lnx", false)) { p.putBytes("k", k, 16); p.end(); }
}

#if LNX_MODO == 2
// ================================================================== SL
static Escravo _sl;
static bool _slPronta = false;
static uint8_t _evento = 0;           // motivo/evento para o proximo feedback (14, 15, 6, 8, 20...)
static uint8_t _biAnt = 0, _boAnt = 0;
static bool _biMud = false, _boMud = false;
struct Pend { bool on; uint32_t quando; Quadro ped; };
static Pend _pend = { false, 0, Quadro() };
static uint32_t _tTm = 0;             // ultimo quadro valido da TM
static uint32_t _perdaMin = 0;        // bomba: desligar sem TM (0 = desligado)
static uint8_t _motivoBomba = 0;
// alarme ativo
static uint8_t _alarmeBuf[MAX_QUADRO];
static size_t _alarmeN = 0;
static uint8_t _alarmeTent = 0;
static uint32_t _alarmeProx = 0;

static void _gravarContadores() {
    Preferences p;
    if (p.begin("lnx", false)) { p.putULong("ct", _sl.ultimoTmSl); p.putULong("cs", _sl.contSlTm); p.end(); }
}

#if LNX_DRIVER == 1
static uint8_t _motivoPivo(uint8_t m) {
    switch (m) {
        case pivo::M_NENHUMA: return MOT_NENHUM;
        case pivo::M_CONCLUIDA: return MOT_PIVO_CONCLUIDA;
        case pivo::M_COMANDO: return MOT_COMANDO;
        case pivo::M_QUEDA_PRESSAO: return MOT_PIVO_QUEDA_PRESSAO;
        case pivo::M_PRESSAO_NAO_SUBIU: return MOT_PIVO_PRESSAO_NAO_SUBIU;
        case pivo::M_TENSAO: return MOT_FALTA_TENSAO;
        case pivo::M_SEGURANCA: return MOT_PIVO_SEGURANCA;
        case pivo::M_REINICIO: return MOT_REINICIO;
        case pivo::M_CONDICAO_PARTIDA: return MOT_CONDICAO_PARTIDA;
        default: return MOT_FALHA_ACIONAMENTO;      // nao girou, lado caiu, reles sem controle
    }
}
#endif

static Feedback _feedback() {
    Feedback f;
    f.bis = _bis();
    f.bos = _bos();
    f.biMudou = _biMud;
    f.boMudou = _boMud;
#if LNX_DRIVER == 1
    PivoInfo pi; pivo_info(&pi);
    f.motivo = pi.estado == 0 ? _motivoPivo(pi.motivo) : MOT_NENHUM;
    pivoAngulo(f, pi.angulo < 0 ? SEM_ANGULO : (uint16_t)pi.angulo);
#else
    f.motivo = _motivoBomba;
#endif
    if (_evento) { f.motivo = _evento; _evento = 0; }
    return f;
}

// Mudanca de BI/BO desde a ultima consulta: seq novo zera (o repetido reenvia a resposta guardada).
static void _marcarMudancas() {
    uint8_t bi = _bis(), bo = _bos();
    _biMud = bi != _biAnt; _boMud = bo != _boAnt;
    _biAnt = bi; _boAnt = bo;
}

static void _responderFeedback(const Quadro& ped) {
    _marcarMudancas();
    Quadro r; r.codigo = C_FEEDBACK;
    feedbackDados(_feedback(), r);
    uint8_t out[MAX_QUADRO];
    size_t n = _sl.responder(ped, r, out, sizeof(out));
    _tx(out, n);
}

static void _pararTudo() {
#if LNX_DRIVER == 1
    char m[48];
    pivo_cmd("pivo desligar", m, sizeof(m));
#else
    for (uint8_t n = 1; n <= LNX_NBO; n++) relay_set(n, false);
    _motivoBomba = MOT_COMANDO;
#endif
}

static void _acionar(uint8_t mascara) {
#if LNX_HW == 1
    if (mascara & 0xC0) { _evento = MOT_ORDEM_INVALIDA; return; }   // v1: so' 6 BOs
#endif
#if LNX_DRIVER == 1
    PivoInfo pi; pivo_info(&pi);
    if (pi.estado != 0) { _evento = MOT_ORDEM_INVALIDA; return; }   // pivo em sequencia: so' Parar/ordem
#endif
    for (uint8_t n = 1; n <= LNX_NBO; n++) relay_set(n, (mascara >> (n - 1)) & 1);
#if LNX_DRIVER != 1
    _motivoBomba = MOT_NENHUM;
#endif
}

#if LNX_DRIVER == 1
static bool _bit(uint8_t mascara, uint8_t bo) { return bo && bo <= 8 && ((mascara >> (bo - 1)) & 1); }

static void _ordem(const Quadro& q) {
    OrdemPivo o;
    if (!ordemLer(q, o) || !ordemValida(o)) { _evento = MOT_ORDEM_INVALIDA; return; }
    PivoInfo pi; pivo_info(&pi);
    char dir = _bit(o.mascara, pi.bo[2]) ? 'd' : _bit(o.mascara, pi.bo[3]) ? 'e' : 0;
    if (!dir) { _evento = MOT_ORDEM_INVALIDA; return; }
    bool agua = _bit(o.mascara, pi.bo[0]) || _bit(o.mascara, pi.bo[1]);
    bool canhao = _bit(o.mascara, pi.bo[5]);
    char m[64], cmd[120];
    if (pi.estado != 0) {
        // Nova ordem com o pivo girando: nao desliga nada; ajusta percentimetro e canhao (motivo 20).
        snprintf(cmd, sizeof(cmd), "pivo perc %d", agua ? o.percentimetro * 10 : 1000);
        pivo_cmd(cmd, m, sizeof(m));
        if (o.canhaoDesliga || o.canhaoLiga) snprintf(cmd, sizeof(cmd), "pivo canhao %d f %u %u", canhao ? 1 : 0, o.canhaoDesliga, o.canhaoLiga);
        else snprintf(cmd, sizeof(cmd), "pivo canhao %d f", canhao ? 1 : 0);
        pivo_cmd(cmd, m, sizeof(m));
        _evento = MOT_PIVO_ORDEM_SUBSTITUIDA;
        return;
    }
    uint32_t graus;
    if (o.modo == PARADA_PERCORRER) graus = o.graus;
    else if (o.modo == PARADA_ATE_ANGULO) {
        if (pi.angulo < 0 || o.graus > 359) { _evento = pi.angulo < 0 ? MOT_PIVO_FALHA_ENCODER : MOT_ORDEM_INVALIDA; return; }
        graus = dir == 'd' ? (o.graus + 360 - pi.angulo) % 360 : (pi.angulo + 360 - o.graus) % 360;
        if (!graus) { _evento = MOT_PIVO_CONCLUIDA; return; }
    } else { _evento = MOT_ORDEM_INVALIDA; return; }   // vai e volta: ainda nao na sequencia local
    if (!graus) { _evento = MOT_ORDEM_INVALIDA; return; }
    int n = snprintf(cmd, sizeof(cmd), "pivo ligar L%u%lu %c %d %d %d g %lu", (unsigned)q.seq, (unsigned long)(millis() % 100000UL),
                     dir, agua ? 1 : 0, agua ? o.percentimetro * 10 : 1000, canhao ? 1 : 0, (unsigned long)graus);
    if (canhao && (o.canhaoDesliga || o.canhaoLiga))
        snprintf(cmd + n, sizeof(cmd) - n, " f %u %u", o.canhaoDesliga, o.canhaoLiga);
    int r = pivo_cmd(cmd, m, sizeof(m));
    Serial.printf("[LNX] ordem -> %s = %s\n", cmd, m);
    if (r != 1) _evento = strstr(m, "local") ? MOT_LOCAL : strstr(m, "condicao") ? MOT_CONDICAO_PARTIDA : MOT_ORDEM_INVALIDA;
}

// Alarme ativo (§6): parada por seguranca -> codigo 5, ate 3 vezes a cada ~2 s, ate a TM consultar.
static uint8_t _estAnt = 0;
static void _vigiarSeguranca(uint32_t agora) {
    PivoInfo pi; pivo_info(&pi);
    if (_estAnt != 0 && pi.estado == 0 && pi.motivo == pivo::M_SEGURANCA) {
        Feedback f = _feedback();
        f.motivo = MOT_PIVO_SEGURANCA;
        _alarmeN = _sl.alarme(f, _alarmeBuf, sizeof(_alarmeBuf));
        _alarmeTent = 0;
        _alarmeProx = agora + 100 + esp_random() % 400;
        Serial.println("[LNX] seguranca: alarme ativo para a TM");
    }
    _estAnt = pi.estado;
}
#endif

static void _alarmeTick(uint32_t agora) {
    if (!_alarmeN || (int32_t)(agora - _alarmeProx) < 0) return;
    _tx(_alarmeBuf, _alarmeN);                 // repeticao = mesmos bytes (mesmo seq)
    if (++_alarmeTent >= 4) _alarmeN = 0;      // 1 + 3 repeticoes
    else _alarmeProx = agora + 2000 + 100 + esp_random() % 400;
}

#if LNX_DRIVER == 2
static Leituras15 _l15; static TensaoCorrente _tc;
static uint32_t _tMed = 0;
static bool _num(const char* p, const char* k, double& v) {
    char key[16]; snprintf(key, sizeof(key), "\"%s\":", k);
    const char* s = strstr(p, key);
    if (!s) return false;
    s += strlen(key);
    if (*s == 'n') return false;   // null
    char* e; v = strtod(s, &e);
    return e != s;
}
static int32_t _cl(double v, double lo, double hi) { return (int32_t)(v < lo ? lo : v > hi ? hi : v); }
#endif

void lnx_medidor(const char* sub, const char* payload) {
#if LNX_DRIVER == 2
    (void)sub;
    double v;
    bool algum = false;
    if (_num(payload, "pt", v)) { _l15.p = (int16_t)_cl(v / 100.0, -32768, 32767); algum = true; }   // W -> 0,1 kW
    if (_num(payload, "qt", v)) _l15.q = (int16_t)_cl(v / 100.0, -32768, 32767);
    if (_num(payload, "fp_t", v)) _l15.fp = (int8_t)_cl(v * 100.0, -100, 100);
    if (_num(payload, "phf", v)) _l15.eDireta = (uint32_t)_cl(v * 10.0, 0, 2147483647.0);
    if (_num(payload, "phr", v)) _l15.eReversa = (uint32_t)_cl(v * 10.0, 0, 2147483647.0);
    const char* vk[3] = { "va", "vb", "vc" }; const char* ik[3] = { "ia", "ib", "ic" };
    for (int i = 0; i < 3; i++) {
        if (_num(payload, vk[i], v)) _tc.v[i] = (uint16_t)_cl(v * 10.0, 0, 65535);
        if (_num(payload, ik[i], v)) _tc.i[i] = (uint16_t)_cl(v * 10.0, 0, 65535);
    }
    if (algum) _tMed = millis() ? millis() : 1;
#else
    (void)sub; (void)payload;
#endif
}

static void _slQuadro(const uint8_t* b, size_t n, uint32_t agora) {
    Recebido r = _sl.receber(b, n, agora);
    if (r.assinaturaInvalida) {
        _evento = r.entrouProtecao ? MOT_PROTECAO : MOT_AUTENTICACAO;
        Serial.printf("[LNX] assinatura invalida (%lu no total)%s\n", (unsigned long)_sl.prot.invalidas, r.entrouProtecao ? " -> MODO DE PROTECAO" : "");
    }
    switch (r.acao) {
        case A_NADA: break;
        case A_REPASSAR: delay(20 + esp_random() % 30); _tx(r.saida, r.nSaida); break;
        case A_REENVIAR: _tx(r.saida, r.nSaida); break;
        case A_IDENTIFICAR: {
            uint8_t out[MAX_QUADRO];
            _tx(out, _sl.responderIdent(r.q, out, sizeof(out)));
            break;
        }
        case A_RECUSAR:
            _evento = MOT_PROTECAO;
            _responderFeedback(r.q);
            break;
        case A_EXECUTAR: {
            _tTm = agora;
            bool todas = (b[0] & 0x1F) == END_TODAS;
            switch (r.q.codigo) {
                case C_PARAR:
                    _pararTudo();
                    if (!todas) { _pend.on = true; _pend.quando = agora + 1000; _pend.ped = r.q; }
                    break;
                case C_CONSULTA:
                    _alarmeN = 0;                      // consulta da TM = alarme confirmado
                    _responderFeedback(r.q);
                    break;
                case C_ACIONAR:
                    _acionar(r.q.dados[0]);
                    _pend.on = true; _pend.quando = agora + 1000; _pend.ped = r.q;
                    break;
#if LNX_DRIVER == 1
                case C_DRV_16:
                    _ordem(r.q);
                    _pend.on = true; _pend.quando = agora + 1000; _pend.ped = r.q;
                    break;
#endif
#if LNX_DRIVER == 2
                case C_CONSULTA_LEIT: {
                    Quadro resp;
                    bool velho = !_tMed || agora - _tMed > 60000UL;
                    if (r.q.dados[0] == 0) {
                        _l15.semLeitura = velho; _l15.bis = _bis(); _l15.bos = _bos();
                        resp.codigo = C_DRV_16; leituras15Dados(_l15, resp);
                    } else {
                        _tc.semLeitura = velho;
                        resp.codigo = C_DRV_17; tensaoCorrenteDados(_tc, resp);
                    }
                    uint8_t out[MAX_QUADRO];
                    _tx(out, _sl.responder(r.q, resp, out, sizeof(out)));
                    break;
                }
#endif
                default:
                    _evento = MOT_ORDEM_INVALIDA;      // codigo que este driver nao executa (ex.: 7 bloqueado)
                    _responderFeedback(r.q);
                    break;
            }
            break;
        }
    }
    if (_sl.deveGravar()) _gravarContadores();
}

static void _slTick(uint32_t agora) {
    if (_pend.on && (int32_t)(agora - _pend.quando) >= 0) { _pend.on = false; _responderFeedback(_pend.ped); }
#if LNX_DRIVER == 1
    _vigiarSeguranca(agora);
#endif
    _alarmeTick(agora);
#if LNX_DRIVER == 2
    // Desligamento por perda de comunicacao (§8): BO1 ligada e nada valido da TM por N min.
    if (_perdaMin && relay_get(1) && _tTm && agora - _tTm > _perdaMin * 60000UL) {
        for (uint8_t n = 1; n <= LNX_NBO; n++) relay_set(n, false);
        _motivoBomba = MOT_SEM_TM;
        Serial.println("[LNX] sem TM: bomba desligada (motivo 9)");
    }
#endif
}
#endif  // LNX_MODO == 2

#if LNX_MODO == 1
// ================================================================== TM
static Mestre _tm;
struct Agenda { uint32_t prox; uint32_t proxVI; bool identPend; bool sinc; uint8_t par; uint8_t estado; };
static Agenda _ag[MAX_TONS];
static uint32_t _idSeq = 0;

static const char* _evNome(uint8_t e) {
    switch (e) { case EV_RESPOSTA: return "resposta"; case EV_ALARME: return "alarme"; case EV_SEM_RESPOSTA: return "sem_resposta";
                 case EV_IDENT: return "ident"; case EV_INVALIDO: return "invalido"; default: return "?"; }
}

static void _publicar(const SaidaMestre& s) {
    if (!_pub) return;
    char j[300];
    int k = snprintf(j, sizeof(j), "{\"ev\":\"%s\",\"ton\":%u,\"id\":%lu,\"cod\":%u", _evNome(s.ev), s.ton, (unsigned long)s.id, s.q.codigo);
    const DriverInfo* d = driverInfo(_tm.tons[s.ton < MAX_TONS ? s.ton : 0].driver);
    Feedback f;
    if ((s.ev == EV_RESPOSTA || s.ev == EV_ALARME) && (s.q.codigo == C_FEEDBACK || s.q.codigo == C_ALARME) && feedbackLer(s.q, d, f)) {
        k += snprintf(j + k, sizeof(j) - k, ",\"bi\":%u,\"bo\":%u,\"mot\":%u,\"bim\":%d,\"bom\":%d", f.bis, f.bos, f.motivo, f.biMudou, f.boMudou);
        if (d && d->id == DRV_PIVO) {
            uint16_t a = pivoAnguloLer(f);
            if (a == SEM_ANGULO) k += snprintf(j + k, sizeof(j) - k, ",\"ang\":null");
            else k += snprintf(j + k, sizeof(j) - k, ",\"ang\":%u", a);
        }
    }
    Leituras15 l; TensaoCorrente t;
    if (s.ev == EV_RESPOSTA && d && d->id == DRV_BOMBEAMENTO && s.q.codigo == C_DRV_16 && leituras15Ler(s.q, l)) {
        if (l.semLeitura) k += snprintf(j + k, sizeof(j) - k, ",\"bi\":%u,\"bo\":%u,\"sem_leitura\":1", l.bis, l.bos);
        else k += snprintf(j + k, sizeof(j) - k, ",\"bi\":%u,\"bo\":%u,\"p_kw\":%.1f,\"q_kvar\":%.1f,\"fp\":%.2f,\"e_dir_kwh\":%.1f,\"e_rev_kwh\":%.1f",
                           l.bis, l.bos, l.p / 10.0, l.q / 10.0, l.fp / 100.0, l.eDireta / 10.0, l.eReversa / 10.0);
    }
    if (s.ev == EV_RESPOSTA && d && d->id == DRV_BOMBEAMENTO && s.q.codigo == C_DRV_17 && tensaoCorrenteLer(s.q, t)) {
        if (t.semLeitura) k += snprintf(j + k, sizeof(j) - k, ",\"sem_leitura\":1");
        else k += snprintf(j + k, sizeof(j) - k, ",\"va\":%.1f,\"vb\":%.1f,\"vc\":%.1f,\"ia\":%.1f,\"ib\":%.1f,\"ic\":%.1f",
                           t.v[0] / 10.0, t.v[1] / 10.0, t.v[2] / 10.0, t.i[0] / 10.0, t.i[1] / 10.0, t.i[2] / 10.0);
    }
    if (s.ev == EV_IDENT)
        k += snprintf(j + k, sizeof(j) - k, ",\"driver\":%u,\"driver_versao\":%u,\"hw\":%u,\"fw\":\"%u.%u\",\"protocolo\":%u",
                      s.ident.driver, s.ident.driverVersao, s.ident.hardware, s.ident.fwMaior, s.ident.fwMenor, s.ident.protocolo);
    if (s.ev == EV_SEM_RESPOSTA) k += snprintf(j + k, sizeof(j) - k, ",\"sem_comunicacao\":%d", _tm.tons[s.ton < MAX_TONS ? s.ton : 0].semComunicacao ? 1 : 0);
    snprintf(j + k, sizeof(j) - k, "}");
    _pub("lnx/evento", j);
}

static void _identificar(uint8_t ton, uint8_t prio) {
    if (_ag[ton].identPend) return;
    _ag[ton].identPend = true;
    _tm.identificar(ton, (uint16_t)(esp_random() & 0xFFFF), 0, prio);
}

static void _nvsTons() {
    Preferences p;
    if (!p.begin("lnx", false)) return;
    uint32_t m = 0;
    for (uint8_t t = 1; t < MAX_TONS; t++) if (_tm.tons[t].ativa) m |= 1UL << t;
    p.putULong("tons", m);
    for (uint8_t t = 1; t < MAX_TONS; t++) if (_tm.tons[t].ativa) {
        char k[8]; snprintf(k, sizeof(k), "p%u", t); p.putUChar(k, _ag[t].par);
        snprintf(k, sizeof(k), "r%u", t); p.putUChar(k, _tm.tons[t].rota);
    }
    p.end();
}

static bool _enfileirar(uint8_t ton, uint8_t prio, const Quadro& q, uint32_t id) {
    Pedido p; p.ton = ton; p.prio = prio; p.q = q; p.id = id;
    // TON ainda nao sincronizada: identifica antes (na frente, com a mesma prioridade).
    if (ton != END_TODAS && !_ag[ton].sinc) _identificar(ton, prio);
    return _tm.enfileira(p);
}

// Consultas automaticas (§13): centro parado 30 s / operando 15 s; pump leituras 15 s e V/I 1 min.
static void _agendar(uint32_t agora) {
    for (uint8_t t = 1; t < MAX_TONS; t++) {
        EstadoTon& e = _tm.tons[t];
        Agenda& a = _ag[t];
        if (!e.ativa) continue;
        if (!a.sinc) {
            if ((int32_t)(agora - a.prox) >= 0) { _identificar(t, P_PARADO); a.prox = agora + (e.semComunicacao ? 300000UL : 30000UL); }
            continue;
        }
        if (_tm.naFila() > 4) return;                 // nao empilha consulta atras de consulta
        if ((int32_t)(agora - a.prox) >= 0) {
            Quadro q;
            if (e.driver == DRV_BOMBEAMENTO) { q.codigo = C_CONSULTA_LEIT; q.dados[0] = 0; q.ndados = 1; }
            else q.codigo = C_CONSULTA;
            _enfileirar(t, a.estado ? P_OPERACAO : P_PARADO, q, 0);
            a.prox = agora + (e.driver == DRV_BOMBEAMENTO || a.estado ? 15000UL : 30000UL);
            if (e.semComunicacao) a.prox = agora + 300000UL;   // TON sem rota: nova tentativa a cada 5 min
        }
        if (e.driver == DRV_BOMBEAMENTO && (int32_t)(agora - a.proxVI) >= 0) {
            Quadro q; q.codigo = C_CONSULTA_LEIT; q.dados[0] = 1; q.ndados = 1;
            _enfileirar(t, P_TENSAO, q, 0);
            a.proxVI = agora + 60000UL;
        }
    }
}

static void _tmEvento(const SaidaMestre& s, uint32_t agora) {
    if (s.ev == EV_NADA) return;
    uint8_t t = s.ton < MAX_TONS ? s.ton : 0;
    if (s.ev == EV_IDENT) { _ag[t].identPend = false; _ag[t].sinc = true; _ag[t].prox = agora; }
    if (s.ev == EV_SEM_RESPOSTA) {
        if (s.q.codigo == C_IDENT) _ag[t].identPend = false;
        else _ag[t].sinc = false;                    // ressincroniza na proxima (§11)
    }
    if (s.ev == EV_RESPOSTA || s.ev == EV_ALARME) {
        Feedback f;
        if ((s.q.codigo == C_FEEDBACK || s.q.codigo == C_ALARME) && feedbackLer(s.q, driverInfo(_tm.tons[t].driver), f)) {
            _ag[t].estado = f.bos ? 1 : 0;
            if (f.motivo == MOT_AUTENTICACAO) _ag[t].sinc = false;
        }
    }
    if (s.ev == EV_ALARME) {
        // Pump do pivo: Parar na hora; a consulta ao centro confirma o alarme.
        if (_ag[t].par) {
            Quadro q; q.codigo = C_PARAR;
            _enfileirar(_ag[t].par, P_PARAR, q, 0);
        }
        Quadro q; q.codigo = C_CONSULTA;
        _enfileirar(t, P_ALARME, q, 0);
    }
    _publicar(s);
}
#endif  // LNX_MODO == 1

// ------------------------------------------------------------------ init / loop
void lnx_init() {
    Preferences p;
    uint8_t ton = LNX_TON_PADRAO;
    uint32_t ct = 0, cs = 0;
    if (p.begin("lnx", true)) {
        _temChave = p.getBytes("k", _chave, 16) == 16;
        _rede = p.getUChar("rd", 0) & 3;
        ton = p.getUChar("t", ton);
        ct = p.getULong("ct", 0); cs = p.getULong("cs", 0);
#if LNX_MODO == 2
        _perdaMin = p.getUShort("pd", 0);
#endif
        p.end();
    }
    if (!_temChave) memset(_chave, 0, 16);
#if LNX_MODO == 2
    ConfigEscravo c;
    c.rede = _rede; c.ton = ton; c.driver = LNX_DRIVER; c.driverVersao = 1; c.hardware = LNX_HW;
    c.fwMaior = LNX_FW_MAIOR; c.fwMenor = LNX_FW_MENOR;
    _sl.inicia(c, _chave, ct, cs);
    _gravarContadores();                       // +64 ja' aplicado: o proximo boot sobe de novo
    _slPronta = _temChave && ton >= 1 && ton <= 30;
    _evento = MOT_REINICIO;
    Serial.printf("[LNX] SL ton=%u rede=%u driver=%u chave=%s%s\n", ton, _rede, (unsigned)LNX_DRIVER, _temChave ? "ok" : "AUSENTE",
                  _slPronta ? "" : " -> radio binario parado ate 'lnx chave' e 'lnx end'");
#else
    (void)ct; (void)cs; (void)ton;
    _tm.inicia(_rede, _chave);
    uint32_t m = 0;
    if (p.begin("lnx", true)) {
        m = p.getULong("tons", 0);
        for (uint8_t t = 1; t < MAX_TONS; t++) if (m & (1UL << t)) {
            char k[8];
            _tm.cadastra(t, DRV_DESCONHECIDO);
            snprintf(k, sizeof(k), "p%u", t); _ag[t].par = p.getUChar(k, 0);
            snprintf(k, sizeof(k), "r%u", t); _tm.tons[t].rota = p.getUChar(k, 0);
            _ag[t].prox = millis() + 2000UL + t * 500UL;   // identifica todas no boot, espacadas
        }
        p.end();
    }
    Serial.printf("[LNX] TM rede=%u chave=%s TONs=0x%08lX\n", _rede, _temChave ? "ok" : "AUSENTE", (unsigned long)m);
#endif
}

static void _quadro(const uint8_t* b, size_t n, uint32_t agora) {
    _hex("RX", b, n);
#if LNX_MODO == 2
    if (_slPronta) _slQuadro(b, n, agora);
#else
    if (_temChave) _tmEvento(_tm.receber(b, n, agora), agora);
#endif
}

static const DriverInfo* _drvDe(const uint8_t* b) {
#if LNX_MODO == 2
    (void)b; return driverInfo(LNX_DRIVER);
#else
    uint8_t t = b[0] & 0x1F;
    return t < MAX_TONS ? driverInfo(_tm.tons[t].driver) : nullptr;
#endif
}

static void _processar(lnx_legado_fn legado, uint32_t agora) {
#if LNX_MODO == 2
    const Sentido s = TM_SL;
#else
    const Sentido s = SL_TM;
#endif
    size_t pos = 0;
    while (pos < _nrx) {
        const uint8_t* b = _rx + pos;
        size_t r = _nrx - pos;
        if (r < 5) break;
        int t = tamQuadro(b, r, s, _drvDe(b));
        if (t >= 5 && (size_t)t <= r && crc16(b, (size_t)t) == 0) {
            _quadro(b, (size_t)t, agora);
            pos += (size_t)t;
            continue;
        }
        if (b[0] == '{' || b[0] == '$') {          // JSON antigo (§16)
            size_t L = 0;
            while (L < r && b[L] != '\n') L++;
            char linha[257];
            size_t c = L < sizeof(linha) - 1 ? L : sizeof(linha) - 1;
            memcpy(linha, b, c); linha[c] = 0;
            while (c && (linha[c - 1] == '\r' || linha[c - 1] == ' ')) linha[--c] = 0;
            if (legado && c) legado(linha);
            pos += L < r ? L + 1 : L;
            continue;
        }
        size_t cons = 0; uint8_t rs = 0;
        size_t q = separar(b, r, s, _drvDe(b), false, &cons, &rs);
        if (q) _quadro(b, q, agora);
        else _hex("lixo", b, r);
        pos += cons ? cons : r;
    }
    _nrx = 0;
}

void lnx_loop(lnx_pub_fn pub, lnx_legado_fn legado) {
    _pub = pub;
    uint32_t agora = millis();
    while (Serial2.available()) {
        int c = Serial2.read();
        if (c < 0) break;
        if (_nrx < sizeof(_rx)) _rx[_nrx++] = (uint8_t)c;
        _trx = agora = millis();
    }
    if (_nrx && millis() - _trx >= 10) _processar(legado, millis());
    agora = millis();
#if LNX_MODO == 2
    if (_slPronta) _slTick(agora);
#else
    if (!_temChave) return;
    _agendar(agora);
    uint8_t out[MAX_QUADRO];
    SaidaMestre ev;
    size_t n = _tm.tick(agora, out, sizeof(out), &ev);
    if (n) _tx(out, n);
    _tmEvento(ev, agora);
#endif
}

// ------------------------------------------------------------------ comandos
int lnx_cmd(const String& cmd, char* msg, size_t sz) {
    if (!cmd.startsWith("lnx ") && cmd != "lnx") return -1;
    char buf[160];
    String a = cmd.substring(3); a.trim();
    strncpy(buf, a.c_str(), sizeof(buf) - 1); buf[sizeof(buf) - 1] = 0;
    char* sv = nullptr;
    const char* v = strtok_r(buf, " ", &sv);
    if (!v) return _erro(msg, sz, "lnx_cmd_vazio");
    if (!strcmp(v, "chave")) {
        const char* h = strtok_r(nullptr, " ", &sv);
        uint8_t k[16];
        if (!_hex16(h, k)) return _erro(msg, sz, "lnx_chave_invalida");
        _nvsChave(k);
        memset(k, 0, sizeof(k));
        return _ok(msg, sz, "lnx_chave_ok reiniciar");   // a chave nova vale no proximo boot
    }
#if LNX_MODO == 2
    if (!strcmp(v, "end")) {
        const char* ts = strtok_r(nullptr, " ", &sv);
        const char* rs = strtok_r(nullptr, " ", &sv);
        int t = ts ? atoi(ts) : 0, rd = rs ? atoi(rs) : 0;
        if (t < 1 || t > 30 || rd < 0 || rd > 3) return _erro(msg, sz, "lnx_end_invalido");
        Preferences p;
        if (p.begin("lnx", false)) { p.putUChar("t", (uint8_t)t); p.putUChar("rd", (uint8_t)rd); p.end(); }
        return _ok(msg, sz, "lnx_end_ok reiniciar");
    }
    if (!strcmp(v, "perda")) {
        const char* ms = strtok_r(nullptr, " ", &sv);
        int mi = ms ? atoi(ms) : -1;
        if (mi < 0 || mi > 60) return _erro(msg, sz, "lnx_perda_invalida");
        _perdaMin = (uint32_t)mi;
        Preferences p;
        if (p.begin("lnx", false)) { p.putUShort("pd", (uint16_t)mi); p.end(); }
        snprintf(msg, sz, "lnx_perda_ok %d", mi);
        return 1;
    }
    if (!strcmp(v, "status")) {
        snprintf(msg, sz, "lnx_sl ton=%u rede=%u drv=%u chave=%d ct=%lu cs=%lu inval=%lu prot=%d perda=%lu",
                 _sl.cfg.ton, _sl.cfg.rede, (unsigned)LNX_DRIVER, _temChave ? 1 : 0, (unsigned long)_sl.ultimoTmSl,
                 (unsigned long)_sl.contSlTm, (unsigned long)_sl.prot.invalidas, _sl.prot.emProtecao(millis()) ? 1 : 0, (unsigned long)_perdaMin);
        return 1;
    }
    return _erro(msg, sz, "lnx_cmd_desconhecido");
#else
    if (!strcmp(v, "rede")) {
        const char* rs = strtok_r(nullptr, " ", &sv);
        int rd = rs ? atoi(rs) : -1;
        if (rd < 0 || rd > 3) return _erro(msg, sz, "lnx_rede_invalida");
        Preferences p;
        if (p.begin("lnx", false)) { p.putUChar("rd", (uint8_t)rd); p.end(); }
        return _ok(msg, sz, "lnx_rede_ok reiniciar");
    }
    if (!strcmp(v, "status")) {
        int k = snprintf(msg, sz, "lnx_tm rede=%u chave=%d fila=%u", _rede, _temChave ? 1 : 0, (unsigned)_tm.naFila());
        for (uint8_t t = 1; t < MAX_TONS && k < (int)sz; t++) if (_tm.tons[t].ativa)
            k += snprintf(msg + k, sz - k, " t%u:d%u%s%s", t, _tm.tons[t].driver, _ag[t].sinc ? "" : ":nsinc", _tm.tons[t].semComunicacao ? ":sc" : "");
        return 1;
    }
    if (!_temChave) return _erro(msg, sz, "lnx_sem_chave");
    const char* ts = strtok_r(nullptr, " ", &sv);
    int t = ts ? atoi(ts) : -1;
    bool tonOk = t >= 1 && t <= 30;
    if (!strcmp(v, "ton")) {
        const char* ds = strtok_r(nullptr, " ", &sv);
        if (!tonOk) return _erro(msg, sz, "lnx_ton_invalida");
        _tm.cadastra((uint8_t)t, ds ? (uint8_t)atoi(ds) : DRV_DESCONHECIDO);
        _ag[t] = Agenda(); _ag[t].prox = millis();
        _nvsTons();
        return _ok(msg, sz, "lnx_ton_ok");
    }
    if (!strcmp(v, "tira")) {
        if (!tonOk) return _erro(msg, sz, "lnx_ton_invalida");
        _tm.tons[t] = EstadoTon(); _ag[t] = Agenda();
        _nvsTons();
        return _ok(msg, sz, "lnx_tira_ok");
    }
    if (!(tonOk && _tm.tons[t].ativa) && !(t == END_TODAS && !strcmp(v, "parar"))) return _erro(msg, sz, "lnx_ton_nao_cadastrada");
    if (!strcmp(v, "rota")) {
        const char* rs = strtok_r(nullptr, " ", &sv);
        int r = rs ? atoi(rs) : -1;
        if (r < 0 || r > 30 || r == t) return _erro(msg, sz, "lnx_rota_invalida");
        _tm.tons[t].rota = (uint8_t)r;
        _nvsTons();
        return _ok(msg, sz, "lnx_rota_ok");
    }
    if (!strcmp(v, "par")) {
        const char* bs = strtok_r(nullptr, " ", &sv);
        int b = bs ? atoi(bs) : -1;
        if (b < 0 || b > 30 || b == t) return _erro(msg, sz, "lnx_par_invalido");
        _ag[t].par = (uint8_t)b;
        _nvsTons();
        return _ok(msg, sz, "lnx_par_ok");
    }
    if (!strcmp(v, "ident")) { _ag[t].sinc = false; _identificar((uint8_t)t, P_PARADO); return _ok(msg, sz, "lnx_ident_ok"); }

    Quadro q; uint8_t prio = P_OPERACAO;
    if (!strcmp(v, "parar")) { q.codigo = C_PARAR; prio = P_PARAR; }
    else if (!strcmp(v, "consulta")) { q.codigo = C_CONSULTA; }
    else if (!strcmp(v, "acionar")) {
        const char* ms = strtok_r(nullptr, " ", &sv);
        if (!ms) return _erro(msg, sz, "lnx_acionar_invalido");
        unsigned long m = strtoul(ms, nullptr, 16);
        if (m > 0xFF) return _erro(msg, sz, "lnx_acionar_invalido");
        q.codigo = C_ACIONAR; q.dados[0] = (uint8_t)m; q.ndados = 1; prio = P_ORDEM;
    } else if (!strcmp(v, "leituras")) {
        const char* ks = strtok_r(nullptr, " ", &sv);
        int tp = ks ? atoi(ks) : -1;
        if (tp != 0 && tp != 1) return _erro(msg, sz, "lnx_leituras_invalido");
        q.codigo = C_CONSULTA_LEIT; q.dados[0] = (uint8_t)tp; q.ndados = 1;
    } else if (!strcmp(v, "ordem")) {
        // <mascara hex> + 8 numeros: perc modo graus desliga liga espera perda queda (f[0]..f[8]).
        unsigned long f[9]; const char* ms = strtok_r(nullptr, " ", &sv);
        if (!ms) return _erro(msg, sz, "lnx_ordem_invalida");
        f[0] = strtoul(ms, nullptr, 16);
        for (int i = 1; i < 9; i++) { const char* x = strtok_r(nullptr, " ", &sv); if (!x) return _erro(msg, sz, "lnx_ordem_invalida"); f[i] = strtoul(x, nullptr, 10); }
        OrdemPivo o;
        o.mascara = (uint8_t)f[0]; o.percentimetro = (uint8_t)f[1]; o.modo = (uint8_t)f[2]; o.graus = (uint16_t)f[3];
        o.canhaoDesliga = (uint16_t)f[4]; o.canhaoLiga = (uint16_t)f[5];
        o.esperaPressao = (uint8_t)f[6]; o.perdaPressao = (uint8_t)f[7]; o.quedaTensao = (uint8_t)f[8];
        if (f[0] > 0xFF || f[1] > 100 || f[2] > 2 || f[3] > 4095 || f[4] > 359 || f[5] > 359 || f[6] > 240 || f[7] > 60 || f[8] > 20 || !ordemValida(o))
            return _erro(msg, sz, "lnx_ordem_invalida");
        if (_tm.tons[t].driver != DRV_PIVO && _ag[t].sinc) return _erro(msg, sz, "lnx_ordem_so_pivo");
        q.codigo = C_DRV_16; ordemDados(o, q); prio = P_ORDEM;
    } else return _erro(msg, sz, "lnx_cmd_desconhecido");

    uint32_t id = ++_idSeq;
    if (!_enfileirar((uint8_t)t, prio, q, id)) return _erro(msg, sz, "lnx_fila_cheia");
    snprintf(msg, sz, "lnx_ok id=%lu", (unsigned long)id);
    return 1;
#endif
}
