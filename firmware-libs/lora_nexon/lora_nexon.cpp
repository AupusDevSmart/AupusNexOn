// lora_nexon — implementacao. Ver lora_nexon.h e a spec (revisao 16).
#include "lora_nexon.h"
#include <string.h>

namespace lnx {

// ---- drivers ----------------------------------------------------------------
#define NAO -1
static const DriverInfo DRIVERS[] = {
    // pivo: ordem de irrigacao (16, TM → SL, 9 bytes de dados); feedback com 1 byte de cauda (angulo)
    { DRV_PIVO, 1,
      { 9, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO },
      { NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO } },
    // bombeamento: leituras de 15 s (16) e tensao/corrente (17), SL → TM; feedback sem cauda
    { DRV_BOMBEAMENTO, 0,
      { NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO },
      { 16, 13, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO, NAO } },
};
#undef NAO

const DriverInfo* driverInfo(uint8_t id) {
    for (const DriverInfo& d : DRIVERS) if (d.id == id) return &d;
    return nullptr;
}

// ---- CRC16 Modbus -----------------------------------------------------------
uint16_t crc16(const uint8_t* d, size_t n) {
    uint16_t c = 0xFFFF;
    for (size_t i = 0; i < n; i++) {
        c ^= d[i];
        for (int b = 0; b < 8; b++) c = (c & 1) ? (uint16_t)((c >> 1) ^ 0xA001) : (uint16_t)(c >> 1);
    }
    return c;
}

// ---- AES-128 ----------------------------------------------------------------
static const uint8_t SBOX[256] = {
    0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
    0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
    0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
    0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
    0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
    0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
    0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
    0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
    0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
    0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
    0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
    0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
    0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
    0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
    0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
    0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16,
};

static inline uint8_t xtime(uint8_t x) { return (uint8_t)((x << 1) ^ ((x & 0x80) ? 0x1b : 0)); }

void Aes128::chave(const uint8_t k[16]) {
    static const uint8_t RCON[10] = {0x01,0x02,0x04,0x08,0x10,0x20,0x40,0x80,0x1b,0x36};
    memcpy(rk, k, 16);
    for (int i = 4; i < 44; i++) {
        uint8_t t[4];
        memcpy(t, rk + (i - 1) * 4, 4);
        if (i % 4 == 0) {
            uint8_t u = t[0];
            t[0] = (uint8_t)(SBOX[t[1]] ^ RCON[i / 4 - 1]);
            t[1] = SBOX[t[2]]; t[2] = SBOX[t[3]]; t[3] = SBOX[u];
        }
        for (int j = 0; j < 4; j++) rk[i * 4 + j] = (uint8_t)(rk[(i - 4) * 4 + j] ^ t[j]);
    }
}

void Aes128::cifra(uint8_t s[16]) const {
    for (int i = 0; i < 16; i++) s[i] ^= rk[i];
    for (int r = 1; r <= 10; r++) {
        for (int i = 0; i < 16; i++) s[i] = SBOX[s[i]];
        uint8_t t;                                                      // ShiftRows
        t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
        t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
        t = s[3]; s[3] = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = t;
        if (r < 10) {                                                   // MixColumns
            for (int c = 0; c < 4; c++) {
                uint8_t* p = s + 4 * c;
                uint8_t a0 = p[0], a1 = p[1], a2 = p[2], a3 = p[3], x = (uint8_t)(a0 ^ a1 ^ a2 ^ a3);
                p[0] ^= (uint8_t)(x ^ xtime((uint8_t)(a0 ^ a1)));
                p[1] ^= (uint8_t)(x ^ xtime((uint8_t)(a1 ^ a2)));
                p[2] ^= (uint8_t)(x ^ xtime((uint8_t)(a2 ^ a3)));
                p[3] ^= (uint8_t)(x ^ xtime((uint8_t)(a3 ^ a0)));
            }
        }
        for (int i = 0; i < 16; i++) s[i] ^= rk[r * 16 + i];
    }
}

static void dobra(uint8_t b[16]) {      // multiplica por x em GF(2^128) (subchave do CMAC)
    uint8_t carry = (uint8_t)(b[0] & 0x80);
    for (int i = 0; i < 15; i++) b[i] = (uint8_t)((b[i] << 1) | (b[i + 1] >> 7));
    b[15] = (uint8_t)(b[15] << 1);
    if (carry) b[15] ^= 0x87;
}

void cmac(const Aes128& aes, const uint8_t* msg, size_t n, uint8_t out[16]) {
    uint8_t k1[16] = {0};
    aes.cifra(k1);
    dobra(k1);
    uint8_t k2[16];
    memcpy(k2, k1, 16);
    dobra(k2);
    size_t blocos = (n + 15) / 16;
    bool completo = n > 0 && n % 16 == 0;
    if (blocos == 0) blocos = 1;
    uint8_t x[16] = {0};
    for (size_t b = 0; b + 1 < blocos; b++) {
        for (int i = 0; i < 16; i++) x[i] ^= msg[b * 16 + i];
        aes.cifra(x);
    }
    uint8_t ult[16] = {0};
    size_t resto = n - (blocos - 1) * 16;
    if (completo) {
        for (int i = 0; i < 16; i++) ult[i] = (uint8_t)(msg[(blocos - 1) * 16 + i] ^ k1[i]);
    } else {
        memcpy(ult, msg + (blocos - 1) * 16, resto);
        ult[resto] = 0x80;
        for (int i = 0; i < 16; i++) ult[i] ^= k2[i];
    }
    for (int i = 0; i < 16; i++) x[i] ^= ult[i];
    aes.cifra(x);
    memcpy(out, x, 16);
}

// ---- tamanhos ---------------------------------------------------------------
uint8_t tamAssinatura(uint8_t codigo, Sentido s) {
    return (s == TM_SL && (codigo == C_ACIONAR || codigoDriver(codigo))) ? 2 : 1;
}

int tamDados(uint8_t codigo, Sentido s, const DriverInfo* drv) {
    if (codigoDriver(codigo)) {
        if (!drv) return -1;
        return s == TM_SL ? drv->tmsl[codigo - 16] : drv->sltm[codigo - 16];
    }
    if (s == TM_SL) {
        switch (codigo) {
            case C_ACIONAR: return 1;
            case C_PARAR: return 0;
            case C_CONSULTA: return 0;
            case C_CONSULTA_LEIT: return 1;
            case C_RADIO: return 1;
            case C_IDENT: return 2;
            default: return -1;          // 7 e' variavel
        }
    }
    switch (codigo) {
        case C_FEEDBACK:
        case C_ALARME: return drv ? 3 + drv->cauda : -1;
        case C_IDENT: return 14;
        default: return -1;
    }
}

int tamQuadro(const uint8_t* b, size_t n, Sentido s, const DriverInfo* drv) {
    if (n < 2) return 0;
    size_t base = 2 + ((b[0] & 0x20) ? 1 : 0);
    uint8_t codigo = (uint8_t)(b[1] & 0x1F);
    uint8_t na = tamAssinatura(codigo, s);
    if (codigo == C_WIFI && s == TM_SL) {
        if (n < base + 2) return 0;
        size_t nl = b[base + 1];
        if (n < base + 3 + nl) return 0;
        size_t pl = b[base + 2 + nl];
        if (nl > 32 || pl > 63) return -1;
        return (int)(base + 3 + nl + pl + na + 2);
    }
    int d = tamDados(codigo, s, drv);
    if (d < 0) return -1;
    return (int)(base + (size_t)d + na + 2);
}

// ---- assinatura -------------------------------------------------------------
void assinar(const Aes128& aes, const uint8_t* q, size_t nAntes, bool temRota, uint32_t contador,
             Sentido s, const uint8_t* extra, size_t nExtra, uint8_t* out, uint8_t nOut) {
    uint8_t buf[MAX_QUADRO + 16];
    if (nAntes + 5 + nExtra > sizeof(buf)) { memset(out, 0, nOut); return; }
    memcpy(buf, q, nAntes);
    if (temRota && nAntes > 2) buf[2] &= 0x7F;               // "ja repetido" fora da assinatura
    size_t k = nAntes;
    buf[k++] = (uint8_t)(contador >> 24);
    buf[k++] = (uint8_t)(contador >> 16);
    buf[k++] = (uint8_t)(contador >> 8);
    buf[k++] = (uint8_t)contador;
    buf[k++] = (uint8_t)s;
    if (nExtra) { memcpy(buf + k, extra, nExtra); k += nExtra; }
    uint8_t mac[16];
    cmac(aes, buf, k, mac);
    memcpy(out, mac, nOut);
}

size_t montar(const Quadro& q, Sentido s, const Aes128* aes, uint32_t contador,
              uint8_t* out, size_t cap, const uint8_t* authFixa,
              const uint8_t* extra, size_t nExtra) {
    uint8_t na = tamAssinatura(q.codigo, s);
    size_t total = 2 + (q.rep ? 1 : 0) + q.ndados + na + 2;
    if (total > cap || total > MAX_QUADRO) return 0;
    size_t k = 0;
    out[k++] = (uint8_t)(((q.rede & 3) << 6) | (q.rep ? 0x20 : 0) | (q.ton & 0x1F));
    out[k++] = (uint8_t)(((q.seq & 7) << 5) | (q.codigo & 0x1F));
    if (q.rep) out[k++] = q.rota;
    memcpy(out + k, q.dados, q.ndados);
    k += q.ndados;
    if (aes) assinar(*aes, out, k, q.rep, contador, s, extra, nExtra, out + k, na);
    else if (authFixa) memcpy(out + k, authFixa, na);
    else memset(out + k, 0, na);
    k += na;
    uint16_t c = crc16(out, k);
    out[k++] = (uint8_t)(c & 0xFF);
    out[k++] = (uint8_t)(c >> 8);
    return k;
}

Erro ler(const uint8_t* b, size_t n, Sentido s, const DriverInfo* drv, Quadro& q,
         size_t* posAuth, uint8_t* nAuth) {
    if (n < 5) return E_CURTO;
    if (crc16(b, n) != 0) return E_CRC;
    int t = tamQuadro(b, n, s, drv);
    if (t <= 0) return t < 0 ? E_CODIGO : E_TAMANHO;
    if ((size_t)t != n) return E_TAMANHO;
    q.rede = (uint8_t)(b[0] >> 6);
    q.rep = (b[0] & 0x20) != 0;
    q.ton = (uint8_t)(b[0] & 0x1F);
    q.seq = (uint8_t)(b[1] >> 5);
    q.codigo = (uint8_t)(b[1] & 0x1F);
    size_t k = 2;
    q.rota = q.rep ? b[k++] : 0;
    uint8_t na = tamAssinatura(q.codigo, s);
    size_t pa = n - 2 - na;
    q.ndados = (uint8_t)(pa - k);
    memcpy(q.dados, b + k, q.ndados);
    if (posAuth) *posAuth = pa;
    if (nAuth) *nAuth = na;
    return E_OK;
}

bool confereAssinatura(const Aes128& aes, const uint8_t* b, size_t n, size_t posAuth, uint8_t nAuth,
                       bool temRota, uint32_t contador, Sentido s,
                       const uint8_t* extra, size_t nExtra) {
    if (posAuth + nAuth + 2 != n) return false;
    uint8_t calc[2];
    assinar(aes, b, posAuth, temRota, contador, s, extra, nExtra, calc, nAuth);
    uint8_t dif = 0;
    for (uint8_t i = 0; i < nAuth; i++) dif |= (uint8_t)(calc[i] ^ b[posAuth + i]);
    return dif == 0;
}

uint32_t achaContador(const Aes128& aes, const uint8_t* b, size_t n, size_t posAuth, uint8_t nAuth,
                      bool temRota, uint32_t ultimo, Sentido s) {
    for (uint32_t k = 1; k <= JANELA; k++) {
        uint32_t c = ultimo + k;
        if (c == CONTADOR_FIXO) continue;
        if (confereAssinatura(aes, b, n, posAuth, nAuth, temRota, c, s)) return c;
    }
    return 0;
}

// ---- separacao e repetidora ---------------------------------------------------
size_t separar(const uint8_t* b, size_t n, Sentido s, const DriverInfo* drv, bool rssi,
               size_t* consumido, uint8_t* rssiOut) {
    if (consumido) *consumido = 0;
    if (n < 5) return 0;
    size_t achou = 0;
    int t = tamQuadro(b, n, s, drv);
    if (t >= 5 && (size_t)t <= n && crc16(b, (size_t)t) == 0) achou = (size_t)t;
    for (size_t L = 5; !achou && L <= n; L++)
        if (crc16(b, L) == 0) achou = L;
    if (!achou) { if (consumido) *consumido = n; return 0; }
    size_t c = achou;
    if (rssi && c < n) { if (rssiOut) *rssiOut = b[c]; c++; }
    if (consumido) *consumido = c;
    return achou;
}

bool repetir(uint8_t* b, size_t n, uint8_t meuEndereco) {
    if (n < 6 || !(b[0] & 0x20)) return false;
    uint8_t rota = b[2];
    if (rota & 0x80) return false;
    if ((rota & 0x1F) != (meuEndereco & 0x1F)) return false;
    b[2] = (uint8_t)(rota | 0x80);
    uint16_t c = crc16(b, n - 2);
    b[n - 2] = (uint8_t)(c & 0xFF);
    b[n - 1] = (uint8_t)(c >> 8);
    return true;
}

// ---- protecao e duplicados ----------------------------------------------------
bool Protecao::invalida(uint32_t agora) {
    invalidas++;
    marcas[pos] = agora;
    pos = (uint8_t)((pos + 1) % LIMITE);
    if (n < LIMITE) n++;
    if (n < LIMITE) return false;
    uint32_t maisAntiga = marcas[pos];
    if ((uint32_t)(agora - maisAntiga) <= JANELA_MS && !emProtecao(agora)) {
        ativa = true;
        ate = agora + DURACAO_MS;
        n = 0;                                 // recomeca a contagem
        return true;
    }
    return false;
}

bool Protecao::emProtecao(uint32_t agora) {
    if (ativa && (int32_t)(agora - ate) >= 0) ativa = false;
    return ativa;
}

void Duplicados::guardaResposta(const uint8_t* r, size_t n) {
    if (n > MAX_QUADRO) { nResposta = 0; return; }
    memcpy(resposta, r, n);
    nResposta = (uint8_t)n;
}

// ---- mensagens ----------------------------------------------------------------
static void poe16(uint8_t* p, uint16_t v) { p[0] = (uint8_t)(v >> 8); p[1] = (uint8_t)v; }
static uint16_t le16(const uint8_t* p) { return (uint16_t)((p[0] << 8) | p[1]); }
static void poe32(uint8_t* p, uint32_t v) { p[0] = (uint8_t)(v >> 24); p[1] = (uint8_t)(v >> 16); p[2] = (uint8_t)(v >> 8); p[3] = (uint8_t)v; }
static uint32_t le32(const uint8_t* p) { return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) | ((uint32_t)p[2] << 8) | p[3]; }

