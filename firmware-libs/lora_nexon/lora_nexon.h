// ============================================================================
// lora_nexon — Protocolo LoRa NexON (protocolo 1, revisao 16, 29/12/2026).
// Spec: service-nexon/arquivos/NexON Protocolo LoRa pivo (3).md
//
// C++ PURO (sem Arduino): compila no host (test_lora.cpp) e no ESP32.
// Esta lib so' monta, confere e decide. Quem fala com o E220, grava NVS,
// aciona saidas e publica no MQTT e' o glue de cada firmware.
//
// Partes:
//   crc16 (Modbus) · AES-128 + AES-CMAC (RFC 4493) · montagem e leitura de quadros
//   · tamanho esperado por codigo/sentido/driver · separacao de pacotes juntados
//   · repetidora · janela de contador · modo de protecao · duplicados
//   · mensagens universais e dos drivers pivo (1) e bombeamento (2).
// ============================================================================
#ifndef LORA_NEXON_H
#define LORA_NEXON_H

#include <stdint.h>
#include <stddef.h>

namespace lnx {

const uint8_t VERSAO_PROTOCOLO = 1;
const size_t MAX_QUADRO = 120;        // codigo 7 com nome 32 + senha 63 = 103 (+ rota + RSSI)
const uint8_t END_TM = 0;
const uint8_t END_TODAS = 31;

// ---- codigos (§1) -----------------------------------------------------------
enum Codigo : uint8_t {
    C_ACIONAR = 1, C_PARAR = 2, C_CONSULTA = 3, C_FEEDBACK = 4, C_ALARME = 5,
    C_CONSULTA_LEIT = 6, C_WIFI = 7, C_RADIO = 9,      // 9 reservado
    C_DRV_16 = 16, C_DRV_17 = 17,
    C_IDENT = 31,
};
inline bool codigoDriver(uint8_t c) { return c >= 16 && c <= 30; }

enum Sentido : uint8_t { TM_SL = 0, SL_TM = 1 };

// ---- drivers (§1, §6–§8) ----------------------------------------------------
enum DriverId : uint8_t { DRV_DESCONHECIDO = 0, DRV_PIVO = 1, DRV_BOMBEAMENTO = 2 };

// Tamanho dos dados (sem cabecalho, rota, assinatura e CRC) de cada codigo 16..30
// por sentido; -1 = codigo nao existe no driver. cauda = bytes apos o motivo no feedback.
struct DriverInfo {
    uint8_t id;
    uint8_t cauda;
    int8_t tmsl[15];
    int8_t sltm[15];
};
const DriverInfo* driverInfo(uint8_t id);        // nullptr se desconhecido

// ---- motivos (§6) -----------------------------------------------------------
enum Motivo : uint8_t {
    MOT_NENHUM = 0, MOT_COMANDO = 1, MOT_FALTA_TENSAO = 2, MOT_REINICIO = 3, MOT_REINICIOS = 4,
    MOT_CONDICAO_PARTIDA = 5, MOT_ORDEM_INVALIDA = 6, MOT_FALHA_ACIONAMENTO = 7, MOT_LOCAL = 8,
    MOT_SEM_TM = 9, MOT_WIFI_SEM_INTERNET = 10, MOT_WIFI_SEM_REDE = 11, MOT_WIFI_SENHA = 12,
    MOT_FALHA_ATUALIZACAO = 13, MOT_AUTENTICACAO = 14, MOT_PROTECAO = 15,
    // pivo (16–31)
    MOT_PIVO_CONCLUIDA = 16, MOT_PIVO_QUEDA_PRESSAO = 17, MOT_PIVO_PRESSAO_NAO_SUBIU = 18,
    MOT_PIVO_SEGURANCA = 19, MOT_PIVO_ORDEM_SUBSTITUIDA = 20, MOT_PIVO_FALHA_ENCODER = 21,
};

// ---- CRC16 Modbus (A001, inicio FFFF) ---------------------------------------
uint16_t crc16(const uint8_t* d, size_t n);

// ---- AES-128 (so' cifra) + AES-CMAC (RFC 4493) ------------------------------
struct Aes128 {
    uint8_t rk[176];
    void chave(const uint8_t k[16]);
    void cifra(uint8_t bloco[16]) const;
};
void cmac(const Aes128& aes, const uint8_t* msg, size_t n, uint8_t out[16]);

// ---- quadro -----------------------------------------------------------------
struct Quadro {
    uint8_t rede = 0;         // rede local 0–3
    bool rep = false;         // existe byte de rota
    uint8_t ton = 0;          // 0 TM · 1–30 · 31 todas
    uint8_t seq = 0;          // 0–7
    uint8_t codigo = 0;       // 1–31
    uint8_t rota = 0;         // byte de rota (bit 7 ja repetido · bits 4–0 repetidora)
    uint8_t dados[MAX_QUADRO];
    uint8_t ndados = 0;
};

// Bytes de assinatura do quadro (§2): 2 nos TM→SL de codigo 1 e 16–30; 1 nos demais.
uint8_t tamAssinatura(uint8_t codigo, Sentido s);

// Tamanho dos dados por codigo/sentido. Codigo 7 depende do conteudo (use tamQuadro).
// Devolve -1 se desconhecido (driver nao informado, codigo inexistente).
int tamDados(uint8_t codigo, Sentido s, const DriverInfo* drv);

// Tamanho total esperado a partir dos bytes ja recebidos (n >= 2; para o codigo 7
// precisa dos campos de tamanho). 0 = ainda nao da para saber; -1 = desconhecido.
int tamQuadro(const uint8_t* b, size_t n, Sentido s, const DriverInfo* drv);

// Contador usado na assinatura do Parar para todas e da identificacao (§2, §10).
const uint32_t CONTADOR_FIXO = 0;

// Assinatura (§11): CMAC(chave, bytes anteriores com bit 7 da rota em 0 || contador BE32
// || sentido || extra) truncado. "extra" = desafio da identificacao (resposta).
void assinar(const Aes128& aes, const uint8_t* q, size_t nAntes, bool temRota, uint32_t contador,
             Sentido s, const uint8_t* extra, size_t nExtra, uint8_t* out, uint8_t nOut);

// Monta o quadro completo. aes == nullptr => usa authFixa (testes / exemplos da spec).
// Devolve o tamanho (0 se nao coube).
size_t montar(const Quadro& q, Sentido s, const Aes128* aes, uint32_t contador,
              uint8_t* out, size_t cap, const uint8_t* authFixa = nullptr,
              const uint8_t* extra = nullptr, size_t nExtra = 0);

enum Erro : uint8_t { E_OK = 0, E_CURTO, E_CRC, E_TAMANHO, E_AUTENTICACAO, E_ENDERECO, E_CODIGO };

// Le cabecalho e dados (CRC e tamanho conferidos, assinatura NAO). Guarda a posicao
// da assinatura em *posAuth e o tamanho em *nAuth.
Erro ler(const uint8_t* b, size_t n, Sentido s, const DriverInfo* drv, Quadro& q,
         size_t* posAuth, uint8_t* nAuth);

// Confere a assinatura com o contador dado.
bool confereAssinatura(const Aes128& aes, const uint8_t* b, size_t n, size_t posAuth, uint8_t nAuth,
                       bool temRota, uint32_t contador, Sentido s,
                       const uint8_t* extra = nullptr, size_t nExtra = 0);

// Separacao de pacotes (§3): o E220 pode juntar dois pacotes no mesmo silencio de UART.
// Acha o primeiro quadro em b[0..n): pelo tamanho esperado quando da; senao pelo menor
// prefixo (>= 5) com CRC valido. rssi = perfil B (1 byte de RSSI depois de cada pacote).
// Devolve o tamanho do quadro (sem o RSSI) ou 0. *consumido = bytes a descartar.
size_t separar(const uint8_t* b, size_t n, Sentido s, const DriverInfo* drv, bool rssi,
               size_t* consumido, uint8_t* rssiOut);

// Repetidora (§14): repassa se a rota aponta para mim e "ja repetido" = 0.
// Liga o bit, refaz o CRC (a assinatura nao muda). Devolve true se deve transmitir b.
bool repetir(uint8_t* b, size_t n, uint8_t meuEndereco);

// ---- janela de contador (§11) -----------------------------------------------
// Quem recebe aceita os 8 valores seguintes ao ultimo valido.
const uint8_t JANELA = 8;
// Procura o contador que valida a assinatura em ultimo+1 .. ultimo+JANELA. 0 = nenhum.
uint32_t achaContador(const Aes128& aes, const uint8_t* b, size_t n, size_t posAuth, uint8_t nAuth,
                      bool temRota, uint32_t ultimo, Sentido s);

// Persistencia: grava a cada 64; ao reiniciar, soma 64 ao gravado. So' sobe.
inline bool contadorGravar(uint32_t c) { return (c & 63u) == 0; }
inline uint32_t contadorAoIniciar(uint32_t gravado) { return gravado + 64u; }

// ---- modo de protecao (§11) -------------------------------------------------
struct Protecao {
    static const uint8_t LIMITE = 20;
    static const uint32_t JANELA_MS = 5u * 60u * 1000u;
    static const uint32_t DURACAO_MS = 10u * 60u * 1000u;
    uint32_t marcas[LIMITE] = {0};
    uint8_t n = 0, pos = 0;
    bool ativa = false;
    uint32_t ate = 0;
    uint32_t invalidas = 0;                   // total desde o boot (motivo 14)
    // Registra assinatura invalida; devolve true se ENTROU no modo agora.
    bool invalida(uint32_t agora);
    bool emProtecao(uint32_t agora);
    // Codigo recusado em protecao (1 e 16–30, TM → SL)?
    static bool recusa(uint8_t codigo) { return codigo == C_ACIONAR || codigoDriver(codigo); }
};

// ---- duplicados (§15) -------------------------------------------------------
// Mesmo seq e codigo em ate 10 s = repeticao: nao executa e reenvia a ultima resposta.
struct Duplicados {
    static const uint32_t JANELA_MS = 10000;
    uint8_t seq = 0xFF, codigo = 0xFF;
    uint32_t quando = 0;
    uint8_t resposta[MAX_QUADRO];
    uint8_t nResposta = 0;
    bool repetido(uint8_t s, uint8_t c, uint32_t agora) const {
        return s == seq && c == codigo && (uint32_t)(agora - quando) <= JANELA_MS;
    }
    void anota(uint8_t s, uint8_t c, uint32_t agora) { seq = s; codigo = c; quando = agora; nResposta = 0; }
    void guardaResposta(const uint8_t* r, size_t n);
};

// ---- mensagens --------------------------------------------------------------
// Feedback / alarme (codigos 4 e 5)
struct Feedback {
    uint8_t bis = 0, bos = 0, motivo = 0;
    bool biMudou = false, boMudou = false, bitDriver = false;
    uint8_t cauda[4] = {0};
    uint8_t nCauda = 0;
};
void feedbackDados(const Feedback& f, Quadro& q);
bool feedbackLer(const Quadro& q, const DriverInfo* drv, Feedback& f);
// Pivo: angulo 0–359, 511 = sem leitura (cauda = bits 8–1, bit do driver = bit 0)
void pivoAngulo(Feedback& f, uint16_t ang);
uint16_t pivoAnguloLer(const Feedback& f);
const uint16_t SEM_ANGULO = 511;

// Ordem de irrigacao (pivo, codigo 16, TM → SL)
enum ModoParada : uint8_t { PARADA_PERCORRER = 0, PARADA_VAI_VOLTA = 1, PARADA_ATE_ANGULO = 2 };
struct OrdemPivo {
    uint8_t mascara = 0;          // BOs que participam
    uint8_t percentimetro = 0;    // 0–100
    uint8_t modo = PARADA_PERCORRER;
    uint16_t graus = 0;           // 0–4095
    uint16_t canhaoDesliga = 0;   // 0–359 (0 e 0 = canhao a volta toda)
    uint16_t canhaoLiga = 0;
    uint8_t esperaPressao = 0;    // 0 padrao · 1–240 × 2,5 s
    uint8_t perdaPressao = 0;     // 0 padrao · 1–60 s
    uint8_t quedaTensao = 0;      // 0 padrao · 1–20 s
};
void ordemDados(const OrdemPivo& o, Quadro& q);
bool ordemLer(const Quadro& q, OrdemPivo& o);
// Limites fixos (§7): fora deles a ordem e' invalida (motivo 6).
bool ordemValida(const OrdemPivo& o);

// Leituras de 15 s (bombeamento, codigo 16, SL → TM)
struct Leituras15 {
    bool semLeitura = false;
    uint8_t bis = 0, bos = 0;
    int16_t p = 0, q = 0;         // 0,1 kW / 0,1 kvar
    int8_t fp = 0;                // 0,01
    uint32_t eDireta = 0, eReversa = 0;   // 0,1 kWh
};
void leituras15Dados(const Leituras15& l, Quadro& q);
bool leituras15Ler(const Quadro& q, Leituras15& l);

// Tensao e corrente (bombeamento, codigo 17, SL → TM)
struct TensaoCorrente {
    bool semLeitura = false;
    uint16_t v[3] = {0, 0, 0};    // 0,1 V
    uint16_t i[3] = {0, 0, 0};    // 0,1 A
};
void tensaoCorrenteDados(const TensaoCorrente& t, Quadro& q);
bool tensaoCorrenteLer(const Quadro& q, TensaoCorrente& t);

// Conectar a internet (codigo 7, TM → SL)
struct Wifi {
    bool conectar = false;
    char nome[33] = {0};
    char senha[64] = {0};
};
bool wifiDados(const Wifi& w, Quadro& q);
bool wifiLer(const Quadro& q, Wifi& w);

// Identificacao (codigo 31)
struct IdentResposta {
    uint8_t protocolo = VERSAO_PROTOCOLO;
    uint8_t fwMaior = 0, fwMenor = 0;
    uint8_t driver = 0, driverVersao = 0, hardware = 0;   // hardware: 1 v1 (6/6) · 2 v2 (8/8)
    uint32_t contTmSl = 0, contSlTm = 0;
};
void identPerguntaDados(uint16_t desafio, Quadro& q);
bool identPerguntaLer(const Quadro& q, uint16_t& desafio);
void identRespostaDados(const IdentResposta& r, Quadro& q);
bool identRespostaLer(const Quadro& q, IdentResposta& r);

// Comeco de quadro que o E220 (troca de modo por software) trataria como comando.
bool sequenciaReservada(const uint8_t* b, size_t n);

}  // namespace lnx

#endif
