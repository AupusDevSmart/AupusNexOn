// lora_sessao — implementacao. Ver lora_sessao.h.
#include "lora_sessao.h"
#include <string.h>

namespace lnx {

// ============================================================ Escravo
void Escravo::inicia(const ConfigEscravo& c, const uint8_t chave[16], uint32_t tmslGravado, uint32_t sltmGravado) {
    cfg = c;
    aes.chave(chave);
    // Contadores so' sobem: ao reiniciar, +64 sobre o gravado (§11). Recepcao tambem,
    // para um pacote antigo gravado nunca valer; a TM ressincroniza pela identificacao.
    ultimoTmSl = tmslGravado ? contadorAoIniciar(tmslGravado) : 0;
    contSlTm = sltmGravado ? contadorAoIniciar(sltmGravado) : 0;
    gravadoTmSl_ = ultimoTmSl;
    gravadoSlTm_ = contSlTm;
    nUltimo_ = 0;
    prot = Protecao();
    dup = Duplicados();
}

bool Escravo::deveGravar() {
    if (ultimoTmSl - gravadoTmSl_ >= 64 || contSlTm - gravadoSlTm_ >= 64) {
        gravadoTmSl_ = ultimoTmSl;
        gravadoSlTm_ = contSlTm;
        return true;
    }
    return false;
}

Recebido Escravo::receber(const uint8_t* b, size_t n, uint32_t agora) {
    Recebido r;
    if (n < 5 || n > MAX_QUADRO || crc16(b, n) != 0) return r;
    if ((b[0] >> 6) != (cfg.rede & 3)) return r;

    // Repetidora: a rota aponta para mim e ainda nao foi repetido (qualquer sentido).
    memcpy(r.saida, b, n);
    if (repetir(r.saida, n, cfg.ton)) { r.nSaida = n; r.acao = A_REPASSAR; return r; }

    uint8_t ton = (uint8_t)(b[0] & 0x1F);
    if (ton != cfg.ton && ton != END_TODAS) return r;
    // Com rota, so' vale a copia ja repetida: a copia direta gastaria o contador e a
    // repetida chegaria depois como assinatura invalida (contaria para o modo de protecao).
    if ((b[0] & 0x20) && !(b[2] & 0x80)) return r;

    size_t pa = 0; uint8_t na = 0;
    if (ler(b, n, TM_SL, driverInfo(cfg.driver), r.q, &pa, &na) != E_OK) return r;
    // Rota aprendida para o alarme: o mesmo caminho por onde a TM chega.
    rota = r.q.rep ? (uint8_t)(r.q.rota & 0x1F) : 0;
    uint8_t cod = r.q.codigo;
    if (ton == END_TODAS && cod != C_PARAR) return r;          // 31 so' para o Parar

    // Reenvio da TM (mesmos bytes) em ate 10 s: nao executa de novo.
    if (nUltimo_ == n && memcmp(ultimo_, b, n) == 0 && (uint32_t)(agora - tUltimo_) <= Duplicados::JANELA_MS) {
        if (cod == C_PARAR) { r.acao = A_EXECUTAR; return r; }   // Parar: sempre executado
        if (dup.nResposta) { memcpy(r.saida, dup.resposta, dup.nResposta); r.nSaida = dup.nResposta; r.acao = A_REENVIAR; }
        return r;
    }

    // Assinatura
    if (cod == C_IDENT) {
        if (!confereAssinatura(aes, b, n, pa, na, r.q.rep, CONTADOR_FIXO, TM_SL)) {
            r.assinaturaInvalida = true; r.entrouProtecao = prot.invalida(agora); return r;
        }
        r.acao = A_IDENTIFICAR;                                  // so' leitura: sem contador
        return r;
    }
    if (ton == END_TODAS) {
        if (!confereAssinatura(aes, b, n, pa, na, r.q.rep, CONTADOR_FIXO, TM_SL)) {
            r.assinaturaInvalida = true; r.entrouProtecao = prot.invalida(agora); return r;
        }
        r.acao = A_EXECUTAR;                                     // aceito mesmo repetido
        return r;
    }
    uint32_t c = achaContador(aes, b, n, pa, na, r.q.rep, ultimoTmSl, TM_SL);
    if (!c) { r.assinaturaInvalida = true; r.entrouProtecao = prot.invalida(agora); return r; }
    ultimoTmSl = c;
    memcpy(ultimo_, b, n); nUltimo_ = n; tUltimo_ = agora;

    if (prot.emProtecao(agora) && Protecao::recusa(cod)) {
        dup.anota(r.q.seq, cod, agora);
        r.acao = A_RECUSAR;
        return r;
    }
    if (cod != C_PARAR && dup.repetido(r.q.seq, cod, agora)) {
        if (dup.nResposta) { memcpy(r.saida, dup.resposta, dup.nResposta); r.nSaida = dup.nResposta; r.acao = A_REENVIAR; }
        return r;
    }
    dup.anota(r.q.seq, cod, agora);
    r.acao = A_EXECUTAR;
    return r;
}

size_t Escravo::assina_(Quadro& q, uint32_t contador, const uint8_t* extra, size_t nExtra, uint8_t* out, size_t cap) {
    q.rede = cfg.rede;
    q.ton = cfg.ton;
    return montar(q, SL_TM, &aes, contador, out, cap, nullptr, extra, nExtra);
}

size_t Escravo::responder(const Quadro& pedido, Quadro& resp, uint8_t* out, size_t cap) {
    resp.seq = pedido.seq;
    resp.rep = pedido.rep;
    resp.rota = pedido.rep ? (uint8_t)(pedido.rota & 0x1F) : 0;  // volta pela mesma repetidora
    size_t n = assina_(resp, ++contSlTm, nullptr, 0, out, cap);
    if (n && dup.seq == pedido.seq && dup.codigo == pedido.codigo) dup.guardaResposta(out, n);
    return n;
}

size_t Escravo::responderIdent(const Quadro& pedido, uint8_t* out, size_t cap) {
    uint16_t desafio = 0;
    if (!identPerguntaLer(pedido, desafio)) return 0;
    IdentResposta ir;
    ir.fwMaior = cfg.fwMaior; ir.fwMenor = cfg.fwMenor;
    ir.driver = cfg.driver; ir.driverVersao = cfg.driverVersao; ir.hardware = cfg.hardware;
    ir.contTmSl = ultimoTmSl; ir.contSlTm = contSlTm;
    Quadro r;
    r.codigo = C_IDENT;
    r.seq = pedido.seq;
    r.rep = pedido.rep;
    r.rota = pedido.rep ? (uint8_t)(pedido.rota & 0x1F) : 0;
    identRespostaDados(ir, r);
    uint8_t ex[2] = { (uint8_t)(desafio >> 8), (uint8_t)desafio };
    return assina_(r, CONTADOR_FIXO, ex, 2, out, cap);
}

size_t Escravo::alarme(const Feedback& f, uint8_t* out, size_t cap) {
    Quadro q;
    q.codigo = C_ALARME;
    q.seq = seqAlarme_;
    seqAlarme_ = (uint8_t)((seqAlarme_ + 1) & 7);
    q.rep = rota != 0;
    q.rota = rota;
    feedbackDados(f, q);
    return assina_(q, ++contSlTm, nullptr, 0, out, cap);
}

// ============================================================ Mestre
void Mestre::inicia(uint8_t rede_, const uint8_t chave[16]) {
    rede = rede_;
    aes.chave(chave);
    for (auto& t : tons) t = EstadoTon();
    nFila_ = 0;
    emCurso_ = false;
}

void Mestre::cadastra(uint8_t ton, uint8_t driver, uint32_t contGravado) {
    if (ton == 0 || ton >= MAX_TONS) return;
    EstadoTon& t = tons[ton];
    t.ativa = true;
    t.driver = driver;
    t.contTmSl = contGravado ? contadorAoIniciar(contGravado) : 0;
}

bool Mestre::enfileira(const Pedido& p) {
    if (p.ton >= MAX_TONS && p.ton != END_TODAS) return false;
    if (p.q.codigo == C_WIFI) return false;   // bloqueado ate existir verificacao de assinatura do OTA
    if (p.q.codigo != C_IDENT) {
        const DriverInfo* d = p.ton == END_TODAS ? nullptr : driverInfo(tons[p.ton].driver);
        int td = tamDados(p.q.codigo, TM_SL, d);
        if (td < 0 || td != p.q.ndados) return false;   // pedido mal formado nunca vai ao ar
    }
    if (nFila_ >= FILA) {
        if (p.prio != P_PARAR) return false;
        nFila_--;                                   // Parar nunca fica de fora: sai o ultimo
    }
    uint8_t i = nFila_;
    while (i > 0 && fila_[i - 1].prio > p.prio) { fila_[i] = fila_[i - 1]; i--; }
    fila_[i] = p;
    nFila_++;
    return true;
}

void Mestre::identificar(uint8_t ton, uint16_t desafio, uint32_t id, uint8_t prio) {
    if (ton == 0 || ton >= MAX_TONS) return;
    tons[ton].desafio = desafio;
    Pedido p;
    p.prio = prio;
    p.ton = ton;
    p.id = id;
    p.q.codigo = C_IDENT;
    identPerguntaDados(desafio, p.q);
    enfileira(p);
}

size_t Mestre::monta_(Pedido& p, uint8_t* out, size_t cap) {
    Quadro& q = p.q;
    q.rede = rede;
    q.ton = p.ton;
    uint32_t contador = CONTADOR_FIXO;
    if (p.ton == END_TODAS) {
        q.seq = 0; q.rep = false; q.rota = 0;
    } else {
        EstadoTon& t = tons[p.ton];
        t.seq = (uint8_t)((t.seq + 1) & 7);
        q.seq = t.seq;
        q.rep = t.rota != 0;
        q.rota = t.rota;
        if (q.codigo != C_IDENT) contador = ++t.contTmSl;
    }
    return montar(q, TM_SL, &aes, contador, out, cap);
}

size_t Mestre::tick(uint32_t agora, uint8_t* out, size_t cap, SaidaMestre* ev) {
    if (ev) *ev = SaidaMestre();
    if (emCurso_) {
        // Parar passa na frente: a transacao em curso volta para a fila.
        if (nFila_ && fila_[0].prio == P_PARAR && atual_.prio != P_PARAR) {
            Pedido volta = atual_;
            emCurso_ = false;
            enfileira(volta);
        } else if ((uint32_t)(agora - tEnvio_) >= ESPERA_MS) {
            if (tentativas_ < TENTATIVAS) {
                tentativas_++;
                tEnvio_ = agora;
                if (nBytes_ > cap) return 0;
                memcpy(out, bytes_, nBytes_);              // mesmos bytes (mesmo contador)
                return nBytes_;
            }
            emCurso_ = false;
            if (atual_.ton < MAX_TONS) {
                EstadoTon& t = tons[atual_.ton];
                if (t.semResposta < 255) t.semResposta++;
                t.semComunicacao = true;                   // 1 + 3 tentativas sem resposta
            }
            if (ev) { ev->ev = EV_SEM_RESPOSTA; ev->ton = atual_.ton; ev->id = atual_.id; ev->q = atual_.q; }
            return 0;
        } else {
            return 0;
        }
    }
    if (!nFila_) return 0;
    atual_ = fila_[0];
    for (uint8_t i = 1; i < nFila_; i++) fila_[i - 1] = fila_[i];
    nFila_--;
    nBytes_ = monta_(atual_, bytes_, sizeof(bytes_));
    if (!nBytes_ || nBytes_ > cap) return 0;
    // Parar para todas nao tem resposta: nao abre transacao.
    if (atual_.ton == END_TODAS) { memcpy(out, bytes_, nBytes_); return nBytes_; }
    emCurso_ = true;
    tentativas_ = 0;
    tEnvio_ = agora;
    memcpy(out, bytes_, nBytes_);
    return nBytes_;
}

SaidaMestre Mestre::receber(const uint8_t* b, size_t n, uint32_t agora) {
    SaidaMestre s;
    if (n < 5 || n > MAX_QUADRO || crc16(b, n) != 0) return s;
    if ((b[0] >> 6) != (rede & 3)) return s;
    uint8_t ton = (uint8_t)(b[0] & 0x1F);
    if (ton == 0 || ton >= MAX_TONS || !tons[ton].ativa) return s;
    if ((b[0] & 0x20) && !(b[2] & 0x80)) return s;          // so' a copia ja repetida
    EstadoTon& t = tons[ton];
    size_t pa = 0; uint8_t na = 0;
    Quadro q;
    if (ler(b, n, SL_TM, driverInfo(t.driver), q, &pa, &na) != E_OK) {
        // Driver ainda desconhecido: a identificacao tem tamanho fixo e vale sem driver.
        if ((b[1] & 0x1F) != C_IDENT || ler(b, n, SL_TM, nullptr, q, &pa, &na) != E_OK) return s;
    }
    s.ton = ton;

    if (q.codigo == C_IDENT) {
        uint8_t ex[2] = { (uint8_t)(t.desafio >> 8), (uint8_t)t.desafio };
        if (!confereAssinatura(aes, b, n, pa, na, q.rep, CONTADOR_FIXO, SL_TM, ex, 2)) { s.ev = EV_INVALIDO; return s; }
        IdentResposta r;
        if (!identRespostaLer(q, r)) return s;
        t.contTmSl = r.contTmSl;            // proximo envio = contador da SL + 1
        t.ultimoSlTm = r.contSlTm;
        t.driver = r.driver;
        t.semResposta = 0;
        t.semComunicacao = false;
        if (emCurso_ && atual_.ton == ton && atual_.q.codigo == C_IDENT) { emCurso_ = false; s.id = atual_.id; }
        s.ev = EV_IDENT; s.q = q; s.ident = r;
        return s;
    }

    // Alarme repetido (mesmo seq em 10 s): ja tratado.
    if (q.codigo == C_ALARME && q.seq == t.ultAlarmeSeq && (uint32_t)(agora - t.tUltAlarme) <= Duplicados::JANELA_MS)
        return s;

    uint32_t c = achaContador(aes, b, n, pa, na, q.rep, t.ultimoSlTm, SL_TM);
    if (!c) { s.ev = EV_INVALIDO; return s; }
    t.ultimoSlTm = c;
    t.semResposta = 0;
    t.semComunicacao = false;

    if (q.codigo == C_ALARME) {
        t.ultAlarmeSeq = q.seq;
        t.tUltAlarme = agora;
        s.ev = EV_ALARME; s.q = q;
        return s;
    }
    if (emCurso_ && atual_.ton == ton && atual_.q.seq == q.seq) {
        emCurso_ = false;
        s.ev = EV_RESPOSTA; s.id = atual_.id; s.q = q;
        return s;
    }
    return s;      // resposta atrasada (transacao ja encerrada): descartada
}

}  // namespace lnx