void feedbackDados(const Feedback& f, Quadro& q) {
    q.dados[0] = f.bis;
    q.dados[1] = f.bos;
    q.dados[2] = (uint8_t)(((f.motivo & 0x1F) << 3) | (f.biMudou ? 4 : 0) | (f.boMudou ? 2 : 0) | (f.bitDriver ? 1 : 0));
    uint8_t nc = f.nCauda > 4 ? 4 : f.nCauda;
    memcpy(q.dados + 3, f.cauda, nc);
    q.ndados = (uint8_t)(3 + nc);
}

bool feedbackLer(const Quadro& q, const DriverInfo* drv, Feedback& f) {
    if (q.ndados < 3) return false;
    if (drv && q.ndados != 3 + drv->cauda) return false;
    f.bis = q.dados[0];
    f.bos = q.dados[1];
    f.motivo = (uint8_t)(q.dados[2] >> 3);
    f.biMudou = (q.dados[2] & 4) != 0;
    f.boMudou = (q.dados[2] & 2) != 0;
    f.bitDriver = (q.dados[2] & 1) != 0;
    f.nCauda = (uint8_t)(q.ndados - 3 > 4 ? 4 : q.ndados - 3);
    memcpy(f.cauda, q.dados + 3, f.nCauda);
    return true;
}

