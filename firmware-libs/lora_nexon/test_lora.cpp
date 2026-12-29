// Testes no host da lib lora_nexon — Protocolo LoRa NexON, revisao 16.
//   g++ -std=c++17 -O2 -Wall -Wextra -o test_lora test_lora.cpp lora_nexon.cpp && ./test_lora
#include "lora_nexon.h"
#include <stdio.h>
#include <string.h>
#include <vector>
#include <string>

using namespace lnx;

static int falhas = 0, total = 0;
#define CHECK(cond, msg) do { total++; if (cond) printf("ok   %s\n", msg); else { falhas++; printf("FALHOU %s  (%s:%d)\n", msg, __FILE__, __LINE__); } } while (0)

static std::vector<uint8_t> hex(const char* s) {
    std::vector<uint8_t> v;
    unsigned x;
    while (*s) {
        while (*s == ' ') s++;
        if (!*s) break;
        sscanf(s, "%2x", &x);
        v.push_back((uint8_t)x);
        s += 2;
    }
    return v;
}

static bool igual(const uint8_t* a, size_t na, const std::vector<uint8_t>& b) {
    return na == b.size() && memcmp(a, b.data(), na) == 0;
}

static const uint8_t AUTH1[2] = {0x5A, 0x00};
static const uint8_t AUTH2[2] = {0x5A, 0x3C};

static Quadro cab(uint8_t ton, uint8_t seq, uint8_t codigo) {
    Quadro q; q.ton = ton; q.seq = seq; q.codigo = codigo; return q;
}

// Monta com assinatura ilustrativa (5A / 5A 3C) e compara com o hexa da spec.
static bool confereExemplo(const Quadro& q, Sentido s, const char* esperado) {
    uint8_t out[MAX_QUADRO];
    const uint8_t* a = tamAssinatura(q.codigo, s) == 2 ? AUTH2 : AUTH1;
    size_t n = montar(q, s, nullptr, 0, out, sizeof(out), a);
    bool ok = igual(out, n, hex(esperado));
    if (!ok) { printf("     montado:"); for (size_t i = 0; i < n; i++) printf(" %02X", out[i]); printf("\n"); }
    return ok;
}

