// ============================================================================
// lora_sessao — regras de sessao do Protocolo LoRa NexON (revisao 16) sobre lora_nexon.
//   Escravo: o que a SL faz com cada pacote recebido (endereco, assinatura, janela de
//            contador, duplicados, modo de protecao, repetidora) e como assina a resposta.
//   Mestre:  contadores e seq por TON, conferencia das respostas, alarme duplicado,
//            ressincronizacao pela identificacao e escalonador (§15: uma transacao
//            por vez, prioridades, 3 s de espera, ate 3 reenvios).
// C++ puro. Tempo em ms (millis()). Sem alocacao dinamica.
//
// Decisoes de implementacao (a spec nao fixa):
//  - Reenvio da TM = os MESMOS bytes (mesmo contador). A SL reconhece o quadro identico
//    ao ultimo aceito em ate 10 s e reenvia a resposta guardada (Parar executa de novo).
//  - Identificacao: pergunta e resposta assinadas com o contador fixo 0; a resposta inclui
//    o desafio da pergunta nos dados assinados.
//  - Quadro com rota: o destino (SL ou TM) so' aceita a copia ja repetida (bit 7 = 1);
//    a copia direta e' ignorada para nao gastar o contador duas vezes.
//  - Parar passa na frente: a transacao em curso volta para a fila e o Parar sai no
//    mesmo tick.
//  - Para a SL, o endereco e' conferido primeiro (quadros de outras TONs so' interessam
//    para a repetidora); depois CRC → tamanho → assinatura, como na §3.
// ============================================================================
#ifndef LORA_SESSAO_H
#define LORA_SESSAO_H

#include "lora_nexon.h"

namespace lnx {

// ---------------------------------------------------------------- Escravo (SL)
struct ConfigEscravo {
    uint8_t rede = 0;
    uint8_t ton = 1;               // 1–30
    uint8_t driver = DRV_PIVO;
    uint8_t driverVersao = 1;
    uint8_t hardware = 2;          // 1 v1 (6/6) · 2 v2 (8/8)
    uint8_t fwMaior = 1, fwMenor = 0;
    bool rssi = false;             // perfil B
};

enum Acao : uint8_t {
    A_NADA = 0,          // ignorar (outra TON, invalido, lixo)
    A_EXECUTAR,          // comando novo e valido: executar e responder (responder())
    A_REENVIAR,          // repeticao: transmitir saida[] (resposta guardada), sem executar
    A_REPASSAR,          // repetidora: transmitir saida[] (quadro com "ja repetido")
    A_RECUSAR,           // valido, mas recusado pelo modo de protecao: responder com motivo 15
    A_IDENTIFICAR,       // pergunta de identificacao valida: responderIdent(desafio)
};

struct Recebido {
    Acao acao = A_NADA;
    Quadro q;                      // quadro lido (A_EXECUTAR / A_RECUSAR / A_IDENTIFICAR)
    uint8_t saida[MAX_QUADRO];     // A_REENVIAR / A_REPASSAR
    size_t nSaida = 0;
    bool assinaturaInvalida = false;   // contada para o motivo 14
    bool entrouProtecao = false;       // entrou no modo agora (alerta ao NexON)
};

class Escravo {
public:
    ConfigEscravo cfg;
    Aes128 aes;
    uint32_t ultimoTmSl = 0;       // ultimo contador valido recebido da TM
    uint32_t contSlTm = 0;         // ultimo contador usado para enviar
    uint8_t rota = 0;              // repetidora por onde a TM chega (0 = direto); usada no alarme
    Protecao prot;
    Duplicados dup;

    void inicia(const ConfigEscravo& c, const uint8_t chave[16], uint32_t tmslGravado, uint32_t sltmGravado);
    // Contadores a gravar na NVS (a cada 64); o glue chama depois de cada envio/recepcao.
    bool deveGravar();

    Recebido receber(const uint8_t* b, size_t n, uint32_t agora);

