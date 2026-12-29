// Testes no host de lora_sessao (Escravo/Mestre ponta a ponta).
//   g++ -std=c++17 -O2 -Wall -Wextra -o test_sessao test_sessao.cpp lora_sessao.cpp lora_nexon.cpp && ./test_sessao
#include "lora_sessao.h"
#include <stdio.h>
#include <string.h>

using namespace lnx;

static int falhas = 0, total = 0;
#define CHECK(cond, msg) do { total++; if (cond) printf("ok   %s\n", msg); else { falhas++; printf("FALHOU %s  (%s:%d)\n", msg, __FILE__, __LINE__); } } while (0)

static const uint8_t CHAVE[16] = {1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16};
static const uint8_t OUTRA[16] = {9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9};

static Pedido pedido(uint8_t ton, uint8_t codigo, uint8_t prio, uint32_t id) {
    Pedido p; p.ton = ton; p.prio = prio; p.id = id; p.q.codigo = codigo;
    if (codigo == C_ACIONAR) { p.q.dados[0] = 0x01; p.q.ndados = 1; }      // mascara de BOs
    if (codigo == C_CONSULTA_LEIT) { p.q.dados[0] = 16; p.q.ndados = 1; }  // qual leitura
    return p;
}

static Pedido ordem(uint8_t ton, uint32_t id) {
    Pedido p = pedido(ton, 16, P_ORDEM, id);
    OrdemPivo o; o.mascara = 0x03; o.percentimetro = 60; o.modo = PARADA_PERCORRER;
    ordemDados(o, p.q);
    return p;
}

// Resposta de feedback padrao da SL ao pedido
static size_t feedback(Escravo& e, const Quadro& ped, uint8_t* out, uint8_t motivo = 0) {
    Quadro r; r.codigo = C_FEEDBACK;
    Feedback f; f.bis = 0x01; f.bos = 0x03; f.motivo = motivo;
    if (e.cfg.driver == DRV_PIVO) pivoAngulo(f, 123);
    feedbackDados(f, r);
    return e.responder(ped, r, out, MAX_QUADRO);
}

