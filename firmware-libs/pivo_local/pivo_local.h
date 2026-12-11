// ============================================================================
// pivo_local — maquina de estados do PIVO na TON slave (sequencia local, sem internet).
// Spec: arquivos/Spec NexON - Automacao do pivo (protocolo e firmware).md (v1.0, 11/11/2026)
//       + decisoes do usuario em 12/11/2026 (docs/IOT-PIVO-TON-LOCAL.md).
//
// C++ PURO (sem Arduino): compila no host (test_pivo.cpp) e no ESP32 dentro do
// firmware gerado. Quem le as BI, aciona reles, roda o ciclo do percentimetro,
// publica e guarda NVS e' o glue (glue/pivo.cpp) — esta lib so' decide.
// Fonte canonica: AupusNexOn/firmware-libs/pivo_local/. Os geradores (V1 e V2)
// embutem uma COPIA identica (tools/sync-pivo-lib.mjs --check confere).
//
// Saidas: BO1 bombeamento, BO2 valvula, BO3 direita, BO4 esquerda, BO5 percentimetro, BO6 canhao.
// Entradas SEMANTICAS (polaridade ja' resolvida pelo glue):
//   pressao (BI1, 1 = ok) · tensao (BI2, 1 = ok) · gir_dir/gir_esq (BI3/BI4, retorno do sentido)
//   seguranca (BI5, 1 = ok; 0 ou sem sinal = atuou) · canhao (BI6, retorno do canhao)
// Angulo: valor BRUTO do encoder, 0..359 (a calibracao fica no app).
// ============================================================================
#ifndef PIVO_LOCAL_H
#define PIVO_LOCAL_H

#include <stdint.h>
#include <stddef.h>