void pivoAngulo(Feedback& f, uint16_t ang) {
    if (ang > SEM_ANGULO) ang = SEM_ANGULO;
    f.cauda[0] = (uint8_t)(ang >> 1);
    f.bitDriver = (ang & 1) != 0;
    f.nCauda = 1;
}

uint16_t pivoAnguloLer(const Feedback& f) {
    if (f.nCauda < 1) return SEM_ANGULO;
    return (uint16_t)((f.cauda[0] << 1) | (f.bitDriver ? 1 : 0));
}

void ordemDados(const OrdemPivo& o, Quadro& q) {
    uint8_t* d = q.dados;
    d[0] = o.mascara;
    d[1] = (uint8_t)(o.percentimetro & 0x7F);
    d[2] = (uint8_t)(((o.modo & 3) << 6) | ((o.graus >> 6) & 0x3F));
    d[3] = (uint8_t)(((o.graus & 0x3F) << 2) | ((o.canhaoDesliga >> 7) & 3));
    d[4] = (uint8_t)(((o.canhaoDesliga & 0x7F) << 1) | ((o.canhaoLiga >> 8) & 1));
    d[5] = (uint8_t)(o.canhaoLiga & 0xFF);
    d[6] = o.esperaPressao;
    d[7] = o.perdaPressao;
    d[8] = o.quedaTensao;
    q.ndados = 9;
}