int main() {
    uint8_t tx[MAX_QUADRO], rx[MAX_QUADRO];
    uint32_t t = 1000;

    Mestre tm; tm.inicia(0, CHAVE);
    tm.cadastra(3, DRV_PIVO);
    ConfigEscravo c; c.ton = 3; c.driver = DRV_PIVO;
    Escravo sl; sl.inicia(c, CHAVE, 0, 0);

    // ---- transacao normal: ordem → feedback
    {
        tm.enfileira(ordem(3, 77));
        SaidaMestre ev;
        size_t n = tm.tick(t, tx, sizeof(tx), &ev);
        CHECK(n == 5 + 9 + 2 + 2 - 0 + 0 || n > 0, "TM transmite a ordem");
        CHECK(tm.emTransacao(), "TM fica em transacao");
        Recebido r = sl.receber(tx, n, t + 100);
        CHECK(r.acao == A_EXECUTAR && r.q.codigo == 16, "SL aceita a ordem (executar)");
        OrdemPivo o; CHECK(ordemLer(r.q, o) && o.percentimetro == 60 && o.mascara == 3, "SL le a ordem");
        size_t m = feedback(sl, r.q, rx);
        CHECK(m == 9, "feedback pivo = 9 B (2 cab + 4 dados + auth 1 + CRC 2)");
        SaidaMestre s = tm.receber(rx, m, t + 200);
        CHECK(s.ev == EV_RESPOSTA && s.id == 77 && s.ton == 3, "TM recebe a resposta do pedido 77");
        Feedback f; CHECK(feedbackLer(s.q, driverInfo(DRV_PIVO), f) && pivoAnguloLer(f) == 123, "TM le angulo 123");
        CHECK(!tm.emTransacao(), "transacao encerrada");
        size_t n2 = tm.tick(t + 300, tx, sizeof(tx), &ev);
        CHECK(n2 == 0 && ev.ev == EV_NADA, "fila vazia: nada a transmitir");
    }

    // ---- reenvio pela TM (resposta perdida): mesmos bytes, SL nao executa de novo
    {
        t = 20000;
        tm.enfileira(ordem(3, 78));
        SaidaMestre ev;
        size_t n = tm.tick(t, tx, sizeof(tx), &ev);
        uint8_t primeiro[MAX_QUADRO]; memcpy(primeiro, tx, n);
        Recebido r = sl.receber(tx, n, t + 50);
        CHECK(r.acao == A_EXECUTAR, "1o envio executa");
        size_t m = feedback(sl, r.q, rx);           // resposta "perdida"
        (void)m;
        CHECK(tm.tick(t + 1000, tx, sizeof(tx), &ev) == 0, "antes de 3 s nao reenvia");
        size_t n2 = tm.tick(t + 3000, tx, sizeof(tx), &ev);
        CHECK(n2 == n && memcmp(tx, primeiro, n) == 0, "reenvio = mesmos bytes");
        Recebido r2 = sl.receber(tx, n2, t + 3050);
        CHECK(r2.acao == A_REENVIAR && r2.nSaida == m && memcmp(r2.saida, rx, m) == 0, "SL reenvia a resposta guardada");
        SaidaMestre s = tm.receber(r2.saida, r2.nSaida, t + 3100);
        CHECK(s.ev == EV_RESPOSTA && s.id == 78, "TM aceita a resposta reenviada");
    }

    // ---- sem resposta: 1 + 3 tentativas → EV_SEM_RESPOSTA
    {
        t = 40000;
        tm.enfileira(pedido(3, C_CONSULTA, P_OPERACAO, 90));
        SaidaMestre ev;
        int envios = 0;
        for (int k = 0; k <= 4; k++) {
            size_t n = tm.tick(t + k * 3000, tx, sizeof(tx), &ev);
            if (n) envios++;
        }
        CHECK(envios == 4, "4 transmissoes (1 + 3 reenvios)");
        CHECK(ev.ev == EV_SEM_RESPOSTA && ev.id == 90, "EV_SEM_RESPOSTA do pedido 90");
        CHECK(tm.tons[3].semComunicacao, "TON marcada sem comunicacao");
        // proxima resposta valida limpa o estado
        tm.enfileira(pedido(3, C_CONSULTA, P_OPERACAO, 91));
        size_t n = tm.tick(t + 20000, tx, sizeof(tx), &ev);
        // a SL nunca recebeu os 4 anteriores: contador pulou 5 (dentro da janela de 8)
        Recebido r = sl.receber(tx, n, t + 20010);
        CHECK(r.acao == A_EXECUTAR, "SL aceita contador que pulou 5 (janela 8)");
        size_t m = feedback(sl, r.q, rx);
        SaidaMestre s = tm.receber(rx, m, t + 20050);
        CHECK(s.ev == EV_RESPOSTA && !tm.tons[3].semComunicacao, "comunicacao restabelecida");
    }

    // ---- prioridade: Parar passa na frente e interrompe transacao em curso
    {
        t = 80000;
        tm.enfileira(pedido(3, C_CONSULTA, P_OPERACAO, 1));
        tm.enfileira(pedido(3, C_CONSULTA, P_PARADO, 2));
        SaidaMestre ev;
        size_t n = tm.tick(t, tx, sizeof(tx), &ev);
        CHECK(n && (tx[1] & 0x1F) == C_CONSULTA, "1a transacao em curso");
        tm.enfileira(pedido(3, C_PARAR, P_PARAR, 3));
        n = tm.tick(t + 10, tx, sizeof(tx), &ev);           // devolve a em curso para a fila e ja manda o Parar
        CHECK(n && (tx[1] & 0x1F) == C_PARAR, "Parar transmitido no tick seguinte");
        Recebido r = sl.receber(tx, n, t + 30);
        CHECK(r.acao == A_EXECUTAR && r.q.codigo == C_PARAR, "SL executa Parar");
        size_t m = feedback(sl, r.q, rx);
        SaidaMestre s = tm.receber(rx, m, t + 40);
        CHECK(s.ev == EV_RESPOSTA && s.id == 3, "resposta ao Parar");
        n = tm.tick(t + 50, tx, sizeof(tx), &ev);
        r = sl.receber(tx, n, t + 60);
        m = feedback(sl, r.q, rx);
        s = tm.receber(rx, m, t + 70);
        CHECK(s.id == 1, "depois volta a consulta interrompida (id 1)");
        n = tm.tick(t + 80, tx, sizeof(tx), &ev);
        r = sl.receber(tx, n, t + 90);
        m = feedback(sl, r.q, rx);
        s = tm.receber(rx, m, t + 100);
        CHECK(s.id == 2, "e por ultimo a de prioridade 7 (id 2)");
    }

    // ---- Parar repetido (mesmos bytes) e' executado de novo
    {
        t = 100000;
        tm.enfileira(pedido(3, C_PARAR, P_PARAR, 5));
        SaidaMestre ev;
        size_t n = tm.tick(t, tx, sizeof(tx), &ev);
        CHECK(sl.receber(tx, n, t + 10).acao == A_EXECUTAR, "Parar 1x");
        CHECK(sl.receber(tx, n, t + 3010).acao == A_EXECUTAR, "Parar repetido executa de novo");
        size_t m = feedback(sl, Quadro(), rx);
        (void)m;
        tm.tick(t + 3000, tx, sizeof(tx), &ev);
        // encerra limpando a transacao com resposta correta
        Quadro pq; pq.seq = tm.tons[3].seq; pq.codigo = C_PARAR;
        m = feedback(sl, pq, rx);
        CHECK(tm.receber(rx, m, t + 3100).ev == EV_RESPOSTA, "TM fecha o Parar");
    }

    // ---- chave errada / replay antigo
    {
        t = 120000;
        Mestre intruso; intruso.inicia(0, OUTRA); intruso.cadastra(3, DRV_PIVO);
        intruso.enfileira(pedido(3, C_ACIONAR, P_OPERACAO, 1));
        SaidaMestre ev;
        size_t n = intruso.tick(t, tx, sizeof(tx), &ev);
        Recebido r = sl.receber(tx, n, t);
        CHECK(r.acao == A_NADA && r.assinaturaInvalida, "chave errada recusada e contada");
        // replay de quadro valido mais antigo (contador ja usado), fora dos 10 s
        tm.enfileira(pedido(3, C_CONSULTA, P_OPERACAO, 2));
        n = tm.tick(t, tx, sizeof(tx), &ev);
        uint8_t velho[MAX_QUADRO]; memcpy(velho, tx, n); size_t nv = n;
        r = sl.receber(tx, n, t + 10);
        size_t m = feedback(sl, r.q, rx);
        tm.receber(rx, m, t + 20);
        r = sl.receber(velho, nv, t + 60000);
        CHECK(r.acao == A_NADA && r.assinaturaInvalida, "replay depois de 10 s recusado (contador velho)");
    }

    // ---- modo de protecao: 20 invalidos em 5 min → recusa acionar/driver, Parar passa
    {
        t = 200000;
        Escravo s2; ConfigEscravo c2 = c; s2.inicia(c2, CHAVE, 0, 0);
        Mestre m2; m2.inicia(0, CHAVE); m2.cadastra(3, DRV_PIVO);
        Mestre ruim; ruim.inicia(0, OUTRA); ruim.cadastra(3, DRV_PIVO);
        bool entrou = false;
        SaidaMestre ev;
        for (int k = 0; k < 20; k++) {
            Mestre rr; rr.inicia(0, OUTRA); rr.cadastra(3, DRV_PIVO);
            rr.enfileira(pedido(3, C_CONSULTA, P_OPERACAO, 1));
            size_t n = rr.tick(t + k, tx, sizeof(tx), &ev);
            if (s2.receber(tx, n, t + k).entrouProtecao) entrou = true;
        }
        CHECK(entrou, "20 invalidos → entrou em protecao");
        m2.enfileira(ordem(3, 10));
        size_t n = m2.tick(t + 100, tx, sizeof(tx), &ev);
        Recebido r = s2.receber(tx, n, t + 100);
        CHECK(r.acao == A_RECUSAR, "ordem (codigo 16) recusada em protecao");
        size_t m = feedback(s2, r.q, rx, MOT_PROTECAO);
        SaidaMestre s = m2.receber(rx, m, t + 120);
        Feedback f; feedbackLer(s.q, driverInfo(DRV_PIVO), f);
        CHECK(s.ev == EV_RESPOSTA && f.motivo == MOT_PROTECAO, "TM recebe motivo 15");
        m2.enfileira(pedido(3, C_PARAR, P_PARAR, 11));
        n = m2.tick(t + 200, tx, sizeof(tx), &ev);
        CHECK(s2.receber(tx, n, t + 200).acao == A_EXECUTAR, "Parar aceito em protecao");
    }

    // ---- outra TON / outra rede / broadcast
    {
        t = 300000;
        Mestre m4; m4.inicia(0, CHAVE); m4.cadastra(4, DRV_PIVO);
        m4.enfileira(pedido(4, C_CONSULTA, P_OPERACAO, 1));
        SaidaMestre ev;
        size_t n = m4.tick(t, tx, sizeof(tx), &ev);
        Recebido r = sl.receber(tx, n, t);
        CHECK(r.acao == A_NADA && !r.assinaturaInvalida, "quadro de outra TON ignorado sem contar invalido");
        Mestre mr; mr.inicia(1, CHAVE); mr.cadastra(3, DRV_PIVO);
        mr.enfileira(pedido(3, C_CONSULTA, P_OPERACAO, 1));
        n = mr.tick(t, tx, sizeof(tx), &ev);
        CHECK(sl.receber(tx, n, t).acao == A_NADA, "outra rede local ignorada");
        tm.enfileira(pedido(END_TODAS, C_PARAR, P_PARAR, 9));
        n = tm.tick(t, tx, sizeof(tx), &ev);
        CHECK(n && !tm.emTransacao(), "Parar para todas: sem transacao");
        CHECK(sl.receber(tx, n, t + 10).acao == A_EXECUTAR, "SL executa Parar para todas");
        CHECK(sl.receber(tx, n, t + 60000).acao == A_EXECUTAR, "Parar para todas vale repetido (contador 0)");
        tm.enfileira(pedido(END_TODAS, C_ACIONAR, P_OPERACAO, 9));
        n = tm.tick(t, tx, sizeof(tx), &ev);
        CHECK(sl.receber(tx, n, t + 10).acao == A_NADA, "endereco 31 so' aceita Parar");
    }

    // ---- alarme: SL → TM, repetido em 10 s nao gera 2o evento
    {
        t = 400000;
        Feedback f; f.bis = 0; f.bos = 0; f.motivo = 3; pivoAngulo(f, 200);
        size_t n = sl.alarme(f, rx, sizeof(rx));
        SaidaMestre s = tm.receber(rx, n, t);
        CHECK(s.ev == EV_ALARME && s.ton == 3, "TM recebe alarme");
        s = tm.receber(rx, n, t + 2000);
        CHECK(s.ev == EV_NADA, "mesmo alarme repetido ignorado");
        size_t n2 = sl.alarme(f, rx, sizeof(rx));
        s = tm.receber(rx, n2, t + 4000);
        CHECK(s.ev == EV_ALARME, "alarme seguinte (seq novo) aceito");
    }

    // ---- repetidora
    {
        t = 500000;
        ConfigEscravo cr = c; cr.ton = 7;
        Escravo rep; rep.inicia(cr, CHAVE, 0, 0);
        tm.tons[3].rota = 7;
        tm.enfileira(pedido(3, C_CONSULTA, P_OPERACAO, 40));
        SaidaMestre ev;
        size_t n = tm.tick(t, tx, sizeof(tx), &ev);
        CHECK(sl.receber(tx, n, t).acao == A_NADA, "SL ignora a copia direta de quadro com rota");
        Recebido rr = rep.receber(tx, n, t);
        CHECK(rr.acao == A_REPASSAR, "TON 7 repassa");
        Recebido r = sl.receber(rr.saida, rr.nSaida, t + 100);
        CHECK(r.acao == A_EXECUTAR, "SL aceita o quadro repetido");
        size_t m = feedback(sl, r.q, rx);
        CHECK(rep.receber(rx, m, t + 200).acao == A_REPASSAR, "TON 7 repassa a resposta");
        Recebido rr2 = rep.receber(rx, m, t + 200);
        uint8_t volta[MAX_QUADRO]; size_t nv = rr2.nSaida; memcpy(volta, rr2.saida, nv);
        CHECK(rep.receber(volta, nv, t + 210).acao == A_NADA, "ja repetido nao repete de novo");
        SaidaMestre s = tm.receber(volta, nv, t + 300);
        CHECK(s.ev == EV_RESPOSTA && s.id == 40, "TM recebe resposta via repetidora");
        tm.tons[3].rota = 0;
    }

    // ---- identificacao e ressincronizacao (TM reiniciou sem contadores)
    {
        t = 600000;
        Mestre nova; nova.inicia(0, CHAVE); nova.cadastra(3, DRV_DESCONHECIDO);
        nova.enfileira(pedido(3, C_CONSULTA, P_OPERACAO, 1));
        SaidaMestre ev;
        size_t n = nova.tick(t, tx, sizeof(tx), &ev);
        CHECK(sl.receber(tx, n, t).acao == A_NADA, "TM sem contador: SL recusa");
        // desiste e identifica
        for (int k = 1; k <= 4; k++) nova.tick(t + k * 3000, tx, sizeof(tx), &ev);
        nova.identificar(3, 0xBEEF, 55);
        n = nova.tick(t + 20000, tx, sizeof(tx), &ev);
        Recebido r = sl.receber(tx, n, t + 20000);
        CHECK(r.acao == A_IDENTIFICAR, "SL reconhece a pergunta de identificacao");
        size_t m = sl.responderIdent(r.q, rx, sizeof(rx));
        CHECK(m == 19, "resposta de identificacao = 19 B");
        SaidaMestre s = nova.receber(rx, m, t + 20100);
        CHECK(s.ev == EV_IDENT && s.id == 55 && s.ident.driver == DRV_PIVO, "TM ressincroniza (driver pivo)");
        CHECK(nova.tons[3].contTmSl == sl.ultimoTmSl, "contador TM→SL alinhado");
        nova.enfileira(ordem(3, 2));
        n = nova.tick(t + 21000, tx, sizeof(tx), &ev);
        r = sl.receber(tx, n, t + 21000);
        CHECK(r.acao == A_EXECUTAR, "depois da identificacao a ordem passa");
        m = feedback(sl, r.q, rx);
        CHECK(nova.receber(rx, m, t + 21100).ev == EV_RESPOSTA, "e a resposta tambem");
        // resposta de identificacao com desafio diferente nao vale
        nova.identificar(3, 0x1111, 56);
        n = nova.tick(t + 22000, tx, sizeof(tx), &ev);
        r = sl.receber(tx, n, t + 22000);
        m = sl.responderIdent(r.q, rx, sizeof(rx));
        nova.tons[3].desafio = 0x2222;
        CHECK(nova.receber(rx, m, t + 22100).ev == EV_INVALIDO, "identificacao com desafio trocado recusada");
    }

    // ---- persistencia: SL reinicia e pula 64
    {
        ConfigEscravo c5 = c;
        Escravo e; e.inicia(c5, CHAVE, 128, 64);
        CHECK(e.ultimoTmSl == 192 && e.contSlTm == 128, "boot: gravado + 64");
        e.ultimoTmSl += 64;
        CHECK(e.deveGravar(), "pede gravacao a cada 64");
        CHECK(!e.deveGravar(), "so' uma vez");
    }

    // ---- bombeamento: leituras 15 s (codigo 16 SL→TM) na resposta
    {
        t = 700000;
        Mestre mb; mb.inicia(0, CHAVE); mb.cadastra(9, DRV_BOMBEAMENTO);
        ConfigEscravo cb; cb.ton = 9; cb.driver = DRV_BOMBEAMENTO;
        Escravo sb; sb.inicia(cb, CHAVE, 0, 0);
        mb.enfileira(pedido(9, C_CONSULTA_LEIT, P_OPERACAO, 3));
        SaidaMestre ev;
        size_t n = mb.tick(t, tx, sizeof(tx), &ev);
        Recebido r = sb.receber(tx, n, t);
        CHECK(r.acao == A_EXECUTAR, "bomba recebe consulta de leituras");
        Quadro resp; resp.codigo = 16;
        Leituras15 l; l.p = 452; l.fp = 92; l.eDireta = 123456; leituras15Dados(l, resp);
        size_t m = sb.responder(r.q, resp, rx, sizeof(rx));
        SaidaMestre s = mb.receber(rx, m, t + 100);
        Leituras15 l2;
        CHECK(s.ev == EV_RESPOSTA && leituras15Ler(s.q, l2) && l2.p == 452 && l2.eDireta == 123456, "TM le P=45,2 kW e energia");
    }

    // ---- pedidos mal formados nao entram na fila
    {
        Pedido p = pedido(3, C_ACIONAR, P_OPERACAO, 1); p.q.ndados = 0;
        CHECK(!tm.enfileira(p), "acionar sem mascara recusado");
        CHECK(!tm.enfileira(pedido(3, 20, P_OPERACAO, 1)), "codigo de driver inexistente recusado");
        CHECK(!tm.enfileira(pedido(3, C_WIFI, P_OPERACAO, 1)), "codigo 7 (wifi/OTA) bloqueado");
        CHECK(!tm.enfileira(pedido(END_TODAS, C_PARAR, P_PARAR, 1)) == false, "Parar para todas aceito");
    }

    printf("\n%d/%d testes ok\n", total - falhas, total);
    return falhas ? 1 : 0;
}