namespace pivo {

// Etapa (spec 7.3): parado · aguardando_pressao (partida: pressao ou giro) · girando
enum Estado : uint8_t { PARADO = 0, PARTINDO = 1, GIRANDO = 2 };
const char* estadoNome(Estado e);

// Passo da partida (dentro de PARTINDO)
// P_LIBERA (01/12/2026, Pivo 11): BO "pivo ligado" (libera parte aerea) ja' alta, esperando tensao/seguranca
// P_MORTO / P_AM (10/12/2026, perfil Fockink Supremo): tempo morto antes de religar a parte aerea e
// espera do percentimetro depois da seguranca subir (docs/IOT-PIVO-FOCKINK-SUPREMO.md §6.2/§8).
enum Passo : uint8_t { P_NENHUM = 0, P_PRESSAO = 1, P_GIRO = 2, P_LIBERA = 3, P_MORTO = 4, P_AM = 5 };
const char* passoNome(Passo p);

// Motivo da ultima parada (spec 8.6) + extras desta implementacao (9..)
enum Motivo : uint8_t {
    M_NENHUMA = 0, M_CONCLUIDA = 1, M_COMANDO = 2, M_QUEDA_PRESSAO = 3, M_PRESSAO_NAO_SUBIU = 4,
    M_TENSAO = 5, M_SEGURANCA = 6, M_REINICIO = 7, M_CONDICAO_PARTIDA = 8,
    M_NAO_GIROU = 9,      // o sentido nao confirmou (BI3/BI4) no tempo
    M_LADO_CAIU = 10,     // o retorno do sentido caiu com o pivo girando (parou sem comando)
    M_FALHA_RELES = 11,   // expansor de reles sem controle (glue)
};
const char* motivoNome(uint8_t m);

// Alertas (spec 8.6): bit0 erro de posicao · bit1 falha no canhao · bit2 reinicios repetidos (glue)
enum Alerta : uint8_t { A_ERRO_POSICAO = 1, A_FALHA_CANHAO = 2, A_REINICIOS = 4 };

enum Parada : uint8_t {
    POR_GRAUS = 0,    // graus a percorrer a partir da posicao atual (voltas = 360 x n, no NexON)
    POR_DURACAO = 1,  // PROVISORIO: pivo sem encoder (tempo estimado no NexON) — sai quando houver encoder de teste
};

static const int ID_LEN = 12;

// Perfil do painel do pivo (10/12/2026). PADRAO = sequencia de sempre (BO3/BO4 = sentido, BO5 = ciclo
// ligado/desligado). FOCKINK_SUPREMO (Pivo 11): parte aerea liberada pelo BO "pivo ligado" (K5) JUNTO
// com o sentido (K2/K3), DEPOIS da agua; a seguranca (7KA1) so' existe com a parte aerea liberada; o
// percentimetro e' o fio AM (XC1): pulso de 1 s a cada T = 1,95 + 45,3 x fracao (s) — na direita o
// pulso e' ALTO, na esquerda e' BAIXO; o ciclo comeca com a borda de subida. Medido no CLP em 10/12.
enum Perfil : uint8_t { PERFIL_PADRAO = 0, PERFIL_SUPREMO = 1 };
uint32_t periodoSupremoMs(int16_t pm);                  // T do ciclo do AM (ms) para o permil pm
bool     amSupremo(char dir, int16_t pm, uint32_t t_ms); // estado do AM a t_ms do inicio do ciclo

struct Config {
    bool tem_valvula   = false;   // BO2
    bool tem_canhao    = true;    // BO6
    bool tem_pressao   = true;    // BI1
    bool tem_tensao    = true;    // BI2
    bool tem_gir_dir   = true;    // BI3
    bool tem_gir_esq   = true;    // BI4
    bool tem_seguranca = true;    // BI5
    bool tem_canhao_st = true;    // BI6
    uint32_t espera_pressao_ms  = 60000;    // partida: pressao tem de subir em ate' (sem BI1 = espera fixa)
    uint32_t confirma_giro_ms   = 30000;    // partida: sentido confirmado (BI3/BI4) em ate'
    uint32_t confirma_canhao_ms = 5000;     // canhao ligado sem BI6 por isto -> alerta falha_canhao
    uint32_t tol_pressao_ms     = 0;        // girando: pressao em 0 por isto -> desliga (0 = na hora)
    uint32_t tol_tensao_ms      = 0;        // girando: tensao em 0 por isto -> desliga (0 = na hora)
    uint32_t tol_lado_ms        = 0;        // girando: retorno do sentido em 0 por isto -> desliga
    uint32_t sem_posicao_ms     = 30000;    // sem leitura do encoder por isto -> alerta erro_posicao (nao para)
    uint32_t janela_giro_ms     = 600000;   // "angulo mudando" dentro desta janela
    // Partida com liberacao da parte aerea (glue: so' quando ha' BO "pivo ligado"): o ligar NAO confere
    // tensao/seguranca na hora; espera ate' isto as duas irem a 1 (com a BO ja' alta) antes da bomba.
    // 0 = confere na hora e recusa (condicao_partida), como antes.
    uint32_t espera_libera_ms   = 0;
    // Perfil Fockink Supremo (ver Perfil): espera_libera_ms = prazo da seguranca subir depois de liberar.
    uint8_t  perfil       = PERFIL_PADRAO;
    uint32_t morto_ms     = 16000;     // supremo: parte aerea desligada por isto antes de religar (o CLP espera 16 s)
    uint32_t atraso_am_ms = 3000;      // supremo: seguranca ok -> espera isto -> percentimetro (o CLP espera ~3 s)
    // Agua minima (11/12/2026, Pivo 11): com agua, so' gira depois de a bomba/valvula ficarem ligadas por
    // isto, MESMO com a pressao (BI1) ja' em 1 — paliativo para BI1 que sobe junto com a valvula (RT1).
    // A pressao continua tendo de estar ok ao fim. 0 = gira assim que a pressao sobe (como antes).
    uint32_t agua_min_ms  = 0;
};

static const int MAX_FAIXAS = 4;   // trechos sem canhao por ordem

struct Plano {
    char     id[ID_LEN] = {0};    // id da ordem (8 caracteres)
    char     dir        = 'D';    // 'D' direita | 'E' esquerda
    bool     com_agua   = true;
    int16_t  pm         = 1000;   // percentimetro em permil (0..1000). Sem agua => 1000
    bool     canhao     = false;
    // Trechos sem canhao: dentro de [faixa_de[i], faixa_ate[i]] (graus do encoder 0..359, no sentido
    // crescente; passa pelo 0 quando de > ate) o canhao fica OFF. Ate' MAX_FAIXAS (cabe no LoRa).
    uint8_t  n_faixas   = 0;
    uint16_t faixa_de[MAX_FAIXAS]  = {0};
    uint16_t faixa_ate[MAX_FAIXAS] = {0};
    bool temFaixa() const { return n_faixas > 0; }
    Parada   parada     = POR_GRAUS;
    uint32_t graus      = 360;    // POR_GRAUS (>0)
    uint32_t duracao_s  = 0;      // POR_DURACAO (>0)
};
bool validarPlano(Plano& p, char* motivo, size_t msz);

struct Entradas {
    bool pressao   = false;
    bool tensao    = false;
    bool gir_dir   = false;
    bool gir_esq   = false;
    bool seguranca = false;   // 1 = ok
    bool canhao    = false;
};

struct Saidas {
    bool    bomba   = false;
    bool    valvula = false;
    bool    dir     = false;
    bool    esq     = false;
    bool    canhao  = false;
    int16_t perc_pm = -1;     // BO5: ciclo do percentimetro (glue); -1 = desligado
    bool    libera  = false;  // supremo: BO "pivo ligado" (K5, libera parte aerea). Padrao: o glue usa o estado
};

// Eventos (glue: <base>/pivo/evento na TON com WiFi; o satelite LoRa nao manda).
//   tipo: "ligar" | "passo" | "girando" | "alerta" | "parado"
struct Ouvinte {
    virtual ~Ouvinte() {}
    virtual void aoEvento(const char* tipo, const char* detalhe) = 0;
    virtual void aoMudarEstado(Estado de, Estado para) = 0;
};

class Maquina {
public:
    Maquina(const Config& cfg, Ouvinte* ouv);
    void configurar(const Config& cfg) { _cfg = cfg; }
    const Config& config() const { return _cfg; }