int main() {
    const DriverInfo* PIVO = driverInfo(DRV_PIVO);
    const DriverInfo* BOMBA = driverInfo(DRV_BOMBEAMENTO);

    // ---------------- CRC (§19) ----------------
    CHECK(crc16((const uint8_t*)"123456789", 9) == 0x4B37, "CRC16 Modbus de 123456789 = 4B37");

    // ---------------- AES / CMAC (FIPS-197 e RFC 4493) ----------------
    {
        Aes128 a; auto k = hex("000102030405060708090a0b0c0d0e0f"); a.chave(k.data());
        auto p = hex("00112233445566778899aabbccddeeff"); a.cifra(p.data());
        CHECK(p == hex("69c4e0d86a7b0430d8cdb78070b4c55a"), "AES-128 FIPS-197 C.1");
    }
    {
        Aes128 a; auto k = hex("2b7e151628aed2a6abf7158809cf4f3c"); a.chave(k.data());
        auto m = hex("6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e5130c81c46a35ce411e5fbc1191a0a52eff69f2445df4f9b17ad2b417be66c3710");
        uint8_t t[16];
        cmac(a, m.data(), 0, t);  CHECK(igual(t, 16, hex("bb1d6929e95937287fa37d129b756746")), "CMAC RFC 4493 exemplo 1 (vazio)");
        cmac(a, m.data(), 16, t); CHECK(igual(t, 16, hex("070a16b46b4d4144f79bdd9dd04a287c")), "CMAC RFC 4493 exemplo 2 (16 B)");
        cmac(a, m.data(), 40, t); CHECK(igual(t, 16, hex("dfa66747de9ae63030ca32611497c827")), "CMAC RFC 4493 exemplo 3 (40 B)");
        cmac(a, m.data(), 64, t); CHECK(igual(t, 16, hex("51f0bebf7e3b9d92fc49741779363cfe")), "CMAC RFC 4493 exemplo 4 (64 B)");
    }

    // ---------------- exemplos da spec (§18), bit a bit ----------------
    {
        Quadro q = cab(11, 1, 16);
        OrdemPivo o; o.mascara = 0x76; o.percentimetro = 50; o.modo = PARADA_PERCORRER; o.graus = 360;
        o.canhaoDesliga = 70; o.canhaoLiga = 100; o.esperaPressao = 48; o.perdaPressao = 15; o.quedaTensao = 5;
        ordemDados(o, q);
        CHECK(confereExemplo(q, TM_SL, "0B 30 76 32 05 A0 8C 64 30 0F 05 5A 3C 55 38"), "ordem de irrigacao pivo 11 (15 B)");
        OrdemPivo l; CHECK(ordemLer(q, l) && l.graus == 360 && l.canhaoDesliga == 70 && l.canhaoLiga == 100 && l.percentimetro == 50, "ordem: ida e volta");
        CHECK(ordemValida(o), "ordem valida");
        OrdemPivo r = o; r.esperaPressao = 241; CHECK(!ordemValida(r), "espera de pressao > 240 = invalida (motivo 6)");
        r = o; r.canhaoLiga = 360; CHECK(!ordemValida(r), "canhao em 360 = invalida");
    }
    {
        Quadro q = cab(21, 1, C_ACIONAR); q.dados[0] = 0x01; q.ndados = 1;
        CHECK(confereExemplo(q, TM_SL, "15 21 01 5A 3C 48 8E"), "acionar saidas PUMP-11 (7 B)");
    }
    {
        Quadro q = cab(11, 2, C_CONSULTA);
        CHECK(confereExemplo(q, TM_SL, "0B 43 5A B1 09"), "consulta SL-P11 (5 B)");
        Quadro p = cab(21, 4, C_PARAR);
        CHECK(confereExemplo(p, TM_SL, "15 82 5A 80 9F"), "parar PUMP-11 (5 B)");
    }
    {
        Quadro q = cab(11, 2, C_FEEDBACK);
        Feedback f; f.bis = 0x37; f.bos = 0x76; f.motivo = 0; f.biMudou = true; pivoAngulo(f, 201);
        feedbackDados(f, q);
        CHECK(confereExemplo(q, SL_TM, "0B 44 37 76 05 64 5A FB F2"), "feedback do pivo 201 graus (9 B)");
        Feedback l; CHECK(feedbackLer(q, PIVO, l) && pivoAnguloLer(l) == 201 && l.biMudou && !l.boMudou, "feedback pivo: ida e volta");
    }
    {
        Quadro q = cab(21, 4, C_FEEDBACK);
        Feedback f; f.bis = 0x02; f.bos = 0x00; f.motivo = MOT_COMANDO; f.boMudou = true;
        feedbackDados(f, q);
        CHECK(confereExemplo(q, SL_TM, "15 84 02 00 0A 5A 75 E3"), "feedback do pump parado (8 B)");
    }
    {
        Quadro q = cab(11, 1, C_ALARME);
        Feedback f; f.bis = 0x03; f.bos = 0x00; f.motivo = MOT_PIVO_SEGURANCA; f.biMudou = true; f.boMudou = true; pivoAngulo(f, 215);
        feedbackDados(f, q);
        CHECK(confereExemplo(q, SL_TM, "0B 25 03 00 9F 6B 5A 7D D0"), "alarme ativo SL-P11 215 graus (9 B)");
    }
    {
        Quadro q = cab(21, 2, C_CONSULTA_LEIT); q.dados[0] = 0; q.ndados = 1;
        CHECK(confereExemplo(q, TM_SL, "15 46 00 5A 65 C6"), "consulta de leituras tipo 0");
        Quadro q1 = cab(21, 3, C_CONSULTA_LEIT); q1.dados[0] = 1; q1.ndados = 1;
        CHECK(confereExemplo(q1, TM_SL, "15 66 01 5A 65 9C"), "consulta de leituras tipo 1");
    }
    {
        Quadro q = cab(21, 2, 16);
        Leituras15 l; l.bis = 0x02; l.bos = 0x01; l.p = 530; l.q = 244; l.fp = 91; l.eDireta = 1254305; l.eReversa = 0;
        leituras15Dados(l, q);
        CHECK(confereExemplo(q, SL_TM, "15 50 00 02 01 02 12 00 F4 5B 00 13 23 A1 00 00 00 00 5A E9 4D"), "leituras de 15 s (21 B)");
        Leituras15 r; CHECK(leituras15Ler(q, r) && r.p == 530 && r.eDireta == 1254305 && r.fp == 91, "leituras 15 s: ida e volta");
        Leituras15 neg; neg.p = -123; neg.fp = -85; Quadro qn = cab(21, 0, 16); leituras15Dados(neg, qn);
        Leituras15 rn; CHECK(leituras15Ler(qn, rn) && rn.p == -123 && rn.fp == -85, "leituras 15 s: valores negativos (s16, s8)");
    }
    {
        Quadro q = cab(21, 3, 17);
        TensaoCorrente t; t.v[0] = 2205; t.v[1] = 2210; t.v[2] = 2198; t.i[0] = 852; t.i[1] = 847; t.i[2] = 861;
        tensaoCorrenteDados(t, q);
        CHECK(confereExemplo(q, SL_TM, "15 71 00 08 9D 08 A2 08 96 03 54 03 4F 03 5D 5A B7 54"), "tensao e corrente (18 B)");
    }
    {
        Quadro q = cab(11, 1, C_WIFI);
        Wifi w; w.conectar = true; strcpy(w.nome, "NexON-Campo"); strcpy(w.senha, "12345678");
        CHECK(wifiDados(w, q), "wifi: monta");
        CHECK(confereExemplo(q, TM_SL, "0B 27 01 0B 4E 65 78 4F 4E 2D 43 61 6D 70 6F 08 31 32 33 34 35 36 37 38 5A 6B 67"), "conectar a internet (27 B)");
        Wifi r; CHECK(wifiLer(q, r) && strcmp(r.nome, "NexON-Campo") == 0 && strcmp(r.senha, "12345678") == 0, "wifi: ida e volta");
        Wifi d; Quadro qd = cab(11, 2, C_WIFI); CHECK(wifiDados(d, qd) && qd.ndados == 3, "wifi: desconectar = 3 bytes de dados (8 B no ar)");
    }
    {
        Quadro q = cab(11, 1, C_IDENT); identPerguntaDados(0xA31C, q);
        CHECK(confereExemplo(q, TM_SL, "0B 3F A3 1C 5A F5 0C"), "identificacao, pergunta (7 B)");
        Quadro r = cab(11, 1, C_IDENT);
        IdentResposta ir; ir.fwMaior = 1; ir.fwMenor = 0; ir.driver = DRV_PIVO; ir.driverVersao = 1; ir.hardware = 2;
        ir.contTmSl = 4804; ir.contSlTm = 2330;
        identRespostaDados(ir, r);
        CHECK(confereExemplo(r, SL_TM, "0B 3F 01 01 00 01 01 02 00 00 12 C4 00 00 09 1A 5A B6 4A"), "identificacao, resposta (19 B)");
    }

    // ---------------- leitura e tamanhos ----------------
    {
        auto b = hex("0B 30 76 32 05 A0 8C 64 30 0F 05 5A 3C 55 38");
        Quadro q; size_t pa; uint8_t na;
        CHECK(ler(b.data(), b.size(), TM_SL, PIVO, q, &pa, &na) == E_OK && q.codigo == 16 && q.ton == 11 && na == 2 && pa == 11, "ler ordem (assinatura de 2 B na posicao 11)");
        CHECK(ler(b.data(), b.size(), TM_SL, nullptr, q, &pa, &na) == E_CODIGO, "codigo do driver sem driver = desconhecido");
        b[3] ^= 1;
        CHECK(ler(b.data(), b.size(), TM_SL, PIVO, q, &pa, &na) == E_CRC, "byte trocado = CRC invalido");
        auto p = hex("15 84 02 00 0A 5A 75 E3");
        CHECK(ler(p.data(), p.size(), SL_TM, BOMBA, q, &pa, &na) == E_OK, "feedback do pump com driver bombeamento");
        CHECK(ler(p.data(), p.size(), SL_TM, PIVO, q, &pa, &na) == E_TAMANHO, "feedback de 8 B com driver pivo = tamanho errado");
        auto w = hex("0B 27 01 0B 4E 65 78 4F 4E 2D 43 61 6D 70 6F 08 31 32 33 34 35 36 37 38 5A 6B 67");
        CHECK(tamQuadro(w.data(), 4, TM_SL, nullptr) == 0, "wifi: tamanho ainda nao sabido com 4 bytes");
        CHECK(tamQuadro(w.data(), w.size(), TM_SL, nullptr) == 27, "wifi: tamanho pelos campos");
    }

    // ---------------- separacao de pacotes juntados ----------------
    {
        auto a = hex("0B 44 37 76 05 64 5A FB F2");
        auto b = hex("15 84 02 00 0A 5A 75 E3");
        std::vector<uint8_t> j = a; j.insert(j.end(), b.begin(), b.end());
        size_t cons; uint8_t rssi = 0;
        size_t n1 = separar(j.data(), j.size(), SL_TM, nullptr, false, &cons, &rssi);
        CHECK(n1 == 9 && cons == 9, "separar: 1o pacote pelo CRC (driver desconhecido)");
        size_t n2 = separar(j.data() + cons, j.size() - cons, SL_TM, BOMBA, false, &cons, &rssi);
        CHECK(n2 == 8, "separar: 2o pacote pelo tamanho do driver");
        std::vector<uint8_t> r = a; r.push_back(0xB4); r.insert(r.end(), b.begin(), b.end()); r.push_back(0xC8);
        n1 = separar(r.data(), r.size(), SL_TM, PIVO, true, &cons, &rssi);
        CHECK(n1 == 9 && cons == 10 && rssi == 0xB4, "separar com RSSI (perfil B): byte de RSSI fora do CRC");
        n2 = separar(r.data() + cons, r.size() - cons, SL_TM, BOMBA, true, &cons, &rssi);
        CHECK(n2 == 8 && rssi == 0xC8, "separar com RSSI: 2o pacote");
        uint8_t lixo[6] = {1, 2, 3, 4, 5, 6};
        CHECK(separar(lixo, 6, SL_TM, nullptr, false, &cons, &rssi) == 0 && cons == 6, "separar: lixo e' descartado");
    }

    // ---------------- assinatura real, contador, repetidora ----------------
    Aes128 aes; { auto k = hex("000102030405060708090a0b0c0d0e0f"); aes.chave(k.data()); }
    Aes128 outra; { auto k = hex("0f0e0d0c0b0a09080706050403020100"); outra.chave(k.data()); }
    {
        Quadro q = cab(21, 1, C_ACIONAR); q.dados[0] = 1; q.ndados = 1;
        uint8_t b[MAX_QUADRO]; size_t n = montar(q, TM_SL, &aes, 1000, b, sizeof(b));
        Quadro l; size_t pa; uint8_t na;
        CHECK(ler(b, n, TM_SL, nullptr, l, &pa, &na) == E_OK && na == 2, "acionar real: 2 B de assinatura");
        CHECK(achaContador(aes, b, n, pa, na, false, 995, TM_SL) == 1000, "janela: contador 5 a frente e' aceito");
        CHECK(achaContador(aes, b, n, pa, na, false, 992, TM_SL) == 1000, "janela: 8 a frente e' aceito");
        CHECK(achaContador(aes, b, n, pa, na, false, 991, TM_SL) == 0, "janela: 9 a frente e' recusado");
        CHECK(achaContador(aes, b, n, pa, na, false, 1000, TM_SL) == 0, "pacote repetido (contador ja usado) e' recusado");
        CHECK(achaContador(outra, b, n, pa, na, false, 995, TM_SL) == 0, "chave de outra instalacao e' recusada");
        CHECK(achaContador(aes, b, n, pa, na, false, 995, SL_TM) == 0, "sentido trocado e' recusado");
        b[pa - 1] ^= 1; uint16_t c = crc16(b, n - 2); b[n - 2] = (uint8_t)c; b[n - 1] = (uint8_t)(c >> 8);
        CHECK(achaContador(aes, b, n, pa, na, false, 995, TM_SL) == 0, "mascara alterada (CRC refeito) e' recusada");
    }
    {
        Quadro q = cab(21, 1, C_ACIONAR); q.rep = true; q.rota = 11; q.dados[0] = 1; q.ndados = 1;
        uint8_t b[MAX_QUADRO]; size_t n = montar(q, TM_SL, &aes, 50, b, sizeof(b));
        CHECK(!repetir(b, n, 12), "repetidora: rota para outra TON nao repassa");
        CHECK(repetir(b, n, 11), "repetidora: repassa quando a rota aponta para ela");
        CHECK((b[2] & 0x80) && crc16(b, n) == 0, "repetidora: liga 'ja repetido' e refaz o CRC");
        CHECK(!repetir(b, n, 11), "repetidora: nao repassa de novo");
        Quadro l; size_t pa; uint8_t na;
        CHECK(ler(b, n, TM_SL, nullptr, l, &pa, &na) == E_OK && achaContador(aes, b, n, pa, na, true, 49, TM_SL) == 50,
              "assinatura continua valida depois da repetidora (sem a chave)");
    }
    {
        Quadro q = cab(END_TODAS, 0, C_PARAR);
        uint8_t b[MAX_QUADRO]; size_t n = montar(q, TM_SL, &aes, CONTADOR_FIXO, b, sizeof(b));
        Quadro l; size_t pa; uint8_t na;
        CHECK(ler(b, n, TM_SL, nullptr, l, &pa, &na) == E_OK && l.ton == 31 &&
              confereAssinatura(aes, b, n, pa, na, false, CONTADOR_FIXO, TM_SL), "parar para todas: contador fixo 0");
    }
    {
        uint16_t desafio = 0xA31C;
        uint8_t ex[2] = {0xA3, 0x1C};
        Quadro r = cab(11, 1, C_IDENT); IdentResposta ir; ir.driver = DRV_PIVO; ir.contTmSl = 77; ir.contSlTm = 88;
        identRespostaDados(ir, r);
        uint8_t b[MAX_QUADRO]; size_t n = montar(r, SL_TM, &aes, CONTADOR_FIXO, b, sizeof(b), nullptr, ex, 2);
        Quadro l; size_t pa; uint8_t na;
        CHECK(ler(b, n, SL_TM, nullptr, l, &pa, &na) == E_OK &&
              confereAssinatura(aes, b, n, pa, na, false, CONTADOR_FIXO, SL_TM, ex, 2), "identificacao: resposta assinada com o desafio");
        uint8_t ex2[2] = {0xA3, 0x1D};
        CHECK(!confereAssinatura(aes, b, n, pa, na, false, CONTADOR_FIXO, SL_TM, ex2, 2), "identificacao: resposta gravada nao serve para outro desafio");
        (void)desafio;
    }

    // ---------------- persistencia do contador ----------------
    CHECK(contadorGravar(128) && !contadorGravar(129), "grava a cada 64 pacotes");
    CHECK(contadorAoIniciar(128) == 192, "ao reiniciar soma 64");

    // ---------------- modo de protecao ----------------
    {
        Protecao p; uint32_t t = 1000; bool entrou = false;
        for (int i = 0; i < 19; i++) entrou |= p.invalida(t += 1000);
        CHECK(!entrou && !p.emProtecao(t), "19 invalidas: ainda nao protege");
        CHECK(p.invalida(t += 1000) && p.emProtecao(t), "20a invalida em 5 min: entra no modo de protecao");
        CHECK(Protecao::recusa(C_ACIONAR) && Protecao::recusa(16) && !Protecao::recusa(C_PARAR) &&
              !Protecao::recusa(C_CONSULTA) && !Protecao::recusa(C_IDENT), "protecao recusa 1 e 16–30, nunca Parar/Consulta/Identificacao");
        CHECK(p.emProtecao(t + 9 * 60000) && !p.emProtecao(t + 10 * 60000), "protecao dura 10 min");
        Protecao lenta; uint32_t u = 0; bool e2 = false;
        for (int i = 0; i < 40; i++) e2 |= lenta.invalida(u += 20000);
        CHECK(!e2, "invalidas espalhadas (1 a cada 20 s) nao ativam");
    }

    // ---------------- duplicados ----------------
    {
        Duplicados d; d.anota(3, C_ACIONAR, 5000);
        CHECK(d.repetido(3, C_ACIONAR, 14000), "mesmo seq e codigo em 9 s = repeticao");
        CHECK(!d.repetido(3, C_ACIONAR, 16000), "depois de 10 s conta como nova");
        CHECK(!d.repetido(4, C_ACIONAR, 6000) && !d.repetido(3, C_CONSULTA, 6000), "seq ou codigo diferente = nova");
    }

    // ---------------- sequencia reservada do E220 ----------------
    {
        uint8_t r[4] = {0xC0, 0xC1, 0xC2, 0xC3};
        CHECK(sequenciaReservada(r, 4), "C0 C1 C2 C3 e' reservada");
        Quadro q = cab(0, 6, 1); q.rede = 3; q.dados[0] = 0xC2; q.ndados = 1;
        uint8_t b[MAX_QUADRO]; size_t n = montar(q, TM_SL, nullptr, 0, b, sizeof(b), AUTH2);
        CHECK(b[0] == 0xC0 && b[1] == 0xC1 && n > 3, "so' um quadro para a TON 0 na rede 3 comecaria com C0 C1 (a TM nunca envia para 0)");
    }

    printf("\n%d/%d testes ok\n", total - falhas, total);
    return falhas ? 1 : 0;
}