bool ordemLer(const Quadro& q, OrdemPivo& o) {
    if (q.ndados != 9) return false;
    const uint8_t* d = q.dados;
    o.mascara = d[0];
    o.percentimetro = (uint8_t)(d[1] & 0x7F);
    o.modo = (uint8_t)(d[2] >> 6);
    o.graus = (uint16_t)(((d[2] & 0x3F) << 6) | (d[3] >> 2));
    o.canhaoDesliga = (uint16_t)(((d[3] & 3) << 7) | (d[4] >> 1));
    o.canhaoLiga = (uint16_t)(((d[4] & 1) << 8) | d[5]);
    o.esperaPressao = d[6];
    o.perdaPressao = d[7];
    o.quedaTensao = d[8];
    return true;
}

bool ordemValida(const OrdemPivo& o) {
    return o.percentimetro <= 100 && o.modo <= PARADA_ATE_ANGULO && o.graus <= 4095 &&
           o.canhaoDesliga <= 359 && o.canhaoLiga <= 359 &&
           o.esperaPressao <= 240 && o.perdaPressao <= 60 && o.quedaTensao <= 20;
}

void leituras15Dados(const Leituras15& l, Quadro& q) {
    uint8_t* d = q.dados;
    d[0] = l.semLeitura ? 0x80 : 0;
    d[1] = l.bis;
    d[2] = l.bos;
    poe16(d + 3, (uint16_t)l.p);
    poe16(d + 5, (uint16_t)l.q);
    d[7] = (uint8_t)l.fp;
    poe32(d + 8, l.eDireta);
    poe32(d + 12, l.eReversa);
    q.ndados = 16;
}