    void tick(uint32_t now_ms, const Entradas& in);
    const Saidas& saidas() const { return _out; }
    void posicao(float graus_bruto, uint32_t now_ms);   // cada leitura boa do encoder (0..359)

    // Comandos. false + motivo quando recusam.
    bool ligar(const Plano& p, uint32_t now_ms, char* motivo, size_t msz);
    void desligar(uint8_t motivo, uint32_t now_ms);     // SEMPRE desliga (tudo LOW, spec 6.6)
    bool ajustarPercentimetro(int16_t pm, char* motivo, size_t msz);
    // n_faixas < 0 = mantem os trechos atuais; 0 = sem trechos; >0 = troca pelos de/ate dados.
    bool ajustarCanhao(bool ligado, int n_faixas, const uint16_t* de, const uint16_t* ate, uint32_t now_ms, char* motivo, size_t msz);
    void marcarMotivo(uint8_t m) { _motivo = m; }       // glue: reinicio (boot)
    void marcarAlerta(uint8_t a) { _alertas |= a; }     // glue: reinicios repetidos (watchdog)
    uint32_t tempoGirandoMs(uint32_t now) const { return _st == PARADO ? 0 : now - _t_ligar; }

    // Observabilidade
    Estado      estado() const { return _st; }
    Passo       passo() const { return _passo; }
    const Plano& plano() const { return _plano; }
    uint8_t     motivo() const { return _motivo; }      // motivo da ultima parada
    uint8_t     alertas() const { return _alertas; }
    bool        temPosicao() const { return _tem_pos; }
    float       angulo() const { return _ang; }
    float       percorrido() const;                     // graus desde a partida (deslocamento liquido, modulo)
    uint32_t    alvo() const { return _plano.parada == POR_GRAUS ? _plano.graus : 0; }
    bool        girando(uint32_t now_ms) const;
    const Entradas& entradas() const { return _in; }
    bool        otaPermitida() const { return _st == PARADO; }

private:
    void _ir(Estado e);
    void _evento(const char* t, const char* d) { if (_ouv) _ouv->aoEvento(t, d); }
    void _acionarLado(uint32_t now);
    void _iniciarPartida(uint32_t now);
    void _entrarGirando(uint32_t now);
    void _avaliarCanhao(uint32_t now);
    bool _canhaoNaFaixaOff() const;
    bool _gir() const { return _plano.dir == 'D' ? _in.gir_dir : _in.gir_esq; }
    bool _temGir() const { return _plano.dir == 'D' ? _cfg.tem_gir_dir : _cfg.tem_gir_esq; }
    bool _queda(bool ok, uint32_t& desde, uint32_t tol, uint32_t now);
    bool _sup() const { return _cfg.perfil == PERFIL_SUPREMO; }

    Config   _cfg;
    Ouvinte* _ouv;
    Estado   _st = PARADO;
    Passo    _passo = P_NENHUM;
    Saidas   _out;
    Entradas _in;
    Plano    _plano;
    uint8_t  _motivo = M_NENHUMA;
    uint8_t  _alertas = 0;
    uint32_t _t_passo = 0;
    uint32_t _t_ligar = 0;
    // posicao
    bool     _tem_pos = false;
    float    _ang = 0;
    uint32_t _t_pos = 0;
    float    _ang_ref = 0;
    uint32_t _t_ang_mudou = 0;
    bool     _ang_mudou_ok = false;
    bool     _contando = false;
    float    _soma = 0;            // soma dos deslocamentos (com sinal); percorrido = |soma|
    // canhao
    uint32_t _t_canhao_sem = 0;    // desde quando o canhao esta' ligado sem BI6 (0 = ok)
    // quedas (0 = ok)
    uint32_t _q_pressao = 0, _q_tensao = 0, _q_lado = 0;
    // supremo: quando a parte aerea foi desligada pela ultima vez (tempo morto)
    bool     _parou_ok = false;
    uint32_t _t_parou = 0;
};

} // namespace pivo

#endif // PIVO_LOCAL_H
