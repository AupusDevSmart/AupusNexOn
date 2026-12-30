/**
 * IoT NexOn - Firmware Generator v2.0
 * Gera projetos PlatformIO a partir do diagrama IoT.
 * Baseado no firmware real TON v1.3.0 testado em hardware.
 *
 * Fluxo: Diagrama → analyze() → generateProject() → ZIP download
 */

// ================================================================
// CAPACIDADES POR TIPO DE TON — desacopla "papel na malha" do "tipo".
// O número da TON é só um atalho pro combo de capacidades; toda a
// lógica de LoRa/role/roteamento lê estas FLAGS, nunca o número.
//   lora    -> participa da malha LoRa (repassa/recebe por rádio)
//   comando -> aciona saídas (relé/BO)
//   (uplink -> tem internet; é derivado da rede, não do tipo)
// ================================================================
// FORK TON-V2 do iot-firmware-generator.v2.js — gerador da placa SCH-TON-v1b.
// So enxerga os tipos ton1v2..ton4v2 (o V1 segue dono dos ton1..ton4).
// TON_CAPS/tonCaps: canonicos em iot-diagram.v2.js (carrega por ultimo e define
// o global com v1+v2 e contagens) — este fork NAO os redeclara de proposito.

// TTL inicial das mensagens LoRa (numero maximo de saltos). 4 cobre topologias
// realistas (gateway -> 3 hops). Old/ausente no envelope -> tratado como direto.
var LORA_DEFAULT_TTL = 4;

var FirmwareGeneratorTonV2 = class FirmwareGeneratorTonV2 {
    constructor(diagramEditor) {
        this.editor = diagramEditor;
    }

    // ================================================================
    // ANALYZE — Percorre o diagrama e extrai specs de cada TON
    // ================================================================
    analyze() {
        const components = this.editor.components;
        const connections = this.editor.connections;
        const tonTypes = ['ton1v2', 'ton2v2', 'ton3v2', 'ton4v2'];
        const tons = components.filter(c => tonTypes.includes(c.type));
        const specs = tons.map(ton => this._analyzeTon(ton, components, connections));
        // ADITIVO: calcula a malha LoRa global e anexa a tabela de rotas
        // (next_hop por destino) em cada spec LoRa. Roda DEPOIS de todos os
        // specs porque precisa do grafo inteiro (todas as arestas lora_radio).
        // Nao toca em specs sem LoRa -> firmware deles continua byte-identico.
        this._buildLoraRoutes(specs, components, connections);
        return specs;
    }

    // ================================================================
    // MALHA LoRa MULTI-HOP — grafo global + next_hop por BFS (defined-path).
    // ----------------------------------------------------------------
    // Constroi o grafo nao-direcionado de TODAS as arestas 'lora_radio' entre
    // TONs com capacidade LoRa. Para CADA no, roda BFS e descobre o MAC do
    // vizinho direto (next_hop) em direcao a cada outro no alcancavel. O
    // resultado vira spec.lora_routes = [{dst, nh}] (so destinos alcancaveis,
    // sem o proprio no). 1-salto e' o caso onde nh == dst (vizinho direto).
    //
    // MAC de cada no: props.mac_address, senao extraido do sufixo
    // '/satellite/<MAC>' do mqtt_topic_base (convencao ja usada no projeto).
    // No sem MAC conhecido (ex: gateway, que so' aprende MACs em runtime) NAO
    // vira destino na tabela dos outros — mas ainda roteia (o no de borda
    // aprende o gateway pelo 'from' e roteia o ACK de volta pelo next_hop).
    // ================================================================
    _loraNodeMac(comp) {
        if (!comp || !comp.props) return '';
        const explicit = (comp.props.mac_address || '').trim();
        if (explicit) return explicit;
        // Extrai do mqtt_topic_base: .../satellite/<MAC>
        const tb = comp.props.mqtt_topic_base || '';
        const m = tb.match(/\/satellite\/([0-9A-Fa-f]{2}(?:[:\-][0-9A-Fa-f]{2}){5})/);
        return m ? m[1] : '';
    }

    // Gateway da malha: a TON com papel gateway neste gerador OU — quando a TON e' do OUTRO
    // gerador (V1 x V2 no mesmo desenho, ex.: TON2 V1 com satelite TON4V2) e nao tem spec
    // aqui — a TON LoRa com saida de internet (WiFi/RJ45) no desenho.
    _loraEhGateway(id, idToSpec, connections) {
        const sp = idToSpec[id];
        if (sp) return (sp.lora_role || 'tx') === 'gateway';
        return (connections || []).some(c => (c.style === 'wifi' || c.style === 'ethernet') &&
            ((c.from && c.from.componentId === id) || (c.to && c.to.componentId === id)));
    }

    _buildLoraRoutes(specs, components, connections) {
        // 1) Nos LoRa = TONs com capacidade LoRa que participam de >=1 aresta lora_radio.
        // 2) Arestas = pares (a,b) de lora_radio onde ambos tem cap LoRa.
        const adj = {};       // tonId -> Set(tonId vizinho)
        const macOf = {};     // tonId -> MAC (string, pode ser '')
        const compOf = {};    // tonId -> component
        for (const c of components) {
            if (TON_CAPS[c.type] && TON_CAPS[c.type].lora) {
                compOf[c.id] = c;
                macOf[c.id] = this._loraNodeMac(c);
                adj[c.id] = adj[c.id] || new Set();
            }
        }
        for (const conn of connections) {
            if (conn.style !== 'lora_radio') continue;
            const a = conn.from.componentId, b = conn.to.componentId;
            if (!adj[a] || !adj[b]) continue;  // alguma ponta nao e' no LoRa
            if (a === b) continue;
            adj[a].add(b);
            adj[b].add(a);
        }

        // 3) BFS por no -> next_hop[dst] (vizinho direto em direcao a dst).
        const idToSpec = {};
        for (const s of specs) idToSpec[s.tonId] = s;

        for (const srcId of Object.keys(adj)) {
            const spec = idToSpec[srcId];
            if (!spec) continue;
            // BFS guardando o PRIMEIRO salto que levou a cada no.
            const firstHop = {};   // dstId -> neighborId (primeiro salto)
            const visited = new Set([srcId]);
            const queue = [];
            for (const nb of adj[srcId]) {
                firstHop[nb] = nb;  // vizinho direto: primeiro salto e' ele mesmo
                visited.add(nb);
                queue.push(nb);
            }
            while (queue.length) {
                const cur = queue.shift();
                for (const nb of adj[cur]) {
                    if (visited.has(nb)) continue;
                    visited.add(nb);
                    firstHop[nb] = firstHop[cur];  // herda o salto inicial do caminho
                    queue.push(nb);
                }
            }
            // 4) Emite linhas {dst, nh} so' p/ destinos com MAC conhecido E
            //    cujo next_hop tambem tem MAC conhecido (precisa enderecar o salto).
            const routes = [];
            for (const dstId of Object.keys(firstHop)) {
                const dstMac = macOf[dstId];
                const nhMac = macOf[firstHop[dstId]];
                if (!dstMac || !nhMac) continue;
                routes.push({ dst: dstMac, nh: nhMac });
            }
            spec.lora_routes = routes;
        }

        // 4b) VIZINHANCA (anti-duplicacao): pares ligados DIRETO por LoRa no desenho. O gateway
        //     entra como "GW" (o MAC dele so' e' aprendido em runtime). O firmware so' repassa um
        //     frame se origem e destino NAO forem vizinhos — senao o destino ja' ouviu o original.
        const identOf = (id) => (this._loraEhGateway(id, idToSpec, connections) ? 'GW' : (macOf[id] || ''));
        const adjPairs = [];
        const vistos = new Set();
        for (const a of Object.keys(adj)) for (const b of adj[a]) {
            const ia = identOf(a), ib = identOf(b);
            if (!ia || !ib) continue;
            const k = [ia, ib].sort().join('|');
            if (vistos.has(k)) continue;
            vistos.add(k);
            adjPairs.push([ia, ib]);
        }
        for (const s of specs) s.lora_adj = adjPairs;

        // 5) POLL TARGETS (modo MESTRE-PUXA) — pro role gateway, lista os satelites
        //    com device que ele deve POLLar (round-robin). Um satelite e' alvo se:
        //      - participa da malha LoRa deste gateway (BFS o alcanca);
        //      - tem MAC conhecido (precisa enderecar o POLL);
        //      - NAO e' o proprio gateway (tem peer mas sem internet -> satellite);
        //      - tem >=1 device pra ler (rs485/tcp/pivo) — so' faz sentido pollar quem
        //        produz telemetria. I/O puro continua edge-triggered (nao entra aqui).
        //    A lista vai pro spec.poll_targets do gateway; o orquestrador C++ a usa.
        //    Nos sem device (ou sem MAC) ficam de fora -> nao sao pollados.
        for (const srcId of Object.keys(adj)) {
            const spec = idToSpec[srcId];
            if (!spec) continue;
            if ((spec.lora_role || 'tx') !== 'gateway') continue;  // so' o mestre orquestra
            // BFS p/ achar TODOS os nos LoRa alcancaveis a partir do gateway.
            const reachable = new Set();
            const visited = new Set([srcId]);
            const queue = [...adj[srcId]];
            queue.forEach(n => { visited.add(n); reachable.add(n); });
            while (queue.length) {
                const cur = queue.shift();
                for (const nb of adj[cur]) {
                    if (visited.has(nb)) continue;
                    visited.add(nb);
                    reachable.add(nb);
                    queue.push(nb);
                }
            }
            const targets = [];
            // Satelite com PIVO na malha (direto do diagrama: o gerador V1 nao monta spec dos
            // nos V2 e vice-versa) -> POLL a cada 30 s (posicao/estado do pivo na tela).
            spec.poll_pivo = [...reachable].some((nid) => connections.some((k) => {
                const a = k && k.from && k.from.componentId, b = k && k.to && k.to.componentId;
                const outro = a === nid ? b : b === nid ? a : null;
                const c = outro && components.find((x) => x.id === outro);
                return !!c && String(c.type || '').toLowerCase() === 'pivo';
            }));
            for (const nodeId of reachable) {
                const ns = idToSpec[nodeId];
                if (!ns) continue;
                if ((ns.lora_role || 'tx') !== 'satellite') continue;  // so' satelite reativo
                const mac = macOf[nodeId];
                if (!mac) continue;                                    // sem MAC -> nao enderecavel
                if (!this._satelliteHasDevice(ns)) continue;           // sem device -> nada a pollar
                targets.push({ mac, name: ns.name || nodeId });
            }
            // Ordena por MAC pra round-robin deterministico (independe da ordem do grafo).
            targets.sort((a, b) => a.mac.localeCompare(b.mac));
            spec.poll_targets = targets;
        }

        // 6) gw_direct: o no alcanca o gateway em 1 salto (vizinho direto)?
        //    A telemetria BINARIA ("$B$") so' roteia 1-salto (sem to/ttl); se um
        //    satelite com device binario estiver a 2+ saltos, o firmware avisa em
        //    build/Serial (sem falha silenciosa). 1-salto -> nenhuma mudanca.
        const gwIds = new Set(Object.keys(adj).filter(id => this._loraEhGateway(id, idToSpec, connections)));
        for (const nodeId of Object.keys(adj)) {
            const ns = idToSpec[nodeId];
            if (!ns) continue;
            ns.lora_gw_direct = [...adj[nodeId]].some(nb => gwIds.has(nb));
        }
        // 7) MAC da mestre NO DESENHO (09/12/2026): a satelite ja' nasce reconhecendo a mestre
        //    (anti-duplicacao desde o boot, sem esperar o 1o POLL). So' quando ha' UMA mestre com
        //    MAC na malha; o enderecamento das respostas continua aprendido em runtime.
        const gwMacs = [...new Set([...gwIds].map(id => macOf[id]).filter(Boolean))];
        for (const nodeId of Object.keys(adj)) {
            const ns = idToSpec[nodeId];
            if (ns) ns.lora_gw_mac = gwMacs.length === 1 ? gwMacs[0] : '';
        }
    }

    // Um satelite e' "pollavel" (tem device a ler) se tem Modbus RS485, Modbus TCP
    // ou um pivo. I/O digital puro NAO conta — ele e' edge-triggered e o satelite
    // continua publicando on-change. Usado pra montar a lista poll_targets do gateway
    // e pra decidir se o satelite emite o handler reativo de POLL.
    _satelliteHasDevice(spec) {
        if (!spec) return false;
        return (spec.rs485_devices && spec.rs485_devices.length > 0) ||
               (spec.tcp_devices && spec.tcp_devices.length > 0) ||
               !!spec.pivo ||
               !!spec.bomba ||
               !!spec.carregador ||
               !!spec.ssu;
    }

    _analyzeTon(ton, components, connections) {
        const def = COMPONENT_TYPES[ton.type];
        const result = {
            tonId: ton.id,
            tonType: ton.type,
            name: ton.props.name || def.label,
            hostname: ton.props.ota_hostname || ton.props.name || def.label,
            topicBase: ton.props.mqtt_topic_base || '',
            // Vínculo opcional com equipamento NexOn — usado pelo botão
            // "Implantar OTA" no modal Firmware. Sem este ID o frontend
            // mostra mensagem orientativa em vez de chamar o backend.
            equipamentoId: (ton.props.equipamento_id || '').trim(),
            has_lora: def.has_lora || false,
            has_relays: def.has_relays || false,
            wifi: null,
            mqtt: null,
            rs485_devices: [],
            tcp_devices: [],
            lora: null,
            ssu: null,          // medidor da concessionaria na entrada SU+ (NBR 14522) — so' v2
            warnings: [],
        };

        const tonConns = connections.filter(
            c => c.from.componentId === ton.id || c.to.componentId === ton.id
        );

        for (const conn of tonConns) {
            const otherId = conn.from.componentId === ton.id
                ? conn.to.componentId : conn.from.componentId;
            const other = components.find(c => c.id === otherId);
            if (!other) continue;

            if (conn.style === 'wifi' || conn.style === 'ethernet') {
                this._processNetwork(ton, other, result, components, connections);
            } else if (other.type === 'pivo') {
                // Pivô conecta como 'rs485' (fio de relés/entradas), mas NÃO é um
                // device Modbus: a TON é o cérebro e controla o painel "burro" via
                // BO (relés) lendo o painel via BI (entradas). Roteia pra cá ANTES
                // do _processRS485 (que o ignoraria de qualquer forma).
                this._processPivo(ton, other, result);
            } else if (other.type === 'bomba') {
                // Bomba de combustivel: a TON e o cerebro (le cartao/estop pelas BI,
                // nivel pela AI, aciona contator pelas BO). Roteia pra ca antes do RS485.
                this._processBomba(ton, other, result);
            } else if (other.type === 'carregador') {
                // Carregador eletrico: a TON habilita a recarga (BO) e le "conectado" (BI).
                this._processCarregador(ton, other, result);
            } else if (conn.style === 'ssu' || other.type === 'medidor_ssu') {
                // Medidor da concessionaria pela Saida Serial de Usuario (entrada SU+/IO48).
                this._processSsu(ton, other, result);
            } else if (conn.style === 'rs485') {
                this._processRS485(ton, other, result, components, connections);
            } else if (conn.style === 'tcp') {
                this._processTCP(ton, other, result, components, connections);
            } else if (conn.style === 'lora_radio') {
                this._processLoRa(ton, other, result);
            }
        }

        // MQTT config (from broker component or defaults)
        if (result.wifi && result.mqtt) {
            if (!result.mqtt.topic_base && result.topicBase) {
                result.mqtt.topic_base = result.topicBase;
            }
        } else if (result.wifi) {
            result.mqtt = {
                server: '72.60.158.163',
                port: 1883,
                topic_base: result.topicBase || result.name,
            };
        }

        // MQTT com TLS (NEXON-222): opcao por TON, desligada por padrao (prop ausente = sem TLS).
        // Pelo Wi-Fi vai na 8883 com a CA fixada; pela Ethernet (W5500) segue sem TLS.
        if (result.mqtt && ton.props && ton.props.mqtt_tls === true) result.mqtt.tls = true;

        // Determina role LoRa baseado no LAYOUT (internet + peers).
        // Roda DEPOIS de processar todas as conexoes pra ter wifi e lora_peers populados.
        result.lora_role = this._resolveLoraRole(ton, result);

        // Protocolo LoRa binario (rev 16, docs/IOT-LORA-PROTOCOLO-BINARIO.md): opcao por TON, desligada por
        // padrao (prop ausente = JSON de sempre, firmware byte-identico). Gateway = TM; satelite = SL.
        if (ton.props && ton.props.lora_protocolo === 'binario' && result.has_lora) {
            if (result.lora_role === 'gateway') result.lnx = 'tm';
            else if (result.lora_role === 'satellite') result.lnx = 'sl';
            else result.warnings.push('Protocolo LoRa binário vale só para gateway (com internet) ou satélite (só rádio) — esta TON segue no JSON');
            if (result.lnx && typeof LoraNexonGen === 'undefined') {
                result.warnings.push('iot-firmware-lora.js não carregou — recarregue a página antes de gerar o firmware (protocolo LoRa binário).');
                result.lnx = null;
            }
            const e = parseInt(ton.props.lora_endereco, 10);
            result.lnx_ton = e >= 1 && e <= 30 ? e : 0;
        }

        // Controle pelo MED (Fase B, docs/IOT-CONTROLE-MED-CONCESSIONARIA-IMPLEMENTACAO.md §5): TON com
        // inversor que aceita limite de P / Q pelo catalogo leva a lib controle_ufv (setpoint com
        // validade, modo seguro, BI manual, read-back). Inerte ate' o backend mandar "ctl geral/cfg".
        result.controle_ufv = this._invsComSetpoint(result).length > 0;

        // Falta/retorno da rede da concessionaria (NEXON-146): uma DIN ligada a um rele de falta de
        // fase (ou rele auxiliar com bobina na rede). So' gera com a entrada configurada.
        this._processEnergia(ton, result);

        // Warnings
        if (!result.wifi && !result.lora) {
            result.warnings.push('Sem WiFi nem LoRa — não conseguirá enviar dados');
        }
        if (result.rs485_devices.length === 0 && result.tcp_devices.length === 0 && !result.ssu) {
            result.warnings.push('Sem dispositivos de medição conectados');
        }
        if (result.lora_role === 'satellite' && !result.wifi && (result.lora_peers || []).length === 0) {
            result.warnings.push('Satellite sem peer LoRa configurado — não conseguirá comunicar');
        }
        if (result.pivo && result.has_relays && !result.rs485_devices.some(d => d.type === 'encoder')) {
            result.warnings.push('Pivô sem Encoder no RS485 desta TON — só funciona a parada por tempo (voltas, ângulo e segmentos precisam do encoder na mesma TON).');
        }
        if (result.pivo && result.has_relays && result.rs485_devices.filter(d => d.type === 'encoder').length > 1) {
            result.warnings.push('Mais de um Encoder no RS485 da TON do pivô — a posição e a calibração do pivô usam o PRIMEIRO da lista. Deixe só o encoder do pivô nesta TON.');
        }
        {
            const ser = this._rs485Serial(result);
            if ((ser.baud !== 9600 || ser.stop !== 1) && result.rs485_devices.length > 1) {
                result.warnings.push(`RS485 desta TON a ${ser.baud} baud, ${ser.stop} stop bit(s), por causa do Encoder: todos os dispositivos do mesmo barramento precisam estar nessa configuração.`);
            }
        }
        if (result.controle_ufv && typeof ControleUfvGen === 'undefined') {
            result.warnings.push('iot-firmware-controle.js não carregou — recarregue a página antes de gerar o firmware (controle pelo MED).');
        }
        if (result.pivo && result.has_relays && typeof PivoLocalGen === 'undefined') {
            result.warnings.push('iot-firmware-pivo.js não carregou — recarregue a página antes de gerar o firmware do pivô.');
        }

        return result;
    }

    // Inversores desta TON com setpoint de limite de P ou de Q no catalogo (controle pelo MED).
    _invsComSetpoint(spec) {
        return [...(spec.rs485_devices || []), ...(spec.tcp_devices || [])].filter((d) => {
            const bo = (d.catalog_device && d.catalog_device.bo_map) || {};
            return d.type === 'inversor' && (bo.sp_limite_pct || bo.sp_q_pct);
        });
    }

    _processNetwork(ton, other, result, components, connections) {
        if (other.type === 'wifi_router') {
            const nets = [];
            for (const suf of ['', '2', '3', '4']) {
                const s = (other.props['ssid' + suf] || '').trim();
                if (s) nets.push({ ssid: s, password: other.props['password' + suf] || '' });
            }
            result.wifi = {
                ssid: nets[0] ? nets[0].ssid : (other.props.ssid || ''),
                password: nets[0] ? nets[0].password : (other.props.password || ''),
                networks: nets,
            };
            // Check if router connects to broker
            const brokerConns = connections.filter(c =>
                (c.from.componentId === other.id || c.to.componentId === other.id)
            );
            for (const bc of brokerConns) {
                const brokerId = bc.from.componentId === other.id ? bc.to.componentId : bc.from.componentId;
                const broker = components.find(c => c.id === brokerId);
                if (broker && broker.type === 'mqtt_broker') {
                    result.mqtt = {
                        server: broker.props.ip || '72.60.158.163',
                        port: broker.props.port || 1883,
                        topic_base: result.topicBase || result.name,
                    };
                }
            }
        } else if (other.type === 'mqtt_broker') {
            result.mqtt = {
                server: other.props.ip || '72.60.158.163',
                port: other.props.port || 1883,
                topic_base: result.topicBase || result.name,
            };
        }
    }

    // O comando de relé vem POR INSTÂNCIA do io_config (editor IoT → Configurar I/O):
    // cada entrada `io_config.bo[cmd] = { coil, func }` vira um comando. O catálogo NÃO
    // define mais coil (só lista bo_outputs); a amarração comando→BO é da instalação.
    // Merge = catálogo (base, ex: comandos compostos/steps de outros relés) + io_config
    // (ADICIONA/sobrescreve por chave). O cmd_id passa a ser a chave do io_config — o
    // frontend usa o ponto_id do equipamento, então o comando fica definido por
    // "ponto do equipamento → BO", sem sinal fixo de catálogo no meio.
    /**
     * Seleciona a variante do mapa do catalogo conforme o TRANSPORTE que o device
     * realmente fala.
     *
     * POR QUE ISSO EXISTE: o mesmo rele tem mapas Modbus DIFERENTES por transporte.
     * No 7SR5111, em TCP o status do disjuntor e' UM ponto DOUBLE_BIT
     * ("CB-1 Status", 10013); em RTU sao DOIS bits separados (CB Open 10568 /
     * CB Closed 10562). Nao e' o mesmo mapa com outro transporte — e' outro mapa.
     * Por isso o catalogo aceita `por_transporte: { rtu: {...}, tcp: {...} }` como
     * OVERLAY sobre a base comum (so' entra no overlay o que difere).
     *
     * ⚠️ GOTCHA: 'rtu_tcp' (bridge transparente, ex. conversor USR) conta como
     * **RTU**. O meio e' TCP, mas quem responde e' o rele falando RTU — vale o mapa
     * dele, nao o do MBAP nativo. Usar o mapa TCP nesse caso le' endereco errado.
     */
    _catTransporte(cat, transporte) {
        if (!cat || typeof cat !== 'object') return cat;
        const overlay = cat.por_transporte && cat.por_transporte[transporte];
        if (!overlay || typeof overlay !== 'object') return cat;   // sem overlay: base comum
        const out = Object.assign({}, cat, overlay);
        delete out.por_transporte;   // ja' resolvido — evita o resto do gerador se confundir
        out._transporte = transporte;
        console.log(`[gen] ${cat.modelo || cat.catalog_id || 'device'}: mapa "${transporte}" aplicado`);
        return out;
    }

    _mergeIoBo(dev, props) {
        if (!dev || !props) return dev;
        const io = props.io_config;
        if (!io || !io.bo) return dev;
        const boMap = Object.assign({}, dev.bo_map || {});
        for (const cid in io.bo) {
            const ov = io.bo[cid];
            if (!ov) continue;
            const entry = Object.assign({}, boMap[cid] || {});   // ADD (não exige existir no catálogo)
            if (ov.coil != null && ov.coil !== '') entry.coil = Number(ov.coil);
            if (ov.func != null && ov.func !== '') entry.func = Number(ov.func);
            if (ov.register != null && ov.register !== '') entry.register = Number(ov.register);
            // FC15 (DPC double-bit, ex: CB-1 do 7SR5111): addr/count/value do io_config
            if (ov.addr != null && ov.addr !== '') entry.addr = Number(ov.addr);
            if (ov.count != null && ov.count !== '') entry.count = Number(ov.count);
            if (ov.value != null && ov.value !== '') entry.value = Number(ov.value);
            // FC 0x13 (SOFAR 1…40KTL): bloco lido (FC04) + regravado inteiro; start/index = palavra alvo
            if (ov.start != null && ov.start !== '') entry.start = Number(ov.start);
            if (ov.index != null && ov.index !== '') entry.index = Number(ov.index);
            // FC16 (ex.: ABB Emax 2 — reg 0 = [tipo, param]): o modal so' guarda func/register/bo_id,
            // entao as palavras vem da saida escolhida em bo_outputs (ou de ov.values, se houver).
            if (Array.isArray(ov.values) && ov.values.length) entry.values = ov.values.slice();
            else if (Number(entry.func) === 0x10 && !Array.isArray(entry.values) && ov.bo_id && Array.isArray(dev.bo_outputs)) {
                const out = dev.bo_outputs.find((o) => o && o.id === ov.bo_id);
                if (out && Array.isArray(out.values)) entry.values = out.values.slice();
            }
            boMap[cid] = entry;
        }
        return Object.assign({}, dev, { bo_map: boMap });
    }

    _processRS485(ton, other, result, components, connections) {
        const deviceTypes = ['inversor', 'power_meter', 'medidor_comum', 'rele_protecao', 'encoder'];
        if (!deviceTypes.includes(other.type)) return;
        if (result.rs485_devices.find(d => d.componentId === other.id)) return;

        const catalogId = other.props.catalog_id;
        const dev = catalogId && typeof getCatalogDevice === 'function' ? getCatalogDevice(catalogId) : null;

        result.rs485_devices.push({
            componentId: other.id,
            name: other.props.name || COMPONENT_TYPES[other.type].label,
            type: other.type,
            modbus_address: other.props.modbus_address || 1,
            catalog_id: catalogId || null,
            catalog_device: this._mergeIoBo(this._catTransporte(dev, 'rtu'), other.props),
            // Serial do barramento pedida por este dispositivo (hoje so' o Encoder expoe: NEXON-103)
            serial_baud: Number(other.props.serial_baud) || null,
            serial_stop_bits: Number(other.props.serial_stop_bits) === 2 ? 2 : (other.props.serial_stop_bits ? 1 : null),
            registros: dev ? dev.registros : [],
            current_scale_override: this._parseScaleOverride(other.props.current_scale_override),
            voltage_scale_override: this._parseScaleOverride(other.props.voltage_scale_override),
            tc_ratio: this._parseScaleOverride(other.props.tc_ratio),
            tp_ratio: this._parseScaleOverride(other.props.tp_ratio),
        });

        // Daisy-chain
        const chainConns = connections.filter(c =>
            (c.from.componentId === other.id || c.to.componentId === other.id) &&
            c.style === 'rs485'
        );
        for (const cc of chainConns) {
            const nextId = cc.from.componentId === other.id ? cc.to.componentId : cc.from.componentId;
            if (nextId === ton.id) continue;
            const next = components.find(c => c.id === nextId);
            if (next && deviceTypes.includes(next.type)) {
                this._processRS485(ton, next, result, components, connections);
            }
        }
    }

    _processTCP(ton, other, result, components, connections) {
        const deviceTypes = ['inversor', 'power_meter', 'medidor_comum', 'rele_protecao', 'encoder'];

        // Caso 1: TON ↔ Datalogger (TCP)
        // O datalogger agrupa inversores via RS485. Gerar tcp_devices para cada inversor.
        if (other.type === 'inverter_datalogger') {
            const gateway = {
                name: other.props.name || 'Datalogger',
                modelo: other.props.modelo || 'generico-tcp',
                ip: other.props.ip || '',
                port: other.props.tcp_port || 502,
                timeout_ms: other.props.timeout_ms || 2000,
                mode: 'datalogger',   // transporte Modbus TCP (MBAP)
            };

            // Descobrir inversores ligados ao datalogger via RS485
            if (connections) {
                const dlConns = connections.filter(c =>
                    (c.from.componentId === other.id || c.to.componentId === other.id) &&
                    c.style === 'rs485'
                );
                for (const cc of dlConns) {
                    const invId = cc.from.componentId === other.id ? cc.to.componentId : cc.from.componentId;
                    const inv = components.find(c => c.id === invId);
                    if (!inv || !deviceTypes.includes(inv.type)) continue;
                    if (result.tcp_devices.find(d => d.componentId === inv.id)) continue;

                    const catalogId = inv.props.catalog_id;
                    const dev = catalogId && typeof getCatalogDevice === 'function' ? getCatalogDevice(catalogId) : null;

                    result.tcp_devices.push({
                        componentId: inv.id,
                        name: inv.props.name || COMPONENT_TYPES[inv.type].label,
                        type: inv.type,
                        modbus_address: inv.props.modbus_address || 1,
                        catalog_id: catalogId || null,
                        catalog_device: this._mergeIoBo(this._catTransporte(dev, 'tcp'), inv.props),
                        registros: dev ? dev.registros : [],
                        gateway: gateway,
                        current_scale_override: this._parseScaleOverride(inv.props.current_scale_override),
                        voltage_scale_override: this._parseScaleOverride(inv.props.voltage_scale_override),
                        tc_ratio: this._parseScaleOverride(inv.props.tc_ratio),
                        tp_ratio: this._parseScaleOverride(inv.props.tp_ratio),
                    });
                }
            }
            return;
        }

        // Caso 1b: TON ↔ Conversor serial->TCP (ex: USR-W610 em modo transparente).
        // Diferente do datalogger: os devices atras dele falam Modbus RTU puro, entao
        // o transporte e' RTU-sobre-TCP + CRC16 (gateway.mode='rtu_tcp'), nao MBAP.
        if (other.type === 'conversor') {
            const gateway = {
                name: other.props.name || 'Conversor',
                modelo: other.props.modelo || 'usr-w610',
                ip: other.props.ip || '',
                port: other.props.tcp_port || 502,
                timeout_ms: other.props.timeout_ms || 3000,
                mode: 'rtu_tcp',   // Modbus RTU sobre TCP + CRC16 (bridge transparente)
            };

            if (connections) {
                const cvConns = connections.filter(c =>
                    (c.from.componentId === other.id || c.to.componentId === other.id) &&
                    c.style === 'rs485'
                );
                for (const cc of cvConns) {
                    const devId = cc.from.componentId === other.id ? cc.to.componentId : cc.from.componentId;
                    const dev = components.find(c => c.id === devId);
                    if (!dev || !deviceTypes.includes(dev.type)) continue;
                    if (result.tcp_devices.find(d => d.componentId === dev.id)) continue;

                    const catalogId = dev.props.catalog_id;
                    const catDev = catalogId && typeof getCatalogDevice === 'function' ? getCatalogDevice(catalogId) : null;

                    result.tcp_devices.push({
                        componentId: dev.id,
                        name: dev.props.name || COMPONENT_TYPES[dev.type].label,
                        type: dev.type,
                        modbus_address: dev.props.modbus_address || 1,
                        catalog_id: catalogId || null,
                        // bridge transparente (rtu_tcp): o rele fala RTU — vale o mapa RTU.
                        catalog_device: this._mergeIoBo(this._catTransporte(catDev, 'rtu'), dev.props),
                        registros: catDev ? catDev.registros : [],
                        gateway: gateway,
                        current_scale_override: this._parseScaleOverride(dev.props.current_scale_override),
                        voltage_scale_override: this._parseScaleOverride(dev.props.voltage_scale_override),
                        tc_ratio: this._parseScaleOverride(dev.props.tc_ratio),
                        tp_ratio: this._parseScaleOverride(dev.props.tp_ratio),
                    });
                }
            }
            return;
        }

        // Caso 2: TON ↔ Dispositivo TCP direto (sem datalogger/conversor).
        // O device e' o proprio endpoint Modbus TCP (ex: Siemens 7SR5111 com Ethernet
        // nativa, porta 502). O IP vem de props.ip do componente (campo no modal);
        // porta de props.tcp_port > default_port do catalogo > 502. Transporte MBAP
        // (mode 'datalogger') — device TCP nativo fala Modbus TCP puro, nao RTU+CRC.
        if (!deviceTypes.includes(other.type)) return;

        const catalogId = other.props.catalog_id;
        const dev = catalogId && typeof getCatalogDevice === 'function' ? getCatalogDevice(catalogId) : null;

        const directIp = (other.props.ip || '').trim();
        const directPort = Number(other.props.tcp_port) || (dev && Number(dev.default_port)) || 502;
        if (!directIp) {
            // Sem IP o firmware nao teria endereco pra conectar — device seria
            // silenciosamente descartado no filtro `d.gateway` do _genInverterTcpCpp.
            // Warning explicito pro usuario ver o motivo no console/validacao.
            const nm = other.props.name || COMPONENT_TYPES[other.type].label;
            console.warn(`[gen] ${nm}: conexao TCP direta SEM IP — preencha "IP (Modbus TCP direto)" no modal do componente. Device ignorado no firmware.`);
            if (result.warnings) result.warnings.push(`${nm}: conexao TCP direta sem IP — leitura nao sera gerada`);
        }

        result.tcp_devices.push({
            componentId: other.id,
            name: other.props.name || COMPONENT_TYPES[other.type].label,
            type: other.type,
            modbus_address: other.props.modbus_address || 1,
            catalog_id: catalogId || null,
            catalog_device: this._mergeIoBo(this._catTransporte(dev, 'tcp'), other.props),
            registros: dev ? dev.registros : [],
            gateway: directIp ? {
                name: (other.props.name || 'direct') + '_tcp',
                ip: directIp,
                port: directPort,
                timeout_ms: 2000,     // mesmo default dos gateways datalogger/conversor
                mode: 'datalogger',   // MBAP nativo
            } : null,
            current_scale_override: this._parseScaleOverride(other.props.current_scale_override),
            voltage_scale_override: this._parseScaleOverride(other.props.voltage_scale_override),
            tc_ratio: this._parseScaleOverride(other.props.tc_ratio),
            tp_ratio: this._parseScaleOverride(other.props.tp_ratio),
        });
    }

    // Medidor SSU (ABNT NBR 14522) na entrada SU+ (IO48) — so' TON v2. A TON le a
    // Saida Serial de Usuario do medidor da concessionaria (110 baud) e publica o
    // MESMO JSON do gateway A-966 (phf/phr/qh* em pulsos, por bucket = intervalo de
    // demanda do medidor). Um por TON: so' ha' uma entrada SU+.
    _processSsu(ton, other, result) {
        const cap = TON_CAPS[ton.type];
        const p = other.props || {};
        const name = String(p.name || 'Medidor SSU').trim();
        if (!cap || cap.versao !== 2) {
            result.warnings.push(`Medidor SSU "${name}" so' e' suportado em TON v2 (entrada SU+) — ignorado`);
            return;
        }
        if (result.ssu) {
            result.warnings.push(`TON ${result.name}: mais de um Medidor SSU — so' "${result.ssu.name}" sera' lido (uma entrada SU+)`);
            return;
        }
        const fmt = String(p.formato_esperado || 'auto').toLowerCase();
        // Ke (kWh/pulso): manual se informado; senão 0,3 Wh/pulso (constante do medidor no
        // secundário) × relação do TC × relação do TP.
        const keManual = parseFloat(p.ke);
        const rtc = parseFloat(p.relacao_tc) > 0 ? parseFloat(p.relacao_tc) : 1;
        const rtp = parseFloat(p.relacao_tp) > 0 ? parseFloat(p.relacao_tp) : 1;
        const ke = Number.isFinite(keManual) && keManual > 0 ? keManual : +(0.0003 * rtc * rtp).toPrecision(6);
        const addr = parseInt(p.modbus_address, 10) || 1;
        result.ssu = {
            name,
            catalog_id: p.catalog_id || '',
            // mesma derivacao de topico dos devices: backend cria/casa <base>/<nome>_<addr>/data
            subtopic: `${name}_${addr}/data`,
            ke: Number.isFinite(ke) && ke > 0 ? ke : 0,
            formato_esperado: fmt === 'normal' ? 1 : fmt === 'estendido' ? 2 : 0,
            tem_geracao: p.tem_geracao === undefined || p.tem_geracao === '' ? true : !!p.tem_geracao,
            intervalo_reativo_min: parseInt(p.intervalo_reativo_min, 10) || 60,
            equipamento_id: String(p.equipamento_id || '').trim(),
        };
    }

    _processLoRa(ton, other, result) {
        if (!tonCaps(other.type).lora) return;   // só nós com capacidade LoRa entram na malha
        // Acumula peers — TON2 pode ter varios TON4s satelites.
        if (!result.lora_peers) result.lora_peers = [];
        if (result.lora_peers.find(p => p.peer_id === other.id)) return;
        result.lora_peers.push({
            peer_name: other.props.name || other.type.toUpperCase(),
            peer_id: other.id,
            peer_mac: other.props.mac_address || '',  // populado depois via BD/auto-discovery
            peer_type: other.type,
        });
        // Backward-compat: mantem result.lora pro codigo antigo que olha pra peer unico.
        // (lora.mode aqui e' deprecated — half-duplex sempre na pratica.)
        if (!result.lora) {
            result.lora = {
                mode: 'duplex',  // half-duplex RX+TX sempre, mantido pro legacy
                peer_name: result.lora_peers[0].peer_name,
                peer_id: result.lora_peers[0].peer_id,
            };
        }
    }

    // Pivo (sequencia local na TON, docs/IOT-PIVO-TON-LOCAL.md): o no Pivo ligado a TON
    // faz o gerador incluir a lib pivo_local + glue. O mapa de BO/BI (com polaridade), os
    // tempos e o encoder NAO vem do diagrama: o NexON manda por comando ("pivo io/tempos/enc")
    // e a TON guarda na NVS — trocar I/O ou polaridade nao exige regravar.
    _processPivo(ton, other, result) {
        if (result.pivo) return;  // so' um pivo por TON
        const p = other.props || {};
        result.pivo = {
            componentId: other.id,
            name: p.name || COMPONENT_TYPES[other.type].label,
            equipamento_id: (p.equipamento_id || '').trim(),
        };
        if (!result.has_relays) {
            result.warnings.push('Pivô conectado a uma TON sem relés (BO) — o controle do pivô não será gerado. Use TON3/TON4.');
        }
    }


    // Falta de energia da rede (NEXON-146, docs/IOT-TON-FALTA-ENERGIA.md). Entrada vem de:
    //  1) ponto de BI da propria TON ("Configurar BIs") com nome de rede/energia — buildBombaIoMap
    //     resolve o numero e se o contato fechado = rede presente (energia / energia_ok_fechado);
    //  2) campos da TON no diagrama (energia_bi, energia_logica 'na'|'nf').
    _processEnergia(ton, result) {
        const p = ton.props || {};
        const eqId = (p.equipamento_id || '').trim();
        const io = (this._bombaIoByEquip && eqId && this._bombaIoByEquip[eqId]) || {};
        const ioi = io.bi || {};
        const doPonto = parseInt(ioi.energia, 10);
        const doCampo = parseInt(p.energia_bi, 10);
        const bi = (doPonto >= 1 && doPonto <= 8) ? doPonto : ((doCampo >= 1 && doCampo <= 8) ? doCampo : 0);
        if (!bi) return;
        const okFechado = (doPonto >= 1 && doPonto <= 8) ? (ioi.energia_ok_fechado !== 0 && ioi.energia_ok_fechado !== false) : p.energia_logica !== 'nf';
        result.energia = { bi, rede_ok_fechado: okFechado };
        if (!result.wifi) {
            result.warnings.push('Aviso de falta de energia só sai de TON com internet própria (Ethernet/WiFi) — esta TON não tem: o aviso não será gerado.');
            result.energia = null;
            return;
        }
        if (result.carregador && result.carregador.bi_conectado === bi) {
            result.warnings.push(`Aviso de falta de energia na DIN${bi}, a mesma do Carregador (Conectado) — use outra entrada.`);
        }
    }

    // Carregador eletrico: a TON habilita a recarga (BO mantido) e detecta desconexao
    // (BI Conectado) -> corta + encerra. Espelha _processBomba (BO/BI vem do ton_bo/bi).
    _processCarregador(ton, other, result) {
        if (result.carregador) return;
        const p = other.props || {};
        const num = (v, max) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 1 && n <= (max || 8) ? n : 0; };
        const eqId = (p.equipamento_id || '').trim();
        const io  = (this._carregadorIoByEquip && eqId && this._carregadorIoByEquip[eqId]) || {};
        const iob = io.bo || {}, ioi = io.bi || {};
        result.carregador = {
            componentId: other.id,
            name: p.name || COMPONENT_TYPES[other.type].label,
            equipamento_id: eqId,
            bo_habilitar:   iob.habilitar   || num(p.bo_habilitar, 8),
            bo_desabilitar: iob.desabilitar || num(p.bo_desabilitar, 8),
            bi_conectado:   ioi.conectado   || num(p.bi_conectado),
            modo_leitor:    (p.modo_leitor || 'desativado'),
            uid_teste:      (p.uid_teste || 'AABBCCDD').trim().toUpperCase(),
        };
        if (!result.has_relays) {
            result.warnings.push('Carregador conectado a uma TON sem relés (BO) — não pode habilitar a recarga. Use TON3/TON4.');
        } else if (!result.carregador.bo_habilitar) {
            result.warnings.push('Carregador sem BO "Habilitar" mapeado — configure na TON: Configurar BOs (Habilitar / Desabilitar) e Configurar BIs (Conectado).');
        }
    }


    // Determina o papel da TON na topologia LoRa puramente pelo LAYOUT, nao
    // pelo tipo (ton2/ton4) nem por config manual de modo. Toda TON com LoRa
    // e' RX+TX (half-duplex bidirecional). O role apenas determina COMO ela
    // roteia mensagens:
    //   - tem internet (WiFi/Eth) E tem peer LoRa -> gateway (faz ponte MQTT<->LoRa)
    //   - sem internet E tem peer LoRa            -> satellite (publica via LoRa)
    //   - tem LoRa mas sem peer no diagrama       -> 'tx' (modo solo, sem roteamento)
    // Override manual: ton.props.lora_role tem prioridade (escape hatch).
    _resolveLoraRole(ton, result) {
        if (ton.props.lora_role) return ton.props.lora_role;  // override manual
        const hasInternet = !!result.wifi;  // wifi flag cobre WiFi+Ethernet
        const hasPeers = (result.lora_peers || []).length > 0;
        if (hasInternet && hasPeers) return 'gateway';
        if (!hasInternet && hasPeers) return 'satellite';
        return 'tx';  // tem LoRa mas sem peer no layout — modo solo
    }

    // ================================================================
    // CODE GENERATION
    // ================================================================

    generateProject(spec) {
        // Start with base files
        const files = {};
        for (const [path, content] of Object.entries(FIRMWARE_BASE_TON_V2)) {
            files[path] = content;
        }

        // Add/override generated files
        files['include/config.h'] = this._genConfigH(spec);
        files['src/mqtt.h'] = this._genMqttH();
        files['src/mqtt.cpp'] = this._genMqttCpp(spec);
        files['include/eth.h'] = this._genEthH();
        files['src/eth.cpp'] = this._genEthCpp();
        files['include/diag.h'] = this._genDiagH();
        files['src/diag.cpp'] = this._genDiagCpp(spec);
        files['src/main.cpp'] = this._genMainCpp(spec);

        // Modbus RTU (RS485) se ha dispositivos RS485
        if (spec.rs485_devices.length > 0) {
            files['include/modbus_meter.h'] = this._genModbusH(spec);
            files['src/modbus_meter.cpp'] = this._genModbusCpp(spec);
        }

        // Modbus TCP (via Datalogger/Gateway) se ha dispositivos TCP
        if (spec.tcp_devices.length > 0) {
            files['include/inverter_tcp.h'] = this._genInverterTcpH(spec);
            files['src/inverter_tcp.cpp'] = this._genInverterTcpCpp(spec);
        }

        // LoRa if enabled
        if (spec.has_lora) {
            files['src/lora.cpp'] = this._genLoraCpp(spec);
            files['include/lora.h'] = this._genLoraH();
        }

        // Controle pelo MED (Fase B): lib controle_ufv + glue ctl.cpp, de public/iot-firmware-controle.js
        // (gerado de firmware-libs/controle_ufv/ por tools/sync-controle-lib.mjs).
        if (spec.controle_ufv && typeof ControleUfvGen !== 'undefined') {
            Object.assign(files, ControleUfvGen.files());
        }

        // Pivo (sequencia local na TON): lib pivo_local + glue pivo.cpp, de public/iot-firmware-pivo.js
        // (gerado de firmware-libs/pivo_local/ por tools/sync-pivo-lib.mjs). docs/IOT-PIVO-TON-LOCAL.md
        if (spec.pivo && spec.has_relays) {
            Object.assign(files, PivoLocalGen.files());
        }

        // Protocolo LoRa binario (rev 16): lib lora_nexon + sessao + glue lnx, de public/iot-firmware-lora.js
        // (gerado de firmware-libs/lora_nexon/ por tools/sync-lora-lib.mjs). So' nas TONs marcadas.
        if (spec.lnx) {
            Object.assign(files, LoraNexonGen.files());
        }

        // Posto de combustivel: lib pura + glue (so' com bomba no diagrama e TON com reles)
        if (spec.bomba && spec.has_relays) {
            files['include/bomba_posto.h'] = this._genBombaLibH();
            files['src/bomba_posto.cpp'] = this._genBombaLibCpp();
            files['include/bomba.h'] = this._genBombaH(spec);
            files['src/bomba.cpp'] = this._genBombaCpp(spec);
            if (spec.bomba.leitor === 'wiegand_ai') {
                files['include/wiegand.h'] = this._genWiegandLibH();
                files['src/wiegand.cpp'] = this._genWiegandLibCpp();
                files['include/wiegand_ai.h'] = this._genWiegandAiH();
                files['src/wiegand_ai.cpp'] = this._genWiegandAiCpp();
            }
        }

        // Medidor SSU (NBR 14522) na entrada SU+: lib do parser + glue (so' com medidor no diagrama)
        if (spec.ssu) {
            files['include/ssu_nbr14522.h'] = this._genSsuLibH();
            files['src/ssu_nbr14522.cpp'] = this._genSsuLibCpp();
            files['include/ssu.h'] = this._genSsuH();
            files['src/ssu.cpp'] = this._genSsuCpp(spec);
        }

        // OTA depende de WiFi + MQTT_TOPIC_BASE. Sem WiFi, remove do projeto.
        if (!spec.wifi) {
            delete files['src/ota.cpp'];
            delete files['include/ota.h'];
        }

        return { name: spec.name, files, warnings: spec.warnings, spec };
    }

    // ---- inverter_tcp.h ----
    _genInverterTcpH(spec) {
        // Tipos lidos via Modbus TCP (espelha _processTCP.deviceTypes).
        // Antes só 'inversor' entrava — bug fazia power_meter atrás de datalogger ser silenciosamente ignorado.
        const TCP_READABLE_TYPES = ['inversor', 'power_meter', 'medidor_comum', 'rele_protecao', 'encoder'];
        const count = spec.tcp_devices.filter(d => TCP_READABLE_TYPES.includes(d.type)).length;
        return `#ifndef INVERTER_TCP_H
#define INVERTER_TCP_H
#include <stdint.h>

// Callback de publicacao: subtopic relativo a MQTT_TOPIC_BASE, payload JSON.
typedef void (*tcp_publish_fn)(const char* subtopic, const char* payload);

// Inicializa cliente TCP do datalogger e imprime configuracao.
void inverter_tcp_init();

// Round-robin: le UM inversor por chamada e acumula amostras (avg) +
// salva ultima leitura (last) + snapshot inicial de delta. Chamar a cada
// READ_INTERVAL_MS (no loop principal). Distribui carga no datalogger.
void inverter_tcp_sample_one();

// Calcula medias/deltas acumulados e publica JSON por inversor.
// Chamar a cada PUBLISH_INTERVAL_MS. Zera acumuladores apos publicar.
void inverter_tcp_publish_all(tcp_publish_fn publish);

// Executa comando (bo_map) de um device TCP direto pelo nome — write de coil
// (FC05) ou registrador (FC06) via MBAP. Retorna false se o device/cmd nao
// existir no lado TCP (o chamador tenta RS485 primeiro; este e' o fallback).
bool inverter_tcp_exec_command(const char* device_name, const char* cmd_id, int addr = 0, int32_t valor = 0, bool tem_valor = false);

// SOE: drena a fila de eventos (EVENTCOUNT + EVENT via FC04) dos devices TCP
// cujo catalogo tem a chave 'eventos'. Publica evento cru no subtopico "evt".
void inverter_tcp_events_poll(tcp_publish_fn publish);

#define TCP_INVERTER_COUNT ${count}
extern const uint8_t TCP_INVERTER_IDS[];

#endif
`;
    }

    // ---- inverter_tcp.cpp ----
    // Gera reader dinamico a partir de cat.ai_blocks/ai_map de cada inversor.
    // Estrutura espelha _genDeviceReader (RS485): sample acumula, publish consolida.
    // Diferenca chave vs RS485: transporte e' MBAP/TCP em vez de ModbusMaster RTU.
    _genInverterTcpCpp(spec) {
        // Aceita qualquer device-com-catalogo conectado via gateway (datalogger).
        // Antes só 'inversor' entrava — power_meter atrás de datalogger não era gerado.
        const TCP_READABLE_TYPES = ['inversor', 'power_meter', 'medidor_comum', 'rele_protecao', 'encoder'];
        const invs = spec.tcp_devices.filter(d => TCP_READABLE_TYPES.includes(d.type) && d.gateway);
        if (invs.length === 0) {
            return `#include "inverter_tcp.h"
void inverter_tcp_init() {}
void inverter_tcp_sample_one() {}
void inverter_tcp_publish_all(tcp_publish_fn) {}
bool inverter_tcp_exec_command(const char*, const char*, int, int32_t, bool) { return false; }
void inverter_tcp_events_poll(tcp_publish_fn) {}
const uint8_t TCP_INVERTER_IDS[] = {};
`;
        }

        // Gateway (todos os inversores TCP via datalogger compartilham o mesmo gateway)
        const gw = invs[0].gateway;
        const ids = invs.map(i => i.modbus_address).join(', ');

        let cpp = `#include "inverter_tcp.h"
#include "config.h"
#include "eth.h"
#include <WiFi.h>
#include <WiFiClient.h>
#include <ArduinoJson.h>
#include <esp_task_wdt.h>
#include <string.h>
#include <math.h>
#include <time.h>

// Gateway (Datalogger) — compartilhado por todos os inversores TCP
#define GATEWAY_IP      "${gw.ip}"
#define GATEWAY_PORT    ${gw.port}
#define GATEWAY_TIMEOUT ${gw.timeout_ms}

const uint8_t TCP_INVERTER_IDS[] = {${ids}};

static WiFiClient _wifiTcpClient;
static uint16_t _txId = 0;

// Motivo da ultima falha de leitura TCP (timeout/exception/id_fc/bytecount/incomplete).
// Publicado no payload no_samples pra diagnostico REMOTO (sem serial).
static const char* _tcp_last_fail_reason = "none";

// Helpers locais — duplicados do modbus_meter.cpp para escopo deste arquivo.
// Mantemos copia local porque _publish_tcp_inv_<idx> (gerada abaixo) os usa
// quando o tipo do catalogo declara publish.timestamp_format='datetime' ou
// tem campo work_state no grupo 'status'.

// Timestamp formatado "DD/MM/YYYY HH:MM:SS" no timezone local.
// Fallback "0" (epoch zero) se o relogio nao estiver sincronizado — o ingestion
// trata como timestamp numerico valido e usa now do server como timestamp_dados.
static String _format_timestamp_str() {
    time_t now = time(nullptr);
    if (now < 1700000000) return String("0");
    struct tm* t = localtime(&now);
    char buf[24];
    sprintf(buf, "%02d/%02d/%04d %02d:%02d:%02d",
            t->tm_mday, t->tm_mon + 1, t->tm_year + 1900,
            t->tm_hour, t->tm_min, t->tm_sec);
    return String(buf);
}

// Mapeia codigo de work_state Sungrow -> texto.
static const char* _work_state_text(uint16_t s) {
    switch (s) {
        case 0x0000: return "Run";
        case 0x8000: return "Stop";
        case 0x1300: return "Key Stop";
        case 0x1500: return "Emergency Stop";
        case 0x1400: return "Standby";
        case 0x1200: return "Initial Standby";
        case 0x1600: return "Starting";
        case 0x9100: return "Alarm Run";
        case 0x8100: return "Derating Run";
        case 0x8200: return "Dispatch Run";
        case 0x5500: return "Fault";
        case 0x2500: return "Communication Fault";
        case 0x1111: return "Uninitialized";
        default:               return "Unknown";
    }
}

// Retorna ponteiro pro Client correto baseado na interface ativa.
// Antes usava WiFiClient fixo + check WiFi.isConnected() — quebrava quando rodando
// so' por Ethernet (WiFi.mode(OFF) -> isConnected() == false -> retornava sempre falha
// sem nem tentar conectar TCP). Agora funciona em ambas as interfaces.
static Client* _active_tcp_client() {
    // Socket PROPRIO do Modbus TCP: o eth_get_client() e' o transport do MQTT. Dividir o
    // mesmo EthernetClient fazia cada stop()/connect() do Modbus derrubar o MQTT (rc=-3 a
    // cada ~32 s com medidor TCP mudo, NEXON-223). W5500 tem 8 sockets.
    if (eth_connected()) return &eth_get_modbus_client();
    if (WiFi.isConnected()) return &_wifiTcpClient;
    return nullptr;
}

// 10^e por inteiro (e pode ser negativo). Evita pull de powf; deterministico em FPU/no-FPU.
static inline float _pow10i(int e){ float r=1.0f; if(e>=0){ for(int i=0;i<e;i++) r*=10.0f; } else { for(int i=0;i<-e;i++) r/=10.0f; } return r; }

void inverter_tcp_init() {
    Serial.printf("[TCP-INV] Gateway: %s:%d (timeout %dms)\\n",
        GATEWAY_IP, GATEWAY_PORT, GATEWAY_TIMEOUT);
    Serial.printf("[TCP-INV] Inversores: ");
    for (uint8_t i = 0; i < sizeof(TCP_INVERTER_IDS); i++) {
        Serial.printf("ID%d ", TCP_INVERTER_IDS[i]);
    }
    Serial.println();
}

// Gerencia a conexao TCP compartilhada. Reconecta se cair OU se o alvo (ip:port)
// mudou — permite datalogger (MBAP) e conversor (RTU) em IPs distintos na mesma
// TON com um unico Client. Retorna o Client conectado (ou nullptr).
static char     _tcp_cur_ip[40] = "";
static uint16_t _tcp_cur_port = 0;
static Client* _tcp_ensure_conn(const char* ip, uint16_t port, uint32_t timeout) {
    Client* tcp = _active_tcp_client();
    if (!tcp) return nullptr;
    bool targetChanged = (strcmp(_tcp_cur_ip, ip) != 0) || (_tcp_cur_port != port);
    if (tcp->connected() && targetChanged) {
        tcp->stop();
    }
    if (!tcp->connected()) {
        tcp->setTimeout(timeout / 1000);
        if (!tcp->connect(ip, port)) {
            Serial.printf("[TCP-INV] Falha ao conectar em %s:%d\\n", ip, port);
            _tcp_cur_ip[0] = 0;
            return nullptr;
        }
        strncpy(_tcp_cur_ip, ip, sizeof(_tcp_cur_ip) - 1);
        _tcp_cur_ip[sizeof(_tcp_cur_ip) - 1] = 0;
        _tcp_cur_port = port;
    }
    return tcp;
}

// CRC16 Modbus (poly 0xA001) — transporte RTU-sobre-TCP do conversor.
static uint16_t _modbus_crc16(const uint8_t* buf, uint16_t len) {
    uint16_t crc = 0xFFFF;
    for (uint16_t i = 0; i < len; i++) {
        crc ^= buf[i];
        for (uint8_t b = 0; b < 8; b++) {
            if (crc & 0x0001) { crc >>= 1; crc ^= 0xA001; }
            else crc >>= 1;
        }
    }
    return crc;
}

// Helper Modbus TCP (MBAP) — datalogger. Comportamento identico ao anterior;
// so' passou a receber ip/port/timeout e usar o gerenciador de conexao.
// Ultimo codigo de excecao Modbus visto pelo _modbus_tcp_read (0 = nenhum).
// Necessario pro SOE: excecao (tip. 2) na leitura do EVENT = fila vazia (NORMAL, nao erro).
static uint8_t _tcp_last_exc = 0;
// SOE seta true em volta da leitura do EVENT: excecao esperada (fila vazia) nao loga —
// senao o Serial seria inundado com "Excecao 0x02" a cada poll de fila vazia (~2s).
static bool _tcp_quiet_exc = false;

static bool _modbus_tcp_read(const char* ip, uint16_t port, uint32_t timeout,
                             uint8_t slave, uint8_t func, uint16_t addr, uint16_t count, uint16_t *out) {
    _tcp_last_exc = 0;
    Client* tcp = _tcp_ensure_conn(ip, port, timeout);
    if (!tcp) return false;

    _txId++;
    uint8_t req[12];
    // MBAP Header
    req[0] = _txId >> 8; req[1] = _txId & 0xFF;
    req[2] = 0; req[3] = 0;      // Protocol ID = 0
    req[4] = 0; req[5] = 6;      // Length = 6
    req[6] = slave;              // Unit ID
    // PDU
    req[7] = func;
    req[8] = addr >> 8; req[9] = addr & 0xFF;
    req[10] = count >> 8; req[11] = count & 0xFF;

    tcp->write(req, 12);
    tcp->flush();

    uint32_t t0 = millis();
    while (tcp->available() < 9 && millis() - t0 < timeout) {
        delay(5);
        esp_task_wdt_reset();
    }
    if (tcp->available() < 9) {
        Serial.printf("[TCP-INV] Timeout slave=%d func=%d addr=%d\\n", slave, func, addr);
        _tcp_last_fail_reason = "timeout";
        return false;
    }

    uint8_t hdr[9];
    tcp->readBytes(hdr, 9);
    if (hdr[7] & 0x80) {
        _tcp_last_exc = hdr[8];
        if (!_tcp_quiet_exc) Serial.printf("[TCP-INV] Excecao Modbus slave=%d: 0x%02X\\n", slave, hdr[8]);
        while (tcp->available()) tcp->read();
        _tcp_last_fail_reason = "exception";
        return false;
    }

    uint8_t byteCount = hdr[8];
    uint8_t buf[256];
    tcp->readBytes(buf, byteCount);

    for (uint16_t i = 0; i < count; i++) {
        out[i] = (buf[i*2] << 8) | buf[i*2+1];
    }
    return true;
}

// Helper Modbus TCP (MBAP) para BITS — FC02 (discrete inputs) / FC01 (coils).
// Resposta empacota bits em bytes (LSB primeiro), diferente dos registradores.
// out deve ter ceil(count/8) bytes. Usado pelos blocos BI dos reles (protecoes).
static bool _modbus_tcp_read_bits(const char* ip, uint16_t port, uint32_t timeout,
                                  uint8_t slave, uint8_t func, uint16_t addr, uint16_t count, uint8_t *out) {
    Client* tcp = _tcp_ensure_conn(ip, port, timeout);
    if (!tcp) return false;

    _txId++;
    uint8_t req[12];
    req[0] = _txId >> 8; req[1] = _txId & 0xFF;
    req[2] = 0; req[3] = 0;
    req[4] = 0; req[5] = 6;
    req[6] = slave;
    req[7] = func;
    req[8] = addr >> 8; req[9] = addr & 0xFF;
    req[10] = count >> 8; req[11] = count & 0xFF;

    tcp->write(req, 12);
    tcp->flush();

    uint32_t t0 = millis();
    while (tcp->available() < 9 && millis() - t0 < timeout) {
        delay(5);
        esp_task_wdt_reset();
    }
    if (tcp->available() < 9) {
        Serial.printf("[TCP-INV] Timeout(bits) slave=%d func=%d addr=%d\\n", slave, func, addr);
        _tcp_last_fail_reason = "timeout_bits";
        return false;
    }

    uint8_t hdr[9];
    tcp->readBytes(hdr, 9);
    if (hdr[7] & 0x80) {
        Serial.printf("[TCP-INV] Excecao Modbus(bits) slave=%d: 0x%02X\\n", slave, hdr[8]);
        while (tcp->available()) tcp->read();
        _tcp_last_fail_reason = "exception_bits";
        return false;
    }

    uint8_t byteCount = hdr[8];
    uint8_t expected = (count + 7) / 8;
    if (byteCount > 250 || byteCount < expected) {
        Serial.printf("[TCP-INV] byteCount(bits) invalido: %d (esperado %d)\\n", byteCount, expected);
        while (tcp->available()) tcp->read();
        _tcp_last_fail_reason = "bytecount_bits";
        return false;
    }
    tcp->readBytes(out, expected);
    // Drena bytes excedentes (byteCount > esperado nao deveria ocorrer, mas nao trava)
    for (uint8_t i = expected; i < byteCount; i++) tcp->read();
    return true;
}

// Helper Modbus TCP (MBAP) para ESCRITA — FC05 (write single coil) / FC06 (write
// single register). Usado pelos comandos (bo_map) de reles TCP diretos (trip/close/
// reset). Resposta de sucesso e' o eco do request (12 bytes); excecao vem com 0x80.
static bool _modbus_tcp_write(const char* ip, uint16_t port, uint32_t timeout,
                              uint8_t slave, uint8_t func, uint16_t addr, uint16_t value) {
    Client* tcp = _tcp_ensure_conn(ip, port, timeout);
    if (!tcp) return false;

    _txId++;
    uint8_t req[12];
    req[0] = _txId >> 8; req[1] = _txId & 0xFF;
    req[2] = 0; req[3] = 0;
    req[4] = 0; req[5] = 6;
    req[6] = slave;
    req[7] = func;
    req[8] = addr >> 8; req[9] = addr & 0xFF;
    req[10] = value >> 8; req[11] = value & 0xFF;

    tcp->write(req, 12);
    tcp->flush();

    uint32_t t0 = millis();
    while (tcp->available() < 9 && millis() - t0 < timeout) {
        delay(5);
        esp_task_wdt_reset();
    }
    if (tcp->available() < 9) {
        Serial.printf("[TCP-INV] Timeout(write) slave=%d func=%d addr=%d\\n", slave, func, addr);
        _tcp_last_fail_reason = "timeout_write";
        return false;
    }
    uint8_t resp[12];
    uint8_t got = tcp->readBytes(resp, 9);
    if (resp[7] & 0x80) {
        Serial.printf("[TCP-INV] Excecao Modbus(write) slave=%d func=%d: 0x%02X\\n", slave, func, resp[8]);
        while (tcp->available()) tcp->read();
        return false;
    }
    while (tcp->available()) tcp->read();   // resto do eco
    return got >= 9 && resp[7] == func;
}

// Helper Modbus TCP (MBAP) — FC15 (write multiple coils), ate 8 bits num byte.
// Necessario para comandos DPC (double-bit, ex: CB-1 do 7SR5): manual manda
// escrever o PAR de bits via FC15 com valor 01 (Off/abre) ou 10 (On/fecha).
static bool _modbus_tcp_write_coils(const char* ip, uint16_t port, uint32_t timeout,
                                    uint8_t slave, uint16_t addr, uint16_t count, uint8_t bits) {
    if (count == 0 || count > 8) return false;
    Client* tcp = _tcp_ensure_conn(ip, port, timeout);
    if (!tcp) return false;

    _txId++;
    uint8_t req[14];
    req[0] = _txId >> 8; req[1] = _txId & 0xFF;
    req[2] = 0; req[3] = 0;
    req[4] = 0; req[5] = 8;          // length: unit(1)+fc(1)+addr(2)+cnt(2)+bytecount(1)+data(1)
    req[6] = slave;
    req[7] = 0x0F;
    req[8] = addr >> 8; req[9] = addr & 0xFF;
    req[10] = count >> 8; req[11] = count & 0xFF;
    req[12] = 1;                     // byte count
    req[13] = bits;                  // LSB = primeiro coil

    tcp->write(req, 14);
    tcp->flush();

    uint32_t t0 = millis();
    while (tcp->available() < 9 && millis() - t0 < timeout) {
        delay(5);
        esp_task_wdt_reset();
    }
    if (tcp->available() < 9) {
        Serial.printf("[TCP-INV] Timeout(fc15) slave=%d addr=%d\\n", slave, addr);
        return false;
    }
    uint8_t resp[12];
    uint8_t got = tcp->readBytes(resp, 9);
    if (resp[7] & 0x80) {
        Serial.printf("[TCP-INV] Excecao Modbus(fc15) slave=%d: 0x%02X\\n", slave, resp[8]);
        while (tcp->available()) tcp->read();
        return false;
    }
    while (tcp->available()) tcp->read();
    return got >= 9 && resp[7] == 0x0F;
}

// Helper Modbus RTU-sobre-TCP + CRC16 — conversor (USR transparente). Espelha o
// readModbusBlock antigo: frame RTU com CRC, valida ID/FC/byteCount/CRC e REJEITA
// frame corrompido (em link instavel nao deixa passar 0xFFFF/lixo como dado).
static bool _modbus_rtu_tcp_read(const char* ip, uint16_t port, uint32_t timeout,
                                 uint8_t slave, uint8_t func, uint16_t addr, uint16_t count, uint16_t *out) {
    Client* tcp = _tcp_ensure_conn(ip, port, timeout);
    if (!tcp) return false;

    uint8_t req[8];
    req[0] = slave;
    req[1] = func;
    req[2] = addr >> 8; req[3] = addr & 0xFF;
    req[4] = count >> 8; req[5] = count & 0xFF;
    uint16_t crc = _modbus_crc16(req, 6);
    req[6] = crc & 0xFF; req[7] = (crc >> 8) & 0xFF;   // CRC little-endian

    while (tcp->available()) tcp->read();   // flush anti-dessincronizacao
    tcp->write(req, 8);
    tcp->flush();

    // Resposta RTU: [ID][FC][ByteCount][dados...][CRC_L][CRC_H] — minimo 5 bytes.
    uint32_t t0 = millis();
    while (tcp->available() < 5 && millis() - t0 < timeout) {
        delay(5);
        esp_task_wdt_reset();
    }
    if (tcp->available() < 5) {
        Serial.printf("[TCP-INV] Timeout(rtu) slave=%d func=%d addr=%d\\n", slave, func, addr);
        _tcp_last_fail_reason = "timeout";
        return false;
    }

    uint8_t hdr[3];
    tcp->readBytes(hdr, 3);   // ID + FC + ByteCount
    if (hdr[1] & 0x80) {
        Serial.printf("[TCP-INV] Excecao Modbus(rtu) slave=%d: 0x%02X\\n", slave, hdr[1]);
        while (tcp->available()) tcp->read();
        _tcp_last_fail_reason = "exception";
        return false;
    }
    if (hdr[0] != slave || hdr[1] != func) {
        Serial.printf("[TCP-INV] ID/FC invalido(rtu) slave=%d\\n", slave);
        while (tcp->available()) tcp->read();
        _tcp_last_fail_reason = "id_fc";
        return false;
    }
    uint8_t byteCount = hdr[2];
    if (byteCount != count * 2) {
        Serial.printf("[TCP-INV] byteCount invalido(rtu) slave=%d: %d\\n", slave, byteCount);
        while (tcp->available()) tcp->read();
        _tcp_last_fail_reason = "bytecount";
        return false;
    }

    t0 = millis();
    while (tcp->available() < (byteCount + 2) && millis() - t0 < timeout) {
        delay(2);
        esp_task_wdt_reset();
    }
    if (tcp->available() < (byteCount + 2)) {
        Serial.printf("[TCP-INV] Resposta(rtu) incompleta slave=%d\\n", slave);
        _tcp_last_fail_reason = "incomplete";
        return false;
    }

    uint8_t data[256];
    tcp->readBytes(data, byteCount);
    uint8_t crcBytes[2];
    tcp->readBytes(crcBytes, 2);

    uint8_t full[3 + 256];
    memcpy(full, hdr, 3);
    memcpy(full + 3, data, byteCount);
    uint16_t rxCRC = crcBytes[0] | (crcBytes[1] << 8);
    uint16_t calcCRC = _modbus_crc16(full, 3 + byteCount);
    if (rxCRC != calcCRC) {
        Serial.printf("[TCP-INV] CRC invalido(rtu) slave=%d — frame descartado\\n", slave);
        _tcp_last_fail_reason = "crc";   // frame chegou completo mas corrompido (ruido/baud/paridade) — distinguivel remoto
        return false;
    }

    for (uint16_t i = 0; i < count; i++) {
        out[i] = (data[i*2] << 8) | data[i*2+1];
    }
    return true;
}

`;

        // Gera state + sample + publish por inversor
        invs.forEach((inv, idx) => {
            cpp += this._genTcpInverterReader(inv, idx);
            cpp += this._genTcpDeviceEventPoll(inv, idx);   // SOE (so se cat.eventos + MBAP)
        });

        // Round-robin sample (1 inversor por chamada)
        const _agendaTcp = (typeof AgendaLeituraGen !== 'undefined') ? AgendaLeituraGen.plano(invs, 4000) : null;
        if (_agendaTcp) {
            cpp += AgendaLeituraGen.gerar({ prefixo: '_agt', devs: invs, cicloMs: 4000, fnSample: 'inverter_tcp_sample_one', fnPublish: 'inverter_tcp_publish_all',
                assinaturaPublish: 'tcp_publish_fn publish', sample: (i) => `_sample_tcp_inv_${i}()`, publish: (i) => `_publish_tcp_inv_${i}(publish)`,
                nome: (i) => invs[i].name || `inv${i}` });
            cpp += `
`;
        } else {
        cpp += `
// =============================================================================
// Despacho publico: round-robin sample + broadcast publish
// =============================================================================
static int _rr_tcp_idx = 0;
static const int _tcp_inv_count = ${invs.length};

void inverter_tcp_sample_one() {
    switch (_rr_tcp_idx) {
`;
        invs.forEach((_, idx) => {
            cpp += `        case ${idx}: _sample_tcp_inv_${idx}(); break;\n`;
        });
        cpp += `    }
    _rr_tcp_idx = (_rr_tcp_idx + 1) % _tcp_inv_count;
}

void inverter_tcp_publish_all(tcp_publish_fn publish) {
    if (!publish) return;
`;
        invs.forEach((_, idx) => {
            cpp += `    _publish_tcp_inv_${idx}(publish);\n`;
        });
        cpp += `}
`;
        }
        cpp += `
// Comandos (bo_map) de devices TCP diretos — write FC05/FC06 via MBAP.
// Espelha modbus_exec_command (RS485): match por nome do device + cmd_id;
// steps[] = multi-write sequencial (SBO). So devices MBAP (datalogger/direto);
// rele atras de conversor rtu_tcp nao entra (write RTU+CRC nao implementado).
bool inverter_tcp_exec_command(const char* device_name, const char* cmd_id, int addr, int32_t valor, bool tem_valor) {
    if (!device_name || !cmd_id) return false;
`;
        invs.forEach((dev) => {
            const bo = (dev.catalog_device && dev.catalog_device.bo_map) || {};
            const cmds = Object.entries(bo);
            const gwd = dev.gateway || {};
            if (cmds.length === 0 || gwd.mode === 'rtu_tcp') return;
            const wArgs = `"${gwd.ip || ''}", ${gwd.port || 502}, ${gwd.timeout_ms || 2000}, ${dev.modbus_address}`;
            cpp += `    if (strcmp(device_name, "${this._escStr(dev.name)}") == 0 && (addr == 0 || addr == ${Number(dev.modbus_address) || 0})) {\n`;
            // Um "step" vira uma chamada _modbus_tcp_write / _modbus_tcp_write_coils:
            //   { func: 0x05, coil: N }               -> FC05, valor 0xFF00 (ON)
            //   { func: 0x06, register: N, value: V }  -> FC06
            //   { func: 0x0F, addr: N, count: C, value: V } -> FC15 (DPC double-bit:
            //       value 1 = Off/abre [bits 01], value 2 = On/fecha [bits 10])
            const emitTcpStep = (step) => {
                const sFunc = step.func || 0x06;
                if (sFunc === 0x05) {
                    if (step.coil === undefined) { console.warn('[gen] step tcp func 0x05 exige coil'); return null; }
                    return `            if (!_modbus_tcp_write(${wArgs}, 0x05, ${step.coil}, 0xFF00)) return false;\n`;
                } else if (sFunc === 0x06) {
                    if (step.register === undefined) { console.warn('[gen] step tcp func 0x06 exige register'); return null; }
                    const v = this._valorExpr(step.value, 1);
                    return `            if (!_modbus_tcp_write(${wArgs}, 0x06, ${step.register}, ${v})) return false;\n`;
                } else if (sFunc === 0x0F) {
                    if (step.addr === undefined) { console.warn('[gen] step tcp func 0x0F exige addr'); return null; }
                    const cnt = Number(step.count) || 2;
                    const bits = Number(step.value) || 1;
                    return `            if (!_modbus_tcp_write_coils(${wArgs}, ${step.addr}, ${cnt}, ${bits})) return false;\n`;
                }
                console.warn(`[gen] step tcp func 0x${sFunc.toString(16)} nao suportada`);
                return null;
            };
            cmds.forEach(([cid, m]) => {
                if (Array.isArray(m.steps)) {
                    cpp += `        if (strcmp(cmd_id, "${this._escStr(cid)}") == 0) {\n`;
                    cpp += this._guardaValor(m);
                    const delayMs = m.delay_ms || 0;
                    let valid = 0;
                    m.steps.forEach((step, sIdx) => {
                        if (sIdx > 0 && delayMs > 0) cpp += `            delay(${delayMs});\n`;
                        const line = emitTcpStep(step);
                        if (line) { cpp += line; valid++; }
                    });
                    cpp += valid > 0 ? `            return true;\n        }\n` : `        }\n`;
                } else {
                    const line = emitTcpStep(m);
                    if (line) {
                        cpp += `        if (strcmp(cmd_id, "${this._escStr(cid)}") == 0) {\n`;
                        cpp += this._guardaValor(m);
                        cpp += line;
                        cpp += `            return true;\n        }\n`;
                    }
                }
            });
            cpp += `        return false;   // device achado mas cmd_id desconhecido\n    }\n`;
        });
        cpp += `    return false;
}

// SOE: drena a fila de eventos dos devices TCP que tem buffer no catalogo (MBAP).
void inverter_tcp_events_poll(tcp_publish_fn publish) {
    if (!publish) return;
`;
        invs.forEach((dev, idx) => {
            const gwd = dev.gateway || {};
            if (dev.catalog_device && dev.catalog_device.eventos && gwd.mode !== 'rtu_tcp') {
                cpp += `    _tcp_evt_poll_dev_${idx}(publish);\n`;
            }
        });
        cpp += `}
`;
        return cpp;
    }

    // Gera estado, _sample_tcp_inv_<idx>() e _publish_tcp_inv_<idx>(publish) para um inversor TCP.
    // Espelha _genDeviceReader (RS485): mesma classificacao avg/last/delta, mesmo _decodeExpr,
    // mesmas convencoes de state. Diferenca: transporte e' _modbus_tcp_read em vez de _mb.*.
    _genTcpInverterReader(inv, idx) {
        const cat = inv.catalog_device || {};
        const blocks = cat.ai_blocks || [];
        // Aplica overrides do diagrama (props.current_scale_override / voltage_scale_override)
        // antes de processar o ai_map — escalas dos campos i*/v* podem ser sobrescritas
        // por dispositivo sem mexer no catalogo.
        const aiMap = this._applyScaleOverrides(cat.ai_map || {}, inv);
        const scales = cat.scales || {};
        const wordOrder = cat.word_order || 'high_first';
        // BI (protecoes/status de rele) via FC02: suportado no transporte MBAP
        // (datalogger/direto). No modo rtu_tcp (conversor USR) ainda nao — o parse
        // de bits RTU+CRC nao foi implementado; rele atras de conversor le so AI.
        //
        // Dois esquemas de catalogo:
        //   legado: bi_block {start,count} unico + bi_map {pid:{coil}} (coil rel. ao start)
        //   novo:   bi_blocks [{start,count},...] + bi_map {pid:{block,bit}}
        // O novo existe porque o mapa do 7SR5 tem bits ESPARSOS (enderecos nao
        // mapeados entre eles dao excecao 2) — cada cluster mapeado vira um bloco.
        const biMapAll = cat.bi_map || {};
        const biMbap = inv.gateway && inv.gateway.mode !== 'rtu_tcp';
        const biBlocks = Array.isArray(cat.bi_blocks) && cat.bi_blocks.length > 0
            ? cat.bi_blocks
            : (cat.bi_block ? [cat.bi_block] : []);
        // Normaliza: legado {coil} -> {block:0, bit:coil}
        const biEntries = (biBlocks.length > 0 && biMbap)
            ? Object.entries(biMapAll)
                .map(([pid, m]) => [pid, (m.bit !== undefined && m.block !== undefined)
                    ? m : (m.coil !== undefined ? { block: 0, bit: m.coil } : null)])
                .filter(([, m]) => m && m.block < biBlocks.length)
            : [];
        const biCount = biEntries.length;
        if (biBlocks.length > 0 && !biMbap && Object.keys(biMapAll).length > 0) {
            console.warn(`[gen] ${inv.name}: bi via conversor (rtu_tcp) nao suportado — protecoes/BI nao serao lidas`);
        }
        const slave = inv.modbus_address;
        const name = inv.name || `inv_${slave}`;
        const nameEsc = this._escStr(name);
        // Topico inclui addr Modbus como sufixo — espelha _genDeviceReader (RS485)
        // para consistencia: "Inversor_1/data", "Power_Meter_1/data" etc.
        const topicName = `${name}_${slave}`;
        const subtopicEsc = this._escStr(`${topicName}/data`);

        if (blocks.length === 0) {
            return `
// =============================================================================
// ${name} (slave ${slave}) — cadastro sem ai_blocks. Reader vazio.
// =============================================================================
static void _sample_tcp_inv_${idx}() {
    Serial.println("[TCP-INV] ${nameEsc}: cadastro sem ai_blocks — skip");
}
static void _publish_tcp_inv_${idx}(tcp_publish_fn publish) {
    publish("${subtopicEsc}", "{\\"error\\":\\"no_ai_blocks\\"}");
}

`;
        }

        // Offsets cumulativos pra mapear (block, offset_local) -> indice no buffer concatenado
        const blockOffsets = [];
        let acc = 0;
        for (const b of blocks) { blockOffsets.push(acc); acc += b.count; }
        const totalRegs = Math.max(acc, 1);

        // Classificacao por modo (igual RS485)
        const avgFields = [];
        const lastFields = [];
        const deltaFields = [];

        for (const [pid, m] of Object.entries(aiMap)) {
            if (m.block === undefined || m.offset === undefined) continue;
            if (m.block >= blocks.length) continue;
            const base = blockOffsets[m.block];
            const i0 = base + m.offset;
            const scale = this._resolveScale(m.scale, scales);
            let decoder = this._decodeExpr(m.dataType || 'U16', 'buf', i0, scale, m, wordOrder);
            if (!decoder) continue;
            // Casa decimal por campo (espelha apply_factor). Aplicado ANTES do TP/TC.
            // Multiplicacao comuta, mas a ordem casa com a semantica e com o RS485.
            if (m.decimal_src && cat.decimal_regs && !this._tpTcDisabled()) {
                const _dv = m.decimal_src === 'dpt' ? '_fDPT'
                          : m.decimal_src === 'dct' ? '_fDCT'
                          : m.decimal_src === 'dpq' ? '_fDPQ' : null;
                if (_dv) decoder = `(${decoder}) * ${_dv}`;
            }
            // SIGN do M160 (reg 36 byte baixo: bit7=Pa bit6=Pb bit5=Pc bit4=Pt bit3=Qa bit2=Qb bit1=Qc bit0=Qt; 1 = negativo).
            // Valor = |raw| com o sinal do bit (funciona com registro em magnitude ou ja assinado).
            if (m.sign_bit != null && cat.decimal_regs && !this._tpTcDisabled()) {
                const _b = Number(m.sign_bit) | 0;
                decoder = `(((_lSIGN >> ${_b}) & 1) ? -fabsf(${decoder}) : fabsf(${decoder}))`;
            }
            // Fator TP/TC (mesma logica do RS485): _fTP/_fTC/_fatorEnergia computados em _sample_tcp_inv.
            if (m.apply_factor && cat.tp_tc && !this._tpTcDisabled()) {
                const _fv = m.apply_factor === 'tp' ? '_fTP'
                          : m.apply_factor === 'tc' ? '_fTC'
                          : m.apply_factor === 'tp_tc' ? '_fatorEnergia' : null;
                if (_fv) decoder = `(${decoder}) * ${_fv}`;
            }
            const entry = { pid, decoder, format: m.format || null };
            const mode = m.mode || 'avg';
            if (mode === 'last') lastFields.push(entry);
            else if (mode === 'delta') deltaFields.push(entry);
            else avgFields.push(entry);
        }

        const totalFields = avgFields.length + lastFields.length + deltaFields.length;

        let cpp = `
// =============================================================================
// ${name} — ${cat.fabricante || '?'} ${cat.modelo || cat.tipo || '?'} (slave ${slave})
// ${blocks.length} blocos | ${totalFields} pontos AI (${avgFields.length} avg, ${lastFields.length} last, ${deltaFields.length} delta)${biCount > 0 ? ` | ${biCount} pontos BI (FC02)` : ''}
// word_order: ${wordOrder}
// =============================================================================
struct _TcpDs${idx}State {
    double sum_[${Math.max(avgFields.length, 1)}];
    int samples;
    float last_[${Math.max(totalFields, 1)}];
    float first_delta_[${Math.max(deltaFields.length, 1)}];
    bool has_first_delta;
    bool valid;
    int fail_streak;
    unsigned long cooldown_until;  // millis() ate quando pular este device (back-off)
    uint32_t tcp_reconnects;       // reconexoes forcadas apos falha (diagnostico remoto)
${biCount > 0 ? `    uint8_t bi_[${biCount}];               // bits de protecao/status (FC02)
    bool bi_valid;                 // ja houve >=1 leitura boa de BI (evita publicar 0 falso)
` : ''}};
static _TcpDs${idx}State _tds${idx} = {};

// Le todos os blocos do inversor e popula buf concatenado.
// Retorna false se qualquer bloco falhar (timeout, excecao, slave invalido).
static bool _read_tcp_inv_${idx}_raw(uint16_t *buf) {
`;
        // Despacha por gateway: datalogger -> MBAP; conversor -> RTU+CRC. ip/port/
        // timeout inline (cada device carrega seu gateway — suporta 2 na mesma TON).
        // Declarado fora do bloco sim/real porque o leitor TP/TC (em _sample_tcp_inv)
        // tambem usa _readFn/_gwArgs.
        const gw = inv.gateway || {};
        const _readFn = (gw.mode === 'rtu_tcp') ? '_modbus_rtu_tcp_read' : '_modbus_tcp_read';
        const _gwArgs = `"${gw.ip || ''}", ${gw.port || 502}, ${gw.timeout_ms || 2000}`;
        if (this._simMode()) {
            cpp += this._genSimFill(aiMap, blocks, blockOffsets);
            cpp += `}\n`;
        } else {
        blocks.forEach((b, bi) => {
            const off = blockOffsets[bi];
            const fnHex = '0x' + b.func.toString(16).padStart(2, '0');
            cpp += `    // Bloco ${bi}: regs ${b.start + 1}-${b.start + b.count}, func ${fnHex}${b.label ? ' — ' + b.label : ''}
    {
        uint16_t tmp${bi}[${b.count}];
        if (!${_readFn}(${_gwArgs}, ${slave}, ${fnHex}, ${b.start}, ${b.count}, tmp${bi})) {
            Serial.printf("[TCP-INV] ${nameEsc}(id${slave}) bloco ${bi} FAIL (reg=${b.start} count=${b.count})\\n");
            return false;
        }
        for (uint16_t i = 0; i < ${b.count}; i++) buf[${off} + i] = tmp${bi}[i];
    }
`;
            if (bi < blocks.length - 1) {
                cpp += `    delay(50);  // espacamento entre blocos pro datalogger respirar
`;
            }
        });

        cpp += `    return true;
}
`;
        }  // fim do else (caminho de leitura TCP real — pulado em sim mode)

        cpp += `
// Le + acumula. Chamar a cada READ_INTERVAL_MS (round-robin em inverter_tcp_sample_one).
static void _sample_tcp_inv_${idx}() {
    // Back-off: device TCP que nao responde fica em cooldown — pula a leitura
    // (que bloquearia o loop ~GATEWAY_TIMEOUT no _modbus_tcp_read) ate expirar.
    // Espelha o leitor RS485; sem isso um device morto (ex: Power_Meter ausente)
    // starva o keepalive do MQTT e a conexao fica flapando.
    if (_tds${idx}.cooldown_until && (long)(millis() - _tds${idx}.cooldown_until) < 0) return;

    uint16_t buf[${totalRegs}];
    if (!_read_tcp_inv_${idx}_raw(buf)) {
        // Falha: fecha o socket p/ o PROXIMO tick reconectar. Reconectar resincroniza
        // o stream RTU-sobre-TCP e faz o conversor resetar o bridge RS485 — e' o que o
        // reboot faz p/ dar 1 leitura boa, aqui a cada falha (e apos cada cooldown, pois
        // o socket fica fechado). Leitura UNICA no ciclo (sem retry) pra nao dobrar o
        // bloqueio do loop se o device estiver mudo — a recuperacao vem no proximo tick.
        Client* _rc = _active_tcp_client();
        if (_rc) _rc->stop();
        _tcp_cur_ip[0] = 0; _tcp_cur_port = 0;   // forca _tcp_ensure_conn a reconectar
        _tds${idx}.tcp_reconnects++;
        _tds${idx}.fail_streak++;
        Serial.printf("[TCP-INV] ${nameEsc}(id${slave}): falha leitura (consecutivas: %d)\\n", _tds${idx}.fail_streak);
        if (_tds${idx}.fail_streak >= MODBUS_FAIL_COOLDOWN_N) {
            _tds${idx}.cooldown_until = millis() + MODBUS_COOLDOWN_MS;
            if (_tds${idx}.cooldown_until == 0) _tds${idx}.cooldown_until = 1;  // 0 = sentinela "sem cooldown"
            Serial.printf("[TCP-INV] ${nameEsc}(id${slave}): cooldown %lus (nao responde) — loop liberado p/ MQTT/cmd\\n", (unsigned long)(MODBUS_COOLDOWN_MS/1000));
        }
        return;
    }
    _tds${idx}.cooldown_until = 0;
    if (_tds${idx}.fail_streak > 0) {
        Serial.printf("[TCP-INV] ${nameEsc}(id${slave}): OK (apos %d falhas)\\n", _tds${idx}.fail_streak);
        _tds${idx}.fail_streak = 0;
    }

`;
        // TP/TC: le reg do medidor via o gateway do device (MBAP ou RTU+CRC) e aplica
        // override do diagrama. Espelha o leitor RS485. So' pra devices com cat.tp_tc.
        if (cat.tp_tc && !this._tpTcDisabled()) {
            const _t = cat.tp_tc;
            const _sTp = (Number(_t.scale_tp) || 1).toFixed(1);
            const _sTc = (Number(_t.scale_tc) || 1).toFixed(1);
            const _tcOv = this._parseScaleOverride(inv.tc_ratio);
            const _tpOv = this._parseScaleOverride(inv.tp_ratio);
            cpp += `    // TP/TC para escalonamento (le reg ${_t.register} via gateway; override do diagrama prevalece)
    float _fTP = 1.0f, _fTC = 1.0f, _fatorEnergia = 1.0f;
    {
        uint16_t _tptc[${_t.count}];
        if (${_readFn}(${_gwArgs}, ${slave}, 0x03, ${_t.register}, ${_t.count}, _tptc)) {
            _fTP = (float)_tptc[${_t.tp_offset}] / ${_sTp}f;
            _fTC = (float)_tptc[${_t.tc_offset}] / ${_sTc}f;
            Serial.printf("[M160] medidor reporta TP=%.0f TC=%.0f\\n", _fTP, _fTC);
        } else {
            Serial.println("[M160] leitura TP/TC FALHOU (rc!=0)");
        }
${_tpOv ? `        _fTP = ${_tpOv.toFixed(1)}f;  // override tp_ratio (diagrama)\n` : ''}${_tcOv ? `        _fTC = ${_tcOv.toFixed(1)}f;  // override tc_ratio (diagrama) — deterministico\n` : ''}        _fatorEnergia = _fTP * _fTC;
        Serial.printf("[M160] usando TP=%.0f TC=%.0f -> fatorEnergia=%.0f\\n", _fTP, _fTC, _fatorEnergia);
    }
`;
        }
        // DPT/DCT/DPQ (casa decimal dinamica, M160): le reg35/36 via gateway e calcula
        // fatores _fDPT/_fDCT/_fDPQ como DELTA do expoente lido vs baseline do scale fixo.
        if (cat.decimal_regs && !this._tpTcDisabled()) {
            const d = cat.decimal_regs, L = d.layout || {};
            const ext = (s) => {
                const cfg = L[s]; if (!cfg) return null;
                const w = cfg.word || 0, base = (cfg.baseline ?? 4);
                const expr = cfg.byte === 'hi' ? `(_dec[${w}] >> 8) & 0xFF` : `_dec[${w}] & 0xFF`;
                return { expr, base, var: `_f${s.toUpperCase()}` };
            };
            const dpt = ext('dpt'), dct = ext('dct'), dpq = ext('dpq');
            cpp += `    // Casas decimais (reg ${d.register}: DPT/DCT/DPQ). value = raw*10^(exp-baseline).
    // Cache do ultimo valor bom (init=baseline => fator 1.0): expoentes mudam raro, entao
    // se a leitura falhar usa o ultimo lido em vez de cair pra 1.0. Retry 3x (flush interno do _readFn).
    static uint8_t _lDPT = ${dpt ? dpt.base : 4}, _lDCT = ${dct ? dct.base : 4}, _lDPQ = ${dpq ? dpq.base : 4}, _lSIGN = 0;   // _lSIGN: ultimo SIGN bom (reg36 lo)
    float _fDPT = 1.0f, _fDCT = 1.0f, _fDPQ = 1.0f;
    {
        uint16_t _dec[${d.count}];
        bool _okDec = false;
        for (int _t = 0; _t < 3 && !_okDec; _t++) _okDec = ${_readFn}(${_gwArgs}, ${slave}, 0x03, ${d.register}, ${d.count}, _dec);
        if (_okDec) {
${dpt ? `            _lDPT = ${dpt.expr};\n` : ''}${dct ? `            _lDCT = ${dct.expr};\n` : ''}${dpq ? `            _lDPQ = ${dpq.expr};\n` : ''}            uint8_t _sign = _dec[${(d.sign && d.sign.word) || 1}] & 0xFF; _lSIGN = _sign;
            Serial.printf("[M160] DPT=%u DCT=%u DPQ=%u SIGN=0x%02X (raw r35=0x%04X r36=0x%04X)\\n", _lDPT, _lDCT, _lDPQ, _sign, _dec[0], _dec[${d.count > 1 ? 1 : 0}]);
        } else {
            Serial.printf("[M160] reg35 falhou — usando ultimo bom DPT=%u DCT=%u DPQ=%u\\n", _lDPT, _lDCT, _lDPQ);
        }
${dpt ? `        _fDPT = _pow10i((int)_lDPT - ${dpt.base});\n` : ''}${dct ? `        _fDCT = _pow10i((int)_lDCT - ${dct.base});\n` : ''}${dpq ? `        _fDPQ = _pow10i((int)_lDPQ - ${dpq.base});\n` : ''}    }
`;
        }
        // Decode + acumulacao avg
        avgFields.forEach((f, i) => {
            cpp += `    float v_${f.pid} = ${f.decoder};\n`;
            cpp += `    _tds${idx}.sum_[${i}] += v_${f.pid};\n`;
        });
        lastFields.forEach((f) => {
            cpp += `    float v_${f.pid} = ${f.decoder};\n`;
        });
        deltaFields.forEach((f, i) => {
            cpp += `    float v_${f.pid} = ${f.decoder};\n`;
            cpp += `    if (!_tds${idx}.has_first_delta) { _tds${idx}.first_delta_[${i}] = v_${f.pid}; }\n`;
        });
        if (deltaFields.length > 0) {
            cpp += `    if (!_tds${idx}.has_first_delta) _tds${idx}.has_first_delta = true;\n`;
        }

        // Salvar last_ em ordem (avg + last + delta)
        let lastIdx = 0;
        [...avgFields, ...lastFields, ...deltaFields].forEach(f => {
            cpp += `    _tds${idx}.last_[${lastIdx++}] = v_${f.pid};\n`;
        });
        cpp += `    _tds${idx}.samples++;\n`;
        cpp += `    _tds${idx}.valid = true;\n`;

        // BI: protecoes/status via FC02 (discrete inputs), MBAP. Falha de BI NAO
        // invalida o ciclo AI — mantem o ultimo estado; bi_valid so vira true apos
        // TODOS os blocos lerem bem no ciclo (gate na publicacao: nunca publica 0
        // "chutado"). Blocos separados porque bits nao-mapeados dao excecao 2.
        if (biCount > 0) {
            cpp += `
    // BI ${biCount} pontos em ${biBlocks.length} bloco(s) FC02
    {
        bool _biOk = true;
`;
            biBlocks.forEach((b, bIdx) => {
                const biFunc = '0x' + (b.func || 0x02).toString(16).padStart(2, '0');
                const biBytes = Math.ceil(b.count / 8);
                cpp += `        uint8_t _bits${bIdx}[${biBytes}];  // start=${b.start} count=${b.count}${b.label ? ' — ' + b.label : ''}
        if (!_modbus_tcp_read_bits(${_gwArgs}, ${slave}, ${biFunc}, ${b.start}, ${b.count}, _bits${bIdx})) _biOk = false;
`;
            });
            cpp += `        if (_biOk) {
`;
            biEntries.forEach(([pid, m], k) => {
                const off = m.bit;
                cpp += `            _tds${idx}.bi_[${k}] = (_bits${m.block}[${Math.floor(off / 8)}] >> ${off % 8}) & 1;  // ${pid}\n`;
            });
            cpp += `            _tds${idx}.bi_valid = true;
        }
    }
`;
        }

        // Log de debug — espelha a lista do RS485 _genDeviceReader.
        // Antes so' listava campos de inversor — power_meter ia silencioso (sem log de sample).
        const preferredOrder = ['posicao', 'vab', 'vbc', 'vca', 'va', 'vb', 'vc',
                                'ia', 'ib', 'ic',
                                'potencia_ativa', 'pa_total', 'dc_total_power',
                                'freq_rede', 'freq', 'fator_potencia', 'fp', 'fp_total',
                                'mppt1_voltage', 'mppt1_v', 'temp_interna',
                                'daily_yield', 'total_yield', 'work_state',
                                'geracao_diaria', 'geracao_total', 'estado_operacao',
                                'energia_ativa_imp', 'consumo_ativa_imp'];
        const logFields = [];
        for (const pid of preferredOrder) {
            if (aiMap[pid] && logFields.length < 7) {   // 7 pra caber V trifasico + I trifasico + freq
                if (avgFields.find(f => f.pid === pid) ||
                    lastFields.find(f => f.pid === pid) ||
                    deltaFields.find(f => f.pid === pid)) {
                    logFields.push(pid);
                }
            }
        }
        if (logFields.length > 0) {
            cpp += `    Serial.printf("[TCP-INV] ${nameEsc}(id${slave}) #%d: ", _tds${idx}.samples);\n`;
            logFields.forEach((pid, i) => {
                cpp += `    Serial.printf("${pid}=%.2f${i < logFields.length - 1 ? ' ' : ''}", v_${pid});\n`;
            });
            cpp += `    Serial.println();\n`;
        }

        cpp += `}

// Publica medias (avg) + last + delta. Zera acumuladores apos publish.
// Estrutura aninhada espelha _genDeviceReader (RS485): usa tipo.ai/bi do catalogo
// para resolver json paths, agrupar por top-level key, e respeitar tipo.group_order.
static void _publish_tcp_inv_${idx}(tcp_publish_fn publish) {
    if (!_tds${idx}.valid || _tds${idx}.samples == 0) {
        // Enriquecido p/ diagnostico REMOTO: motivo da ultima falha + nº de reconexoes.
        char _nsbuf[112];
        snprintf(_nsbuf, sizeof(_nsbuf),
                 "{\\"error\\":\\"no_samples\\",\\"last_fail\\":\\"%s\\",\\"reconnects\\":%lu}",
                 _tcp_last_fail_reason, (unsigned long)_tds${idx}.tcp_reconnects);
        publish("${subtopicEsc}", _nsbuf);
        return;
    }

    int n = _tds${idx}.samples;
    // JSON e payload na HEAP (nao na stack). loopTask tem 8KB de stack;
    // alocar 3KB+3KB na stack aqui causava overflow + Panic em ~67s no projeto
    // Chimarrao com Power_Meter + 2 inversores. Heap fica em ~280KB livres,
    // sobra de sobra pra os 3KB do doc+payload.
    DynamicJsonDocument d(3072);
`;

        // --- Resolver path JSON para cada pid (usa DEVICE_POINTS[tipo]) ---
        const tipo = (typeof DEVICE_POINTS !== 'undefined' && cat.tipo) ? DEVICE_POINTS[cat.tipo] : null;
        const tipoAi = tipo ? (tipo.ai || []) : [];
        const tipoBi = tipo ? (tipo.bi || []) : [];

        // Config de publicacao: timestamp_format, timestamp_position, meta_fields
        const pubCfg = (tipo && tipo.publish) || {};
        const tsFormat   = pubCfg.timestamp_format   || 'epoch';
        const tsPosition = pubCfg.timestamp_position || 'first';
        const metaFields = pubCfg.meta_fields || ['inverter_id', 'samples'];
        const tsExpr = (tsFormat === 'datetime')
            ? '_format_timestamp_str()'
            : '(long)time(nullptr)';

        if (tsPosition === 'first') {
            cpp += `    d["timestamp"] = ${tsExpr};\n`;
        }
        if (metaFields.includes('inverter_id')) {
            cpp += `    d["inverter_id"] = ${slave};\n`;
        }
        if (metaFields.includes('samples')) {
            cpp += `    d["samples"] = n;\n`;
        }
        cpp += `\n`;

        const resolveJsonPath = (pid) => {
            const exactAi = tipoAi.find(a => a.id === pid);
            if (exactAi && exactAi.json) return exactAi.json;
            const exactBi = tipoBi.find(a => a.id === pid);
            if (exactBi && exactBi.json) return exactBi.json;
            for (const a of tipoAi) {
                if (a.per_instance && a.prefix && a.suffix) {
                    const re = new RegExp(`^${a.prefix}\\d+${a.suffix}$`);
                    if (re.test(pid)) return `${a.group || 'dc'}.${pid}`;
                }
            }
            return pid;
        };

        // --- Coleta expressoes fonte para cada pid ---
        const fieldSources = {}; // pid -> { expr, format }
        avgFields.forEach((f, i) => {
            fieldSources[f.pid] = { expr: `(float)(_tds${idx}.sum_[${i}] / n)`, format: f.format, raw: false };
        });
        let lastRunIdx2 = avgFields.length;
        lastFields.forEach((f) => {
            fieldSources[f.pid] = { expr: `_tds${idx}.last_[${lastRunIdx2++}]`, format: f.format, raw: false };
        });
        const deltaExprs = {}; // pid -> { lastI, deltaIdx, clamp, format }
        deltaFields.forEach((f, i) => {
            const lastI = avgFields.length + lastFields.length + i;
            deltaExprs[f.pid] = { lastI, deltaIdx: i, clamp: !!f.clamp, format: f.format };
            // Placeholder — real expr resolvido ao emitir (usa variavel local dv_pid)
            fieldSources[f.pid] = { expr: `dv_${f.pid}`, format: f.format, raw: false };
        });
        // BI (FC02): publica so apos primeira leitura boa (flag bi na fonte -> guarda
        // _tds.bi_valid na emissao). Espelha o formato do RS485 (0/1 flat por pid).
        biEntries.forEach(([pid], k) => {
            fieldSources[pid] = { expr: `_tds${idx}.bi_[${k}]`, format: null, raw: false, bi: true };
        });

        // --- Agrupar por top-level key do json path ---
        // Pre-popular groups na ordem definida pelo tipo
        const groups = {}; // topKey -> [{ subKey, pid, src }]
        for (const a of [...tipoAi, ...tipoBi]) {
            if (a.json && a.json.includes('.')) {
                const top = a.json.split('.')[0];
                if (!groups[top]) groups[top] = [];
            } else if (a.group) {
                if (!groups[a.group]) groups[a.group] = [];
            }
        }
        const topLevelFields = []; // flat fields
        for (const [pid, src] of Object.entries(fieldSources)) {
            const path = resolveJsonPath(pid);
            const parts = path.split('.');
            if (parts.length === 1) {
                topLevelFields.push({ key: parts[0], pid, src });
            } else {
                const top = parts[0];
                const rest = parts.slice(1).join('.');
                if (!groups[top]) groups[top] = [];
                groups[top].push({ subKey: rest, pid, src });
            }
        }

        // --- Emitir delta (precisa calcular dv_<pid> antes de usar) ---
        Object.entries(deltaExprs).forEach(([pid, de]) => {
            cpp += `    float dv_${pid} = _tds${idx}.last_[${de.lastI}] - _tds${idx}.first_delta_[${de.deltaIdx}];\n`;
            if (de.clamp) {
                cpp += `    if (dv_${pid} < 0 || fabsf(dv_${pid}) < 1e-6f) dv_${pid} = 0;\n`;
            }
        });

        // --- Ordenar topLevelFields pela ordem do tipo.ai/bi (saida flat consistente) ---
        const aiOrder = new Map();
        [...tipoAi, ...tipoBi].forEach((a, i) => aiOrder.set(a.id, i));
        topLevelFields.sort((a, b) => {
            const ia = aiOrder.has(a.pid) ? aiOrder.get(a.pid) : 999 + a.pid.localeCompare('');
            const ib = aiOrder.has(b.pid) ? aiOrder.get(b.pid) : 999 + b.pid.localeCompare('');
            return ia - ib;
        });

        // --- Emitir top-level fields ---
        // Campos BI ganham guarda _tds.bi_valid: nunca publica 0 "chutado" antes da
        // primeira leitura boa de FC02 (estado de protecao/DJ errado e' pior que ausente).
        topLevelFields.forEach(({ key, src }) => {
            const guard = src.bi ? `if (_tds${idx}.bi_valid) ` : '';
            if (src.format === 'hex') {
                cpp += `    ${guard}{ char _h[8]; snprintf(_h, sizeof(_h), "%x", (uint16_t)(${src.expr})); d["${this._escStr(key)}"] = String(_h); }\n`;
            } else {
                cpp += `    ${guard}d["${this._escStr(key)}"] = ${src.expr};\n`;
            }
        });

        // --- Reordenar groups conforme tipo.group_order (se definido) ---
        if (tipo && Array.isArray(tipo.group_order)) {
            const ordered = {};
            for (const g of tipo.group_order) if (groups[g]) ordered[g] = groups[g];
            for (const g of Object.keys(groups)) if (!ordered[g]) ordered[g] = groups[g];
            Object.keys(groups).forEach(k => delete groups[k]);
            Object.assign(groups, ordered);
        }

        // --- Emitir grupos aninhados (pula grupos vazios, exceto 'status') ---
        for (const [groupKey, fields] of Object.entries(groups)) {
            if (fields.length === 0 && groupKey !== 'status') continue;
            const gvar = `g_${groupKey.replace(/[^a-zA-Z0-9_]/g, '_')}`;
            cpp += `    JsonObject ${gvar} = d.createNestedObject("${this._escStr(groupKey)}");\n`;
            fields.forEach(({ subKey, src }) => {
                const guard = src.bi ? `if (_tds${idx}.bi_valid) ` : '';
                if (src.format === 'hex') {
                    cpp += `    ${guard}{ char _h[8]; snprintf(_h, sizeof(_h), "%x", (uint16_t)(${src.expr})); ${gvar}["${this._escStr(subKey)}"] = String(_h); }\n`;
                } else {
                    cpp += `    ${guard}${gvar}["${this._escStr(subKey)}"] = ${src.expr};\n`;
                }
            });
            // status.work_state_text: se o grupo for 'status' e tivermos work_state, adiciona o texto
            if (groupKey === 'status' && fieldSources['work_state']) {
                cpp += `    ${gvar}["work_state_text"] = _work_state_text((uint16_t)${fieldSources['work_state'].expr});\n`;
            }
        }

        // --- Timestamp no fim, se configurado ---
        if (tsPosition === 'last') {
            cpp += `    d["timestamp"] = ${tsExpr};\n`;
        }

        cpp += `
    // Payload na HEAP (evita estouro de stack). Liberado ao sair do escopo.
    char* payload = (char*)malloc(3072);
    if (!payload) {
        Serial.println("[TCP-INV] OOM ao alocar payload");
        return;
    }
    size_t sz = serializeJson(d, payload, 3072);
    if (sz > 0) {
        publish("${subtopicEsc}", payload);
        Serial.printf("\\n===== PUBLICADO: ${nameEsc} (%d amostras) =====\\n", n);
        Serial.println(payload);
        Serial.println();
    }
    free(payload);

    // Reset do ciclo (preserva 'first_delta' da ultima amostra para o proximo intervalo)
`;
        if (deltaFields.length > 0) {
            deltaFields.forEach((_, i) => {
                const lastI = avgFields.length + lastFields.length + i;
                cpp += `    _tds${idx}.first_delta_[${i}] = _tds${idx}.last_[${lastI}];\n`;
            });
        }
        cpp += `    for (int i = 0; i < ${Math.max(avgFields.length, 1)}; i++) _tds${idx}.sum_[i] = 0;
    _tds${idx}.samples = 0;
}

`;
        return cpp;
    }

    // ---- config.h (variável por projeto) ----
    /**
     * Serial do RS485 (NEXON-103): o barramento e' um so', entao vale o que o Encoder pede
     * (velocidade e stop bits do codigo de compra — Hohner serie 67 sai em 9600 ou 19200).
     * Sem encoder, ou encoder sem os campos: 9600 8N1, como sempre foi.
     */
    _rs485Serial(spec) {
        const enc = (spec.rs485_devices || []).find(d => d.type === 'encoder' && (d.serial_baud || d.serial_stop_bits));
        const baud = enc && [4800, 9600, 19200, 38400, 57600, 115200].includes(enc.serial_baud) ? enc.serial_baud : 9600;
        const stop = enc && enc.serial_stop_bits === 2 ? 2 : 1;
        return { baud, stop, config: stop === 2 ? 'SERIAL_8N2' : 'SERIAL_8N1' };
    }

    _genConfigH(spec) {
        let h = `#ifndef CONFIG_H
#define CONFIG_H
#include <stdint.h>

// ============================================================
// CONFIG - ${spec.name} (${spec.tonType.toUpperCase()})
// Gerado pelo NexOn IoT
// ============================================================

#define DEVICE_MODEL        "${spec.tonType.toUpperCase()}"
#define DEVICE_ID           "${spec.hostname}"
#define FIRMWARE_VERSION    "${(() => { const d = new Date(); const p = n => String(n).padStart(2,'0'); return `2.0.0-build${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}`; })()}"

// I2C
#define I2C_ADDR_RTC        0x68
#define I2C_ADDR_MUX_IN     0x26
#define I2C_ADDR_MUX_OUT    0x27
#define I2C_CLOCK_HZ        100000

// SPI
#define SPI_CLOCK_HZ        8000000

// RS485
#define RS485_UART_NUM      1
#define RS485_BAUD          ${this._rs485Serial(spec).baud}
#define RS485_CONFIG        ${this._rs485Serial(spec).config}
`;

        if (spec.has_lora) {
            // LORA_MODE removido — half-duplex bidirecional sempre (RX+TX).
            // Role (gateway/satellite/tx) e' resolvido pelo layout, nao por config manual.
            h += `
// LoRa (E220-900T30D — modo transparente, half-duplex RX+TX)
#define LORA_UART_NUM       2
#define LORA_BAUD           9600
#define LORA_CONFIG         SERIAL_8N1
#define LORA_ROLE           "${(spec.lora_role || 'tx').toUpperCase()}"
`;
            if (spec.lnx) {
                h += `// Protocolo LoRa binario (rev 16): 1 = TM (gateway) · 2 = SL. Chave e endereco ficam na NVS
// ("lnx chave <32 hexa>", "lnx end <ton> [rede]") — nunca no firmware. docs/IOT-LORA-PROTOCOLO-BINARIO.md
#define LNX_MODO            ${spec.lnx === 'tm' ? 1 : 2}
#define LNX_DRIVER          ${spec.pivo && spec.has_relays ? 1 : 2}     // 1 pivo · 2 bombeamento
#define LNX_HW              2
#define LNX_TON_PADRAO      ${spec.lnx_ton || 0}     // endereco do diagrama (a NVS manda)
`;
                // Configuracao do pivo (Configuracao do pivo no NexON) embutida: o binario nao tem mensagem
                // de configuracao. A TON aplica com a memoria vazia ou quando a gravacao traz config diferente (30/12/2026).
                const _pcfg = spec.lnx === 'sl' && spec.pivo && spec.has_relays && this._pivoCfgPorTon
                    ? String(this._pivoCfgPorTon[spec.equipamentoId] || '').trim() : '';
                if (/^[0-9]{6} [0-9]{6} [01]{6}( [0-9]{1,7}){10,13}$/.test(_pcfg)) {
                    h += `#define PIVO_CFG_PADRAO     "${_pcfg}"     // pivo cfg (aplica se mudou desde a ultima gravacao)\n`;
                }
            }
        }

        // WiFi (multi-rede até 4: lista em NVS semeada por esta; /cmd/wifi troca sem reflash)
        if (spec.wifi) {
            const _nets = (spec.wifi.networks && spec.wifi.networks.length)
                ? spec.wifi.networks.slice(0, 4)
                : (spec.wifi.ssid ? [{ ssid: spec.wifi.ssid, password: spec.wifi.password || '' }] : []);
            const _escc = (x) => String(x || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            const _ssidArr = _nets.map(n => `"${_escc(n.ssid)}"`).join(', ') || '""';
            const _passArr = _nets.map(n => `"${_escc(n.password)}"`).join(', ') || '""';
            let _hash = 0x811c9dc5;
            const _hstr = _nets.map(n => `${n.ssid}\u0000${n.password || ''}`).join('\u0001');
            for (let i = 0; i < _hstr.length; i++) { _hash ^= _hstr.charCodeAt(i); _hash = (_hash * 0x01000193) >>> 0; }
            h += `
// WiFi (multi-rede: ate 4)
#define WIFI_SSID           "${_escc(_nets[0] ? _nets[0].ssid : '')}"
#define WIFI_PASSWORD       "${_escc(_nets[0] ? _nets[0].password : '')}"
#define WIFI_TIMEOUT_MS     10000
#define WIFI_MAX_NETS       4
#define WIFI_TRY_MS         20000UL
#define WIFI_CONFIG_HASH    ${_hash}u
static const char* WIFI_DEF_SSID[] = { ${_ssidArr} };
static const char* WIFI_DEF_PASS[] = { ${_passArr} };
static const int   WIFI_DEF_COUNT  = ${_nets.length};
`;
        }

        // MQTT
        if (spec.mqtt) {
            h += `
// MQTT
#define MQTT_SERVER         "${spec.mqtt.server}"
#define MQTT_PORT           ${spec.mqtt.port}
${this._mqttTls(spec) ? this._mqttTlsDefines() : ''}#define MQTT_USER           ""
#define MQTT_PASS           ""
// MQTT_CLIENT_ID e' montado em runtime usando o MAC do hardware (unico por placa).
// Formato: "TON-XXXXXXXXXXXX" (12 hex chars do MAC, sem separador).
// Substitui versao compile-time que colidia quando duas TONs compartilhavam hostname
// (ex: 10 IPs reais em campo conectavam com "TON1-TON1" simultaneamente, derrubando
// uns aos outros no broker - 26k+ desconexoes/dia). Veja docs/IOT-MQTT-CLIENTID-UNICO.md.
extern char MQTT_CLIENT_ID[20];
#define MQTT_TOPIC_BASE     "${this._simMode() ? 'TESTE/' : ''}${spec.mqtt.topic_base}"
#define MQTT_TOPIC_CMD      MQTT_TOPIC_BASE "/cmd"
#define MQTT_TOPIC_RELAYS   MQTT_TOPIC_BASE "/relays"
#define MQTT_TOPIC_INPUTS   MQTT_TOPIC_BASE "/inputs"
#define MQTT_TOPIC_OUTPUTS  MQTT_TOPIC_BASE "/outputs"
#define MQTT_TOPIC_METER    MQTT_TOPIC_BASE "/meter"
#define MQTT_BUFFER_SIZE    4096
#define RELAYS_RESTORE_ON_SW_RESET ${(spec.bomba || spec.pivo || spec.carregador) ? 0 : 1}   // reinicio por software mantem reles de comando
#define DIAG_INTERVAL_MS    60000   // publica diagnostico a cada 60s
#define MQTT_STATUS_MS      60000
#define OTA_DOWNLOAD_TIMEOUT_MS 60000
`;
        } else {
            // Sem broker/WiFi (ex: TON4 satellite — só LoRa). O firmware ainda
            // gera funcoes que referenciam MQTT_TOPIC_BASE (ex: _publish_cmd_ack
            // do caminho de comando via Serial). Define um base a partir do
            // topico configurado pra compilar — a TON satellite nao publica em
            // MQTT (telemetria/ack vao por LoRa), entao o valor e' so identidade.
            h += `
// MQTT ausente (LoRa-only). MQTT_TOPIC_BASE definido apenas pra compilar os
// helpers de comando — nenhuma publicacao MQTT real ocorre nesta TON.
#define MQTT_TOPIC_BASE     "${this._simMode() ? 'TESTE/' : ''}${spec.topicBase || spec.name || 'TON'}"
#define DIAG_INTERVAL_MS    60000
`;
        }

        // Ethernet
        h += `
// Ethernet W5500
#define ETH_MAC             { 0xDE, 0xAD, 0xBE, 0xEF, 0xFE, 0x01 }
#define ETH_DHCP_TIMEOUT_MS 4000    // B3: era 10 s bloqueando o laco a cada 30 s
#define ETH_STATIC_IP       "192.168.1.200"
#define ETH_GATEWAY         "192.168.1.1"
#define ETH_SUBNET          "255.255.255.0"
#define ETH_DNS             "8.8.8.8"
`;

        // SD Card
        h += `
// SD Card
#define SD_BUFFER_FILE      "/datalog.csv"
#define SD_MAX_FILE_SIZE    (1024 * 1024)

// PWM (V2: 8 canais via PCA9685@0x42 — ver pwm.h no base)
#define PWM_COUNT_V2        8

// ADC
#define ADC_RESOLUTION_BITS 12
#define ADC_ATTEN           ADC_11db
#define ADC_DIVIDER         7.67

// MCP23008 pin mapping
#define MCP_INPUT_COUNT     8

// Timing
#define INPUT_SCAN_MS       50
#define WATCHDOG_TIMEOUT_S  60      // Watchdog mais generoso (60s) para lidar com Modbus lento
${spec.pivo && spec.has_relays && !spec.wifi ? `// Pivo sem internet (decisao 12/11): no loop o watchdog e' de PIVO_WDT_S; uma operacao longa no meio
// do ciclo (radio, Modbus...) pode ESTENDER UMA VEZ (+PIVO_WDT_S). Travou alem disso -> reinicia, e o
// pivo retoma a ordem (spec 6.7). Toda chamada a esp_task_wdt_reset() vira wdt_meio(); o inicio do
// ciclo usa (esp_task_wdt_reset)() — entre parenteses a macro nao expande — e libera nova extensao.
#define PIVO_WDT_S          30
#include <esp_task_wdt.h>
esp_err_t wdt_meio();
#define esp_task_wdt_reset() wdt_meio()
` : ''}`;

        // Modbus devices (RS485 ou TCP)
        if (spec.rs485_devices.length > 0 || spec.tcp_devices.length > 0) {
            h += `
// Medidores Modbus
#define METER_CYCLE_MS      4000
#define PUBLISH_INTERVAL_MS 60000
#define MAX_READINGS        35
// Back-off de device Modbus que nao responde: apos N falhas consecutivas, para
// de ler por COOLDOWN_MS. Cada leitura falha bloqueia ~2-4s no timeout do
// ModbusMaster; sem back-off, um device morto deixa a TON surda a comandos
// (critico no satellite LoRa — precisa sempre acionar a bomba). Durante o
// cooldown o loop fica livre pra LoRa/MQTT.
#define MODBUS_FAIL_COOLDOWN_N   3
#define MODBUS_COOLDOWN_MS       30000UL
`;
        }

        if (spec.ssu) {
            h += `
// Medidor SSU (ABNT NBR 14522) na entrada SU+ (IO48): UART0 remapeada (console e' USB-CDC;
// RS485=UART1, LoRa=UART2). Enquadramento por RX-timeout do UART. Pulsos crus no payload;
// Ke e' do cadastro (backend aplica) — aqui so' vai como metadado.
#define HAS_SSU                     1
#define SSU_UART_NUM                0
#define SSU_RX_PIN                  48
#define SSU_BAUD                    110
#define SSU_SUBTOPIC                "${this._escStr(spec.ssu.subtopic)}"
#define SSU_KE                      ${spec.ssu.ke || 0}
#define SSU_FMT_ESPERADO            ${spec.ssu.formato_esperado}     // 0 auto, 1 normal, 2 estendido (so' validacao)
#define SSU_TEM_GERACAO             ${spec.ssu.tem_geracao ? 1 : 0}
#define SSU_INTERVALO_REATIVO_MIN   ${spec.ssu.intervalo_reativo_min}
#define SSU_NVS_SAVE_MS             60000UL
// Mensagem a cada MINUTO DO MEDIDOR (quando o seg regressivo entra no minuto seguinte), no
// MESMO formato do bloco + "min" (pulsos do minuto) + "fim":0. No fim do intervalo do medidor
// sai a de fechamento ("fim":1) = bloco oficial. Minutos alinhados ao intervalo da
// concessionaria (15 msgs por intervalo de 15 min). Satelite LoRa MESTRE-PUXA (SSU_LORA_POLL)
// enfileira minutos e blocos e manda na resposta ao POLL; sem poll, so' o bloco na hora.
// Satelite LoRa (sem internet): bucket em JSON plano -> frame binario LORA_TYPE_SSU (cabe no MTU 200)
#define SSU_LORA_BIN                ${spec.lora_role === 'satellite' && !spec.wifi ? 1 : 0}
// Parcial do medidor (fim=0) a cada SSU_PARCIAL_S, alinhada ao seg regressivo do intervalo. 30 s no MQTT
// direto (controle pelo MED decide 2x por minuto); 60 s no satelite LoRa (MTU/fila — formato plano sem "dur").
#define SSU_PARCIAL_S               (SSU_LORA_BIN ? 60 : 30)
// Satelite MESTRE-PUXA: minutos (fim=0) e blocos (fim=1) do SSU vao para uma fila e
// saem na resposta ao POLL do gateway (igual ao PM). 0 = empurra so' o bloco na hora.
#define SSU_LORA_POLL               ${spec.lora_role === 'satellite' && !spec.wifi && !this._loraAutonomousPush() ? 1 : 0}
`;
        }

        h += `
#endif
`;
        return h;
    }

    // ============================================================================
    // Medidor SSU (ABNT NBR 14522) — lib do parser + glue.
    // A lib (ssu_nbr14522.h/.cpp) e' COPIA BYTE-IDENTICA de
    // AupusNexOn/firmware-libs/ssu_nbr14522/ (fonte canonica, com testes no host).
    // O smoke test (scripts/smoke-firmware-ton-v2.mjs) confere a igualdade.
    // ============================================================================
    _genSsuLibH() {
        return `// ============================================================================
// ssu_nbr14522 — leitura da Saida Serial de Usuario (SSU) de medidores da
// concessionaria, ABNT NBR 14522:2008 (secoes 3.4.1 bloco normal / 3.4.2
// bloco estendido). Alvo: Landis+Gyr E750 A2E3 na TON-V2 (SU+ = IO48).
//
// Escopo (spec interna "Firmware de leitura da SSU", §1): traduzir octetos em
// uma struct de resultado. NAO publica MQTT, NAO grava SD, NAO conhece RTC,
// RTP ou Ke. Quem consome decide o que fazer com a traducao.
//
// C++ puro (sem Arduino) — compila no host para os testes (test_ssu.cpp) e no
// ESP32 dentro do firmware gerado. Fonte canonica: AupusNexOn/firmware-libs/
// ssu_nbr14522/. O gerador V2 embute uma COPIA identica (ver ssu-lib-sync).
// ============================================================================
#ifndef SSU_NBR14522_H
#define SSU_NBR14522_H

#include <stdint.h>
#include <stddef.h>

namespace ssu {

enum Formato : uint8_t { FMT_DESCONHECIDO = 0, FMT_NORMAL = 1, FMT_ESTENDIDO = 2 };

// Resultado de UM bloco valido (spec §1). Deltas em PULSO CRU (sem Ke).
struct Resultado {
    bool     valido;               // checksum ok e formato coerente
    uint8_t  formato;              // FMT_NORMAL | FMT_ESTENDIDO
    uint16_t segundos;             // contagem REGRESSIVA ate o fim do intervalo de demanda
    uint8_t  quadrante;            // 1..4 (0 no bloco normal)
    uint8_t  postoHorario;         // estendido: 1 ponta, 2 fora de ponta, 3 quarto posto
    uint8_t  postoReativo;         // 0 nenhum, 1 capacitivo, 2 indutivo, 3 ambos
    bool     tarifaReativos;       // estendido: bit 7 do octeto 3
    bool     fimIntervaloDemanda;  // 1o bloco de um intervalo NOVO (contador reiniciou)
    bool     fimIntervaloReativo;  // transicao do bit 5 do octeto 2 (alterna a cada fim)
    bool     reposicaoFatura;      // transicao do bit 4 do octeto 2 (alterna a cada fatura)
    uint8_t  regAtiva;             // 1 ou 2 — registrador que a ativa alimenta neste bloco
    uint8_t  regReativa;           // 3..6  — registrador que a reativa alimenta
    uint16_t deltaAtiva;           // pulsos desde a leitura anterior DO MESMO registrador
    uint16_t deltaReativa;
    uint16_t pulsosAtiva;          // contadores crus do bloco (auditoria)
    uint16_t pulsosReativa;
    uint8_t  segmentoHorario;      // bloco normal: bits 0-3 do octeto 3
    uint8_t  tipoTarifa;           // bloco normal: 0 azul, 1 verde, 2 irrigantes, 3 outras
    bool     repetido;             // bloco de fechamento repetido (3x) — NAO acumular
    bool     baseline;             // 1a leitura de um registrador nunca visto antes de um reinicio de intervalo: so' ponto de partida
    uint8_t  raw[9];               // bloco bruto
    uint8_t  rawLen;               // 8 ou 9
};

struct Estatisticas {
    uint32_t blocosValidos;
    uint32_t blocosInvalidos;      // checksum errado / tamanho errado / lixo
    uint32_t errosConsecutivos;
    uint32_t redeteccoes;          // vezes que voltou a DETECTANDO por enlace degradado
    uint32_t blocosDeteccao;       // consumidos na autodeteccao (nao alimentam acumulador)
    uint32_t fechamentosRepetidos;
    uint32_t intervalos;           // intervalos de demanda fechados (contador reiniciou)
    bool     enlaceDegradado;      // 30 erros consecutivos
    uint8_t  formato;              // formato travado (FMT_*)
};

// Checksums (spec §6)
uint8_t  lrc(const uint8_t* d, size_t n);      // complemento do XOR
uint16_t crc16(const uint8_t* d, size_t n);    // X16+X15+X2+1, refletido 0xA001, init 0

// Decodificacao pura de um bloco (valida checksum; nao mexe em estado).
bool decodificarNormal(const uint8_t* d, Resultado& r);      // 8 octetos
bool decodificarEstendido(const uint8_t* d, Resultado& r);   // 9 octetos

// Tabela de quadrante (bits 4-5 do octeto 3) — NAO sequencial (spec §7).
extern const uint8_t QUADRANTE[4];   // {1, 4, 2, 3}

/**
 * Leitor com estado: enquadramento (por gap, caminho A) ou bloco pronto
 * (RX-timeout do UART, caminho B), autodeteccao/trava de formato, validacao,
 * rastreio por REGISTRADOR (6 regs) com wrap modular (16 bits no estendido,
 * 15 bits no normal), reinicio do contador a cada intervalo de demanda (base 0
 * e todos os registradores 'vistos'), idempotencia do bloco de fechamento e
 * deteccao das transicoes dos bits 4/5.
 */
class Leitor {
public:
    static const uint32_t GAP_MS            = 150;  // > 1 byte (~91 ms) e < silencio (182 ms)
    static const uint8_t  BLOCOS_PARA_TRAVAR = 10;  // blocos coerentes p/ travar o formato
    static const uint8_t  ERROS_PARA_DEGRADAR = 30; // erros consecutivos -> degradado + redeteccao
    static const uint8_t  MAX_BLOCO         = 16;

    Leitor();
    void reset();

    // Caminho A: byte a byte com carimbo de tempo. Retorna true quando um bloco
    // valido (e ja travado) foi decodificado em \`out\`.
    bool alimentarByte(uint8_t b, uint32_t agora_ms, Resultado& out);
    // Caminho B: bloco completo (n = 8 ou 9). Mesmo retorno.
    bool alimentarBloco(const uint8_t* d, size_t n, Resultado& out);
    // Forca o gap (ex.: timeout de silencio sem byte novo) — fecha bloco pendente.
    bool fecharBloco(Resultado& out);

    const Estatisticas& stats() const { return _st; }
    Formato formato() const { return (Formato)_st.formato; }
    bool travado() const { return _st.formato != FMT_DESCONHECIDO; }

    // Formato esperado pelo cadastro: SO' validacao (spec §5 "coerencia") —
    // nunca substitui a deteccao. Divergente => alarme de quem consome.
    void definirFormatoEsperado(Formato f) { _fmtEsperado = f; }
    bool formatoDivergente() const { return _fmtEsperado != FMT_DESCONHECIDO && travado() && _st.formato != _fmtEsperado; }

    // Bancada/testes: trava direto (pula a autodeteccao).
    void travarFormato(Formato f);

private:
    bool _processar(const uint8_t* d, size_t n, Resultado& out);
    bool _decodificar(const uint8_t* d, size_t n, Resultado& r, uint8_t& fmt);
    void _registrar(Resultado& r);
    void _erro();

    // enquadramento
    uint8_t  _buf[MAX_BLOCO];
    uint8_t  _len;
    uint32_t _ultimoByteMs;
    bool     _temByte;
    // deteccao
    uint8_t  _fmtEsperado;
    uint8_t  _votoFmt;
    uint8_t  _votos;
    // registradores (indice 1..6)
    uint16_t _ultimo[7];
    bool     _visto[7];
    // idempotencia / intervalo / toggles
    bool     _temAnterior;
    uint16_t _antSegundos, _antPA, _antPR;
    bool     _temBits;
    uint8_t  _antBit4, _antBit5;

    Estatisticas _st;
};

} // namespace ssu

#endif // SSU_NBR14522_H
`;
    }

    _genSsuLibCpp() {
        return `// ssu_nbr14522.cpp — ver ssu_nbr14522.h. Implementa a spec interna "Firmware de
// leitura da SSU" (ABNT NBR 14522:2008, 3.4.1 / 3.4.2). C++ puro.
#include "ssu_nbr14522.h"
#include <string.h>

namespace ssu {

const uint8_t QUADRANTE[4] = { 1, 4, 2, 3 };   // 0b00->Q1, 0b01->Q4, 0b10->Q2, 0b11->Q3

// ---------------------------------------------------------------- checksums
uint8_t lrc(const uint8_t* d, size_t n) {
    uint8_t v = 0;
    for (size_t i = 0; i < n; i++) v ^= d[i];
    return (uint8_t)(~v);
}

uint16_t crc16(const uint8_t* d, size_t n) {
    uint16_t crc = 0;
    for (size_t i = 0; i < n; i++) {
        crc ^= d[i];
        for (uint8_t b = 0; b < 8; b++)
            crc = (crc & 1) ? (uint16_t)((crc >> 1) ^ 0xA001) : (uint16_t)(crc >> 1);
    }
    return crc;
}

// ------------------------------------------------------------ decodificacao
static void _limpar(Resultado& r) { memset(&r, 0, sizeof(r)); }

bool decodificarNormal(const uint8_t* d, Resultado& r) {
    _limpar(r);
    memcpy(r.raw, d, 8); r.rawLen = 8;
    if (lrc(d, 7) != d[7]) return false;
    r.valido   = true;
    r.formato  = FMT_NORMAL;
    r.segundos = (uint16_t)(d[0] | ((d[1] & 0x0F) << 8));
    // octeto 2 bits 6-7: pulsos capacitivos/indutivos computados p/ UFER/DMCR
    r.postoReativo    = (uint8_t)((d[1] >> 6) & 0x03);
    // octeto 3 (layout INCOMPATIVEL com o estendido): 4 bits de segmento + tipo de tarifa
    r.segmentoHorario = (uint8_t)(d[2] & 0x0F);
    r.tipoTarifa      = (uint8_t)((d[2] >> 4) & 0x03);
    r.quadrante       = 0;                        // NAO existe quadrante no bloco normal
    // contadores de 15 bits (bit 7 do MSB nao usado)
    r.pulsosAtiva   = (uint16_t)(d[3] | ((d[4] & 0x7F) << 8));
    r.pulsosReativa = (uint16_t)(d[5] | ((d[6] & 0x7F) << 8));
    r.regAtiva   = 1;                             // sem sentido de fluxo: ativa -> REG1
    r.regReativa = 3;                             // reativa -> REG3
    return true;
}

bool decodificarEstendido(const uint8_t* d, Resultado& r) {
    _limpar(r);
    memcpy(r.raw, d, 9); r.rawLen = 9;
    uint16_t crcRx = (uint16_t)(d[7] | (d[8] << 8));   // LSB primeiro
    if (crc16(d, 7) != crcRx) return false;
    r.valido   = true;
    r.formato  = FMT_ESTENDIDO;
    r.segundos = (uint16_t)(d[0] | ((d[1] & 0x0F) << 8));
    // octeto 2, nibble alto: bit4 reposicao (alterna), bit5 fim reativo (alterna), bits6-7 posto reativo
    r.postoReativo   = (uint8_t)((d[1] >> 6) & 0x03);
    // octeto 3: bits 0-1 posto horario, 2-3 reservados (mascarados), 4-5 quadrante (tabela), 7 tarifacao reativo
    r.postoHorario   = (uint8_t)(d[2] & 0x03);
    r.quadrante      = QUADRANTE[(d[2] >> 4) & 0x03];
    r.tarifaReativos = (d[2] & 0x80) != 0;
    r.pulsosAtiva    = (uint16_t)(d[3] | (d[4] << 8));
    r.pulsosReativa  = (uint16_t)(d[5] | (d[6] << 8));
    // Q1 -> REG1+REG3 ; Q2 -> REG2+REG4 ; Q3 -> REG2+REG5 ; Q4 -> REG1+REG6
    static const uint8_t REG_R[5] = { 0, 3, 4, 5, 6 };
    r.regAtiva   = (r.quadrante == 1 || r.quadrante == 4) ? 1 : 2;
    r.regReativa = REG_R[r.quadrante];
    return true;
}

// ---------------------------------------------------------------- Leitor
Leitor::Leitor() { reset(); }

void Leitor::reset() {
    memset(_buf, 0, sizeof(_buf)); _len = 0; _ultimoByteMs = 0; _temByte = false;
    _fmtEsperado = FMT_DESCONHECIDO; _votoFmt = FMT_DESCONHECIDO; _votos = 0;
    memset(_ultimo, 0, sizeof(_ultimo)); memset(_visto, 0, sizeof(_visto));
    _temAnterior = false; _antSegundos = _antPA = _antPR = 0;
    _temBits = false; _antBit4 = _antBit5 = 0;
    memset(&_st, 0, sizeof(_st));
}

void Leitor::travarFormato(Formato f) { _st.formato = (uint8_t)f; _votoFmt = FMT_DESCONHECIDO; _votos = 0; }

bool Leitor::alimentarByte(uint8_t b, uint32_t agora_ms, Resultado& out) {
    bool fechou = false;
    // gap > GAP_MS => o byte que chegou e' o octeto 1 de um bloco novo: fecha o anterior
    if (_temByte && (uint32_t)(agora_ms - _ultimoByteMs) > GAP_MS && _len > 0) {
        fechou = _processar(_buf, _len, out);
        _len = 0;
    }
    _ultimoByteMs = agora_ms; _temByte = true;
    if (_len < MAX_BLOCO) _buf[_len++] = b;
    else { _erro(); _len = 0; }   // lixo continuo sem gap: descarta
    return fechou;
}

bool Leitor::fecharBloco(Resultado& out) {
    if (_len == 0) return false;
    bool ok = _processar(_buf, _len, out);
    _len = 0;
    return ok;
}

bool Leitor::alimentarBloco(const uint8_t* d, size_t n, Resultado& out) {
    return _processar(d, n, out);
}

void Leitor::_erro() {
    _st.blocosInvalidos++;
    _st.errosConsecutivos++;
    if (travado() && _st.errosConsecutivos >= ERROS_PARA_DEGRADAR) {
        // enlace degradado: volta a DETECTANDO (o medidor nao muda de modo em
        // operacao, mas um enlace ruim pode ter travado no formato errado)
        _st.enlaceDegradado = true;
        _st.redeteccoes++;
        _st.formato = FMT_DESCONHECIDO;
        _votoFmt = FMT_DESCONHECIDO; _votos = 0;
    }
}

// Testa a(s) hipotese(s) compativel(is) com o tamanho. Um bloco normal com um
// byte de ruido tem 9 bytes: com 9 bytes testa CRC (estendido) E LRC nos 8
// primeiros (normal+lixo). Retorna o formato aceito em \`fmt\`.
bool Leitor::_decodificar(const uint8_t* d, size_t n, Resultado& r, uint8_t& fmt) {
    if (n == 9 && decodificarEstendido(d, r)) { fmt = FMT_ESTENDIDO; return true; }
    if (n == 8 && decodificarNormal(d, r))    { fmt = FMT_NORMAL;    return true; }
    if (n == 9 && decodificarNormal(d, r))    { fmt = FMT_NORMAL;    return true; }   // normal + 1 byte de ruido
    return false;
}

bool Leitor::_processar(const uint8_t* d, size_t n, Resultado& out) {
    _limpar(out);
    if (n < 8 || n > 9) { _erro(); return false; }

    Resultado r; uint8_t fmt = FMT_DESCONHECIDO;
    if (!travado()) {
        // ESTADO DETECTANDO: exige checksum valido + repeticao consistente.
        if (!_decodificar(d, n, r, fmt)) { _st.blocosInvalidos++; _votoFmt = FMT_DESCONHECIDO; _votos = 0; return false; }
        _st.blocosDeteccao++;
        if (fmt == _votoFmt) _votos++; else { _votoFmt = fmt; _votos = 1; }
        if (_votos >= BLOCOS_PARA_TRAVAR) {
            _st.formato = fmt; _st.enlaceDegradado = false; _st.errosConsecutivos = 0;
            // os blocos consumidos na deteccao NAO alimentam acumuladores; o
            // rastreio de registradores comeca do zero a partir do proximo bloco
            memset(_visto, 0, sizeof(_visto)); _temAnterior = false; _temBits = false;
        }
        return false;
    }

    // ESTADO TRAVADO: tamanho divergente = erro de frame, nunca troca de formato
    size_t esperado = (_st.formato == FMT_ESTENDIDO) ? 9 : 8;
    if (n != esperado) { _erro(); return false; }
    bool ok = (_st.formato == FMT_ESTENDIDO) ? decodificarEstendido(d, r) : decodificarNormal(d, r);
    if (!ok) { _erro(); return false; }

    _st.blocosValidos++;
    _st.errosConsecutivos = 0;
    if (_st.enlaceDegradado) _st.enlaceDegradado = false;
    _registrar(r);
    out = r;
    return true;
}

// Registradores, intervalo, idempotencia e toggles (spec §7 e §9).
void Leitor::_registrar(Resultado& r) {
    // Bloco de fechamento repetido (3x, dados identicos): idempotente — nada acumula.
    if (_temAnterior && r.segundos == _antSegundos && r.pulsosAtiva == _antPA && r.pulsosReativa == _antPR) {
        r.repetido = true;
        _st.fechamentosRepetidos++;
        return;
    }

    // Contador regressivo REINICIOU (ex.: 0/1 -> 899): intervalo de demanda novo.
    // Os contadores de pulso recomecam do zero no intervalo novo, entao a base
    // de comparacao de TODOS os registradores passa a ser 0 (nao e' wrap) — e
    // todos passam a valer como VISTOS: um registrador que so' aparecer mais
    // tarde neste intervalo (ex.: troca Q1->Q3 no meio) conta desde 0, nao vira
    // baseline (senao os pulsos ate a 1a leitura dele seriam perdidos). Baseline
    // so' existe pra registrador nunca visto ANTES de qualquer reinicio (boot no
    // meio de um intervalo: o valor inicial e' desconhecido).
    if (_temAnterior && r.segundos > _antSegundos + 5) {
        r.fimIntervaloDemanda = true;
        _st.intervalos++;
        for (int i = 1; i <= 6; i++) { _ultimo[i] = 0; _visto[i] = true; }
    }

    // Bits que ALTERNAM (octeto 2, bits 4 e 5) — detectar por MUDANCA, nunca ler como nivel.
    if (r.formato == FMT_ESTENDIDO) {
        uint8_t b4 = (uint8_t)((r.raw[1] >> 4) & 1), b5 = (uint8_t)((r.raw[1] >> 5) & 1);
        if (_temBits) {
            if (b4 != _antBit4) r.reposicaoFatura     = true;
            if (b5 != _antBit5) r.fimIntervaloReativo = true;
        }
        _antBit4 = b4; _antBit5 = b5; _temBits = true;
    }

    // Rastrear por REGISTRADOR: o quadrante so' diz qual registrador cada contador
    // representa; a comparacao e' sempre com o ultimo valor DAQUELE registrador.
    // Delta modular absorve UMA volta do contador: 16 bits no estendido
    // (65500 -> 40 = 76) e 15 bits no normal (contadores de 15 bits, bit 7 do
    // octeto alto mascarado: 32700 -> 40 = 108, nao 32836).
    const uint16_t mask = (r.formato == FMT_NORMAL) ? 0x7FFF : 0xFFFF;
    uint8_t ra = r.regAtiva, rr = r.regReativa;
    if (_visto[ra]) r.deltaAtiva = (uint16_t)((r.pulsosAtiva - _ultimo[ra]) & mask);
    else { r.deltaAtiva = 0; r.baseline = true; }
    _ultimo[ra] = r.pulsosAtiva; _visto[ra] = true;

    if (_visto[rr]) r.deltaReativa = (uint16_t)((r.pulsosReativa - _ultimo[rr]) & mask);
    else { r.deltaReativa = 0; r.baseline = true; }
    _ultimo[rr] = r.pulsosReativa; _visto[rr] = true;

    _antSegundos = r.segundos; _antPA = r.pulsosAtiva; _antPR = r.pulsosReativa; _temAnterior = true;
}

} // namespace ssu
`;
    }

    _genSsuH() {
        return `#ifndef SSU_H
#define SSU_H
#include <stdint.h>

// Medidor da concessionaria via Saida Serial de Usuario (ABNT NBR 14522) na entrada
// SU+ (IO48) da TON-V2. Parser: ssu_nbr14522 (lib pura). Publica o MESMO JSON do
// gateway A-966 (phf/phr/qh* em pulsos crus) no fechamento do intervalo de demanda.

// Callback de publicacao: subtopic relativo a MQTT_TOPIC_BASE, payload JSON
// (mesmo contrato dos readers Modbus).
typedef void (*ssu_publish_fn)(const char* subtopic, const char* payload);

void ssu_init();                        // UART0@IO48 a 110 baud + fila de blocos (setup)
void ssu_tick(ssu_publish_fn publish);  // drena blocos, acumula, publica no fim do intervalo (loop)
// Satelite MESTRE-PUXA (SSU_LORA_POLL): envia os minutos/blocos enfileirados na resposta
// ao POLL do gateway. Nos demais modos nao faz nada (a publicacao e' no ssu_tick).
void ssu_poll_flush(ssu_publish_fn publish);

// Saude do enlace (diagnostics)
uint32_t ssu_blocos_validos();
uint32_t ssu_blocos_invalidos();
uint8_t  ssu_formato();                 // 0 detectando, 1 normal, 2 estendido
bool     ssu_degradado();
uint32_t ssu_intervalos();

#endif
`;
    }

    _genSsuCpp(spec) {
        const _ = spec; // config vem toda de config.h (SSU_*)
        return `// ssu.cpp — glue gerado: medidor da concessionaria via SSU (NBR 14522) na entrada SU+.
// Parser: ssu_nbr14522 (lib pura, testada no host). Aqui: UART0@IO48 a 110 baud com
// enquadramento em HARDWARE (RX-timeout -> onReceive entrega o bloco inteiro; nada
// depende do loop principal, que bloqueia em SD/Modbus/LoRa), acumuladores por
// registrador, bucket fechado no fim do intervalo de demanda do MEDIDOR, JSON igual
// ao do gateway A-966, persistencia em NVS e alarmes de enlace/formato/sanidade.
#include "ssu.h"
#include "config.h"
#include "ssu_nbr14522.h"
#include <Arduino.h>
#include <Preferences.h>
#include <time.h>
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"

// UART0 e' a mesma do objeto global Serial0 do core (ARDUINO_USB_CDC_ON_BOOT=1 => console
// e' USB-CDC e Serial0 fica livre). Usa-se ESSA instancia, nunca uma 2a HardwareSerial(0).
#if ARDUINO_USB_CDC_ON_BOOT
static HardwareSerial& _ssu = Serial0;
#else
#error "SSU exige console em USB-CDC (ARDUINO_USB_CDC_ON_BOOT=1): a UART0 e' a entrada SU+"
#endif
static ssu::Leitor _leitor;

struct SsuBloco { uint8_t len; uint8_t d[16]; };
static QueueHandle_t _fila = nullptr;

// acumuladores do bucket em PULSOS CRUS — indice = registrador (1..6). Nomes JSON na
// convencao do gateway A-966 (verificada em 400 buckets reais, UFV 17/09/2026):
// REG1 phf, REG2 phr, REG3 qhfi(Q1), REG4 qhfc(Q2), REG5 qhri(Q3), REG6 qhrc(Q4)
// (i/c = Q1&Q3 indutivo, Q2&Q4 capacitivo, relativo ao fluxo ativo; f/r = sinal de Q)
static uint32_t _acum[7] = {0};
static uint32_t _nsu = 0;
static uint16_t _maxSeg = 0;          // maior contagem regressiva vista no intervalo
static uint32_t _intervaloSeg = 0;    // duracao observada do intervalo (s)
static unsigned long _ultimoSaveMs = 0;
static bool _alarmeDegradado = false, _alarmeFormato = false, _alarmeSanidade = false;
static uint32_t _viradasSemBit5 = 0;  // sanidade §7: viradas do intervalo desde a ultima transicao do bit 5
static bool _viradaReativo = false;   // fim do intervalo de reativo (bit 5) desde a ultima publicacao -> "vr":1
// Parcial de 1 min: contador PROPRIO (independe da virada do intervalo do medidor — um minuto
// que atravessa o fim do bloco nao perde pulsos). Zera a cada parcial publicada.
static uint32_t _minuto[7] = {0};
static int16_t _minAnt = -1;          // minuto do intervalo (seg / 60) do quadro anterior

// Roda na task de eventos da UART (nao e' ISR): copia o bloco pra fila.
static void _onRx() {
    SsuBloco b; b.len = 0;
    while (_ssu.available() && b.len < sizeof(b.d)) b.d[b.len++] = (uint8_t)_ssu.read();
    while (_ssu.available()) _ssu.read();          // lixo alem de 16 bytes: descarta
    if (b.len && _fila) xQueueSend(_fila, &b, 0);
}

static void _salvarNvs() {
    Preferences pr;
    if (pr.begin("ssu", false)) {
        pr.putBytes("acum", _acum, sizeof(_acum));
        pr.putUInt("nsu", _nsu);
        pr.end();
    }
    _ultimoSaveMs = millis();
}

static void _carregarNvs() {
    Preferences pr;
    if (pr.begin("ssu", true)) {
        if (pr.getBytesLength("acum") == sizeof(_acum)) pr.getBytes("acum", _acum, sizeof(_acum));
        _nsu = pr.getUInt("nsu", 0);
        pr.end();
    }
}

void ssu_init() {
    _fila = xQueueCreate(8, sizeof(SsuBloco));
    _carregarNvs();
    _leitor.reset();
    _leitor.definirFormatoEsperado((ssu::Formato)SSU_FMT_ESPERADO);
    // 110 baud: fonte de clock APB (default no S3); este firmware nao usa DFS/light-sleep.
    _ssu.setRxBufferSize(256);
    _ssu.begin(SSU_BAUD, SERIAL_8N1, SSU_RX_PIN, -1, false);   // RX=IO48, sem TX, sem inversao
    // RX-timeout do ESP32 e' em SIMBOLOS (1 simbolo = 10 bits = ~91 ms a 110 baud), nao em
    // bits. O silencio entre blocos e' de 182-200 ms: com 1 simbolo o timeout dispara no
    // gap (~91 ms) e fecha o bloco; com 4 (~364 ms) o proximo bloco ja' teria comecado e
    // o bloco NUNCA fecharia (onReceive so' no timeout).
    _ssu.setRxTimeout(1);
    _ssu.onReceive(_onRx, true);     // so' no timeout => 1 bloco por chamada
}

// Monta o JSON (formato do gateway A-966 + metadados). fim=1: fechamento do intervalo do
// medidor (bloco oficial — energia/demanda); fim=0: minuto do medidor (so' potencia "agora").
// data.* = pulsos ACUMULADOS no intervalo ate aqui; min = pulsos do ultimo minuto.
static void _montarJson(char* payload, size_t n, const ssu::Resultado& ult, int fim) {
    const ssu::Estatisticas& st = _leitor.stats();
    int sts = (st.enlaceDegradado || _alarmeFormato) ? 0 : 1;
    unsigned long cdo = _intervaloSeg ? (_intervaloSeg + 30) / 60 : 15;
    // Ordem dos campos reativos: qhfi=REG3(Q1) qhfc=REG4(Q2) qhri=REG5(Q3) qhrc=REG6(Q4).
    // O backend soma qhfi+qhri como indutivo e qhfc+qhrc como capacitivo — igual ao A-966.
#if SSU_LORA_BIN
    // Satelite LoRa: JSON PLANO e curto (sem frame/ver/time) — vira o frame binario
    // LORA_TYPE_SSU v2 (~68 B de campos, cabe no MTU 200 do E220). O gateway carimba o
    // timestamp e republica plano; o backend le phf/phr/qh* em data.{} OU no topo.
    // fim: 1 = bloco do intervalo, 0 = minuto do medidor; m* = pulsos do minuto
    // (o "min":{} do formato MQTT, achatado — o backend aceita os dois).
    snprintf(payload, n,
        "{\\"NSU\\":%lu,\\"cdo\\":%lu,\\"phf\\":%lu,\\"phr\\":%lu,\\"sts\\":%d,"
        "\\"qhfi\\":%lu,\\"qhfc\\":%lu,\\"qhri\\":%lu,\\"qhrc\\":%lu,"
        "\\"ke\\":%.6f,\\"fmt\\":%u,\\"q\\":%u,\\"seg\\":%u,\\"posto\\":%u,\\"ssu_err\\":%lu,"
        "\\"fim\\":%d,\\"mphf\\":%lu,\\"mphr\\":%lu,\\"mqhfi\\":%lu,\\"mqhfc\\":%lu,\\"mqhri\\":%lu,\\"mqhrc\\":%lu}",
        (unsigned long)_nsu, cdo,
        (unsigned long)_acum[1], (unsigned long)_acum[2], sts,
        (unsigned long)_acum[3], (unsigned long)_acum[4], (unsigned long)_acum[5], (unsigned long)_acum[6],
        (double)SSU_KE, (unsigned)st.formato, (unsigned)ult.quadrante,
        (unsigned)ult.segundos, (unsigned)ult.postoHorario, (unsigned long)st.blocosInvalidos,
        fim, (unsigned long)_minuto[1], (unsigned long)_minuto[2], (unsigned long)_minuto[3],
        (unsigned long)_minuto[4], (unsigned long)_minuto[5], (unsigned long)_minuto[6]);
#else
    char frame[32]; int p = 0;
    for (uint8_t i = 0; i < ult.rawLen && p < (int)sizeof(frame) - 3; i++)
        p += snprintf(frame + p, sizeof(frame) - p, "%s%02x", i ? " " : "", ult.raw[i]);
    snprintf(payload, n,
        "{\\"NSU\\":%lu,\\"ver\\":\\"%s\\",\\"data\\":{\\"cdo\\":\\"%lu\\",\\"phf\\":%lu,\\"phr\\":%lu,\\"sts\\":%d,"
        "\\"qhfi\\":%lu,\\"qhfc\\":%lu,\\"qhri\\":%lu,\\"qhrc\\":%lu,\\"frame\\":\\"%s\\"},\\"time\\":\\"%ld\\","
        "\\"ke\\":%.6f,\\"fmt\\":%u,\\"q\\":%u,\\"seg\\":%u,\\"posto\\":%u,\\"ssu_err\\":%lu,\\"fim\\":%d,"
        "\\"pr\\":%u,\\"vr\\":%d,\\"dur\\":%d,"
        "\\"min\\":{\\"phf\\":%lu,\\"phr\\":%lu,\\"qhfi\\":%lu,\\"qhfc\\":%lu,\\"qhri\\":%lu,\\"qhrc\\":%lu}}",
        (unsigned long)_nsu, FIRMWARE_VERSION, cdo,
        (unsigned long)_acum[1], (unsigned long)_acum[2], sts,
        (unsigned long)_acum[3], (unsigned long)_acum[4], (unsigned long)_acum[5], (unsigned long)_acum[6],
        frame, (long)time(nullptr), (double)SSU_KE, (unsigned)st.formato, (unsigned)ult.quadrante,
        (unsigned)ult.segundos, (unsigned)ult.postoHorario, (unsigned long)st.blocosInvalidos, fim,
        (unsigned)ult.postoReativo, _viradaReativo ? 1 : 0, (int)SSU_PARCIAL_S,   // controle pelo MED: janela do reativo pelo medidor; dur = s da parcial
        (unsigned long)_minuto[1], (unsigned long)_minuto[2], (unsigned long)_minuto[3],
        (unsigned long)_minuto[4], (unsigned long)_minuto[5], (unsigned long)_minuto[6]);
#endif
}

#if SSU_LORA_POLL
// Fila do satelite MESTRE-PUXA: o que o medidor fechou (minutos e blocos) espera o
// proximo POLL do gateway — o satelite nao transmite sem ser chamado (igual ao PM).
// Cheia (gateway sem pollar): descarta primeiro o MINUTO mais antigo; bloco oficial
// (fim=1) so' sai se a fila tiver apenas blocos.
#define SSU_PEND_MAX 6
static char    _pend[SSU_PEND_MAX][400];
static uint8_t _pendFim[SSU_PEND_MAX];
static uint8_t _pendN = 0;

static void _enfileirar(const char* payload, int fim) {
    if (_pendN >= SSU_PEND_MAX) {
        int k = 0;
        for (int i = 0; i < _pendN; i++) if (!_pendFim[i]) { k = i; break; }
        Serial.printf("[SSU] fila LoRa cheia: descartando %s mais antigo\\n", _pendFim[k] ? "BLOCO" : "minuto");
        for (int i = k; i < _pendN - 1; i++) { memcpy(_pend[i], _pend[i + 1], sizeof(_pend[0])); _pendFim[i] = _pendFim[i + 1]; }
        _pendN--;
    }
    strncpy(_pend[_pendN], payload, sizeof(_pend[0]) - 1);
    _pend[_pendN][sizeof(_pend[0]) - 1] = 0;
    _pendFim[_pendN] = (uint8_t)fim;
    _pendN++;
}

void ssu_poll_flush(ssu_publish_fn publish) {
    if (!_pendN) return;
    for (uint8_t i = 0; i < _pendN; i++) publish(SSU_SUBTOPIC, _pend[i]);
    Serial.printf("[SSU] %u registro(s) enviados no POLL\\n", (unsigned)_pendN);
    _pendN = 0;
}
#else
void ssu_poll_flush(ssu_publish_fn) {}
#endif

// Fechamento do intervalo do medidor (fim=1) = bloco oficial.
static void _publicar(ssu_publish_fn publish, const ssu::Resultado& ult) {
    char payload[640];
    _montarJson(payload, sizeof(payload), ult, 1);
#if SSU_LORA_POLL
    (void)publish;
    _enfileirar(payload, 1);
#else
    publish(SSU_SUBTOPIC, payload);
#endif
    Serial.printf("[SSU] bloco do intervalo publicado: phf=%lu phr=%lu (fmt=%u)\\n",
                  (unsigned long)_acum[1], (unsigned long)_acum[2], (unsigned)_leitor.stats().formato);
    _nsu++;
    _viradaReativo = false;
    for (int i = 1; i <= 6; i++) { _acum[i] = 0; _minuto[i] = 0; }
    _salvarNvs();
}

#if !SSU_LORA_BIN || SSU_LORA_POLL
// Minuto do medidor (fim=0): so' para a potencia "agora"; nao zera o acumulado do intervalo.
static void _publicarMinuto(ssu_publish_fn publish, const ssu::Resultado& ult) {
    char payload[640];
    _montarJson(payload, sizeof(payload), ult, 0);
#if SSU_LORA_POLL
    (void)publish;
    _enfileirar(payload, 0);
#else
    publish(SSU_SUBTOPIC, payload);
#endif
    for (int i = 1; i <= 6; i++) _minuto[i] = 0;
    _viradaReativo = false;
}
#endif

void ssu_tick(ssu_publish_fn publish) {
    if (!_fila) return;
    SsuBloco b;
    while (xQueueReceive(_fila, &b, 0) == pdTRUE) {
        ssu::Resultado r;
        if (!_leitor.alimentarBloco(b.d, b.len, r)) continue;   // invalido ou em deteccao
        if (r.segundos > _maxSeg) _maxSeg = r.segundos;
        if (r.fimIntervaloReativo) _viradaReativo = true;   // antes do _publicar: o bloco da virada da hora ja' leva "vr":1
        if (r.fimIntervaloDemanda) {
            _intervaloSeg = (uint32_t)_maxSeg + 1; _maxSeg = 0;
            _viradasSemBit5++;
            _publicar(publish, r);                // bucket do intervalo que FECHOU
        }
        if (r.fimIntervaloReativo) _viradasSemBit5 = 0;
        if (r.repetido || r.baseline) continue;   // fechamento repetido / ponto de partida
        _acum[r.regAtiva]   += r.deltaAtiva;
        _acum[r.regReativa] += r.deltaReativa;
        _minuto[r.regAtiva]   += r.deltaAtiva;
        _minuto[r.regReativa] += r.deltaReativa;
#if !SSU_LORA_BIN || SSU_LORA_POLL
        // Minuto do MEDIDOR: o seg e' regressivo; quando seg/60 diminui, fechou um minuto do
        // intervalo (alinhado ao intervalo da concessionaria). Na virada do intervalo o seg
        // SOBE (fimIntervaloDemanda) e quem publica e' o _publicar (fim=1).
        {
            int16_t m = (int16_t)(r.segundos / SSU_PARCIAL_S);
            if (_minAnt >= 0 && m < _minAnt) _publicarMinuto(publish, r);
            _minAnt = m;
        }
#endif
    }

    const ssu::Estatisticas& st = _leitor.stats();
    if (st.enlaceDegradado != _alarmeDegradado) {
        _alarmeDegradado = st.enlaceDegradado;
        Serial.printf("[SSU] enlace %s (%lu blocos invalidos)\\n", _alarmeDegradado ? "DEGRADADO" : "recuperado", (unsigned long)st.blocosInvalidos);
    }
    bool fmtRuim = _leitor.formatoDivergente() || (SSU_TEM_GERACAO && _leitor.travado() && _leitor.formato() == ssu::FMT_NORMAL);
    if (fmtRuim != _alarmeFormato) {
        _alarmeFormato = fmtRuim;
        if (fmtRuim) Serial.println("[SSU] ALARME: formato do bloco incoerente com o cadastro (instalacao com geracao exige saida ESTENDIDA — solicitar a concessionaria)");
    }
    // sanidade: intervalo reativo de N min = 1 transicao do bit 5 a cada N/intervalo viradas
    uint32_t esperado = _intervaloSeg ? (uint32_t)(SSU_INTERVALO_REATIVO_MIN * 60UL) / _intervaloSeg : 4;
    bool san = _viradasSemBit5 > esperado * 2 + 1;
    if (san != _alarmeSanidade) {
        _alarmeSanidade = san;
        if (san) Serial.printf("[SSU] sanidade: bit 5 nao alternou em %lu viradas (esperado ~%lu)\\n", (unsigned long)_viradasSemBit5, (unsigned long)esperado);
    }
    if (millis() - _ultimoSaveMs > SSU_NVS_SAVE_MS) _salvarNvs();
}

uint32_t ssu_blocos_validos()   { return _leitor.stats().blocosValidos; }
uint32_t ssu_blocos_invalidos() { return _leitor.stats().blocosInvalidos; }
uint8_t  ssu_formato()          { return _leitor.stats().formato; }
bool     ssu_degradado()        { return _leitor.stats().enlaceDegradado; }
uint32_t ssu_intervalos()       { return _leitor.stats().intervalos; }
`;
    }

    // ---- mqtt.h ----
    _genMqttH() {
        return `#ifndef MQTT_H
#define MQTT_H

typedef void (*mqtt_cmd_callback_t)(const char* payload);

void mqtt_init(mqtt_cmd_callback_t callback);
void mqtt_loop();
bool mqtt_publish(const char* topic, const char* payload);
// Publica direto, sem fallback de SD (usado p/ diagnostics — nao faz sentido enfileirar).
bool mqtt_publish_raw(const char* topic, const char* payload);
bool mqtt_connected();
// Retorna nome da interface de rede ativa: "wifi" | "eth" | "none"
const char* mqtt_active_iface();
// Auto-recuperacao (watchdog de conectividade) e reinicio remoto:
// agenda um reinicio em delay_ms (so' executa se for seguro: sem OTA / posto ocioso).
void mqtt_request_restart(const char* reason, unsigned long delay_ms);
bool mqtt_restart_permitido();
// Motivo do ULTIMO reinicio pedido pelo proprio firmware ("" = nao foi o firmware).
const char* mqtt_restart_cause();
// Ha quanto tempo a sessao MQTT atual esta de pe (ms). Protege o 'reboot' contra comando RETIDO.
unsigned long mqtt_conn_age_ms();

#endif
`;
    }

    // ---- diag.h ----
    _genDiagH() {
        return `#ifndef DIAG_H
#define DIAG_H
#include <stdint.h>

// Contadores globais de diagnostico (extern). Outros modulos incrementam estes diretamente.
extern uint32_t      diag_modbus_ok;
extern uint32_t      diag_modbus_err;
extern uint32_t      diag_mqtt_pub;
extern uint32_t      diag_publish_fails;
extern uint32_t      diag_wifi_disconnects;
extern uint32_t      diag_mqtt_disconnects;
extern uint32_t      diag_tcp_retries;
extern uint32_t      diag_sd_writes;
extern uint32_t      diag_sd_resends;
extern uint32_t      diag_sd_write_errors;
extern uint32_t      diag_min_free_heap;
extern bool          diag_sd_available;
extern bool          diag_tcp_connected;
extern unsigned long diag_last_successful_read_ms;
extern unsigned long diag_boot_time_ms;

void        diag_init();                  // chamar uma vez no setup()
void        diag_tick();                  // chamar todo loop (atualiza min_free_heap)
const char* diag_reset_reason();          // texto do esp_reset_reason()
void        diag_publish_periodic();      // publica em DIAG_TOPIC se passou DIAG_INTERVAL_MS

#endif
`;
    }

    // ---- diag.cpp ----
    _genDiagCpp(spec) {
        if (!spec.wifi) {
            return `#include "diag.h"
// Sem WiFi: stubs vazios.
uint32_t diag_modbus_ok = 0;          uint32_t diag_modbus_err = 0;
uint32_t diag_mqtt_pub = 0;           uint32_t diag_publish_fails = 0;
uint32_t diag_wifi_disconnects = 0;   uint32_t diag_mqtt_disconnects = 0;
uint32_t diag_tcp_retries = 0;
uint32_t diag_sd_writes = 0;          uint32_t diag_sd_resends = 0;          uint32_t diag_sd_write_errors = 0;
uint32_t diag_min_free_heap = 0xFFFFFFFFu;
bool     diag_sd_available = false;   bool     diag_tcp_connected = false;
unsigned long diag_last_successful_read_ms = 0;  unsigned long diag_boot_time_ms = 0;
void diag_init() {}
void diag_tick() {}
const char* diag_reset_reason() { return "Unknown"; }
void diag_publish_periodic() {}
`;
        }

        return `#include "diag.h"
#include "config.h"
#include "mqtt.h"
#include "ota.h"
#include "sd_buffer.h"
#include "blackbox.h"
#include <Arduino.h>
#include <ArduinoJson.h>
#include <WiFi.h>
#include <esp_system.h>

uint32_t diag_modbus_ok = 0;
uint32_t diag_modbus_err = 0;
uint32_t diag_mqtt_pub = 0;
uint32_t diag_publish_fails = 0;
uint32_t diag_wifi_disconnects = 0;
uint32_t diag_mqtt_disconnects = 0;
uint32_t diag_tcp_retries = 0;
uint32_t diag_sd_writes = 0;
uint32_t diag_sd_resends = 0;
uint32_t diag_sd_write_errors = 0;
uint32_t diag_min_free_heap = 0xFFFFFFFFu;
bool     diag_sd_available = false;
bool     diag_tcp_connected = false;
unsigned long diag_last_successful_read_ms = 0;
unsigned long diag_boot_time_ms = 0;

static unsigned long _lastDiagPub = 0;

void diag_init() {
    diag_boot_time_ms = millis();
    diag_min_free_heap = ESP.getFreeHeap();
}

// D1: maior volta do laco desde o ultimo diagnostico (base para calibrar o watchdog).
static uint32_t _loopMaxMs = 0;
static unsigned long _loopLastMs = 0;
extern uint32_t diag_i2c_resets __attribute__((weak));
void diag_tick() {
    uint32_t f = ESP.getFreeHeap();
    if (f < diag_min_free_heap) diag_min_free_heap = f;
    unsigned long now = millis();
    if (_loopLastMs && now - _loopLastMs > _loopMaxMs) _loopMaxMs = now - _loopLastMs;
    _loopLastMs = now;
}

const char* diag_reset_reason() {
    switch (esp_reset_reason()) {
        case ESP_RST_POWERON:  return "Power-on";
        case ESP_RST_SW:       return "Software";
        case ESP_RST_PANIC:    return "Panic";
        case ESP_RST_INT_WDT:
        case ESP_RST_TASK_WDT:
        case ESP_RST_WDT:      return "Watchdog";
        case ESP_RST_BROWNOUT: return "Brownout";
        case ESP_RST_DEEPSLEEP: return "DeepSleep";
        default:               return "Unknown";
    }
}

void diag_publish_periodic() {
    if (!mqtt_connected()) return;
    if (millis() - _lastDiagPub < DIAG_INTERVAL_MS) return;
    _lastDiagPub = millis();

    StaticJsonDocument<1024> doc;
    doc["device"]            = DEVICE_MODEL;
    doc["mac"]               = WiFi.macAddress();
    // IP reportado e' o da interface ATIVA no MQTT (wifi ou eth)
    {
        const char* iface = mqtt_active_iface();
        doc["iface"] = iface;
        if (strcmp(iface, "eth") == 0) {
            extern IPAddress eth_local_ip();
            doc["ip"] = eth_local_ip().toString();
        } else {
            doc["ip"] = WiFi.localIP().toString();
        }
    }
    doc["uptime_sec"]        = (uint32_t)((millis() - diag_boot_time_ms) / 1000);
    doc["reset"]             = bb_reset_curto();   // motivo do ultimo reinicio (Brownout, Watchdog, SW:ota...)
    doc["free_heap"]         = ESP.getFreeHeap();
    doc["wifi_rssi"]         = WiFi.RSSI();
    doc["tcp_connected"]     = diag_tcp_connected;
    doc["tcp_retries"]       = diag_tcp_retries;
    doc["modbus_ok"]         = diag_modbus_ok;
    doc["modbus_err"]        = diag_modbus_err;
    doc["mqtt_pub"]          = diag_mqtt_pub;
    doc["publish_fails"]     = diag_publish_fails;
    doc["wifi_disconnects"]  = diag_wifi_disconnects;
    doc["mqtt_disconnects"]  = diag_mqtt_disconnects;
${this._mqttTls(spec) ? `    { extern bool mqtt_tls_ativo(); doc["mqtt_tls"] = mqtt_tls_ativo(); }   // conectado em TLS agora (NEXON-222)
` : ''}    doc["sd_available"]      = diag_sd_available;
    doc["sd_writes"]         = diag_sd_writes;
    doc["sd_resends"]        = diag_sd_resends;
    doc["sd_write_errors"]   = diag_sd_write_errors;
    doc["sd_estado"]         = sd_buffer_state();      // ok | sem_cartao | falha
    doc["sd_pendentes"]      = sd_buffer_pending();
    doc["sd_descartadas"]    = sd_buffer_discarded();  // cartao cheio: mais antigas
    doc["loop_max_ms"]       = _loopMaxMs;             // maior volta do laco desde o ultimo diag
    doc["i2c_resets"]        = (&diag_i2c_resets) ? diag_i2c_resets : 0;
    doc["min_free_heap"]     = diag_min_free_heap;
    doc["reset_reason"]      = diag_reset_reason();
    doc["restart_cause"]     = mqtt_restart_cause();   // "" | sem_broker | comando
${spec.ssu ? `    {   // Medidor SSU (NBR 14522): saude do enlace (definidos em ssu.cpp)
        extern uint32_t ssu_blocos_validos(); extern uint32_t ssu_blocos_invalidos();
        extern uint8_t ssu_formato(); extern bool ssu_degradado(); extern uint32_t ssu_intervalos();
        doc["ssu_ok"]         = ssu_blocos_validos();
        doc["ssu_err"]        = ssu_blocos_invalidos();
        doc["ssu_fmt"]        = ssu_formato();          // 0 detectando, 1 normal, 2 estendido
        doc["ssu_degradado"]  = ssu_degradado();
        doc["ssu_intervalos"] = ssu_intervalos();
    }
` : ''}
    if (diag_last_successful_read_ms > 0) {
        doc["silence_sec"] = (uint32_t)((millis() - diag_last_successful_read_ms) / 1000);
    } else {
        doc["silence_sec"] = 0;
    }

    char json[1024];
    size_t sz = serializeJson(doc, json, sizeof(json));
    if (sz == 0) return;

    char topic[160];
    snprintf(topic, sizeof(topic), "%s/diagnostics", MQTT_TOPIC_BASE);
    if (mqtt_publish_raw(topic, json)) {
        _loopMaxMs = 0;
        // Diagnostic gerado e publicado pelo firmware NOVO ao vivo: prova que
        // WiFi+MQTT+JSON+counters estao funcionando. Conta como validacao OTA
        // (cobre o caso patologico de TON sem telemetria periodica via mqtt_publish).
        ota_confirm_valid_if_needed();
        // Heartbeat visual no serial: confirma que o pipe MQTT esta vivo.
        Serial.printf("[MQTT] diag publicado em %s/diagnostics (iface=%s, total_pubs=%lu)\\n",
                      MQTT_TOPIC_BASE, mqtt_active_iface(), (unsigned long)diag_mqtt_pub);
    } else {
        Serial.printf("[MQTT] FALHA ao publicar diagnostics (iface=%s)\\n", mqtt_active_iface());
    }
}
`;
    }

    // ---- mqtt.cpp ----
    // MQTT com TLS (NEXON-222), opcao por TON (spec.mqtt.tls). Sem ela o firmware sai igual ao de antes.
    _mqttTls(spec) {
        return !!(spec.wifi && spec.mqtt && spec.mqtt.tls);
    }

    // config.h: porta TLS + CA da Aupus (CN=AUPUS-CA, valida ate 2035) que assina o certificado do
    // broker (CN=72.60.158.163, sem SAN: o mbedTLS confere o CN com o MQTT_SERVER, entao vai por IP).
    // Certificado publico, pode ir no firmware.
    _mqttTlsDefines() {
        return `// MQTT com TLS: pelo Wi-Fi na MQTT_PORT_TLS com a CA fixada; pela Ethernet (W5500) segue na MQTT_PORT.
// TLS falhou MQTT_TLS_MAX_FAILS vezes seguidas -> volta sozinha para a MQTT_PORT sem TLS (ver mqtt.cpp).
#define MQTT_TLS            1
#define MQTT_PORT_TLS       8883
static const char MQTT_CA_PEM[] = R"PEM(
-----BEGIN CERTIFICATE-----
MIIDkTCCAnmgAwIBAgIUF+MsqYlob2UgJzG/rtVVdHEGcsQwDQYJKoZIhvcNAQEL
BQAwWDELMAkGA1UEBhMCQlIxDjAMBgNVBAgMBUdvaWFzMRYwFAYDVQQHDA1TZW5h
ZG9yQ2FuZWRvMQ4wDAYDVQQKDAVBVVBVUzERMA8GA1UEAwwIQVVQVVMtQ0EwHhcN
MjUxMDAzMTY1MzEzWhcNMzUxMDAxMTY1MzEzWjBYMQswCQYDVQQGEwJCUjEOMAwG
A1UECAwFR29pYXMxFjAUBgNVBAcMDVNlbmFkb3JDYW5lZG8xDjAMBgNVBAoMBUFV
UFVTMREwDwYDVQQDDAhBVVBVUy1DQTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCC
AQoCggEBANkDTGZq0ZYBVd9LN4JzUBsRk8PV6X1rqoNbirJswipHE9s0uf/ceHsP
CH1mu3GDRY6ZBRzPeB0D2ZQX+/rOHY+7DZo9pkFYxgqNIYQOYEoTuf/Sv4ovnqoy
houDopgceoq8BTI3zvXBUsEat1i7q5K1SKUneJM5s6tpivxXfl1xyZhy+fWKHND9
u9nigGJRXxqUbDXLsnEfzKmHFyEdFg+RghHzmMwAs+c3b+JB047zJlUhbqs+iTjB
f2sMklO11GRBoNxHT/11NlaxXFkJPTe/TEdZ+yGjXsxNTNLW07NBDiZUK+9iE5hs
zuHxo6TECr5Fba9FcNxG1tvSa27y+0sCAwEAAaNTMFEwHQYDVR0OBBYEFBMouCBe
5txP8rHlDyhBPo/mrcblMB8GA1UdIwQYMBaAFBMouCBe5txP8rHlDyhBPo/mrcbl
MA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAJ3rqyp8pGTuzIR5
OO6TXIVSikhIW3kjYmYOdpFvqNGZ1I+0Rlaf2plypDy+yAO88KumUqVWrUtrPYSL
QNtnTffNThJAM0y2rlcGFRc0UrNLWj/UlUFf022tAoWE1Jeng2VvAsT3X1fpiMeR
GpcYw7cuKKCIrJlKzuZDPX92X8eIplzaPrvlG+yPai+Bp6ehPpmVMyxvMul02kC2
qEKOeLKfISvuUs/hfpZd/iA0Fs3BeUV7h+zgNrXb03L2w/DIejUuxcxL6q87oY1i
QocDPVfd4ocesrLfAL74ZO/LNLt4dO5A3db2KwNhIjIsktlVSfcvAEhqWSsUYIoc
yv9mdvY=
-----END CERTIFICATE-----
)PEM";
`;
    }

    // mqtt.cpp: cliente TLS do Wi-Fi + rede de seguranca (volta para o plano se o TLS falhar).
    _mqttTlsCore() {
        return `
// ---- MQTT com TLS (NEXON-222) ----
// Pelo Wi-Fi o MQTT usa TLS na MQTT_PORT_TLS com a CA fixada (sem setInsecure); pela Ethernet
// (W5500, sem TLS) segue o cliente plano na MQTT_PORT. Rede de seguranca (nunca derrubar TON
// em campo): o TLS falhou MQTT_TLS_MAX_FAILS vezes seguidas (handshake, relogio, heap) ->
// volta para o cliente plano na MQTT_PORT e tenta o TLS de novo depois de MQTT_TLS_RETRY_MS
// (uma tentativa so) ou no proximo boot.
#define MQTT_TLS_MAX_FAILS  3
#define MQTT_TLS_RETRY_MS   1800000UL   // 30 min no plano antes de tentar o TLS de novo
#define MQTT_TLS_MIN_HEAP   50000       // heap livre minimo para abrir a sessao TLS (~40 KB)
static WiFiClientSecure _wifiTls;
static bool _tlsOn = true;              // false = TLS desligado pela rede de seguranca
static uint8_t _tlsFails = 0;           // falhas seguidas do TLS
static unsigned long _tlsOffAt = 0;     // quando o TLS foi desligado

// Cliente e porta do MQTT para a interface: Wi-Fi com TLS ligado = TLS; senao, plano na MQTT_PORT.
static void _mqttTransporte(NetIf target) {
    if (target == NET_ETH) {
        _mqtt.setClient(eth_get_client());
        _mqtt.setServer(MQTT_SERVER, MQTT_PORT);
    } else if (_tlsOn) {
        _mqtt.setClient(_wifiTls);
        _mqtt.setServer(MQTT_SERVER, MQTT_PORT_TLS);
    } else {
        _mqtt.setClient(_wifiClient);
        _mqtt.setServer(MQTT_SERVER, MQTT_PORT);
    }
}
static bool _tlsAgora() { return _tlsOn && _activeIf != NET_ETH; }
bool mqtt_tls_ativo() { return _mqtt.connected() && _tlsAgora(); }

// Conexao TLS nao abriu: conta; no limite volta para o cliente plano na MQTT_PORT.
static void _tlsFalhou(const char* motivo) {
    _tlsFails++;
    Serial.printf("[MQTT] TLS falhou %d/%d: %s\\n", (int)_tlsFails, MQTT_TLS_MAX_FAILS, motivo);
    if (_tlsFails < MQTT_TLS_MAX_FAILS) return;
    _tlsOn = false;
    _tlsFails = 0;
    _tlsOffAt = millis();
    _mqttTransporte(_activeIf);
    _reconnDelay = MQTT_RECONNECT_MS;   // reconecta logo, sem TLS
    Serial.printf("[MQTT] TLS desligado: volta para %s:%d sem TLS, novo teste em %lu min\\n",
                  MQTT_SERVER, MQTT_PORT, (unsigned long)(MQTT_TLS_RETRY_MS / 60000UL));
    bb_log("mqtt tls falhou (%s), volta sem tls", motivo);
}
`;
    }

    _genMqttCpp(spec) {
        if (!spec.wifi) {
            return `#include "mqtt.h"
void mqtt_init(mqtt_cmd_callback_t cb) {}
void mqtt_loop() {}
bool mqtt_publish(const char* t, const char* p) { return false; }
bool mqtt_connected() { return false; }
#include <Arduino.h>
#include "blackbox.h"
bool mqtt_restart_permitido() {${spec.pivo && spec.has_relays ? ` extern bool pivo_ocioso(); if (!pivo_ocioso()) return false;` : ''} return true; }
void mqtt_request_restart(const char* reason, unsigned long delay_ms) { Serial.printf("[SYS] reinicio (%s)\\n", reason); delay(delay_ms > 3000 ? 3000 : delay_ms); bb_marcar_reinicio(reason); ESP.restart(); }
const char* mqtt_restart_cause() { return ""; }
unsigned long mqtt_conn_age_ms() { return 0xFFFFFFFFUL; }
`;
        }

        return `#include "mqtt.h"
#include "ota.h"
#include "sd_buffer.h"
#include "blackbox.h"
#include "diag.h"
#include "esp_private/system_internal.h"   // esp_restart_noos_dig / hint de motivo
#include "eth.h"
#include "config.h"
#include <WiFi.h>
${this._mqttTls(spec) ? '#include <WiFiClientSecure.h>\n' : ''}#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <EthernetUdp.h>
#include <esp_task_wdt.h>
#include <string.h>
#include <time.h>
#include <sys/time.h>

// Janelas de retry/drain — evita saturar o broker ao reconectar.
// Publicacoes sao feitas normalmente em tempo real; a drenagem do SD e gradual.
#define WIFI_RECONNECT_MS   15000UL   // tenta WiFi.reconnect() no maximo a cada 15s
#define MQTT_RECONNECT_MS   5000UL    // tenta mqtt.connect() no maximo a cada 5s
#define SD_DRAIN_INTERVAL_MS 10000UL  // drena no maximo uma vez a cada 10s
#define SD_DRAIN_BATCH       5        // no maximo 5 mensagens retro por ciclo de drain
#define SD_DRAIN_ON_RECONNECT 5       // primeira leva ao reconectar (nao sobrecarrega)
#define NET_EVAL_INTERVAL_MS 30000UL  // re-avalia rede a cada 30s (detecta cabo plugado/perdido)

// Interface ativa para o MQTT (escolhida automaticamente, troca em tempo de execucao)
enum NetIf { NET_NONE=0, NET_WIFI=1, NET_ETH=2 };
static NetIf _activeIf = NET_NONE;

static WiFiClient     _wifiClient;
static PubSubClient _mqtt(_wifiClient);  // PubSubClient::setClient() troca o transport sem recriar

// Definicao do MQTT_CLIENT_ID (extern em config.h). Preenchido no mqtt_init() a partir do MAC.
// Formato "TON-XXXXXXXXXXXX\\0" = 17 chars, buffer 20 com folga.
char MQTT_CLIENT_ID[20] = "TON-uninitialized";
static mqtt_cmd_callback_t _cmdCallback = nullptr;
static unsigned long _lastReconnect = 0;
static unsigned long _reconnDelay = MQTT_RECONNECT_MS;   // B2: recuo 5 -> 60 s entre tentativas
static unsigned long _lastWifiReconnect = 0;
static unsigned long _lastDrain = 0;
static unsigned long _lastNetEval = 0;
static bool _wasConnected = false;
static bool _timeSynced = false;
${this._mqttTls(spec) ? this._mqttTlsCore() : ''}
// Estado do WiFi: desligado por default. Ligamos sob demanda (apenas quando Eth nao disponivel).
// Evita logs ruidosos de AUTH_EXPIRE/NO_AP_FOUND quando o cliente so usa Eth.
static bool _wifiStarted = false;

// Helpers para identificar/observar a interface ativa
static const char* _ifName(NetIf i) {
    switch (i) { case NET_WIFI: return "wifi"; case NET_ETH: return "eth"; default: return "none"; }
}

// Liga o radio WiFi e dispara conexao em background.
// Idempotente: chamadas extras nao reiniciam conexao em andamento.
// ---- Gerenciador multi-WiFi (ate WIFI_MAX_NETS) — lista em NVS, semeada da config ----
#include <Preferences.h>
static char _wifiSsid[WIFI_MAX_NETS][33];
static char _wifiPass[WIFI_MAX_NETS][65];
static int  _wifiCount = 0;
static int  _wifiIdx = 0;
static bool _wifiLoaded = false;
static unsigned long _wifiTryStart = 0;

static void _wifi_save_nvs() {
    Preferences pr; pr.begin("wifi", false);
    pr.putInt("count", _wifiCount);
    pr.putUInt("cfghash", WIFI_CONFIG_HASH);
    for (int i = 0; i < WIFI_MAX_NETS; i++) {
        char ks[6], kp[6]; snprintf(ks, sizeof(ks), "s%d", i); snprintf(kp, sizeof(kp), "p%d", i);
        if (i < _wifiCount) { pr.putString(ks, _wifiSsid[i]); pr.putString(kp, _wifiPass[i]); }
        else { pr.remove(ks); pr.remove(kp); }
    }
    pr.end();
}
static void _wifi_seed_from_config() {
    _wifiCount = WIFI_DEF_COUNT < WIFI_MAX_NETS ? WIFI_DEF_COUNT : WIFI_MAX_NETS;
    for (int i = 0; i < _wifiCount; i++) {
        strncpy(_wifiSsid[i], WIFI_DEF_SSID[i], 32); _wifiSsid[i][32] = 0;
        strncpy(_wifiPass[i], WIFI_DEF_PASS[i], 64); _wifiPass[i][64] = 0;
    }
    _wifi_save_nvs();
    Serial.printf("[WIFI] NVS semeado com %d rede(s) da config\\n", _wifiCount);
}
static void _wifi_ensure_loaded() {
    if (_wifiLoaded) return;
    _wifiLoaded = true;
    Preferences pr; pr.begin("wifi", true);
    int cnt = pr.getInt("count", -1);
    unsigned int hh = pr.getUInt("cfghash", 0);
    pr.end();
    if (cnt < 0 || hh != WIFI_CONFIG_HASH) { _wifi_seed_from_config(); return; }
    pr.begin("wifi", true);
    _wifiCount = cnt < WIFI_MAX_NETS ? cnt : WIFI_MAX_NETS;
    for (int i = 0; i < _wifiCount; i++) {
        char ks[6], kp[6]; snprintf(ks, sizeof(ks), "s%d", i); snprintf(kp, sizeof(kp), "p%d", i);
        String ss = pr.getString(ks, ""); String pp = pr.getString(kp, "");
        strncpy(_wifiSsid[i], ss.c_str(), 32); _wifiSsid[i][32] = 0;
        strncpy(_wifiPass[i], pp.c_str(), 64); _wifiPass[i][64] = 0;
    }
    pr.end();
    Serial.printf("[WIFI] %d rede(s) carregada(s) do NVS\\n", _wifiCount);
}
static bool _wifi_add(const char* ssid, const char* pass) {
    _wifi_ensure_loaded();
    if (!ssid || !*ssid) return false;
    for (int i = 0; i < _wifiCount; i++) if (strncmp(_wifiSsid[i], ssid, 32) == 0) {
        strncpy(_wifiPass[i], pass ? pass : "", 64); _wifiPass[i][64] = 0;
        _wifi_save_nvs(); Serial.printf("[WIFI] senha atualizada: %s\\n", ssid); return true;
    }
    if (_wifiCount >= WIFI_MAX_NETS) { Serial.println("[WIFI] lista cheia (max 4)"); return false; }
    strncpy(_wifiSsid[_wifiCount], ssid, 32); _wifiSsid[_wifiCount][32] = 0;
    strncpy(_wifiPass[_wifiCount], pass ? pass : "", 64); _wifiPass[_wifiCount][64] = 0;
    _wifiCount++; _wifi_save_nvs();
    Serial.printf("[WIFI] rede adicionada: %s (%d/%d)\\n", ssid, _wifiCount, WIFI_MAX_NETS); return true;
}
static bool _wifi_remove(const char* ssid) {
    _wifi_ensure_loaded();
    if (!ssid) return false;
    for (int i = 0; i < _wifiCount; i++) if (strncmp(_wifiSsid[i], ssid, 32) == 0) {
        for (int j = i; j < _wifiCount - 1; j++) { strncpy(_wifiSsid[j], _wifiSsid[j+1], 33); strncpy(_wifiPass[j], _wifiPass[j+1], 65); }
        _wifiCount--; _wifi_save_nvs();
        Serial.printf("[WIFI] rede removida: %s (%d)\\n", ssid, _wifiCount); return true;
    }
    return false;
}
// Comando /cmd/wifi: {"action":"add|remove|list","ssid":"..","pass":".."}
static void _wifi_handle_cmd(const char* json) {
    StaticJsonDocument<256> d;
    if (deserializeJson(d, json) != DeserializationError::Ok) { Serial.println("[WIFI] cmd JSON invalido"); return; }
    const char* action = d["action"] | "";
    const char* ssid = d["ssid"] | "";
    const char* pass = d["pass"] | (d["password"] | "");
    if (strcmp(action, "add") == 0) _wifi_add(ssid, pass);
    else if (strcmp(action, "remove") == 0) _wifi_remove(ssid);
    else if (strcmp(action, "list") == 0) {
        _wifi_ensure_loaded();
        Serial.printf("[WIFI] lista (%d):\\n", _wifiCount);
        for (int i = 0; i < _wifiCount; i++) Serial.printf("  %d: %s\\n", i + 1, _wifiSsid[i]);
    }
}
// Cycling nao-bloqueante: WiFi ligado e sem conectar em WIFI_TRY_MS -> proxima rede.
static void _wifi_cycle_tick() {
    if (!_wifiStarted || _wifiCount <= 1) return;
    if (WiFi.status() == WL_CONNECTED) return;
    if (millis() - _wifiTryStart < WIFI_TRY_MS) return;
    _wifiIdx = (_wifiIdx + 1) % _wifiCount;
    Serial.printf("[WIFI] fallback -> '%s' (%d/%d)\\n", _wifiSsid[_wifiIdx], _wifiIdx + 1, _wifiCount);
    WiFi.disconnect();
    WiFi.begin(_wifiSsid[_wifiIdx], _wifiPass[_wifiIdx]);
    _wifiTryStart = millis();
}

static void _start_wifi() {
    if (_wifiStarted) return;
    _wifi_ensure_loaded();
    if (_wifiCount == 0) { Serial.println("[WIFI] sem redes configuradas"); return; }
    Serial.println("[WIFI] Ligando radio (fallback / Eth indisponivel)");
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    WiFi.persistent(false);
    _wifiIdx = 0;
    WiFi.begin(_wifiSsid[0], _wifiPass[0]);
    Serial.printf("[WIFI] tentando '%s' (1/%d)\\n", _wifiSsid[0], _wifiCount);
    _wifiTryStart = millis();
    _wifiStarted = true;
}

// Desliga o radio WiFi por completo. Para os reconnect attempts internos da stack
// que poluem o serial com AUTH_EXPIRE/NO_AP_FOUND quando o cliente so tem Eth.
static void _stop_wifi() {
    if (!_wifiStarted) return;
    Serial.println("[WIFI] Desligando radio (Eth ativa)");
    WiFi.disconnect(true, true);   // wifioff + erase config persistida
    WiFi.mode(WIFI_OFF);
    _wifiStarted = false;
}
static String _ifLocalIp() {
    if (_activeIf == NET_ETH) return eth_local_ip().toString();
    if (_activeIf == NET_WIFI && WiFi.status() == WL_CONNECTED) return WiFi.localIP().toString();
    return String("0.0.0.0");
}
const char* mqtt_active_iface() { return _ifName(_activeIf); }

// Garante que o transport do PubSubClient bate com a interface alvo.
// Chama disconnect() antes de trocar (PubSubClient nao gosta de troca em conexao viva).
static void _setActiveIf(NetIf target) {
    if (target == _activeIf) return;
    if (_mqtt.connected()) _mqtt.disconnect();
${this._mqttTls(spec) ? `    _mqttTransporte(target);   // MQTT_TLS: cliente e porta pela interface (Wi-Fi TLS, Ethernet plano)
` : `    if (target == NET_ETH) {
        _mqtt.setClient(eth_get_client());
    } else {
        _mqtt.setClient(_wifiClient);
    }
`}    Serial.printf("[NET] Trocando interface: %s -> %s\\n", _ifName(_activeIf), _ifName(target));
    _activeIf = target;
    _wasConnected = false;
    diag_tcp_connected = (target == NET_ETH);
}

// Avalia qual interface tem internet "boa" agora e troca se necessario.
// Politica: Ethernet ganha sempre que cabo plugado e tem IP. Se cair, volta WiFi.
// Loga MUDANCAS de estado (link UP/DOWN, IP perdido) sempre, e um heartbeat
// resumido a cada 60s pra confirmar que a avaliacao esta rodando.
static void _evalNetwork() {
    static bool _prevLink   = false;
    static bool _prevHasIp  = false;
    static bool _prevWifiOk = false;
    static unsigned long _lastHeartbeat = 0;

    bool linkUp  = eth_link_up();

    // Loga transicoes do link Ethernet (cabo plugado/desplugado)
    if (linkUp != _prevLink) {
        Serial.printf("[NET] Cabo Ethernet: link %s\\n", linkUp ? "UP" : "DOWN");
        _prevLink = linkUp;
    }

    bool ethReady = false;
    if (linkUp) {
        ethReady = eth_check_dhcp();  // pode pegar IP se cabo acabou de ser plugado
    }
    bool wifiReady = (_wifiStarted && WiFi.status() == WL_CONNECTED);

    // Gestao de energia do radio WiFi: liga so' se Eth estiver indisponivel.
    // Sem Eth e WiFi off -> liga.  Com Eth e WiFi on -> desliga.
    if (!ethReady && !_wifiStarted) {
        _start_wifi();
    } else if (ethReady && _wifiStarted) {
        _stop_wifi();
    }
    _wifi_cycle_tick();   // fallback multi-WiFi: cicla pelas redes se a atual nao conectar

    // Loga transicoes de IP/conexao
    if (ethReady != _prevHasIp) {
        Serial.printf("[NET] Ethernet IP: %s\\n", ethReady ? "obtido" : "perdido");
        _prevHasIp = ethReady;
    }
    if (wifiReady != _prevWifiOk) {
        Serial.printf("[NET] WiFi: %s\\n", wifiReady ? "conectado" : "desconectado");
        _prevWifiOk = wifiReady;
    }

    // Decisao de troca
    if (ethReady && _activeIf != NET_ETH) {
        Serial.println("[NET] Cabo Ethernet detectado com IP — preferindo Ethernet");
        _setActiveIf(NET_ETH);
    } else if (!ethReady && _activeIf == NET_ETH && wifiReady) {
        Serial.println("[NET] Cabo Ethernet sem IP/link — voltando para WiFi");
        _setActiveIf(NET_WIFI);
    } else if (_activeIf == NET_NONE) {
        if (ethReady)        _setActiveIf(NET_ETH);
        else if (wifiReady)  _setActiveIf(NET_WIFI);
    }

    // Heartbeat a cada 60s — mostra estado das duas interfaces e quem esta ativa
    if (millis() - _lastHeartbeat > 60000UL) {
        _lastHeartbeat = millis();
        Serial.printf("[NET] estado: ativo=%s | eth=%s/%s%s | wifi=%s%s\\n",
            _ifName(_activeIf),
            linkUp ? "link-UP" : "link-DOWN",
            ethReady ? "ip-OK" : "no-ip",
            (_activeIf == NET_ETH ? " *" : ""),
            wifiReady ? "OK" : "off",
            (_activeIf == NET_WIFI ? " *" : ""));
    }
}

// Forward decl
bool mqtt_publish_raw(const char* topic, const char* payload);

// Sync NTP apos WiFi conectar. Nao bloqueia — apenas arranca o processo.
// 3o servidor e' IP fixo do NTP.br (a.st1.ntp.br) — contorna o caso comum em
// redes corporativas onde DNS esta bloqueado mas UDP 123 sai.
static void _start_ntp() {
    configTime(-3 * 3600, 0, "pool.ntp.org", "time.google.com", "200.160.7.193");
}

// NTP pela pilha do W5500 (Ethernet.h tem TCP/IP PROPRIO, separado do lwIP do
// ESP32). O configTime/SNTP roda no lwIP -> so' sai pelo WiFi; em locais que so'
// tem Ethernet (cabo), o SNTP nunca sincroniza. Aqui montamos a query NTP (UDP
// 123) na mao e enviamos pela pilha do W5500 (EthernetUDP), depois setamos o
// relogio com settimeofday. IPs fixos (sem DNS). O configTime ja' setou o TZ (-3),
// entao localtime() continua certo. Retorna true se sincronizou.
static bool _ntp_eth_sync() {
    if (!eth_has_ip()) return false;
    static const char* NTP_IPS[] = { "200.160.7.193", "200.186.125.195", "162.159.200.123" };
    // 1 servidor por chamada, rotacionando. Assim o bloqueio do loop e' <=800ms
    // (nao 3 x 1.2s = 3.6s), pra nao atrapalhar o orquestrador LoRa enquanto o NTP
    // ainda nao sincronizou. As chamadas seguintes (retry a cada 5s/30s) cobrem os
    // outros servidores. Quando sincroniza, _timeSynced=true e isto nao roda mais.
    static uint8_t _ntpSrv = 0;
    const char* srvIp = NTP_IPS[_ntpSrv];
    _ntpSrv = (_ntpSrv + 1) % 3;
    IPAddress ip;
    if (!ip.fromString(srvIp)) return false;
    EthernetUDP _ntpUdp;
    if (!_ntpUdp.begin(2390)) return false;  // socket do W5500 (8 disponiveis, MQTT usa 1)
    uint8_t pkt[48];
    memset(pkt, 0, sizeof(pkt));
    pkt[0] = 0xE3;  // LI=3 (nao-sync), VN=4, Mode=3 (client)
    pkt[1] = 0; pkt[2] = 6; pkt[3] = 0xEC;
    bool sent = false;
    if (_ntpUdp.beginPacket(ip, 123)) {
        _ntpUdp.write(pkt, 48);
        sent = _ntpUdp.endPacket();
    }
    bool ok = false;
    if (sent) {
        unsigned long t0 = millis();
        while (millis() - t0 < 800) {
            // So' aceita resposta DO servidor que perguntei (origem confere) — evita
            // que um datagrama qualquer na porta injete um timestamp.
            if (_ntpUdp.parsePacket() >= 48 && _ntpUdp.remoteIP() == ip) {
                _ntpUdp.read(pkt, 48);
                // Transmit Timestamp (segundos desde 1900) nos bytes 40..43.
                unsigned long secs1900 = ((unsigned long)pkt[40] << 24) | ((unsigned long)pkt[41] << 16)
                                       | ((unsigned long)pkt[42] << 8)  |  (unsigned long)pkt[43];
                if (secs1900 > 2208988800UL) {
                    unsigned long epoch = secs1900 - 2208988800UL;  // 1900 -> 1970
                    if (epoch > 1700000000UL) {                     // sanity (>= 2023)
                        struct timeval tv; tv.tv_sec = (time_t)epoch; tv.tv_usec = 0;
                        settimeofday(&tv, nullptr);
                        Serial.printf("[NTP-ETH] sincronizado via W5500 (%s)! epoch=%lu\\n",
                                      srvIp, epoch);
                        ok = true;
                    }
                }
                break;  // resposta do servidor certo recebida (valida ou nao)
            }
            delay(10);
            esp_task_wdt_reset();
        }
    }
    _ntpUdp.stop();  // libera o socket do W5500
    return ok;
}

// Salva no SD com timestamp injetado no JSON (se possivel).
// Formato: "{\\"ts\\":<epoch>, ... resto do payload}"
// Se o relogio nao estiver sincronizado, ou o payload nao for JSON,
// salva como esta (sem ts) para nao perder dados.
static void _store_offline(const char* topic, const char* payload) {
    time_t now = time(nullptr);
    bool haveTime = (now > 1700000000);
    if (haveTime) _timeSynced = true;

    if (haveTime && payload && payload[0] == '{' && strstr(payload, "\\"ts\\"") == nullptr) {
        // Cabe ate ~3200 bytes (payload de inversor + overhead do ts)
        char withTs[3200];
        int n = snprintf(withTs, sizeof(withTs), "{\\"ts\\":%lu,%s",
                         (unsigned long)now, payload + 1);
        if (n > 0 && n < (int)sizeof(withTs)) {
            sd_buffer_store(topic, withTs);
            return;
        }
    }
    sd_buffer_store(topic, payload);
}

// Forward decl: gateway router precisa estar declarado pra _onMessage chamar.
${spec.lora_role === 'gateway' ? 'void gateway_handle_satellite_mqtt(const char* mac_alvo, const char* payload);' : ''}

// Callback unico: despacha OTA (TOPIC_BASE/ota/cmd) antes de entregar o
// restante ao callback de usuario (TOPIC_BASE/cmd).
static void _onMessage(char* topic, byte* payload, unsigned int len) {
    static char buf[1200]; // grande para caber JSON OTA
    if (len >= sizeof(buf)) len = sizeof(buf) - 1;
    memcpy(buf, payload, len);
    buf[len] = 0;

    if (strstr(topic, "/ota/cmd") != nullptr) {
        Serial.printf("[MQTT] OTA cmd recebido (%u bytes)\\n", len);
${spec.bomba ? `        { extern bool bomba_ota_permitida();
          if (!bomba_ota_permitida()) {   // posto: OTA so' com a bomba ociosa/bloqueada
              Serial.println("[OTA] RECUSADA: bomba fora de ociosa");
              String st = String(MQTT_TOPIC_BASE) + "/ota/status";
              mqtt_publish_raw(st.c_str(), "{\\"state\\":\\"refused\\",\\"msg\\":\\"bomba_ocupada\\"}");
              return;
          } }
` : ''}${spec.pivo && spec.has_relays ? `        { extern bool pivo_ocioso();
          if (!pivo_ocioso()) {   // pivo: OTA so' com o pivo parado (OTA reinicia e derruba as saidas)
              Serial.println("[OTA] RECUSADA: pivo ligado");
              String st = String(MQTT_TOPIC_BASE) + "/ota/status";
              mqtt_publish_raw(st.c_str(), "{\\"state\\":\\"refused\\",\\"msg\\":\\"pivo_ligado\\"}");
              return;
          } }
` : ''}        ota_handle_command(buf);
        return;
    }
${spec.lora_role === 'gateway' ? `
    // Gateway: detecta padrao <BASE>/satellite/<MAC>/cmd e roteia via LoRa.
    {
        const char* sat = strstr(topic, "/satellite/");
        if (sat) {
            const char* mac_start = sat + strlen("/satellite/");
            const char* mac_end = strchr(mac_start, '/');
            if (mac_end && strcmp(mac_end, "/cmd") == 0) {
                char mac_alvo[32] = {0};
                size_t mlen = mac_end - mac_start;
                if (mlen > 0 && mlen < sizeof(mac_alvo)) {
                    memcpy(mac_alvo, mac_start, mlen);
                    mac_alvo[mlen] = 0;
                    Serial.printf("[MQTT-GW] Roteando cmd MQTT -> LoRa target=%s\\n", mac_alvo);
                    gateway_handle_satellite_mqtt(mac_alvo, buf);
                    return;
                }
            }
        }
    }
` : ''}
    Serial.printf("[MQTT] Recebido: %s -> %s\\n", topic, ${spec.lnx ? 'strstr(buf, "lnx chave") ? "(lnx chave ****)" : buf' : 'buf'});
${spec.bomba ? `    if (strstr(topic, "/cmd/rfid_sync") != nullptr) {   // posto: lista de autorizados (retida)
        extern void bomba_set_lista(const char*);
        bomba_set_lista(buf);
        return;
    }
    if (strstr(topic, "/auth/resp") != nullptr) {       // posto: resposta do NexON a auth/req
        extern void bomba_auth_resp(const char*);
        bomba_auth_resp(buf);
        return;
    }
` : ''}    if (strstr(topic, "/cmd/wifi") != nullptr) {   // config multi-WiFi em runtime (add/remove/list)
        _wifi_handle_cmd(buf);
        return;
    }
    if (_cmdCallback) _cmdCallback(buf);
}

// =====================================================================
// AUTO-RECUPERACAO — watchdog de conectividade (caso NS Aparecida, 01/08->16/09:
// TON 47 dias sem broker com o WiFi "conectado" e a rede da fazenda funcionando;
// so' voltou tirando da tomada). Nada aqui depende de ter mais de uma rede WiFi.
//   1) MQTT fora ha NETWD_REASSOC_MS com WiFi associado  -> desassocia e reassocia
//      (se houver mais de uma rede cadastrada, passa pra proxima)
//   2) MQTT fora ha 10 / 30 / 60 min (recuo por reinicio seguido) -> ESP.restart()
//      Se o proprio broker estiver fora, a TON reinicia no maximo 1x/hora (dados no SD).
// O relogio e' preservado no reinicio (RTC noinit) — sem internet ainda carimba certo.
// Reinicio so' e' executado se for seguro (sem OTA em curso; posto ocioso/bloqueado).
// =====================================================================
#define NETWD_REASSOC_MS   180000UL
#define NETWD_STABLE_MS    300000UL   // conectado ha 5 min => zera o recuo
static const unsigned long NETWD_RESTART_MS[3] = { 600000UL, 1800000UL, 3600000UL };
#define NETWD_MAGIC        0x544F4E57UL
RTC_NOINIT_ATTR static uint32_t _rtcMagic;
RTC_NOINIT_ATTR static uint32_t _rtcRestarts;
RTC_NOINIT_ATTR static uint32_t _rtcEpoch;
RTC_NOINIT_ATTR static char     _rtcCause[24];
static char _bootCause[24] = "";
static unsigned long _lastMqttOkMs = 0, _mqttConnSince = 0, _lastReassocMs = 0, _lastRestartTry = 0;
static unsigned long _restartAt = 0;
static unsigned long _lastEthReset = 0;
static char _restartReason[24] = "";

bool mqtt_restart_permitido() {
    if (ota_in_progress()) return false;
${spec.bomba ? `    { extern bool bomba_ota_permitida(); if (!bomba_ota_permitida()) return false; }\n` : ''}${spec.pivo && spec.has_relays ? `    { extern bool pivo_ocioso(); if (!pivo_ocioso()) return false; }   // pivo irrigando: segue sem internet, nao reinicia\n` : ''}    return true;
}

const char* mqtt_restart_cause() { return _bootCause; }
unsigned long mqtt_conn_age_ms() { return (_mqtt.connected() && _mqttConnSince) ? millis() - _mqttConnSince : 0xFFFFFFFFUL; }

static bool _doRestart(const char* reason) {
    if (!mqtt_restart_permitido()) {
        Serial.printf("[SYS] reinicio (%s) adiado: TON ocupada (OTA/abastecimento)\\n", reason);
        return false;
    }
    time_t nowE = time(nullptr);
    // D0 gestor unico: no maximo 4 reinicios automaticos em 6 h (comando manual e o
    // watchdog de broker, que ja' tem recuo de ate' 1/h, ficam fora do teto).
    bool automatico = strcmp(reason, "comando") != 0 && strcmp(reason, "sem_broker") != 0;
    if (automatico && nowE > 1700000000) {
        // Historico no NVS (nao na RTC): sobrevive a queda de energia real / brownout.
        uint32_t ts[4] = {0, 0, 0, 0};
        Preferences pr;
        if (pr.begin("sysrst", true)) { if (pr.getBytesLength("ts") == sizeof(ts)) pr.getBytes("ts", ts, sizeof(ts)); pr.end(); }
        int recentes = 0;
        for (int i = 0; i < 4; i++) if (ts[i] && (uint32_t)nowE - ts[i] < 21600UL) recentes++;
        if (recentes >= 4) {
            Serial.printf("[SYS] reinicio (%s) NEGADO: teto de 4 reinicios automaticos em 6 h\\n", reason);
            bb_log("reinicio %s negado: teto 4/6h", reason);
            return false;
        }
        for (int i = 3; i > 0; i--) ts[i] = ts[i - 1];
        ts[0] = (uint32_t)nowE;
        if (pr.begin("sysrst", false)) { pr.putBytes("ts", ts, sizeof(ts)); pr.end(); }
    }
    strncpy(_rtcCause, reason, sizeof(_rtcCause) - 1); _rtcCause[sizeof(_rtcCause) - 1] = 0;
    _rtcEpoch = (nowE > 1700000000) ? (uint32_t)nowE : 0;
    _rtcMagic = NETWD_MAGIC;
    Serial.printf("[SYS] REINICIANDO a TON (motivo: %s, reinicios seguidos: %lu)\\n", reason, (unsigned long)_rtcRestarts);
    bb_log("reinicio: %s", reason);
    bb_flush();
    sd_buffer_flush();
    if (_mqtt.connected()) { _mqtt.disconnect(); }
    delay(200);
    // Reinicio DIRETO: o ESP.restart() travou na bancada (24/09) desligando o WiFi enquanto o
    // radio procurava a rede sumida -> so' o watchdog tirou (60 s). Tudo que importa ja' foi
    // gravado acima (caixa-preta, ponteiro do SD, teto no NVS); a RTC sobrevive.
    bb_marcar_reinicio(reason);   // motivo do reinicio vai no heartbeat/diagnostico depois do boot
    esp_reset_reason_set_hint(ESP_RST_SW);
    esp_restart_noos_dig();
    return true;
}

void mqtt_request_restart(const char* reason, unsigned long delay_ms) {
    strncpy(_restartReason, reason ? reason : "comando", sizeof(_restartReason) - 1);
    _restartReason[sizeof(_restartReason) - 1] = 0;
    _restartAt = millis() + (delay_ms ? delay_ms : 1);
}

static void _netwdInit() {
    if (_rtcMagic != NETWD_MAGIC || esp_reset_reason() == ESP_RST_POWERON || esp_reset_reason() == ESP_RST_BROWNOUT) {
        _rtcMagic = NETWD_MAGIC; _rtcRestarts = 0; _rtcEpoch = 0; _rtcCause[0] = 0;
    }
    _rtcCause[sizeof(_rtcCause) - 1] = 0;
    strncpy(_bootCause, _rtcCause, sizeof(_bootCause) - 1);
    _rtcCause[0] = 0;
    // Relogio: reinicio por software nao zera o RTC do ESP32, mas a hora do sistema sim.
    // Restaura a ultima hora conhecida (+3 s do boot) ate o NTP corrigir.
    if (_bootCause[0] && _rtcEpoch > 1700000000UL && time(nullptr) < 1700000000) {
        struct timeval tv; tv.tv_sec = (time_t)_rtcEpoch + 3; tv.tv_usec = 0;
        settimeofday(&tv, nullptr);
        Serial.printf("[SYS] hora restaurada apos reinicio (%s): epoch=%lu\\n", _bootCause, (unsigned long)tv.tv_sec);
    }
    _rtcEpoch = 0;
    if (_bootCause[0]) Serial.printf("[SYS] boot apos reinicio pedido pelo firmware: %s (seguidos: %lu)\\n", _bootCause, (unsigned long)_rtcRestarts);
    _lastMqttOkMs = millis();
}

static void _netWatchdog() {
    unsigned long now = millis();
    if (_restartAt && (long)(now - _restartAt) >= 0) {
        if (_doRestart(_restartReason)) return;
        _restartAt = now + 30000UL;   // ocupada: tenta de novo em 30 s
    }
    if (_mqtt.connected()) {
        _lastMqttOkMs = now;
        if (_rtcRestarts && _mqttConnSince && now - _mqttConnSince > NETWD_STABLE_MS) {
            Serial.println("[SYS] conexao estavel: recuo do watchdog zerado");
            _rtcRestarts = 0;
        }
        return;
    }
    unsigned long off = now - _lastMqttOkMs;
    // 1) WiFi "conectado" mas sem broker: forca nova associacao (mesma rede se so' houver uma)
    if (off > NETWD_REASSOC_MS && now - _lastReassocMs > NETWD_REASSOC_MS
        && _wifiStarted && _activeIf != NET_ETH && WiFi.status() == WL_CONNECTED && _wifiCount > 0) {
        _lastReassocMs = now;
        if (_wifiCount > 1) _wifiIdx = (_wifiIdx + 1) % _wifiCount;
        bb_log("sem broker %lus: reassocia wifi", (unsigned long)(off / 1000));
        Serial.printf("[SYS] sem broker ha %lus com WiFi associado -> reassociando em '%s'\\n",
                      (unsigned long)(off / 1000), _wifiSsid[_wifiIdx]);
        WiFi.disconnect();
        WiFi.begin(_wifiSsid[_wifiIdx], _wifiPass[_wifiIdx]);
        _wifiTryStart = now;
    }
    // 1b) Ethernet ativa, cabo com link e sem broker ha 5 min: reset FISICO do W5500 (IO14).
    //     Criterio ativo (broker nao responde), nao "sem trafego": o keepalive MQTT e' obrigatorio.
    if (_activeIf == NET_ETH && eth_link_up() && off > 300000UL && now - _lastEthReset > 300000UL) {
        _lastEthReset = now;
        if (_mqtt.connected()) _mqtt.disconnect();
        bb_log("eth sem broker 5 min: reset W5500");
        eth_hw_reset();
    }
    // D2) Memoria livre abaixo de 40 kB por 60 s seguidos -> reinicio (sujeito ao teto global)
    {
        static unsigned long _lowHeapSince = 0;
        if (ESP.getFreeHeap() < 40000UL) {
            if (!_lowHeapSince) _lowHeapSince = now;
            if (now - _lowHeapSince > 60000UL && now - _lastRestartTry > 60000UL) {
                _lastRestartTry = now;
                bb_log("memoria baixa %lu bytes", (unsigned long)ESP.getFreeHeap());
                _doRestart("memoria_baixa");
            }
        } else _lowHeapSince = 0;
    }
    // 2) Reinicio com recuo (10 / 30 / 60 min)
    uint32_t k = _rtcRestarts < 2 ? _rtcRestarts : 2;
    if (off > NETWD_RESTART_MS[k] && now - _lastRestartTry > 60000UL) {
        _lastRestartTry = now;
        if (_rtcRestarts < 1000) _rtcRestarts++;
        if (!_doRestart("sem_broker")) { if (_rtcRestarts) _rtcRestarts--; }
    }
}

void mqtt_init(mqtt_cmd_callback_t callback) {
    _cmdCallback = callback;

    // 1) Captura o MAC ANTES de mexer com radios — WiFi.macAddress() le do efuse
    //    e funciona independente do WIFI_MODE. Garantia de identidade estavel.
    uint8_t _mac_for_id[6];
    WiFi.macAddress(_mac_for_id);

    // 2) Ethernet (W5500) — tenta primeiro. Se cabo plugado com IP, ETH vence
    //    e o radio WiFi sequer e' ligado (evita logs spurious de AUTH_EXPIRE).
    eth_hw_init();
    bool ethReady = eth_check_dhcp();   // tenta DHCP se link UP

    // 3) WiFi — so' liga se Eth nao estiver disponivel. Se Eth cair depois,
    //    _evalNetwork() religa o WiFi como fallback (e desliga quando Eth volta).
    if (ethReady) {
        Serial.println("[NET] Ethernet OK no boot — WiFi ficara OFF (auto fallback se Eth cair)");
        WiFi.mode(WIFI_OFF);
        _wifiStarted = false;
        _setActiveIf(NET_ETH);
        _start_ntp();        // seta o TZ (-3h); o SNTP/lwIP NAO sai pela pilha do W5500
        _ntp_eth_sync();     // sincroniza JA pela pilha do W5500 (NTP via EthernetUDP)
    } else {
        _start_wifi();
        Serial.printf("[WIFI] Conectando a '%s'...\\n", WIFI_SSID);
        unsigned long t = millis();
        while (WiFi.status() != WL_CONNECTED && millis() - t < WIFI_TIMEOUT_MS) {
            delay(500); Serial.print(".");
            esp_task_wdt_reset();
        }
        if (WiFi.status() == WL_CONNECTED) {
            Serial.printf("\\n[WIFI] IP: %s\\n", WiFi.localIP().toString().c_str());
            _setActiveIf(NET_WIFI);
            _start_ntp();
        } else {
            Serial.println("\\n[WIFI] FALHOU no boot - continuara tentando em background");
        }
    }

    // 4) MQTT_CLIENT_ID derivado do MAC — unico por hardware, evita colisao de IDs
    //    que estava causando 26k+ desconexoes/dia no broker (10 IPs em "TON1-TON1").
    snprintf(MQTT_CLIENT_ID, sizeof(MQTT_CLIENT_ID),
             "TON-%02X%02X%02X%02X%02X%02X",
             _mac_for_id[0], _mac_for_id[1], _mac_for_id[2],
             _mac_for_id[3], _mac_for_id[4], _mac_for_id[5]);
    Serial.printf("[MQTT] client_id (do MAC): %s\\n", MQTT_CLIENT_ID);

    // MQTT (PubSubClient — transport ja foi setado por _setActiveIf)
${this._mqttTls(spec) ? `    // MQTT_TLS: CA fixada e tempos curtos (o padrao do handshake, 120 s, passa do watchdog)
    _wifiTls.setCACert(MQTT_CA_PEM);
    _wifiTls.setTimeout(8);              // s (core 2.x): conexao TCP
    _wifiTls.setHandshakeTimeout(10);    // s
    _mqttTransporte(_activeIf);          // cliente e porta pela interface ativa
` : `    _mqtt.setServer(MQTT_SERVER, MQTT_PORT);
`}    bool bufok = _mqtt.setBufferSize(MQTT_BUFFER_SIZE);
    Serial.printf("[MQTT] Buffer %d bytes: %s\\n", MQTT_BUFFER_SIZE, bufok ? "OK" : "FAIL (heap?)");
    _mqtt.setCallback(_onMessage);
    // Default PubSubClient: keepalive 15s, socket timeout 15s — apertado demais.
    // Um sample Modbus com 1-2 timeouts pode passar de 15s (lib ModbusMaster
    // timeout = 2s/transacao, nao configuravel). 60s/30s da' folga real.
    _mqtt.setKeepAlive(60);
    _mqtt.setSocketTimeout(8);   // B1 anti-travamento: broker que aceita TCP e nao responde prendia o laco 30 s
    _netwdInit();
}

void mqtt_loop() {
    _netWatchdog();   // auto-recuperacao (reassocia / reinicia com recuo)
    sd_buffer_tick(); // fila do SD: contagem inicial fatiada + remontagem do cartao com falha
    // Mantem stack do W5500 atualizada (DHCP renew, etc.)
    eth_maintain();

    // Re-avalia interface ativa periodicamente — detecta cabo plugado/perdido a quente.
    if (millis() - _lastNetEval > NET_EVAL_INTERVAL_MS) {
        _lastNetEval = millis();
        _evalNetwork();
    }

    // Detecta queda de WiFi para o contador (so' conta se o radio estiver ligado)
    static bool _wifiWasConn = false;
    bool wifiNow = (_wifiStarted && WiFi.status() == WL_CONNECTED);
    if (_wifiWasConn && !wifiNow) {
        diag_wifi_disconnects++;
        Serial.printf("[ALERTA] WiFi desconectou (#%lu)\\n", (unsigned long)diag_wifi_disconnects);
        bb_log("wifi caiu #%lu", (unsigned long)diag_wifi_disconnects);
    }
    _wifiWasConn = wifiNow;

    // Tem alguma rede usavel? (Ethernet com IP OU WiFi conectado)
    bool ethOk = eth_has_ip();
    bool netUp = ethOk || wifiNow;

    if (!netUp) {
        // Sem nenhuma rede. Garante que o WiFi esta ligado pra tentar fallback
        // (se ETH cair, ainda nao foi processado por _evalNetwork ainda).
        if (!_wifiStarted) _start_wifi();
        // Tenta reconectar WiFi em background (rate-limited).
        if (millis() - _lastWifiReconnect > WIFI_RECONNECT_MS) {
            _lastWifiReconnect = millis();
            Serial.println("[WIFI] Desconectado — reconectando em background...");
            WiFi.reconnect();
        }
        if (_wasConnected) {
            Serial.println("[MQTT] DESCONECTADO - mensagens irao para o SD (com timestamp)");
            bb_log("mqtt caiu (sem rede)");
            _wasConnected = false;
            diag_mqtt_disconnects++;
        }
        return;
    }

    // Se eh a primeira vez que temos rede, decide a interface inicial.
    if (_activeIf == NET_NONE) {
        _setActiveIf(ethOk ? NET_ETH : NET_WIFI);
    }

    // WiFi/Eth OK — rekick NTP ate sincronizar. Usa variavel separada
    // (_lastNtpKick) pra nao competir com o rate-limit do WiFi.reconnect().
    // Intervalo agressivo (5s) nos primeiros 5min depois do boot — periodo
    // critico onde o TON precisa carimbar timestamps validos. Depois espaca
    // pra 30s pra reduzir trafego.
    if (!_timeSynced) {
        time_t now = time(nullptr);
        if (now < 1700000000) {
            static unsigned long _lastNtpKick = 0;
            unsigned long retryInterval = (millis() < 300000UL) ? 5000UL : 30000UL;
            if (millis() - _lastNtpKick > retryInterval) {
                _lastNtpKick = millis();
                // Ethernet (W5500) tem pilha TCP/IP propria -> SNTP/lwIP nao roteia
                // por ela. Usa o NTP via EthernetUDP. WiFi usa o SNTP (lwIP) normal.
                if (_activeIf == NET_ETH) _ntp_eth_sync();
                else _start_ntp();
                Serial.printf("[NTP] retry (uptime=%lus, epoch=%lu)\\n",
                              (unsigned long)(millis()/1000), (unsigned long)now);
            }
        } else {
            _timeSynced = true;
            Serial.printf("[NTP] sincronizado! epoch=%lu\\n", (unsigned long)now);
        }
    }

${this._mqttTls(spec) ? `    // MQTT_TLS: no plano pela rede de seguranca ha MQTT_TLS_RETRY_MS -> tenta o TLS de novo (uma vez).
    if (!_tlsOn && millis() - _tlsOffAt > MQTT_TLS_RETRY_MS) {
        _tlsOn = true;
        _tlsFails = MQTT_TLS_MAX_FAILS - 1;   // falhou de novo: volta direto para o plano
        Serial.println("[MQTT] tentando o TLS de novo");
        if (_activeIf != NET_ETH) {
            if (_mqtt.connected()) _mqtt.disconnect();
            _wasConnected = false;   // troca planejada, nao conta como queda
            _mqttTransporte(_activeIf);
            _lastReconnect = 0;
        }
    }

` : ''}    if (_mqtt.connected()) {
        _mqtt.loop();
        // Drena retroativo aos poucos: no maximo SD_DRAIN_BATCH msgs por SD_DRAIN_INTERVAL_MS.
        // Isto garante que tempo real + retroativo nao sobrecarregue o broker.
        if (millis() - _lastDrain > SD_DRAIN_INTERVAL_MS) {
            _lastDrain = millis();
            int pending = sd_buffer_pending();
            if (pending > 0) {
                Serial.printf("[MQTT] Drenando retroativo (%d pendentes, batch %d)...\\n",
                              pending, SD_DRAIN_BATCH);
                sd_buffer_drain(mqtt_publish_raw, SD_DRAIN_BATCH);
            }
        }
        return;
    }

    // MQTT desconectado (mas WiFi OK) — tentar reconectar
    if (_wasConnected) {
        Serial.println("[MQTT] DESCONECTADO - mensagens irao para o SD (com timestamp)");
        bb_log("mqtt caiu (rede ok) rc=%d", _mqtt.state());
        _wasConnected = false;
        diag_mqtt_disconnects++;
    }
    if (millis() - _lastReconnect < _reconnDelay) return;
    _lastReconnect = millis();

${this._mqttTls(spec) ? `    const bool _viaTls = _tlsAgora();
    if (_viaTls && ESP.getFreeHeap() < MQTT_TLS_MIN_HEAP) {   // sem heap para a sessao TLS: nem tenta
        char m[32]; snprintf(m, sizeof(m), "heap %u", (unsigned)ESP.getFreeHeap());
        _tlsFails = MQTT_TLS_MAX_FAILS - 1;
        _tlsFalhou(m);
        return;
    }
    Serial.printf("[MQTT] Conectando a %s:%d%s (%s)...\\n", MQTT_SERVER, _viaTls ? MQTT_PORT_TLS : MQTT_PORT, _viaTls ? " TLS" : "", MQTT_CLIENT_ID);
` : `    Serial.printf("[MQTT] Conectando a %s:%d (%s)...\\n", MQTT_SERVER, MQTT_PORT, MQTT_CLIENT_ID);
`}    // Last Will em TOPIC_BASE/status (QoS 1, retained) -> sinaliza offline se cair
    String willTopic = String(MQTT_TOPIC_BASE) + "/status";
    const char* willMsg = "{\\"online\\":false}";

    bool ok;
    // Usuario/senha proprios da TON (NEXON-208, a API grava no config.h ao compilar).
    // Broker recusou a senha (credencial ainda nao chegou nele)? Tenta anonimo na proxima,
    // enquanto o broker aceitar; recusou o anonimo, volta para a senha.
    static bool _mqttAnon = false;
    const bool _comSenha = strlen(MQTT_USER) > 0 && !_mqttAnon;
    if (_comSenha) {
        ok = _mqtt.connect(MQTT_CLIENT_ID, MQTT_USER, MQTT_PASS,
                           willTopic.c_str(), 1, true, willMsg);
    } else {
        ok = _mqtt.connect(MQTT_CLIENT_ID, nullptr, nullptr,
                           willTopic.c_str(), 1, true, willMsg);
    }
    if (strlen(MQTT_USER) > 0) {
        if (!ok && (_mqtt.state() == MQTT_CONNECT_BAD_CREDENTIALS || _mqtt.state() == MQTT_CONNECT_UNAUTHORIZED)) {
            _mqttAnon = !_mqttAnon;
            bb_log("mqtt recusou %s rc=%d", _comSenha ? "senha" : "anonimo", _mqtt.state());
        } else if (ok && !_comSenha) {
            _mqttAnon = false;  // entrou anonimo: na proxima reconexao tenta a senha primeiro
        }
    }

    if (!ok) {
        _reconnDelay = (_reconnDelay >= 30000UL) ? 60000UL : _reconnDelay * 2;
        Serial.printf("[MQTT] falha (rc=%d) - nova tentativa em %lus\\n", _mqtt.state(), (unsigned long)(_reconnDelay / 1000));
        { static unsigned long _lastFailLog = 0; if (!_lastFailLog || millis() - _lastFailLog > 600000UL) { _lastFailLog = millis(); bb_log("mqtt nao conecta rc=%d", _mqtt.state()); } }
    }
${this._mqttTls(spec) ? `    if (_viaTls) {
        if (ok || _mqtt.state() > 0) {
            _tlsFails = 0;   // o broker respondeu pelo TLS
            if (ok) Serial.println("[MQTT] TLS ok (CA verificada)");
        } else {
            char err[96] = "";
            _wifiTls.lastError(err, sizeof(err));
            char m[128]; snprintf(m, sizeof(m), "rc=%d %s", _mqtt.state(), err);
            _tlsFalhou(m);
        }
    }
` : ''}    if (ok) {
        _reconnDelay = MQTT_RECONNECT_MS;
        Serial.println("[MQTT] Conectado!");
        _mqttConnSince = millis();
        bb_log("mqtt ok via %s rssi=%d", _ifName(_activeIf), (int)WiFi.RSSI());
        _wasConnected = true;
        _mqtt.subscribe(MQTT_TOPIC_CMD);
        { String wt = String(MQTT_TOPIC_BASE) + "/cmd/wifi"; _mqtt.subscribe(wt.c_str()); Serial.printf("[MQTT] Inscrito em: %s\\n", wt.c_str()); }
${spec.bomba ? `        { String rfidTopic = String(MQTT_TOPIC_BASE) + "/cmd/rfid_sync"; _mqtt.subscribe(rfidTopic.c_str()); Serial.printf("[MQTT] Inscrito em: %s\\n", rfidTopic.c_str()); }
        { String authTopic = String(MQTT_TOPIC_BASE) + "/auth/resp"; _mqtt.subscribe(authTopic.c_str()); Serial.printf("[MQTT] Inscrito em: %s\\n", authTopic.c_str()); }
` : ''}        String otaCmdTopic = String(MQTT_TOPIC_BASE) + "/ota/cmd";
        _mqtt.subscribe(otaCmdTopic.c_str());
        Serial.printf("[MQTT] Inscrito em: %s\\n[MQTT] Inscrito em: %s\\n",
                      MQTT_TOPIC_CMD, otaCmdTopic.c_str());
${spec.lora_role === 'gateway' ? `
        // Gateway: tambem subscreve no namespace de satellites pra rotear
        // comandos vindos do backend via LoRa pros TON satelites.
        String satCmdTopic = String(MQTT_TOPIC_BASE) + "/satellite/+/cmd";
        _mqtt.subscribe(satCmdTopic.c_str());
        Serial.printf("[MQTT] Inscrito em (gateway): %s\\n", satCmdTopic.c_str());
` : ''}

        // Announce online + identidade (retained). Inclui MAC, IP da interface
        // ativa e qual interface (wifi/eth) — backend usa para auto-discovery.
        char hello[256];
        snprintf(hello, sizeof(hello),
                 "{\\"online\\":true,\\"version\\":\\"%s\\",\\"model\\":\\"%s\\",\\"mac\\":\\"%s\\",\\"ip\\":\\"%s\\",\\"iface\\":\\"%s\\",\\"reset\\":\\"%s\\",\\"restart_cause\\":\\"%s\\",\\"up\\":%lu,\\"boot\\":%lu}",
                 FIRMWARE_VERSION, DEVICE_MODEL,
                 WiFi.macAddress().c_str(),
                 _ifLocalIp().c_str(),
                 _ifName(_activeIf),
                 diag_reset_reason(), _bootCause, (unsigned long)(millis() / 1000UL), (unsigned long)bb_boot_count());   // up: segundos desde o boot (NexON so' registra reinicio se for boot recente)
        _mqtt.publish(willTopic.c_str(), hello, true);
        bb_publish(mqtt_publish_raw, MQTT_TOPIC_BASE, true);   // caixa-preta: eventos ainda nao enviados

        // Primeira leva ao reconectar — pequena, so pra confirmar fluxo.
        // O resto sera drenado pelo _lastDrain no mqtt_loop, aos poucos.
        int pending = sd_buffer_pending();
        if (pending > 0) {
            Serial.printf("[MQTT] Reconectado - %d mensagens no SD, iniciando drain gradual...\\n", pending);
            sd_buffer_drain(mqtt_publish_raw, SD_DRAIN_ON_RECONNECT);
            _lastDrain = millis();  // espera SD_DRAIN_INTERVAL_MS antes do proximo lote
        }
    }
}

// Publica direto, sem fallback de SD (usado pela drain para evitar loop)
bool mqtt_publish_raw(const char* topic, const char* payload) {
    if (!_mqtt.connected()) return false;
    bool ok = _mqtt.publish(topic, payload);
    if (ok) diag_mqtt_pub++;
    else    diag_publish_fails++;
    return ok;
}

bool mqtt_publish(const char* topic, const char* payload) {
    if (!_mqtt.connected()) {
        Serial.printf("[MQTT] PUB FAIL (desconectado): %s -> SD\\n", topic);
        diag_publish_fails++;
        _store_offline(topic, payload);
        return false;
    }
    size_t plen = strlen(payload);
    size_t tlen = strlen(topic);
    bool ok = _mqtt.publish(topic, payload);
    if (ok) {
        diag_mqtt_pub++;
        // Sinaliza execucao saudavel: apos N pubs OK pos-OTA,
        // confirma firmware como valido (cancela rollback do bootloader).
        ota_confirm_valid_if_needed();
    } else {
        diag_publish_fails++;
        Serial.printf("[MQTT] PUB FAIL: %s (payload=%u bytes, topic=%u bytes, state=%d) -> SD\\n",
                      topic, (unsigned)plen, (unsigned)tlen, _mqtt.state());
        _store_offline(topic, payload);
    }
    return ok;
}

bool mqtt_connected() { return _mqtt.connected(); }
`;
    }

    // ---- eth.h ----
    _genEthH() {
        return `#ifndef ETH_H
#define ETH_H
#include <Arduino.h>
#include <Ethernet.h>
#include <IPAddress.h>

bool eth_hw_init();           // Inicializa W5500 (so a parte fisica/SPI). Sem DHCP.
void eth_hw_reset();          // B4: pulso no pino RST (IO14) + reinit; o DHCP refaz sozinho
bool eth_link_up();           // Cabo plugado e link UP?
bool eth_has_ip();            // Temos IP atribuido (DHCP ou estatico)?
bool eth_check_dhcp();        // Tenta DHCP se link UP e ainda sem IP. true = temos IP no fim.
EthernetClient& eth_get_client();         // transport do MQTT (exclusivo)
EthernetClient& eth_get_modbus_client();  // Modbus TCP (socket proprio)
IPAddress       eth_local_ip();

// Compat antigos
bool eth_init();
bool eth_connected();
void eth_maintain();

#endif
`;
    }

    // ---- eth.cpp ----
    _genEthCpp() {
        return `#include "hal.h"
#include "config.h"
#include <SPI.h>
#include <Ethernet.h>
#include <WiFi.h>   // pra usarmos esp_efuse_mac_get_default

static byte _mac[6];
static bool _hwReady = false;
static bool _hasIp   = false;
static EthernetClient _ethClient;        // MQTT
static EthernetClient _ethModbusClient;  // Modbus TCP (NEXON-223)

// Deriva MAC unico da TON a partir do eFuse (MAC WiFi base + 1).
// Evita colisao quando mais de uma TON estao na mesma rede.
static void _deriveMac() {
    uint8_t base[6];
    WiFi.macAddress(base);
    memcpy(_mac, base, 6);
    _mac[0] |= 0x02;  // localmente administrado, evita colisao com OUIs reais
    _mac[5] = (uint8_t)((base[5] + 1) & 0xFF);
}

// Le diretamente o Version Register do W5500 (endereco 0x0039 do bloco Common Register).
// W5500 sempre retorna 0x04 nesse registro. Mesmo metodo do TON-TESTE/main.cpp.
// SPI a 1 MHz (mais confiavel pra diagnostico do que os 14 MHz default).
static uint8_t _w5500_read_version() {
    digitalWrite(W5500_CS, LOW);
    SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
    SPI.transfer(0x00);   // address high byte
    SPI.transfer(0x39);   // address low byte (Version Register)
    SPI.transfer(0x01);   // control: Common Register, Read mode
    uint8_t ver = SPI.transfer(0x00);
    SPI.endTransaction();
    digitalWrite(W5500_CS, HIGH);
    return ver;
}

bool eth_hw_init() {
    if (_hwReady) return true;
    _deriveMac();

    Serial.printf("[ETH] Iniciando W5500 — pinos: CS=%d RST=%d MOSI=%d MISO=%d SCLK=%d\\n",
                  W5500_CS, W5500_RST, SPI2_MOSI_PIN, SPI2_MISO_PIN, SPI2_SCLK_PIN);

    // Mesma sequencia de reset do TON-TESTE (validada em hardware)
    pinMode(W5500_CS, OUTPUT);
    digitalWrite(W5500_CS, HIGH);
    pinMode(W5500_RST, OUTPUT);
    digitalWrite(W5500_RST, LOW); delay(50);
    digitalWrite(W5500_RST, HIGH); delay(500);    // PHY ready (datasheet: >=150ms)

    SPI.begin(SPI2_SCLK_PIN, SPI2_MISO_PIN, SPI2_MOSI_PIN);

    // Le o Version Register direto via SPI — fonte de verdade:
    // 0x04 = W5500 OK | 0x00 ou 0xFF = chip nao responde
    uint8_t ver = _w5500_read_version();
    Serial.printf("[ETH] Version register (0x39): 0x%02X (esperado 0x04)\\n", ver);
    _hwReady = (ver == 0x04);

    if (_hwReady) {
        Ethernet.init(W5500_CS);
        Serial.printf("[ETH] OK — W5500 detectado, MAC %02X:%02X:%02X:%02X:%02X:%02X\\n",
                      _mac[0], _mac[1], _mac[2], _mac[3], _mac[4], _mac[5]);
    } else {
        // Diagnostico extra de MISO em high-Z
        pinMode(SPI2_MISO_PIN, INPUT_PULLUP);
        int misoUp = digitalRead(SPI2_MISO_PIN);
        pinMode(SPI2_MISO_PIN, INPUT_PULLDOWN);
        int misoDown = digitalRead(SPI2_MISO_PIN);
        Serial.printf("[ETH] MISO high-Z: pull-up=%d pull-down=%d "
                      "(ambos seguem o pull = MISO flutuando, chip ausente/desligado)\\n",
                      misoUp, misoDown);
        Serial.println("[ETH] FALHA: W5500 nao respondeu. Cheque solda, 3V3, pinos SPI e RST.");
    }
    return _hwReady;
}

bool eth_link_up() {
    if (!_hwReady) return false;
    return Ethernet.linkStatus() == LinkON;
}

bool eth_has_ip() { return _hwReady && _hasIp; }

// Tenta DHCP se link UP e ainda nao temos IP. Retorna true se temos IP via DHCP.
// IMPORTANTE: NAO faz fallback automatico para IP estatico — se DHCP falhar, retorna false
// e a logica de switching mantem WiFi (rede provavelmente nao serve a TON).
// Para usar IP estatico explicitamente, ative ETH_USE_STATIC_FALLBACK no config.h.
bool eth_check_dhcp() {
    if (!_hwReady) return false;
    if (!eth_link_up()) {
        if (_hasIp) {
            Serial.println("[ETH] Link DOWN — perdemos IP");
            _hasIp = false;
        }
        return false;
    }
    if (_hasIp) return true;

    // B3: link sem servidor DHCP (switch sem roteador) -> apos 3 falhas, tenta so' a cada 2 min
    static uint8_t _dhcpFails = 0; static unsigned long _dhcpLast = 0;
    if (_dhcpFails >= 3 && millis() - _dhcpLast < 120000UL) return false;
    _dhcpLast = millis();
    Serial.printf("[ETH] Link UP, tentando DHCP (timeout %lums)...\\n",
                  (unsigned long)ETH_DHCP_TIMEOUT_MS);
    if (Ethernet.begin(_mac, ETH_DHCP_TIMEOUT_MS, 2000) != 0) {
        _dhcpFails = 0;
        _hasIp = true;
        Serial.printf("[ETH] DHCP OK -> %s | gw=%s | dns=%s\\n",
                      Ethernet.localIP().toString().c_str(),
                      Ethernet.gatewayIP().toString().c_str(),
                      Ethernet.dnsServerIP().toString().c_str());
        return true;
    }

    if (_dhcpFails < 255) _dhcpFails++;
#ifdef ETH_USE_STATIC_FALLBACK
    // Fallback IP estatico — so se explicitamente habilitado no config.
    // Cuidado: se a rede nao for ETH_STATIC_IP/SUBNET, o broker fica inalcancavel.
    IPAddress ip, gw, sn, dns;
    ip.fromString(ETH_STATIC_IP); gw.fromString(ETH_GATEWAY);
    sn.fromString(ETH_SUBNET); dns.fromString(ETH_DNS);
    Ethernet.begin(_mac, ip, dns, gw, sn);
    _hasIp = (Ethernet.localIP() != IPAddress(0, 0, 0, 0));
    if (_hasIp) {
        Serial.printf("[ETH] DHCP falhou, IP estatico %s\\n", Ethernet.localIP().toString().c_str());
    } else {
        Serial.println("[ETH] Sem IP (DHCP falhou e estatico tambem)");
    }
    return _hasIp;
#else
    Serial.println("[ETH] DHCP falhou — sem IP. Mantendo WiFi.");
    _hasIp = false;
    return false;
#endif
}

EthernetClient& eth_get_client() { return _ethClient; }
EthernetClient& eth_get_modbus_client() { return _ethModbusClient; }

IPAddress eth_local_ip() { return Ethernet.localIP(); }

// === Compat: mantidas para nao quebrar quem ja chamava ===
bool eth_init()       { return eth_hw_init() && eth_check_dhcp(); }
bool eth_connected()  { return eth_has_ip(); }
void eth_maintain()   { if (_hwReady) Ethernet.maintain(); }
void eth_hw_reset() {
    Serial.println("[ETH] RESET do W5500 pelo pino (Ethernet com link e sem broker)");
    _hwReady = false; _hasIp = false;
    eth_hw_init();
}
`;
    }

    // ---- lora.h ----
    _genLoraH() {
        return `#ifndef LORA_H
#define LORA_H
#include <Arduino.h>

void lora_init();
void lora_send(const char* msg);
bool lora_available();
String lora_read();
bool lora_ready();

#endif
`;
    }

    // ---- lora.cpp ----
    _genLoraCpp(spec) {
        return `#include "lora.h"
#include "hal.h"
#include "config.h"
#include <esp_task_wdt.h>

#define LORA_SERIAL Serial2

void lora_init() {
    pinMode(LORA_AUX, INPUT);
    LORA_SERIAL.begin(LORA_BAUD, LORA_CONFIG, UART2_TX, UART2_RX);
    unsigned long t = millis();
    while (!digitalRead(LORA_AUX) && millis() - t < 2000) { delay(10); esp_task_wdt_reset(); }
    Serial.printf("[LORA] E220 AUX=%s\\n", digitalRead(LORA_AUX) ? "OK" : "FALHA");
}

void lora_send(const char* msg) {${spec.lnx === 'sl' ? `
    (void)msg;   // SL do protocolo binario: o JSON antigo nao vai ao ar (src/lnx.cpp fala pelo radio)
}
` : `
    unsigned long t = millis();
    while (!digitalRead(LORA_AUX) && millis() - t < 1000) { delay(1); esp_task_wdt_reset(); }
    LORA_SERIAL.println(msg);
    LORA_SERIAL.flush();
}
`}
bool lora_available() { return LORA_SERIAL.available() > 0; }
String lora_read() {
    if (!LORA_SERIAL.available()) return "";
    LORA_SERIAL.setTimeout(100);
    String msg = LORA_SERIAL.readStringUntil('\\n');
    msg.trim();
    return msg;
}
bool lora_ready() { return digitalRead(LORA_AUX) == HIGH; }
`;
    }

    // ============================================================
    // LoRa router: dispatcher consciente do papel na topologia.
    // - gateway (TON2 com WiFi+LoRa): roteia MQTT<->LoRa
    // - satellite (TON sem WiFi, só LoRa+RS485): só recebe cmd LoRa
    //   destinado ao próprio MAC, executa e publica ack via LoRa
    // - default (modo tx simples): mantém comportamento legado
    // ============================================================
    _genLoraRouter(spec) {
        const role = spec.lora_role || 'tx';
        // MESTRE-PUXA: o gateway orquestra (polling round-robin) por padrao. NAO exige
        // alvos no diagrama: a lista de alvos e' DINAMICA — o gateway DESCOBRE os
        // satelites polláveis pelos heartbeats ("poll":1) e passa a pollá-los (como o
        // push antigo aprendia o MAC do 'from' em runtime). Os alvos do diagrama (se
        // houver) so' semeiam a lista. O fallback autonomo (_loraAutonomousPush) desliga
        // o orquestrador e volta o satellite a empurrar sozinho (comportamento antigo).
        const pollTargets = (spec.poll_targets || []);
        const gwOrchestrate = role === 'gateway' && !this._loraAutonomousPush();

        // Detecta dispositivos M160 (mesmo field-set binario) entre os RS485 do
        // satellite e gera o mapeamento subtopic-real -> type_code. Isso conserta
        // o bug critico: o subtopic emitido pelo device reader e' `${name}_${addr}/data`
        // (default "Power Meter_1/data" COM ESPACO), nunca o literal hardcoded
        // "Power_Meter_1/data". Agora casamos pelo subtopic REAL de cada device.
        const cEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        const isM160 = (d) => {
            const cid = (d.catalog_id || '').toLowerCase();
            const nm = (d.name || '').toLowerCase();
            return cid.includes('m160') || cid.includes('ims') || nm.includes('m160')
                || d.type === 'power_meter';
        };
        const m160Devices = (spec.rs485_devices || []).filter(isM160);
        const m160SubtopicCases = [
            ...m160Devices.map((d) => {
                const sub = `${d.name || 'dev'}_${d.modbus_address || 1}/data`;
                return `    if (strcmp(subtopic, "${cEsc(sub)}") == 0) return LORA_TYPE_M160;`;
            }),
            // Medidor SSU no satelite: o bucket sai em JSON plano (SSU_LORA_BIN) e vira LORA_TYPE_SSU
            ...(spec.ssu ? [`    if (strcmp(subtopic, "${cEsc(spec.ssu.subtopic)}") == 0) return LORA_TYPE_SSU;`] : []),
        ].join('\n') || '    (void)subtopic;';

        // ----- Helpers comuns: parser de MAC e normalização -----
        let cpp = `
// ===== LoRa Router (role: ${role}) =====
// Protocolo em envelope JSON (modo transparente do E220):
//   cmd:        {"to":"AA:BB:..","from":"<orig>","cmd_id":"...","cmd":"r1 on"}
//   ack:        {"to":"<orig>","from":"<me>","cmd_id":"...","status":"ok","msg":"..."}
//   data:       {"to":"<gw>","from":"<me>","type":"data","subtopic":"X/data","payload":{...}}
//   status:     {"to":"<gw>","from":"<me>","type":"status","online":true,"version":"..."}
//
// Garantias de entrega:
//   - Gateway: pending queue + retry com timeout 2s, ate 3 tentativas. Se nao
//     receber ACK no ultimo retry, publica ack erro "lora_no_ack" no MQTT.
//   - Ambos: CSMA simples (aguarda AUX=HIGH) + jitter random antes de TX pra
//     reduzir colisao quando varios dispositivos transmitem perto no tempo.
//   - MTU E220: 200 bytes max em modo transparente. _lora_safe_send descarta
//     payload acima e loga erro (caller deve dividir ou comprimir).

#define LORA_MAX_PAYLOAD 200

// Compara MACs ignorando case e separadores ':' / '-'.
static bool _lora_mac_eq(const char* a, const char* b) {
    if (!a || !b) return false;
    auto norm = [](char c) -> char {
        if (c == ':' || c == '-') return 0;
        if (c >= 'a' && c <= 'z') return c - 32;
        return c;
    };
    while (*a || *b) {
        while (*a && norm(*a) == 0) a++;
        while (*b && norm(*b) == 0) b++;
        if (norm(*a) != norm(*b)) return false;
        if (!*a || !*b) return (*a == *b);
        a++; b++;
    }
    return true;
}

// ============================================================
// REPASSE MULTI-HOP (defined-path) — tabela de rotas + next_hop.
// ----------------------------------------------------------------
// O 'to' do envelope e' o destino FINAL. Esta tabela (gerada do grafo LoRa
// pelo gerador, via BFS) diz qual o MAC do PROXIMO SALTO em direcao a cada
// destino alcancavel. 1-salto: nh == dst (vizinho direto). Multi-hop: nh e'
// um intermediario. Se o destino nao esta na tabela (ex: gateway que so'
// aprende MACs em runtime), _lora_next_hop devolve o proprio dst -> envia
// direto (compat: comportamento ponto-a-ponto antigo).
#define LORA_DEFAULT_TTL ${LORA_DEFAULT_TTL}

typedef struct { const char* dst; const char* nh; } LoraRoute;
static const LoraRoute _LORA_ROUTES[] = {
${(spec.lora_routes || []).map(r => `    { "${cEsc(r.dst)}", "${cEsc(r.nh)}" },`).join('\n')}
};
static const int _LORA_ROUTES_N = sizeof(_LORA_ROUTES) / sizeof(_LORA_ROUTES[0]);

// Retorna o MAC do proximo salto em direcao a 'dst'. Se 'dst' nao esta na
// tabela, devolve o proprio 'dst' (envio direto/compat ponto-a-ponto).
static const char* _lora_next_hop(const char* dst) {
    if (!dst || !dst[0]) return dst;
    for (int i = 0; i < _LORA_ROUTES_N; i++) {
        if (_lora_mac_eq(_LORA_ROUTES[i].dst, dst)) return _LORA_ROUTES[i].nh;
    }
    return dst;  // desconhecido -> tenta direto
}

// ---- ANTI-DUPLICACAO (25/11/2026) ----
// Pares de TONs ligadas DIRETO por LoRa no desenho ("GW" = o gateway). Uma TON que escuta um
// frame endereçado a outra so' o REPASSA se a origem e o destino NAO forem vizinhos: sendo
// vizinhos, o destino ja' recebeu o original e o repasse viraria copia. No fora do desenho
// (sem MAC) -> repassa como antes; a copia que sobrar o gateway descarta (hash, 10 s).
// Regra pro desenho: so' ligar por LoRa as TONs que realmente se alcancam no radio.
#define LORA_SOU_GW ${role === 'gateway' ? 1 : 0}
static const char* const _LORA_ADJ[][2] = {
${(spec.lora_adj || []).map(([a, b]) => `    { "${cEsc(a)}", "${cEsc(b)}" },`).join('\n')}
    { NULL, NULL }
};
static char _lora_gw_mac_c[20] = "${role !== 'gateway' && spec.lora_gw_mac ? cEsc(spec.lora_gw_mac) + '";   // mestre do desenho (reaprende em runtime)' : '";'}
static void _lora_set_gw(const char* mac) {
    if (mac && mac[0] && mac[0] != '*') snprintf(_lora_gw_mac_c, sizeof(_lora_gw_mac_c), "%s", mac);
}
static const char* _lora_canon(const char* mac) {
    if (!mac || !mac[0] || (mac[0] == '*' && !mac[1])) return "GW";   // "*" = o gateway (sat sem MAC dele)
#if LORA_SOU_GW
    { static String _me = WiFi.macAddress(); if (_lora_mac_eq(mac, _me.c_str())) return "GW"; }
#endif
    if (_lora_gw_mac_c[0] && _lora_mac_eq(mac, _lora_gw_mac_c)) return "GW";
    return mac;
}
static bool _lora_no_no_desenho(const char* c) {
    for (int i = 0; _LORA_ADJ[i][0]; i++)
        if (_lora_mac_eq(_LORA_ADJ[i][0], c) || _lora_mac_eq(_LORA_ADJ[i][1], c)) return true;
    return false;
}
static bool _lora_vizinhos(const char* a, const char* b) {
    const char* x = _lora_canon(a);
    const char* y = _lora_canon(b);
    if (!_lora_no_no_desenho(x) || !_lora_no_no_desenho(y)) return false;   // desconhecido -> repassa
    for (int i = 0; _LORA_ADJ[i][0]; i++) {
        if ((_lora_mac_eq(_LORA_ADJ[i][0], x) && _lora_mac_eq(_LORA_ADJ[i][1], y)) ||
            (_lora_mac_eq(_LORA_ADJ[i][0], y) && _lora_mac_eq(_LORA_ADJ[i][1], x))) return true;
    }
    return false;
}

// ----- Dedup por cmd_id (ring buffer) — compartilhado por todos os roles LoRa.
// Usado pra: (sat) nao reaplicar cmd reenviado; (todos) anti-loop no repasse
// multi-hop (nao repassar o mesmo cmd_id 2x). Retorna true se ja' visto.
#define LORA_DEDUP_SIZE 32
// [72] = from(17) + "|" + cmd_id(ate' 39, igual LoraPending.cmd_id) + "|" + type
// (ate' "pollresp") sem truncar.
static char _loraDedup[LORA_DEDUP_SIZE][72];
static int _loraDedupIdx = 0;
static bool _sat_seen_or_add(const char* cmd_id, const char* type, const char* from) {
    if (!cmd_id || !cmd_id[0]) return false;
    // Chave "from|cmd_id|type" (originador + id + direcao). Dois motivos:
    //  1) o MESMO cmd_id viaja como pergunta E resposta (POLL<->POLLRESP,
    //     cmd<->ack reusam o id) -> o 'type' separa ida da volta, senao a
    //     repetidora marcava a ida e descartava a volta como duplicada (offline
    //     indevido a 2+ saltos).
    //  2) o cmd_id de telemetria ("d<seq>") e' por-no (cada satelite tem seu
    //     contador) -> sem o 'from', dois irmaos atras da MESMA repetidora
    //     gerariam "d1|data" identico e a repetidora descartaria a telemetria de
    //     um deles. O 'from' (originador, ja' no envelope) torna a chave unica por
    //     no SEM inchar o id -> o id curto cabe no MTU 200 (ex.: status do pivo).
    char key[72];
    snprintf(key, sizeof(key), "%s|%s|%s",
             (from && from[0]) ? from : "?", cmd_id, (type && type[0]) ? type : "-");
    for (int i = 0; i < LORA_DEDUP_SIZE; i++) {
        if (_loraDedup[i][0] && strcmp(_loraDedup[i], key) == 0) return true;
    }
    strncpy(_loraDedup[_loraDedupIdx], key, sizeof(_loraDedup[0]) - 1);
    _loraDedup[_loraDedupIdx][sizeof(_loraDedup[0]) - 1] = 0;
    _loraDedupIdx = (_loraDedupIdx + 1) % LORA_DEDUP_SIZE;
    return false;
}

// CSMA simples: aguarda canal idle (AUX=HIGH) + jitter random pra evitar
// colisao quando varios devices transmitem perto no tempo. Retorna false
// (sem transmitir) se passou do MTU do E220 (200 bytes) — caller decide o que
// fazer (ex: gateway publica erro imediato em vez de esperar timeout).
static bool _lora_safe_send(const char* msg) {
    if (!msg) return false;
    size_t len = strlen(msg);
    if (len > LORA_MAX_PAYLOAD) {
        Serial.printf("[LORA] descartado: payload %u > MTU %d\\n", (unsigned)len, LORA_MAX_PAYLOAD);
        return false;
    }
    // Espera ate 2s o canal ficar idle.
    unsigned long t = millis();
    while (!digitalRead(LORA_AUX) && millis() - t < 2000) {
        delay(2);
        esp_task_wdt_reset();
    }
    // Jitter aleatorio 30-150ms reduz colisao entre transmissores proximos.
    delay(30 + (esp_random() % 120));
    lora_send(msg);
    return true;
}

// REPASSE (forward) — re-serializa o envelope JSON cru com ttl decrementado e
// re-transmite (CSMA via _lora_safe_send). 'to'/'from'/'cmd_id'/payload ficam
// INTACTOS; so' o ttl muda. Compartilhado por todos os roles LoRa.
static void _lora_forward(JsonDocument& env, int ttl) {
    env["ttl"] = ttl;
    char buf[LORA_MAX_PAYLOAD + 20];
    int n = serializeJson(env, buf, sizeof(buf));
    if (n <= 0 || n >= (int)sizeof(buf)) {
        Serial.printf("[LORA] forward: envelope %d bytes nao cabe — descartado\\n", n);
        return;
    }
    _lora_safe_send(buf);
}

// ============================================================
// SCHEMAS BINARIOS — compress\xe3o de telemetria pra caber no MTU do E220.
// Frame: "$B$" + Base64( header + subtopic + payload ), onde:
//   header   = [type_code(1), version(1), from_mac(6), subtopic_len(1)] = 9 bytes
//   subtopic = N bytes (o subtopic REAL do device, ex: "Power Meter_1/data")
//   payload  = bytes dos fields do field-set (big-endian, com escala)
// O subtopic VIAJA no frame — assim o gateway republica no topico exato que o
// satellite emitiu (conserta o bug de subtopic hardcoded). O type_code so'
// seleciona o LAYOUT de campos (compartilhado entre os firmwares).
// Tamanho M160: 9 + ~18 (subtopic) + 50 (payload) = 77B -> Base64 104B + 3 = 107B ✓
// ============================================================

#define LORA_SUBTOPIC_MAX 60

typedef enum { LFT_U8 = 1, LFT_U16, LFT_S16, LFT_U32, LFT_S32 } LoraFieldType;

typedef struct {
    const char* json_key;
    uint8_t type;       // LoraFieldType
    float scale;        // raw_binario = real * scale; real = raw / scale
} LoraField;

typedef struct {
    uint8_t type_code;          // identificador do layout de campos (0x10=M160)
    uint8_t version;            // pra migrar layouts no futuro sem quebrar
    const LoraField* fields;    // array null-terminated (key=NULL)
} LoraFieldSet;

// ---- M160 (Modbus RTU, multimedidor IMS) — keys batem com o payload REAL do
//      firmware do M160 (Va,Ia,FPa,Pt,phf,consumo_* — capitalizado, confirmado
//      no broker em campo). ----
static const LoraField LORA_FIELDS_M160_V1[] = {
    {"Va",          LFT_U16, 100.0f},   // 0.01 V
    {"Vb",          LFT_U16, 100.0f},
    {"Vc",          LFT_U16, 100.0f},
    {"Ia",          LFT_U16, 100.0f},   // 0.01 A
    {"Ib",          LFT_U16, 100.0f},
    {"Ic",          LFT_U16, 100.0f},
    {"FPa",         LFT_S16, 1000.0f},  // 0.001 FP
    {"FPb",         LFT_S16, 1000.0f},
    {"FPc",         LFT_S16, 1000.0f},
    {"Pt",          LFT_S32, 10.0f},    // 0.1 W
    {"Qt",          LFT_S32, 10.0f},    // 0.1 var
    {"St",          LFT_S32, 10.0f},    // 0.1 VA
    {"phf",         LFT_U32, 1000.0f},  // mWh
    {"consumo_phf", LFT_U32, 1000.0f},
    {"consumo_phr", LFT_U32, 1000.0f},
    {"consumo_qhf", LFT_U32, 1000.0f},
    {"consumo_qhr", LFT_U32, 1000.0f},
    {NULL, 0, 0}  // terminator
};

#define LORA_TYPE_M160 0x10

// ---- SSU (medidor da concessionaria, NBR 14522 na entrada SU+ da TON-V2) — bucket do
//      intervalo de demanda em JSON PLANO (SSU_LORA_BIN=1 no satelite). Mesmos nomes que o
//      A-966 usa dentro de "data"; o backend le no topo ou em data.{} (COALESCE). ----
static const LoraField LORA_FIELDS_SSU_V1[] = {
    {"NSU",     LFT_U32, 1.0f},
    {"cdo",     LFT_U8,  1.0f},         // minutos do intervalo (15)
    {"phf",     LFT_U32, 1.0f},         // pulsos crus por registrador
    {"phr",     LFT_U32, 1.0f},
    {"sts",     LFT_U8,  1.0f},
    {"qhfi",    LFT_U32, 1.0f},
    {"qhfc",    LFT_U32, 1.0f},
    {"qhri",    LFT_U32, 1.0f},
    {"qhrc",    LFT_U32, 1.0f},
    {"ke",      LFT_U32, 100000.0f},    // kWh/pulso, 5 casas (0.048 -> 4800)
    {"fmt",     LFT_U8,  1.0f},
    {"q",       LFT_U8,  1.0f},
    {"seg",     LFT_U16, 1.0f},
    {"posto",   LFT_U8,  1.0f},
    {"ssu_err", LFT_U32, 1.0f},
    {NULL, 0, 0}  // terminator
};

#define LORA_TYPE_SSU 0x11

// ---- SSU v2: v1 + fim (1 bloco do intervalo / 0 minuto do medidor) + pulsos do minuto
//      (m* = o "min":{} do formato MQTT). Satelite MESTRE-PUXA manda minutos e blocos na
//      resposta ao POLL. Gateway decodifica v1 (satelite antigo) e v2. Mudar aqui = mudar
//      no gerador V1 (gateway V1 com satelite V2). ----
static const LoraField LORA_FIELDS_SSU_V2[] = {
    {"NSU",     LFT_U32, 1.0f},
    {"cdo",     LFT_U8,  1.0f},
    {"phf",     LFT_U32, 1.0f},
    {"phr",     LFT_U32, 1.0f},
    {"sts",     LFT_U8,  1.0f},
    {"qhfi",    LFT_U32, 1.0f},
    {"qhfc",    LFT_U32, 1.0f},
    {"qhri",    LFT_U32, 1.0f},
    {"qhrc",    LFT_U32, 1.0f},
    {"ke",      LFT_U32, 100000.0f},
    {"fmt",     LFT_U8,  1.0f},
    {"q",       LFT_U8,  1.0f},
    {"seg",     LFT_U16, 1.0f},
    {"posto",   LFT_U8,  1.0f},
    {"ssu_err", LFT_U32, 1.0f},
    {"fim",     LFT_U8,  1.0f},
    {"mphf",    LFT_U32, 1.0f},
    {"mphr",    LFT_U32, 1.0f},
    {"mqhfi",   LFT_U32, 1.0f},
    {"mqhfc",   LFT_U32, 1.0f},
    {"mqhri",   LFT_U32, 1.0f},
    {"mqhrc",   LFT_U32, 1.0f},
    {NULL, 0, 0}  // terminator
};

// Tabela de field-sets FIXA e compartilhada (gateway e satellite tem a mesma).
// Indexada por type_code — define apenas o LAYOUT, nao o subtopic. Versoes do mesmo
// tipo em ordem crescente: o satelite codifica na ULTIMA (_lora_fieldset_atual).
static const LoraFieldSet LORA_FIELD_SETS[] = {
    {LORA_TYPE_M160, 1, LORA_FIELDS_M160_V1},
    {LORA_TYPE_SSU,  1, LORA_FIELDS_SSU_V1},
    {LORA_TYPE_SSU,  2, LORA_FIELDS_SSU_V2},
    {0, 0, NULL}  // terminator
};

static const LoraFieldSet* _lora_fieldset_for_type(uint8_t type_code, uint8_t version) {
    for (const LoraFieldSet* s = LORA_FIELD_SETS; s->fields; s++) {
        if (s->type_code == type_code && s->version == version) return s;
    }
    return NULL;
}

// Versao mais nova do tipo (a tabela lista as versoes em ordem crescente).
static const LoraFieldSet* _lora_fieldset_atual(uint8_t type_code) {
    const LoraFieldSet* atual = NULL;
    for (const LoraFieldSet* s = LORA_FIELD_SETS; s->fields; s++) {
        if (s->type_code == type_code) atual = s;
    }
    return atual;
}

// SATELLITE-SIDE: mapeia o subtopic REAL emitido pelo device reader
// (formato nome_endereco/data) -> type_code. Gerado a partir dos RS485 do
// diagrama desta TON, entao casa exatamente o que lora_publish_data recebe.
static uint8_t _lora_typecode_for_subtopic(const char* subtopic) {
    if (!subtopic) return 0;
${m160SubtopicCases}
    return 0;  // sem field-set conhecido -> caller usa JSON (e loga)
}

// MAC string ("AA:BB:CC:DD:EE:FF") <-> 6 bytes binarios
static void _lora_mac_str_to_bytes(const char* str, uint8_t bytes[6]) {
    memset(bytes, 0, 6);
    if (!str) return;
    int b = 0;
    const char* p = str;
    while (*p && b < 6) {
        while (*p && (*p == ':' || *p == '-' || *p == ' ')) p++;
        if (!*p || !*(p+1)) break;
        char h[3] = { *p, *(p+1), 0 };
        bytes[b++] = (uint8_t)strtoul(h, NULL, 16);
        p += 2;
    }
}
static void _lora_mac_bytes_to_str(const uint8_t bytes[6], char* out) {
    sprintf(out, "%02X:%02X:%02X:%02X:%02X:%02X",
            bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
}

// Pack JSON -> binario. Retorna bytes escritos ou -1 em overflow.
static int _lora_pack_fields(const LoraField* fields, JsonDocument& doc,
                              uint8_t* buf, int max_len) {
    int pos = 0;
    for (const LoraField* f = fields; f->json_key; f++) {
        if (pos + 4 > max_len) return -1;
        double val = doc[f->json_key] | 0.0;
        int64_t raw = (int64_t)(val * f->scale + (val >= 0 ? 0.5 : -0.5));  // round
        switch (f->type) {
            case LFT_U8:
                buf[pos++] = (uint8_t)(raw & 0xFF);
                break;
            case LFT_U16:
            case LFT_S16:
                buf[pos++] = (uint8_t)((raw >> 8) & 0xFF);
                buf[pos++] = (uint8_t)(raw & 0xFF);
                break;
            case LFT_U32:
            case LFT_S32:
                buf[pos++] = (uint8_t)((raw >> 24) & 0xFF);
                buf[pos++] = (uint8_t)((raw >> 16) & 0xFF);
                buf[pos++] = (uint8_t)((raw >> 8) & 0xFF);
                buf[pos++] = (uint8_t)(raw & 0xFF);
                break;
        }
    }
    return pos;
}

// Unpack binario -> JSON. Retorna bytes consumidos ou -1 em underflow.
static int _lora_unpack_fields(const LoraField* fields, const uint8_t* buf,
                                int len, JsonDocument& doc) {
    int pos = 0;
    for (const LoraField* f = fields; f->json_key; f++) {
        int64_t raw = 0;
        switch (f->type) {
            case LFT_U8:
                if (pos + 1 > len) return -1;
                raw = buf[pos++];
                break;
            case LFT_U16:
                if (pos + 2 > len) return -1;
                raw = ((uint16_t)buf[pos] << 8) | buf[pos+1]; pos += 2;
                break;
            case LFT_S16:
                if (pos + 2 > len) return -1;
                raw = (int16_t)(((uint16_t)buf[pos] << 8) | buf[pos+1]); pos += 2;
                break;
            case LFT_U32:
                if (pos + 4 > len) return -1;
                raw = ((uint32_t)buf[pos] << 24) | ((uint32_t)buf[pos+1] << 16)
                    | ((uint32_t)buf[pos+2] << 8) | buf[pos+3]; pos += 4;
                break;
            case LFT_S32:
                if (pos + 4 > len) return -1;
                raw = (int32_t)(((uint32_t)buf[pos] << 24) | ((uint32_t)buf[pos+1] << 16)
                              | ((uint32_t)buf[pos+2] << 8) | buf[pos+3]); pos += 4;
                break;
        }
        // Scale=1 mantem como inteiro; senao como double
        if (f->scale == 1.0f) {
            doc[f->json_key] = (long)raw;
        } else {
            doc[f->json_key] = (double)raw / f->scale;
        }
    }
    return pos;
}

// Base64 — usa mbedtls (ja disponivel no Arduino-ESP32 framework)
#include <mbedtls/base64.h>
static int _lora_b64_encode(const uint8_t* in, size_t in_len, char* out, size_t out_max) {
    size_t olen = 0;
    int rc = mbedtls_base64_encode((unsigned char*)out, out_max, &olen, in, in_len);
    if (rc != 0) return -1;
    out[olen] = 0;
    return (int)olen;
}
static int _lora_b64_decode(const char* in, size_t in_len, uint8_t* out, size_t out_max) {
    size_t olen = 0;
    int rc = mbedtls_base64_decode(out, out_max, &olen, (const unsigned char*)in, in_len);
    if (rc != 0) return -1;
    return (int)olen;
}

`;
        if (role === 'satellite') {
            cpp += `
// Satellite: recebe envelope LoRa, processa só se 'to' bater com meu MAC.
// Dedup (_sat_seen_or_add, ring compartilhado) evita reaplicar cmd quando
// gateway re-envia por timeout. Heartbeat a cada 30s pro gateway saber vivo.

#define LORA_SAT_HEARTBEAT_MS 30000UL
// 1 = gateway e' vizinho direto (1 salto); 0 = atras de repetidora (2+ saltos).
// Telemetria binaria ("$B$") so' roteia 1-salto -> a 2+ saltos o firmware avisa.
#define LORA_GW_DIRECT ${spec.lora_gw_direct ? 1 : 0}

static String _ton2_gw_mac = "${(role === 'satellite' && !this._loraAutonomousPush() && this._satelliteHasDevice(spec) && spec.lora_gw_mac) ? cEsc(spec.lora_gw_mac) + '";  // mestre do desenho: sem "*" (mestre de outro projeto nao a descobre); confirma no 1o POLL' : '";  // MAC do gateway (descoberto na 1a msg recebida)'}
#define LORA_GW_TROCA_MS 300000UL   // mestre calada ha' 5 min -> aceita POLL de outra (troca de placa)
static unsigned long _gw_poll_ms = 0;   // ultimo POLL da mestre atual (0 = nenhum ainda)
static unsigned long _lastHeartbeat = 0;

// MESTRE-PUXA: definida no main.cpp (la' tem acesso aos leitores Modbus/TCP/IO).
// Lê o device, publica a telemetria via lora_publish_data e fecha com pollresp.
// Forward-decl aqui pois lora_handle_rx a chama ao receber um POLL.
void lora_poll_respond(const char* gw_mac, const char* req_id);
// Envia o envelope de CONCLUSAO do poll (type:"pollresp") — def. abaixo de
// lora_send_envelope (que ela usa). Chamada por lora_poll_respond no main.cpp.
void lora_send_pollresp(const char* gw_mac, const char* req_id);

// "rr":1 no envelope (03/12/2026): resposta a comando TON->TON — as outras TONs repassam mesmo
// sendo origem/destino vizinhos no desenho (o direto pode falhar em campo). Ligado so' durante o
// tratamento de um comando "p2p" (guarda RAII em lora_handle_rx).
static bool _env_rr = false;
extern void pivo_lora_ack(const char* cmd_id, const char* status) __attribute__((weak));

// Empacota envelope JSON e envia via _lora_safe_send (CSMA + jitter).
// 'to_mac' e' o destino FINAL. O campo "ttl" (multi-hop) limita os saltos —
// intermediarios repassam ate ttl chegar a 0. Em 1-salto o destino e' vizinho
// direto e o ttl nem e' consumido.
static void lora_send_envelope(const char* to_mac, const char* type, const char* cmd_id,
                                const char* status, const char* msg,
                                const char* subtopic, const char* payload_json) {
    char buf[LORA_MAX_PAYLOAD + 20];  // +20 pra detectar overflow antes do safe_send
    String my_mac = WiFi.macAddress();
    int n = snprintf(buf, sizeof(buf), "{\\"to\\":\\"%s\\",\\"from\\":\\"%s\\"",
                     to_mac && to_mac[0] ? to_mac : "*", my_mac.c_str());
    if (type && type[0]) n += snprintf(buf + n, sizeof(buf) - n, ",\\"type\\":\\"%s\\"", type);
    if (cmd_id && cmd_id[0]) n += snprintf(buf + n, sizeof(buf) - n, ",\\"cmd_id\\":\\"%s\\"", cmd_id);
    if (status && status[0]) n += snprintf(buf + n, sizeof(buf) - n, ",\\"status\\":\\"%s\\"", status);
    if (msg && msg[0]) n += snprintf(buf + n, sizeof(buf) - n, ",\\"msg\\":\\"%s\\"", msg);
    if (subtopic && subtopic[0]) n += snprintf(buf + n, sizeof(buf) - n, ",\\"subtopic\\":\\"%s\\"", subtopic);
    if (payload_json && payload_json[0]) n += snprintf(buf + n, sizeof(buf) - n, ",\\"payload\\":%s", payload_json);
    // TTL de ORIGEM = padrao-1 (10/12/2026): TONs gravadas com o "par direto" (1.8.0 de 10/12 12:34) so'
    // marcam o par ao ouvir resposta com ttl CHEIO e ai' param de repassar — com radio assimetrico (o
    // gateway nao ouve esta TON) isso derrubava toda resposta. Com ttl 3 elas nunca marcam e repassam.
    n += snprintf(buf + n, sizeof(buf) - n, ",\\"ttl\\":%d", LORA_DEFAULT_TTL - 1);
    if (_env_rr) n += snprintf(buf + n, sizeof(buf) - n, ",\\"rr\\":1");
    // "data" e "status" omitem o "ts" do envelope (o gateway republica so' o
    // payload e nao usa esse ts) — economiza ~13B pro MTU 200 (telemetria do pivo,
    // heartbeat com "poll":1). ack/pollresp mantem o ts.
    if (!type || (strcmp(type, "data") != 0 && strcmp(type, "status") != 0))
        n += snprintf(buf + n, sizeof(buf) - n, ",\\"ts\\":%lu", (unsigned long)(millis()/1000));
    n += snprintf(buf + n, sizeof(buf) - n, "}");
    if (n <= 0 || n >= (int)sizeof(buf)) {
        Serial.printf("[LORA-SAT] envelope montagem falhou (n=%d)\\n", n);
        return;
    }
    _lora_safe_send(buf);  // descarta se > MTU 200, com log
}

// TON -> TON (03/12/2026, bomba remota do pivo — src/pivo.cpp): comando enderecado a outra TON da
// malha. "p2p":1 = nao e' o gateway (quem recebe nao aprende este MAC como gateway); "rr":1 = as
// outras TONs repassam mesmo sendo vizinhas no desenho. O ack volta por pivo_lora_ack().
bool pivo_lora_cmd(const char* to_mac, const char* cmd_id, const char* cmd) {
    if (!to_mac || !to_mac[0] || !cmd || !cmd[0]) return false;
    char buf[LORA_MAX_PAYLOAD + 20];
    String my_mac = WiFi.macAddress();
    int n = snprintf(buf, sizeof(buf),
        "{\\"to\\":\\"%s\\",\\"from\\":\\"%s\\",\\"type\\":\\"cmd\\",\\"cmd_id\\":\\"%s\\",\\"cmd\\":\\"%s\\",\\"ttl\\":%d,\\"rr\\":1,\\"p2p\\":1}",
        to_mac, my_mac.c_str(), cmd_id ? cmd_id : "", cmd, LORA_DEFAULT_TTL);
    if (n <= 0 || n >= (int)sizeof(buf)) return false;
    Serial.printf("[LORA-SAT] TON->TON cmd to=%s id=%s \\"%s\\"\\n", to_mac, cmd_id ? cmd_id : "", cmd);
    return _lora_safe_send(buf);
}

// MESTRE-PUXA: fecha o ciclo de poll respondendo o req_id pro mestre. A
// telemetria em si ja' foi enviada por lora_poll_respond via lora_publish_data;
// este envelope so' sinaliza "terminei, req_id=X" pro mestre avancar.
void lora_send_pollresp(const char* gw_mac, const char* req_id) {
    const char* gw = (gw_mac && gw_mac[0]) ? gw_mac
                   : (_ton2_gw_mac.length() ? _ton2_gw_mac.c_str() : "*");
    lora_send_envelope(gw, "pollresp", req_id, "ok", nullptr, nullptr, nullptr);
}

// Repasse de telemetria BINARIA roteavel ("$C$", 25/11/2026): o satelite nao consome
// telemetria; so' repassa em direcao ao gateway se origem e destino nao forem vizinhos
// no desenho, com TTL e dedup por from|seq (nenhuma repetidora repassa 2x o mesmo frame).
static void _lora_bin_repassar(const char* raw) {
    size_t rl = strlen(raw);
    uint8_t b[200];
    int n = _lora_b64_decode(raw + 3, rl - 3, b, sizeof(b));
    if (n < 18) return;
    char from[20], to[20];
    _lora_mac_bytes_to_str(&b[2], from);
    bool toGw = true;
    for (int i = 8; i < 14; i++) if (b[i] != 0xFF) { toGw = false; break; }
    if (toGw) snprintf(to, sizeof(to), "*"); else _lora_mac_bytes_to_str(&b[8], to);
    String me = WiFi.macAddress();
    if (_lora_mac_eq(from, me.c_str()) || _lora_mac_eq(to, me.c_str())) return;
    char k[12];
    snprintf(k, sizeof(k), "c%u", (unsigned)((b[15] << 8) | b[16]));
    if (_sat_seen_or_add(k, "bin", from)) return;   // ja' repassado
    if (b[14] == 0) return;                          // TTL esgotado
    if (_lora_vizinhos(from, to)) return;            // destino ja' ouviu o original
    b[14]--;
    char out[LORA_MAX_PAYLOAD + 4];
    out[0] = '$'; out[1] = 'C'; out[2] = '$';
    int bl = _lora_b64_encode(b, n, out + 3, sizeof(out) - 4);
    if (bl < 0 || 3 + bl > LORA_MAX_PAYLOAD) return;
    Serial.printf("[LORA-SAT] FORWARD bin from=%s ttl=%u\\n", from, (unsigned)b[14]);
    _lora_safe_send(out);
}

// ---- REPASSE EDUCADO (09/12/2026) ----
// Fila curta de repasses AGENDADOS. Cada frame ouvido (que nao e' pra mim) vira 1 slot que so'
// sai apos LORA_RELAY_MIN_MS + aleatorio; se antes disso eu ouvir (a) a MESMA mensagem repassada
// por outra TON ou (b) o destino respondendo ao originador (POLL->POLLRESP, cmd->ack: mesmo id),
// o slot e' cancelado. Chave = cmd_id, ou hash do payload p/ frames sem id (status/heartbeat).
#define LORA_RELAY_SLOTS  4
// 10/12/2026: 1,5-3 s (era 0,3-1 s). O destino responde em <1 s -> o repasse e' cancelado ANTES de
// sair; com 0,3-1 s o repasse de 2-3 TONs saia junto com a resposta e as duas colidiam (lora_no_ack).
// Fica abaixo do retry do mestre (4 s) para nao bater na retransmissao dele.
#define LORA_RELAY_MIN_MS 1500
#define LORA_RELAY_JIT_MS 1500
struct LoraRelay {
    bool on; unsigned long due;
    char from[18]; char to[18]; char key[44]; char type[10];
    char buf[LORA_MAX_PAYLOAD + 20];
};
static LoraRelay _relay[LORA_RELAY_SLOTS];

static void _relay_chave(JsonDocument& env, const char* cmd_id, char* out, size_t sz) {
    if (cmd_id && cmd_id[0]) { snprintf(out, sz, "%s", cmd_id); return; }
    char pb[220];
    size_t n = serializeJson(env["payload"], pb, sizeof(pb));
    uint32_t h = 2166136261UL;   // FNV-1a do payload (nao inclui ttl -> igual em todas as copias)
    for (size_t i = 0; i < n; i++) { h ^= (uint8_t)pb[i]; h *= 16777619UL; }
    snprintf(out, sz, "h%08lx", (unsigned long)h);
}

static void _relay_ouviu(const char* from, const char* to, const char* key, const char* type, const char* cmd_id, bool ttl_cheio) {
    for (int i = 0; i < LORA_RELAY_SLOTS; i++) {
        LoraRelay& r = _relay[i];
        if (!r.on) continue;
        if (_lora_mac_eq(from, r.from) && strcmp(key, r.key) == 0 && strcmp(type, r.type) == 0) {
            r.on = false;
            Serial.printf("[LORA-SAT] repasse cancelado (outra TON ja' repassou) %s->%s %s\\n", r.from, r.to, r.key);
        } else if (cmd_id && cmd_id[0] && strcmp(cmd_id, r.key) == 0 &&
                   _lora_mac_eq(from, r.to) && _lora_mac_eq(to, r.from)) {
            r.on = false;
            (void)ttl_cheio;
            Serial.printf("[LORA-SAT] repasse cancelado (destino %s respondeu) %s\\n", r.to, r.key);
        }
    }
}

static void _relay_agenda(JsonDocument& env, const char* from, const char* to, const char* key, const char* type, int ttl) {
    int s = -1;
    for (int i = 0; i < LORA_RELAY_SLOTS; i++) if (!_relay[i].on) { s = i; break; }
    if (s < 0) {   // fila cheia: descarta o mais antigo (o mais proximo de sair)
        s = 0;
        for (int i = 1; i < LORA_RELAY_SLOTS; i++) if ((long)(_relay[i].due - _relay[s].due) < 0) s = i;
    }
    LoraRelay& r = _relay[s];
    env["ttl"] = ttl;
    int n = serializeJson(env, r.buf, sizeof(r.buf));
    if (n <= 0 || n >= (int)sizeof(r.buf)) { r.on = false; Serial.printf("[LORA] forward: envelope %d bytes nao cabe — descartado\\n", n); return; }
    snprintf(r.from, sizeof(r.from), "%s", from);
    snprintf(r.to, sizeof(r.to), "%s", to);
    snprintf(r.key, sizeof(r.key), "%s", key);
    snprintf(r.type, sizeof(r.type), "%s", type);
    r.due = millis() + LORA_RELAY_MIN_MS + (esp_random() % LORA_RELAY_JIT_MS);
    r.on = true;
}

static void _relay_tick() {
    const unsigned long now = millis();
    for (int i = 0; i < LORA_RELAY_SLOTS; i++) {
        LoraRelay& r = _relay[i];
        if (!r.on || (long)(now - r.due) < 0) continue;
        r.on = false;
        Serial.printf("[LORA-SAT] FORWARD %s->%s %s (%s)\\n", r.from, r.to, r.key, r.type);
        _lora_safe_send(r.buf);
    }
}

static void lora_handle_rx(const char* raw) {
    if (raw && raw[0] == '$' && raw[1] == 'C' && raw[2] == '$') { _lora_bin_repassar(raw); return; }
    if (raw && raw[0] == '$' && raw[1] == 'B' && raw[2] == '$') return;   // binario 1-salto: so' o gateway usa
    if (!raw || !*raw || raw[0] != '{') {
        Serial.printf("[LORA-SAT] payload nao-JSON descartado: %s\\n", raw ? raw : "(null)");
        return;
    }
    StaticJsonDocument<512> env;
    if (deserializeJson(env, raw) != DeserializationError::Ok) {
        Serial.println("[LORA-SAT] JSON invalido");
        return;
    }
    const char* to = env["to"] | "";
    const char* from = env["from"] | "";
    String myMac = WiFi.macAddress();
    const char* cmd_id = env["cmd_id"] | "";
    bool forMe = _lora_mac_eq(to, myMac.c_str());
    char _rkey[44];
    _relay_chave(env, cmd_id, _rkey, sizeof(_rkey));
    _relay_ouviu(from, to, _rkey, env["type"] | "", cmd_id, (int)(env["ttl"] | 0) >= LORA_DEFAULT_TTL);   // cancela repasse pendente que ja' nao precisa
    // Comando TON->TON ("p2p"): o ack que eu mandar leva "rr" (repasse sempre). Volta a false na saida.
    struct _RrGuard { _RrGuard(bool v) { _env_rr = v; } ~_RrGuard() { _env_rr = false; } } _rrg(forMe && (env["p2p"] | 0) != 0);

    // MULTI-HOP: nao e' pra mim. Tenta REPASSAR (defined-path) em direcao ao
    // destino FINAL. Dedup por cmd_id evita repassar 2x (anti-loop), junto com o
    // TTL. 1-salto (gateway<->satellite direto) NUNCA cai aqui (to == myMac).
    if (!forMe) {
        // REPASSE EDUCADO (09/12/2026): o desenho diz QUEM ATENDE QUEM, nao quem se ouve no radio.
        // Quem ouvir um frame de outro repassa — mas AGENDADO (espera aleatoria) e CANCELA se, nesse
        // meio-tempo, ouvir outra TON repassando ou o destino respondendo (_relay_ouviu). Assim, com
        // o direto funcionando quase ninguem repassa; com o direto falhando, alguem repassa.
        if (_lora_mac_eq(from, myMac.c_str())) return;   // eco do meu proprio frame (repassado por outra)
        if (_sat_seen_or_add(_rkey, env["type"] | "", from)) return;   // ja' agendado/repassado
        int ttl = env["ttl"] | 0;   // ausente -> 0 -> nao repassa (compat: era so' p/ mim)
        if (ttl <= 0) return;       // esgotou TTL ou envelope antigo sem ttl
        const char* nh = _lora_next_hop(to);
        if (!nh || !nh[0] || _lora_mac_eq(nh, myMac.c_str())) return;  // sem rota
        // (10/12/2026) SEM "par direto": o radio NAO e' simetrico (Pivo 11: a TON4v2 ouve o gateway, o gateway
        // nao ouve a TON4v2). Pular o repasse por ter ouvido o destino responder derrubava TODA resposta.
        _relay_agenda(env, from, to, _rkey, env["type"] | "", ttl - 1);
        return;
    }

    // ---- Daqui pra baixo: 'to' == meu MAC (fluxo ponto-a-ponto original) ----
    // Memoriza MAC do gateway pra responder ack/telemetria.
    // TON->TON: ack de um comando que ESTA TON mandou (bomba remota do pivo). Nao e' comando.
    if (strcmp(env["type"] | "", "ack") == 0) {
        if (pivo_lora_ack) pivo_lora_ack(cmd_id, env["status"] | "");
        return;
    }
    // "p2p" = outra TON (nao o gateway): nao aprende o MAC dela como gateway.
    // Troca de mestre (09/12/2026): POLL so' vem de mestre. POLL de OUTRO MAC so' vira a mestre
    // se a atual estiver CALADA ha' LORA_GW_TROCA_MS (troca de placa); senao e' mestre de outro
    // projeto no alcance -> ignora (nao responde, nao troca). Evita a satelite alternar entre 2 mestres.
    if (from[0] && !(env["p2p"] | 0)) {
        const bool _ehPoll = strcmp(env["type"] | "", "poll") == 0;
        if (_ton2_gw_mac.length() == 0) {
            _ton2_gw_mac = String(from); _lora_set_gw(from);
            if (_ehPoll) _gw_poll_ms = millis() ? millis() : 1;
            Serial.printf("[LORA-SAT] Gateway descoberto: %s\\n", from);
        } else if (_lora_mac_eq(from, _ton2_gw_mac.c_str())) {
            if (_ehPoll) {
                if (!_gw_poll_ms) Serial.printf("[LORA-SAT] Gateway confirmado: %s\\n", from);
                _gw_poll_ms = millis() ? millis() : 1;
            }
        } else if (_ehPoll) {
            const unsigned long _quieto = _gw_poll_ms ? millis() - _gw_poll_ms : millis();
            if (_quieto < LORA_GW_TROCA_MS) {
                Serial.printf("[LORA-SAT] POLL de outra mestre %s IGNORADO (mestre %s ativa)\\n", from, _ton2_gw_mac.c_str());
                return;
            }
            Serial.printf("[LORA-SAT] Gateway TROCADO: %s -> %s (antiga calada %lus)\\n", _ton2_gw_mac.c_str(), from, _quieto / 1000UL);
            _ton2_gw_mac = String(from); _lora_set_gw(from);
            _gw_poll_ms = millis() ? millis() : 1;
        }
    }

    // MESTRE-PUXA (satellite REATIVO): POLL endereçado a mim. O mestre pergunta;
    // eu leio o device + faco os calculos (decode/escala EXISTENTE) e respondo
    // DATA(req_id) pela malha. req_id = cmd_id deste POLL (correlaciona no mestre).
    // NAO entra no dedup: cada POLL e' um pedido novo; se o mestre re-perguntar
    // (retransmissao), responder de novo com dado fresco e' o correto. So' um POLL
    // em voo por vez (mestre serializa), entao nao ha burst.
    {
        const char* _ptype = env["type"] | "";
        if (strcmp(_ptype, "poll") == 0) {
            // Copia repassada do MESMO POLL chega segundos depois do original -> responde 1x so'.
            // A retransmissao do mestre vem depois do POLL_TIMEOUT (10 s) -> essa e' respondida.
            static char _pk[72] = {0};
            static unsigned long _pt = 0;
            char _k[72];
            snprintf(_k, sizeof(_k), "%s|%s", from, cmd_id);
            if (cmd_id[0] && _pk[0] && strcmp(_k, _pk) == 0 && millis() - _pt < 4000UL) {
                Serial.printf("[LORA-SAT] POLL %s repetido (repasse) — ignorado\\n", cmd_id);
                return;
            }
            snprintf(_pk, sizeof(_pk), "%s", _k);
            _pt = millis();
            Serial.printf("[LORA-SAT] POLL recebido req_id=%s de %s — lendo device e respondendo\\n",
                          cmd_id[0] ? cmd_id : "(sem)", from);
            // Responde p/ quem perguntou (o mestre). Le devices + publica telemetria
            // via lora_publish_data (mesmo caminho do push antigo) e fecha com pollresp.
            lora_poll_respond(from, cmd_id);
            return;
        }
    }

    // Dedup: gateway pode reenviar mesmo cmd_id se nosso ACK se perdeu.
    // Resposta correta e' re-enviar ack 'duplicate' (gateway libera pendente).
    // Copia do ULTIMO comando executado: re-envia o RESULTADO dele (ok/erro + msg), nao so'
    // "already_seen" — o ack original pode ter colidido no ar com o reenvio do gateway
    // (comando demorado, ex.: "pivo encler" com 5 leituras) e o NexON ficava sem a resposta.
    static char _ult_cmd_id[48] = {0};
    static char _ult_msg[64] = {0};
    static bool _ult_ok = false;
    if (cmd_id[0] && _sat_seen_or_add(cmd_id, env["type"] | "", from)) {
        if (_ult_cmd_id[0] && strcmp(_ult_cmd_id, cmd_id) == 0) {
            Serial.printf("[LORA-SAT] Duplicado cmd_id=%s — re-enviando o resultado (%s)\\n", cmd_id, _ult_msg);
            lora_send_envelope(from, "ack", cmd_id, _ult_ok ? "ok" : "error", _ult_msg, nullptr, nullptr);
            return;
        }
        Serial.printf("[LORA-SAT] Duplicado cmd_id=%s — re-enviando ack 'duplicate'\\n", cmd_id);
        lora_send_envelope(from, "ack", cmd_id, "duplicate", "already_seen", nullptr, nullptr);
        return;
    }

    JsonVariantConst inner = env["cmd"];
    static char inner_buf[300];
    const char* effective = "";
    if (inner.is<const char*>()) {
        snprintf(inner_buf, sizeof(inner_buf), "%s", inner.as<const char*>());
        effective = inner_buf;
    } else if (inner.is<JsonObjectConst>()) {
        serializeJson(inner, inner_buf, sizeof(inner_buf));
        effective = inner_buf;
    } else {
        if (cmd_id[0]) lora_send_envelope(from, "ack", cmd_id, "error", "missing_cmd_field", nullptr, nullptr);
        return;
    }

    char msg[64] = {0};
    bool ok = _process_command_inner(effective, msg, sizeof(msg));
    Serial.printf("[LORA-SAT][CMD] %s -> %s (%s)\\n", effective, ok ? "OK" : "FAIL", msg);
    if (cmd_id[0]) {
        snprintf(_ult_cmd_id, sizeof(_ult_cmd_id), "%s", cmd_id);
        snprintf(_ult_msg, sizeof(_ult_msg), "%s", msg);
        _ult_ok = ok;
        lora_send_envelope(from, "ack", cmd_id, ok ? "ok" : "error", msg, nullptr, nullptr);
    }
}

// Tenta enviar binario (cabe folgado no MTU). Retorna true se conseguiu.
// Frame: "$B$" + Base64( type(1), version(1), from_mac[6], sublen(1), subtopic, payload ).
// O subtopic viaja no frame -> gateway republica no topico EXATO emitido aqui.
static bool _lora_try_publish_binary(const char* subtopic, const char* payload_json) {
    uint8_t type_code = _lora_typecode_for_subtopic(subtopic);
    if (!type_code) return false;  // sem field-set p/ esse device -> caller usa JSON
    const LoraFieldSet* fs = _lora_fieldset_atual(type_code);
    if (!fs) return false;

    // 768: o deserialize copia as chaves (entrada const char*) — o SSU v2 tem 22 campos.
    StaticJsonDocument<768> doc;
    if (deserializeJson(doc, payload_json) != DeserializationError::Ok) {
        Serial.println("[LORA-SAT] bin: JSON invalido");
        return false;
    }

    size_t sublen = strlen(subtopic);
    if (sublen > LORA_SUBTOPIC_MAX) {
        Serial.printf("[LORA-SAT] bin: subtopic %u > %d (usa JSON)\\n",
                      (unsigned)sublen, LORA_SUBTOPIC_MAX);
        return false;
    }

    // "$B$" (gateway vizinho, 1 salto): type(1) version(1) from_mac(6) sublen(1).
    // "$C$" (2+ saltos, roteavel): type version from(6) to(6) ttl(1) seq(2) sublen(1) — a repetidora
    // sabe o destino e o TTL, e todo mundo descarta copia pelo from|seq. Depois: subtopic + payload.
    uint8_t binbuf[200];
    const int H = LORA_GW_DIRECT ? 9 : 18;
    binbuf[0] = fs->type_code;
    binbuf[1] = fs->version;
    String my_mac = WiFi.macAddress();
    _lora_mac_str_to_bytes(my_mac.c_str(), &binbuf[2]);
#if !LORA_GW_DIRECT
    if (_ton2_gw_mac.length()) _lora_mac_str_to_bytes(_ton2_gw_mac.c_str(), &binbuf[8]);
    else memset(&binbuf[8], 0xFF, 6);                // gateway ainda desconhecido: FF = "o gateway"
    binbuf[14] = (uint8_t)LORA_DEFAULT_TTL;
    static uint16_t _bseq = (uint16_t)esp_random();
    _bseq++;
    binbuf[15] = (uint8_t)(_bseq >> 8);
    binbuf[16] = (uint8_t)(_bseq & 0xFF);
#endif
    binbuf[H - 1] = (uint8_t)sublen;
    memcpy(&binbuf[H], subtopic, sublen);
    int payload_off = H + (int)sublen;

    int payload_len = _lora_pack_fields(fs->fields, doc, &binbuf[payload_off],
                                        (int)sizeof(binbuf) - payload_off);
    if (payload_len < 0) {
        Serial.println("[LORA-SAT] bin: pack overflow");
        return false;
    }
    int bin_total = payload_off + payload_len;

    char out[LORA_MAX_PAYLOAD + 4];
    out[0] = '$'; out[1] = LORA_GW_DIRECT ? 'B' : 'C'; out[2] = '$';
    int b64_len = _lora_b64_encode(binbuf, bin_total, out + 3, sizeof(out) - 4);
    if (b64_len < 0) {
        Serial.println("[LORA-SAT] bin: b64 encode falhou");
        return false;
    }
    int total = 3 + b64_len;
    if (total > LORA_MAX_PAYLOAD) {
        Serial.printf("[LORA-SAT] bin: %d > MTU %d (descarta)\\n", total, LORA_MAX_PAYLOAD);
        return false;
    }
    Serial.printf("[LORA-SAT] BIN tx sub=%s type=0x%02X bin=%dB total=%dB\\n",
                  subtopic, fs->type_code, bin_total, total);
    _lora_safe_send(out);
    return true;
}

// Helper: satellite publica telemetria via LoRa. Tenta binario primeiro. Se
// nao ha field-set conhecido, cai pro JSON envelope — que pode exceder o MTU.
// FAIL-LOUD: avisa no Serial quando vai pro JSON, pra diagnosticar perda.
static void lora_publish_data(const char* subtopic, const char* payload_json) {
    // 2+ saltos: a telemetria binaria sai como "$C$" (roteavel) — ver _lora_try_publish_binary.
    if (_lora_try_publish_binary(subtopic, payload_json)) return;
    size_t plen = payload_json ? strlen(payload_json) : 0;
    if (plen > 120) {
        // Envelope JSON vai estourar o MTU 200. Avisa claramente (sem schema
        // binario nao temos como caber). Telemetria NAO sera entregue.
        Serial.printf("[LORA-SAT] ⚠ sub=%s sem field-set binario e payload=%uB — "
                      "JSON provavelmente excede MTU 200 e sera descartado. "
                      "Cadastre um field-set p/ este device.\\n",
                      subtopic ? subtopic : "?", (unsigned)plen);
    }
    // cmd_id de telemetria "d<seq>" (CURTO). A unicidade ENTRE satelites vem do
    // 'from' na chave de dedup (from|cmd_id|type), nao do id — assim o id fica curto
    // e o envelope cabe no MTU 200 (ex.: status do pivo). O seq por-no basta pra
    // o anti-loop/dedup dos proprios frames repassados.
    // Semeado com esp_random() no boot (init do static, 1a chamada): apos um reboot
    // os ids NAO recomecam de 'd1' (que poderia ainda estar no ring de dedup da
    // repetidora e fazer a telemetria pos-reboot ser dropada como duplicata por
    // alguns ciclos). Comeco aleatorio -> sem reuso de id entre reinicios. O id
    // maximo (uint32) ainda cabe no MTU 200 (verificado).
    static uint32_t _data_seq = esp_random();
    char _data_id[16];
    snprintf(_data_id, sizeof(_data_id), "d%lu", (unsigned long)(++_data_seq));
    const char* gw = _ton2_gw_mac.length() ? _ton2_gw_mac.c_str() : "*";
    lora_send_envelope(gw, "data", _data_id, nullptr, nullptr, subtopic, payload_json);
}

// Heartbeat periodico pro gateway saber que satellite esta vivo.
// Gateway re-publica em <BASE>/satellite/<MAC>/status (retain) — backend ve
// presence. Sem heartbeat por 2*intervalo, backend pode marcar offline.
extern const char* bb_reset_curto();   // blackbox: motivo do ultimo reinicio
void lora_loop_tick() {
    _relay_tick();   // repasses agendados (repasse educado)
    unsigned long now = millis();
    if (now - _lastHeartbeat < LORA_SAT_HEARTBEAT_MS) return;
    _lastHeartbeat = now;
    char payload[180];
    // "poll":1 anuncia que este satelite e' POLLAVEL (reativo, tem device) — o
    // gateway usa isso pra DESCOBRIR o alvo sem precisar do MAC no diagrama.
    snprintf(payload, sizeof(payload),
             "{\\"online\\":true,${this._simMode() ? ('\\"sim\\":\\"' + (spec.name || '').replace(/[^\w .:-]/g, '') + '\\",') : ''}${(role === 'satellite' && !this._loraAutonomousPush() && this._satelliteHasDevice(spec)) ? '\\"poll\\":1,' : ''}\\"version\\":\\"%s\\",\\"uptime\\":%lu,\\"free_heap\\":%u,\\"rr\\":\\"%.8s\\"}",
             FIRMWARE_VERSION, (unsigned long)(now/1000),
             (unsigned)ESP.getFreeHeap(), bb_reset_curto());   // rr = motivo do ultimo reinicio
    const char* gw = _ton2_gw_mac.length() ? _ton2_gw_mac.c_str() : "*";
    lora_send_envelope(gw, "status", nullptr, nullptr, nullptr, nullptr, payload);
}
`;
        } else if (role === 'gateway') {
            cpp += `
// Gateway: subscreve <BASE>/satellite/+/cmd no MQTT. Cmds MQTT viram envelope
// LoRa, sao enfileirados (pending queue) e transmitidos com retry ate receber
// ACK do satellite. Sem ACK em 3 tentativas, publica ack erro no MQTT.
// RX LoRa: filtra por 'to'=meu MAC; roteia ack/data/status pro MQTT.

extern bool mqtt_publish_raw(const char* topic, const char* payload);

// ===== Pending queue de cmds aguardando ACK do satellite =====
// Timeout/attempts calibrados pro canal half-duplex do E220: depois de TX, o
// gateway precisa FICAR EM SILENCIO tempo suficiente pro satellite responder o
// ACK sem colisao. 4s de janela cobre: airtime do cmd (~0.5s) + processamento
// do satellite (ate ~1s, ou mais se estiver saindo de um ciclo Modbus) +
// airtime do ACK (~0.5s) + folga. 3 tentativas = 12s total, dentro dos 15s do
// publishCommand do backend (5s x 3), entao o resultado (ACK ou erro) sempre
// chega a tempo. Antes era 2s x 3 = 6s: o gateway retransmitia POR CIMA do ACK.
#define LORA_PENDING_MAX 8
#define LORA_RETRY_TIMEOUT_MS 4000UL
#define LORA_MAX_ATTEMPTS 3

struct LoraPending {
    bool in_use;
    char cmd_id[40];
    char target_mac[20];
    char envelope[400];       // serializado pronto pra reenvio
    uint8_t attempts;
    unsigned long last_sent_ms;
};
static LoraPending _loraPending[LORA_PENDING_MAX];

static int _pending_alloc() {
    for (int i = 0; i < LORA_PENDING_MAX; i++) if (!_loraPending[i].in_use) return i;
    return -1;
}
static void _pending_release(int idx) {
    if (idx >= 0 && idx < LORA_PENDING_MAX) _loraPending[idx].in_use = false;
}
static int _pending_find(const char* cmd_id) {
    if (!cmd_id || !cmd_id[0]) return -1;
    for (int i = 0; i < LORA_PENDING_MAX; i++) {
        if (_loraPending[i].in_use && strcmp(_loraPending[i].cmd_id, cmd_id) == 0) return i;
    }
    return -1;
}

// Publica ack de erro no MQTT (queue cheia, timeout LoRa, etc).
static void _publish_error_ack(const char* mac_alvo, const char* cmd_id, const char* reason, int attempts) {
    char topic[200];
    snprintf(topic, sizeof(topic), "%s/satellite/%s/cmd/ack", MQTT_TOPIC_BASE, mac_alvo);
    char ack[300];
    snprintf(ack, sizeof(ack),
             "{\\"cmd_id\\":\\"%s\\",\\"status\\":\\"error\\",\\"msg\\":\\"%s\\",\\"attempts\\":%d,\\"ts\\":%lu}",
             cmd_id, reason, attempts, (unsigned long)(millis()/1000));
    mqtt_publish_raw(topic, ack);
}

// Chamado por mqtt.cpp quando recebe <BASE>/satellite/<MAC>/cmd.
// Aloca slot no pending queue, monta envelope, envia 1a tentativa.
void gateway_handle_satellite_mqtt(const char* mac_alvo, const char* payload) {
    if (!mac_alvo || !mac_alvo[0] || !payload) return;
    StaticJsonDocument<512> env;
    if (deserializeJson(env, payload) != DeserializationError::Ok) {
        Serial.println("[LORA-GW] payload MQTT invalido — descartado");
        return;
    }
    const char* cmd_id = env["cmd_id"] | "";

    // DEDUP (bug-fix): o backend re-publica o MESMO cmd_id a cada 5s (3x). Sem
    // esse guard, cada re-publish alocava um novo slot -> burst LoRa duplicado +
    // slot vazado. Se ja' temos esse cmd_id em voo, ignoramos o re-publish (a
    // retransmissao LoRa ja' e' gerida por lora_loop_tick).
    if (cmd_id[0] && _pending_find(cmd_id) >= 0) {
        Serial.printf("[LORA-GW] cmd_id=%s ja' em voo — re-publish MQTT ignorado\\n", cmd_id);
        return;
    }

    JsonVariantConst inner = env["cmd"];
    char inner_buf[300];
    if (inner.is<const char*>()) {
        snprintf(inner_buf, sizeof(inner_buf), "\\"%s\\"", inner.as<const char*>());
    } else if (inner.is<JsonObjectConst>()) {
        serializeJson(inner, inner_buf, sizeof(inner_buf));
    } else {
        snprintf(inner_buf, sizeof(inner_buf), "\\"\\"");
    }

    int idx = _pending_alloc();
    if (idx < 0) {
        Serial.println("[LORA-GW] pending queue cheia");
        if (cmd_id[0]) _publish_error_ack(mac_alvo, cmd_id, "gateway_queue_full", 0);
        return;
    }
    LoraPending& p = _loraPending[idx];
    p.in_use = true;
    strncpy(p.cmd_id, cmd_id, sizeof(p.cmd_id) - 1); p.cmd_id[sizeof(p.cmd_id) - 1] = 0;
    strncpy(p.target_mac, mac_alvo, sizeof(p.target_mac) - 1); p.target_mac[sizeof(p.target_mac) - 1] = 0;
    String myMac = WiFi.macAddress();
    // MULTI-HOP: 'to' = destino FINAL (mac_alvo). O "ttl" permite que nos
    // intermediarios repassem ate o satellite. Em 1-salto o satellite e' vizinho
    // direto: _lora_next_hop(mac_alvo) == mac_alvo, e o satellite ja' ve to==myMac.
    int n = snprintf(p.envelope, sizeof(p.envelope),
                     "{\\"to\\":\\"%s\\",\\"from\\":\\"%s\\",\\"cmd_id\\":\\"%s\\",\\"cmd\\":%s,\\"ttl\\":%d,\\"ts\\":%lu}",
                     mac_alvo, myMac.c_str(), cmd_id, inner_buf, LORA_DEFAULT_TTL, (unsigned long)(millis()/1000));
    if (n <= 0 || n >= (int)sizeof(p.envelope)) {
        Serial.println("[LORA-GW] envelope > buffer — descartado");
        _pending_release(idx);
        if (cmd_id[0]) _publish_error_ack(mac_alvo, cmd_id, "envelope_too_large", 0);
        return;
    }
    // Bug-fix MTU: checa o limite REAL do radio (200), nao so o buffer (400).
    // Comando entre 201-399B passava o guard mas era descartado por _lora_safe_send,
    // gerando um "lora_no_ack" enganoso 6s depois. Falha imediato com motivo certo.
    p.attempts = 1;
    p.last_sent_ms = millis();
    if (!_lora_safe_send(p.envelope)) {
        Serial.printf("[LORA-GW] envelope %dB > MTU %d — abortado\\n", n, LORA_MAX_PAYLOAD);
        _pending_release(idx);
        if (cmd_id[0]) _publish_error_ack(mac_alvo, cmd_id, "lora_mtu_exceeded", 0);
        return;
    }
    Serial.printf("[LORA-GW] TX#1 -> %s cmd_id=%s slot=%d (%d bytes)\\n", mac_alvo, cmd_id, idx, n);
}

// Quantos cmds estao em voo (pending queue). O orquestrador de poll so' POLLa
// quando o canal esta livre de comandos (comando tem prioridade).
static int _pending_count() {
    int n = 0;
    for (int i = 0; i < LORA_PENDING_MAX; i++) if (_loraPending[i].in_use) n++;
    return n;
}
${gwOrchestrate ? this._genGatewayOrchestrator(spec) : `
// Orquestrador de poll DESLIGADO (modo autonomo/fallback ou sem satelite com
// device). Stubs no-op pra manter a interface de lora_loop_tick uniforme.
static void _gw_poll_tick() {}
static bool _gw_poll_match(const char* req_id, const char* from) { (void)req_id; (void)from; return false; }
static void _poll_note_activity(const char* from) { (void)from; }
static void _poll_pedir_confirmacao(const char* mac) { (void)mac; }
`}
// Tick periodico — chamado do loop() do main. Reenvia pendentes que estouraram
// timeout, e descarta os que esgotaram tentativas (publica ack de erro). Depois
// roda o orquestrador de poll (mestre-puxa), que so' transmite com o canal livre.
void lora_loop_tick() {
    unsigned long now = millis();
    for (int i = 0; i < LORA_PENDING_MAX; i++) {
        LoraPending& p = _loraPending[i];
        if (!p.in_use) continue;
        if (now - p.last_sent_ms < LORA_RETRY_TIMEOUT_MS) continue;
        if (p.attempts >= LORA_MAX_ATTEMPTS) {
            Serial.printf("[LORA-GW] FALHA cmd_id=%s -> %s apos %d tentativas\\n",
                          p.cmd_id, p.target_mac, p.attempts);
            _publish_error_ack(p.target_mac, p.cmd_id, "lora_no_ack", p.attempts);
            _poll_pedir_confirmacao(p.target_mac);  // sem ACK: pergunta o estado ja' (ver V1)
            _pending_release(i);
        } else {
            p.attempts++;
            p.last_sent_ms = now;
            _lora_safe_send(p.envelope);
            Serial.printf("[LORA-GW] TX#%d -> %s cmd_id=%s (retry)\\n",
                          p.attempts, p.target_mac, p.cmd_id);
        }
    }
    // MESTRE-PUXA: orquestra o polling round-robin dos satelites. No-op no fallback.
    _gw_poll_tick();
}

// Decodifica frame "$B$" + Base64( type, version, from_mac[6], sublen, subtopic, payload ).
// Republica em <BASE>/satellite/<from_mac>/<subtopic> com JSON expandido.
// O subtopic vem DO frame (nao de tabela), entao casa o que o satellite emitiu.
static bool _lora_handle_binary(const char* raw, size_t raw_len) {
    if (raw_len < 4 || raw[0] != '$' || (raw[1] != 'B' && raw[1] != 'C') || raw[2] != '$') return false;
    const bool rot = raw[1] == 'C';      // "$C$" = roteavel (to/ttl/seq no cabecalho)
    const int H = rot ? 18 : 9;

    uint8_t binbuf[200];
    int bin_len = _lora_b64_decode(raw + 3, raw_len - 3, binbuf, sizeof(binbuf));
    if (bin_len < H) {
        Serial.println("[LORA-GW] BIN: b64 decode falhou ou < header");
        return true;  // foi reconhecido como binario, so descartado
    }

    uint8_t type_code = binbuf[0];
    uint8_t version = binbuf[1];
    uint8_t from_bytes[6];
    memcpy(from_bytes, &binbuf[2], 6);
    uint8_t sublen = binbuf[H - 1];
    if (H + (int)sublen > bin_len || sublen >= LORA_SUBTOPIC_MAX) {
        Serial.printf("[LORA-GW] BIN: sublen invalido (%u)\\n", sublen);
        return true;
    }
    char subtopic[LORA_SUBTOPIC_MAX + 1];
    memcpy(subtopic, &binbuf[H], sublen);
    subtopic[sublen] = 0;
    int payload_off = H + (int)sublen;

    const LoraFieldSet* fs = _lora_fieldset_for_type(type_code, version);
    if (!fs) {
        Serial.printf("[LORA-GW] BIN: field-set desconhecido type=0x%02X v%d\\n", type_code, version);
        return true;
    }

    StaticJsonDocument<512> doc;
    int consumed = _lora_unpack_fields(fs->fields, &binbuf[payload_off], bin_len - payload_off, doc);
    if (consumed < 0) {
        Serial.println("[LORA-GW] BIN: unpack underflow");
        return true;
    }

    char from_str[20];
    _lora_mac_bytes_to_str(from_bytes, from_str);
    if (rot) {   // copia repassada por outro caminho: mesmo from|seq -> publica 1x so'
        char _k[12];
        snprintf(_k, sizeof(_k), "c%u", (unsigned)((binbuf[15] << 8) | binbuf[16]));
        if (_sat_seen_or_add(_k, "bin", from_str)) {
            Serial.printf("[LORA-GW] BIN copia descartada from=%s %s\\n", from_str, _k);
            return true;
        }
    }
    _poll_note_activity(from_str);  // frame do alvo -> estende a janela do poll

    // CARIMBO de hora no GATEWAY: o satelite nao tem internet/NTP e o frame binario
    // nao carrega timestamp. Como o gateway TEM hora (NTP) e o dado e' fresco (acabou
    // de ser lido sob POLL), carimba aqui com a hora do gateway (epoch s). So' se o
    // relogio ja' sincronizou (senao deixa sem -> backend usa a hora de chegada).
    {
        time_t _tnow = time(nullptr);
        if (_tnow > 1700000000) doc["timestamp"] = (long)_tnow;
    }

    char topic[220];
    snprintf(topic, sizeof(topic), "%s/satellite/%s/%s",
             MQTT_TOPIC_BASE, from_str, subtopic);
    char json_buf[600];
    size_t n = serializeJson(doc, json_buf, sizeof(json_buf));
    if (n > 0) {
        Serial.printf("[LORA-GW] BIN rx type=0x%02X from=%s -> %s (%uB JSON)\\n",
                      type_code, from_str, topic, (unsigned)n);
        mqtt_publish_raw(topic, json_buf);
    }
    return true;
}

static void lora_handle_rx(const char* raw) {
    if (!raw || !*raw) return;
    size_t raw_len = strlen(raw);

    // Detecta frame binario antes do JSON (prefixo "$B$").
    if (_lora_handle_binary(raw, raw_len)) return;

    if (raw[0] != '{') return;
    StaticJsonDocument<700> env;
    if (deserializeJson(env, raw) != DeserializationError::Ok) {
        Serial.println("[LORA-GW] JSON invalido");
        return;
    }
    const char* to = env["to"] | "";
    const char* from = env["from"] | "";
    String myMac = WiFi.macAddress();
    // Aceita frames endereçados a mim OU broadcast "*". Satellites enviam
    // heartbeat/telemetria pra "*" ANTES de descobrir o MAC do gateway (so'
    // aprendem ao receber o 1o comando). Sem aceitar "*", o heartbeat de um
    // satellite recem-ligado nunca chegava -> o MAC dele nunca aparecia no
    // broker -> impossivel cadastrar. Aceitando "*", o satellite aparece online
    // assim que liga, revelando o MAC pra cadastro.
    bool isBroadcast = (to[0] == '*' && to[1] == 0);
    bool forMe = _lora_mac_eq(to, myMac.c_str());
    // MULTI-HOP: envelope endereçado a OUTRO no (nem eu nem broadcast). Repassa
    // em direcao ao destino FINAL (defined-path). Dedup por cmd_id + TTL evitam
    // loop. 1-salto e broadcast "*" NAO caem aqui. (Frames binarios "$B$" sao
    // 1-salto e ja' foram tratados acima — multi-hop so' vale p/ envelope JSON.)
    if (!isBroadcast && !forMe) {
        const char* cmd_id = env["cmd_id"] | "";
        if (cmd_id[0] && _sat_seen_or_add(cmd_id, env["type"] | "", from)) return;  // ja' repassado -> descarta
        int ttl = env["ttl"] | 0;
        if (ttl <= 0) return;
        // "rr" (TON->TON): repassa mesmo vizinhos — o direto pode ter falhado; o destino descarta a copia (cmd_id).
        if (!(env["rr"] | 0) && _lora_vizinhos(from, to)) return;   // origem e destino se falam direto: repasse seria copia
        const char* nh = _lora_next_hop(to);
        if (!nh || !nh[0] || _lora_mac_eq(nh, myMac.c_str())) return;
        Serial.printf("[LORA-GW] FORWARD to=%s nh=%s ttl=%d->%d\\n", to, nh, ttl, ttl - 1);
        _lora_forward(env, ttl - 1);
        return;
    }
    if (!from[0]) {
        Serial.println("[LORA-GW] envelope sem 'from' — descartado");
        return;
    }
    // ANTI-DUPLICACAO: a mesma mensagem pode chegar 2x (original + repasse de uma TON que a
    // escutou; ou o satelite re-enviando o ack de um comando repassado). Hash do envelope SEM o
    // "ttl" (o unico campo que o repasse muda) e sem o "ts" (o ack re-enviado pelo satelite traz
    // outro ts); copia identica em 10 s nao e' publicada de novo. O ts volta ao envelope depois.
    {
        env.remove("ttl");
        const bool _temTs = env.containsKey("ts");
        const unsigned long _tsv = env["ts"] | 0UL;
        env.remove("ts");
        char _hb[700];
        size_t _hn = serializeJson(env, _hb, sizeof(_hb));
        if (_temTs) env["ts"] = _tsv;
        uint32_t _h = 2166136261u;
        for (size_t _i = 0; _i < _hn; _i++) _h = (_h ^ (uint8_t)_hb[_i]) * 16777619u;
        static uint32_t _gh[16] = {0};
        static unsigned long _gt[16] = {0};
        static int _gi = 0;
        unsigned long _agora = millis();
        for (int _i = 0; _i < 16; _i++) {
            if (_gt[_i] && _gh[_i] == _h && _agora - _gt[_i] < 10000UL) {
                Serial.printf("[LORA-GW] copia descartada from=%s type=%s\\n", from, (const char*)(env["type"] | ""));
                return;
            }
        }
        _gh[_gi] = _h; _gt[_gi] = _agora ? _agora : 1; _gi = (_gi + 1) % 16;
    }
    _poll_note_activity(from);  // frame do alvo (pollresp/data/status) -> estende a janela

    const char* type = env["type"] | "";

    // MESTRE-PUXA: resposta de conclusao do POLL. O satellite ja' mandou a
    // telemetria em envelopes "data" (republicados acima/abaixo); este "pollresp"
    // so' diz "terminei, req_id=X". O orquestrador casa pelo req_id (ignora se nao
    // estava esperando esse req_id) e avanca pro proximo satellite. No fallback
    // autonomo _gw_poll_match e' stub (retorna false) -> cai e e' ignorado.
    if (strcmp(type, "pollresp") == 0) {
        const char* req_id = env["cmd_id"] | "";
        if (_gw_poll_match(req_id, from)) {
            Serial.printf("[LORA-GW] POLLRESP req_id=%s de %s — satellite respondeu, avancando\\n",
                          req_id, from);
        } else {
            Serial.printf("[LORA-GW] POLLRESP req_id=%s de %s ignorado (nao esperado)\\n",
                          req_id, from);
        }
        return;
    }

    // ACK do satellite — libera pendente e publica em <BASE>/satellite/<from>/cmd/ack
    if (!type[0] || strcmp(type, "ack") == 0) {
        const char* cmd_id = env["cmd_id"] | "";
        int idx = _pending_find(cmd_id);
        if (idx >= 0) {
            Serial.printf("[LORA-GW] ACK recebido cmd_id=%s slot=%d apos %d tentativas\\n",
                          cmd_id, idx, _loraPending[idx].attempts);
            _pending_release(idx);
        }
        _poll_pedir_confirmacao(from);  // POLL logo apos o comando: traz o retorno (entradas)
        char topic[200];
        snprintf(topic, sizeof(topic), "%s/satellite/%s/cmd/ack", MQTT_TOPIC_BASE, from);
        char ack_buf[400];
        const char* status = env["status"] | "ok";
        const char* msg = env["msg"] | "";
        unsigned long ts = env["ts"] | 0UL;
        snprintf(ack_buf, sizeof(ack_buf),
                 "{\\"cmd_id\\":\\"%s\\",\\"status\\":\\"%s\\",\\"msg\\":\\"%s\\",\\"ts\\":%lu}",
                 cmd_id, status, msg, ts);
        mqtt_publish_raw(topic, ack_buf);
        return;
    }

    // Telemetria — re-publica em <BASE>/satellite/<from>/<subtopic>
    if (strcmp(type, "data") == 0) {
        const char* subtopic = env["subtopic"] | "";
        if (!subtopic[0]) return;
        char topic[200];
        snprintf(topic, sizeof(topic), "%s/satellite/%s/%s", MQTT_TOPIC_BASE, from, subtopic);
        char payload_buf[600];
        JsonVariant payload = env["payload"];  // mutavel (env nao e' const) p/ carimbar a hora
        if (payload.isNull()) return;
        // CARIMBO de hora no gateway (mesmo motivo do binario): so' se sincronizou e
        // se o payload e' objeto. Sobrescreve um "timestamp":0 que o satelite mande.
        {
            time_t _tnow = time(nullptr);
            if (_tnow > 1700000000 && payload.is<JsonObject>()) payload["timestamp"] = (long)_tnow;
        }
        size_t n = serializeJson(payload, payload_buf, sizeof(payload_buf));
        if (n > 0) mqtt_publish_raw(topic, payload_buf);
        return;
    }

    // Heartbeat/status do satellite — publica em <BASE>/satellite/<from>/status (retain)
    if (strcmp(type, "status") == 0) {
        JsonVariantConst payload = env["payload"];
        ${gwOrchestrate ? `// DESCOBERTA DINAMICA: satelite que anuncia "poll":1 com MAC novo
        // entra na fila de polling (sem precisar do MAC no diagrama).
        if (!payload.isNull() && ((payload["poll"] | 0) == 1)) _poll_add(from, "");
        ` : ``}char topic[200];
        snprintf(topic, sizeof(topic), "%s/satellite/%s/status", MQTT_TOPIC_BASE, from);
        char status_buf[400];
        if (payload.isNull()) {
            // Sem payload aninhado: re-serializa envelope inteiro
            size_t n = serializeJson(env, status_buf, sizeof(status_buf));
            if (n > 0) mqtt_publish_raw(topic, status_buf);
        } else {
            size_t n = serializeJson(payload, status_buf, sizeof(status_buf));
            if (n > 0) mqtt_publish_raw(topic, status_buf);
        }
        return;
    }
}
`;
        } else {
            // Modo legado: TX simples sem roteamento, mantém comportamento antigo.
            cpp += `
// Modo legacy: trata payload LoRa como comando local direto.
static void lora_handle_rx(const char* raw) {
    if (!raw || !*raw) return;
    process_command(raw);
}
`;
        }
        return cpp;
    }

    // ============================================================
    // MESTRE-PUXA — Orquestrador de polling do GATEWAY.
    // ----------------------------------------------------------------
    // Gera a tabela de satelites a pollar (do grafo, via spec.poll_targets) + a
    // maquina de estados round-robin: envia POLL(req_id) pra UM satelite por vez,
    // espera POLLRESP(req_id) ate POLL_TIMEOUT_MS, casa pelo req_id, republica o
    // que chegou (os "data" ja' foram tratados em lora_handle_rx) e avanca. Apos
    // POLL_MAX_TIMEOUTS seguidos marca o satelite offline e segue. So' um satelite
    // transmite por vez -> sem colisao. O POLL roteia pela malha (to=mac + ttl).
    // O orquestrador so' transmite com o canal de COMANDO livre (_pending_count==0):
    // comando tem prioridade. Os 3s de timeout ja' cobrem os saltos multi-hop.
    // ============================================================
    _genGatewayOrchestrator(spec) {
        const cEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        const targets = spec.poll_targets || [];
        const seedCalls = targets.map(t =>
            `    _poll_add("${cEsc(t.mac)}", "${cEsc(t.name || '')}");`).join('\n');
        return `
// ===== MESTRE-PUXA: orquestrador de polling (round-robin, alvos DINAMICOS) =====
#define POLL_TIMEOUT_MS    10000UL  // janela de espera por POLLRESP. Cobre a resposta
                                     // COMPLETA do satelite: leitura + N frames de
                                     // telemetria (1 por device) + pollresp, cada um
                                     // com airtime LoRa + CSMA (~1.7s/frame medido).
                                     // _poll_note_activity ESTENDE a cada frame do alvo,
                                     // entao o timeout so' dispara se o satelite ficar
                                     // MUDO por 10s (morto), nao por demorar a terminar.
#define POLL_MAX_TIMEOUTS  3        // N timeouts seguidos -> marca satelite offline
#define POLL_GAP_MS        200UL    // respiro entre o fim de um poll e o proximo TX
#define POLL_MIN_INTERVAL_MS ${spec.poll_pivo ? '30000UL' : '60000UL'} // cadencia minima por alvo (60 s; 30 s com satelite de PIVO: posicao/estado na tela mais rapido):
                                     // o satelite zera o acumulador a cada POLL, entao espacar
                                     // os polls garante uma janela cheia de amostras (METER_CYCLE_MS)
                                     // e media com a MESMA qualidade do push antigo.
#define POLL_MAX_TARGETS   16        // teto de satelites polláveis (diagrama + descobertos)

// Lista de alvos MUTAVEL: semeada pelos alvos do diagrama (se houver) e CRESCE
// com descoberta dinamica (heartbeat "poll":1).
typedef struct { char mac[20]; char name[24]; } PollTarget;
static PollTarget    _poll_targets[POLL_MAX_TARGETS];
static int           _poll_n = 0;     // alvos ativos

static int  _poll_idx      = -1;      // indice do satelite POLLado por ultimo
static bool _poll_waiting  = false;   // true enquanto espera POLLRESP
static char _poll_req_id[16] = {0};   // req_id do POLL em voo
static unsigned long _poll_deadline = 0;
static unsigned long _poll_next_ms  = 0;
static uint32_t _poll_seq   = 0;
static uint8_t  _poll_timeouts[POLL_MAX_TARGETS];  // timeouts seguidos por satelite
static bool     _poll_online[POLL_MAX_TARGETS];    // estado de presenca conhecido
static unsigned long _poll_last_ms[POLL_MAX_TARGETS]; // millis do ultimo POLL (0=nunca)

// POLL DE CONFIRMACAO: o satelite manda a mudanca das entradas na hora, mas esse frame
// colide com o resto do comando (ack, pulso "rN off") no canal half-duplex e se perde —
// o retorno so' chegava no proximo POLL (ate' 1 min). Depois de cada ACK de comando o
// gateway agenda um POLL daquele satelite POLL_CONFIRMA_MS depois (fora da cadencia):
// a resposta traz as entradas ja' atualizadas. Cada ACK novo (ex.: o do "off") re-agenda.
#define POLL_CONFIRMA_MS   3000UL
static unsigned long _poll_confirma_em[POLL_MAX_TARGETS]; // 0 = nada agendado
static void _poll_pedir_confirmacao(const char* mac) {
    for (int i = 0; i < _poll_n; i++) {
        if (_lora_mac_eq(_poll_targets[i].mac, mac)) {
            _poll_confirma_em[i] = millis() + POLL_CONFIRMA_MS;
            if (!_poll_confirma_em[i]) _poll_confirma_em[i] = 1;
            return;
        }
    }
}

// Adiciona um alvo (se novo e ha espaco). Semeia o diagrama E a descoberta
// dinamica: ao ouvir o heartbeat de um satelite pollável (status "poll":1) com
// MAC novo, o gateway passa a pollá-lo — sem precisar do MAC no diagrama (como o
// push antigo, que aprendia o 'from' em runtime). Retorna true se adicionou.
static bool _poll_add(const char* mac, const char* name) {
    if (!mac || !mac[0]) return false;
    for (int i = 0; i < _poll_n; i++)
        if (_lora_mac_eq(_poll_targets[i].mac, mac)) return false;  // ja' na lista
    if (_poll_n >= POLL_MAX_TARGETS) { Serial.println("[LORA-GW] poll: lista cheia"); return false; }
    strncpy(_poll_targets[_poll_n].mac, mac, sizeof(_poll_targets[0].mac) - 1);
    _poll_targets[_poll_n].mac[sizeof(_poll_targets[0].mac) - 1] = 0;
    strncpy(_poll_targets[_poll_n].name, (name && name[0]) ? name : mac, sizeof(_poll_targets[0].name) - 1);
    _poll_targets[_poll_n].name[sizeof(_poll_targets[0].name) - 1] = 0;
    _poll_timeouts[_poll_n] = 0; _poll_online[_poll_n] = false; _poll_last_ms[_poll_n] = 0; _poll_confirma_em[_poll_n] = 0;
    Serial.printf("[LORA-GW] alvo de poll +%s (%s) total=%d\\n",
                  mac, _poll_targets[_poll_n].name, _poll_n + 1);
    _poll_n++;
    return true;
}

// Semeia os alvos vindos do DIAGRAMA (pode ser 0 — descoberta dinamica supre).
static void _poll_seed_init() {
${seedCalls}
}

// Publica presenca do satelite (online/offline) em <BASE>/satellite/<mac>/status.
static void _poll_publish_presence(int idx, bool online) {
    char topic[200];
    snprintf(topic, sizeof(topic), "%s/satellite/%s/status", MQTT_TOPIC_BASE, _poll_targets[idx].mac);
    char buf[200];
    snprintf(buf, sizeof(buf),
             "{\\"online\\":%s,\\"source\\":\\"poll\\",\\"ts\\":%lu}",
             online ? "true" : "false", (unsigned long)(millis()/1000));
    mqtt_publish_raw(topic, buf);
}

// Monta e envia o POLL pro satelite idx. 'to' = MAC final; roteia pela malha
// (_lora_next_hop + ttl). req_id curto ("p<seq>") correlaciona a resposta.
static void _poll_send(int idx) {
    snprintf(_poll_req_id, sizeof(_poll_req_id), "p%lu", (unsigned long)(++_poll_seq));
    String myMac = WiFi.macAddress();
    char env[200];
    int n = snprintf(env, sizeof(env),
        "{\\"to\\":\\"%s\\",\\"from\\":\\"%s\\",\\"cmd_id\\":\\"%s\\",\\"type\\":\\"poll\\",\\"ttl\\":%d,\\"ts\\":%lu}",
        _poll_targets[idx].mac, myMac.c_str(), _poll_req_id, LORA_DEFAULT_TTL,
        (unsigned long)(millis()/1000));
    if (n <= 0 || n >= (int)sizeof(env)) { Serial.println("[LORA-GW] POLL envelope overflow"); return; }
    // Semeia o proprio POLL no dedup (chave cmd_id|type): se uma repetidora
    // re-emitir este POLL e o gateway ouvir de volta, o forward reconhece como
    // ja' visto e NAO re-repassa o proprio POLL (evita TX duplicado na malha).
    _sat_seen_or_add(_poll_req_id, "poll", myMac.c_str());
    Serial.printf("[LORA-GW] POLL -> %s (%s) req_id=%s\\n",
                  _poll_targets[idx].mac, _poll_targets[idx].name, _poll_req_id);
    // So' abre a janela de espera se o CSMA REALMENTE transmitiu. Se o canal
    // estava ocupado/overflow, _lora_safe_send devolve false: nao adianta esperar
    // POLLRESP de um POLL que nem saiu — agenda o proximo apos o respiro.
    if (_lora_safe_send(env)) {
        _poll_waiting  = true;
        _poll_deadline = millis() + POLL_TIMEOUT_MS;
        _poll_last_ms[idx] = millis();  // marca a cadencia so' quando o POLL saiu de fato
    } else {
        _poll_next_ms = millis() + POLL_GAP_MS;
    }
}

// Casa um POLLRESP recebido com o POLL em voo. So' aceita se: estamos esperando,
// o req_id bate E o 'from' e' o satelite que estamos pollando (ignora o resto).
// Em match: marca online, zera timeouts, libera a janela e agenda o proximo.
static bool _gw_poll_match(const char* req_id, const char* from) {
    if (!_poll_waiting || _poll_idx < 0 || _poll_idx >= _poll_n) return false;
    if (!req_id || !req_id[0] || strcmp(req_id, _poll_req_id) != 0) return false;
    if (!_lora_mac_eq(from, _poll_targets[_poll_idx].mac)) return false;  // resposta de outro no
    if (!_poll_online[_poll_idx]) {
        _poll_online[_poll_idx] = true;
        _poll_publish_presence(_poll_idx, true);
        Serial.printf("[LORA-GW] %s ONLINE (poll)\\n", _poll_targets[_poll_idx].mac);
    }
    _poll_timeouts[_poll_idx] = 0;
    _poll_waiting = false;
    _poll_next_ms = millis() + POLL_GAP_MS;  // respira antes do proximo TX
    return true;
}

// Qualquer frame recebido DO satelite que estamos pollando (data binario/JSON,
// status) prova que ele esta vivo e respondendo -> ESTENDE a janela de espera.
// Assim uma resposta multi-frame (varios devices) ou cold-start lento NAO dispara
// timeout falso: o timeout so' vale se o alvo ficar MUDO por POLL_TIMEOUT_MS.
static void _poll_note_activity(const char* from) {
    if (!_poll_waiting || _poll_idx < 0 || _poll_idx >= _poll_n) return;
    if (from && from[0] && _lora_mac_eq(from, _poll_targets[_poll_idx].mac))
        _poll_deadline = millis() + POLL_TIMEOUT_MS;
}

// Tick do orquestrador (chamado de lora_loop_tick). Avanca a maquina round-robin.
static void _gw_poll_tick() {
    static bool _seeded = false;
    if (!_seeded) { _seeded = true; _poll_seed_init(); }  // alvos do diagrama (1x)
    if (_poll_n <= 0) return;  // sem alvos ainda (nem diagrama nem descoberto) -> idle
    unsigned long now = millis();
    // Comando tem prioridade: nao POLLa enquanto ha cmd em voo (evita colisao no
    // canal half-duplex). O retry do cmd ja' e' gerido acima no lora_loop_tick.
    if (_pending_count() > 0) return;

    if (_poll_waiting) {
        if ((long)(now - _poll_deadline) < 0) return;  // ainda dentro da janela
        // TIMEOUT: nenhum POLLRESP casou em POLL_TIMEOUT_MS.
        if (_poll_idx >= 0 && _poll_idx < _poll_n) {
            if (_poll_timeouts[_poll_idx] < 255) _poll_timeouts[_poll_idx]++;
            Serial.printf("[LORA-GW] POLL timeout %s (%u/%d) req_id=%s\\n",
                          _poll_targets[_poll_idx].mac, _poll_timeouts[_poll_idx],
                          POLL_MAX_TIMEOUTS, _poll_req_id);
            if (_poll_timeouts[_poll_idx] >= POLL_MAX_TIMEOUTS && _poll_online[_poll_idx]) {
                _poll_online[_poll_idx] = false;
                _poll_publish_presence(_poll_idx, false);
                Serial.printf("[LORA-GW] %s OFFLINE apos %d timeouts\\n",
                              _poll_targets[_poll_idx].mac, POLL_MAX_TIMEOUTS);
            }
        }
        _poll_waiting = false;
        _poll_next_ms = now + POLL_GAP_MS;
        return;
    }

    // Canal livre e nao esperando: agenda o proximo satelite (round-robin).
    if ((long)(now - _poll_next_ms) < 0) return;  // respiro entre polls
    // POLL de confirmacao vencido tem prioridade (retorno do comando).
    for (int i = 0; i < _poll_n; i++) {
        if (_poll_confirma_em[i] && (long)(now - _poll_confirma_em[i]) >= 0) {
            _poll_confirma_em[i] = 0;
            Serial.printf("[LORA-GW] POLL de confirmacao (apos comando) -> %s\\n", _poll_targets[i].mac);
            _poll_idx = i;
            _poll_send(i);
            return;
        }
    }
    // Cadencia minima por alvo: nao re-POLLa um satelite antes de POLL_MIN_INTERVAL_MS
    // (ele precisa acumular uma janela de amostras entre respostas — senao a media
    // degrada). Espera estrita pelo proximo da fila: como todos foram pollados em
    // sequencia, ficam "vencidos" por volta do mesmo instante.
    int _next = (_poll_idx + 1) % _poll_n;
    if (_poll_last_ms[_next] != 0 && (long)(now - _poll_last_ms[_next]) < (long)POLL_MIN_INTERVAL_MS) return;
    _poll_idx = _next;
    _poll_send(_poll_idx);
}
`;
    }

    // ============================================================
    // Modbus dinâmico — gerado a partir de DEVICE_MODELS do catálogo.
    // Suporta: func 0x03 (holding), 0x04 (input), 0x01 (coils), 0x05 (write coil).
    // DataTypes: U16, S16, U32, S32, COSFI, U32_SUM3 (Pextron).
    // ============================================================

    _genModbusH(spec) {
        return `#ifndef MODBUS_METER_H
#define MODBUS_METER_H
#include <stdint.h>

typedef void (*modbus_publish_fn)(const char* subtopic, const char* payload);

void modbus_init();

// Acumulacao + media. Chamar a cada READ_INTERVAL_MS (round-robin 1 device por call)
// Internamente cicla entre os devices.
void modbus_sample_one();

// Publica medias acumuladas e reseta contadores. Chamar a cada PUBLISH_INTERVAL_MS.
void modbus_publish_all(modbus_publish_fn publish);

// Wrapper legado: faz sample de todos e publica imediatamente (sem media).
void modbus_read_all(modbus_publish_fn publish);

// SOE: drena a fila de eventos dos devices que expoem buffer (chave 'eventos' no catalogo).
// Publica cada evento CRU no subtopico "evt". Chamar a cada EVT_POLL_MS.
void modbus_events_poll(modbus_publish_fn publish);

// Executa comando BO (write coil). device_name do catalogo, cmd_id conforme bo_map.
bool modbus_exec_command(const char* device_name, const char* cmd_id, int addr = 0, int32_t valor = 0, bool tem_valor = false);
${spec.controle_ufv ? `
// Controle pelo MED: rele o registrador do setpoint recem-escrito (R5).
// 1 = confere; -2 = diverge (*lido); 2 = sem read-back p/ esse modelo/leitura falhou.
int modbus_readback_sp(const char* device_name, const char* cmd_id, int addr, int32_t valor, int32_t* lido);
` : ''}
#endif
`;
    }

    _genModbusCpp(spec) {
        const devs = (spec.rs485_devices || []).filter(d => d.catalog_device);
        // Pivo: o encoder (posicao do pivo) entrega cada leitura boa para a sequencia local.
        this._pivoEnc = !!(spec.pivo && spec.has_relays);

        let cpp = `#include "modbus_meter.h"
#include "hal.h"
#include "config.h"
#include "diag.h"
#include "mqtt.h"   // mqtt_loop() chamado entre blocos pra nao bloquear keepalive
#include <ModbusMaster.h>
#include <ArduinoJson.h>
#include <string.h>
#include <math.h>
#include <time.h>

static ModbusMaster _mb;
static HardwareSerial _rs485(RS485_UART_NUM);
${this._pivoEnc && devs.some(d => d.type === 'encoder') ? 'extern void pivo_encoder_bruto(float bruto);   // pivo: src/pivo.cpp\n' : ''}
// NOTA: ModbusMaster usa ku16MBResponseTimeout = 2000ms como static const compilada
// na lib — nao expoe setter runtime. Timeout fica em 2s (folgado pra Sungrow).
// Refator pra ajustar exige trocar a lib (ex: eModbus) — fora deste escopo.

// preTx: garante TX anterior 100% drenado (flush) antes de comutar DE/RE pra TX.
// Sem o flush, bytes do envio anterior ainda no shift register UART podem ecoar
// pelo RX e o ModbusMaster os interpreta como inicio de resposta -> rc=0xE0
// (ku8MBInvalidSlaveID). Delay de 1ms (vs 500us anterior) e' folga pro driver
// MAX485 — necessario em variantes com optoacoplador/isolacao.
static void _preTx()  {
    _rs485.flush();
    digitalWrite(RS485_DIR, HIGH);
    delayMicroseconds(1000);
}
// postTx: mantem TX habilitado por 1ms apos enviar pra ultimo bit nao ser truncado,
// depois libera linha pro slave responder.
static void _postTx() {
    delayMicroseconds(1000);
    digitalWrite(RS485_DIR, LOW);
}

// _select: prepara a proxima transacao Modbus.
// CRITICO: drena buffer RX antes de cada nova requisicao. Bytes residuais (eco
// de transacao anterior OU resposta atrasada de outro slave no barramento)
// contaminam o frame proximo. Sem drain, ModbusMaster ve o byte residual como
// slave ID da resposta e retorna 0xE0 mesmo com o frame real chegando depois.
static inline void _select(uint8_t addr) {
    while (_rs485.available()) _rs485.read();
    _mb.begin(addr, _rs485);
    _mb.preTransmission(_preTx);
    _mb.postTransmission(_postTx);
}

// Decodifica 2 regs 16-bit como IEEE 754 float (32-bit). Usado por dataType='FLOAT'.
static inline float _u32_to_float(uint16_t hi, uint16_t lo) {
    uint32_t u = ((uint32_t)hi << 16) | (uint32_t)lo;
    float f;
    memcpy(&f, &u, sizeof(float));
    return f;
}

// 10^e por inteiro (e pode ser negativo). Evita pull de powf; deterministico em FPU/no-FPU.
static inline float _pow10i(int e){ float r=1.0f; if(e>=0){ for(int i=0;i<e;i++) r*=10.0f; } else { for(int i=0;i<-e;i++) r/=10.0f; } return r; }

// Timestamp formatado "DD/MM/YYYY HH:MM:SS" no timezone local (configurado via configTime).
// Fallback "0" (epoch zero) se o relogio nao estiver sincronizado.
static String _format_timestamp_str() {
    time_t now = time(nullptr);
    if (now < 1700000000) return String("0");
    struct tm* t = localtime(&now);
    char buf[24];
    sprintf(buf, "%02d/%02d/%04d %02d:%02d:%02d",
            t->tm_mday, t->tm_mon + 1, t->tm_year + 1900,
            t->tm_hour, t->tm_min, t->tm_sec);
    return String(buf);
}

// Mapeia codigo de work_state Sungrow -> texto (mesmo do UFV-SOLAR_POWER)
static const char* _work_state_text(uint16_t s) {
    switch (s) {
        case 0x0000: return "Run";
        case 0x8000: return "Stop";
        case 0x1300: return "Key Stop";
        case 0x1500: return "Emergency Stop";
        case 0x1400: return "Standby";
        case 0x1200: return "Initial Standby";
        case 0x1600: return "Starting";
        case 0x9100: return "Alarm Run";
        case 0x8100: return "Derating Run";
        case 0x8200: return "Dispatch Run";
        case 0x5500: return "Fault";
        case 0x2500: return "Communication Fault";
        case 0x1111: return "Uninitialized";
        default:     return "Unknown";
    }
}

void modbus_init() {
    pinMode(RS485_DIR, OUTPUT);
    digitalWrite(RS485_DIR, LOW);
    _rs485.begin(RS485_BAUD, RS485_CONFIG, UART1_RX, UART1_TX);
    Serial.printf("[RS485] TX=%d RX=%d DIR=%d %d baud\\n",
                  UART1_TX, UART1_RX, RS485_DIR, RS485_BAUD);
}

`;

        if (devs.length === 0) {
            cpp += `void modbus_sample_one() {}
void modbus_publish_all(modbus_publish_fn) {}
void modbus_read_all(modbus_publish_fn) {}
void modbus_events_poll(modbus_publish_fn) {}
bool modbus_exec_command(const char*, const char*, int, int32_t, bool) { return false; }
${spec.controle_ufv ? 'int modbus_readback_sp(const char*, const char*, int, int32_t, int32_t*) { return 2; }\n' : ''}`;
            return cpp;
        }

        // Um bloco de codigo por device (+ poll de evento, se o catalogo expuser buffer)
        devs.forEach((dev, idx) => {
            cpp += this._genDeviceReader(dev, idx);
            cpp += this._genDeviceEventPoll(dev, idx);
        });

        // Pivo (NEXON-103): leitura IMEDIATA do encoder para a calibracao ("pivo encler" faz 5 seguidas).
        // Fura o cooldown (e' pedido do operador) e diz se a leitura foi boa; o valor chega ao pivo
        // pelo pivo_encoder_bruto() de sempre.
        {
            const encIdx = this._pivoEnc ? devs.findIndex(d => d.type === 'encoder') : -1;
            if (encIdx >= 0) {
                cpp += `
bool pivo_encoder_amostrar() {
    _ds${encIdx}.cooldown_until = 0;
    int antes = _ds${encIdx}.samples;
    _sample_dev_${encIdx}();
    return _ds${encIdx}.samples != antes;
}
`;
            }
        }

        // Agenda por tipo (catalogo leituras_min) ou, sem nenhum intervalo, o rodizio de sempre (byte-identico)
        const _agenda = (typeof AgendaLeituraGen !== 'undefined') ? AgendaLeituraGen.plano(devs, 4000) : null;
        if (_agenda) {
            cpp += AgendaLeituraGen.gerar({ prefixo: '_ag', devs, cicloMs: 4000, fnSample: 'modbus_sample_one', fnPublish: 'modbus_publish_all',
                assinaturaPublish: 'modbus_publish_fn publish', sample: (i) => `_sample_dev_${i}()`, publish: (i) => `_publish_dev_${i}(publish)`,
                nome: (i) => devs[i].name || `dev${i}` });
        } else {
        // Round-robin sample: 1 device por chamada
        cpp += `
static int _rr_idx = 0;
static const int _dev_count = ${devs.length};

void modbus_sample_one() {
    switch (_rr_idx) {
`;
        devs.forEach((_, idx) => {
            cpp += `        case ${idx}: _sample_dev_${idx}(); break;\n`;
        });
        cpp += `    }
    _rr_idx = (_rr_idx + 1) % _dev_count;
}

void modbus_publish_all(modbus_publish_fn publish) {
    if (!publish) return;
`;
        devs.forEach((_, idx) => {
            cpp += `    _publish_dev_${idx}(publish);\n`;
        });
        cpp += `}`;
        }
        cpp += `

// Legado: sample todos + publica (sem media)
void modbus_read_all(modbus_publish_fn publish) {
    if (!publish) return;
`;
        devs.forEach((_, idx) => {
            cpp += `    _sample_dev_${idx}();\n    _publish_dev_${idx}(publish);\n`;
        });
        cpp += `}

// SOE: drena a fila de eventos de cada device que tem buffer no catalogo.
void modbus_events_poll(modbus_publish_fn publish) {
    if (!publish) return;
`;
        devs.forEach((dev, idx) => {
            if (dev.catalog_device && dev.catalog_device.eventos) {
                cpp += `    _evt_poll_dev_${idx}(publish);\n`;
            }
        });
        // FC 0x13 (SOFAR 1…40KTL): helper emitido so' se algum device usar (byte-identico p/ o resto).
        const usaFc13 = devs.some((d) => Object.values((d.catalog_device && d.catalog_device.bo_map) || {})
            .some((m) => m && (Number(m.func) === 0x13 || (Array.isArray(m.steps) && m.steps.some((st) => st && Number(st.func) === 0x13)))));
        if (usaFc13) {
            cpp += `}

// ---------------------------------------------------------------------------
// FC 0x13 — funcao PROPRIETARIA do SOFAR 1…40KTL (ex.: 33000TL-G2). O bloco de controle
// (0x1040…0x104F: modo/limite de potencia, liga-desliga…) so' aceita escrita do BLOCO
// INTEIRO: le com FC04, troca UMA palavra e regrava as 16 com 0x13 (sem byte count).
// Confirma relendo. ModbusMaster nao tem 0x13 → frame montado aqui, mesmo barramento.
// ---------------------------------------------------------------------------
static uint16_t _crc16_mb(const uint8_t* b, size_t n) {
    uint16_t c = 0xFFFF;
    for (size_t i = 0; i < n; i++) {
        c ^= b[i];
        for (uint8_t k = 0; k < 8; k++) c = (c & 1) ? (uint16_t)((c >> 1) ^ 0xA001) : (uint16_t)(c >> 1);
    }
    return c;
}

static bool _mb_rmw13(uint8_t slave, uint16_t start, uint8_t count, uint8_t idx, uint16_t value) {
    if (count == 0 || count > 32 || idx >= count) return false;
    uint16_t w[32];
    if (_mb.readInputRegisters(start, count) != _mb.ku8MBSuccess) return false;
    for (uint8_t i = 0; i < count; i++) w[i] = _mb.getResponseBuffer(i);
    if (w[idx] == value) return true;              // ja' esta' no valor pedido
    w[idx] = value;
    uint8_t f[6 + 64 + 2];
    f[0] = slave; f[1] = 0x13; f[2] = (uint8_t)(start >> 8); f[3] = (uint8_t)start;
    f[4] = 0; f[5] = count;
    for (uint8_t i = 0; i < count; i++) { f[6 + 2 * i] = (uint8_t)(w[i] >> 8); f[7 + 2 * i] = (uint8_t)w[i]; }
    size_t n = 6 + 2 * count;
    uint16_t crc = _crc16_mb(f, n);
    f[n] = (uint8_t)crc; f[n + 1] = (uint8_t)(crc >> 8);
    delay(30);
    while (_rs485.available()) _rs485.read();
    _preTx();
    _rs485.write(f, n + 2);
    _rs485.flush();
    _postTx();
    // Resposta: o protocolo nao documenta o formato (provavel eco de 8 bytes). Aceita
    // qualquer coisa que nao seja excecao (0x93) e CONFIRMA pela releitura do bloco.
    uint8_t r[8]; size_t got = 0; unsigned long t0 = millis();
    while (millis() - t0 < 1500 && got < sizeof(r)) {
        if (_rs485.available()) r[got++] = (uint8_t)_rs485.read(); else delay(2);
    }
    if (got >= 2 && r[0] == slave && r[1] == 0x93) {
        Serial.printf("[CMD] FC13 slave %u: excecao %u", slave, got >= 3 ? r[2] : 0); Serial.println();
        return false;
    }
    delay(150);
    _select(slave);
    if (_mb.readInputRegisters(start, count) != _mb.ku8MBSuccess) return false;
    bool ok = _mb.getResponseBuffer(idx) == value;
    Serial.printf("[CMD] FC13 slave %u reg 0x%04X = 0x%04X -> %s", slave, start + idx, value, ok ? "OK" : "nao confirmou"); Serial.println();
    return ok;
}
`;
            cpp += `
bool modbus_exec_command(const char* device_name, const char* cmd_id, int addr, int32_t valor, bool tem_valor) {
    if (!device_name || !cmd_id) return false;
`;
        } else {
        cpp += `}

bool modbus_exec_command(const char* device_name, const char* cmd_id, int addr, int32_t valor, bool tem_valor) {
    if (!device_name || !cmd_id) return false;
`;
        }
        devs.forEach((dev) => {
            const bo = (dev.catalog_device && dev.catalog_device.bo_map) || {};
            const cmds = Object.entries(bo);
            if (cmds.length === 0) return;
            cpp += `    if (strcmp(device_name, "${this._escStr(dev.name)}") == 0 && (addr == 0 || addr == ${Number(dev.modbus_address) || 0})) {\n`;
            cpp += `        _select(${dev.modbus_address});\n`;
            // Handshake PRE-COMANDO (port do V1, 03/12/2026 — GYN COMERCIO, URP6000 na TON4v2).
            // Relés DNP3 com auto-reconhecimento Modbus (URP6000) só respondem em Modbus logo
            // após a leitura do registro de identificação; sem isso o write cai fora da janela.
            {
                const hsCmd = dev.catalog_device && dev.catalog_device.handshake;
                if (hsCmd) {
                    const hfn = hsCmd.func === 0x04 ? 'readInputRegisters' : 'readHoldingRegisters';
                    cpp += `        _mb.${hfn}(${hsCmd.register}, ${hsCmd.count}); delay(30);  // handshake auto-Modbus\n`;
                    cpp += `        while (_rs485.available()) _rs485.read();  // drena eco do handshake\n`;
                }
            }
            // Helper: emite UMA chamada Modbus pra um "step" do bo_map
            // Step pode ser:
            //   { func: 0x05, coil: NNN }          -> writeSingleCoil
            //   { func: 0x06, register: NNN, value: V } -> writeSingleRegister
            //   { func: 0x0F, addr: NNN, count: C, value: V } -> writeMultipleCoils
            //       (DPC double-bit, ex: CB-1 do 7SR5: value 1=Off/abre, 2=On/fecha;
            //        bits vao no transmit buffer, LSB = primeiro coil)
            // Retorna o trecho cpp com "if (!_mb.writeXxx(...)) return false;"
            const emitStep = (step) => {
                const sFunc = step.func || 0x06;
                if (sFunc === 0x05) {
                    if (step.coil === undefined) {
                        console.warn(`[gen] step func 0x05 exige 'coil'`);
                        return null;
                    }
                    return `            if (_mb.writeSingleCoil(${step.coil}, true) != _mb.ku8MBSuccess) return false;\n`;
                } else if (sFunc === 0x06) {
                    if (step.register === undefined) {
                        console.warn(`[gen] step func 0x06 exige 'register'`);
                        return null;
                    }
                    const v = this._valorExpr(step.value, 1);
                    return `            if (_mb.writeSingleRegister(${step.register}, ${v}) != _mb.ku8MBSuccess) return false;\n`;
                } else if (sFunc === 0x10) {
                    // FC16: escreve N registradores de uma vez (ponto SunSpec de 2 palavras, ex. S32).
                    // { func: 0x10, register: R, values: [v0, v1, ...] } — valores aceitam "$valor_hi"/"$valor_lo".
                    if (step.register === undefined || !Array.isArray(step.values) || step.values.length === 0) {
                        console.warn(`[gen] step func 0x10 exige register e values[]`);
                        return null;
                    }
                    let out = '';
                    step.values.forEach((val, i) => { out += `            _mb.setTransmitBuffer(${i}, ${this._valorExpr(val, 0)});\n`; });
                    return out + `            if (_mb.writeMultipleRegisters(${step.register}, ${step.values.length}) != _mb.ku8MBSuccess) return false;\n`;
                } else if (sFunc === 0x13) {
                    // SOFAR: le o bloco (FC04), troca a palavra 'index' e regrava com 0x13
                    if (step.start === undefined || step.index === undefined || step.value === undefined) {
                        console.warn(`[gen] step func 0x13 exige start/index/value`);
                        return null;
                    }
                    return `            if (!_mb_rmw13(${dev.modbus_address}, ${step.start}, ${Number(step.count) || 16}, ${step.index}, ${this._valorExpr(step.value, 0)})) return false;\n`;
                } else if (sFunc === 0x0F) {
                    if (step.addr === undefined) {
                        console.warn(`[gen] step func 0x0F exige 'addr'`);
                        return null;
                    }
                    const cnt = Number(step.count) || 2;
                    const bits = Number(step.value) || 1;
                    return `            _mb.setTransmitBuffer(0, ${bits});\n`
                         + `            if (_mb.writeMultipleCoils(${step.addr}, ${cnt}) != _mb.ku8MBSuccess) return false;\n`;
                }
                console.warn(`[gen] step func 0x${sFunc.toString(16)} nao suportada`);
                return null;
            };

            cmds.forEach(([cid, m]) => {
                // Caso 1: comando composto (multi-write sequencial). Usado por padroes
                // industriais Select-Before-Operate (SBO) — ex: Schneider P3 Object control,
                // que exige 2 writes (Select + Execute) pra disparar trip/close.
                // Formato: { steps: [ {func, ...}, {func, ...} ], delay_ms: 50 }
                if (Array.isArray(m.steps)) {
                    cpp += `        if (strcmp(cmd_id, "${this._escStr(cid)}") == 0) {\n`;
                    cpp += this._guardaValor(m);
                    const delayMs = m.delay_ms || 0;
                    let validSteps = 0;
                    m.steps.forEach((step, idx) => {
                        if (idx > 0 && delayMs > 0) {
                            cpp += `            delay(${delayMs});\n`;
                        }
                        const line = emitStep(step);
                        if (line) { cpp += line; validSteps++; }
                    });
                    if (validSteps > 0) {
                        cpp += `            return true;\n`;
                    } else {
                        cpp += `            return false;  // nenhum step valido\n`;
                    }
                    cpp += `        }\n`;
                    return;
                }

                // Caso 2: comando simples (1 write). Formato legado.
                const func = m.func || 0x05;
                if (func === 0x05) {
                    // Write Single Coil. Sem coil = placeholder do catálogo (comando não
                    // vinculado a BO nessa instância) — pula (o vínculo é no editor IoT).
                    if (m.coil == null) {
                        console.warn(`[gen] bo_map ${cid}: sem coil (comando não vinculado a BO) — skip`);
                        return;
                    }
                    cpp += `        if (strcmp(cmd_id, "${this._escStr(cid)}") == 0) {\n`;
                    cpp += `            uint8_t rc = _mb.writeSingleCoil(${m.coil}, true);\n`;
                    cpp += `            if (rc != _mb.ku8MBSuccess) { delay(40); while (_rs485.available()) _rs485.read(); rc = _mb.writeSingleCoil(${m.coil}, true); }\n`;
                    // Coil de COMANDO por pulso (ex: URP6000 abre/fecha/reset): o relé arma na
                    // BORDA 0->1. Se a coil ficar em 1, o próximo comando não gera borda nova e
                    // nada acontece (e um 1 pendente dispara sozinho ao sair de LOCAL->REMOTO).
                    // Escrever 0 depois REARMA a coil. `hold:true` no cadastro desliga isso
                    // (coil de ESTADO, ex: acionar RL direto, que deve permanecer).
                    // rearm_ms: tempo coil=1 antes do 0 (default 3000; override por entrada).
                    // Em relés DNP3+auto-Modbus a saída segue o nível da coil até o teto
                    // T S TIME — o rearm_ms define na prática a duração do pulso físico.
                    // O write(0) é CRÍTICO (0 perdido = coil travada = bug de volta): re-faz o
                    // handshake (janela auto-Modbus pode expirar durante o delay) e tem retry.
                    if (m.hold !== true) {
                        const rearmMs = Number(m.rearm_ms) > 0 ? Number(m.rearm_ms) : 3000;
                        cpp += `            delay(${rearmMs});\n`;
                        const hsR = dev.catalog_device && dev.catalog_device.handshake;
                        if (hsR) {
                            const hfnR = hsR.func === 0x04 ? 'readInputRegisters' : 'readHoldingRegisters';
                            cpp += `            _mb.${hfnR}(${hsR.register}, ${hsR.count}); delay(30);\n`;
                            cpp += `            while (_rs485.available()) _rs485.read();\n`;
                        }
                        cpp += `            if (_mb.writeSingleCoil(${m.coil}, false) != _mb.ku8MBSuccess) {  // rearma coil de pulso\n`;
                        cpp += `                delay(40); while (_rs485.available()) _rs485.read();\n`;
                        cpp += `                _mb.writeSingleCoil(${m.coil}, false);\n`;
                        cpp += `            }\n`;
                    }
                    cpp += `            return rc == _mb.ku8MBSuccess;\n`;
                    cpp += `        }\n`;
                } else if (func === 0x06) {
                    // Write Single Register — Schneider via VI ou registro de comando direto
                    if (m.register === undefined) {
                        console.warn(`[gen] bo_map ${cid}: func 0x06 exige 'register' (cadastro do ${dev.name})`);
                        return;
                    }
                    const value = this._valorExpr(m.value, 1);
                    cpp += `        if (strcmp(cmd_id, "${this._escStr(cid)}") == 0) {\n`;
                    cpp += this._guardaValor(m);
                    cpp += `            return _mb.writeSingleRegister(${m.register}, ${value}) == _mb.ku8MBSuccess;\n`;
                    cpp += `        }\n`;
                } else if (func === 0x13) {
                    // SOFAR 1…40KTL: le bloco (FC04) + regrava inteiro com 0x13 (ver _mb_rmw13).
                    if (m.start === undefined || m.index === undefined || m.value === undefined) {
                        console.warn(`[gen] bo_map ${cid}: func 0x13 exige start/index/value (cadastro do ${dev.name})`);
                        return;
                    }
                    const cnt13 = Number(m.count) || 16;
                    cpp += `        if (strcmp(cmd_id, "${this._escStr(cid)}") == 0) {\n`;
                    cpp += this._guardaValor(m);
                    cpp += `            return _mb_rmw13(${dev.modbus_address}, ${m.start}, ${cnt13}, ${m.index}, ${this._valorExpr(m.value, 0)});\n`;
                    cpp += `        }\n`;
                } else if (func === 0x10) {
                    // Write Multiple Registers com palavras fixas (ex.: ABB Emax 2: reg 0 = [7,0] abre,
                    // [8,0] fecha, [1,0] trip reset). { func: 16, register: R, values: [...] }
                    if (m.register === undefined || !Array.isArray(m.values) || m.values.length === 0) {
                        console.warn(`[gen] bo_map ${cid}: func 0x10 exige register e values[] (cadastro do ${dev.name})`);
                        return;
                    }
                    cpp += `        if (strcmp(cmd_id, "${this._escStr(cid)}") == 0) {\n`;
                    cpp += this._guardaValor(m);
                    m.values.forEach((val, i) => { cpp += `            _mb.setTransmitBuffer(${i}, ${this._valorExpr(val, 0)});\n`; });
                    cpp += `            return _mb.writeMultipleRegisters(${m.register}, ${m.values.length}) == _mb.ku8MBSuccess;\n`;
                    cpp += `        }\n`;
                } else if (func === 0x0F) {
                    // Write Multiple Coils — DPC double-bit (CB-1 do 7SR5):
                    // value 1 = Off (bits 01, ABRE) | 2 = On (bits 10, FECHA).
                    if (m.addr === undefined) {
                        console.warn(`[gen] bo_map ${cid}: func 0x0F exige 'addr' (cadastro do ${dev.name})`);
                        return;
                    }
                    const cnt = Number(m.count) || 2;
                    const bits = Number(m.value) || 1;
                    cpp += `        if (strcmp(cmd_id, "${this._escStr(cid)}") == 0) {\n`;
                    cpp += `            _mb.setTransmitBuffer(0, ${bits});\n`;
                    cpp += `            return _mb.writeMultipleCoils(${m.addr}, ${cnt}) == _mb.ku8MBSuccess;\n`;
                    cpp += `        }\n`;
                } else {
                    console.warn(`[gen] bo_map ${cid}: func 0x${func.toString(16)} nao suportada (cadastro do ${dev.name})`);
                }
            });
            cpp += `        return false;\n    }\n`;
        });
        cpp += `    return false;
}
`;
        if (spec.controle_ufv) cpp += this._genReadbackSp(devs);
        return cpp;
    }

    // Read-back do setpoint (controle pelo MED, R5): rele o registrador do ULTIMO passo "$valor"
    // do bo_map (FC06 -> 1 palavra, FC16 hi/lo -> 2). Override no catalogo: bo_map.<sp>.readback =
    // { func: 3|4, register, words: 1|2 } ou false (registrador so' de escrita).
    _readbackDoSp(m) {
        if (!m || m.readback === false) return null;
        if (m.readback && typeof m.readback === 'object' && m.readback.register !== undefined) {
            return { func: Number(m.readback.func) === 4 ? 4 : 3, register: Number(m.readback.register), words: Number(m.readback.words) === 2 ? 2 : 1 };
        }
        const passos = Array.isArray(m.steps) ? m.steps : [m];
        for (let i = passos.length - 1; i >= 0; i--) {
            const st = passos[i];
            const f = st.func || (m.steps ? 0x06 : 0x05);
            if (f === 0x13) return { rmw: true };   // SOFAR: o proprio comando ja' rele e confere
            if (f === 0x06 && st.value === '$valor' && st.register !== undefined) return { func: 3, register: Number(st.register), words: 1 };
            if (f === 0x10 && Array.isArray(st.values) && st.values.join(',') === '$valor_hi,$valor_lo') return { func: 3, register: Number(st.register), words: 2 };
        }
        return null;
    }

    _genReadbackSp(devs) {
        let cpp = `
// Controle pelo MED (R5): confirma o setpoint relendo o registrador.
int modbus_readback_sp(const char* device_name, const char* cmd_id, int addr, int32_t valor, int32_t* lido) {
    if (!device_name || !cmd_id) return 2;
`;
        devs.forEach((dev) => {
            const bo = (dev.catalog_device && dev.catalog_device.bo_map) || {};
            const sps = ['sp_limite_pct', 'sp_q_pct'].filter((k) => bo[k]);
            if (dev.type !== 'inversor' || !sps.length) return;
            cpp += `    if (strcmp(device_name, "${this._escStr(dev.name)}") == 0 && (addr == 0 || addr == ${Number(dev.modbus_address) || 0})) {
`;
            sps.forEach((k) => {
                const rb = this._readbackDoSp(bo[k]);
                if (!rb) { cpp += `        if (strcmp(cmd_id, "${k}") == 0) return 2;   // sem read-back no catalogo
`; return; }
                if (rb.rmw) { cpp += `        if (strcmp(cmd_id, "${k}") == 0) { *lido = valor; return 1; }   // 0x13 ja' conferiu
`; return; }
                const fn = rb.func === 4 ? 'readInputRegisters' : 'readHoldingRegisters';
                const valorLido = rb.words === 2
                    ? `(int32_t)(((uint32_t)_mb.getResponseBuffer(0) << 16) | _mb.getResponseBuffer(1))`
                    : `(int32_t)(int16_t)_mb.getResponseBuffer(0)`;
                const igual = rb.words === 2 ? `*lido == valor` : `(uint16_t)*lido == (uint16_t)valor`;
                cpp += `        if (strcmp(cmd_id, "${k}") == 0) {
            delay(50);
            _select(${dev.modbus_address});
            if (_mb.${fn}(${rb.register}, ${rb.words}) != _mb.ku8MBSuccess) return 2;
            *lido = ${valorLido};
            return ${igual} ? 1 : -2;
        }
`;
            });
            cpp += `        return 2;
    }
`;
        });
        cpp += `    return 2;
}
`;
        return cpp;
    }

    // ========================================================================
    // SOE — buffer de eventos do relé (método privado IEC-103-like sobre Modbus).
    // Só gera se o catálogo do device tiver `eventos` (ver docs/IOT-SOE-EVENTOS-RELE.md).
    //
    // Mecanismo (7SR manual §6.1): EVENTCOUNT diz quantos eventos há na fila; ler o
    // registrador EVENT (qty EXATAMENTE 8) devolve o mais antigo e DÁ POP. Exceção 0x02
    // = fila vazia — é o fim normal da drenagem, NÃO é erro (não pode cair no back-off).
    //
    // O firmware publica o evento CRU (type/FUN/INF/timestamp/RT/F#/Meas); a tradução
    // FUN/INF -> função de proteção é do backend (dado curável, e é o que deixa o DNP3
    // plugar depois no mesmo modelo canônico).
    // ========================================================================
    _genDeviceEventPoll(dev, idx) {
        const cat = dev.catalog_device || {};
        const evt = cat.eventos;
        if (!evt || !evt.count || !evt.record) return '';
        const slave = dev.modbus_address;
        const topicName = `${dev.name || 'dev'}_${dev.modbus_address}`;
        const nameEsc = this._escStr(topicName);
        // catalog_id vai no payload: o mapa FUN/INF é POR MODELO (o do 7SR10 != o do
        // 7SR5111). Sem isso o backend não sabe qual tabela aplicar e rotula errado.
        const catIdEsc = this._escStr(String(dev.catalog_id || ''));
        const cntReg = Number(evt.count.reg) || 0;
        const recReg = Number(evt.record.reg) || 1;
        const qty = Number(evt.record.qty) || 8;
        const excVazio = Number(evt.excecao_vazio) || 2;

        return `
// ===== SOE (eventos) — ${dev.name} =====
static void _evt_emit_dev_${idx}(modbus_publish_fn publish, const uint8_t* b) {
    uint8_t type = b[0];
    if (type != 1 && type != 2 && type != 4) return;   // tipo desconhecido: ignora
    uint8_t fun = b[2], inf = b[3];
    uint16_t ms = 0; uint8_t mi = 0, ho = 0;
    int dpi = -1; long rt = -1, fnum = -1;
    bool hasMeas = false; float meas = 0.0f;
    if (type == 1) {
        dpi = b[4];
    } else if (type == 2) {
        dpi = b[4];
        rt   = (long)b[5]  | ((long)b[6]  << 8);
        fnum = (long)b[7]  | ((long)b[8]  << 8);
    } else { // type 4: Meas (R32.23, LSB first) nos bytes 4-7
        uint32_t u = (uint32_t)b[4] | ((uint32_t)b[5] << 8) | ((uint32_t)b[6] << 16) | ((uint32_t)b[7] << 24);
        memcpy(&meas, &u, sizeof(float)); hasMeas = true;
        rt   = (long)b[8]  | ((long)b[9]  << 8);
        fnum = (long)b[10] | ((long)b[11] << 8);
    }
    ms = (uint16_t)b[12] | ((uint16_t)b[13] << 8);   // ms L, ms H
    mi = b[14]; ho = b[15];
    bool hora_ok = !(mi & 0x80);      // MSB de Mi = hora invalida (relogio nao setado)
    bool dst     = (ho & 0x80) != 0;  // MSB de Ho = horario de verao
    uint8_t mins = mi & 0x7F, hrs = ho & 0x7F;

    char p[320]; int n = 0;
    n += snprintf(p + n, sizeof(p) - n,
        "{\\"dev\\":\\"${nameEsc}\\",\\"cat\\":\\"${catIdEsc}\\",\\"proto\\":\\"modbus_7sr\\""
        ",\\"type\\":%u,\\"fun\\":%u,\\"inf\\":%u"
        ",\\"ho\\":%u,\\"mi\\":%u,\\"ms\\":%u,\\"hora_ok\\":%s,\\"dst\\":%s,\\"ts_rx\\":%ld",
        type, fun, inf, hrs, mins, ms, hora_ok ? "true" : "false", dst ? "true" : "false",
        (long)time(nullptr));
    if (dpi  >= 0) n += snprintf(p + n, sizeof(p) - n, ",\\"dpi\\":%d", dpi);
    if (rt   >= 0) n += snprintf(p + n, sizeof(p) - n, ",\\"rt\\":%ld", rt);
    if (fnum >= 0) n += snprintf(p + n, sizeof(p) - n, ",\\"fault\\":%ld", fnum);
    if (hasMeas)   n += snprintf(p + n, sizeof(p) - n, ",\\"meas\\":%.3f", meas);
    snprintf(p + n, sizeof(p) - n, "}");

    Serial.printf("[EVT] ${nameEsc} t%u FUN=%u INF=%u %02u:%02u:%06.3f%s\\n",
                  type, fun, inf, hrs, mins, ms / 1000.0, hora_ok ? "" : " (HORA INVALIDA)");
    publish("evt", p);
}

// Drena a fila de eventos. Oportunista: se o rele nao responder, sai quieto (a
// telemetria ja loga falha; evento nao deve poluir nem entrar no back-off).
static void _evt_poll_dev_${idx}(modbus_publish_fn publish) {
    _select(${slave});
    _mb.clearResponseBuffer();
    if (_mb.readInputRegisters(${cntReg}, 1) != _mb.ku8MBSuccess) return;
    uint16_t cnt = _mb.getResponseBuffer(0);
    if (cnt == 0) return;
    Serial.printf("[EVT] ${nameEsc}: %u evento(s) no buffer\\n", (unsigned)cnt);
    for (int guard = 0; guard < 32; guard++) {   // teto: nunca travar o loop principal
        _select(${slave});
        _mb.clearResponseBuffer();
        uint8_t rc = _mb.readInputRegisters(${recReg}, ${qty});
        if (rc == 0x${excVazio.toString(16).padStart(2, '0')}) break;  // fila vazia = fim (NORMAL)
        if (rc != _mb.ku8MBSuccess) {
            Serial.printf("[EVT] ${nameEsc}: leitura de evento rc=0x%02X — aborta ciclo\\n", rc);
            break;
        }
        uint8_t b[16];
        for (int i = 0; i < 8; i++) {
            uint16_t r = _mb.getResponseBuffer(i);
            b[i * 2] = (uint8_t)(r >> 8); b[i * 2 + 1] = (uint8_t)(r & 0xFF);
        }
        _evt_emit_dev_${idx}(publish, b);
    }
}
`;
    }

    // SOE via TCP — espelho do _genDeviceEventPoll para devices TCP diretos (MBAP).
    // Mesmo mecanismo (EVENTCOUNT FC04 qty1 + EVENT FC04 qty8, excecao 2 = fila vazia),
    // transporte _modbus_tcp_read. Fila-vazia detectada via _tcp_last_exc (o helper nao
    // devolve o codigo no retorno); _tcp_quiet_exc suprime o log da excecao esperada.
    // So MBAP: rele atras de conversor rtu_tcp nao drena eventos (limitacao documentada).
    _genTcpDeviceEventPoll(inv, idx) {
        const cat = inv.catalog_device || {};
        const evt = cat.eventos;
        if (!evt || !evt.count || !evt.record) return '';
        const gw = inv.gateway || {};
        if (gw.mode === 'rtu_tcp') return '';
        const gwArgs = `"${gw.ip || ''}", ${gw.port || 502}, ${gw.timeout_ms || 2000}`;
        const slave = inv.modbus_address;
        const topicName = `${inv.name || 'dev'}_${inv.modbus_address}`;
        const nameEsc = this._escStr(topicName);
        const catIdEsc = this._escStr(String(inv.catalog_id || ''));
        const cntReg = Number(evt.count.reg) || 0;
        const recReg = Number(evt.record.reg) || 1;
        const qty = Number(evt.record.qty) || 8;
        const excVazio = Number(evt.excecao_vazio) || 2;

        return `
// ===== SOE (eventos) via TCP — ${inv.name} =====
static void _tcp_evt_emit_dev_${idx}(tcp_publish_fn publish, const uint8_t* b) {
    uint8_t type = b[0];
    if (type != 1 && type != 2 && type != 4) return;   // tipo desconhecido: ignora
    uint8_t fun = b[2], inf = b[3];
    uint16_t ms = 0; uint8_t mi = 0, ho = 0;
    int dpi = -1; long rt = -1, fnum = -1;
    bool hasMeas = false; float meas = 0.0f;
    if (type == 1) {
        dpi = b[4];
    } else if (type == 2) {
        dpi = b[4];
        rt   = (long)b[5]  | ((long)b[6]  << 8);
        fnum = (long)b[7]  | ((long)b[8]  << 8);
    } else { // type 4: Meas (R32.23, LSB first) nos bytes 4-7
        uint32_t u = (uint32_t)b[4] | ((uint32_t)b[5] << 8) | ((uint32_t)b[6] << 16) | ((uint32_t)b[7] << 24);
        memcpy(&meas, &u, sizeof(float)); hasMeas = true;
        rt   = (long)b[8]  | ((long)b[9]  << 8);
        fnum = (long)b[10] | ((long)b[11] << 8);
    }
    ms = (uint16_t)b[12] | ((uint16_t)b[13] << 8);   // ms L, ms H
    mi = b[14]; ho = b[15];
    bool hora_ok = !(mi & 0x80);      // MSB de Mi = hora invalida (relogio nao setado)
    bool dst     = (ho & 0x80) != 0;  // MSB de Ho = horario de verao
    uint8_t mins = mi & 0x7F, hrs = ho & 0x7F;

    char p[320]; int n = 0;
    n += snprintf(p + n, sizeof(p) - n,
        "{\\"dev\\":\\"${nameEsc}\\",\\"cat\\":\\"${catIdEsc}\\",\\"proto\\":\\"modbus_7sr\\""
        ",\\"type\\":%u,\\"fun\\":%u,\\"inf\\":%u"
        ",\\"ho\\":%u,\\"mi\\":%u,\\"ms\\":%u,\\"hora_ok\\":%s,\\"dst\\":%s,\\"ts_rx\\":%ld",
        type, fun, inf, hrs, mins, ms, hora_ok ? "true" : "false", dst ? "true" : "false",
        (long)time(nullptr));
    if (dpi  >= 0) n += snprintf(p + n, sizeof(p) - n, ",\\"dpi\\":%d", dpi);
    if (rt   >= 0) n += snprintf(p + n, sizeof(p) - n, ",\\"rt\\":%ld", rt);
    if (fnum >= 0) n += snprintf(p + n, sizeof(p) - n, ",\\"fault\\":%ld", fnum);
    if (hasMeas)   n += snprintf(p + n, sizeof(p) - n, ",\\"meas\\":%.3f", meas);
    snprintf(p + n, sizeof(p) - n, "}");

    Serial.printf("[EVT] ${nameEsc} t%u FUN=%u INF=%u %02u:%02u:%06.3f%s\\n",
                  type, fun, inf, hrs, mins, ms / 1000.0, hora_ok ? "" : " (HORA INVALIDA)");
    publish("evt", p);
}

// Drena a fila de eventos via MBAP. Oportunista: rele mudo = sai quieto (a telemetria
// ja loga falha; evento nao entra no back-off do sample).
static void _tcp_evt_poll_dev_${idx}(tcp_publish_fn publish) {
    uint16_t _cnt_r[1];
    // Quiet: rele sem 30001 no mapa (EVENTCOUNT) daria excecao logada a cada poll.
    _tcp_quiet_exc = true;
    bool _cntOk = _modbus_tcp_read(${gwArgs}, ${slave}, 0x04, ${cntReg}, 1, _cnt_r);
    _tcp_quiet_exc = false;
    if (!_cntOk) return;
    if (_cnt_r[0] == 0) return;
    Serial.printf("[EVT] ${nameEsc}: %u evento(s) no buffer\\n", (unsigned)_cnt_r[0]);
    for (int guard = 0; guard < 32; guard++) {   // teto: nunca travar o loop principal
        uint16_t _rec[${qty}];
        _tcp_quiet_exc = true;
        bool ok = _modbus_tcp_read(${gwArgs}, ${slave}, 0x04, ${recReg}, ${qty}, _rec);
        _tcp_quiet_exc = false;
        if (!ok) {
            if (_tcp_last_exc == 0x${excVazio.toString(16).padStart(2, '0')}) break;  // fila vazia = fim (NORMAL)
            Serial.printf("[EVT] ${nameEsc}: leitura de evento falhou (exc=0x%02X) — aborta ciclo\\n", _tcp_last_exc);
            break;
        }
        uint8_t b[16];
        for (int i = 0; i < 8; i++) {
            b[i * 2] = (uint8_t)(_rec[i] >> 8); b[i * 2 + 1] = (uint8_t)(_rec[i] & 0xFF);
        }
        _tcp_evt_emit_dev_${idx}(publish, b);
    }
}
`;
    }

    // Gera _sample_dev_<idx>() (acumula) e _publish_dev_<idx>(publish) (processa + reseta)
    _genDeviceReader(dev, idx) {
        const cat = dev.catalog_device;
        const blocks = cat.ai_blocks || [];
        // ModbusMaster tem buffer de resposta de 64 words — bloco AI maior que isso
        // trunca silenciosamente no RS485 (o TCP le ate 125). Catalogo compartilhado
        // entre transportes (ex: 7SR5111 tcp/rtu) deve manter blocos <= 64.
        blocks.forEach((b, i) => {
            if (b.count > 64) console.warn(`[gen] ${dev.name}: ai_block ${i} count=${b.count} > 64 (limite ModbusMaster RS485) — dividir o bloco no catalogo`);
        });
        // Aplica overrides do diagrama (props.current_scale_override / voltage_scale_override)
        // antes de processar o ai_map.
        const aiMap = this._applyScaleOverrides(cat.ai_map || {}, dev);
        const biBlock = cat.bi_block || null;
        const biMap = cat.bi_map || {};
        // Esquema NOVO de BI (bits esparsos): bi_blocks [{start,count,func}] +
        // bi_map {pid:{block,bit}} — igual ao caminho TCP. Quando presente, substitui
        // o legado bi_block/coil (que permanece intacto pra Pextron/7SR10).
        const biBlocksNew = Array.isArray(cat.bi_blocks) && cat.bi_blocks.length > 0 ? cat.bi_blocks : null;
        const biEntriesNew = biBlocksNew
            ? Object.entries(biMap)
                .filter(([, m]) => m.bit !== undefined && m.block !== undefined && m.block < biBlocksNew.length)
            : [];
        const scales = cat.scales || {};
        const topicName = `${dev.name || 'dev'}_${dev.modbus_address}`;
        const deviceName = this._escStr(topicName);

        const blockOffsets = [];
        let acc = 0;
        for (const b of blocks) { blockOffsets.push(acc); acc += b.count; }
        const totalRegs = Math.max(acc, 1);

        // Classificar campos por modo
        const avgFields = [];    // media das amostras
        const lastFields = [];   // ultimo valor
        const deltaFields = [];  // ultimo - primeiro

        const wordOrder = cat.word_order || 'high_first';

        for (const [pid, m] of Object.entries(aiMap)) {
            if (m.block === undefined || m.offset === undefined) continue;
            if (m.block >= blocks.length) continue;
            const base = blockOffsets[m.block];
            const i0 = base + m.offset;
            const scale = this._resolveScale(m.scale, scales);
            let decoder = this._decodeExpr(m.dataType || 'U16', 'buf', i0, scale, m, wordOrder);
            if (!decoder) continue;

            // Casa decimal por campo (espelha apply_factor). Aplicado ANTES do TP/TC.
            // O fator é o DELTA do expoente lido (reg35/36) vs o baseline já codificado
            // no `scale` fixo do catálogo. No ponto típico vale 1.0 -> diff vazio.
            if (m.decimal_src && cat.decimal_regs && !this._tpTcDisabled()) {
                const decVar = m.decimal_src === 'dpt' ? '_fDPT'
                             : m.decimal_src === 'dct' ? '_fDCT'
                             : m.decimal_src === 'dpq' ? '_fDPQ'
                             : null;
                if (decVar) decoder = `(${decoder}) * ${decVar}`;
            }
            // SIGN do M160 (reg 36 byte baixo: bit7=Pa bit6=Pb bit5=Pc bit4=Pt bit3=Qa bit2=Qb bit1=Qc bit0=Qt; 1 = negativo).
            // Valor = |raw| com o sinal do bit (funciona com registro em magnitude ou ja assinado).
            if (m.sign_bit != null && cat.decimal_regs && !this._tpTcDisabled()) {
                const _b = Number(m.sign_bit) | 0;
                decoder = `(((_lSIGN >> ${_b}) & 1) ? -fabsf(${decoder}) : fabsf(${decoder}))`;
            }

            // Aplica fator TP/TC quando configurado no campo (vide cat.tp_tc).
            // Replica comportamento das referências PlatformIO (M-160 LORA_TX_MODBUS,
            // PD666 EV-PD666_USR_MQTT). Variáveis _fTP/_fTC/_fatorEnergia são
            // computadas no início do _sample_dev_${idx}.
            // FLAG DE DIAGNÓSTICO: setar IOT_DISABLE_TP_TC = true desativa toda
            // a feature pra isolar regressões. Default: ativada.
            if (m.apply_factor && !this._tpTcDisabled()) {
                const factorVar = m.apply_factor === 'tp'    ? '_fTP'
                                : m.apply_factor === 'tc'    ? '_fTC'
                                : m.apply_factor === 'tp_tc' ? '_fatorEnergia'
                                : null;
                if (factorVar) decoder = `(${decoder}) * ${factorVar}`;
            }

            const mode = m.mode || (dev && dev.type === 'encoder' ? 'last' : 'avg')   // encoder: posicao e' a ULTIMA leitura (media de angulo nao existe);
            const entry = { pid, decoder, clamp: !!m.clamp_negative, format: m.format || null };
            if (mode === 'last') lastFields.push(entry);
            else if (mode === 'delta') deltaFields.push(entry);
            else avgFields.push(entry);
        }

        const biCount = biBlocksNew
            ? biEntriesNew.length
            : (biBlock && Object.keys(biMap).length > 0 ? Object.keys(biMap).length : 0);

        let cpp = `
// =========================================================================
// ${dev.name} (${cat.fabricante || '?'} ${cat.modelo || cat.tipo || '?'})
// Endereco Modbus: ${dev.modbus_address}
// Modos: ${avgFields.length} avg, ${lastFields.length} last, ${deltaFields.length} delta${biBlocksNew ? ` | BI: ${biCount} pontos em ${biBlocksNew.length} blocos` : ''}
// =========================================================================

struct _Dev${idx}State {
    // Acumuladores (somas para media)
    double sum_[${Math.max(avgFields.length, 1)}];
    int samples;
    // Ultima amostra (valores brutos decodificados)
    float last_[${Math.max(avgFields.length + lastFields.length + deltaFields.length, 1)}];
    // Primeira amostra de delta (snapshot no inicio do ciclo)
    float first_delta_[${Math.max(deltaFields.length, 1)}];
    bool has_first_delta;
    // Estados BI da ultima leitura
    uint8_t bi_[${Math.max(biCount, 1)}];
${biBlocksNew ? `    bool bi_valid;              // >=1 ciclo com TODOS os blocos BI lidos OK
` : ''}    bool valid;
    int fail_streak;            // leituras consecutivas falhas
    unsigned long cooldown_until;  // millis() ate quando pular este device (back-off)
};
static _Dev${idx}State _ds${idx} = {};

static bool _read_dev_${idx}_raw(uint16_t *buf) {
    _select(${dev.modbus_address});
`;

        if (this._simMode()) {
            cpp += this._genSimFill(aiMap, blocks, blockOffsets);
            cpp += `}\n`;
        } else {

        if (cat.handshake) {
            const h = cat.handshake;
            const fn = h.func === 0x04 ? 'readInputRegisters' : 'readHoldingRegisters';
            cpp += `    // Handshake
    _mb.${fn}(${h.register}, ${h.count});
    delay(30);
`;
        }

        blocks.forEach((b, bi) => {
            const fn = b.func === 0x04 ? 'readInputRegisters'
                    : b.func === 0x01 ? 'readCoils'
                    : 'readHoldingRegisters';
            const off = blockOffsets[bi];
            cpp += `    // Bloco ${bi}: reg ${b.start}, count ${b.count}, func 0x${b.func.toString(16).padStart(2,'0')}${b.label ? ' - ' + b.label : ''}
    {
        uint8_t rc = _mb.${fn}(${b.start}, ${b.count});
        if (rc != _mb.ku8MBSuccess) {
            // Codigos: 0xE0 InvalidSlaveID (cross-talk/eco) | 0xE2 timeout
            //          0xE3 CRC | 0x02 IllegalAddr | 0x01 IllegalFn | 0x04 SlaveFail
            // 0xE0 indica que recebemos bytes errados (residuo no RX). Drenar
            // agressivamente antes do retry pra nao herdar a contaminacao.
            if (rc == 0xE0) {
                delay(20);
                while (_rs485.available()) _rs485.read();
                delay(20);
            } else {
                delay(50);
            }
            // Retry so' na 1a falha (transiente). Device cronicamente morto nao
            // paga 2x o timeout — reduz o bloqueio do loop ate o cooldown armar.
            if (_ds${idx}.fail_streak == 0) {
                rc = _mb.${fn}(${b.start}, ${b.count});
            }
        }
        if (rc == _mb.ku8MBSuccess) {
            for (uint16_t i = 0; i < ${b.count}; i++) buf[${off} + i] = _mb.getResponseBuffer(i);
            diag_modbus_ok++;
        } else {
            diag_modbus_err++;
            Serial.printf("[MB] ${topicName} bloco ${bi} FAIL (reg=${b.start} count=${b.count} rc=0x%02X)\\n", rc);
            return false;
        }
    }
    // Espacamento entre blocos. 80ms cobre datalogger interno do Sungrow CX
    // (mais lento do parque). Outros devices pagam 40ms extra por bloco — desprezivel
    // dado round-robin de 2s/device * N devices.
    delay(80);
    // CRITICO: chamar mqtt_loop() entre blocos para nao bloquear PubSubClient.
    // Se um sample Modbus passa de 15s (default keepalive antigo) sem loop(),
    // broker desconecta. Mantem mensagens MQTT processadas durante ciclos longos.
    mqtt_loop();
`;
        });

        cpp += `    return true;
}
`;
        }  // fim do else (caminho de leitura real — pulado em sim mode)

        cpp += `
// Le + acumula. Chamar a cada READ_INTERVAL_MS.
static void _sample_dev_${idx}() {
    // Back-off: device que falhou MODBUS_FAIL_COOLDOWN_N vezes fica em cooldown.
    // Pula a leitura (que bloquearia o loop no timeout) ate o cooldown expirar.
    if (_ds${idx}.cooldown_until && (long)(millis() - _ds${idx}.cooldown_until) < 0) return;

    uint16_t buf[${totalRegs}];
    if (!_read_dev_${idx}_raw(buf)) {
        _ds${idx}.fail_streak++;
        Serial.printf("[MB] ${topicName}: falha leitura (consecutivas: %d)\\n", _ds${idx}.fail_streak);
        if (_ds${idx}.fail_streak >= MODBUS_FAIL_COOLDOWN_N) {
            _ds${idx}.cooldown_until = millis() + MODBUS_COOLDOWN_MS;
            if (_ds${idx}.cooldown_until == 0) _ds${idx}.cooldown_until = 1;  // 0 = sentinela "sem cooldown"
            Serial.printf("[MB] ${topicName}: cooldown %lus (nao responde) — loop liberado p/ LoRa/cmd\\n",
                          (unsigned long)(MODBUS_COOLDOWN_MS/1000));
        }
        return;
    }
    diag_last_successful_read_ms = millis();
    _ds${idx}.cooldown_until = 0;
    if (_ds${idx}.fail_streak > 0) {
        Serial.printf("[MB] ${topicName}: OK (apos %d falhas consecutivas)\\n", _ds${idx}.fail_streak);
        _ds${idx}.fail_streak = 0;
    }

`;
        // Bloco TP/TC: lê separadamente do bloco principal e calcula fatores.
        // Defaults 1.0 garantem degrade graceful se a leitura falhar.
        // Comportamento replica referências PlatformIO (regs separados, scale
        // independente). Variáveis usadas pelos decoders via apply_factor.
        // FLAG DE DIAGNÓSTICO: vide _tpTcDisabled() abaixo.
        if (cat.tp_tc && !this._tpTcDisabled()) {
            const t = cat.tp_tc;
            const sTp = (Number(t.scale_tp) || 1).toFixed(1);
            const sTc = (Number(t.scale_tc) || 1).toFixed(1);
            // Override explicito do diagrama (tc_ratio/tp_ratio): deterministico, NAO
            // depende do registrador do medidor. Critico onde nao tem OTA.
            const _tcOv = this._parseScaleOverride(dev.tc_ratio);
            const _tpOv = this._parseScaleOverride(dev.tp_ratio);
            cpp += `    // TP/TC para escalonamento. Le do medidor (reg ${t.register}) pra log; se houver
    // override no diagrama (tc_ratio/tp_ratio), usa o valor FIXO (deterministico).
    float _fTP = 1.0f, _fTC = 1.0f, _fatorEnergia = 1.0f;
    {
        delay(40);
        uint8_t rc_tptc = _mb.readHoldingRegisters(${t.register}, ${t.count});
        if (rc_tptc == _mb.ku8MBSuccess) {
            uint16_t _tp_raw = _mb.getResponseBuffer(${t.tp_offset});
            uint16_t _tc_raw = _mb.getResponseBuffer(${t.tc_offset});
            _fTP = (float)_tp_raw / ${sTp}f;
            _fTC = (float)_tc_raw / ${sTc}f;
            Serial.printf("[M160] medidor reporta TP=%.0f TC=%.0f (raw tp=%u tc=%u)\\n", _fTP, _fTC, _tp_raw, _tc_raw);
        } else {
            Serial.println("[M160] leitura TP/TC FALHOU (rc!=0)");
        }
${_tpOv ? `        _fTP = ${_tpOv.toFixed(1)}f;  // override tp_ratio (diagrama)\n` : ''}${_tcOv ? `        _fTC = ${_tcOv.toFixed(1)}f;  // override tc_ratio (diagrama) — deterministico\n` : ''}        _fatorEnergia = _fTP * _fTC;
        Serial.printf("[M160] usando TP=%.0f TC=%.0f -> fatorEnergia=%.0f\\n", _fTP, _fTC, _fatorEnergia);
    }

`;
        }

        // Bloco DPT/DCT/DPQ (casa decimal dinamica, M160). Lê reg35/36 e calcula
        // fatores _fDPT/_fDCT/_fDPQ como DELTA do expoente lido vs baseline do scale
        // fixo do catalogo. value = raw*10^(exp-baseline). Default 1.0 = degrade graceful.
        if (cat.decimal_regs && !this._tpTcDisabled()) {
            const d = cat.decimal_regs, L = d.layout || {};
            const ext = (s) => {
                const cfg = L[s]; if (!cfg) return null;
                const w = cfg.word || 0, base = (cfg.baseline ?? 4);
                const expr = cfg.byte === 'hi' ? `(_dec${w} >> 8) & 0xFF` : `_dec${w} & 0xFF`;
                return { expr, base, w };
            };
            const dpt = ext('dpt'), dct = ext('dct'), dpq = ext('dpq');
            cpp += `    // Casas decimais (reg ${d.register}: DPT/DCT/DPQ). value = raw*10^(exp-baseline).
    // Cache do ultimo valor bom (init=baseline => fator 1.0): expoentes mudam raro, entao se a
    // leitura falhar usa o ultimo lido em vez de cair pra 1.0. Flush+retry (mesmo do bloco principal).
    static uint8_t _lDPT = ${dpt ? dpt.base : 4}, _lDCT = ${dct ? dct.base : 4}, _lDPQ = ${dpq ? dpq.base : 4}, _lSIGN = 0;   // _lSIGN: ultimo SIGN bom (reg36 lo)
    float _fDPT = 1.0f, _fDCT = 1.0f, _fDPQ = 1.0f;
    {
        uint8_t rc_dec = 0xFF;
        for (int _t = 0; _t < 3 && rc_dec != _mb.ku8MBSuccess; _t++) {
            while (_rs485.available()) _rs485.read();   // drena residual — corrige 0xE0 (dessincronia)
            delay(20);
            rc_dec = _mb.readHoldingRegisters(${d.register}, ${d.count});
        }
        if (rc_dec == _mb.ku8MBSuccess) {
            uint16_t _dec0 = _mb.getResponseBuffer(0);
            uint16_t _dec1 = _mb.getResponseBuffer(${d.count > 1 ? 1 : 0});
${dpt ? `            _lDPT = ${dpt.expr};\n` : ''}${dct ? `            _lDCT = ${dct.expr};\n` : ''}${dpq ? `            _lDPQ = ${dpq.expr};\n` : ''}            uint8_t _sign = _dec1 & 0xFF; _lSIGN = _sign;
            Serial.printf("[M160] DPT=%u DCT=%u DPQ=%u SIGN=0x%02X (raw r35=0x%04X r36=0x%04X)\\n", _lDPT, _lDCT, _lDPQ, _sign, _dec0, _dec1);
        } else {
            Serial.printf("[M160] reg35 falhou (rc=0x%02X) — usando ultimo bom DPT=%u DCT=%u DPQ=%u\\n", rc_dec, _lDPT, _lDCT, _lDPQ);
        }
${dpt ? `        _fDPT = _pow10i((int)_lDPT - ${dpt.base});\n` : ''}${dct ? `        _fDCT = _pow10i((int)_lDCT - ${dct.base});\n` : ''}${dpq ? `        _fDPQ = _pow10i((int)_lDPQ - ${dpq.base});\n` : ''}    }

`;
        }

        // Decodificar todos os campos (avg + last + delta) usando 'buf'
        // Acumular 'avg' em sum_
        avgFields.forEach((f, i) => {
            cpp += `    float v_${f.pid} = ${f.decoder};\n`;
            cpp += `    _ds${idx}.sum_[${i}] += v_${f.pid};\n`;
        });

        // Guardar 'last' para todos os campos não-avg também (para publicação)
        lastFields.forEach((f) => {
            cpp += `    float v_${f.pid} = ${f.decoder};\n`;
        });
        deltaFields.forEach((f, i) => {
            cpp += `    float v_${f.pid} = ${f.decoder};\n`;
            cpp += `    if (!_ds${idx}.has_first_delta) { _ds${idx}.first_delta_[${i}] = v_${f.pid}; }\n`;
        });

        if (deltaFields.length > 0) {
            cpp += `    if (!_ds${idx}.has_first_delta) _ds${idx}.has_first_delta = true;\n`;
        }

        // Salvar last_ em ordem (avg + last + delta)
        let lastIdx = 0;
        [...avgFields, ...lastFields, ...deltaFields].forEach(f => {
            cpp += `    _ds${idx}.last_[${lastIdx++}] = v_${f.pid};\n`;
        });

        cpp += `    _ds${idx}.samples++;\n`;
        if (this._pivoEnc && dev.type === 'encoder' && lastFields.some(f => f.pid === 'posicao')) {
            cpp += `    pivo_encoder_bruto(v_posicao);   // pivo: posicao nova para a sequencia local\n`;
        }

        // Log de debug: mostra os principais campos lidos a cada sample
        cpp += `    // Log de debug — mostra principais valores lidos\n`;
        cpp += `    Serial.printf("[MB] ${topicName} #%d: ", _ds${idx}.samples);\n`;

        // Priorizar campos mais informativos: V, I, P, e alguns "last" tipicos
        const preferredOrder = ['posicao', 'vab', 'vbc', 'vca', 'va', 'vb', 'vc',
                                'ia', 'ib', 'ic',
                                'potencia_ativa', 'pa_total', 'dc_total_power',
                                'freq_rede', 'freq', 'fator_potencia', 'fp', 'fp_total',
                                'mppt1_voltage', 'mppt1_v', 'temp_interna',
                                'daily_yield', 'total_yield', 'work_state',
                                'geracao_diaria', 'geracao_total', 'estado_operacao',
                                'energia_ativa_imp', 'consumo_ativa_imp'];
        const logFields = [];
        // Adicionar até 6 campos na ordem de preferência
        for (const pid of preferredOrder) {
            if (aiMap[pid] && logFields.length < 6) {
                const m = aiMap[pid];
                if (m.block !== undefined && m.offset !== undefined && m.block < blocks.length) {
                    logFields.push(pid);
                }
            }
        }
        // Nenhum campo conhecido (encoder, sensor...): mostra os primeiros do mapa, p/ acompanhar na Serial.
        if (!logFields.length) for (const pid of Object.keys(aiMap)) {
            const m = aiMap[pid];
            if (logFields.length < 6 && m && m.block !== undefined && m.offset !== undefined && m.block < blocks.length) logFields.push(pid);
        }
        logFields.forEach((pid, i) => {
            cpp += `    Serial.printf("${pid}=%.2f${i < logFields.length - 1 ? ' ' : ''}", v_${pid});\n`;
        });
        cpp += `    Serial.println();\n`;

        // BI
        if (biCount > 0 && biBlocksNew) {
            // Esquema NOVO: N blocos FC02/FC01 pequenos (bits esparsos, ex: 7SR5111).
            // Cada bloco le e desempacota imediatamente (o response buffer e' reusado).
            // bi_valid so' liga com TODOS os blocos OK no ciclo — nunca publica bit chutado.
            cpp += `
    // BI ${biCount} pontos em ${biBlocksNew.length} bloco(s)
    {
        bool _biOk = true;
`;
            biBlocksNew.forEach((b, bIdx) => {
                const fn = (b.func || 0x02) === 0x02 ? 'readDiscreteInputs' : 'readCoils';
                cpp += `        if (_mb.${fn}(${b.start}, ${b.count}) == _mb.ku8MBSuccess) {\n`;
                biEntriesNew.forEach(([pid, m], k) => {
                    if (m.block !== bIdx) return;
                    cpp += `            _ds${idx}.bi_[${k}] = (_mb.getResponseBuffer(${Math.floor(m.bit / 16)}) >> ${m.bit % 16}) & 1;  // ${pid}\n`;
                });
                cpp += `        } else _biOk = false;\n`;
            });
            cpp += `        if (_biOk) _ds${idx}.bi_valid = true;
    }
`;
        } else if (biCount > 0) {
            // func 0x01 = Coils (Pextron); func 0x02 = Discrete Inputs (Siemens 7SR).
            // Ambos empacotam bits em words no response buffer -> mesmo bit-unpack.
            const biReadFn = biBlock.func === 0x02 ? 'readDiscreteInputs' : 'readCoils';
            const biKind = biBlock.func === 0x02 ? 'discrete inputs (0x02)' : 'coils (0x01)';
            cpp += `
    // BI ${biKind}
    if (_mb.${biReadFn}(${biBlock.start}, ${biBlock.count}) == _mb.ku8MBSuccess) {
`;
            let bi = 0;
            for (const [pid, m] of Object.entries(biMap)) {
                if (m.coil === undefined) continue;
                const reg = Math.floor(m.coil / 16);
                const bit = m.coil % 16;
                cpp += `        _ds${idx}.bi_[${bi++}] = (_mb.getResponseBuffer(${reg}) >> ${bit}) & 1;\n`;
            }
            cpp += `    }
`;
        }

        cpp += `    _ds${idx}.valid = true;
}

// Publica JSON (medias + last + delta) e reseta acumuladores. Chamar a cada PUBLISH_INTERVAL_MS.
static void _publish_dev_${idx}(modbus_publish_fn publish) {
    if (!_ds${idx}.valid || _ds${idx}.samples == 0) {
        publish("${deviceName}/status", "{\\"error\\":\\"no_samples\\"}");
        return;
    }

    int n = _ds${idx}.samples;
    // JSON na heap (nao na stack). loopTask tem 8KB de stack; alocar 3KB+3KB
    // aqui (doc + payload) causava Panic em ~200s no projeto Chimarrao com
    // Power_Meter + 2 inversores. Heap fica em ~280KB livres.
    DynamicJsonDocument d(3072);
`;

        // --- Resolver path JSON para cada pid (usa DEVICE_POINTS[tipo]) ---
        const tipo = (typeof DEVICE_POINTS !== 'undefined' && cat.tipo) ? DEVICE_POINTS[cat.tipo] : null;
        const tipoAi = tipo ? (tipo.ai || []) : [];
        const tipoBi = tipo ? (tipo.bi || []) : [];

        // Config de publicacao: timestamp_format, timestamp_position, meta_fields
        const pubCfg = (tipo && tipo.publish) || {};
        const tsFormat   = pubCfg.timestamp_format   || 'epoch';
        const tsPosition = pubCfg.timestamp_position || 'first';
        const metaFields = pubCfg.meta_fields || ['inverter_id', 'samples'];
        const tsExpr = (tsFormat === 'datetime')
            ? '_format_timestamp_str()'
            : '(long)time(nullptr)';

        if (tsPosition === 'first') {
            cpp += `    d["timestamp"] = ${tsExpr};\n`;
        }
        if (metaFields.includes('inverter_id')) {
            cpp += `    d["inverter_id"] = ${dev.modbus_address};\n`;
        }
        if (metaFields.includes('samples')) {
            cpp += `    d["samples"] = n;\n`;
        }
        cpp += `\n`;
        const resolveJsonPath = (pid) => {
            const exactAi = tipoAi.find(a => a.id === pid);
            if (exactAi && exactAi.json) return exactAi.json;
            const exactBi = tipoBi.find(a => a.id === pid);
            if (exactBi && exactBi.json) return exactBi.json;
            for (const a of tipoAi) {
                if (a.per_instance && a.prefix && a.suffix) {
                    const re = new RegExp(`^${a.prefix}\\d+${a.suffix}$`);
                    if (re.test(pid)) return `${a.group || 'dc'}.${pid}`;
                }
            }
            return pid;
        };

        // --- Coleta expressoes fonte para cada pid ---
        const fieldSources = {}; // pid -> { expr, format }
        avgFields.forEach((f, i) => {
            fieldSources[f.pid] = { expr: `(float)(_ds${idx}.sum_[${i}] / n)`, format: f.format, raw: false };
        });
        let lastRunIdx = avgFields.length;
        lastFields.forEach((f) => {
            fieldSources[f.pid] = { expr: `_ds${idx}.last_[${lastRunIdx++}]`, format: f.format, raw: false };
        });
        const deltaExprs = {}; // pid -> { lastI, deltaIdx, clamp }
        deltaFields.forEach((f, i) => {
            const lastI = avgFields.length + lastFields.length + i;
            deltaExprs[f.pid] = { lastI, deltaIdx: i, clamp: !!f.clamp, format: f.format };
            // Placeholder — real expr resolvido ao emitir (usa variavel local dv_pid)
            fieldSources[f.pid] = { expr: `dv_${f.pid}`, format: f.format, raw: false };
        });
        if (biCount > 0 && biBlocksNew) {
            // Esquema novo: indices casam com biEntriesNew; flag bi -> guarda bi_valid na emissao
            biEntriesNew.forEach(([pid], k) => {
                fieldSources[pid] = { expr: `_ds${idx}.bi_[${k}]`, format: null, raw: false, bi: true };
            });
        } else if (biCount > 0) {
            let bi = 0;
            for (const [pid, m] of Object.entries(biMap)) {
                if (m.coil === undefined) continue;
                fieldSources[pid] = { expr: `_ds${idx}.bi_[${bi++}]`, format: null, raw: false };
            }
        }

        // --- Agrupar por top-level key do json path ---
        // Pre-popular groups na ordem definida pelo tipo (info, energy, ..., pid)
        // para que o JSON de saida tenha a mesma ordem de campos do UFV-SOLAR_POWER.
        const groups = {};        // topKey -> [{ subKey, pid, src }]
        for (const a of [...tipoAi, ...tipoBi]) {
            if (a.json && a.json.includes('.')) {
                const top = a.json.split('.')[0];
                if (!groups[top]) groups[top] = [];
            } else if (a.group) {
                // per_instance: usa group como top-level
                if (!groups[a.group]) groups[a.group] = [];
            }
        }
        const topLevelFields = []; // flat fields
        for (const [pid, src] of Object.entries(fieldSources)) {
            const path = resolveJsonPath(pid);
            const parts = path.split('.');
            if (parts.length === 1) {
                topLevelFields.push({ key: parts[0], pid, src });
            } else {
                const top = parts[0];
                const rest = parts.slice(1).join('.');
                if (!groups[top]) groups[top] = [];
                groups[top].push({ subKey: rest, pid, src });
            }
        }

        // --- Emitir delta (precisa calcular dv_<pid> antes de usar) ---
        Object.entries(deltaExprs).forEach(([pid, de]) => {
            cpp += `    float dv_${pid} = _ds${idx}.last_[${de.lastI}] - _ds${idx}.first_delta_[${de.deltaIdx}];\n`;
            if (de.clamp) {
                cpp += `    if (dv_${pid} < 0 || fabsf(dv_${pid}) < 1e-6f) dv_${pid} = 0;\n`;
            }
        });

        // --- Ordenar topLevelFields pela ordem do tipo.ai/bi (saida flat consistente) ---
        const aiOrder = new Map();
        [...tipoAi, ...tipoBi].forEach((a, i) => aiOrder.set(a.id, i));
        topLevelFields.sort((a, b) => {
            const ia = aiOrder.has(a.pid) ? aiOrder.get(a.pid) : 999 + a.pid.localeCompare('');
            const ib = aiOrder.has(b.pid) ? aiOrder.get(b.pid) : 999 + b.pid.localeCompare('');
            return ia - ib;
        });

        // --- Emitir top-level fields ---
        // src.bi (esquema bi_blocks) ganha guarda bi_valid — nunca publica bit chutado.
        topLevelFields.forEach(({ key, src }) => {
            const guard = src.bi ? `if (_ds${idx}.bi_valid) ` : '';
            if (src.format === 'hex') {
                cpp += `    ${guard}{ char _h[8]; snprintf(_h, sizeof(_h), "%x", (uint16_t)(${src.expr})); d["${this._escStr(key)}"] = String(_h); }\n`;
            } else {
                cpp += `    ${guard}d["${this._escStr(key)}"] = ${src.expr};\n`;
            }
        });

        // --- Reordenar groups conforme tipo.group_order (se definido) ---
        if (tipo && Array.isArray(tipo.group_order)) {
            const ordered = {};
            for (const g of tipo.group_order) if (groups[g]) ordered[g] = groups[g];
            for (const g of Object.keys(groups)) if (!ordered[g]) ordered[g] = groups[g];
            // sobrescreve
            Object.keys(groups).forEach(k => delete groups[k]);
            Object.assign(groups, ordered);
        }

        // --- Emitir grupos aninhados (pula grupos vazios) ---
        for (const [groupKey, fields] of Object.entries(groups)) {
            if (fields.length === 0 && groupKey !== 'status') continue;
            const gvar = `g_${groupKey.replace(/[^a-zA-Z0-9_]/g, '_')}`;
            cpp += `    JsonObject ${gvar} = d.createNestedObject("${this._escStr(groupKey)}");\n`;
            fields.forEach(({ subKey, src }) => {
                const guard = src.bi ? `if (_ds${idx}.bi_valid) ` : '';
                if (src.format === 'hex') {
                    cpp += `    ${guard}{ char _h[8]; snprintf(_h, sizeof(_h), "%x", (uint16_t)(${src.expr})); ${gvar}["${this._escStr(subKey)}"] = String(_h); }\n`;
                } else {
                    cpp += `    ${guard}${gvar}["${this._escStr(subKey)}"] = ${src.expr};\n`;
                }
            });
            // status.work_state_text: se o grupo for 'status' e tivermos work_state, adiciona o texto tambem
            if (groupKey === 'status' && fieldSources['work_state']) {
                cpp += `    ${gvar}["work_state_text"] = _work_state_text((uint16_t)${fieldSources['work_state'].expr});\n`;
            }
        }

        // --- Timestamp no fim, se configurado ---
        if (tsPosition === 'last') {
            cpp += `    d["timestamp"] = ${tsExpr};\n`;
        }

        cpp += `
    // Payload na heap — mesma razao do JSON doc acima.
    char* payload = (char*)malloc(3072);
    if (!payload) {
        Serial.println("[RS485] malloc payload falhou — pulando publish");
        return;
    }
    size_t sz = serializeJson(d, payload, 3072);
    if (sz > 0) {
        publish("${deviceName}/data", payload);
        Serial.printf("\\n===== PUBLICADO: ${topicName} (%d amostras) =====\\n", n);
        Serial.println(payload);
        Serial.println();
    }
    free(payload);

    // Reset do ciclo (preserva 'first_delta' da ultima amostra para o proximo intervalo)
`;
        if (deltaFields.length > 0) {
            // Copia o último para primeiro do próximo ciclo (delta continuo)
            deltaFields.forEach((_, i) => {
                const lastI = avgFields.length + lastFields.length + i;
                cpp += `    _ds${idx}.first_delta_[${i}] = _ds${idx}.last_[${lastI}];\n`;
            });
        }
        cpp += `    for (int i = 0; i < ${Math.max(avgFields.length, 1)}; i++) _ds${idx}.sum_[i] = 0;
    _ds${idx}.samples = 0;
}
`;
        return cpp;
    }

    // Traduz dataType + scale em expressao C++ que devolve float
    // wordOrder: 'high_first' (default, big-endian word: reg[N]=high, reg[N+1]=low)
    //         ou 'low_first' (Sungrow: reg[N]=low, reg[N+1]=high)
    _decodeExpr(dataType, buf, idx0, scale, meta, wordOrder = 'high_first') {
        const s = Number(scale) || 1;
        const scaleExpr = s === 1 ? '' : ` / ${s.toFixed(6).replace(/0+$/, '').replace(/\.$/, '.0')}`;
        const hi = wordOrder === 'low_first' ? `${buf}[${idx0}+1]` : `${buf}[${idx0}]`;
        const lo = wordOrder === 'low_first' ? `${buf}[${idx0}]`   : `${buf}[${idx0}+1]`;
        switch (dataType) {
            case 'U16':
                return `(float)${buf}[${idx0}]${scaleExpr}`;
            case 'S16':
                return `(float)(int16_t)${buf}[${idx0}]${scaleExpr}`;
            case 'U32':
                return `(float)(((uint32_t)${hi} << 16) | ${lo})${scaleExpr}`;
            case 'S32':
                return `(float)(int32_t)(((uint32_t)${hi} << 16) | ${lo})${scaleExpr}`;
            case 'FLOAT':
                // IEEE 754 32-bit em 2 regs Modbus. word_order respeitado via hi/lo.
                return `(_u32_to_float(${hi}, ${lo})${scaleExpr})`;
            case 'COSFI':
                return `(float)((${buf}[${idx0}] & 0x8000) ? -1 : 1) * (float)(${buf}[${idx0}] & 0x7FFF)${scaleExpr}`;
            case 'BIT': {
                // 1 bit de um registro (ex.: URP6000 reg 0779 D0..D4 = entradas XB1..XB5).
                // meta.bit = posição; meta.invert = publica o complemento (ex.: dj_aberto a partir do 52a).
                const b = Math.max(0, Math.min(15, Number(meta && meta.bit) | 0));
                const inv = meta && meta.invert ? '1.0f - ' : '';
                return `(${inv}(float)((${buf}[${idx0}] >> ${b}) & 1))`;
            }
            case 'U32_SUM3': {
                const count = Number(meta.count) || 3;
                const regsPer = Number(meta.regs_per) || 2;
                const items = [];
                for (let k = 0; k < count; k++) {
                    const a = `${buf}[${idx0}+${k*regsPer}]`;
                    const b = `${buf}[${idx0}+${k*regsPer+1}]`;
                    items.push(`(int32_t)(((uint32_t)${a} << 16) | ${b})`);
                }
                return `(float)(${items.join(' + ')})${scaleExpr}`;
            }
            default:
                return `(float)${buf}[${idx0}]${scaleExpr}`;
        }
    }

    // Setpoint: value "$valor" no catalogo = o numero que chega no comando ({"valor":N}).
    // Literal (valor fixo) sai igual a antes (byte-identico p/ os comandos existentes).
    _valorExpr(v, padrao) {
        if (v === '$valor') return '(uint16_t)(int16_t)valor';
        // Derivados do setpoint (SunSpec/FoxESS — WEG SIW400G): FP em módulo + excitação pelo
        // sinal, e valores de 32 bits (S32) em duas palavras p/ escrita FC16.
        if (v === '$valor_abs') return '(uint16_t)(valor < 0 ? -valor : valor)';
        if (v === '$valor_neg') return '(uint16_t)(valor < 0 ? 1 : 0)';
        if (v === '$valor_hi') return '(uint16_t)(((uint32_t)(int32_t)valor) >> 16)';
        if (v === '$valor_lo') return '(uint16_t)(((uint32_t)(int32_t)valor) & 0xFFFF)';
        return String(v !== undefined ? v : padrao);
    }

    // Guarda do setpoint: recusa sem valor ou fora da faixa [min,max] do catalogo (em
    // unidades do REGISTRADOR). A TON confere de novo, alem do backend — o firmware e' a
    // ultima barreira antes do inversor.
    _guardaValor(m) {
        const ehValor = (v) => typeof v === 'string' && v.startsWith('$valor');
        const usaPasso = (st) => st && (ehValor(st.value) || (Array.isArray(st.values) && st.values.some(ehValor)));
        const usa = (x) => x && (usaPasso(x) || (Array.isArray(x.steps) && x.steps.some(usaPasso)));
        if (!usa(m)) return '';
        let g = `            if (!tem_valor) return false;   // setpoint sem "valor"\n`;
        const mn = Number(m.min), mx = Number(m.max);
        if (Number.isFinite(mn) && Number.isFinite(mx)) {
            g += `            if (valor < ${mn} || valor > ${mx}) { Serial.printf("[CMD] valor %ld fora da faixa [${mn},${mx}]", (long)valor); Serial.println(); return false; }\n`;
        }
        return g;
    }

    _resolveScale(scale, scales) {
        if (scale === undefined || scale === null) return 1;
        if (typeof scale === 'number') return scale;
        if (typeof scale === 'string' && scales[scale] !== undefined) return scales[scale];
        return 1;
    }

    // Sanitiza valor de override de escala vindo do props do diagrama.
    // Aceita number positivo. Retorna null pra valores vazios/invalidos
    // (fallback: usa scale original do catalogo).
    _parseScaleOverride(val) {
        if (val === undefined || val === null || val === '') return null;
        const n = Number(val);
        return (Number.isFinite(n) && n > 0) ? n : null;
    }

    // pids reconhecidos como CORRENTE (ia/ib/ic e variantes capitalizadas/maiusculas).
    _isCurrentPid(pid) {
        return /^(i[abc]|I[abc]|ia|ib|ic|Ia|Ib|Ic)$/.test(pid);
    }

    // pids reconhecidos como TENSAO (va/vb/vc + V fase-fase + variantes capitalizadas).
    _isVoltagePid(pid) {
        return /^(v[abc]|V[abc]|v(ab|bc|ca)|V(ab|bc|ca))$/.test(pid);
    }

    // Aplica overrides de escala do componente (props.current_scale_override e
    // props.voltage_scale_override) sobre os campos correspondentes do ai_map.
    // NAO MUTA o ai_map original do catalogo — devolve uma copia rasa modificada.
    // Usado tanto pelo gerador RS485 quanto TCP.
    _applyScaleOverrides(aiMap, dev) {
        const iOver = dev && dev.current_scale_override;
        const vOver = dev && dev.voltage_scale_override;
        if (!iOver && !vOver) return aiMap;
        const out = {};
        for (const [pid, m] of Object.entries(aiMap)) {
            if (iOver && this._isCurrentPid(pid)) {
                out[pid] = { ...m, scale: iOver };
            } else if (vOver && this._isVoltagePid(pid)) {
                out[pid] = { ...m, scale: vOver };
            } else {
                out[pid] = m;
            }
        }
        return out;
    }

    // Flag de diagnóstico — quando true, generator NÃO emite leitura de TP/TC
    // nem multiplicação dos decoders. Usado pra isolar regressões da feature.
    // Setar no console do browser: window.IOT_DISABLE_TP_TC = true
    _tpTcDisabled() {
        try { return typeof window !== 'undefined' && window.IOT_DISABLE_TP_TC === true; }
        catch (_) { return false; }
    }

    // Flag de MODO SIMULACAO/LAB. Quando ativo, os leitores Modbus (RS485/TCP)
    // preenchem o buffer com valores PLAUSIVEIS em vez de ler dos perifericos
    // (que nao existem na bancada). O decode+publish REAIS rodam por cima e o
    // topico ganha prefixo "TESTE/". Ativar via window.IOT_SIMULATE=true (browser)
    // ou editor.simulate=true (harness/headless).
    _simMode() {
        try { if (typeof window !== 'undefined' && window.IOT_SIMULATE === true) return true; } catch (_) {}
        return !!(this.editor && this.editor.simulate);
    }

    // Flag de FALLBACK do fluxo LoRa. Por padrao (false) o gerador emite o modo
    // MESTRE-PUXA (polling orquestrado): o gateway POLLa os satelites um a um e o
    // satelite responde DATA(req_id) so' quando perguntado — nada de push por timer.
    // Quando ativo (window.IOT_LORA_AUTONOMOUS===true OU editor.loraAutonomous),
    // volta o comportamento ANTIGO: o satelite EMPURRA telemetria sozinho por
    // timer e o gateway nao orquestra. Usado como escape-hatch/retrocompat.
    _loraAutonomousPush() {
        try { if (typeof window !== 'undefined' && window.IOT_LORA_AUTONOMOUS === true) return true; } catch (_) {}
        return !!(this.editor && this.editor.loraAutonomous);
    }

    // Heuristica de valor PLAUSIVEL por campo (sim mode). Devolve o RAW que, apos
    // dividir pela `scale` no decode, aproxima o `target` de engenharia.
    // Prioriza m.json/m.unit/pid (lowercase). Assume equipamento OK — so' plausivel.
    _simRawForField(pid, m) {
        const hint = `${(m && m.json) || ''} ${(m && m.unit) || ''} ${pid || ''}`.toLowerCase();
        let target;
        if (/cosfi|cosphi|\bfp\b|fp[_-]?|\bpf\b/.test(hint)) target = 0.92;
        else if (/temp/.test(hint)) target = 45;
        else if (/\bhz\b|freq/.test(hint)) target = 60;
        else if (/var/.test(hint)) target = 800;          // antes de "v" (substring)
        else if (/\bkw\b|\bw\b|pot|power|\bpt\b|\bpa\b/.test(hint)) target = 5000;
        else if (/\ba\b|amp|corrente|curr|\bi[abc]\b/.test(hint)) target = 30;
        else if (/\bv\b|volt|tens|\bv[abc]\b/.test(hint)) target = 220;
        else target = 100;
        let scale = (typeof (m && m.scale) === 'number' && m.scale > 0) ? m.scale : 100;
        let raw = Math.round(target * scale);
        if (raw < 0) raw = 0;
        if (raw > 65535) raw = 65535;
        return raw;
    }

    // Gera o bloco C++ de preenchimento do buf com valores plausiveis (sim mode).
    // Compartilhado entre RS485 (_read_dev) e TCP (_read_tcp_inv): mesma heuristica.
    // Zera buf inteiro, escreve cada campo do aiMap via blockOffsets, aplica wobble
    // leve em ate 2 correntes pra os graficos mexerem. Retorna true (pula leitura real).
    _genSimFill(aiMap, blocks, blockOffsets, indent = '    ') {
        let total = 0;
        for (const b of blocks) total += (Number(b.count) || 0);
        total = Math.max(total, 1);
        let cpp = `${indent}// MODO SIMULACAO/LAB: sem periferico real — preenche valores plausiveis.\n`;
        cpp += `${indent}uint32_t _w = (millis() / 1000) % 7;  // wobble leve p/ graficos nao congelarem\n`;
        cpp += `${indent}(void)_w;\n`;
        cpp += `${indent}for (uint16_t i = 0; i < ${total}; i++) buf[i] = 0;\n`;
        let wobbleLeft = 2;
        for (const [pid, m] of Object.entries(aiMap)) {
            if (m.block === undefined || m.offset === undefined) continue;
            if (m.block >= blocks.length) continue;
            const off = blockOffsets[m.block] + m.offset;
            const raw = this._simRawForField(pid, m);
            const regsPer = Number(m.regs_per) || ((m.dataType === 'U32' || m.dataType === 'S32' || m.dataType === 'FLOAT' || m.dataType === 'U32_SUM3') ? 2 : 1);
            const isCurrent = this._isCurrentPid(pid);
            const wob = (isCurrent && wobbleLeft > 0) ? ' + _w' : '';
            if (wob) wobbleLeft--;
            if (regsPer >= 2) {
                // U32/U32_SUM3 etc: valor no registrador BAIXO, 0 no alto.
                cpp += `${indent}buf[${off}] = 0; buf[${off} + 1] = (uint16_t)(${raw}${wob});  // ${pid}\n`;
            } else {
                cpp += `${indent}buf[${off}] = (uint16_t)(${raw}${wob});  // ${pid}\n`;
            }
        }
        cpp += `${indent}return true;\n`;
        return cpp;
    }

    _escStr(s) {
        return String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    }

    // ======================================================================
    // POSTO DE COMBUSTIVEL — bomba controlada pela TON (V1 ton3/ton4, V2 ton3v2/ton4v2).
    // Logica = lib pura `bomba_posto` (firmware-libs/bomba_posto, testada no host);
    // aqui so' o glue: BI/BO/AI por PAPEL (ton_bi/ton_bo/ton_ai resolvidos no front e
    // injetados em _bombaIoByEquip), MQTT (auth/req|resp, abastecimento, evento,
    // bomba, cmd/rfid_sync), NVS (lista com versao + sessao em andamento), comandos
    // de bancada (card/mat/fluxo/status/rearme/net/lista) e guarda de OTA.
    // Doc: "Posto de Combustivel na Fazenda — Como funciona" + "Teste em bancada".
    // ======================================================================
    _processBomba(ton, other, result) {
        if (result.bomba) return;  // so uma bomba por TON
        const p = other.props || {};
        const num = (v, max) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 1 && n <= (max || 8) ? n : 0; };
        const flt = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
        const pint = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };
        const bool = (v, d) => (v === undefined || v === null || v === '') ? d : !(v === false || v === 'false' || v === 0 || v === '0' || v === 'nao' || v === 'não');
        const eqId = (p.equipamento_id || '').trim();
        // BO/BI/AI vem do mapeamento PADRAO da TON (sheet da TON -> Comando/Status/Medicoes
        // -> ton_bo/ton_bi/ton_ai), resolvido por PAPEL no frontend (nome do ponto da bomba)
        // e injetado em _bombaIoByEquip[equipamento_id]. Fallback pras props = harness/override.
        const io  = (this._bombaIoByEquip && eqId && this._bombaIoByEquip[eqId]) || {};
        const iob = io.bo || {}, ioi = io.bi || {}, ioa = io.ai || {};
        const ain = ioa.nivel || null;  // {ch, mv0, mv100} do ton_ai
        result.bomba = {
            componentId: other.id,
            name: p.name || COMPONENT_TYPES[other.type].label,
            equipamento_id: eqId,
            // saidas (papel -> BO)
            bo_liga:       iob.liga      || num(p.bo_liga),
            bo_permissao:  iob.permissao || num(p.bo_permissao),
            bo_solenoide:  iob.solenoide || num(p.bo_solenoide),
            bo_sinaleiro:  iob.sinaleiro || num(p.bo_sinaleiro),
            // entradas (papel -> BI); NF = contato fechado e' o estado normal
            bi_contator:   ioi.contator  || num(p.bi_contator),
            bi_auto:       ioi.automatico|| num(p.bi_auto),
            bi_emerg:      ioi.estop     || num(p.bi_emerg),
            bi_bico:       ioi.bico      || num(p.bi_bico),
            bi_boia_min:   ioi.boia_min  || num(p.bi_boia_min),
            bi_boia_alta:  ioi.boia_alta || num(p.bi_boia_alta),
            // nivel (AI)
            ai_nivel:       (() => { const n = parseInt(ain ? ain.ch : p.ai_nivel, 10); return (n === 1 || n === 2) ? n : 0; })(),
            ai_nivel_0_mv:   ain ? (parseInt(ain.mv0, 10) || 0) : pint(p.ai_nivel_0_mv, 0) || 0,
            ai_nivel_100_mv: ain ? pint(ain.mv100, 3000) : pint(p.ai_nivel_100_mv, 3000),
            // parametros (bancada: fluxo_parado 10 s / timeout 30 s; campo: 30 s / 600 s)
            pulso_ms:        pint(p.pulso_ms, 500),
            espera_bi1_ms:   pint(p.espera_bi1_ms, 1000),
            janela_mat_s:    pint(p.janela_mat_s, 60),
            auth_timeout_s:  pint(p.auth_timeout_s, 3),
            fluxo_parado_s:  pint(p.fluxo_parado_s, 30),
            timeout_s:       pint(p.timeout_s, 600),
            nivel_min_pct:   flt(p.nivel_min_pct, 10),
            exigir_matricula: bool(p.exigir_matricula, true),
            matricula_livre:  bool(p.matricula_livre, false),   // fail-closed por padrao: lista sem matriculas NEGA
            telemetria_s:    pint(p.telemetria_s, 30),
            k_fator:         flt(p.k_fator, 450),
            uid_teste:       (p.uid_teste || 'PC-07').trim().toUpperCase(),
            mat_teste:       (p.mat_teste || '1234').trim(),
            // Leitor RFID: 'simulado' (comandos card/mat) ou 'wiegand_ai' (D0 na AI1, D1 na AI2,
            // amostrados pelo ADC em modo continuo — lib wiegand). Com Wiegand as AI ficam do leitor.
            leitor:          p.leitor_rfid === 'wiegand_ai' ? 'wiegand_ai' : 'simulado',
            wg_antirep_s:    (() => { const n = parseInt(p.wiegand_antirep_s, 10); return Number.isFinite(n) && n >= 0 && n <= 60 ? n : 2; })(),
        };
        const b = result.bomba;
        if (b.leitor === 'wiegand_ai' && b.ai_nivel) {
            result.warnings.push(`Bomba: leitor Wiegand usa a AI1 e a AI2 — o nível do tanque na AI${b.ai_nivel} foi DESLIGADO (use as boias).`);
            b.ai_nivel = 0;
        }
        if (!result.has_relays) {
            result.warnings.push('Bomba conectada a uma TON sem relés (BO) — o contator não pode ser acionado. Use TON3/TON4 (ton2 não tem BO).');
        } else {
            if (!b.bo_liga || !b.bo_permissao) result.warnings.push('Bomba: mapeie na TON os BO "Liga" (pulso) e "Permissão" (mantida) — sheet da TON → Comando.');
            if (!b.bo_solenoide) result.warnings.push('Bomba: BO "Solenoide" não mapeado (a válvula não será comandada).');
            if (!b.bi_contator) result.warnings.push('Bomba: BI "Contator" (contato auxiliar do K1) não mapeado — partida/colado não serão confirmados (modo sem confirmação).');
            if (!b.bi_auto) result.warnings.push('Bomba: BI "Auto/Manual" não mapeado — a TON assume chave em Automático.');
            if (!b.bi_emerg) result.warnings.push('Bomba: BI "Emergência" não mapeado.');
            if (!b.bi_bico) result.warnings.push('Bomba: BI "Bico" não mapeado — o fim por bico devolvido não existirá.');
        }
    }

    // main.cpp: so' o include (as definicoes vivem em src/bomba.cpp)
    _genBomba(spec) {
        return `#include "bomba.h"   // posto de combustivel: maquina de estados em src/bomba.cpp (lib bomba_posto)
bool g_cmd_from_serial = false;   // origem do comando em curso (Serial USB = acesso fisico); MQTT = false
`;
    }

    _genBombaH(spec) {
        return `// bomba.h — posto de combustivel na TON (glue gerado; logica na lib bomba_posto)
#ifndef BOMBA_H
#define BOMBA_H
#include <Arduino.h>

typedef void (*bomba_publish_fn)(const char* subtopic, const char* payload);

void bomba_init();                          // NVS (lista + sessao), config; reles ficam desligados
void bomba_loop(bomba_publish_fn publish);  // le BI/AI, roda a maquina, aplica BO, publica
bool bomba_ota_permitida();                 // so' em ociosa/bloqueada

// MQTT (chamadas pelo _onMessage do mqtt.cpp)
void bomba_set_lista(const char* json);     // <BASE>/cmd/rfid_sync (retido): lista de autorizados
void bomba_auth_resp(const char* json);     // <BASE>/auth/resp: resposta do NexON

// Comandos (Serial / <BASE>/cmd): retornam true e preenchem msg
bool bomba_cmd(const String& cmd, char* msg, size_t msg_sz);
#endif
`;
    }

    _genBombaCpp(spec) {
        const b = spec.bomba;
        // Comandos de SIMULACAO (card/mat/fluxo/net) via MQTT so' em build de bancada: topico base
        // comecando por TESTE/ ou modo Simular. Em build de CAMPO ficam so' no Serial (acesso fisico).
        const topicBase = String(spec.topicBase || (spec.mqtt && spec.mqtt.topic_base) || '');
        const bench = this._simMode() || /^TESTE\//i.test(topicBase);
        const biRead = (n) => n ? `((st >> ${n - 1}) & 1)` : null;
        // adc_read_mv(channel) da base e' 1-BASED (1=AN1, 2=AN2; V2: 3/4=AN_C). Bug anterior: passava ai_nivel-1 => AI1 lia o AN2.
        const aiCh = b.ai_nivel ? b.ai_nivel : -1;
        const wg = b.leitor === 'wiegand_ai';
        return `// bomba.cpp — glue gerado: POSTO DE COMBUSTIVEL na TON. A logica (estados, validacao,
// fins, contator colado, manual) esta em bomba_posto.cpp (lib pura, testada no host).
// Mapa: BO liga=${b.bo_liga || '—'} permissao=${b.bo_permissao || '—'} solenoide=${b.bo_solenoide || '—'} sinaleiro=${b.bo_sinaleiro || '—'};
//       BI contator=${b.bi_contator || '—'} auto=${b.bi_auto || '—'} emerg=${b.bi_emerg || '—'} bico=${b.bi_bico || '—'} boia_min=${b.bi_boia_min || '—'} boia_alta=${b.bi_boia_alta || '—'};
//       AI nivel=${b.ai_nivel || '—'} (${b.ai_nivel_0_mv}..${b.ai_nivel_100_mv} mV = 0..100 %).
// Convencao BI: contato fechado ao GND = 1 (inputs_get_state). Emergencia/boias sao NF (aberto = atuado).
#include "bomba.h"
#include "config.h"
#include "bomba_posto.h"
#include "inputs.h"
#include "relays.h"
#include "adc.h"
#include "mqtt.h"
#include <WiFi.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <time.h>
#include <esp_system.h>
${wg ? `#include "wiegand_ai.h"   // leitor RFID Wiegand: D0 na AI1, D1 na AI2 (ADC continuo)
` : ''}
extern bool g_cmd_from_serial;   // main.cpp

#define BOMBA_PULSO_MS         ${b.pulso_ms}UL
#define BOMBA_ESPERA_BI1_MS    ${b.espera_bi1_ms}UL
#define BOMBA_JANELA_MAT_MS    ${b.janela_mat_s}000UL
#define BOMBA_AUTH_TIMEOUT_MS  ${b.auth_timeout_s}000UL
#define BOMBA_FLUXO_PARADO_MS  ${b.fluxo_parado_s}000UL
#define BOMBA_TEMPO_MAX_MS     ${b.timeout_s}000UL
#define BOMBA_NIVEL_MIN_PCT    ${Number(b.nivel_min_pct).toFixed(2)}f
#define BOMBA_EXIGIR_MAT       ${b.exigir_matricula ? 1 : 0}
#define BOMBA_MAT_LIVRE        ${b.matricula_livre ? 1 : 0}   // 1 = matricula digitada nao e' conferida (opcao explicita)
#define BOMBA_SIM_CMDS         ${bench ? 1 : 0}   // 1 = bancada (TESTE/ ou Simular): card/mat/fluxo/net aceitos por MQTT; 0 = campo: so' pelo Serial
#define BOMBA_TELEMETRIA_MS    ${b.telemetria_s}000UL
#define BOMBA_NIVEL_BAIXO_MS   3000UL   // AI abaixo do minimo precisa persistir isto p/ encerrar (amostra ruim nao corta)
#define BOMBA_BOOT_SETTLE_MS   500UL    // espera as entradas do MCP estabilizarem (3 scans de 50 ms) antes do 1o tick
#define BOMBA_AI_0_MV          ${Number(b.ai_nivel_0_mv || 0).toFixed(1)}f
#define BOMBA_AI_100_MV        ${Number(b.ai_nivel_100_mv).toFixed(1)}f
#define BOMBA_K_FATOR          ${Number(b.k_fator).toFixed(2)}f
#define BOMBA_UID_TESTE        "${b.uid_teste}"
#define BOMBA_MAT_TESTE        "${b.mat_teste}"
${wg ? `#define BOMBA_WG_ANTIREP_MS    ${b.wg_antirep_s * 1000}UL   // mesma tag dentro desta janela e' ignorada
` : ''}
static bomba::Maquina*  _m = nullptr;
static bomba_publish_fn _pub = nullptr;
static char   _pubPend[3][256]; static uint8_t _pubPendN = 0;   // eventos gerados antes do publish existir
static float  _fluxo_lpm = 0;         // bancada: comando "fluxo"; campo: fluxometro (bomba_set_fluxo)
static bool   _net_forcado_off = false;
static unsigned long _lastTel = 0, _lastSessaoSave = 0;
static bool   _relayLast[5] = {false,false,false,false,false};
static uint32_t _seqEvento = 0;
static bool   _sessaoAberta = false;
${wg ? `static wiegand::Teclado _tec(15000, 12);   // matricula: digitos + '#'; '*' apaga; 15 s sem tecla apaga
static char     _ultTag[12] = "";          // ultima tag lida (cadastro pelo NexON)
static uint32_t _ultTagMs = 0;
static bool     _wgBruto = false;          // 'wg bruto on': imprime cada quadro
` : ''}
static void _emitir(const char* sub, const char* payload) {
    if (_pub) { _pub(sub, payload); return; }
    if (_pubPendN < 3) { strncpy(_pubPend[_pubPendN], payload, 255); _pubPend[_pubPendN][255] = 0; _pubPendN++; }
}
static long _epochDe(uint32_t ms) {
    time_t now = time(nullptr);
    if (now < 1700000000) return 0;   // sem NTP: 0 (o backend usa a hora de chegada)
    long delta = (long)((millis() - ms) / 1000UL);
    return (long)now - delta;
}
// Nivel (AI): MEDIANA das ultimas 9 amostras (1 a cada 20 ms). Uma amostra ruim (contato, ruido,
// glitch do ADC) nao vira "nivel baixo". Bancada 22/09: pilha com mau contato caia a 0 por 1 amostra.
static float _nivelPct() {
${aiCh >= 0 ? `    static float am[9]; static uint8_t n = 0, idx = 0; static uint32_t t_am = 0;
    uint32_t now = millis();
    if (n == 0 || now - t_am >= 20) { t_am = now; am[idx] = adc_read_mv(${aiCh}); idx = (uint8_t)((idx + 1) % 9); if (n < 9) n++; }
    float s[9]; for (uint8_t i = 0; i < n; i++) s[i] = am[i];
    for (uint8_t i = 1; i < n; i++) { float v = s[i]; int j = i - 1; while (j >= 0 && s[j] > v) { s[j + 1] = s[j]; j--; } s[j + 1] = v; }
    float mv = s[n / 2];
    float span = (BOMBA_AI_100_MV - BOMBA_AI_0_MV); if (span < 1.0f) span = 1.0f;
    float pct = (mv - BOMBA_AI_0_MV) / span * 100.0f;
    if (pct < 0) pct = 0; if (pct > 100) pct = 100;
    return pct;` : `    return -1.0f;   // sem transmissor de nivel mapeado`}
}

// ---- persistencia (NVS ns "posto"): lista (JSON retido) + sessao em andamento ----
// Bloqueio (falha_partida / contator_colado) PERSISTE no NVS: reset ou queda de energia nao destrava —
// so' o comando/botao 'rearme' (bancada 22/09: o bloqueio sumia ao religar a TON).
static void _salvarBloqueio(const char* motivo) {
    Preferences pr; if (!pr.begin("posto", false)) return;
    if (motivo && motivo[0]) pr.putString("bloq", motivo); else pr.remove("bloq");
    pr.end();
}
static void _salvarSessao(bool aberta) {
    Preferences pr; if (!pr.begin("posto", false)) return;
    if (!aberta) { pr.remove("sessao"); pr.end(); _sessaoAberta = false; return; }
    char j[200];
    snprintf(j, sizeof(j), "{\\"uid\\":\\"%s\\",\\"matricula\\":\\"%s\\",\\"inicio\\":%ld,\\"nivel_antes\\":%.0f,\\"litros\\":%.2f,\\"validacao\\":\\"%s\\"}",
             _m->uidAtual(), _m->matAtual(), _epochDe(millis()), _m->entradas().nivel_pct, _m->litros(), bomba::validacaoNome(_m->validacaoAtual()));
    pr.putString("sessao", j); pr.end(); _sessaoAberta = true;
}
static void _publicarSessaoInterrompida() {
    Preferences pr; if (!pr.begin("posto", true)) return;
    String s = pr.getString("sessao", ""); pr.end();
    if (!s.length()) return;
    StaticJsonDocument<256> d; if (deserializeJson(d, s)) { _salvarSessao(false); return; }
    char p[300];
    snprintf(p, sizeof(p), "{\\"uid\\":\\"%s\\",\\"matricula\\":\\"%s\\",\\"litros\\":%.2f,\\"inicio\\":%ld,\\"fim\\":0,\\"nivel_antes\\":%.0f,\\"nivel_depois\\":%.0f,\\"fim_motivo\\":\\"queda_energia\\",\\"validacao\\":\\"%s\\",\\"status\\":\\"queda_energia\\"}",
             d["uid"] | "", d["matricula"] | "", (float)(d["litros"] | 0.0f), (long)(d["inicio"] | 0L), (float)(d["nivel_antes"] | -1.0f), _nivelPct(), d["validacao"] | "offline");
    _emitir("abastecimento", p);
    Serial.println("[BOMBA] sessao interrompida por queda de energia/reset: transacao publicada");
    _salvarSessao(false);
}
static void _carregarLista(bomba::Lista& L, const char* json, bool persistir) {
    // v2: {"versao":N,"tags":[{"uid":"PC-07","mats":["1234"],"limite":0}],"mats":["1234"]}
    // legado: {"uids":["AABBCCDD"]}
    DynamicJsonDocument d(6144);
    if (deserializeJson(d, json)) { Serial.println("[BOMBA] lista invalida (JSON)"); return; }
    L.limpar();
    L.versao = d["versao"] | 0;
    for (JsonVariant v : d["uids"].as<JsonArray>()) L.adicionarTag(v.as<const char*>(), 0);
    for (JsonObject t : d["tags"].as<JsonArray>()) {
        const char* uid = t["uid"] | ""; if (!*uid) continue;
        L.adicionarTag(uid, t["limite"] | 0.0f);
        for (JsonVariant m : t["mats"].as<JsonArray>()) L.adicionarMatDaTag(uid, m.as<const char*>());
    }
    for (JsonVariant m : d["mats"].as<JsonArray>()) L.adicionarMat(m.as<const char*>());
    Serial.printf("[BOMBA] lista v%lu: %d tags, %d matriculas\\n", (unsigned long)L.versao, L.ntags(), L.nmats());
    if (L.ntags() == 0) Serial.println("[BOMBA] AVISO: lista SEM tags — ninguem autorizado offline (fail-closed)");
#if BOMBA_EXIGIR_MAT && !BOMBA_MAT_LIVRE
    if (L.nmats() > 0) { /* ok */ } else {
        bool algumaTagComMat = false;
        for (int i = 0; i < L.ntags(); i++) { /* Lista nao expoe tags; o glue so' avisa pelo total */ (void)i; }
        (void)algumaTagComMat;
        Serial.println("[BOMBA] AVISO: lista sem matriculas — com 'exigir matricula' toda matricula sera NEGADA offline (ligue 'matricula livre' se for intencional)");
    }
#endif
    if (persistir) {
        size_t n = strlen(json);
        Preferences pr; if (pr.begin("posto", false)) { if (n < 3900) pr.putString("lista", json); else Serial.println("[BOMBA] lista > 3,9 kB: nao persistida"); pr.end(); }
    }
}

// ---- ouvinte: maquina -> MQTT ----
struct _Ouv : public bomba::Ouvinte {
    void aoPedirAutorizacao(const char* req_id, const char* uid, const char* mat) override {
        char p[160];
        snprintf(p, sizeof(p), "{\\"req_id\\":\\"%s\\",\\"uid\\":\\"%s\\",\\"matricula\\":\\"%s\\",\\"mac\\":\\"%s\\"}", req_id, uid, mat, WiFi.macAddress().c_str());
        _emitir("auth/req", p);
        Serial.printf("[BOMBA] auth/req %s uid=%s mat=%s\\n", req_id, uid, mat);
    }
    void aoEvento(const char* tipo, const char* motivo, const char* uid, const char* mat) override {
        char p[220];
        snprintf(p, sizeof(p), "{\\"tipo\\":\\"%s\\",\\"motivo\\":\\"%s\\",\\"uid\\":\\"%s\\",\\"matricula\\":\\"%s\\",\\"seq\\":%lu,\\"ts\\":%ld}",
                 tipo, motivo, uid ? uid : "", mat ? mat : "", (unsigned long)(++_seqEvento), _epochDe(millis()));
        _emitir("evento", p);
        Serial.printf("[BOMBA] evento %s (%s) uid=%s mat=%s\\n", tipo, motivo, uid ? uid : "", mat ? mat : "");
    }
    void aoTransacao(const bomba::Transacao& t) override {
        char p[360];
        snprintf(p, sizeof(p),
            "{\\"uid\\":\\"%s\\",\\"matricula\\":\\"%s\\",\\"litros\\":%.2f,\\"inicio\\":%ld,\\"fim\\":%ld,\\"nivel_antes\\":%.0f,\\"nivel_depois\\":%.0f,"
            "\\"fim_motivo\\":\\"%s\\",\\"validacao\\":\\"%s\\",\\"status\\":\\"%s\\"}",
            t.uid, t.matricula, t.litros, _epochDe(t.inicio_ms), _epochDe(t.fim_ms), t.nivel_antes, t.nivel_depois,
            t.fim_motivo, bomba::validacaoNome(t.validacao), t.fim_motivo);
        _emitir("abastecimento", p);
        _salvarSessao(false);
        Serial.printf("[BOMBA] TRANSACAO %s uid=%s mat=%s litros=%.2f (%s)\\n", t.fim_motivo, t.uid, t.matricula, t.litros, bomba::validacaoNome(t.validacao));
    }
    void aoMudarEstado(bomba::Estado de, bomba::Estado para) override {
        static unsigned long _tEstado = 0;
        unsigned long agora = millis();
        Serial.printf("[BOMBA] %s -> %s  (+%lu ms | t=%lu)\\n", bomba::estadoNome(de), bomba::estadoNome(para), _tEstado ? (agora - _tEstado) : 0UL, agora);
        _tEstado = agora;
        if (para == bomba::ABASTECENDO) _salvarSessao(true);
        if (para == bomba::BLOQUEADA) _salvarBloqueio(_m ? _m->motivoBloqueio() : "restaurado");
        if (de == bomba::BLOQUEADA) _salvarBloqueio(nullptr);
        _lastTel = 0;   // forca telemetria na proxima volta
    }
};
static _Ouv _ouv;

static void _telemetria() {
    const bomba::Entradas& e = _m->entradas();
    char p[${wg ? 520 : 420}];
    snprintf(p, sizeof(p),
        "{\\"estado\\":\\"%s\\",\\"nivel_pct\\":%.0f,\\"litros\\":%.2f,\\"uid\\":\\"%s\\",\\"matricula\\":\\"%s\\",\\"lista_versao\\":%lu,\\"lista_tags\\":%d,"
        "\\"contator\\":%d,\\"automatico\\":%d,\\"emergencia\\":%d,\\"bico_no_suporte\\":%d,\\"boia_min\\":%d,\\"boia_alta\\":%d,\\"fluxo_lpm\\":%.1f,"
        "\\"online\\":%d,\\"validacao\\":\\"%s\\",\\"motivo_bloqueio\\":\\"%s\\",\\"ver\\":\\"%s\\"${wg ? ',\\"leitor\\":\\"wiegand\\",\\"ultima_tag\\":\\"%s\\",\\"ultima_tag_s\\":%ld' : ''}}",
        bomba::estadoNome(_m->estado()), e.nivel_pct, _m->litros(), _m->uidAtual(), _m->matAtual(),
        (unsigned long)_m->lista().versao, _m->lista().ntags(),
        e.contator ? 1 : 0, e.automatico ? 1 : 0, e.emergencia ? 1 : 0, e.bico_no_suporte ? 1 : 0, e.nivel_baixo_boia ? 1 : 0, e.boia_alta ? 1 : 0,
        _fluxo_lpm, _m->online() ? 1 : 0, bomba::validacaoNome(_m->validacaoAtual()), _m->motivoBloqueio(), FIRMWARE_VERSION${wg ? `,
        _ultTag, _ultTagMs ? (long)((millis() - _ultTagMs) / 1000UL) : -1L` : ''});
    _emitir("bomba", p);
}

static void _aplicarRele(int idx, int bo, bool on) {
    if (!bo) return;
    if (_relayLast[idx] == on) return;
    _relayLast[idx] = on;
    relay_set(bo, on);
}

// ---- API ----
// Entradas BI com anti-repique (debounce): chave seletora, botao de emergencia, gancho do bico e
// contato auxiliar sao mecanicos. A maquina so' ve o novo valor depois de BOMBA_DEBOUNCE_MS estavel,
// bit a bit (um contato oscilando nao segura os outros). Bancada 22/09: jumper da chave Auto mal
// preso gerou 8 trocas ociosa<->manual em 90 s (evento + transacao a cada troca).
#ifndef BOMBA_DEBOUNCE_MS
#define BOMBA_DEBOUNCE_MS 100
#endif
static uint8_t _lerBiFiltrado() {
    static uint8_t raw_ant = 0, estavel = 0; static uint32_t t_bit[8]; static bool init = false;
    uint8_t raw = inputs_get_state(); uint32_t now = millis();
    if (!init) { init = true; raw_ant = estavel = raw; for (int i = 0; i < 8; i++) t_bit[i] = now; return raw; }
    for (int i = 0; i < 8; i++) {
        uint8_t m = (uint8_t)(1u << i);
        if ((raw & m) != (raw_ant & m)) { raw_ant = (uint8_t)((raw_ant & ~m) | (raw & m)); t_bit[i] = now; }
        else if ((estavel & m) != (raw & m) && now - t_bit[i] >= BOMBA_DEBOUNCE_MS) {
            estavel = (uint8_t)((estavel & ~m) | (raw & m));
            Serial.printf("[BOMBA] BI%d -> %d (t=%lu)\\n", i + 1, (raw & m) ? 1 : 0, (unsigned long)now);
        }
    }
    return estavel;
}

void bomba_init() {
    // Serial USB-CDC: se o host (monitor) parar de ler, escrever NAO pode bloquear o loop da bomba.
    Serial.setTxTimeoutMs(0);
    // WiFi: modem-sleep DESLIGADO neste firmware. Com o power-save padrao do ESP32 a entrega MQTT
    // chegava em rajadas 3..50 s atrasadas (perda de pacote + retransmissao TCP) e o auth/req tem
    // so' 3 s p/ ir e voltar. WIFI_PS_NONE custa ~60 mA a mais (TON e' alimentada por fonte 5 V/2 A).
    WiFi.setSleep(false);
    bomba::Config c;
    c.pulso_bo1_ms = BOMBA_PULSO_MS; c.espera_bi1_ms = BOMBA_ESPERA_BI1_MS; c.janela_mat_ms = BOMBA_JANELA_MAT_MS;
    c.auth_timeout_ms = BOMBA_AUTH_TIMEOUT_MS; c.fluxo_parado_ms = BOMBA_FLUXO_PARADO_MS; c.tempo_max_ms = BOMBA_TEMPO_MAX_MS;
    c.nivel_min_pct = BOMBA_NIVEL_MIN_PCT; c.nivel_baixo_ms = BOMBA_NIVEL_BAIXO_MS; c.exigir_matricula = BOMBA_EXIGIR_MAT != 0; c.matricula_livre = BOMBA_MAT_LIVRE != 0;
    c.tem_contator_aux = ${b.bi_contator ? 'true' : 'false'};
    c.rng = esp_random;   // req_id do auth/req com nonce (T8.3)
    static bomba::Maquina m(c, &_ouv);
    _m = &m;
    // reles: garantidamente desligados no boot (relays_init ja fez; reforca)
${[b.bo_liga, b.bo_permissao, b.bo_solenoide, b.bo_sinaleiro].filter(Boolean).map(n => `    relay_set(${n}, false);`).join('\n')}
    Preferences pr;
    String bloq;
    if (pr.begin("posto", true)) {
        String lista = pr.getString("lista", ""); bloq = pr.getString("bloq", ""); pr.end();
        if (lista.length()) _carregarLista(_m->lista(), lista.c_str(), false);
    }
    if (bloq.length()) {
        _m->bloquear(bloq.c_str(), millis());
        Serial.printf("[BOMBA] BLOQUEIO restaurado do NVS (%s): reset nao destrava, use 'rearme'\\n", bloq.c_str());
    }
    Serial.printf("[OK] Posto de combustivel: maquina de estados (lista v%lu, %d tags) — comandos: card/mat/fluxo/status/rearme/net/lista${wg ? '/wg' : ''}\\n",
                  (unsigned long)_m->lista().versao, _m->lista().ntags());
${wg ? `    if (wiegand_ai_init(BOMBA_WG_ANTIREP_MS)) Serial.println("[WIEGAND] leitor ativo: D0 na AI1, D1 na AI2 (comando 'wg' p/ diagnostico)");
    else Serial.println("[WIEGAND] ERRO: ADC continuo nao iniciou — leitor desativado (comandos card/mat seguem)");
` : ''}}

bool bomba_ota_permitida() { return !_m || _m->otaPermitida(); }

void bomba_set_lista(const char* json) { if (_m) _carregarLista(_m->lista(), json, true); }

void bomba_auth_resp(const char* json) {
    if (!_m) return;
    StaticJsonDocument<256> d;
    if (deserializeJson(d, json)) { Serial.println("[BOMBA] auth/resp invalida"); return; }
    _m->respostaAuth(d["req_id"] | "", d["ok"] | false, d["motivo"] | "", d["limite_litros"] | 0.0f, millis());
}

void bomba_loop(bomba_publish_fn publish) {
    if (!_m) return;
    // Boot: o MCP so' tem estado valido apos 3 scans (150 ms); antes disso tudo le "aberto" e a maquina
    // entraria em MANUAL (evento espurio a cada boot). O filtro das BI inicializa depois da espera.
    static uint32_t t_boot = 0; if (!t_boot) t_boot = millis() ? millis() : 1;
    if (millis() - t_boot < BOMBA_BOOT_SETTLE_MS) return;
    if (publish && _pub != publish) {
        _pub = publish;
        _publicarSessaoInterrompida();
        for (uint8_t i = 0; i < _pubPendN; i++) _pub("evento", _pubPend[i]);
        _pubPendN = 0;
    }
    uint8_t st = _lerBiFiltrado();   // BI com anti-repique (100 ms, bit a bit)
    bomba::Entradas in;
    in.contator         = ${biRead(b.bi_contator) || 'false'};
    in.automatico       = ${b.bi_auto ? biRead(b.bi_auto) : 'true'};
    in.emergencia       = ${b.bi_emerg ? `!${biRead(b.bi_emerg)}` : 'false'};          // NF: aberto = atuado
    in.bico_no_suporte  = ${b.bi_bico ? biRead(b.bi_bico) : 'true'};
    in.nivel_baixo_boia = ${b.bi_boia_min ? `!${biRead(b.bi_boia_min)}` : 'false'};     // NF
    in.boia_alta        = ${b.bi_boia_alta ? `!${biRead(b.bi_boia_alta)}` : 'false'};   // NF
    in.nivel_pct        = _nivelPct();
    in.fluxo_lpm        = _fluxo_lpm;
    (void)st;
    // C4 anti-travamento: reles sem controle no I2C com a bomba fora de ociosa/bloqueada
    // por mais de 5 s -> bloqueia (persistido no NVS) e reinicia a TON (reinicializa os MCP
    // com tudo desligado). A emergencia FISICA em serie com a bobina do K1 e' a protecao final.
    {
        static unsigned long _tIoFalha = 0;
        if (relays_io_fault() && _m->estado() != bomba::OCIOSA && _m->estado() != bomba::BLOQUEADA) {
            if (!_tIoFalha) _tIoFalha = millis();
            if (millis() - _tIoFalha > 5000UL) {
                Serial.println("[BOMBA] reles sem controle (I2C) - BLOQUEANDO e reiniciando a TON");
                _ouv.aoEvento("io_falha", "i2c", _m->uidAtual(), _m->matAtual());
                _m->bloquear("io_falha", millis());
                mqtt_request_restart("io_falha", 2000);
                _tIoFalha = 0;
            }
        } else _tIoFalha = 0;
    }
    _m->setOnline(!_net_forcado_off && mqtt_connected());
${wg ? `    // Leitor Wiegand: eventos da tarefa do ADC (tag / tecla / quadro descartado)
    {
        wiegand::Evento ev;
        while (wiegand_ai_evento(ev)) {
            uint32_t now = millis();
            if (ev.tipo == wiegand::TAG) {
                Serial.printf("[WIEGAND] uid=%s bits=%u paridade=ok\\n", ev.uid, (unsigned)ev.bits);
                strncpy(_ultTag, ev.uid, sizeof(_ultTag) - 1); _ultTag[sizeof(_ultTag) - 1] = 0; _ultTagMs = now;
                _tec.limpar();
                _m->cartao(ev.uid, now);
                _lastTel = 0;   // NexON ve a tag lida na hora (cadastro)
            } else if (ev.tipo == wiegand::TECLA) {
                Serial.printf("[WIEGAND] tecla %c\\n", wiegand::caractereTecla((int)ev.valor));
                if (_tec.tecla(ev.valor, now)) { Serial.printf("[WIEGAND] matricula=%s\\n", _tec.texto()); _m->matricula(_tec.texto(), now); }
            } else if (ev.tipo == wiegand::INVALIDO) {
                Serial.printf("[WIEGAND] quadro descartado: %s (bits=%u)\\n", ev.motivo ? ev.motivo : "?", (unsigned)ev.bits);
            }
            if (_wgBruto) wiegand_ai_imprimir(true);
        }
        _tec.tick(millis());
    }
` : ''}    _m->tick(millis(), in);
    const bomba::Saidas& o = _m->saidas();
    _aplicarRele(0, ${b.bo_liga || 0}, o.liga);
    _aplicarRele(1, ${b.bo_permissao || 0}, o.permissao);
    _aplicarRele(2, ${b.bo_solenoide || 0}, o.solenoide);
    _aplicarRele(3, ${b.bo_sinaleiro || 0}, o.sinaleiro);
    if (_m->estado() == bomba::ABASTECENDO && millis() - _lastSessaoSave > 5000) { _lastSessaoSave = millis(); _salvarSessao(true); }
    if (millis() - _lastTel > BOMBA_TELEMETRIA_MS) { _lastTel = millis(); _telemetria(); }
}

bool bomba_cmd(const String& cmdIn, char* msg, size_t msg_sz) {
    if (!_m) return false;
    String cmd = cmdIn; cmd.trim();
    String low = cmd; low.toLowerCase();
#if !BOMBA_SIM_CMDS
    // Build de CAMPO: simulacao (card/mat/fluxo/net) so' com acesso fisico (Serial USB). Por MQTT: recusa.
    if (!g_cmd_from_serial && (low.startsWith("card") || low.startsWith("mat") || low.startsWith("fluxo") || low.startsWith("net "))) {
        Serial.printf("[BOMBA] comando de simulacao recusado por MQTT em build de campo: %s\\n", cmd.c_str());
        snprintf(msg, msg_sz, "sim_cmd_recusado_build_campo"); return true;
    }
#endif
    if (low.startsWith("card ")) {
        String u = cmd.substring(5); u.trim(); u.toUpperCase();
        if (!u.length()) u = BOMBA_UID_TESTE;
        _m->cartao(u.c_str(), millis()); snprintf(msg, msg_sz, "card_%s_%s", u.c_str(), bomba::estadoNome(_m->estado())); return true;
    }
    if (low == "card") { _m->cartao(BOMBA_UID_TESTE, millis()); snprintf(msg, msg_sz, "card_%s", BOMBA_UID_TESTE); return true; }
    if (low.startsWith("mat ")) {
        String m = cmd.substring(4); m.trim();
        if (!m.length()) m = BOMBA_MAT_TESTE;
        _m->matricula(m.c_str(), millis()); snprintf(msg, msg_sz, "mat_%s_%s", m.c_str(), bomba::estadoNome(_m->estado())); return true;
    }
    if (low == "mat") { _m->matricula(BOMBA_MAT_TESTE, millis()); snprintf(msg, msg_sz, "mat_%s", BOMBA_MAT_TESTE); return true; }
    if (low.startsWith("fluxo")) {
        String v = cmd.substring(5); v.trim();
        _fluxo_lpm = v.length() ? v.toFloat() : 0.0f; if (_fluxo_lpm < 0) _fluxo_lpm = 0;
        snprintf(msg, msg_sz, "fluxo_%.1f_lpm", _fluxo_lpm); return true;
    }
${wg ? `    if (low == "wg" || low == "wiegand") {
        wiegand_ai_imprimir(true);
        snprintf(msg, msg_sz, "wg_ultima_%s", _ultTag[0] ? _ultTag : "nenhuma"); return true;
    }
    if (low == "wg limpar" || low == "limpar") { wiegand_ai_limpar(); _tec.limpar(); snprintf(msg, msg_sz, "wg_limpo"); return true; }
    if (low == "wg bruto on")  { _wgBruto = true;  snprintf(msg, msg_sz, "wg_bruto_on");  return true; }
    if (low == "wg bruto off") { _wgBruto = false; snprintf(msg, msg_sz, "wg_bruto_off"); return true; }
` : ''}    if (low == "rearme") { _m->rearme(millis()); snprintf(msg, msg_sz, "rearme_%s", bomba::estadoNome(_m->estado())); return true; }
    if (low == "net off") { _net_forcado_off = true;  snprintf(msg, msg_sz, "net_off_forcado"); return true; }
    if (low == "net on")  { _net_forcado_off = false; snprintf(msg, msg_sz, "net_on"); return true; }
    if (low == "lista") {
        const bomba::Lista& L = _m->lista();
        Serial.printf("[BOMBA] lista v%lu: %d tags, %d matriculas\\n", (unsigned long)L.versao, L.ntags(), L.nmats());
        snprintf(msg, msg_sz, "lista_v%lu_%dtags", (unsigned long)L.versao, L.ntags()); return true;
    }
    if (low == "status") {
        const bomba::Entradas& e = _m->entradas();
        Serial.printf("[BOMBA] estado=%s uid=%s mat=%s litros=%.2f nivel=%.0f%% (an1=%.0f an2=%.0f mV${wg ? ' = repouso do leitor' : ''}) fluxo=%.1f L/min | contator=%d auto=%d emerg=%d bico=%d boia_min=%d boia_alta=%d | online=%d lista=v%lu(%d) ver=%s\\n",
            bomba::estadoNome(_m->estado()), _m->uidAtual(), _m->matAtual(), _m->litros(), e.nivel_pct, ${wg ? 'wiegand_ai_repouso_mv(0), wiegand_ai_repouso_mv(1)' : 'adc_read_mv(1), adc_read_mv(2)'}, _fluxo_lpm,
            e.contator, e.automatico, e.emergencia, e.bico_no_suporte, e.nivel_baixo_boia, e.boia_alta,
            _m->online() ? 1 : 0, (unsigned long)_m->lista().versao, _m->lista().ntags(), FIRMWARE_VERSION);
        _telemetria();
        snprintf(msg, msg_sz, "status_%s", bomba::estadoNome(_m->estado())); return true;
    }
    return false;
}
`;
    }

    // Leitor Wiegand: lib pura (copia byte-identica de firmware-libs/wiegand/wiegand.h — o smoke confere)
    _genWiegandLibH() {
        return `// ============================================================================
// wiegand — leitor RFID/teclado Wiegand amostrado pelo ADC (TON-V2: D0 na AI1,
// D1 na AI2). C++ puro, sem Arduino: testado no host (test_wiegand.cpp).
//
// Camadas:
//   Detector       — 1 por linha: recebe as amostras cruas do ADC (com o instante
//                    em us) e devolve cada pulso (inicio + largura). O nivel de
//                    repouso e' calibrado sozinho (media lenta); pulso = amostra
//                    abaixo de 40 % do repouso, fim acima de 60 % (histerese).
//   Decodificador  — junta os pulsos das duas linhas em quadros (fim do quadro =
//                    silencio) e classifica: 26/34 bits = TAG (paridades),
//                    4/8 bits = TECLA. Tag repetida dentro da janela e' ignorada.
//   Teclado        — acumula as teclas: digitos, '*' apaga, '#' fecha a matricula.
//
// Wiegand: repouso alto; bit 0 = pulso baixo no D0, bit 1 = pulso baixo no D1.
// 26 bits = paridade PAR (bits 0..12) + 24 dados + paridade IMPAR (bits 13..25).
// 34 bits = paridade PAR (0..16) + 32 dados + paridade IMPAR (17..33).
// Teclado: 4 bits por tecla (0-9, 10 = '*', 11 = '#') ou 8 bits (nibble alto =
// complemento do baixo).
// ============================================================================
#ifndef WIEGAND_H
#define WIEGAND_H
#include <stdint.h>
#include <stddef.h>

namespace wiegand {

static const int MAX_BITS = 64;

// ---------------------------------------------------------------------------
// Detector de pulso de UMA linha a partir das amostras do ADC
// ---------------------------------------------------------------------------
struct Pulso {
    uint32_t inicio_us;
    uint32_t largura_us;
};

class Detector {
public:
    // piso_repouso: abaixo disso a linha e' considerada sem sinal (desligada/solta);
    // largura_max_us: pulso mais longo que isso nao e' bit (fio solto, curto).
    explicit Detector(uint16_t piso_repouso = 600, uint32_t largura_max_us = 3000);
    // Uma amostra crua (0..4095) no instante t_us. Retorna true quando um pulso termina.
    bool amostra(uint16_t v, uint32_t t_us, Pulso& out);
    uint16_t repouso() const { return (uint16_t)(_repouso_x16 >> 4); }
    bool temSinal() const { return repouso() >= _piso; }
    bool emPulso() const { return _emPulso; }
    // estatisticas
    uint32_t pulsos() const { return _pulsos; }
    uint32_t longos() const { return _longos; }        // descartados por largura > max
    uint32_t larguraMin() const { return _lmin; }
    uint32_t larguraMax() const { return _lmax; }
    uint16_t minimoVisto() const { return _vmin; }       // menor amostra desde o ultimo limparStats
    void limparStats();
private:
    uint32_t _repouso_x16;
    bool     _calibrado;
    uint16_t _piso;
    uint32_t _lmax_aceito;
    bool     _emPulso;
    uint32_t _t0;
    uint32_t _pulsos, _longos, _lmin, _lmax;
    uint16_t _vmin;
};

// ---------------------------------------------------------------------------
// Quadro -> evento
// ---------------------------------------------------------------------------
enum TipoEvento { NENHUM = 0, TAG, TECLA, INVALIDO, REPETIDO };

struct Evento {
    TipoEvento tipo;
    uint8_t    bits;        // tamanho do quadro
    uint32_t   valor;       // TAG: dados (24 ou 32 bits); TECLA: 0..11
    char       uid[12];     // TAG: hexa maiusculo (6 ou 8 digitos)
    const char* motivo;     // INVALIDO: "paridade", "bits_N", "tecla", "excesso"
};

struct Config {
    uint32_t fim_quadro_us = 25000;   // silencio que fecha o quadro
    uint32_t antirep_ms    = 2000;    // mesma tag dentro desta janela = REPETIDO (0 = desliga)
};

class Decodificador {
public:
    explicit Decodificador(const Config& c = Config());
    // Um bit detectado: linha 0 = D0 (bit 0), 1 = D1 (bit 1).
    void adicionarBit(uint8_t linha, uint32_t inicio_us, uint32_t largura_us);
    // Chamar periodicamente; fecha o quadro depois do silencio. true = gerou evento.
    bool tick(uint32_t agora_us, Evento& ev);
    // ultimo quadro (diagnostico)
    uint8_t  ultimoN() const { return _uN; }
    uint8_t  ultimoBit(int i) const { return (uint8_t)((_uBits >> (63 - i)) & 1u); }
    uint32_t ultimaLargura(int i) const { return _uLarg[i]; }
    uint32_t ultimoIntervalo(int i) const { return _uInt[i]; }   // i >= 1: inicio(i) - inicio(i-1)
    // estatisticas
    uint32_t quadros = 0, tags = 0, teclas = 0, invalidos = 0, repetidos = 0;
    const char* ultimoMotivo = "";
    void limparStats();
private:
    Config   _c;
    uint64_t _bits;
    uint8_t  _n;
    bool     _excesso;
    uint32_t _tUltimo;
    uint32_t _larg[MAX_BITS];
    uint32_t _ini[MAX_BITS];
    // copia do ultimo quadro fechado
    uint64_t _uBits;
    uint8_t  _uN;
    uint32_t _uLarg[MAX_BITS];
    uint32_t _uInt[MAX_BITS];
    // anti-repeticao
    uint32_t _ultDados;
    uint8_t  _ultBits;
    uint32_t _ultTagMs;
    bool     _temUlt;
    bool _classificar(uint32_t agora_us, Evento& ev);
};

// ---------------------------------------------------------------------------
// Teclado: matricula por digitos, '#' confirma, '*' apaga
// ---------------------------------------------------------------------------
class Teclado {
public:
    explicit Teclado(uint32_t timeout_ms = 15000, uint8_t max_digitos = 12);
    // Retorna true quando '#' fecha uma matricula (texto() valido ate a proxima tecla).
    bool tecla(uint32_t k, uint32_t agora_ms);
    void tick(uint32_t agora_ms);           // timeout sem tecla apaga o que foi digitado
    const char* texto() const { return _fechado; }
    const char* parcial() const { return _buf; }
    void limpar();
private:
    uint32_t _timeout;
    uint8_t  _max;
    char     _buf[16];
    char     _fechado[16];
    uint8_t  _n;
    uint32_t _tUlt;
};

// ---------------------------------------------------------------------------
// Funcoes puras (expostas para teste)
// ---------------------------------------------------------------------------
// q = bits do quadro, o primeiro bit recebido no MSB (bit n-1 do inteiro).
bool paridade26(uint32_t q, uint32_t& dados24);
bool paridade34(uint64_t q, uint32_t& dados32);
int  tecla4(uint32_t v);      // 0..11 ou -1
int  tecla8(uint32_t v);      // 0..11 ou -1 (nibble alto = complemento)
void hexa(uint32_t v, uint8_t digitos, char* out);   // out >= digitos + 1
char caractereTecla(int k);   // '0'..'9', '*', '#', '?'

}  // namespace wiegand
#endif
`;
    }

    // copia byte-identica de firmware-libs/wiegand/wiegand.cpp
    _genWiegandLibCpp() {
        return `// wiegand.cpp — ver wiegand.h. C++ puro.
#include "wiegand.h"
#include <string.h>

namespace wiegand {

// ---------------------------------------------------------------------------
// Detector
// ---------------------------------------------------------------------------
Detector::Detector(uint16_t piso_repouso, uint32_t largura_max_us)
    : _repouso_x16(0), _calibrado(false), _piso(piso_repouso), _lmax_aceito(largura_max_us),
      _emPulso(false), _t0(0), _pulsos(0), _longos(0), _lmin(0), _lmax(0), _vmin(0xFFFF) {}

void Detector::limparStats() {
    _pulsos = 0; _longos = 0; _lmin = 0; _lmax = 0; _vmin = 0xFFFF;
}

bool Detector::amostra(uint16_t v, uint32_t t_us, Pulso& out) {
    if (v < _vmin) _vmin = v;
    if (!_calibrado) { _repouso_x16 = (uint32_t)v << 4; _calibrado = true; return false; }
    uint32_t rep = _repouso_x16 >> 4;
    uint32_t limBaixo = rep * 4 / 10;   // entra no pulso abaixo de 40 % do repouso
    uint32_t limAlto  = rep * 6 / 10;   // sai do pulso acima de 60 %
    if (!_emPulso) {
        if (rep >= _piso && v < limBaixo) { _emPulso = true; _t0 = t_us; return false; }
        // repouso: media lenta (1/64) — acompanha deriva da fonte, ignora o pulso
        _repouso_x16 = _repouso_x16 - (_repouso_x16 >> 6) + ((uint32_t)v << 4 >> 6);
        return false;
    }
    if (v <= limAlto) {
        // ainda no pulso; pulso longo demais = linha presa/solta: abandona e recalibra
        if ((uint32_t)(t_us - _t0) > _lmax_aceito) { _emPulso = false; _longos++; _calibrado = false; }
        return false;
    }
    _emPulso = false;
    uint32_t larg = (uint32_t)(t_us - _t0);
    if (larg > _lmax_aceito) { _longos++; return false; }
    _pulsos++;
    if (_lmin == 0 || larg < _lmin) _lmin = larg;
    if (larg > _lmax) _lmax = larg;
    out.inicio_us = _t0;
    out.largura_us = larg;
    return true;
}

// ---------------------------------------------------------------------------
// Funcoes puras
// ---------------------------------------------------------------------------
static int contaUns(uint64_t v) { int n = 0; while (v) { n += (int)(v & 1u); v >>= 1; } return n; }

bool paridade26(uint32_t q, uint32_t& dados24) {
    // bit 25 (MSB) = paridade par sobre os bits 25..13; bit 0 = paridade impar sobre 12..0
    uint32_t alto = (q >> 13) & 0x1FFFu;   // 13 bits: P_par + 12 dados
    uint32_t baixo = q & 0x1FFFu;          // 12 dados + P_impar
    dados24 = (q >> 1) & 0xFFFFFFu;
    return (contaUns(alto) % 2 == 0) && (contaUns(baixo) % 2 == 1);
}

bool paridade34(uint64_t q, uint32_t& dados32) {
    uint64_t alto = (q >> 17) & 0x1FFFFull;
    uint64_t baixo = q & 0x1FFFFull;
    dados32 = (uint32_t)((q >> 1) & 0xFFFFFFFFull);
    return (contaUns(alto) % 2 == 0) && (contaUns(baixo) % 2 == 1);
}

int tecla4(uint32_t v) {
    v &= 0xFu;
    return v <= 11 ? (int)v : -1;
}

int tecla8(uint32_t v) {
    uint32_t lo = v & 0xFu, hi = (v >> 4) & 0xFu;
    if ((hi ^ lo) != 0xFu) return -1;
    return lo <= 11 ? (int)lo : -1;
}

void hexa(uint32_t v, uint8_t digitos, char* out) {
    static const char H[] = "0123456789ABCDEF";
    for (int i = digitos - 1; i >= 0; i--) { out[i] = H[v & 0xFu]; v >>= 4; }
    out[digitos] = 0;
}

char caractereTecla(int k) {
    if (k >= 0 && k <= 9) return (char)('0' + k);
    if (k == 10) return '*';
    if (k == 11) return '#';
    return '?';
}

// ---------------------------------------------------------------------------
// Decodificador
// ---------------------------------------------------------------------------
Decodificador::Decodificador(const Config& c)
    : _c(c), _bits(0), _n(0), _excesso(false), _tUltimo(0), _uBits(0), _uN(0),
      _ultDados(0), _ultBits(0), _ultTagMs(0), _temUlt(false) {
    memset(_larg, 0, sizeof(_larg)); memset(_ini, 0, sizeof(_ini));
    memset(_uLarg, 0, sizeof(_uLarg)); memset(_uInt, 0, sizeof(_uInt));
}

void Decodificador::limparStats() {
    quadros = tags = teclas = invalidos = repetidos = 0;
    ultimoMotivo = "";
}

void Decodificador::adicionarBit(uint8_t linha, uint32_t inicio_us, uint32_t largura_us) {
    _tUltimo = inicio_us + largura_us;
    if (_n >= MAX_BITS) { _excesso = true; return; }
    _bits = (_bits << 1) | (linha ? 1u : 0u);
    _larg[_n] = largura_us;
    _ini[_n] = inicio_us;
    _n++;
}

bool Decodificador::tick(uint32_t agora_us, Evento& ev) {
    if (_n == 0 && !_excesso) return false;
    if ((uint32_t)(agora_us - _tUltimo) < _c.fim_quadro_us) return false;
    // fecha o quadro: copia para o diagnostico
    _uN = _n;
    _uBits = _n ? (_bits << (64 - _n)) : 0;   // primeiro bit no MSB do uint64
    for (int i = 0; i < _n; i++) {
        _uLarg[i] = _larg[i];
        _uInt[i] = i ? (uint32_t)(_ini[i] - _ini[i - 1]) : 0;
    }
    bool r = _classificar(agora_us, ev);
    _bits = 0; _n = 0; _excesso = false;
    return r;
}

bool Decodificador::_classificar(uint32_t agora_us, Evento& ev) {
    memset(&ev, 0, sizeof(ev));
    ev.bits = _n;
    quadros++;
    if (_excesso) { ev.tipo = INVALIDO; ev.motivo = "excesso"; invalidos++; ultimoMotivo = ev.motivo; return true; }
    uint32_t agora_ms = agora_us / 1000u;
    if (_n == 26 || _n == 34) {
        uint32_t dados = 0;
        bool ok = (_n == 26) ? paridade26((uint32_t)_bits, dados) : paridade34(_bits, dados);
        if (!ok) { ev.tipo = INVALIDO; ev.motivo = "paridade"; invalidos++; ultimoMotivo = ev.motivo; return true; }
        ev.valor = dados;
        hexa(dados, _n == 26 ? 6 : 8, ev.uid);
        // mesma tag dentro da janela: REPETIDO (a janela anda enquanto a tag fica encostada)
        if (_c.antirep_ms && _temUlt && _ultDados == dados && _ultBits == _n &&
            (uint32_t)(agora_ms - _ultTagMs) < _c.antirep_ms) {
            _ultTagMs = agora_ms;
            ev.tipo = REPETIDO; repetidos++;
            return true;
        }
        _temUlt = true; _ultDados = dados; _ultBits = _n; _ultTagMs = agora_ms;
        ev.tipo = TAG; tags++;
        return true;
    }
    if (_n == 4 || _n == 8) {
        int k = (_n == 4) ? tecla4((uint32_t)_bits) : tecla8((uint32_t)_bits);
        if (k < 0) { ev.tipo = INVALIDO; ev.motivo = "tecla"; invalidos++; ultimoMotivo = ev.motivo; return true; }
        ev.tipo = TECLA; ev.valor = (uint32_t)k; teclas++;
        return true;
    }
    ev.tipo = INVALIDO;
    // "bits_N" sem printf: motivo estatico por faixa + o N vai em ev.bits
    ev.motivo = "bits";
    invalidos++; ultimoMotivo = ev.motivo;
    return true;
}

// ---------------------------------------------------------------------------
// Teclado
// ---------------------------------------------------------------------------
Teclado::Teclado(uint32_t timeout_ms, uint8_t max_digitos)
    : _timeout(timeout_ms), _max(max_digitos > 15 ? 15 : max_digitos), _n(0), _tUlt(0) {
    _buf[0] = 0; _fechado[0] = 0;
}

void Teclado::limpar() { _n = 0; _buf[0] = 0; }

void Teclado::tick(uint32_t agora_ms) {
    if (_n && _timeout && (uint32_t)(agora_ms - _tUlt) > _timeout) limpar();
}

bool Teclado::tecla(uint32_t k, uint32_t agora_ms) {
    tick(agora_ms);
    _tUlt = agora_ms;
    if (k <= 9) {
        if (_n < _max) { _buf[_n++] = (char)('0' + k); _buf[_n] = 0; }
        return false;
    }
    if (k == 10) { limpar(); return false; }   // '*': apaga
    if (k == 11) {                              // '#': confirma
        if (!_n) return false;
        memcpy(_fechado, _buf, (size_t)_n + 1);
        limpar();
        return true;
    }
    return false;
}

}  // namespace wiegand
`;
    }

    // Glue do leitor Wiegand nas AI1/AI2 (ADC1 continuo/DMA) — so com bomba.leitor = wiegand_ai
    _genWiegandAiH() {
        return `// wiegand_ai.h — leitor RFID Wiegand pelas entradas analogicas da TON-V2 (gerado).
// D0 (verde) na AI1 = IO6 (ADC1_CH5), D1 (branco) na AI2 = IO7 (ADC1_CH6). O divisor
// 22k/3k3 da placa leva os 5 V de repouso do leitor a ~0,65 V no pino (seguro).
// O ADC1 roda em modo continuo (DMA, 80 kHz no total = 1 amostra a cada 25 us por
// canal) numa tarefa propria; a lib wiegand separa pulsos, quadros e teclas.
// Com o leitor ativo, adc_read_mv(1/2) NAO deve ser chamado (o ADC1 e' do DMA).
#ifndef WIEGAND_AI_H
#define WIEGAND_AI_H
#include <Arduino.h>
#include "wiegand.h"

bool  wiegand_ai_init(uint32_t antirep_ms);   // false = ADC continuo nao iniciou
bool  wiegand_ai_ativo();
bool  wiegand_ai_evento(wiegand::Evento& ev); // proximo evento (tag/tecla/descartado), sem bloquear
void  wiegand_ai_imprimir(bool quadro);       // [WG] contadores, repouso, larguras (+ ultimo quadro)
void  wiegand_ai_limpar();                    // zera contadores
float wiegand_ai_repouso_mv(int linha);       // tensao de repouso estimada no borne (0 = D0/AI1, 1 = D1/AI2)
#endif
`;
    }

    // captura: tarefa do ADC -> Detector/Decodificador -> fila de eventos p/ o loop da bomba
    _genWiegandAiCpp() {
        return `// wiegand_ai.cpp — ver wiegand_ai.h. Captura pelo ADC1 em modo continuo (driver IDF 4.4).
#include "wiegand_ai.h"
#include "driver/adc.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"

#define WG_FREQ_HZ       80000UL   // conversoes/s no total (2 canais -> 25 us por canal)
#define WG_CH_D0         5         // ADC1_CH5 = IO6 = AI1
#define WG_CH_D1         6         // ADC1_CH6 = IO7 = AI2
#define WG_LEITURA_BYTES 1024
#define WG_FUNDO_MV      950.0f    // atenuacao 0 dB: ~0..950 mV no pino
#define WG_DIVISOR       7.67f     // 22k/3k3 da placa V2

static QueueHandle_t _fila = nullptr;
static wiegand::Detector _d0, _d1;
static wiegand::Decodificador* _dec = nullptr;
static volatile bool     _ativo = false;
static volatile uint32_t _overflow = 0, _erros = 0, _descartesFila = 0;
static volatile uint64_t _amostras = 0;

static void _tarefa(void*) {
    static uint8_t buf[WG_LEITURA_BYTES];
    uint64_t n = 0;
    for (;;) {
        uint32_t len = 0;
        esp_err_t r = adc_digi_read_bytes(buf, sizeof(buf), &len, 20);
        if (r == ESP_ERR_INVALID_STATE) _overflow++;          // buffer do driver encheu: perdeu amostras
        else if (r != ESP_OK && r != ESP_ERR_TIMEOUT) _erros++;
        for (uint32_t i = 0; i + SOC_ADC_DIGI_RESULT_BYTES <= len; i += SOC_ADC_DIGI_RESULT_BYTES) {
            adc_digi_output_data_t* p = (adc_digi_output_data_t*)&buf[i];
            uint32_t ch = p->type2.channel;
            uint16_t v = (uint16_t)p->type2.data;
            // tempo pela contagem de conversoes: exato entre amostras, sem jitter da tarefa
            uint32_t t_us = (uint32_t)(n * 1000000ULL / WG_FREQ_HZ);
            n++;
            wiegand::Pulso pu;
            if (ch == WG_CH_D0) { if (_d0.amostra(v, t_us, pu)) _dec->adicionarBit(0, pu.inicio_us, pu.largura_us); }
            else if (ch == WG_CH_D1) { if (_d1.amostra(v, t_us, pu)) _dec->adicionarBit(1, pu.inicio_us, pu.largura_us); }
        }
        _amostras = n;
        wiegand::Evento ev;
        if (_dec->tick((uint32_t)(n * 1000000ULL / WG_FREQ_HZ), ev)) {
            if (xQueueSend(_fila, &ev, 0) != pdTRUE) _descartesFila++;
        }
    }
}

bool wiegand_ai_init(uint32_t antirep_ms) {
    static wiegand::Config c;
    c.antirep_ms = antirep_ms;
    static wiegand::Decodificador dec(c);
    _dec = &dec;
    _fila = xQueueCreate(8, sizeof(wiegand::Evento));
    if (!_fila) return false;

    adc_digi_init_config_t ic = {};
    ic.max_store_buf_size = 16384;   // ~50 ms de folga se a tarefa atrasar (WiFi no mesmo nucleo)
    ic.conv_num_each_intr = 256;
    ic.adc1_chan_mask = BIT(WG_CH_D0) | BIT(WG_CH_D1);
    ic.adc2_chan_mask = 0;
    if (adc_digi_initialize(&ic) != ESP_OK) return false;

    static adc_digi_pattern_config_t pat[2] = {};
    pat[0].atten = ADC_ATTEN_DB_0; pat[0].channel = WG_CH_D0; pat[0].unit = 0; pat[0].bit_width = SOC_ADC_DIGI_MAX_BITWIDTH;
    pat[1].atten = ADC_ATTEN_DB_0; pat[1].channel = WG_CH_D1; pat[1].unit = 0; pat[1].bit_width = SOC_ADC_DIGI_MAX_BITWIDTH;
    adc_digi_configuration_t dc = {};
    dc.conv_limit_en = false;
    dc.conv_limit_num = 250;
    dc.pattern_num = 2;
    dc.adc_pattern = pat;
    dc.sample_freq_hz = WG_FREQ_HZ;
    dc.conv_mode = ADC_CONV_SINGLE_UNIT_1;
    dc.format = ADC_DIGI_OUTPUT_FORMAT_TYPE2;
    if (adc_digi_controller_configure(&dc) != ESP_OK) return false;
    if (adc_digi_start() != ESP_OK) return false;
    if (xTaskCreatePinnedToCore(_tarefa, "wiegand", 4096, nullptr, 5, nullptr, 0) != pdPASS) return false;
    _ativo = true;
    return true;
}

bool wiegand_ai_ativo() { return _ativo; }

bool wiegand_ai_evento(wiegand::Evento& ev) {
    return _fila && xQueueReceive(_fila, &ev, 0) == pdTRUE;
}

static float _mv(uint16_t raw) { return raw * WG_FUNDO_MV / 4095.0f * WG_DIVISOR; }

float wiegand_ai_repouso_mv(int linha) { return _mv(linha ? _d1.repouso() : _d0.repouso()); }

void wiegand_ai_limpar() {
    _d0.limparStats(); _d1.limparStats();
    if (_dec) _dec->limparStats();
    _overflow = 0; _erros = 0; _descartesFila = 0;
}

void wiegand_ai_imprimir(bool quadro) {
    if (!_ativo || !_dec) { Serial.println("[WG] leitor inativo (ADC continuo nao iniciou)"); return; }
    Serial.printf("[WG] repouso D0/AI1=%u (~%.0f mV%s) D1/AI2=%u (~%.0f mV%s) | minimo visto D0=%u D1=%u\\n",
        _d0.repouso(), _mv(_d0.repouso()), _d0.temSinal() ? "" : " SEM SINAL",
        _d1.repouso(), _mv(_d1.repouso()), _d1.temSinal() ? "" : " SEM SINAL",
        _d0.minimoVisto(), _d1.minimoVisto());
    Serial.printf("[WG] pulsos D0=%lu D1=%lu | largura D0 %lu..%lu us, D1 %lu..%lu us | longos descartados %lu/%lu\\n",
        (unsigned long)_d0.pulsos(), (unsigned long)_d1.pulsos(),
        (unsigned long)_d0.larguraMin(), (unsigned long)_d0.larguraMax(),
        (unsigned long)_d1.larguraMin(), (unsigned long)_d1.larguraMax(),
        (unsigned long)_d0.longos(), (unsigned long)_d1.longos());
    Serial.printf("[WG] quadros=%lu tags=%lu teclas=%lu invalidos=%lu (ultimo: %s) repetidos=%lu | overflow=%lu erros=%lu fila=%lu | amostras=%llu\\n",
        (unsigned long)_dec->quadros, (unsigned long)_dec->tags, (unsigned long)_dec->teclas,
        (unsigned long)_dec->invalidos, _dec->ultimoMotivo[0] ? _dec->ultimoMotivo : "-", (unsigned long)_dec->repetidos,
        (unsigned long)_overflow, (unsigned long)_erros, (unsigned long)_descartesFila, (unsigned long long)_amostras);
    if (!quadro) return;
    int n = _dec->ultimoN();
    if (!n) { Serial.println("[WG] nenhum quadro ainda — aproxime a tag ou aperte uma tecla"); return; }
    Serial.printf("[WG] ultimo quadro: %d bits: ", n);
    for (int i = 0; i < n; i++) Serial.print(_dec->ultimoBit(i) ? '1' : '0');
    Serial.print("\\n[WG] larguras (us):");
    for (int i = 0; i < n; i++) Serial.printf(" %lu", (unsigned long)_dec->ultimaLargura(i));
    Serial.print("\\n[WG] intervalos (us):");
    for (int i = 1; i < n; i++) Serial.printf(" %lu", (unsigned long)_dec->ultimoIntervalo(i));
    Serial.println();
}
`;
    }

    _genBombaLibH() {
        return `// ============================================================================
// bomba_posto — maquina de estados do POSTO DE COMBUSTIVEL na TON (V1 ton3/ton4 e
// V2 ton3v2/ton4v2). Implementa "Posto de Combustivel na Fazenda — Como funciona"
// + "Teste em bancada" (2026-09-21): identificacao dupla (tag + matricula),
// validacao online (NexON) com fallback na lista local, permissao MANTIDA (BO2),
// partida por pulso (BO1) confirmada pelo contato auxiliar do contator (BI1),
// solenoide (BO3), condicoes de fim, contator colado, modo manual, bloqueio.
//
// C++ PURO (sem Arduino): compila no host (test_bomba.cpp) e no ESP32 dentro do
// firmware gerado. Quem le as entradas fisicas, aciona reles, publica MQTT e
// persiste NVS e' o glue gerado (bomba.cpp) — esta lib so' decide.
// Fonte canonica: AupusNexOn/firmware-libs/bomba_posto/. O gerador (V1 e V2)
// embute uma COPIA identica (smoke confere byte a byte).
//
// Convencao das ENTRADAS (semanticas, ja com a polaridade resolvida pelo glue):
//   contator        = contato auxiliar do K1 fechado (bomba ligada)
//   automatico      = chave do painel em Automatico (BI fechada)
//   emergencia      = botao de emergencia ATUADO (contato NF: BI aberta = atuado)
//   bico_no_suporte = bico devolvido/no suporte (BI fechada)
//   nivel_baixo_boia= boia de nivel minimo ATUADA (contato NF: BI aberta = tanque no fundo)
//   boia_alta       = boia de nivel alto ATUADA (alarme na descarga; nao intertrava)
//   nivel_pct       = transmissor de nivel (AI), <0 quando nao ha transmissor
//   fluxo_lpm       = vazao instantanea (fluxometro real ou comando "fluxo" na bancada)
// ============================================================================
#ifndef BOMBA_POSTO_H
#define BOMBA_POSTO_H

#include <stdint.h>
#include <stddef.h>

namespace bomba {

enum Estado : uint8_t {
    OCIOSA = 0, AGUARDANDO_MATRICULA, VALIDANDO, PARTINDO, ABASTECENDO,
    ENCERRANDO, BLOQUEADA, MANUAL
};
const char* estadoNome(Estado e);

enum Validacao : uint8_t { VAL_NENHUMA = 0, VAL_ONLINE, VAL_OFFLINE, VAL_MANUAL };
const char* validacaoNome(Validacao v);

// Limites (RAM do ESP32 e' generosa; a lista vai em NVS via glue)
static const int LISTA_MAX_TAGS = 64;
static const int LISTA_MAX_MATS = 64;
static const int TAG_MAX_MATS   = 8;
static const int UID_LEN        = 24;
static const int MAT_LEN        = 16;
static const int MOTIVO_LEN     = 24;
static const int REQ_LEN        = 24;

struct Config {
    uint32_t pulso_bo1_ms       = 500;     // toque de "liga" no K1
    uint32_t espera_bi1_ms      = 1000;    // espera pelo contato auxiliar na partida e no desligamento
    uint32_t janela_mat_ms      = 60000;   // entre a tag e a matricula
    uint32_t auth_timeout_ms    = 3000;    // resposta do NexON antes de validar offline
    uint32_t fluxo_parado_ms    = 10000;   // bancada 10 s / campo 30 s
    uint32_t tempo_max_ms       = 30000;   // bancada 30 s / campo 10 min
    float    nivel_min_pct      = 10.0f;   // AI1 abaixo disso nao libera (<0 desliga a regra)
    uint32_t nivel_baixo_ms     = 3000;    // durante o abastecimento, AI abaixo do minimo precisa PERSISTIR isto p/ encerrar
                                           //   (uma amostra ruim — contato, ruido, glitch do ADC — nao corta o combustivel)
    uint32_t estabilizacao_ms   = 1000;    // apos o boot: nada de pulso ate as entradas estabilizarem
    bool     exigir_matricula   = true;    // false = posto sem IHM: autoriza so' pela tag
    bool     matricula_livre    = false;   // true = matricula digitada NAO e' conferida (so' registrada). Default: conferir
                                           //   na lista (operadores/pares); lista vazia => NEGA (fail-closed)
    bool     tem_contator_aux   = true;    // false = sem BI1 ligada (nao espera confirmacao)
    uint32_t (*rng)()           = nullptr; // fonte de aleatoriedade p/ o req_id do auth/req (esp_random no ESP32);
                                           //   nullptr = so' sequencial (previsivel — evitar em campo)
};

struct Entradas {
    bool  contator         = false;
    bool  automatico       = true;
    bool  emergencia       = false;
    bool  bico_no_suporte  = true;
    bool  nivel_baixo_boia = false;
    bool  boia_alta        = false;
    float nivel_pct        = -1.0f;
    float fluxo_lpm        = 0.0f;
};

struct Saidas {
    bool liga      = false;   // BO1 (pulso)
    bool permissao = false;   // BO2 (mantida)
    bool solenoide = false;   // BO3 (mantida)
    bool sinaleiro = false;   // BO4 (opcional: aceso enquanto autorizado/abastecendo)
};

struct Tag {
    char  uid[UID_LEN];
    char  mats[TAG_MAX_MATS][MAT_LEN];   // matriculas permitidas p/ esta maquina (vazio = qualquer cadastrada)
    uint8_t nmats;
    float limite_litros;                 // 0 = sem limite
};

// Lista local de autorizados (copia do NexON, sincronizada por MQTT retido).
class Lista {
public:
    Lista() { limpar(); }
    void limpar();
    bool adicionarTag(const char* uid, float limite);
    bool adicionarMatDaTag(const char* uid, const char* mat);
    bool adicionarMat(const char* mat);
    const Tag* tag(const char* uid) const;
    bool matCadastrada(const char* mat) const;
    // Decide offline. motivo: "tag" | "matricula" | "par" | "" ; limite_out = limite da tag.
    // exigirMat: a matricula precisa existir na lista (global ou da tag) — lista sem matriculas NEGA
    // (fail-closed: um sync vazio ou cadastro apagado nunca "abre" o posto). matLivre: com exigirMat,
    // aceita qualquer matricula nao-vazia sem conferir (opcao explicita do cadastro).
    bool validar(const char* uid, const char* mat, bool exigirMat, char* motivo, float* limite_out, bool matLivre = false) const;
    uint32_t versao = 0;
    int ntags() const { return _ntags; }
    int nmats() const { return _nmats; }
private:
    Tag  _tags[LISTA_MAX_TAGS]; int _ntags;
    char _mats[LISTA_MAX_MATS][MAT_LEN]; int _nmats;
};

struct Transacao {
    char      uid[UID_LEN];
    char      matricula[MAT_LEN];
    float     litros;
    uint32_t  inicio_ms, fim_ms;      // millis (o glue converte p/ epoch)
    float     nivel_antes, nivel_depois;
    char      fim_motivo[MOTIVO_LEN]; // concluido|fluxo_parado|emergencia|timeout|limite|nivel_baixo|manual|contator_colado|contator_caiu
    Validacao validacao;
};

// Quem consome os eventos (glue: MQTT/Serial; teste: coletor).
struct Ouvinte {
    virtual ~Ouvinte() {}
    virtual void aoPedirAutorizacao(const char* req_id, const char* uid, const char* mat) = 0;
    virtual void aoEvento(const char* tipo, const char* motivo, const char* uid, const char* mat) = 0;
    virtual void aoTransacao(const Transacao& t) = 0;
    virtual void aoMudarEstado(Estado de, Estado para) = 0;
};

class Maquina {
public:
    Maquina(const Config& cfg, Ouvinte* ouv);

    // Chamar a cada volta do loop com as entradas ja' lidas. Depois aplicar saidas().
    void tick(uint32_t now_ms, const Entradas& in);
    const Saidas& saidas() const { return _out; }
    Estado estado() const { return _st; }

    // Estimulos externos
    void cartao(const char* uid, uint32_t now_ms);
    void matricula(const char* mat, uint32_t now_ms);
    void respostaAuth(const char* req_id, bool ok, const char* motivo, float limite_litros, uint32_t now_ms);
    void rearme(uint32_t now_ms);
    // Restaura um bloqueio persistido (glue: NVS) apos reset/queda de energia: um contator colado ou
    // falha de partida NAO pode ser "resolvido" desligando e ligando a TON — so' por rearme().
    void bloquear(const char* motivo, uint32_t now);
    void setOnline(bool online) { _online = online; }
    bool online() const { return _online; }
    bool otaPermitida() const { return _st == OCIOSA || _st == BLOQUEADA; }

    Lista& lista() { return _lista; }
    const Lista& lista() const { return _lista; }

    // Observabilidade (status/telemetria)
    float    litros() const { return _litros; }
    const char* uidAtual() const { return _uid; }
    const char* matAtual() const { return _mat; }
    const char* motivoBloqueio() const { return _motivo_bloq; }
    Validacao validacaoAtual() const { return _val; }
    const Entradas& entradas() const { return _in; }

private:
    void _ir(Estado novo, uint32_t now);
    void _negar(const char* motivo, uint32_t now);
    void _validar(uint32_t now);
    void _decidir(bool ok, const char* motivo, float limite, Validacao val, uint32_t now);
    bool _precondicoes(char* motivo) const;
    void _partir(uint32_t now);
    void _encerrar(const char* motivo, uint32_t now);
    void _fecharTransacao(uint32_t now);
    void _iniciarManual(uint32_t now);
    void _fecharManual(uint32_t now);

    Config   _cfg;
    Ouvinte* _ouv;
    Lista    _lista;
    Estado   _st;
    Saidas   _out;
    Entradas _in;
    bool     _online;
    uint32_t _t_estado;        // millis da entrada no estado atual
    uint32_t _t_boot;
    bool     _primeiroTick;
    uint32_t _last_tick;
    // sessao
    char     _uid[UID_LEN];
    char     _mat[MAT_LEN];
    char     _req[REQ_LEN];
    uint32_t _req_seq;
    float    _limite;
    Validacao _val;
    float    _litros;
    uint32_t _t_ini;
    float    _nivel_ini;
    bool     _bico_saiu;       // o bico saiu do suporte durante o abastecimento
    bool     _ai_baixo;        // AI abaixo do minimo (persistencia nivel_baixo_ms)
    uint32_t _t_ai_baixo;      // desde quando
    uint32_t _t_fluxo_zero;    // desde quando o fluxo esta zerado (0 = fluindo)
    bool     _fluxo_zero;
    char     _fim_motivo[MOTIVO_LEN];
    char     _motivo_bloq[MOTIVO_LEN];
    bool     _contator_ant;
    // manual
    bool     _man_ligado;
    uint32_t _man_t_ini;
    float    _man_litros;
    float    _man_nivel_ini;
};

} // namespace bomba

#endif // BOMBA_POSTO_H
`;
    }

    _genBombaLibCpp() {
        return `// bomba_posto.cpp — ver bomba_posto.h. C++ puro.
#include "bomba_posto.h"
#include <string.h>
#include <stdio.h>

namespace bomba {

static void _cp(char* dst, size_t n, const char* src) {
    if (!dst || n == 0) return;
    size_t i = 0;
    if (src) for (; i + 1 < n && src[i]; i++) dst[i] = src[i];
    dst[i] = 0;
}
static bool _eq(const char* a, const char* b) {
    if (!a || !b) return false;
    while (*a && *b) {
        char ca = (*a >= 'a' && *a <= 'z') ? (char)(*a - 32) : *a;
        char cb = (*b >= 'a' && *b <= 'z') ? (char)(*b - 32) : *b;
        if (ca != cb) return false;
        a++; b++;
    }
    return *a == 0 && *b == 0;
}

const char* estadoNome(Estado e) {
    switch (e) {
        case OCIOSA: return "ociosa";
        case AGUARDANDO_MATRICULA: return "aguardando_matricula";
        case VALIDANDO: return "validando";
        case PARTINDO: return "partindo";
        case ABASTECENDO: return "abastecendo";
        case ENCERRANDO: return "encerrando";
        case BLOQUEADA: return "bloqueada";
        case MANUAL: return "manual";
    }
    return "?";
}
const char* validacaoNome(Validacao v) {
    switch (v) {
        case VAL_ONLINE: return "online";
        case VAL_OFFLINE: return "offline";
        case VAL_MANUAL: return "manual";
        default: return "nenhuma";
    }
}

// ---------------------------------------------------------------- Lista
void Lista::limpar() { _ntags = 0; _nmats = 0; versao = 0; memset(_tags, 0, sizeof(_tags)); memset(_mats, 0, sizeof(_mats)); }

bool Lista::adicionarTag(const char* uid, float limite) {
    if (!uid || !*uid) return false;
    for (int i = 0; i < _ntags; i++) if (_eq(_tags[i].uid, uid)) { _tags[i].limite_litros = limite; return true; }
    if (_ntags >= LISTA_MAX_TAGS) return false;
    Tag& t = _tags[_ntags++];
    memset(&t, 0, sizeof(t));
    _cp(t.uid, UID_LEN, uid);
    t.limite_litros = limite;
    return true;
}
bool Lista::adicionarMatDaTag(const char* uid, const char* mat) {
    if (!mat || !*mat) return false;
    for (int i = 0; i < _ntags; i++) {
        if (!_eq(_tags[i].uid, uid)) continue;
        Tag& t = _tags[i];
        for (int j = 0; j < t.nmats; j++) if (_eq(t.mats[j], mat)) return true;
        if (t.nmats >= TAG_MAX_MATS) return false;
        _cp(t.mats[t.nmats++], MAT_LEN, mat);
        return true;
    }
    return false;
}
bool Lista::adicionarMat(const char* mat) {
    if (!mat || !*mat) return false;
    for (int i = 0; i < _nmats; i++) if (_eq(_mats[i], mat)) return true;
    if (_nmats >= LISTA_MAX_MATS) return false;
    _cp(_mats[_nmats++], MAT_LEN, mat);
    return true;
}
const Tag* Lista::tag(const char* uid) const {
    for (int i = 0; i < _ntags; i++) if (_eq(_tags[i].uid, uid)) return &_tags[i];
    return nullptr;
}
bool Lista::matCadastrada(const char* mat) const {
    for (int i = 0; i < _nmats; i++) if (_eq(_mats[i], mat)) return true;
    return false;
}
bool Lista::validar(const char* uid, const char* mat, bool exigirMat, char* motivo, float* limite_out, bool matLivre) const {
    if (motivo) motivo[0] = 0;
    if (limite_out) *limite_out = 0;
    const Tag* t = tag(uid);
    if (!t) { _cp(motivo, MOTIVO_LEN, "tag"); return false; }
    if (exigirMat) {
        if (!mat || !*mat) { _cp(motivo, MOTIVO_LEN, "matricula"); return false; }
        if (!matLivre) {
            // matricula precisa existir: na lista global OU na lista da tag. Sem NENHUMA
            // matricula cadastrada => nega (fail-closed), nunca "liberado para todos".
            bool conhecida = matCadastrada(mat);
            for (int j = 0; j < t->nmats && !conhecida; j++) if (_eq(t->mats[j], mat)) conhecida = true;
            if (!conhecida) { _cp(motivo, MOTIVO_LEN, "matricula"); return false; }
        }
        // par: se a tag restringe matriculas, a matricula tem que estar nela (vale mesmo com matricula livre)
        if (t->nmats > 0) {
            bool par = false;
            for (int j = 0; j < t->nmats; j++) if (_eq(t->mats[j], mat)) { par = true; break; }
            if (!par) { _cp(motivo, MOTIVO_LEN, "par"); return false; }
        }
    }
    if (limite_out) *limite_out = t->limite_litros;
    return true;
}

// ---------------------------------------------------------------- Maquina
Maquina::Maquina(const Config& cfg, Ouvinte* ouv)
    : _cfg(cfg), _ouv(ouv), _st(OCIOSA), _online(false), _t_estado(0), _t_boot(0), _primeiroTick(true),
      _last_tick(0), _req_seq(0), _limite(0), _val(VAL_NENHUMA), _litros(0), _t_ini(0), _nivel_ini(-1),
      _bico_saiu(false), _ai_baixo(false), _t_ai_baixo(0), _t_fluxo_zero(0), _fluxo_zero(false), _contator_ant(false),
      _man_ligado(false), _man_t_ini(0), _man_litros(0), _man_nivel_ini(-1) {
    _uid[0] = _mat[0] = _req[0] = _fim_motivo[0] = _motivo_bloq[0] = 0;
}

void Maquina::_ir(Estado novo, uint32_t now) {
    if (novo == _st) return;
    Estado de = _st;
    _st = novo; _t_estado = now;
    if (_ouv) _ouv->aoMudarEstado(de, novo);
}

bool Maquina::_precondicoes(char* motivo) const {
    if (_in.emergencia) { _cp(motivo, MOTIVO_LEN, "emergencia"); return false; }
    if (!_in.automatico) { _cp(motivo, MOTIVO_LEN, "manual"); return false; }
    // bico fora do suporte na hora de liberar = nao parte (alguem pode estar com o gatilho aberto).
    // BI do bico nao mapeada => o glue passa sempre true (sem intertravamento).
    if (!_in.bico_no_suporte) { _cp(motivo, MOTIVO_LEN, "bico_fora"); return false; }
    if (_in.nivel_baixo_boia) { _cp(motivo, MOTIVO_LEN, "nivel_baixo"); return false; }
    if (_in.nivel_pct >= 0 && _cfg.nivel_min_pct >= 0 && _in.nivel_pct < _cfg.nivel_min_pct) { _cp(motivo, MOTIVO_LEN, "nivel_baixo"); return false; }
    return true;
}

void Maquina::_negar(const char* motivo, uint32_t now) {
    if (_ouv) _ouv->aoEvento("negado", motivo, _uid, _mat);
    _uid[0] = _mat[0] = _req[0] = 0;
    if (_st == AGUARDANDO_MATRICULA || _st == VALIDANDO) _ir(OCIOSA, now);
}

void Maquina::cartao(const char* uid, uint32_t now) {
    if (!uid || !*uid) return;
    if (_st == BLOQUEADA) { _cp(_uid, UID_LEN, uid); _negar("bloqueada", now); return; }
    if (_st == MANUAL)    { _cp(_uid, UID_LEN, uid); _negar("manual", now); return; }
    if (_st != OCIOSA)    { char u[UID_LEN]; _cp(u, UID_LEN, uid); if (_ouv) _ouv->aoEvento("negado", "ocupado", u, ""); return; }
    if (_primeiroTick || (uint32_t)(now - _t_boot) < _cfg.estabilizacao_ms) { _cp(_uid, UID_LEN, uid); _negar("inicializando", now); return; }
    _cp(_uid, UID_LEN, uid); _mat[0] = 0;
    if (_cfg.exigir_matricula) _ir(AGUARDANDO_MATRICULA, now);
    else _validar(now);
}

void Maquina::matricula(const char* mat, uint32_t now) {
    if (_st != AGUARDANDO_MATRICULA || !mat || !*mat) return;
    _cp(_mat, MAT_LEN, mat);
    _validar(now);
}

void Maquina::_validar(uint32_t now) {
    _ir(VALIDANDO, now);
    if (_online) {
        // req_id = sequencia + nonce aleatorio (quando ha rng): uma resposta forjada precisa
        // acertar o id exato; quem consegue LER o broker ainda responde — isso e' ACL/HMAC (backend)
        if (_cfg.rng) snprintf(_req, REQ_LEN, "r%lu-%04lx", (unsigned long)(++_req_seq), (unsigned long)(_cfg.rng() & 0xFFFF));
        else          snprintf(_req, REQ_LEN, "r%lu", (unsigned long)(++_req_seq));
        if (_ouv) _ouv->aoPedirAutorizacao(_req, _uid, _mat);
        return;   // aguarda respostaAuth() ou o timeout no tick()
    }
    char motivo[MOTIVO_LEN]; float lim = 0;
    bool ok = _lista.validar(_uid, _mat, _cfg.exigir_matricula, motivo, &lim, _cfg.matricula_livre);
    _decidir(ok, motivo, lim, VAL_OFFLINE, now);
}

void Maquina::respostaAuth(const char* req_id, bool ok, const char* motivo, float limite, uint32_t now) {
    if (_st != VALIDANDO || !req_id || !_eq(req_id, _req)) return;
    _decidir(ok, motivo ? motivo : "", limite, VAL_ONLINE, now);
}

void Maquina::_decidir(bool ok, const char* motivo, float limite, Validacao val, uint32_t now) {
    _req[0] = 0;
    if (!ok) { _negar((motivo && *motivo) ? motivo : "negado", now); return; }
    char pre[MOTIVO_LEN];
    if (!_precondicoes(pre)) { _negar(pre, now); return; }
    _limite = limite; _val = val;
    _partir(now);
}

void Maquina::_partir(uint32_t now) {
    _litros = 0; _bico_saiu = false; _fluxo_zero = false; _t_fluxo_zero = 0;
    _nivel_ini = _in.nivel_pct;
    _ir(PARTINDO, now);
}

void Maquina::_encerrar(const char* motivo, uint32_t now) {
    _cp(_fim_motivo, MOTIVO_LEN, motivo);
    _ir(ENCERRANDO, now);
}

void Maquina::_fecharTransacao(uint32_t now) {
    Transacao t; memset(&t, 0, sizeof(t));
    _cp(t.uid, UID_LEN, _uid); _cp(t.matricula, MAT_LEN, _mat);
    t.litros = _litros; t.inicio_ms = _t_ini; t.fim_ms = now;
    t.nivel_antes = _nivel_ini; t.nivel_depois = _in.nivel_pct;
    _cp(t.fim_motivo, MOTIVO_LEN, _fim_motivo); t.validacao = _val;
    if (_ouv) _ouv->aoTransacao(t);
    _uid[0] = _mat[0] = 0; _litros = 0; _limite = 0; _val = VAL_NENHUMA;
}

void Maquina::_iniciarManual(uint32_t now) {
    _man_ligado = true; _man_t_ini = now; _man_litros = 0; _man_nivel_ini = _in.nivel_pct;
}
void Maquina::_fecharManual(uint32_t now) {
    if (!_man_ligado) return;
    _man_ligado = false;
    Transacao t; memset(&t, 0, sizeof(t));
    t.litros = _man_litros; t.inicio_ms = _man_t_ini; t.fim_ms = now;
    t.nivel_antes = _man_nivel_ini; t.nivel_depois = _in.nivel_pct;
    _cp(t.fim_motivo, MOTIVO_LEN, "manual"); t.validacao = VAL_MANUAL;
    if (_ouv) _ouv->aoTransacao(t);
}

void Maquina::rearme(uint32_t now) {
    if (_st != BLOQUEADA) return;
    if (_cfg.tem_contator_aux && _in.contator) {
        if (_ouv) _ouv->aoEvento("rearme_negado", "contator_colado", "", "");
        return;
    }
    if (_ouv) _ouv->aoEvento("rearme", _motivo_bloq, "", "");
    _motivo_bloq[0] = 0;
    _ir(OCIOSA, now);
}

void Maquina::bloquear(const char* motivo, uint32_t now) {
    if (_st == BLOQUEADA) return;
    _cp(_motivo_bloq, MOTIVO_LEN, (motivo && motivo[0]) ? motivo : "restaurado");
    _uid[0] = _mat[0] = 0; _val = VAL_NENHUMA;
    _ir(BLOQUEADA, now);
}

void Maquina::tick(uint32_t now, const Entradas& in) {
    if (_primeiroTick) { _primeiroTick = false; _t_boot = now; _last_tick = now; _t_estado = now; _contator_ant = in.contator; }
    uint32_t dt = now - _last_tick; _last_tick = now;
    _in = in;
    const bool contEdgeUp = in.contator && !_contator_ant;
    _contator_ant = in.contator;

    // fluxo parado: cronometro desde que a vazao zerou
    if (in.fluxo_lpm <= 0.0005f) { if (!_fluxo_zero) { _fluxo_zero = true; _t_fluxo_zero = now; } }
    else _fluxo_zero = false;

    Saidas o;   // tudo desligado por padrao — so' PARTINDO/ABASTECENDO ligam algo
    switch (_st) {
    case OCIOSA:
        if (!in.automatico) {
            if (_ouv) _ouv->aoEvento("manual", "chave", "", "");
            _ir(MANUAL, now);
            break;
        }
        if (_cfg.tem_contator_aux && contEdgeUp) {
            if (_ouv) _ouv->aoEvento("nao_autorizado", "contator_fechou_sem_comando", "", "");
        }
        break;

    case AGUARDANDO_MATRICULA:
        if (!in.automatico) { _negar("manual", now); break; }
        if ((uint32_t)(now - _t_estado) > _cfg.janela_mat_ms) _negar("timeout_matricula", now);
        break;

    case VALIDANDO:
        if (!in.automatico) { _negar("manual", now); break; }
        if (_req[0] && (uint32_t)(now - _t_estado) > _cfg.auth_timeout_ms) {
            // NexON nao respondeu: decide pela lista local
            char motivo[MOTIVO_LEN]; float lim = 0;
            bool ok = _lista.validar(_uid, _mat, _cfg.exigir_matricula, motivo, &lim, _cfg.matricula_livre);
            _decidir(ok, motivo, lim, VAL_OFFLINE, now);
        }
        break;

    case PARTINDO: {
        uint32_t el = now - _t_estado;
        o.permissao = true; o.solenoide = true; o.sinaleiro = true;
        o.liga = el < _cfg.pulso_bo1_ms;
        if (in.emergencia) { _encerrar("emergencia", now); o = Saidas(); break; }
        bool ligou = _cfg.tem_contator_aux ? in.contator : (el >= _cfg.pulso_bo1_ms);
        if (ligou) {
            _t_ini = now; _litros = 0; _bico_saiu = false; _ai_baixo = false; _fluxo_zero = false; _t_fluxo_zero = 0;
            _ir(ABASTECENDO, now);
            o.liga = false;
            break;
        }
        if (el >= _cfg.espera_bi1_ms && el >= _cfg.pulso_bo1_ms) {
            // K1 nao confirmou: desliga tudo e bloqueia ate reconhecimento
            o = Saidas();
            if (_ouv) _ouv->aoEvento("falha_partida", "sem_confirmacao_bi1", _uid, _mat);
            _cp(_motivo_bloq, MOTIVO_LEN, "falha_partida");
            _uid[0] = _mat[0] = 0; _val = VAL_NENHUMA;
            _ir(BLOQUEADA, now);
        }
        break;
    }

    case ABASTECENDO: {
        o.permissao = true; o.solenoide = true; o.sinaleiro = true;
        _litros += in.fluxo_lpm * (float)dt / 60000.0f;
        if (!in.bico_no_suporte) _bico_saiu = true;
        // AI abaixo do minimo so' encerra se PERSISTIR nivel_baixo_ms (uma amostra ruim nao corta o combustivel)
        bool aiBaixo = in.nivel_pct >= 0 && _cfg.nivel_min_pct >= 0 && in.nivel_pct < _cfg.nivel_min_pct;
        if (aiBaixo && !_ai_baixo) { _ai_baixo = true; _t_ai_baixo = now; }
        else if (!aiBaixo) _ai_baixo = false;
        bool aiBaixoPersistiu = _ai_baixo && (uint32_t)(now - _t_ai_baixo) >= _cfg.nivel_baixo_ms;
        const char* fim = nullptr;
        if (in.emergencia)                                              fim = "emergencia";
        else if (!in.automatico)                                        fim = "manual";
        else if (_cfg.tem_contator_aux && !in.contator)                 fim = "contator_caiu";
        else if (in.nivel_baixo_boia)                                   fim = "nivel_baixo";
        else if (aiBaixoPersistiu)                                      fim = "nivel_baixo";
        else if (_limite > 0 && _litros >= _limite)                     fim = "limite";
        else if ((uint32_t)(now - _t_ini) >= _cfg.tempo_max_ms)         fim = "timeout";
        else if (_bico_saiu && in.bico_no_suporte)                      fim = "concluido";
        else if (_fluxo_zero && (uint32_t)(now - _t_fluxo_zero) >= _cfg.fluxo_parado_ms) fim = "fluxo_parado";
        if (fim) { _encerrar(fim, now); o = Saidas(); }
        break;
    }

    case ENCERRANDO: {
        // permissao e solenoide ja' cairam (saidas zeradas): espera o K1 abrir
        bool abriu = !_cfg.tem_contator_aux || !in.contator;
        if (abriu) { _fecharTransacao(now); _ir(OCIOSA, now); break; }
        if ((uint32_t)(now - _t_estado) >= _cfg.espera_bi1_ms) {
            if (_ouv) _ouv->aoEvento("contator_colado", _fim_motivo, _uid, _mat);
            _fecharTransacao(now);
            _cp(_motivo_bloq, MOTIVO_LEN, "contator_colado");
            _ir(BLOQUEADA, now);
        }
        break;
    }

    case BLOQUEADA:
        break;   // so' sai por rearme()

    case MANUAL:
        if (_man_ligado) _man_litros += in.fluxo_lpm * (float)dt / 60000.0f;
        if (in.automatico) {
            if (_man_ligado) _fecharManual(now);
            _ir(OCIOSA, now);
            break;
        }
        if (_cfg.tem_contator_aux) {
            if (in.contator && !_man_ligado) _iniciarManual(now);
            else if (!in.contator && _man_ligado) _fecharManual(now);
        }
        break;
    }
    _out = o;
}

} // namespace bomba
`;
    }

    // Emitida so quando spec.carregador && spec.has_relays.
    // Falta/retorno da rede (NEXON-146). Le a DIN do rele de falta de fase, filtra 2 s e publica
    // <BASE>/energia {"evento":"falta"|"retorno","ts":<epoch>} nao retido. Sem broker o evento fica
    // numa fila curta (RAM + NVS) e sai na reconexao, com o ts de quando aconteceu.
    _genEnergia(spec) {
        const e = spec.energia;
        return `// ===== FALTA DE ENERGIA DA REDE (NEXON-146, docs/IOT-TON-FALTA-ENERGIA.md) =====
// DIN${e.bi} = contato do rele de falta de fase: ${e.rede_ok_fechado ? 'FECHADO' : 'ABERTO'} = rede presente.
// A TON (e o roteador) ficam no nobreak; a API espera 3 min e abre o chamado na concessionaria.
#include <Preferences.h>
#define ENERGIA_BI          ${e.bi}
#define ENERGIA_OK_FECHADO  ${e.rede_ok_fechado ? 1 : 0}
#define ENERGIA_FILTRO_MS   2000UL
#define ENERGIA_REENVIO_MS  5000UL
#define ENERGIA_FILA        4

static int8_t   _en_estado = -1;          // 1 = rede presente, 0 = falta, -1 = ainda nao lido
static int8_t   _en_cand = -1;
static unsigned long _en_cand_desde = 0;
static bool     _en_carregado = false;
static uint8_t  _en_n = 0;                // fila de eventos ainda nao publicados (mais antigo primeiro)
static uint8_t  _en_ev[ENERGIA_FILA];     // 1 = retorno, 0 = falta
static uint32_t _en_ts[ENERGIA_FILA];     // epoch (0 = relogio ainda nao valido)
static uint32_t _en_ms[ENERGIA_FILA];     // millis() do evento, para carimbar o ts depois
static unsigned long _en_ult_tent = 0;

static bool _en_rede_lida() {
    bool fechado = (inputs_get_state() >> (ENERGIA_BI - 1)) & 1;
    return ENERGIA_OK_FECHADO ? fechado : !fechado;
}
static void _en_nvs_grava() {
    Preferences pr;
    if (!pr.begin("energia", false)) return;
    pr.putChar("est", _en_estado);
    pr.putUChar("n", _en_n);
    pr.putBytes("ev", _en_ev, sizeof(_en_ev));
    pr.putBytes("ts", _en_ts, sizeof(_en_ts));
    pr.end();
}
static void _en_nvs_carrega() {
    Preferences pr;
    if (!pr.begin("energia", true)) return;
    _en_estado = pr.getChar("est", -1);
    _en_n = pr.getUChar("n", 0);
    if (_en_n > ENERGIA_FILA) _en_n = 0;
    pr.getBytes("ev", _en_ev, sizeof(_en_ev));
    pr.getBytes("ts", _en_ts, sizeof(_en_ts));
    pr.end();
    for (uint8_t i = 0; i < ENERGIA_FILA; i++) _en_ms[i] = 0;   // millis de antes do boot nao valem
}
static void _en_enfileira(bool rede) {
    if (_en_n >= ENERGIA_FILA) {           // cheia: descarta o mais antigo
        for (uint8_t i = 1; i < ENERGIA_FILA; i++) { _en_ev[i-1] = _en_ev[i]; _en_ts[i-1] = _en_ts[i]; _en_ms[i-1] = _en_ms[i]; }
        _en_n = ENERGIA_FILA - 1;
    }
    time_t agora = time(nullptr);
    _en_ev[_en_n] = rede ? 1 : 0;
    _en_ts[_en_n] = agora > 1700000000 ? (uint32_t)agora : 0;
    _en_ms[_en_n] = millis();
    _en_n++;
    _en_estado = rede ? 1 : 0;
    _en_nvs_grava();
    bb_log("energia %s", rede ? "retorno" : "falta");
    Serial.printf("[ENERGIA] %s (DIN%d)\\n", rede ? "RETORNO da rede" : "FALTA de rede", ENERGIA_BI);
}
static void _en_envia() {
    while (_en_n > 0) {
        if (!mqtt_connected()) return;
        uint32_t ts = _en_ts[0];
        time_t agora = time(nullptr);
        if (!ts && _en_ms[0] && agora > 1700000000) ts = (uint32_t)agora - (millis() - _en_ms[0]) / 1000;
        char payload[64];
        if (ts) snprintf(payload, sizeof(payload), "{\\"evento\\":\\"%s\\",\\"ts\\":%lu}", _en_ev[0] ? "retorno" : "falta", (unsigned long)ts);
        else    snprintf(payload, sizeof(payload), "{\\"evento\\":\\"%s\\"}", _en_ev[0] ? "retorno" : "falta");
        if (!mqtt_publish_raw(MQTT_TOPIC_BASE "/energia", payload)) return;   // nao retido; tenta de novo depois
        Serial.printf("[ENERGIA] publicado %s/energia %s\\n", MQTT_TOPIC_BASE, payload);
        for (uint8_t i = 1; i < _en_n; i++) { _en_ev[i-1] = _en_ev[i]; _en_ts[i-1] = _en_ts[i]; _en_ms[i-1] = _en_ms[i]; }
        _en_n--;
        _en_nvs_grava();
    }
}
void energia_loop() {
    if (!_en_carregado) { _en_carregado = true; _en_nvs_carrega(); }
    int8_t lida = _en_rede_lida() ? 1 : 0;
    if (lida != _en_cand) { _en_cand = lida; _en_cand_desde = millis(); }
    else if (lida != _en_estado && millis() - _en_cand_desde >= ENERGIA_FILTRO_MS) {
        // Primeiro boot (sem estado gravado) com rede: so' grava. Mudou (inclusive com a TON
        // desligada, comparando com o NVS): vira evento.
        if (_en_estado < 0 && lida == 1) { _en_estado = 1; _en_nvs_grava(); }
        else _en_enfileira(lida == 1);
    }
    if (_en_n > 0 && millis() - _en_ult_tent >= ENERGIA_REENVIO_MS) { _en_ult_tent = millis(); _en_envia(); }
}
const char* energia_estado() { return _en_estado < 0 ? "?" : (_en_estado ? "rede" : "falta"); }

`;
    }

    _genCarregador(spec) {
        const c = spec.carregador;
        const biReadConn = c.bi_conectado ? `((inputs_get_state() >> ${c.bi_conectado - 1}) & 1)` : 'true';
        let cpp = `// ===== CARREGADOR ELETRICO: controle da vaga (a TON habilita/corta + detecta desconexao) =====
// Comando <BASE>/cmd {carregador:habilitar|desabilitar}; BI Conectado=${c.bi_conectado || '—'} detecta o carro.
// Ao DESCONECTAR corta o rele (BO habilitar=${c.bo_habilitar || '—'}) e publica <BASE>/carregador {evento:desconectado}.
// kWh vem de medidor Modbus (fonte 'ton') OU do carregador no broker — nao daqui.
`;
        if (!spec.wifi && spec.lora_role === 'satellite') {
            cpp += `static void lora_publish_data(const char* subtopic, const char* payload_json);\n`;
        }
        const pubBody = spec.wifi ? '    mqtt_publish_sub(sub, payload);'
            : (spec.lora_role === 'satellite' ? '    lora_publish_data(sub, payload);'
            : '    Serial.printf("[CARGA] %s: %s\\n", sub, payload);');
        cpp += `
enum CargaState { CARGA_LIVRE = 0, CARGA_CARREGANDO };
static CargaState _carga_state = CARGA_LIVRE;

static void _carga_pub(const char* sub, const char* payload) {
${pubBody}
}
static bool _carga_conectado() { return ${biReadConn}; }
static void _carga_rele(bool on) {
`;
        if (c.bo_habilitar) cpp += `    relay_set(${c.bo_habilitar}, on);\n`;
        if (c.bo_desabilitar) cpp += `    if (!on) { relay_set(${c.bo_desabilitar}, true); delay(300); relay_set(${c.bo_desabilitar}, false); }\n`;
        cpp += `}
static void _carga_pub_estado() {
    char payload[96];
    snprintf(payload, sizeof(payload), "{\\"estado\\":\\"%s\\",\\"conectado\\":%s}",
        _carga_state == CARGA_CARREGANDO ? "carregando" : "livre", _carga_conectado() ? "true" : "false");
    _carga_pub("carregador", payload);
}
void carregador_habilitar() {
    _carga_rele(true);
    _carga_state = CARGA_CARREGANDO;
    Serial.println("[CARGA] habilitado");
    _carga_pub_estado();
}
void carregador_desabilitar() {
    _carga_rele(false);
    _carga_state = CARGA_LIVRE;
    Serial.println("[CARGA] desabilitado");
    _carga_pub_estado();
}
static void _carga_encerrar(const char* motivo) {
    _carga_rele(false);
    char payload[96];
    snprintf(payload, sizeof(payload), "{\\"evento\\":\\"desconectado\\",\\"conectado\\":false,\\"motivo\\":\\"%s\\"}", motivo);
    _carga_pub("carregador", payload);
    Serial.printf("[CARGA] FIM (%s)\\n", motivo);
    _carga_state = CARGA_LIVRE;
    _carga_pub_estado();
}
void carregador_loop() {
    static bool prevConn = true;
    static unsigned long lastTel = 0;
    bool conn = _carga_conectado();
    if (_carga_state == CARGA_CARREGANDO && prevConn && !conn) { _carga_encerrar("desconectado"); }
    prevConn = conn;
    if (millis() - lastTel > 30000) { lastTel = millis(); _carga_pub_estado(); }
}

`;
        return cpp;
    }


    // ---- main.cpp ----
    _genMainCpp(spec) {
        let cpp = `// ==============================================================================
// ${spec.name} (${spec.tonType.toUpperCase()}) - Gerado pelo NexOn IoT
// ==============================================================================

#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>          // WiFi.macAddress() — log de identidade no boot
#include <ArduinoJson.h>
#include <esp_task_wdt.h>

#include "hal.h"
#include "config.h"
#include "inputs.h"
#include "outputs.h"
#include "adc.h"
#include "pwm.h"
#include "sd_buffer.h"
#include "diag.h"
#include "eth.h"
#include "blackbox.h"
`;

        if (spec.has_relays) cpp += `#include "relays.h"\n`;
        // mqtt.h sempre incluido: mesmo sem WiFi, o stub (mqtt.cpp gerado para
        // LoRa-only) define mqtt_publish/mqtt_connected como no-op, e os helpers
        // de comando (_publish_cmd_ack) e o bloco de I/O os referenciam. ota.h
        // depende de WiFi (download HTTP) — só quando ha rede.
        cpp += `#include "mqtt.h"\n`;
        if (spec.wifi) cpp += `#include "ota.h"\n`;
        if (spec.has_lora) cpp += `#include "lora.h"\n`;
        if (spec.lnx) cpp += `#include "lnx.h"     // protocolo LoRa binario (src/lnx.cpp)\n`;
        if (spec.rs485_devices.length > 0) cpp += `#include "modbus_meter.h"\n`;
        if (spec.ssu) cpp += `#include "ssu.h"\n`;
        if (spec.tcp_devices.length > 0) cpp += `#include "inverter_tcp.h"\n`;

        cpp += `
// Estado / timers
static unsigned long last_input_scan = 0;
static unsigned long last_evt        = 0;  // SOE: drenagem da fila de eventos do rele
static unsigned long last_sample     = 0;  // leitura Modbus RS485 (round-robin)
static unsigned long last_publish    = 0;  // publicacao MQTT RS485 (medias/deltas)
static unsigned long last_sample_tcp = 0;  // leitura Modbus TCP (round-robin via datalogger)
static unsigned long last_publish_tcp = 0; // publicacao MQTT TCP (medias/deltas)
static unsigned long last_evt_tcp    = 0;  // SOE: drenagem de eventos de rele TCP direto

`;

        if (spec.wifi) {
            cpp += `// Publica em TOPIC_BASE/<sub>. Helper para modulos que nao conhecem o prefixo.
static void mqtt_publish_sub(const char* sub, const char* payload) {
    char topic[160];
    snprintf(topic, sizeof(topic), "%s/%s", MQTT_TOPIC_BASE, sub);
    mqtt_publish(topic, payload);
}

`;
        }

        cpp += `// ===== ACK aplicacao-level para comandos =====
// Protocolo:
//   Backend publica em <BASE>/cmd com envelope: {"cmd_id":"<uuid>","cmd": <inner>}
//   <inner> pode ser string ("r1 on") ou objeto ({"device":"X","cmd":"cmd_fechar"})
//   TON publica resposta em <BASE>/cmd/ack: {"cmd_id","status","msg","ts"}
//   status: "ok" | "error" | "duplicate"
// Backward-compat: se nao houver cmd_id, executa sem publicar ack (legado).
// Dedup ring-buffer: tamanho 32 da' folga pra ate ~10s de retries do backend
// (timeout 5s x 3 attempts) e do gateway LoRa (timeout 2s x 3 attempts) sem
// que cmd_ids antigos sejam sobrescritos.
#define CMD_DEDUP_SIZE 32
static char _cmdSeen[CMD_DEDUP_SIZE][40];
static int  _cmdSeenIdx = 0;

static bool _cmd_seen_or_add(const char* cmd_id) {
    for (int i = 0; i < CMD_DEDUP_SIZE; i++) {
        if (_cmdSeen[i][0] && strcmp(_cmdSeen[i], cmd_id) == 0) return true;
    }
    strncpy(_cmdSeen[_cmdSeenIdx], cmd_id, sizeof(_cmdSeen[0]) - 1);
    _cmdSeen[_cmdSeenIdx][sizeof(_cmdSeen[0]) - 1] = 0;
    _cmdSeenIdx = (_cmdSeenIdx + 1) % CMD_DEDUP_SIZE;
    return false;
}

static void _publish_cmd_ack(const char* cmd_id, const char* status, const char* msg) {
    char topic[160];
    snprintf(topic, sizeof(topic), "%s/cmd/ack", MQTT_TOPIC_BASE);
    char payload[256];
    snprintf(payload, sizeof(payload),
             "{\\"cmd_id\\":\\"%s\\",\\"status\\":\\"%s\\",\\"msg\\":\\"%s\\",\\"ts\\":%lu}",
             cmd_id, status, msg ? msg : "", (unsigned long)(millis() / 1000));
    mqtt_publish(topic, payload);
}

`;
        // ===== Maquina de estados do Pivô (Cenário B: TON é o cérebro) =====
        // Emitida apenas quando ha um pivô conectado a esta TON (spec.pivo) e a
        // TON tem relés (BO). Reusa inputs_get_state() (BI) e relay_set() (BO).
        if (spec.pivo && spec.has_relays) {
            cpp += `#include "pivo.h"   // pivo: sequencia local em src/pivo.cpp (lib pivo_local)\n`;
            if (!spec.wifi) cpp += `// Watchdog do pivo sem internet (config.h): no setup alimenta sempre; no loop, 1 extensao por ciclo.
static bool _wdt_loop_ativo = false;
static bool _wdt_estendido = false;
esp_err_t wdt_meio() {
    if (_wdt_loop_ativo && _wdt_estendido) return ESP_OK;   // ja' estendeu neste ciclo: deixa o prazo correr
    if (_wdt_loop_ativo) _wdt_estendido = true;
    return (esp_task_wdt_reset)();
}
`;
        }
        if (spec.controle_ufv) {
            const rs = spec.rs485_devices.length > 0, tcp = spec.tcp_devices.length > 0;
            cpp += `#include "ctl.h"   // controle pelo MED: src/ctl.cpp (lib controle_ufv)
// Escrita do setpoint pedida pelo controle (mesmo caminho do comando {"device","cmd","valor"}) + read-back.
int ctl_escrever_sp(const char* dev, int addr, const char* cid, int32_t valor, int32_t* lido) {
${rs ? '    if (modbus_exec_command(dev, cid, addr, valor, true)) return modbus_readback_sp(dev, cid, addr, valor, lido);\n' : ''}${tcp ? '    if (inverter_tcp_exec_command(dev, cid, addr, valor, true)) return 2;   // TCP: sem read-back por enquanto\n' : ''}    return 0;
}
`;
        }
        if (spec.bomba && spec.has_relays) {
            cpp += this._genBomba(spec);
        }
        if (spec.carregador && spec.has_relays) {
            cpp += this._genCarregador(spec);
        }
        if (spec.energia && spec.wifi) {
            cpp += this._genEnergia(spec);
        }

        if (spec.has_relays) {
            cpp += `// PULSO LOCAL: "rN pulse <ms>" liga o rele e a propria TON desliga apos <ms>. Um comando
// so' (um ACK): via LoRa o "off" separado viajava pelo radio — o rele ficava 3-7 s ligado
// e o "off" colidia com o retorno das entradas. Desligamento no loop (sem bloquear, sem
// timer em outra task disputando o I2C). "on"/"off" explicito cancela pulso pendente.
static unsigned long _relay_pulse_off_at[9] = {0};   // 0 = sem pulso pendente
static void _relay_pulse_tick() {
    for (int i = 1; i <= 8; i++) {
        if (_relay_pulse_off_at[i] && (long)(millis() - _relay_pulse_off_at[i]) >= 0) {
            _relay_pulse_off_at[i] = 0;
            relay_set(i, false);
        }
    }
}

`;
        }
        cpp += `// Executa o comando bruto (sem envelope). Preenche result_msg com descricao curta.
// Retorna true em sucesso, false em erro.
static bool _process_command_inner(const char* raw, char* result_msg, size_t msg_sz) {
    if (!raw || !*raw) { snprintf(result_msg, msg_sz, "empty"); return false; }

    // Comando estruturado: {"device":"X","cmd":"cmd_fechar"}
    if (raw[0] == '{') {
        StaticJsonDocument<256> j;
        DeserializationError jerr = deserializeJson(j, raw);
        if (!jerr) {
            const char* dev = j["device"] | "";
            const char* cid = j["cmd"] | "";
            // "addr": endereco Modbus do device (desempata nomes repetidos). Ausente = 0 = so' nome.
            int caddr = j["addr"] | 0;
            // "valor": setpoint (ex.: FP x1000, limite de potencia x10). So' vale p/ comandos
            // do catalogo marcados com value "$valor"; ausente = comando de valor fixo.
            int32_t cval = j["valor"] | 0;
            bool ctem = j.containsKey("valor");
            if (dev[0] && cid[0]) {
`;
        // Despacho: RS485 primeiro (match por nome; false = nao achou OU write falhou),
        // depois devices TCP diretos (inverter_tcp_exec_command). Cada modulo so' tem
        // seus proprios devices, entao no maximo um deles reconhece o nome.
        if (spec.rs485_devices.length > 0 && spec.tcp_devices.length > 0) {
            cpp += `                bool ok = modbus_exec_command(dev, cid, caddr, cval, ctem);
                if (!ok) ok = inverter_tcp_exec_command(dev, cid, caddr, cval, ctem);
                snprintf(result_msg, msg_sz, "%s/%s:%s", dev, cid, ok ? "OK" : "FAIL");
                return ok;
`;
        } else if (spec.rs485_devices.length > 0) {
            cpp += `                bool ok = modbus_exec_command(dev, cid, caddr, cval, ctem);
                snprintf(result_msg, msg_sz, "%s/%s:%s", dev, cid, ok ? "OK" : "FAIL");
                return ok;
`;
        } else if (spec.tcp_devices.length > 0) {
            cpp += `                bool ok = inverter_tcp_exec_command(dev, cid, caddr, cval, ctem);
                snprintf(result_msg, msg_sz, "%s/%s:%s", dev, cid, ok ? "OK" : "FAIL");
                return ok;
`;
        } else {
            cpp += `                snprintf(result_msg, msg_sz, "no_modbus_in_firmware");
                return false;
`;
        }
        cpp += `            }
        }
    }
${spec.controle_ufv ? '    { int r = ctl_cmd(raw, result_msg, msg_sz); if (r >= 0) return r == 1; }   // controle pelo MED (texto cru: nome do device)\n' : ''}
    String cmd = String(raw); cmd.trim(); cmd.toLowerCase();
    if (cmd.length() == 0) { snprintf(result_msg, msg_sz, "empty"); return false; }

    // Reinicio remoto (MQTT <base>/cmd ou Serial): "reboot" | "reiniciar". Recusa com OTA
    // em curso ou posto abastecendo; o ack sai antes (reinicia 2 s depois).
    if (cmd == "reboot" || cmd == "reiniciar" || cmd == "restart") {
        if (!mqtt_restart_permitido()) { snprintf(result_msg, msg_sz, "reboot_recusado_ton_ocupada"); return false; }
        // Mensagem RETIDA no broker chega logo apos conectar: ignorar evita loop de reinicio.
        if (mqtt_conn_age_ms() < 20000UL) { snprintf(result_msg, msg_sz, "reboot_ignorado_recem_conectado"); return false; }
        mqtt_request_restart("comando", 2000);
        snprintf(result_msg, msg_sz, "reiniciando_em_2s");
        return true;
    }
    // Cartao SD: "sd limpar confirmo" apaga a fila e remonta (arquivo corrompido). Nao formata.
    if (cmd == "sd limpar confirmo") {
        bool ok = sd_buffer_wipe();
        snprintf(result_msg, msg_sz, ok ? "sd_fila_apagada" : "sd_nao_monta");
        return ok;
    }
    if (cmd == "sd limpar") { snprintf(result_msg, msg_sz, "confirme_com_sd_limpar_confirmo"); return false; }
${spec.wifi ? `    // Caixa-preta: publica o anel inteiro em <base>/log
    if (cmd == "log") {
        int n = bb_publish(mqtt_publish_raw, MQTT_TOPIC_BASE, false);
        snprintf(result_msg, msg_sz, "log_%d_eventos", n);
        return true;
    }
` : ''}
    if (cmd.length() >= 4 && cmd[0] == 'r' && cmd[1] >= '1' && cmd[1] <= '8') {
`;
        if (spec.has_relays) {
            cpp += `        uint8_t n = cmd[1] - '0';
        if (cmd.indexOf("pulse") >= 0) {
            long ms = cmd.substring(cmd.lastIndexOf(' ') + 1).toInt();
            if (ms < 50 || ms > 10000) { snprintf(result_msg, msg_sz, "pulso_invalido"); return false; }
            relay_set(n, true);
            _relay_pulse_off_at[n] = millis() + (unsigned long)ms;
            if (!_relay_pulse_off_at[n]) _relay_pulse_off_at[n] = 1;
            snprintf(result_msg, msg_sz, "rele_%c_pulse_%ld", cmd[1], ms);
            return true;
        }
        bool on = cmd.indexOf("on") >= 0;
        _relay_pulse_off_at[n] = 0;
        // "rN on <s>" (08/12/2026, bomba do Pivo 11 por LoRa): liga e DESLIGA SOZINHO se nao vier
        // outro "on" em <s> segundos (fail-safe: a BO substitui um cabo de seguranca; radio ou TON
        // de origem sumindo = bomba para). "rN on" sem numero = mantido como sempre.
        long vida = on ? cmd.substring(cmd.lastIndexOf(' ') + 1).toInt() : 0;
        if (vida > 0 && (vida < 5 || vida > 3600)) { snprintf(result_msg, msg_sz, "vida_invalida"); return false; }
        relay_set(n, on);
        if (vida > 0) {
            _relay_pulse_off_at[n] = millis() + (unsigned long)vida * 1000UL;
            if (!_relay_pulse_off_at[n]) _relay_pulse_off_at[n] = 1;
            snprintf(result_msg, msg_sz, "rele_%c_on_%lds", cmd[1], vida);
            return true;
        }
        snprintf(result_msg, msg_sz, "rele_%c_%s", cmd[1], on ? "on" : "off");
        return true;
`;
        } else {
            cpp += `        snprintf(result_msg, msg_sz, "no_relays_in_model");
        return false;
`;
        }
        cpp += `    }
    if (cmd.startsWith("tr") && cmd[2] >= '1' && cmd[2] <= '4') {
        bool on = cmd.indexOf("on") >= 0;
        output_set(cmd[2] - '0', on);
        snprintf(result_msg, msg_sz, "tr%c_%s", cmd[2], on ? "on" : "off");
        return true;
    }
    // V2: "pwm<N> <0-100>" — duty em % no canal N (1..8) do PCA9685 (X88).
    // "pwm<N> off" = 0%. Ex.: "pwm3 75". (Contrato: decisao 2026-07-21, 0-100%.)
    if (cmd.startsWith("pwm") && cmd.length() >= 4 && cmd[3] >= '1' && cmd[3] <= '8') {
        uint8_t ch = cmd[3] - '0';
        int pct = -1;
        if (cmd.indexOf("off") >= 0) pct = 0;
        else {
            int sp = cmd.indexOf(' ');
            if (sp > 0) pct = cmd.substring(sp + 1).toInt();
        }
        if (pct < 0 || pct > 100) { snprintf(result_msg, msg_sz, "pwm_pct_invalido"); return false; }
        if (!pwm_set_percent(ch, (uint8_t)pct)) { snprintf(result_msg, msg_sz, "pwm_fail"); return false; }
        snprintf(result_msg, msg_sz, "pwm%c_%d", cmd[3], pct);
        return true;
    }
`;
        // ===== Comandos do posto de combustivel (bancada/Serial/MQTT): card, mat, fluxo, status, rearme, net, lista =====
        if (spec.bomba && spec.has_relays) {
            cpp += `    if (bomba_cmd(cmd, result_msg, msg_sz)) return true;   // posto: card <UID> | mat <n> | fluxo <L/min> | status | rearme | net off|on | lista
`;
        }
        // ===== Comando do carregador: {carregador:habilitar|desabilitar} =====
        if (spec.carregador && spec.has_relays) {
            cpp += `    if (cmd.indexOf("desabilitar") >= 0) { carregador_desabilitar(); snprintf(result_msg, msg_sz, "carga_off"); return true; }
    if (cmd.indexOf("habilitar") >= 0)   { carregador_habilitar();   snprintf(result_msg, msg_sz, "carga_on");  return true; }
`;
        }
        // ===== Protocolo LoRa binario: "lnx chave|end|ton|parar|ordem|..." (src/lnx.cpp) =====
        if (spec.lnx) {
            cpp += `    { int r = lnx_cmd(cmd, result_msg, msg_sz); if (r >= 0) return r == 1; }   // protocolo LoRa binario (src/lnx.cpp)
`;
        }
        // ===== Comandos do pivo (so' com pivo nesta TON): "pivo io|tempos|enc|ligar|desligar|perc|canhao|status|cfg" =====
        if (spec.pivo && spec.has_relays) {
            cpp += `    { int r = pivo_cmd(cmd, result_msg, msg_sz); if (r >= 0) return r == 1; }   // pivo (src/pivo.cpp)
`;
        }
        cpp += `    if (cmd == "status") {
        Serial.printf("Entradas: %02X  Saidas: %02X\\n", inputs_get_state(), outputs_get_state());
        snprintf(result_msg, msg_sz, "status_printed");
        return true;
    }

    snprintf(result_msg, msg_sz, "unknown_cmd");
    return false;
}

// Wrapper publico: detecta envelope com cmd_id, faz dedup e publica ack.
static void process_command(const char* raw) {
    if (!raw) return;

    char cmd_id[40] = {0};
    const char* effective = raw;
    static char inner_buf[512];

    // Detecta envelope: { "cmd_id": "...", "cmd": <inner> }
    if (raw[0] == '{') {
        StaticJsonDocument<512> env;
        if (deserializeJson(env, raw) == DeserializationError::Ok) {
            const char* id = env["cmd_id"] | "";
            if (id[0]) {
                strncpy(cmd_id, id, sizeof(cmd_id) - 1);

                if (_cmd_seen_or_add(cmd_id)) {
                    Serial.printf("[CMD] Duplicate cmd_id=%s ignorado\\n", cmd_id);
                    _publish_cmd_ack(cmd_id, "duplicate", "already_seen");
                    return;
                }

                JsonVariantConst inner = env["cmd"];
                // ArduinoJson 7: em JsonVariantConst, is<JsonObject>() retorna false
                // mesmo pra objetos — precisa usar JsonObjectConst. Bug observado em
                // 2026-06-02 (ack "missing_cmd_field" mesmo com {"cmd":{...}} valido).
                if (inner.is<const char*>()) {
                    snprintf(inner_buf, sizeof(inner_buf), "%s", inner.as<const char*>());
                    effective = inner_buf;
                } else if (inner.is<JsonObjectConst>()) {
                    serializeJson(inner, inner_buf, sizeof(inner_buf));
                    effective = inner_buf;
                } else {
                    _publish_cmd_ack(cmd_id, "error", "missing_cmd_field");
                    return;
                }
            }
        }
    }

    char msg[64] = {0};
    bool ok = _process_command_inner(effective, msg, sizeof(msg));
    Serial.printf("[CMD] %s -> %s (%s)\\n", ${spec.lnx ? 'strstr(effective, "lnx chave") ? "lnx chave ****" : effective' : 'effective'}, ok ? "OK" : "FAIL", msg);

    if (cmd_id[0]) {
        _publish_cmd_ack(cmd_id, ok ? "ok" : "error", msg);
    }
}

`;
        // ===== Handler LoRa RX (gateway vs satellite) =====
        if (spec.has_lora) {
            cpp += this._genLoraRouter(spec);
        } else {
            // Sem LoRa: stub vazio (chamado sempre no loop)
            cpp += `static inline void lora_handle_rx(const char*) {}\n`;
        }

        cpp += `// Motivo do ultimo reset (diagnostico)
static const char* _resetReason() {
    switch (esp_reset_reason()) {
        case ESP_RST_POWERON:  return "Power-on";
        case ESP_RST_SW:       return "Software";
        case ESP_RST_PANIC:    return "Panic (crash)";
        case ESP_RST_INT_WDT:  return "Watchdog (interrupt)";
        case ESP_RST_TASK_WDT: return "Watchdog (task)";
        case ESP_RST_WDT:      return "Watchdog";
        case ESP_RST_BROWNOUT: return "Brownout (tensao baixa)";
        case ESP_RST_DEEPSLEEP:return "Deep-sleep wake";
        case ESP_RST_EXT:      return "External reset";
        default:               return "Unknown";
    }
}

// Alimentar o watchdog (chamar em loops longos / esperas)
static inline void feedWatchdog() { esp_task_wdt_reset(); }

void setup() {
    Serial.begin(115200);
    delay(2000);
    bb_init();   // caixa-preta: eventos e etapa do laco persistem entre reinicios
    Serial.printf("\\n  %s v%s - %s\\n", DEVICE_ID, FIRMWARE_VERSION, DEVICE_MODEL);
    Serial.println("  [BOOT] RS485-fix v1.1: drain RX, flush preTx, retry 0xE0, delays 80/1000us");
    Serial.println("  [BOOT] MQTT-fix v1.2: setKeepAlive(60), setSocketTimeout(8), mqtt_loop entre blocos");
    Serial.println("  [BOOT] Cycle v1.2.1: METER_CYCLE_MS=4000 (era 2000) — menos pressao no Modbus/MQTT");
    Serial.println("  [BOOT] TCPlog v1.2.2: log inclui slave id pra desambiguar inversores TCP");
    Serial.println("  [BOOT] ClientID v1.3.0: MQTT_CLIENT_ID derivado do MAC (unico por hardware)");
    Serial.println("  [BOOT] CmdHR v1.4.0: bo_map suporta func 0x06 (writeSingleRegister) — Schneider VI");
    Serial.println("  [BOOT] CmdEnvFix v1.4.1: envelope {cmd_id, cmd:{...}} agora reconhece objeto aninhado");
    Serial.println("  [BOOT] SBO v1.5.0: bo_map suporta comandos compostos (steps[]) — Schneider Object control");
    Serial.printf("  [BOOT] MAC: %s\\n", WiFi.macAddress().c_str());
    Serial.printf("  Motivo do reset: %s\\n", _resetReason());
    Serial.printf("  Heap livre: %u bytes\\n\\n", ESP.getFreeHeap());

    // Diagnosticos: contadores globais (uptime, modbus_ok/err, mqtt_pub, sd_*, etc.)
    diag_init();

    // Watchdog em panic mode: reinicia a placa se travar
    esp_task_wdt_init(WATCHDOG_TIMEOUT_S, true);
    esp_task_wdt_add(NULL);
    Serial.printf("[OK] Watchdog %ds (panic=reboot)\\n", WATCHDOG_TIMEOUT_S);

    // I2C
    Wire.begin(I2C_SDA, I2C_SCL);
    Wire.setClock(I2C_CLOCK_HZ);

    // Ethernet W5500: inicializar ANTES do SD Card.
    // Razao: no TON-TESTE de bancada (validado), o W5500 e' inicializado primeiro.
    // Iniciar SD antes do W5500 estava deixando o chip nao-detectado pelo SPI.
    eth_hw_init();

    // Perifericos
    if (inputs_init()) Serial.println("[OK] Entradas (8x optoacopladas + SU+)");
    else Serial.println("[FAIL] Entradas");
`;

        if (spec.ssu) {
            cpp += `
    // Medidor SSU (NBR 14522): IO48 deixa de ser contato seco (s1) e vira RX da UART0 a 110 baud.
    ssu_init();
    Serial.printf("[OK] SSU \\"%s\\" em SU+/IO48 (UART%d @ %d baud) -> %s\\n",
                  "${this._escStr(spec.ssu.name)}", SSU_UART_NUM, SSU_BAUD, SSU_SUBTOPIC);
`;
        }

        if (spec.has_relays) {
            cpp += `
    if (relays_init()) Serial.println("[OK] Reles (8x ULN2803)");
    else Serial.println("[FAIL] Reles");
`;
        }

        cpp += `
    outputs_init();
    Serial.println("[OK] Transistores (TR1-TR4)");

    adc_init();
${spec.controle_ufv ? '    ctl_init();     // controle pelo MED: cadastro do NVS; ativo antes do reinicio = validade corre do boot\n' : ''}${spec.bomba && spec.has_relays ? '    bomba_init();   // posto de combustivel: reles desligados, lista/sessao do NVS\n' : ''}${spec.pivo && spec.has_relays ? '    pivo_init();    // pivo: config do NVS; reles do pivo desligados (reinicio = pivo parado)\n' + (spec.lora_role === 'satellite' && !this._loraAutonomousPush() && this._satelliteHasDevice(spec) ? '    pivo_so_no_poll(true);   // satelite mestre-puxa: status do pivo so\' na resposta ao POLL\n' : '') : ''}    Serial.println("[OK] ADC (AN1/AN2 + AN_C1/AN_C2)");

    if (pwm_init()) Serial.println("[OK] PWM (PCA9685 8ch @0x42)");
    else Serial.println("[FAIL] PWM (PCA9685 nao respondeu no 0x42)");

    // SD Card - buffer offline para MQTT
    if (sd_buffer_init()) {
        Serial.println("[OK] SD Buffer");
    } else {
        Serial.println("[WARN] SD nao disponivel - mensagens offline serao perdidas");
    }
`;

        if (spec.rs485_devices.length > 0) {
            cpp += `
    // RS485 + Modbus (dispositivos vem do catalogo, sem scan no boot)
    modbus_init();
`;
        }

        if (spec.tcp_devices.length > 0) {
            cpp += `
    // Modbus TCP (via Datalogger/Gateway)
    inverter_tcp_init();
`;
        }

        if (spec.has_lora) {
            cpp += `
    // LoRa
    lora_init();
${spec.lnx ? '    lnx_init();     // protocolo LoRa binario: chave, endereco e contadores da NVS\n' : ''}`;
        }

        if (spec.wifi) {
            cpp += `
    // WiFi + MQTT + OTA
    mqtt_init(process_command);
    ota_init();
    // Detecta boot pos-OTA: se em PENDING_VERIFY, arma contador de validacao.
    // Se travarmos antes de N publicacoes OK, bootloader reverte para anterior.
    ota_check_pending_verify();
`;
        }

        cpp += `
    esp_task_wdt_reset();
${spec.pivo && spec.has_relays && !spec.wifi ? `    esp_task_wdt_init(PIVO_WDT_S, true);   // pivo sem internet: no loop, 30 s (+30 s uma vez por ciclo)
    _wdt_loop_ativo = true;
` : ''}    Serial.println("\\nPronto!");
}
`;

        // MESTRE-PUXA — satellite REATIVO. Quando o mestre POLLa, esta funcao le o
        // device (medias ja' acumuladas pelo sample_one no loop) + faz os calculos
        // (decode/escala EXISTENTE via modbus_publish_all/inverter_tcp_publish_all)
        // e ENVIA a telemetria pelo MESMO caminho do push antigo (lora_publish_data),
        // fechando com pollresp(req_id). O corpo so' le device quando satReactive
        // (default + tem device). lora_poll_respond e' SEMPRE definida no satellite
        // (o handler de POLL em lora.cpp a referencia) — em fallback/no-device vira
        // um stub que so' responde pollresp (inerte: nenhum POLL chega no fallback).
        const satReactive = spec.lora_role === 'satellite' && !this._loraAutonomousPush() && this._satelliteHasDevice(spec);
        if (spec.lora_role === 'satellite') {
            const inFmt = spec.ssu
                ? `"{\\"d1\\":%d,\\"d2\\":%d,\\"d3\\":%d,\\"d4\\":%d,\\"d5\\":%d,\\"d6\\":%d,\\"d7\\":%d,\\"d8\\":%d}",
        s&1, (s>>1)&1, (s>>2)&1, (s>>3)&1, (s>>4)&1, (s>>5)&1, (s>>6)&1, (s>>7)&1`
                : `"{\\"d1\\":%d,\\"d2\\":%d,\\"d3\\":%d,\\"d4\\":%d,\\"d5\\":%d,\\"d6\\":%d,\\"d7\\":%d,\\"d8\\":%d,\\"s1\\":%d}",
        s&1, (s>>1)&1, (s>>2)&1, (s>>3)&1, (s>>4)&1, (s>>5)&1, (s>>6)&1, (s>>7)&1, su_get_state() ? 1 : 0`;
            cpp += `
// Entradas (BI) via LoRa: o envio na mudanca e' 1 frame sem confirmacao e pode colidir
// com o resto do comando (ack, pulso "off"). O gateway faz um POLL de confirmacao logo
// apos o comando (a resposta traz as entradas); se nenhum POLL vier em 8 s (gateway
// antigo, POLL perdido), o satelite repete as entradas 1x (reserva).
static unsigned long _in_reforco_ms = 0;   // 0 = nada pendente
static void _sat_publicar_entradas() {
    uint8_t s = inputs_get_state();
    char buf[144];
    snprintf(buf, sizeof(buf), ${inFmt});
    lora_publish_data("inputs", buf);
}
`;
            cpp += `
${(satReactive && spec.pivo && spec.has_relays) ? `// Satelite de PIVO (decisao 12/11): o mestre pergunta a cada 30 s, mas so' vai pelo radio o que
// MUDOU desde o ultimo envio (status do pivo, encoder, entradas) + 1 envio a cada 5 min mesmo
// sem mudanca (o NexON considera a leitura velha depois de 15 min). "timestamp"/"samples" nao contam.
static uint32_t _pv_hash(const char* p) {
    uint32_t h = 2166136261u;
    while (*p) {
        if (!strncmp(p, "timestamp", 9) || !strncmp(p, "samples", 7)) {
            while (*p && *p != ',' && *p != '}') p++;   // pula a chave e o valor
            continue;
        }
        h = (h ^ (uint8_t)*p++) * 16777619u;
    }
    return h;
}
static void _pivo_sat_pub(const char* sub, const char* payload) {
    static uint32_t subs[8] = {0}, hs[8] = {0};
    static unsigned long ms[8] = {0};
    uint32_t hsub = _pv_hash(sub), h = _pv_hash(payload);
    int k = 0;
    for (; k < 8 && subs[k] && subs[k] != hsub; k++) {}
    if (k == 8) k = 7;
    if (subs[k] == hsub && hs[k] == h && millis() - ms[k] < 300000UL) return;   // igual e recente: nao envia
    subs[k] = hsub; hs[k] = h; ms[k] = millis() ? millis() : 1;
    lora_publish_data(sub, payload);
}

` : ''}// MESTRE-PUXA: responde um POLL do mestre. Le+publica a telemetria do device
// (mesmo decode/escala/empacotamento do push antigo) e sinaliza fim com pollresp.
void lora_poll_respond(const char* gw_mac, const char* req_id) {
    Serial.printf("[LORA-SAT] POLL req_id=%s -> lendo device e respondendo p/ %s\\n",
                  req_id && req_id[0] ? req_id : "(sem)", gw_mac ? gw_mac : "*");
`;
            if (satReactive && spec.rs485_devices.length > 0) {
                cpp += `    // RS485: publica medias acumuladas (mesmo caminho do modo autonomo).
    modbus_publish_all([](const char* sub, const char* payload){ ${(spec.pivo && spec.has_relays) ? '_pivo_sat_pub' : 'lora_publish_data'}(sub, payload); });
`;
            }
            const TCP_READABLE_TYPES = ['inversor', 'power_meter', 'medidor_comum', 'rele_protecao', 'encoder'];
            if (satReactive && (spec.tcp_devices || []).filter(d => TCP_READABLE_TYPES.includes(d.type)).length > 0) {
                cpp += `    // Modbus TCP (datalogger/conversor): publica medias acumuladas via LoRa.
    inverter_tcp_publish_all([](const char* sub, const char* payload){ lora_publish_data(sub, payload); });
`;
            }
            if (satReactive && spec.pivo && spec.has_relays) {
                cpp += `    // Pivo: status do pivo dentro da resposta (o satelite nao manda status sozinho).
    pivo_publicar([](const char* sub, const char* payload){ _pivo_sat_pub(sub, payload); });
`;
            }
            if (satReactive) {
                cpp += `    // Entradas (BI): reenvia no POLL quando mudaram desde o ultimo reenvio ou a cada
    // 30 s (o envio na mudanca pode ter colidido). Cobre o reforco pendente.
    {
        static int16_t _inPollAnt = -1;
        static unsigned long _inPollMs = 0;
        uint8_t s = inputs_get_state();
        if ((int16_t)s != _inPollAnt || millis() - _inPollMs >= ${(spec.pivo && spec.has_relays) ? '300000UL' : '30000UL'}) {
            _sat_publicar_entradas();
            _inPollAnt = (int16_t)s;
            _inPollMs = millis();
        }
        _in_reforco_ms = 0;
    }
`;
            }
            if (satReactive && spec.ssu) {
                cpp += `    // Medidor SSU: minutos (fim=0) e blocos (fim=1) que o medidor fechou desde o
    // ultimo POLL — frame binario LORA_TYPE_SSU v2, igual ao PM.
    ssu_poll_flush([](const char* sub, const char* payload){ lora_publish_data(sub, payload); });
`;
            }
            cpp += `    // Fecha o ciclo: o mestre casa pelo req_id, republica o que chegou e avanca.
    lora_send_pollresp(gw_mac, req_id);
}
`;
        }

        cpp += `
void loop() {
${spec.pivo && spec.has_relays && !spec.wifi ? `    (esp_task_wdt_reset)();     // inicio do ciclo: alimentacao REAL do watchdog
    _wdt_estendido = false;     // ... e libera UMA extensao para este ciclo
` : `    esp_task_wdt_reset();
`}    diag_tick();  // atualiza min_free_heap a cada loop
    unsigned long now = millis();
`;

        if (spec.wifi) {
            cpp += `    bb_stage(BB_REDE);
    mqtt_loop();
    diag_publish_periodic();  // publica MQTT_TOPIC_BASE/diagnostics a cada DIAG_INTERVAL_MS

    // Durante OTA nao fazer mais nada (flash em andamento)
    if (ota_in_progress()) { delay(1); return; }
`;
        }

        cpp += `
    // I/O edge-triggered: publica entradas/saidas SOMENTE quando mudam.
    // Estado inicial publicado no boot e republicado apos cada reconexao MQTT
    // (pra o backend nunca ficar sem o estado atual). Substitui o antigo status
    // periodico de ${'$'}{MQTT_STATUS_MS}ms que poluia o broker com publicacoes redundantes.
    if (now - last_input_scan >= INPUT_SCAN_MS) {
        last_input_scan = now;
        bb_stage(BB_ENTRADAS);
        inputs_scan();
${spec.has_relays ? '        relays_health_tick();   // C3 anti-travamento: confere os reles no I2C a cada 2 s\n        _relay_pulse_tick();    // pulso local: desliga o rele no fim do "rN pulse <ms>"\n' : ''}${spec.pivo && spec.has_relays ? '        pivo_tick();            // pivo: controle logo apos ler as entradas, antes de qualquer radio\n' : ''}
        static bool _io_force = true;        // forca publicacao inicial (boot)
        static bool _mqtt_was_up = false;
        static uint8_t _prev_out = 0;
`;
        if (spec.has_relays) cpp += `        static uint8_t _prev_rl = 0;\n`;
        cpp += `
        // Detecta reconexao MQTT (false->true) pra republicar estado atual
        bool _mqtt_up = mqtt_connected();
        if (_mqtt_up && !_mqtt_was_up) _io_force = true;
        _mqtt_was_up = _mqtt_up;
`;
        if (spec.ssu) cpp += `
        // Entradas digitais (on-change via debounce de inputs_changed)
        // V2: d1..d8 (8 optos GP0-GP7). SU+/IO48 e' a UART do medidor SSU — sem s1.
        bool _in_changed = inputs_changed();   // sempre chama pra consumir o flag
        if (_io_force || _in_changed) {
            uint8_t s = inputs_get_state();
            char buf[144];
            snprintf(buf, sizeof(buf), "{\\"d1\\":%d,\\"d2\\":%d,\\"d3\\":%d,\\"d4\\":%d,\\"d5\\":%d,\\"d6\\":%d,\\"d7\\":%d,\\"d8\\":%d}",
                s&1, (s>>1)&1, (s>>2)&1, (s>>3)&1, (s>>4)&1, (s>>5)&1, (s>>6)&1, (s>>7)&1);
`;
        else cpp += `
        // Entradas digitais (on-change via debounce de inputs_changed)
        // V2: d1..d8 (8 optos GP0-GP7) + s1 (SU+ IO48)
        bool _in_changed = inputs_changed();   // sempre chama pra consumir o flag
        bool _su_ch = su_changed();            // idem (consome o flag)
        if (_io_force || _in_changed || _su_ch) {
            uint8_t s = inputs_get_state();
            char buf[144];
            snprintf(buf, sizeof(buf), "{\\"d1\\":%d,\\"d2\\":%d,\\"d3\\":%d,\\"d4\\":%d,\\"d5\\":%d,\\"d6\\":%d,\\"d7\\":%d,\\"d8\\":%d,\\"s1\\":%d}",
                s&1, (s>>1)&1, (s>>2)&1, (s>>3)&1, (s>>4)&1, (s>>5)&1, (s>>6)&1, (s>>7)&1, su_get_state() ? 1 : 0);
`;
        // I/O usa mqtt_publish_raw — NAO grava no SD quando offline.
        // I/O eh ESTADO, nao dado historico. Se MQTT cair, _io_force=true na
        // proxima reconexao republica o estado atual. Antes (mqtt_publish) lotava
        // o SD com milhares de copias do mesmo estado quando MQTT oscilava.
        if (spec.wifi) cpp += `            mqtt_publish_raw(MQTT_TOPIC_INPUTS, buf);\n`;
        if (spec.lora_role === 'satellite') cpp += `            lora_publish_data("inputs", buf);
            _in_reforco_ms = millis() + 8000UL;   // reserva: repete se nenhum POLL vier em 8 s
`;
        cpp += `        }
`;
        if (spec.lora_role === 'satellite') cpp += `        if (_in_reforco_ms && (long)(millis() - _in_reforco_ms) >= 0) {
            _in_reforco_ms = 0;
            _sat_publicar_entradas();
        }
`;
        cpp += `
        // Saidas transistor (TR1-4) on-change. Em satellite vai via LoRa.
        uint8_t os = outputs_get_state();
        if (_io_force || os != _prev_out) {
            _prev_out = os;
            char obuf[60];
            snprintf(obuf, sizeof(obuf), "{\\"tr1\\":%d,\\"tr2\\":%d,\\"tr3\\":%d,\\"tr4\\":%d}",
                os&1, (os>>1)&1, (os>>2)&1, (os>>3)&1);
`;
        if (spec.wifi) cpp += `            mqtt_publish_raw(MQTT_TOPIC_OUTPUTS, obuf);\n`;
        if (spec.lora_role === 'satellite') cpp += `            lora_publish_data("outputs", obuf);\n`;
        cpp += `        }
`;
        if (spec.has_relays) {
            cpp += `
        // Reles (R1-8) on-change. V2: bit (n-1) = RLn.
        uint8_t rl = relays_get_state();
        if (_io_force || rl != _prev_rl) {
            _prev_rl = rl;
            char rbuf[128];
            snprintf(rbuf, sizeof(rbuf), "{\\"r1\\":%d,\\"r2\\":%d,\\"r3\\":%d,\\"r4\\":%d,\\"r5\\":%d,\\"r6\\":%d,\\"r7\\":%d,\\"r8\\":%d}",
                rl&1, (rl>>1)&1, (rl>>2)&1, (rl>>3)&1, (rl>>4)&1, (rl>>5)&1, (rl>>6)&1, (rl>>7)&1);
`;
            if (spec.wifi) cpp += `            mqtt_publish_raw(MQTT_TOPIC_RELAYS, rbuf);\n`;
            if (spec.lora_role === 'satellite') cpp += `            lora_publish_data("relays", rbuf);\n`;
            cpp += `        }
`;
        }
        cpp += `        _io_force = false;
    }
`;

        // Pivo (sequencia local) — roda a cada loop (timing interno proprio).
        if (spec.pivo && spec.has_relays) {
            const pivoPub = spec.wifi ? 'mqtt_publish_sub'
                : (spec.lora_role === 'satellite' ? '[](const char* sub, const char* payload){ lora_publish_data(sub, payload); }'
                : '[](const char* sub, const char* payload){ Serial.printf("[PIVO] %s: %s\\n", sub, payload); }');
            cpp += `
    // Pivo: le BI, roda a sequencia (lib pivo_local), aplica BO + percentimetro, publica.
    pivo_loop(${pivoPub});
`;
        }
        if (spec.controle_ufv) {
            cpp += `
    // Controle pelo MED: BI manual, validade do setpoint, modo seguro, retentativas (src/ctl.cpp).
    ctl_tick();
`;
        }
        if (spec.bomba && spec.has_relays) {
            const bombaPub = spec.wifi ? 'mqtt_publish_sub'
                : (spec.lora_role === 'satellite' ? '[](const char* sub, const char* payload){ lora_publish_data(sub, payload); }'
                : '[](const char* sub, const char* payload){ Serial.printf("[BOMBA] %s: %s\\n", sub, payload); }');
            cpp += `
    // Posto de combustivel: le BI/AI, roda a maquina de estados (lib bomba_posto), aplica BO, publica.
    bb_stage(BB_POSTO);
    bomba_loop(${bombaPub});
`;
        }
        if (spec.carregador && spec.has_relays) {
            cpp += `
    // Carregador: habilita/corta + detecta desconexao (BI Conectado).
    carregador_loop();
`;
        }
        if (spec.energia && spec.wifi) {
            cpp += `
    // Falta/retorno da rede (DIN do rele de falta de fase) -> <BASE>/energia.
    energia_loop();
`;
        }

        if (spec.ssu) {
            const ssuPub = spec.wifi
                ? 'mqtt_publish_sub'
                : (spec.lora_role === 'satellite'
                    ? '[](const char* sub, const char* payload){ lora_publish_data(sub, payload); }'
                    : '[](const char* sub, const char* payload){ Serial.printf("[SSU] %s %s\\n", sub, payload); }');
            cpp += `
    // Medidor SSU (NBR 14522): drena os blocos entregues pelo RX-timeout da UART e
    // publica o bucket (pulsos crus, JSON do A-966) no fechamento de cada intervalo
    // de demanda do medidor. Nao bloqueia: o enquadramento e' em hardware.
    ssu_tick(${ssuPub});
`;
        }

        if (spec.rs485_devices.length > 0) {
            const pubCall = spec.wifi
                ? `modbus_publish_all(mqtt_publish_sub);`
                : (spec.lora_role === 'satellite'
                    ? `modbus_publish_all([](const char* sub, const char* payload){ lora_publish_data(sub, payload); });`
                    : `modbus_publish_all([](const char* sub, const char* payload){ Serial.printf("[MB] %s %s\\n", sub, payload); });`);
            // Agenda por tipo (iot-firmware-agenda.js): o loop chama a cada 1 s e a agenda escolhe quem le.
            const _slotRs = (typeof AgendaLeituraGen !== 'undefined' && AgendaLeituraGen.plano(spec.rs485_devices.filter(d => d.catalog_device), 4000))
                ? `${AgendaLeituraGen.SLOT_MS}UL` : 'METER_CYCLE_MS';
            cpp += `
    // Modbus: sample 1 device por ciclo (round-robin) a cada METER_CYCLE_MS
    if (now - last_sample >= ${_slotRs}) {
        last_sample = now;
        bb_stage(BB_MODBUS_RTU);
        modbus_sample_one();
    }
    // C1 anti-travamento: NENHUMA leitura RS485 boa ha 15 min -> reinicia a UART/driver
    // (1x a cada 15 min). Nao reinicia a TON: inversor desligado a noite e' normal.
    {
        static unsigned long _lastUartReinit = 0;
        if (diag_last_successful_read_ms > 0 && now - diag_last_successful_read_ms > 900000UL
            && now - _lastUartReinit > 900000UL) {
            _lastUartReinit = now;
            Serial.println("[RS485] barramento mudo ha 15 min - reiniciando a UART");
            bb_log("rs485 mudo 15 min: reinicia uart");
            modbus_init();
        }
    }
`;
            // SOE: drenagem da fila de eventos (só se algum device expõe buffer no catálogo).
            // Barato: 1 registrador (EVENTCOUNT) quando não há evento — por isso pode rodar
            // mais rápido que o sample sem pesar no barramento 9600.
            const evtDevs = spec.rs485_devices.filter((d) => d.catalog_device && d.catalog_device.eventos);
            if (evtDevs.length > 0) {
                const evtMs = Math.max(
                    500,
                    Math.min(...evtDevs.map((d) => Number(d.catalog_device.eventos.poll_ms) || 2000)),
                );
                const evtPub = spec.wifi
                    ? `mqtt_publish_sub`
                    : (spec.lora_role === 'satellite'
                        ? `[](const char* sub, const char* payload){ lora_publish_data(sub, payload); }`
                        : `[](const char* sub, const char* payload){ Serial.printf("[EVT] %s %s\\n", sub, payload); }`);
                cpp += `
    // SOE: drena a fila de eventos do rele a cada ${evtMs}ms. O evento ja vem carimbado
    // pelo rele (ms na fonte) — poll rapido de estado NAO substitui isso.
    if (now - last_evt >= ${evtMs}) {
        last_evt = now;
        modbus_events_poll(${evtPub});
    }
`;
            }
            // MESTRE-PUXA: o satellite reativo NAO publica por timer — quem dispara o
            // publish e' o POLL do mestre (via lora_poll_respond). O sample_one acima
            // continua rodando pra acumular as medias que serao enviadas no proximo poll.
            if (satReactive) {
                cpp += `    // (mestre-puxa) sem publish autonomo: a telemetria sai em lora_poll_respond
    // quando o mestre POLLa. O accumulator (sample_one) segue rodando pra ter
    // media fresca pronta na hora do POLL. (void)last_publish;
    (void)last_publish;
`;
            } else {
                cpp += `
    // Publicacao periodica: medias + deltas + last a cada PUBLISH_INTERVAL_MS
    if (now - last_publish >= PUBLISH_INTERVAL_MS) {
        last_publish = now;
        bb_stage(BB_PUBLICACAO);
        ${pubCall}
    }
`;
            }
        }

        // Leitura de devices via TCP (datalogger) — inclui inversores, power_meters, etc.
        // Antes só filtrava 'inversor' — power_meter via datalogger era ignorado.
        const TCP_READABLE_TYPES = ['inversor', 'power_meter', 'medidor_comum', 'rele_protecao', 'encoder'];
        const tcpInvs = (spec.tcp_devices || []).filter(d => TCP_READABLE_TYPES.includes(d.type));
        if (tcpInvs.length > 0) {
            const tcpPubCall = spec.wifi
                ? `inverter_tcp_publish_all(mqtt_publish_sub);`
                : `inverter_tcp_publish_all([](const char* sub, const char* payload){ Serial.printf("[TCP] %s %s\\n", sub, payload); });`;
            const _slotTcp = (typeof AgendaLeituraGen !== 'undefined' && AgendaLeituraGen.plano((spec.tcp_devices || []).filter(d => TCP_READABLE_TYPES.includes(d.type) && d.gateway), 4000))
                ? `${AgendaLeituraGen.SLOT_MS}UL` : 'METER_CYCLE_MS';
            cpp += `
    // Modbus TCP (Datalogger): sample round-robin 1 inversor por ciclo a cada METER_CYCLE_MS,
    // publica medias/last/delta a cada PUBLISH_INTERVAL_MS (igual padrao RS485).
    if (now - last_sample_tcp >= ${_slotTcp}) {
        last_sample_tcp = now;
        bb_stage(BB_MODBUS_TCP);
        inverter_tcp_sample_one();
    }
`;
            // MESTRE-PUXA: idem RS485 — o satellite reativo so' publica TCP quando POLLado.
            if (satReactive) {
                cpp += `    // (mestre-puxa) publish TCP sai em lora_poll_respond no POLL do mestre.
    (void)last_publish_tcp;
`;
            } else {
                cpp += `    if (now - last_publish_tcp >= PUBLISH_INTERVAL_MS) {
        last_publish_tcp = now;
        ${tcpPubCall}
    }
`;
            }

            // SOE via TCP: espelho do timer RS485 — so se algum device TCP direto (MBAP)
            // expoe buffer de eventos no catalogo. Barato: 1 reg (EVENTCOUNT) sem evento.
            const tcpEvtDevs = tcpInvs.filter((d) =>
                d.catalog_device && d.catalog_device.eventos &&
                d.gateway && d.gateway.mode !== 'rtu_tcp');
            if (tcpEvtDevs.length > 0) {
                const tcpEvtMs = Math.max(
                    500,
                    Math.min(...tcpEvtDevs.map((d) => Number(d.catalog_device.eventos.poll_ms) || 2000)),
                );
                const tcpEvtPub = spec.wifi
                    ? `mqtt_publish_sub`
                    : (spec.lora_role === 'satellite'
                        ? `[](const char* sub, const char* payload){ lora_publish_data(sub, payload); }`
                        : `[](const char* sub, const char* payload){ Serial.printf("[EVT] %s %s\\n", sub, payload); }`);
                cpp += `
    // SOE (TCP): drena a fila de eventos do rele a cada ${tcpEvtMs}ms — evento ja vem
    // carimbado pelo rele (ms na fonte).
    if (now - last_evt_tcp >= ${tcpEvtMs}) {
        last_evt_tcp = now;
        inverter_tcp_events_poll(${tcpEvtPub});
    }
`;
            } else {
                cpp += `    (void)last_evt_tcp;\n`;
            }
        }

        cpp += `
    // Serial commands
    if (Serial.available()) {
        String cmd = Serial.readStringUntil('\\n');
${spec.bomba && spec.has_relays ? '        g_cmd_from_serial = true;\n' : ''}        process_command(cmd.c_str());
${spec.bomba && spec.has_relays ? '        g_cmd_from_serial = false;\n' : ''}    }
`;

        if (spec.has_lora && spec.lnx) {
            const lnxPub = spec.wifi ? 'mqtt_publish_sub' : '[](const char* sub, const char* payload){ Serial.printf("[LNX] %s: %s\\n", sub, payload); }';
            cpp += `
    // LoRa — protocolo binario (src/lnx.cpp): quadros por silencio da UART, sessao ${spec.lnx === 'tm' ? 'TM (fila, reenvios, eventos em lnx/evento)' : 'SL'}.
    // ${spec.lnx === 'tm' ? 'Linhas JSON de TONs ainda nao regravadas seguem para o tratamento antigo (convivencia, §16).' : 'A SL binaria nao fala JSON pelo radio.'}
    lnx_loop(${lnxPub}, ${spec.lnx === 'tm' ? '[](const char* linha){ Serial.printf("[LORA] RX: %s\\n", linha); lora_handle_rx(linha); }' : 'nullptr'});
`;
            if (spec.lnx === 'sl' && !(spec.pivo && spec.has_relays) && (spec.rs485_devices || []).length > 0) {
                cpp += `    // Bomba: medias do medidor a cada 15 s para as leituras 16/17 (em vez do POLL JSON).
    { static unsigned long _lnxMed = 0; if (millis() - _lnxMed >= 15000UL) { _lnxMed = millis(); modbus_publish_all(lnx_medidor); } }
`;
            }
            if (spec.lnx === 'tm') {
                cpp += `
    // LoRa tick (JSON antigo): satelites ainda nao regravados.
    lora_loop_tick();
`;
            }
        } else if (spec.has_lora) {
            cpp += `
    // LoRa RX — dispatcher consciente do papel (gateway vs satellite).
    if (lora_available()) {
        String msg = lora_read();
        if (msg.length() > 0) {
            Serial.printf("[LORA] RX: %s\\n", msg.c_str());
            lora_handle_rx(msg.c_str());
        }
    }
`;
            if (spec.lora_role === 'gateway' || spec.lora_role === 'satellite') {
                cpp += `
    // LoRa tick — gateway processa retries do pending queue; satellite emite heartbeat.
    lora_loop_tick();
`;
            }
        }

        cpp += `}
`;
        return cpp;
    }

    // ================================================================
    // PUBLIC — Generate all TON projects
    // ================================================================
    generateAll() {
        const specs = this.analyze();
        return specs.map(spec => this.generateProject(spec));
    }
};