bool leituras15Ler(const Quadro& q, Leituras15& l) {
    if (q.ndados != 16) return false;
    const uint8_t* d = q.dados;
    l.semLeitura = (d[0] & 0x80) != 0;
    l.bis = d[1];
    l.bos = d[2];
    l.p = (int16_t)le16(d + 3);
    l.q = (int16_t)le16(d + 5);
    l.fp = (int8_t)d[7];
    l.eDireta = le32(d + 8);
    l.eReversa = le32(d + 12);
    return true;
}

void tensaoCorrenteDados(const TensaoCorrente& t, Quadro& q) {
    uint8_t* d = q.dados;
    d[0] = t.semLeitura ? 0x80 : 0;
    for (int i = 0; i < 3; i++) poe16(d + 1 + 2 * i, t.v[i]);
    for (int i = 0; i < 3; i++) poe16(d + 7 + 2 * i, t.i[i]);
    q.ndados = 13;
}

bool tensaoCorrenteLer(const Quadro& q, TensaoCorrente& t) {
    if (q.ndados != 13) return false;
    const uint8_t* d = q.dados;
    t.semLeitura = (d[0] & 0x80) != 0;
    for (int i = 0; i < 3; i++) t.v[i] = le16(d + 1 + 2 * i);
    for (int i = 0; i < 3; i++) t.i[i] = le16(d + 7 + 2 * i);
    return true;
}