    // Monta a resposta a q (mesmo seq). Codigo 4 = feedback; driver codes = leituras.
    size_t responder(const Quadro& pedido, Quadro& resp, uint8_t* out, size_t cap);
    size_t responderIdent(const Quadro& pedido, uint8_t* out, size_t cap);
    // Alarme ativo (codigo 5), seq proprio. Reenvio: mesmos bytes (o glue guarda).
    size_t alarme(const Feedback& f, uint8_t* out, size_t cap);

private:
    uint8_t ultimo_[MAX_QUADRO];
    size_t nUltimo_ = 0;
    uint32_t tUltimo_ = 0;
    uint8_t seqAlarme_ = 0;
    uint32_t gravadoTmSl_ = 0, gravadoSlTm_ = 0;
    size_t assina_(Quadro& q, uint32_t contador, const uint8_t* extra, size_t nExtra, uint8_t* out, size_t cap);
};

// ---------------------------------------------------------------- Mestre (TM)
const uint8_t MAX_TONS = 31;

struct EstadoTon {
    bool ativa = false;
    uint8_t driver = DRV_DESCONHECIDO;
    uint32_t contTmSl = 0;         // ultimo contador usado para enviar a esta TON
    uint32_t ultimoSlTm = 0;       // ultimo contador valido recebido dela
    uint8_t seq = 0;
    uint8_t rota = 0;              // 0 = direto; senao endereco da repetidora
    uint8_t semResposta = 0;       // transacoes seguidas sem resposta
    bool semComunicacao = false;
    uint8_t ultAlarmeSeq = 0xFF;
    uint32_t tUltAlarme = 0;
    uint16_t desafio = 0;          // identificacao em curso
};

// Prioridades (§15)
enum Prioridade : uint8_t {
    P_PARAR = 1, P_ALARME = 2, P_ORDEM = 3, P_PARTIDA = 4, P_OPERACAO = 5, P_TENSAO = 6, P_PARADO = 7,
};

struct Pedido {
    uint8_t prio = P_PARADO;
    uint8_t ton = 0;
    Quadro q;                      // seq/rota preenchidos pelo Mestre
    uint32_t id = 0;               // do glue (para avisar o NexON)
};

enum EventoMestre : uint8_t {
    EV_NADA = 0,
    EV_RESPOSTA,          // resposta valida ao pedido em curso (q = resposta, id = pedido)
    EV_ALARME,            // alarme ativo novo (q) — a TM deve tratar (Parar ao pump etc.)
    EV_SEM_RESPOSTA,      // pedido esgotou as tentativas (id); TON pode ter virado "sem comunicacao"
    EV_IDENT,             // identificacao valida: contadores ressincronizados
    EV_INVALIDO,          // quadro com CRC ok mas assinatura/contador invalido
};

struct SaidaMestre {
    EventoMestre ev = EV_NADA;
    uint8_t ton = 0;
    uint32_t id = 0;
    Quadro q;
    IdentResposta ident;
};

class Mestre {
public:
    static const uint32_t ESPERA_MS = 3000;
    static const uint8_t TENTATIVAS = 3;          // reenvios depois do 1o envio
    static const uint8_t FILA = 24;

    uint8_t rede = 0;
    bool rssi = false;
    Aes128 aes;
    EstadoTon tons[MAX_TONS];

    void inicia(uint8_t rede_, const uint8_t chave[16]);
    void cadastra(uint8_t ton, uint8_t driver, uint32_t contGravado = 0);

    // Enfileira; Parar passa na frente (prioridade 1). Devolve false se a fila encheu.
    bool enfileira(const Pedido& p);
    size_t naFila() const { return nFila_; }

    // Chamar sempre: devolve bytes a transmitir agora (envio novo ou reenvio) e,
    // por *ev, um EV_SEM_RESPOSTA quando esgota.
    size_t tick(uint32_t agora, uint8_t* out, size_t cap, SaidaMestre* ev);

    // Pacote recebido do radio (ja separado).
    SaidaMestre receber(const uint8_t* b, size_t n, uint32_t agora);

    // Pergunta de identificacao (codigo 31) para a TON, com desafio dado pelo glue (aleatorio).
    void identificar(uint8_t ton, uint16_t desafio, uint32_t id = 0, uint8_t prio = P_PARADO);

    bool emTransacao() const { return emCurso_; }

private:
    Pedido fila_[FILA];
    uint8_t nFila_ = 0;
    bool emCurso_ = false;
    Pedido atual_;
    uint8_t bytes_[MAX_QUADRO];
    size_t nBytes_ = 0;
    uint8_t tentativas_ = 0;
    uint32_t tEnvio_ = 0;
    size_t monta_(Pedido& p, uint8_t* out, size_t cap);
};

}  // namespace lnx

#endif