bool wifiDados(const Wifi& w, Quadro& q) {
    size_t nl = w.conectar ? strnlen(w.nome, 33) : 0;
    size_t pl = w.conectar ? strnlen(w.senha, 64) : 0;
    if (nl > 32 || pl > 63 || (w.conectar && nl == 0)) return false;
    uint8_t* d = q.dados;
    size_t k = 0;
    d[k++] = w.conectar ? 1 : 0;
    d[k++] = (uint8_t)nl;
    memcpy(d + k, w.nome, nl); k += nl;
    d[k++] = (uint8_t)pl;
    memcpy(d + k, w.senha, pl); k += pl;
    q.ndados = (uint8_t)k;
    return true;
}

bool wifiLer(const Quadro& q, Wifi& w) {
    if (q.ndados < 3) return false;
    const uint8_t* d = q.dados;
    size_t nl = d[1];
    if (nl > 32 || 2 + nl >= q.ndados) return false;
    size_t pl = d[2 + nl];
    if (pl > 63 || 3 + nl + pl != q.ndados) return false;
    w.conectar = d[0] == 1;
    memcpy(w.nome, d + 2, nl); w.nome[nl] = 0;
    memcpy(w.senha, d + 3 + nl, pl); w.senha[pl] = 0;
    return !w.conectar || nl > 0;
}

void identPerguntaDados(uint16_t desafio, Quadro& q) {
    poe16(q.dados, desafio);
    q.ndados = 2;
}

bool identPerguntaLer(const Quadro& q, uint16_t& desafio) {
    if (q.ndados != 2) return false;
    desafio = le16(q.dados);
    return true;
}

void identRespostaDados(const IdentResposta& r, Quadro& q) {
    uint8_t* d = q.dados;
    d[0] = r.protocolo; d[1] = r.fwMaior; d[2] = r.fwMenor;
    d[3] = r.driver; d[4] = r.driverVersao; d[5] = r.hardware;
    poe32(d + 6, r.contTmSl);
    poe32(d + 10, r.contSlTm);
    q.ndados = 14;
}

bool identRespostaLer(const Quadro& q, IdentResposta& r) {
    if (q.ndados != 14) return false;
    const uint8_t* d = q.dados;
    r.protocolo = d[0]; r.fwMaior = d[1]; r.fwMenor = d[2];
    r.driver = d[3]; r.driverVersao = d[4]; r.hardware = d[5];
    r.contTmSl = le32(d + 6);
    r.contSlTm = le32(d + 10);
    return true;
}

bool sequenciaReservada(const uint8_t* b, size_t n) {
    return n >= 4 && b[0] == 0xC0 && b[1] == 0xC1 && b[2] == 0xC2 && b[3] == 0xC3;
}

}  // namespace lnx
