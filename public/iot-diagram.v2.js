/**
 * IoT NexOn - Diagram Editor (NexOn-style)
 * SVG-based visual topology editor matching NexOn supervisório layout.
 * Grid 40px, orthogonal routing, ports on hover, animated selection.
 */

// ============================================================
// CONSTANTS
// ============================================================
var GRID_SIZE = 40;
var NODE_SIZE = 80;
var PORT_RADIUS = 5;

// Capacidades por tipo de TON — espelha o gerador. A lógica de aresta LoRa
// lê a flag `lora`, não o número da TON (assim novos arranjos funcionam).
//   ton1=(sem lora, sem comando) · ton2=(lora) · ton3=(comando) · ton4=(lora+comando)
// v2 (placa SCH-TON-v1b): mesmas variantes, contagens maiores — diferenças são
// DADOS aqui, não ramificação (IOT-TON-V2-BRIEFING.md §2 opção B).
// NOTA: o gerador V1 (iot-firmware-generator.v2.js) tem uma cópia deste objeto,
// mas este arquivo carrega por último e o global vale — editar SÓ aqui.
// O gerador V1 filtra por lista fechada ton1..ton4 e ignora os *v2; os tipos
// v2 são consumidos exclusivamente pelo FirmwareGeneratorTonV2 (arquivo próprio).
var TON_CAPS = {
    ton1:   { lora: false, comando: false, versao: 1, bi_count: 6, bo_count: 0, pwm_count: 0 },
    ton2:   { lora: true,  comando: false, versao: 1, bi_count: 6, bo_count: 0, pwm_count: 0 },
    ton3:   { lora: false, comando: true,  versao: 1, bi_count: 6, bo_count: 6, pwm_count: 0 },
    ton4:   { lora: true,  comando: true,  versao: 1, bi_count: 6, bo_count: 6, pwm_count: 0 },
    ton1v2: { lora: false, comando: false, versao: 2, bi_count: 8, bo_count: 0, pwm_count: 8 },
    ton2v2: { lora: true,  comando: false, versao: 2, bi_count: 8, bo_count: 0, pwm_count: 8 },
    ton3v2: { lora: false, comando: true,  versao: 2, bi_count: 8, bo_count: 8, pwm_count: 8 },
    ton4v2: { lora: true,  comando: true,  versao: 2, bi_count: 8, bo_count: 8, pwm_count: 8 },
};
function tonCaps(type) { return TON_CAPS[type] || { lora: false, comando: false }; }
function isLoraNode(type) { return tonCaps(type).lora; }
var PORT_RADIUS_HOVER = 7;
var SNAP = GRID_SIZE;
var ROUTE_OFFSET = 30;

var THEMES = {
    dark: {
        bg: '#1A1A1A',
        grid: 'rgba(255,255,255,0.08)',
        gridMajor: 'rgba(255,255,255,0.15)',
        connection: '#FFFFFF',
        connectionHover: '#60A5FA',
        port: '#3B82F6',
        portHover: '#60A5FA',
        nodeStroke: 'rgba(255,255,255,0.2)',
        nodeFill: '#262626',
        nodeText: '#E5E7EB',
        nodeTextSub: '#9CA3AF',
        selection: '#3B82F6',
        accent: '#3B82F6',
    },
    light: {
        bg: '#FFFFFF',
        grid: 'rgba(0,0,0,0.06)',
        gridMajor: 'rgba(0,0,0,0.12)',
        connection: '#374151',
        connectionHover: '#2563EB',
        port: '#3B82F6',
        portHover: '#2563EB',
        nodeStroke: 'rgba(0,0,0,0.15)',
        nodeFill: '#F9FAFB',
        nodeText: '#1F2937',
        nodeTextSub: '#6B7280',
        selection: '#3B82F6',
        accent: '#3B82F6',
    }
};

// ============================================================
// COMPONENT DEFINITIONS
// ============================================================
var COMPONENT_TYPES = {
    // ============================================================
    // CONTROLADORES TON (ESP32-S3-WROOM-1-N8R2)
    // Placa única — modelo define quais periféricos estão ativos
    // Ref: SCH-TON-v1.pdf
    // ============================================================

    // ── Pinagem CONFIRMADA em hardware (firmware v1.3.0) ────────────
    // I2C:       SDA=IO4, SCL=IO5  (MCP23008 x2 + RTC DS3231)
    // SPI-SD:    SPI3_HOST → MOSI=IO35, SCK=IO36, MISO=IO37, CS=IO38
    // SPI-ETH:   SPI2 → MOSI=IO11, SCK=IO12, MISO=IO13, CS=IO10, RST=IO14
    // RS485:     MAX485CSA++ → TX=IO18, RX=IO17, DE/RE=IO8  [X9]
    // LoRa:      UART2 E220-900T30D → TX=IO16, RX=IO15, AUX=IO47, M0/M1=GND (PCB)
    // Opto In:   6x TLP183 → MCP23008(0x26) GP1-GP6  [X12]
    // Relés:     6x ULN2803ADW → MCP23008(0x27) GP1-GP6  [X1-X6]
    // TR Out:    TR1=IO1, TR2=IO2, TR3=IO42, TR4=IO41  [X11] (BC817)
    // PWM:       MOSFET AOD7N65 → IO46  [X8] (definido, não implementado)
    // Analog:    AN1=IO6 (div 8.01x), AN2=IO7 (div 8.01x)
    // RTC:       DS3231 I2C 0x68  [X7]
    // USB-C:     nativo ESP32-S3 (IO19/IO20)

    ton1: {
        label: 'TON1', category: 'controller', color: '#3B82F6',
        icon: 'M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2z',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: true,
        has_lora: false,
        has_relays: false,
        description: 'RS485 + Ethernet + SD + 6 entradas + 4 TR + PWM + 2 AN',
        integrated: {
            mcu: 'ESP32-S3-WROOM-1-N8R2',
            i2c: { sda: 4, scl: 5 },
            rs485: { chip: 'MAX485CSA++', tx: 18, rx: 17, de_re: 8, connector: 'X9' },
            ethernet: { chip: 'W5500', spi: 'SPI2', mosi: 11, sclk: 12, cs: 10, miso: 13, rst: 14 },
            sd_card: { spi: 'SPI3_HOST', mosi: 35, sclk: 36, cs: 38, miso: 37 },
            rtc: { chip: 'DS3231', addr: '0x68', connector: 'X7' },
            opto_inputs: { count: 6, chip: 'TLP183', mux: 'MCP23008@0x26', pins: 'GP1-GP6', connectors: 'X12' },
            transistor_outputs: { count: 4, chip: 'BC817', pins: [1, 2, 42, 41], connector: 'X11' },
            pwm: { count: 1, pin: 46, mosfet: 'AOD7N65', connector: 'X8' },
            analog_inputs: { count: 2, pins: [6, 7], resolution: '12bit', divider: 8.01 },
            usb: { type: 'USB-C', dn: 19, dp: 20 },
        },
        defaults: {
            name: 'TON1',
            ota_hostname: '',
            mqtt_topic_base: '',
            equipamento_id: '',
        },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'ota_hostname', label: 'Hostname OTA', type: 'text', placeholder: 'TON1-XXX' },
            { key: 'mqtt_topic_base', label: 'Tópico Base', type: 'text', placeholder: 'PROPRIETARIO/ESTADO/PLANTA/INSTALACAO' },
            { key: '_topic_preview', label: 'Tópicos Dispositivos', type: 'topic_preview' },
            { key: 'equipamento_id', label: 'Equipamento NexOn (ID)', type: 'text', placeholder: 'CUID 26 chars — necessário para Implantar OTA' },
            { key: 'mqtt_tls', label: 'MQTT com TLS (8883)', type: 'toggle' },   // NEXON-222: so pelo Wi-Fi; Ethernet segue sem TLS. Ausente = desligado
        ]
    },
    ton2: {
        label: 'TON2', category: 'controller', color: '#8B5CF6',
        icon: 'M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2z',
        antennaIcon: 'M9.348 14.651a3.75 3.75 0 010-5.303m5.304 0a3.75 3.75 0 010 5.303m-7.425 2.122a6.75 6.75 0 010-9.546m9.546 0a6.75 6.75 0 010 9.546',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: true,
        has_lora: true,
        has_relays: false,
        description: 'RS485 + Ethernet + SD + LoRa + 6 entradas + 4 TR + PWM + 2 AN',
        integrated: {
            mcu: 'ESP32-S3-WROOM-1-N8R2',
            i2c: { sda: 4, scl: 5 },
            rs485: { chip: 'MAX485CSA++', tx: 18, rx: 17, de_re: 8, connector: 'X9' },
            ethernet: { chip: 'W5500', spi: 'SPI2', mosi: 11, sclk: 12, cs: 10, miso: 13, rst: 14 },
            sd_card: { spi: 'SPI3_HOST', mosi: 35, sclk: 36, cs: 38, miso: 37 },
            rtc: { chip: 'DS3231', addr: '0x68', connector: 'X7' },
            opto_inputs: { count: 6, chip: 'TLP183', mux: 'MCP23008@0x26', pins: 'GP1-GP6', connectors: 'X12' },
            lora: { module: 'E220-900T30D', interface: 'UART2', tx: 16, rx: 15, aux: 47, m0m1: 'GND (fixo PCB, modo transparente)' },
            transistor_outputs: { count: 4, chip: 'BC817', pins: [1, 2, 42, 41], connector: 'X11' },
            pwm: { count: 1, pin: 46, mosfet: 'AOD7N65', connector: 'X8' },
            analog_inputs: { count: 2, pins: [6, 7], resolution: '12bit', divider: 8.01 },
            usb: { type: 'USB-C', dn: 19, dp: 20 },
        },
        defaults: {
            name: 'TON2',
            ota_hostname: '',
            mqtt_topic_base: '',
            equipamento_id: '',
        },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'ota_hostname', label: 'Hostname OTA', type: 'text', placeholder: 'TON2-XXX' },
            { key: 'mqtt_topic_base', label: 'Tópico Base', type: 'text', placeholder: 'PROPRIETARIO/ESTADO/PLANTA/INSTALACAO' },
            { key: '_topic_preview', label: 'Tópicos Dispositivos', type: 'topic_preview' },
            { key: 'equipamento_id', label: 'Equipamento NexOn (ID)', type: 'text', placeholder: 'CUID 26 chars — necessário para Implantar OTA' },
            { key: 'mqtt_tls', label: 'MQTT com TLS (8883)', type: 'toggle' },   // NEXON-222: so pelo Wi-Fi; Ethernet segue sem TLS. Ausente = desligado
            // Protocolo LoRa binario (rev 16, docs/IOT-LORA-PROTOCOLO-BINARIO.md). Ausente = JSON de sempre.
            { key: 'lora_protocolo', label: 'Protocolo LoRa', type: 'select', options: [['', 'JSON (atual)'], ['binario', 'Binário rev 16 (gateway = TM, satélite = SL)']] },
            { key: 'lora_endereco', label: 'Endereço LoRa (1–30, binário)', type: 'text', placeholder: 'ex.: 11 — gravado na TON com "lnx end"' },
            // LoRa modo TX/RX removido: half-duplex bidirecional sempre. Role
            // (gateway/satellite) e' resolvido automaticamente pelo layout
            // (tem internet + peer LoRa = gateway; sem internet + peer = satellite).
        ]
    },
    ton3: {
        label: 'TON3', category: 'controller', color: '#F59E0B',
        icon: 'M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2z',
        relayIcon: 'M13 10V3L4 14h7v7l9-11h-7z',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: true,
        has_lora: false,
        has_relays: true,
        description: 'RS485 + Ethernet + SD + 6 relés + 6 entradas + 4 TR + PWM + 2 AN',
        integrated: {
            mcu: 'ESP32-S3-WROOM-1-N8R2',
            i2c: { sda: 4, scl: 5 },
            rs485: { chip: 'MAX485CSA++', tx: 18, rx: 17, de_re: 8, connector: 'X9' },
            ethernet: { chip: 'W5500', spi: 'SPI2', mosi: 11, sclk: 12, cs: 10, miso: 13, rst: 14 },
            sd_card: { spi: 'SPI3_HOST', mosi: 35, sclk: 36, cs: 38, miso: 37 },
            rtc: { chip: 'DS3231', addr: '0x68', connector: 'X7' },
            opto_inputs: { count: 6, chip: 'TLP183', mux: 'MCP23008@0x26', pins: 'GP1-GP6', connectors: 'X12' },
            relays: { count: 6, driver: 'ULN2803ADW', mux: 'MCP23008@0x27', pins: 'GP1-GP6', voltage: '12V', connectors: 'X1-X6 (NA/NF)' },
            transistor_outputs: { count: 4, chip: 'BC817', pins: [1, 2, 42, 41], connector: 'X11' },
            pwm: { count: 1, pin: 46, mosfet: 'AOD7N65', connector: 'X8' },
            analog_inputs: { count: 2, pins: [6, 7], resolution: '12bit', divider: 8.01 },
            usb: { type: 'USB-C', dn: 19, dp: 20 },
        },
        defaults: {
            name: 'TON3',
            ota_hostname: '',
            mqtt_topic_base: '',
            equipamento_id: '',
        },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'ota_hostname', label: 'Hostname OTA', type: 'text', placeholder: 'TON3-XXX' },
            { key: 'mqtt_topic_base', label: 'Tópico Base', type: 'text', placeholder: 'PROPRIETARIO/ESTADO/PLANTA/INSTALACAO' },
            { key: '_topic_preview', label: 'Tópicos Dispositivos', type: 'topic_preview' },
            { key: 'equipamento_id', label: 'Equipamento NexOn (ID)', type: 'text', placeholder: 'CUID 26 chars — necessário para Implantar OTA' },
            { key: 'mqtt_tls', label: 'MQTT com TLS (8883)', type: 'toggle' },   // NEXON-222: so pelo Wi-Fi; Ethernet segue sem TLS. Ausente = desligado
        ]
    },
    ton4: {
        label: 'TON4', category: 'controller', color: '#EC4899',
        icon: 'M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2z',
        antennaIcon: 'M9.348 14.651a3.75 3.75 0 010-5.303m5.304 0a3.75 3.75 0 010 5.303m-7.425 2.122a6.75 6.75 0 010-9.546m9.546 0a6.75 6.75 0 010 9.546',
        relayIcon: 'M13 10V3L4 14h7v7l9-11h-7z',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: true,
        has_lora: true,
        has_relays: true,
        description: 'Completo: RS485 + Ethernet + SD + LoRa + 6 relés + 6 entradas + 4 TR + PWM + 2 AN',
        integrated: {
            mcu: 'ESP32-S3-WROOM-1-N8R2',
            i2c: { sda: 4, scl: 5 },
            rs485: { chip: 'MAX485CSA++', tx: 18, rx: 17, de_re: 8, connector: 'X9' },
            ethernet: { chip: 'W5500', spi: 'SPI2', mosi: 11, sclk: 12, cs: 10, miso: 13, rst: 14 },
            sd_card: { spi: 'SPI3_HOST', mosi: 35, sclk: 36, cs: 38, miso: 37 },
            rtc: { chip: 'DS3231', addr: '0x68', connector: 'X7' },
            opto_inputs: { count: 6, chip: 'TLP183', mux: 'MCP23008@0x26', pins: 'GP1-GP6', connectors: 'X12' },
            lora: { module: 'E220-900T30D', interface: 'UART2', tx: 16, rx: 15, aux: 47, m0m1: 'GND (fixo PCB, modo transparente)' },
            relays: { count: 6, driver: 'ULN2803ADW', mux: 'MCP23008@0x27', pins: 'GP1-GP6', voltage: '12V', connectors: 'X1-X6 (NA/NF)' },
            transistor_outputs: { count: 4, chip: 'BC817', pins: [1, 2, 42, 41], connector: 'X11' },
            pwm: { count: 1, pin: 46, mosfet: 'AOD7N65', connector: 'X8' },
            analog_inputs: { count: 2, pins: [6, 7], resolution: '12bit', divider: 8.01 },
            usb: { type: 'USB-C', dn: 19, dp: 20 },
        },
        defaults: {
            name: 'TON4',
            ota_hostname: '',
            mqtt_topic_base: '',
            equipamento_id: '',
        },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'ota_hostname', label: 'Hostname OTA', type: 'text', placeholder: 'TON4-XXX' },
            { key: 'mqtt_topic_base', label: 'Tópico Base', type: 'text', placeholder: 'PROPRIETARIO/ESTADO/PLANTA/INSTALACAO' },
            { key: '_topic_preview', label: 'Tópicos Dispositivos', type: 'topic_preview' },
            { key: 'equipamento_id', label: 'Equipamento NexOn (ID)', type: 'text', placeholder: 'CUID 26 chars — necessário para Implantar OTA' },
            { key: 'mqtt_tls', label: 'MQTT com TLS (8883)', type: 'toggle' },   // NEXON-222: so pelo Wi-Fi; Ethernet segue sem TLS. Ausente = desligado
            // Protocolo LoRa binario (rev 16, docs/IOT-LORA-PROTOCOLO-BINARIO.md). Ausente = JSON de sempre.
            { key: 'lora_protocolo', label: 'Protocolo LoRa', type: 'select', options: [['', 'JSON (atual)'], ['binario', 'Binário rev 16 (gateway = TM, satélite = SL)']] },
            { key: 'lora_endereco', label: 'Endereço LoRa (1–30, binário)', type: 'text', placeholder: 'ex.: 11 — gravado na TON com "lnx end"' },
            // LoRa modo TX/RX removido — half-duplex bidirecional sempre.
            // Vide nota acima em ton2.
        ]
    },

    // ============================================================
    // INFRAESTRUTURA DE REDE
    // ============================================================
    wifi_router: {
        label: 'Roteador WiFi', category: 'infra', color: '#10B981',
        icon: 'M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.141 0M1.394 9.393c5.857-5.858 15.355-5.858 21.213 0',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        // Ate 4 redes: a TON tenta a 1a e cai pras seguintes (fallback). As extras
        // sao opcionais e viram lista no firmware (semeia o NVS; /cmd/wifi troca depois).
        defaults: { name: 'Router', ssid: '', password: '', ssid2: '', password2: '', ssid3: '', password3: '', ssid4: '', password4: '' },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'ssid', label: 'SSID', type: 'text' },
            { key: 'password', label: 'Senha WiFi', type: 'text' },
            { key: 'ssid2', label: 'SSID 2 (fallback, opcional)', type: 'text' },
            { key: 'password2', label: 'Senha WiFi 2', type: 'text' },
            { key: 'ssid3', label: 'SSID 3 (opcional)', type: 'text' },
            { key: 'password3', label: 'Senha WiFi 3', type: 'text' },
            { key: 'ssid4', label: 'SSID 4 (opcional)', type: 'text' },
            { key: 'password4', label: 'Senha WiFi 4', type: 'text' },
        ]
    },
    meter_gateway: {
        label: 'Meter Gateway A966', category: 'infra', color: '#6366F1',
        icon: 'M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        // Nao gera firmware: e' o GUIA DE INSTALACAO do A966 (interface web 192.168.4.1).
        // O A966 publica em <Topico>/<ID SSU>/state; o editor monta <base>/A966 + "SSU".
        defaults: { name: 'A966', wifi_ssid: '', wifi_senha: '', ip_modo: 'estatico', ip: '', mascara: '255.255.255.0', gateway: '', mqtt_topic_base: '', ssu_id: 'SSU', client_id: '', note: '' },
        fields: [
            { key: 'name', label: 'TAG', type: 'text' },
            { key: 'wifi_ssid', label: 'Wi-Fi do local — nome (SSID)', type: 'text' },
            { key: 'wifi_senha', label: 'Wi-Fi do local — senha', type: 'text' },
            { key: 'ip_modo', label: 'Endereço IP', type: 'select', options: [['estatico', 'IP fixo (recomendado)'], ['dhcp', 'DHCP (automático)']] },
            { key: 'ip', label: 'IP fixo', type: 'text', placeholder: '192.168.1.104' },
            { key: 'mascara', label: 'Máscara', type: 'text', placeholder: '255.255.255.0' },
            { key: 'gateway', label: 'Gateway', type: 'text', placeholder: '192.168.1.1' },
            { key: 'mqtt_topic_base', label: 'Tópico base da instalação', type: 'text', placeholder: 'PROPRIETARIO/ESTADO/PLANTA/INSTALACAO' },
            { key: 'ssu_id', label: 'ID da SSU (no A966)', type: 'text', placeholder: 'SSU' },
            { key: 'client_id', label: 'ID Cliente MQTT (vazio = automático)', type: 'text' },
            { key: 'note', label: 'Observação', type: 'text' },
        ]
    },

    mqtt_broker: {
        label: 'Broker MQTT', category: 'infra', color: '#F97316',
        // Cloud icon
        icon: 'M2.25 15a4.5 4.5 0 014.5-4.5H6a6 6 0 0111.74-2.17A4.5 4.5 0 0121.75 13.5a4.5 4.5 0 01-4.5 4.5H6.75a4.5 4.5 0 01-4.5-4.5z',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        defaults: { name: 'Broker MQTT', ip: '72.60.158.163', port: 1883 },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'ip', label: 'IP / Host', type: 'text', placeholder: '72.60.158.163' },
            { key: 'port', label: 'Porta', type: 'number' },
        ]
    },

    // Datalogger / Gateway RS485 <-> TCP/Ethernet generico.
    // Modelos: Sungrow WiNet-S, GoodWe Wi-Fi Kit, Huawei SmartLogger, USR-TCP232-304, etc.
    // Aceita qualquer dispositivo Modbus RS485 (inversor, medidor, rele) no lado serial.
    // Tipo mantido como 'inverter_datalogger' por backward-compat com diagramas salvos.
    inverter_datalogger: {
        label: 'Datalogger', category: 'infra', color: '#0EA5E9',
        // Antena/server icon
        icon: 'M5 12H3l9-9 9 9h-2M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7M9 21v-6a2 2 0 012-2h2a2 2 0 012 2v6',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        defaults: {
            name: 'Datalogger',
            modelo: 'winet-s',
            ip: '',
            tcp_port: 502,
            timeout_ms: 2000,
        },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'modelo', label: 'Modelo', type: 'select', options: [
                ['winet-s', 'Sungrow WiNet-S'],
                ['logger1000', 'Sungrow Logger1000'],
                ['goodwe-kit', 'GoodWe Wi-Fi/LAN Kit'],
                ['huawei-smartlogger', 'Huawei SmartLogger 3000'],
                ['generico-tcp', 'Gateway RS485-TCP generico'],
            ]},
            { key: 'ip', label: 'IP na rede', type: 'text', placeholder: '192.168.1.50' },
            { key: 'tcp_port', label: 'Porta TCP', type: 'number', placeholder: '502' },
            { key: 'timeout_ms', label: 'Timeout (ms)', type: 'number', placeholder: '2000' },
        ]
    },

    // Conversor serial->TCP (ex: USR-W610) em modo TRANSPARENTE: os medidores atras
    // dele falam Modbus RTU puro, lidos via RTU-sobre-TCP + CRC16 (nao MBAP/datalogger).
    conversor: {
        label: 'Conversor', category: 'infra', color: '#A855F7',
        // Swap/exchange icon
        icon: 'M8 7h12m0 0l-4-4m4 4l-4 4m4 6H4m0 0l4 4m-4-4l4-4',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        defaults: {
            name: 'Conversor',
            modelo: 'usr-w610',
            ip: '',
            tcp_port: 502,
            timeout_ms: 3000,
        },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'modelo', label: 'Modelo', type: 'select', options: [
                ['usr-w610', 'USR-W610 (WiFi/Eth-RS485)'],
                ['usr-tcp232', 'USR-TCP232 (Eth-RS485)'],
                ['generico-rtu-tcp', 'Conversor RTU-TCP generico'],
            ]},
            { key: 'ip', label: 'IP na rede', type: 'text', placeholder: '192.168.1.111' },
            { key: 'tcp_port', label: 'Porta TCP', type: 'number', placeholder: '502' },
            { key: 'timeout_ms', label: 'Timeout (ms)', type: 'number', placeholder: '3000' },
        ]
    },

    // ============================================================
    // DISPOSITIVOS (equipamentos externos que conectam ao TON)
    // ============================================================
    inversor: {
        label: 'Inversor Solar', category: 'device', color: '#EAB308',
        icon: 'M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        defaults: { name: 'Inversor', catalog_id: '', equipamento_id: '', modbus_address: 1, num_mppts: 1, num_strings: 1 },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'catalog_id', label: 'Modelo', type: 'device_select', device_type: 'inversor_solar' },
            { key: 'equipamento_id', label: 'Equipamento NexON (vincular ativo do unifilar)', type: 'text' },
            { key: 'modbus_address', label: 'Endereco Modbus', type: 'number' },
            { key: 'num_mppts', label: 'Qtd MPPTs', type: 'number', placeholder: '1-12' },
            { key: 'num_strings', label: 'Qtd Strings', type: 'number', placeholder: '1-24' },
        ]
    },
    power_meter: {
        label: 'Power Meter', category: 'device', color: '#22C55E',
        icon: 'M13 10V3L4 14h7v7l9-11h-7z',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        defaults: { name: 'Power Meter', catalog_id: '', equipamento_id: '', modbus_address: 1, current_scale_override: '', voltage_scale_override: '', tc_ratio: '', tp_ratio: '' },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'catalog_id', label: 'Modelo', type: 'device_select', device_type: 'medidor_energia' },
            { key: 'equipamento_id', label: 'Equipamento NexON (vincular ativo do unifilar)', type: 'text' },
            { key: 'modbus_address', label: 'Endereco Modbus', type: 'number' },
            { key: 'current_scale_override', label: 'Override scale corrente (vazio = padrao)', type: 'number', placeholder: 'ex: 100, 1000' },
            { key: 'voltage_scale_override', label: 'Override scale tensao (vazio = padrao)', type: 'number', placeholder: 'ex: 10, 100' },
            { key: 'tc_ratio', label: 'Relacao TC (vazio = ler do medidor)', type: 'number', placeholder: 'ex: 80, 100' },
            { key: 'tp_ratio', label: 'Relacao TP (vazio = 1, sem PT)', type: 'number', placeholder: 'ex: 1' },
        ]
    },
    medidor_comum: {
        label: 'Medidor Concessionária', category: 'device', color: '#14B8A6',
        icon: 'M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        defaults: { name: 'Medidor', catalog_id: '', modbus_address: 1, current_scale_override: '', voltage_scale_override: '', tc_ratio: '', tp_ratio: '' },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'catalog_id', label: 'Modelo', type: 'device_select', device_type: 'medidor_energia' },
            { key: 'modbus_address', label: 'Endereco Modbus', type: 'number' },
            { key: 'current_scale_override', label: 'Override scale corrente (vazio = padrao)', type: 'number', placeholder: 'ex: 100, 1000' },
            { key: 'voltage_scale_override', label: 'Override scale tensao (vazio = padrao)', type: 'number', placeholder: 'ex: 10, 100' },
            { key: 'tc_ratio', label: 'Relacao TC (vazio = ler do medidor)', type: 'number', placeholder: 'ex: 80, 100' },
            { key: 'tp_ratio', label: 'Relacao TP (vazio = 1, sem PT)', type: 'number', placeholder: 'ex: 1' },
        ]
    },
    // Medidor da concessionaria lido DIRETO pela TON v2 pela Saida Serial de Usuario
    // (ABNT NBR 14522, 110 baud) na entrada SU+ (IO48). Substitui o gateway A-966:
    // a TON publica o MESMO JSON do A-966 (phf/phr/qh* em pulsos por bucket de 15 min),
    // entao backend/dashboard/COA nao mudam. Um por TON (so' ha' uma entrada SU+).
    medidor_ssu: {
        label: 'Medidor Concessionária (SSU)', category: 'device', color: '#0D9488',
        icon: 'M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        conn: { role: 'ssu', targets: ['ton'], hint: 'Medidor SSU só se conecta a uma TON v2 (entrada SU+)' },
        defaults: { name: 'Medidor SSU', catalog_id: '', modbus_address: 1, relacao_tc: 1, relacao_tp: 1, ke: '', formato_esperado: 'auto', tem_geracao: true, intervalo_reativo_min: 60, equipamento_id: '', disjuntor_equipamento_id: '' },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'catalog_id', label: 'Modelo', type: 'device_select', device_type: 'gateway_medidor' },
            // Ke = 0,3 Wh/pulso (constante do medidor no secundário, validada em bancada 14/10)
            // × relação do TC × relação do TP. A TON publica o Ke no bloco; o backend usa.
            { key: 'relacao_tc', label: 'Relação do TC (ex.: 80/5 → 16; medição direta → 1)', type: 'number', placeholder: '1' },
            { key: 'relacao_tp', label: 'Relação do TP (sem TP → 1)', type: 'number', placeholder: '1' },
            { key: 'ke', label: 'Ke manual em kWh/pulso (opcional — vazio = 0,0003 × TC × TP)', type: 'number', placeholder: 'calculado' },
            { key: 'formato_esperado', label: 'Formato da SSU (só validação; a TON autodetecta)', type: 'select', options: [
                ['auto', 'Autodetectar'],
                ['estendido', 'Estendido (9 octetos, 4 quadrantes)'],
                ['normal', 'Normal (8 octetos, sem quadrante)'],
            ] },
            { key: 'tem_geracao', label: 'Instalação com geração (exige bloco estendido)', type: 'toggle' },
            { key: 'intervalo_reativo_min', label: 'Intervalo reativo do medidor (min)', type: 'number', placeholder: '60' },
        ]
    },
    rele_protecao: {
        label: 'Rele Protecao', category: 'device', color: '#EF4444',
        icon: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        defaults: { name: 'Rele', catalog_id: '', modbus_address: 1, ip: '', tcp_port: '' },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'catalog_id', label: 'Modelo', type: 'device_select', device_type: 'rele_protecao' },
            { key: 'modbus_address', label: 'Endereco Modbus', type: 'number' },
            // Rele com Modbus TCP nativo (ex: Siemens 7SR5111) conectado DIRETO na TON
            // (sem no Conversor/Datalogger): o IP e' do proprio rele. Vazio = conexao RS485.
            { key: 'ip', label: 'IP (Modbus TCP direto)', type: 'text', placeholder: 'ex: 192.168.1.100 — vazio se RS485' },
            { key: 'tcp_port', label: 'Porta TCP (vazio = 502)', type: 'number', placeholder: '502' },
        ]
    },

    // Encoder absoluto de posicao (ex.: Hohner Serie 67): Modbus RTU no RS485 da TON.
    // Le a contagem bruta (catalogo); o NexON converte em angulo do pivo (resolucao,
    // sentido e zero ficam na Configuracao do pivo).
    encoder: {
        label: 'Encoder', category: 'irrigacao', color: '#0EA5E9',
        icon: 'M12 3a9 9 0 100 18 9 9 0 000-18zm0 3v6l4 2',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        defaults: { name: 'Encoder', catalog_id: '', modbus_address: 1, serial_baud: '9600', serial_stop_bits: '1' },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'catalog_id', label: 'Modelo', type: 'device_select', device_type: 'encoder_posicao' },
            { key: 'modbus_address', label: 'Endereco Modbus (1 a 7, jumper no conector)', type: 'number' },
            // Serial do codigo de compra (NEXON-103). Vale para o RS485 inteiro desta TON.
            { key: 'serial_baud', label: 'Velocidade (baud)', type: 'select', options: [['9600', '9600'], ['19200', '19200']] },
            { key: 'serial_stop_bits', label: 'Stop bits (8 bits, sem paridade)', type: 'select', options: [['1', '1 stop bit'], ['2', '2 stop bits']] },
        ]
    },

    // ============================================================
    // IRRIGACAO — Pivo central (acionado pela TON via reles/entradas)
    // ============================================================
    pivo: {
        label: 'Pivô', category: 'irrigacao', color: '#06B6D4',
        // Icone de rotacao (o pivo gira em torno do centro)
        icon: 'M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        defaults: {
            name: 'Pivô',
            equipamento_id: '',
            bi_pressostato: 1, bi_emergencia: 0, bi_desalinhamento: 0, bi_fim_curso: 0,
            bo_movimento: 1, bo_sentido_dir: 0, bo_sentido_esq: 0, bo_canhao: 0,
            tempo_pressao_s: 120,
        },
        fields: [
            { key: 'name', label: 'Nome', type: 'text' },
            { key: 'equipamento_id', label: 'Equipamento NexON (automação/configs)', type: 'text' },
            { key: 'bi_pressostato', label: 'BI Pressostato — água chegou', type: 'number', placeholder: '1-6' },
            { key: 'bi_emergencia', label: 'BI Emergência (0 = não usa)', type: 'number' },
            { key: 'bi_desalinhamento', label: 'BI Desalinhamento (0 = não usa)', type: 'number' },
            { key: 'bi_fim_curso', label: 'BI Fim de curso (0 = não usa)', type: 'number' },
            { key: 'bo_movimento', label: 'BO Movimento / Start', type: 'number', placeholder: '1-6' },
            { key: 'bo_sentido_dir', label: 'BO Sentido Direita (0 = sem)', type: 'number' },
            { key: 'bo_sentido_esq', label: 'BO Sentido Esquerda (0 = sem)', type: 'number' },
            { key: 'bo_canhao', label: 'BO Canhão / end-gun (0 = sem)', type: 'number' },
            { key: 'tempo_pressao_s', label: 'Tempo p/ pressão (s)', type: 'number', placeholder: '120' },
        ]
    },
    // ============================================================
    // BOMBA DE COMBUSTIVEL — abastecimento por RFID (a TON e o cerebro:
    // le cartao/estop pelas BI, nivel pela AI, aciona contator pelas BO).
    // As BO/BI sao configuradas NA TON (modal da TON -> Configurar BOs/BIs),
    // mapeando cada rele/entrada aos PONTOS da bomba (Ligar/Desligar/Solenoide,
    // Cartao/Emergencia) — igual a qualquer equipamento. A bomba NAO guarda
    // numeros de BO/BI: no gerar-firmware o front le ton_bo/ton_bi e injeta.
    // O nivel (AI) fica aqui pq nao existe ton_ai (so ton_bo/ton_bi na TON).
    // Precisa de uma TON com BO (reles): TON3/TON4.
    // ============================================================
    bomba: {
        // POSTO DE COMBUSTIVEL — a TON e' o cerebro (lib bomba_posto). BO/BI/AI sao mapeados
        // NA TON (sheet da TON -> Comando/Status/Medicoes -> ton_bo/ton_bi/ton_ai), por PAPEL
        // pelo nome do ponto: BO Liga/Permissao/Solenoide/Sinaleiro; BI Contator/Auto-Manual/
        // Emergencia/Bico/Boia minimo/Boia alta; AI Nivel. Aqui ficam so' os parametros.
        // Requer TON3/TON4 (ou v2) — precisa de reles. Doc: "Como funciona" + "Teste em bancada".
        label: 'Bomba de Combustível', category: 'irrigacao', color: '#F59E0B',
        icon: 'M9 3v18M15 3v18M4 7h5m-5 5h5m6-5h4a1 1 0 011 1v4m-5 4v-8',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        defaults: {
            name: 'Bomba de Combustível',
            equipamento_id: '',
            exigir_matricula: true, matricula_livre: false, leitor_rfid: 'simulado', wiegand_antirep_s: 2, k_fator: 450,
            pulso_ms: 500, espera_bi1_ms: 1000, janela_mat_s: 60, auth_timeout_s: 3,
            fluxo_parado_s: 30, timeout_s: 600, nivel_min_pct: 10, telemetria_s: 30,
            uid_teste: 'PC-07', mat_teste: '1234',
        },
        fields: [
            { key: 'name', label: 'Nome', type: 'text', wide: true, section: 'Identificação' },
            { key: 'equipamento_id', label: 'Equipamento NexON (RFID / relatório)', type: 'text', wide: true },
            { key: 'exigir_matricula', label: 'Exigir matrícula do operador (tag + matrícula)', type: 'select', section: 'Identificação',
              options: [['true', 'Sim — tag da máquina + matrícula (IHM)'], ['false', 'Não — só a tag']] },
            { key: 'matricula_livre', label: 'Matrícula livre (NÃO conferir na lista — só registrar)', type: 'select',
              options: [['false', 'Não — conferir na lista; lista vazia NEGA (padrão, fail-closed)'], ['true', 'Sim — qualquer matrícula digitada é aceita']] },
            { key: 'leitor_rfid', label: 'Leitor RFID', type: 'select', section: 'Leitor & fluxômetro', wide: true,
              options: [['simulado', 'Simulado — comandos card/mat (bancada)'], ['wiegand_ai', 'Wiegand nas AI1/AI2 (D0 verde → AI1, D1 branco → AI2)']] },
            { key: 'wiegand_antirep_s', label: 'Wiegand: ignorar a mesma tag por (s)', type: 'number', placeholder: '2', section: 'Leitor & fluxômetro' },
            { key: 'k_fator', label: 'K-fator do fluxômetro (pulsos/L)', type: 'number', placeholder: '450', section: 'Leitor & fluxômetro' },
            { key: 'pulso_ms', label: 'Pulso do BO1 "liga" (ms)', type: 'number', placeholder: '500', section: 'Contator' },
            { key: 'espera_bi1_ms', label: 'Espera pelo contato auxiliar (BI1) na partida/desligamento (ms)', type: 'number', placeholder: '1000' },
            { key: 'janela_mat_s', label: 'Janela entre tag e matrícula (s)', type: 'number', placeholder: '60', section: 'Operação' },
            { key: 'auth_timeout_s', label: 'Espera pela resposta do NexON antes de validar offline (s)', type: 'number', placeholder: '3' },
            { key: 'fluxo_parado_s', label: 'Fluxo parado para encerrar (s) — bancada 10 / campo 30', type: 'number', placeholder: '30' },
            { key: 'timeout_s', label: 'Tempo máximo de abastecimento (s) — bancada 30 / campo 600', type: 'number', placeholder: '600' },
            { key: 'nivel_min_pct', label: 'Nível mínimo no AI para liberar (%)', type: 'number', placeholder: '10' },
            { key: 'telemetria_s', label: 'Telemetria <base>/bomba a cada (s)', type: 'number', placeholder: '30' },
            { key: 'uid_teste', label: 'UID de teste (comando "card" sem argumento)', type: 'text', placeholder: 'PC-07', section: 'Bancada' },
            { key: 'mat_teste', label: 'Matrícula de teste (comando "mat" sem argumento)', type: 'text', placeholder: '1234' },
        ]
    },
    // ============================================================
    // CARREGADOR ELÉTRICO (EV) — recarga por morador em condomínio.
    // A TON habilita a recarga (BO), lê "conectado" (BI); o kWh vem de um medidor
    // Modbus (fonte 'ton') OU do próprio carregador publicando no broker (fonte
    // 'carregador'). Ao desconectar, corta e encerra a sessão. Sessões, liberação
    // pelo porteiro, ociosidade e export vivem no NexON (modal + backend). BO/BI
    // são configurados NA TON (Configurar BOs/BIs). Precisa TON3/TON4.
    // ============================================================
    carregador: {
        label: 'Carregador Elétrico', category: 'carregador', color: '#10B981',
        icon: 'M7 3h6l1 4h2a1 1 0 011 1v9a2 2 0 01-2 2H8a2 2 0 01-2-2V4a1 1 0 011-1zm4 6l-2 4h3l-2 4',
        ports: ['top', 'bottom', 'left', 'right'],
        generates_firmware: false,
        defaults: {
            name: 'Carregador Elétrico',
            equipamento_id: '',
            fonte_kwh: 'ton', topico_energia: '',
            tarifa_kwh: 0.85, potencia_kw: 7.4,
            modo_leitor: 'desativado', uid_teste: 'AABBCCDD',
        },
        // Config (fonte kWh, tarifa, potência, tópico) vive nas props do IoT e é
        // espelhada em carregador_config no save. O modal do unifilar é operacional
        // (liberar / sessões / pedir vaga / export), sem aba de config.
        fields: [
            { key: 'name', label: 'Nome', type: 'text', wide: true, section: 'Identificação' },
            { key: 'equipamento_id', label: 'Equipamento NexON (sessões / relatório)', type: 'text', wide: true },
            { key: 'fonte_kwh', label: 'Fonte do kWh', type: 'select', section: 'Energia',
              options: [['ton', 'Medidor Modbus (lido pela TON)'], ['carregador', 'Carregador publica no broker']] },
            { key: 'topico_energia', label: 'Tópico do kWh acumulado (medidor ou carregador)', type: 'text', wide: true, placeholder: 'PROP/EST/PLANTA/INST/Medidor_1/data' },
            { key: 'tarifa_kwh', label: 'Tarifa (R$/kWh) — rateio', type: 'number', placeholder: '0.85' },
            { key: 'potencia_kw', label: 'Potência da vaga (kW)', type: 'number', placeholder: '7.4' },
            { key: 'modo_leitor', label: 'Leitor de tag (modo automático)', type: 'select', section: 'Leitor (tag) / bancada',
              options: [['desativado', 'Desativado (só porteiro)'], ['rs485', 'RS485 (Modbus)'], ['wiegand', 'Wiegand']] },
            { key: 'uid_teste', label: 'UID da tag de teste (Comando)', type: 'text', placeholder: 'AABBCCDD' },
        ]
    },
};

// ============================================================
// CONTROLADORES TON-V2 (placa SCH-TON-v1b, 2026-07)
// Mesmo conceito de variantes; o que muda é dado (TON_CAPS) e pinout.
// Fábrica única p/ o pinout v1b não divergir entre as 4 entradas.
// Consumidos SÓ pelo FirmwareGeneratorTonV2 — o gerador V1 filtra por
// lista fechada ton1..ton4 e ignora estes tipos.
// Diferenças v1b → v1a: 8 opto GP0-GP7 · 8 relés GP0-GP7 (bobina 5V) ·
// PCA9685@0x42 com 8 PWM AO3400 (X88) · AN divisor 7,67x · 2 entradas
// 4-20mA (IO40/39 — ⚠️ sem ADC no S3, pendência de hardware) · SU+ IO48 ·
// LoRa M0/M1 em GND (módulo pré-configurado) · RTC 2 fios IO3/IO9.
// ============================================================
(function () {
    function tonV2Integrated(hasLora, hasRelays) {
        var integ = {
            mcu: 'ESP32-S3-WROOM-1-N8R2',
            i2c: { sda: 4, scl: 5 },
            rs485: { chip: 'MAX485CSA++', tx: 18, rx: 17, de_re: 8, connector: 'bornes A/B (RS485-1/RS485-2)' },
            ethernet: { chip: 'W5500', spi: 'SPI2', mosi: 11, sclk: 12, cs: 10, miso: 13, rst: 14 },
            sd_card: { spi: 'SPI3_HOST', mosi: 35, sclk: 36, cs: 38, miso: 37 },
            rtc: { chip: '2 fios (part number a confirmar)', ck: 3, dt: 9 },
            opto_inputs: { count: 8, chip: 'TLP183', mux: 'MCP23008@0x26', pins: 'GP0-GP7', connectors: 'X12-1..8' },
            transistor_outputs: { count: 4, chip: 'BC817', pins: [1, 2, 42, 41], connector: 'X11' },
            pwm: { count: 8, controller: 'PCA9685@0x42', mosfet: 'AO3400 (open-drain)', connector: 'X88-1..8' },
            analog_inputs: { count: 2, pins: [6, 7], resolution: '12bit', divider: 7.67 },
            current_loop_inputs: { count: 2, pins: [40, 39], shunt: '165R + polyfuse', connector: 'X77', note: '4-20mA; IO39/40 sem ADC no S3 — validar em bancada' },
            supervision_input: { pin: 48, connector: 'X14', note: 'contato seco, pull-up 3V3 + TVS' },
            usb: { type: 'USB-C', dn: 19, dp: 20 },
        };
        if (hasLora) integ.lora = { module: 'E220-900T30D', interface: 'UART2', tx: 16, rx: 15, aux: 47, m0m1: 'GND (fixo — módulo pré-configurado, sem lora config/pair)' };
        if (hasRelays) integ.relays = { count: 8, driver: 'ULN2803ADW', mux: 'MCP23008@0x27', pins: 'GP0-GP7', relay: 'MKB-1M-05 (bobina 5V)', connectors: 'X1-X8 (NA/NF)' };
        return integ;
    }
    function tonV2Type(num, color, hasLora, hasRelays, descr) {
        var name = 'TON' + num + 'v2';
        var def = {
            label: 'TON' + num + ' v2', category: 'controller', color: color,
            icon: COMPONENT_TYPES.ton1.icon,
            ports: ['top', 'bottom', 'left', 'right'],
            generates_firmware: true,
            has_lora: hasLora,
            has_relays: hasRelays,
            description: descr,
            integrated: tonV2Integrated(hasLora, hasRelays),
            defaults: { name: name, ota_hostname: '', mqtt_topic_base: '', equipamento_id: '' },
            fields: [
                { key: 'name', label: 'Nome', type: 'text' },
                { key: 'ota_hostname', label: 'Hostname OTA', type: 'text', placeholder: name + '-XXX' },
                { key: 'mqtt_topic_base', label: 'Tópico Base', type: 'text', placeholder: 'PROPRIETARIO/ESTADO/PLANTA/INSTALACAO' },
                { key: '_topic_preview', label: 'Tópicos Dispositivos', type: 'topic_preview' },
                { key: 'equipamento_id', label: 'Equipamento NexOn (ID)', type: 'text', placeholder: 'CUID 26 chars — necessário para Implantar OTA' },
                { key: 'mqtt_tls', label: 'MQTT com TLS (8883)', type: 'toggle' },   // NEXON-222: so pelo Wi-Fi; Ethernet segue sem TLS. Ausente = desligado
                // Falta de energia da rede (NEXON-146): DIN ligada ao relé de falta de fase. Um ponto de BI
                // da TON com nome de rede/energia ("Configurar BIs") tem prioridade sobre estes campos.
                { key: 'energia_bi', label: 'Aviso de falta de energia (entrada)', type: 'select', options: [['', 'Desligado'], ['1', 'DIN1'], ['2', 'DIN2'], ['3', 'DIN3'], ['4', 'DIN4'], ['5', 'DIN5'], ['6', 'DIN6'], ['7', 'DIN7'], ['8', 'DIN8']] },
                { key: 'energia_logica', label: 'Contato do relé de rede', type: 'select', options: [['na', 'Fechado = rede presente (NA)'], ['nf', 'Aberto = rede presente (NF)']] },
            ],
        };
        if (hasLora) def.antennaIcon = COMPONENT_TYPES.ton2.antennaIcon;
        if (hasLora) {
            // Protocolo LoRa binario (rev 16): logo depois do TLS. Ausente = JSON de sempre.
            var iTls = def.fields.findIndex(function (f) { return f.key === 'mqtt_tls'; });
            def.fields.splice(iTls + 1, 0,
                { key: 'lora_protocolo', label: 'Protocolo LoRa', type: 'select', options: [['', 'JSON (atual)'], ['binario', 'Binário rev 16 (gateway = TM, satélite = SL)']] },
                { key: 'lora_endereco', label: 'Endereço LoRa (1–30, binário)', type: 'text', placeholder: 'ex.: 11 — gravado na TON com "lnx end"' });
        }
        if (hasRelays) def.relayIcon = COMPONENT_TYPES.ton3.relayIcon;
        return def;
    }
    COMPONENT_TYPES.ton1v2 = tonV2Type(1, '#0891B2', false, false, 'v2: RS485 + Ethernet + SD + 8 entradas + 4 TR + 8 PWM + 2 AN + 2×4-20mA');
    COMPONENT_TYPES.ton2v2 = tonV2Type(2, '#7C3AED', true, false, 'v2: RS485 + Ethernet + SD + LoRa + 8 entradas + 4 TR + 8 PWM + 2 AN + 2×4-20mA');
    COMPONENT_TYPES.ton3v2 = tonV2Type(3, '#D97706', false, true, 'v2: RS485 + Ethernet + SD + 8 relés + 8 entradas + 4 TR + 8 PWM + 2 AN + 2×4-20mA');
    COMPONENT_TYPES.ton4v2 = tonV2Type(4, '#DB2777', true, true, 'v2 completo: RS485 + Ethernet + SD + LoRa + 8 relés + 8 entradas + 4 TR + 8 PWM + 2 AN + 2×4-20mA');
})();

var CATEGORIES = [
    { id: 'controller', label: 'Controladores TON', types: ['ton1', 'ton2', 'ton3', 'ton4', 'ton1v2', 'ton2v2', 'ton3v2', 'ton4v2'] },
    { id: 'infra', label: 'Infraestrutura', types: ['wifi_router', 'mqtt_broker', 'meter_gateway', 'inverter_datalogger', 'conversor'] },
    { id: 'device', label: 'Dispositivos', types: ['inversor', 'power_meter', 'medidor_comum', 'rele_protecao'] },
    { id: 'irrigacao', label: 'Irrigação / Bomba', types: ['pivo', 'encoder', 'bomba'] },
    { id: 'carregador', label: 'Carregador Elétrico', types: ['carregador'] },
];

// Fase 2 (unificacao de catalogo): se o backend serviu a paleta em
// window.__IOT_PALETTE__ (GET /iot-catalog/palette, injetado pelo iot-diagram.tsx),
// ela vira a FONTE; os objetos embutidos acima ficam so' de fallback (busca falhou).
if (typeof window !== 'undefined' && window.__IOT_PALETTE__) {
    try {
        var _P = window.__IOT_PALETTE__;
        if (_P.component_types && Object.keys(_P.component_types).length) {
            // Medidor SSU (TON v2 lê a concessionária pela SU+) ainda não tem linha na paleta do
            // banco: mantém a definição embutida em vez de sumir (TON v2 não ligava no medidor).
            var _ssu = COMPONENT_TYPES.medidor_ssu;
            COMPONENT_TYPES = _P.component_types;
            if (_ssu && !COMPONENT_TYPES.medidor_ssu) COMPONENT_TYPES.medidor_ssu = _ssu;
        }
        if (_P.ton_caps && Object.keys(_P.ton_caps).length) TON_CAPS = _P.ton_caps;
        if (_P.categories && _P.categories.length) CATEGORIES = _P.categories;
        console.log('[IoT] Paleta do DB aplicada (' + Object.keys(COMPONENT_TYPES).length + ' tipos)');
    } catch (e) { console.warn('[IoT] Falha ao aplicar paleta do DB; usando embutida.', e); }
}

var CONNECTION_STYLES = {
    rs485: { stroke: '', dasharray: '', width: 4, label: 'RS485' },
    tcp:   { stroke: '', dasharray: '', width: 4, label: 'TCP' },
    lora_radio: { stroke: '', dasharray: '8,4', width: 4, label: 'LoRa' },
    wifi:  { stroke: '', dasharray: '4,6', width: 3, label: 'WiFi' },
    ethernet: { stroke: '', dasharray: '', width: 4, label: 'RJ45' },
    // Saida Serial de Usuario do medidor da concessionaria (ABNT NBR 14522) -> entrada SU+ da TON v2
    ssu:   { stroke: '', dasharray: '2,5', width: 3, label: 'SSU' },
};

// ============================================================
// SVG NAMESPACE HELPER
// ============================================================
var SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    return el;
}

// ============================================================
// DIAGRAM ENGINE
// ============================================================
var DiagramEditor = class {
    constructor(containerId) {
        this.container = document.getElementById(containerId);
        this.components = [];
        this.connections = [];
        this.selectedId = null;
        this.connectingFrom = null;
        this.dragging = null;
        this.pan = { x: 0, y: 0 };
        this.zoom = 1;
        this.nextId = 1;
        this.onSelect = null;
        this.onChange = null;
        this.onZoomChange = null;
        this.onDblClick = null;
        this.onValidationError = null;
        this.onConnectionMenu = null;
        this.editMode = false;
        this.toolMode = 'move'; // 'move' or 'select'
        this.selectedIds = new Set();
        this._marquee = null; // {startX, startY} in diagram coords
        this._hoveredNode = null;
        this._undoStack = [];
        this._redoStack = [];
        this._maxHistory = 50;
        this._clipboard = null; // { components: [...], connections: [...] }

        this._theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
        this._themeObserver = new MutationObserver(() => {
            this._theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
            this._applyTheme();
            this._renderAll();
        });
        this._themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

        this._build();
        this._bindEvents();
    }

    get T() { return THEMES[this._theme]; }

    // ---- Build SVG ----
    _build() {
        this.container.innerHTML = '';
        this.container.style.position = 'relative';
        this.container.style.overflow = 'hidden';
        this.container.style.userSelect = 'none';

        this.svg = svgEl('svg', { width: '100%', height: '100%' });
        this.svg.style.position = 'absolute';
        this.svg.style.inset = '0';
        this.svg.style.cursor = 'grab';
        this.svg.style.background = this.T.bg;

        // Defs
        const defs = svgEl('defs');

        // Grid pattern (40px) - LINE-based like NexOn
        const pat = svgEl('pattern', {
            id: 'nexon-grid', width: GRID_SIZE, height: GRID_SIZE,
            patternUnits: 'userSpaceOnUse'
        });
        const gridLineV = svgEl('line', {
            x1: GRID_SIZE, y1: '0', x2: GRID_SIZE, y2: GRID_SIZE,
            stroke: this.T.grid, 'stroke-width': '0.5'
        });
        const gridLineH = svgEl('line', {
            x1: '0', y1: GRID_SIZE, x2: GRID_SIZE, y2: GRID_SIZE,
            stroke: this.T.grid, 'stroke-width': '0.5'
        });
        pat.appendChild(gridLineV);
        pat.appendChild(gridLineH);
        this._gridLineV = gridLineV;
        this._gridLineH = gridLineH;
        defs.appendChild(pat);
        this._gridPattern = pat;

        // Selection dash animation
        const style = document.createElementNS(SVG_NS, 'style');
        style.textContent = `
            @keyframes nexon-dash { to { stroke-dashoffset: -16; } }
            .nexon-selected { animation: nexon-dash 0.6s linear infinite; }
        `;
        defs.appendChild(style);

        this.svg.appendChild(defs);

        // Main group
        this.mainGroup = svgEl('g');

        // Grid background
        this.gridRect = svgEl('rect', {
            x: '-10000', y: '-10000', width: '20000', height: '20000',
            fill: 'url(#nexon-grid)'
        });
        this.mainGroup.appendChild(this.gridRect);

        // Connections layer
        this.connectionsGroup = svgEl('g');
        this.mainGroup.appendChild(this.connectionsGroup);

        // Components layer
        this.componentsGroup = svgEl('g');
        this.mainGroup.appendChild(this.componentsGroup);

        // Labels layer (above connections and components so names are never hidden)
        this.labelsGroup = svgEl('g');
        this.mainGroup.appendChild(this.labelsGroup);

        // Temp connection line
        this.tempLine = svgEl('path', {
            stroke: '#666', 'stroke-width': '2', 'stroke-dasharray': '6,4',
            fill: 'none', display: 'none'
        });
        this.mainGroup.appendChild(this.tempLine);
        this._tempTarget = { x: 0, y: 0 };

        // Selection marquee rect
        this.marqueeRect = svgEl('rect', {
            fill: 'rgba(59,130,246,0.15)', stroke: '#3B82F6',
            'stroke-width': '1', 'stroke-dasharray': '4,3',
            display: 'none', rx: '2'
        });
        this.mainGroup.appendChild(this.marqueeRect);

        this.svg.appendChild(this.mainGroup);
        this.container.appendChild(this.svg);
        this._updateTransform();

    }

    _applyTheme() {
        this.svg.style.background = this.T.bg;
        this._gridLineV.setAttribute('stroke', this.T.grid);
        this._gridLineH.setAttribute('stroke', this.T.grid);
    }

    // ---- Events ----
    _bindEvents() {
        let isPanning = false;
        let panStart = { x: 0, y: 0 };
        let wasDragged = false;

        this.svg.addEventListener('mousedown', (e) => {
            if (e.target === this.svg || e.target === this.gridRect) {
                if (this.connectingFrom) {
                    this.connectingFrom = null;
                    this.tempLine.setAttribute('display', 'none');
                    this.svg.style.cursor = this.toolMode === 'select' ? 'default' : 'grab';
                } else if (this.toolMode === 'select' && this.editMode) {
                    // Start marquee selection
                    const rect = this.svg.getBoundingClientRect();
                    const dx = (e.clientX - rect.left - this.pan.x) / this.zoom;
                    const dy = (e.clientY - rect.top - this.pan.y) / this.zoom;
                    this._marquee = { startX: dx, startY: dy, currentX: dx, currentY: dy };
                    this.marqueeRect.setAttribute('display', '');
                    this._updateMarqueeRect();
                    if (!e.shiftKey) {
                        this.selectedIds.clear();
                        this.selectedId = null;
                    }
                    this._renderAll();
                } else {
                    isPanning = true;
                    wasDragged = false;
                    panStart = { x: e.clientX - this.pan.x, y: e.clientY - this.pan.y };
                    this.svg.style.cursor = 'grabbing';
                    this._deselect();
                }
            }
        });

        window.addEventListener('mousemove', (e) => {
            if (this._marquee) {
                const rect = this.svg.getBoundingClientRect();
                this._marquee.currentX = (e.clientX - rect.left - this.pan.x) / this.zoom;
                this._marquee.currentY = (e.clientY - rect.top - this.pan.y) / this.zoom;
                this._updateMarqueeRect();
            } else if (isPanning) {
                this.pan.x = e.clientX - panStart.x;
                this.pan.y = e.clientY - panStart.y;
                this._updateTransform();
                wasDragged = true;
            } else if (this.dragging) {
                const rect = this.svg.getBoundingClientRect();
                const x = (e.clientX - rect.left - this.pan.x) / this.zoom - this.dragging.offsetX;
                const y = (e.clientY - rect.top - this.pan.y) / this.zoom - this.dragging.offsetY;
                const snapped = this._snap(x, y);
                // Move all selected components if dragging one of the selected
                if (this.selectedIds.size > 1 && this.selectedIds.has(this.dragging.componentId)) {
                    const comp = this.components.find(c => c.id === this.dragging.componentId);
                    if (comp) {
                        const deltaX = snapped.x - comp.x;
                        const deltaY = snapped.y - comp.y;
                        if (deltaX !== 0 || deltaY !== 0) {
                            this.selectedIds.forEach(id => {
                                const c = this.components.find(c => c.id === id);
                                if (c) { c.x += deltaX; c.y += deltaY; this._renderComponent(c); }
                            });
                            this._renderConnections();
                        }
                    }
                } else {
                    const comp = this.components.find(c => c.id === this.dragging.componentId);
                    if (comp) {
                        comp.x = snapped.x;
                        comp.y = snapped.y;
                        this._renderComponent(comp);
                        this._renderConnections();
                    }
                }
                wasDragged = true;
            } else if (this.connectingFrom) {
                const rect = this.svg.getBoundingClientRect();
                this._tempTarget.x = (e.clientX - rect.left - this.pan.x) / this.zoom;
                this._tempTarget.y = (e.clientY - rect.top - this.pan.y) / this.zoom;
                const fromComp = this.components.find(c => c.id === this.connectingFrom.componentId);
                if (fromComp) {
                    const fromPos = this._getPortPos(fromComp, this.connectingFrom.port);
                    this.tempLine.setAttribute('d',
                        `M${fromPos.x},${fromPos.y} L${this._tempTarget.x},${this._tempTarget.y}`);
                }
            }
        });

        window.addEventListener('mouseup', () => {
            if (this._marquee) {
                // Finalize marquee selection
                this._selectInMarquee();
                this._marquee = null;
                this.marqueeRect.setAttribute('display', 'none');
                this._renderAll();
            }
            if (isPanning) {
                isPanning = false;
                this.svg.style.cursor = this.toolMode === 'select' ? 'default' :
                    (this.connectingFrom ? 'crosshair' : 'grab');
            }
            if (this.dragging) {
                this.dragging = null;
                if (this.onChange) this.onChange();
            }
        });

        // Zoom (scroll wheel)
        this.svg.addEventListener('wheel', (e) => {
            e.preventDefault();
            const delta = e.deltaY > 0 ? 0.92 : 1.08;
            const newZoom = Math.min(3, Math.max(0.2, this.zoom * delta));
            const rect = this.svg.getBoundingClientRect();
            const mx = e.clientX - rect.left;
            const my = e.clientY - rect.top;
            this.pan.x = mx - (mx - this.pan.x) * (newZoom / this.zoom);
            this.pan.y = my - (my - this.pan.y) * (newZoom / this.zoom);
            this.zoom = newZoom;
            this._updateTransform();
            this._updateGridVisibility();
            if (this.onZoomChange) this.onZoomChange(this.zoom);
        });

        // ---- Touch (mobile): 1 dedo = pan, 2 dedos = pinch-zoom ----
        // touch-action:none impede o browser de roubar os gestos (scroll/zoom da pagina).
        this.svg.style.touchAction = 'none';
        let touchMode = null; // 'pan' | 'pinch'
        let touchPanStart = { x: 0, y: 0 };
        let pinchStartDist = 1;
        let pinchStartZoom = 1;
        let pinchCenter = { x: 0, y: 0 };
        const _touchDist = (a, b) => Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);

        this.svg.addEventListener('touchstart', (e) => {
            if (e.touches.length === 2) {
                // Pinch (2 dedos) — funciona em qualquer alvo
                touchMode = 'pinch';
                pinchStartDist = _touchDist(e.touches[0], e.touches[1]) || 1;
                pinchStartZoom = this.zoom;
                const rect = this.svg.getBoundingClientRect();
                pinchCenter = {
                    x: (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left,
                    y: (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top,
                };
                e.preventDefault();
            } else if (e.touches.length === 1 && (e.target === this.svg || e.target === this.gridRect)) {
                // Pan (1 dedo) — so quando comeca no fundo (igual ao mousedown).
                // Tocar num componente NAO faz preventDefault: deixa o tap/click abrir o modal.
                touchMode = 'pan';
                touchPanStart = { x: e.touches[0].clientX - this.pan.x, y: e.touches[0].clientY - this.pan.y };
                e.preventDefault();
            }
        }, { passive: false });

        this.svg.addEventListener('touchmove', (e) => {
            if (touchMode === 'pan' && e.touches.length === 1) {
                this.pan.x = e.touches[0].clientX - touchPanStart.x;
                this.pan.y = e.touches[0].clientY - touchPanStart.y;
                this._updateTransform();
                e.preventDefault();
            } else if (touchMode === 'pinch' && e.touches.length === 2) {
                const dist = _touchDist(e.touches[0], e.touches[1]) || 1;
                const newZoom = Math.min(3, Math.max(0.15, pinchStartZoom * (dist / pinchStartDist)));
                const mx = pinchCenter.x, my = pinchCenter.y;
                this.pan.x = mx - (mx - this.pan.x) * (newZoom / this.zoom);
                this.pan.y = my - (my - this.pan.y) * (newZoom / this.zoom);
                this.zoom = newZoom;
                this._updateTransform();
                this._updateGridVisibility();
                if (this.onZoomChange) this.onZoomChange(this.zoom);
                e.preventDefault();
            }
        }, { passive: false });

        const _endTouch = () => { touchMode = null; };
        this.svg.addEventListener('touchend', _endTouch);
        this.svg.addEventListener('touchcancel', _endTouch);

        // Keyboard shortcuts
        window.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
            if (e.key === 'Delete' || e.key === 'Backspace') {
                if (this.editMode) {
                    if (this.selectedIds.size > 0) {
                        [...this.selectedIds].forEach(id => this.removeComponent(id));
                        this.selectedIds.clear();
                    } else if (this.selectedId) {
                        this.removeComponent(this.selectedId);
                    }
                }
            } else if (e.key === 'Escape') {
                if (this.connectingFrom) {
                    this.connectingFrom = null;
                    this.tempLine.setAttribute('display', 'none');
                    this.svg.style.cursor = this.toolMode === 'select' ? 'default' : 'grab';
                } else {
                    this._deselect();
                }
            } else if (e.key === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
                e.preventDefault();
                if (this.editMode && this.undo()) {
                    if (typeof showToast === 'function') showToast('Desfazer');
                    if (typeof updateSidebarEquipList === 'function') updateSidebarEquipList();
                }
            } else if ((e.key === 'z' && (e.ctrlKey || e.metaKey) && e.shiftKey) ||
                       (e.key === 'y' && (e.ctrlKey || e.metaKey))) {
                e.preventDefault();
                if (this.editMode && this.redo()) {
                    if (typeof showToast === 'function') showToast('Refazer');
                    if (typeof updateSidebarEquipList === 'function') updateSidebarEquipList();
                }
            } else if (e.key === 'c' && (e.ctrlKey || e.metaKey)) {
                if (this.editMode && (this.selectedIds.size > 0 || this.selectedId)) {
                    e.preventDefault();
                    this._copySelected();
                }
            } else if (e.key === 'v' && (e.ctrlKey || e.metaKey)) {
                if (this.editMode && this._clipboard) {
                    e.preventDefault();
                    this._pasteClipboard();
                }
            } else if (e.key === 'm' && (e.ctrlKey || e.metaKey)) {
                if (this.editMode) {
                    e.preventDefault();
                    this._mirrorSelected();
                }
            } else if (e.key === 'v' || e.key === 'V') {
                if (typeof setToolMode === 'function') setToolMode('move');
            } else if (e.key === 's' || e.key === 'S') {
                if (this.editMode && typeof setToolMode === 'function') setToolMode('select');
            }
        });
    }

    _updateTransform() {
        this.mainGroup.setAttribute('transform',
            `translate(${this.pan.x},${this.pan.y}) scale(${this.zoom})`);
    }

    _updateMarqueeRect() {
        if (!this._marquee) return;
        const m = this._marquee;
        const x = Math.min(m.startX, m.currentX);
        const y = Math.min(m.startY, m.currentY);
        const w = Math.abs(m.currentX - m.startX);
        const h = Math.abs(m.currentY - m.startY);
        this.marqueeRect.setAttribute('x', x);
        this.marqueeRect.setAttribute('y', y);
        this.marqueeRect.setAttribute('width', w);
        this.marqueeRect.setAttribute('height', h);
    }

    _selectInMarquee() {
        if (!this._marquee) return;
        const m = this._marquee;
        const x1 = Math.min(m.startX, m.currentX);
        const y1 = Math.min(m.startY, m.currentY);
        const x2 = Math.max(m.startX, m.currentX);
        const y2 = Math.max(m.startY, m.currentY);
        this.components.forEach(c => {
            const cx = c.x + NODE_SIZE / 2;
            const cy = c.y + NODE_SIZE / 2;
            if (cx >= x1 && cx <= x2 && cy >= y1 && cy <= y2) {
                this.selectedIds.add(c.id);
            }
        });
        // Also set single selectedId to last in set for keyboard delete
        if (this.selectedIds.size === 1) {
            this.selectedId = [...this.selectedIds][0];
        } else if (this.selectedIds.size > 1) {
            this.selectedId = null;
        }
    }

    _updateGridVisibility() {
        // Grid visible only in edit mode (like NexOn)
        const show = this.editMode && this.zoom > 0.3;
        this.gridRect.setAttribute('fill', show ? 'url(#nexon-grid)' : this.T.bg);
    }

    _snap(x, y) {
        return {
            x: Math.round(x / SNAP) * SNAP,
            y: Math.round(y / SNAP) * SNAP,
        };
    }

    // ---- Component Management ----
    addComponent(type, x, y) {
        const def = COMPONENT_TYPES[type];
        if (!def) return null;
        this._pushHistory();
        const id = 'c' + (this.nextId++);
        const props = { ...def.defaults };

        // Auto-increment modbus_address for same-type devices
        if ('modbus_address' in props) {
            const sameType = this.components.filter(c => c.type === type);
            if (sameType.length > 0) {
                const maxAddr = Math.max(...sameType.map(c => parseInt(c.props.modbus_address) || 0));
                props.modbus_address = maxAddr + 1;
            }
        }

        // Auto-generate OTA hostname for controllers
        if ('ota_hostname' in props) {
            const count = this.components.filter(c => c.type === type).length;
            const suffix = count > 0 ? `-${count + 1}` : '';
            props.ota_hostname = `${props.name || type}${suffix}`.toUpperCase().replace(/\s+/g, '-');
        }

        const comp = {
            id, type,
            x: x ?? 200,
            y: y ?? 200,
            props,
        };
        this.components.push(comp);
        this._renderComponent(comp);
        if (this.onChange) this.onChange();
        // Hook de criacao: React usa p/ abrir o prompt "qual ativo do unifilar e este?"
        // (associacao na hora de criar). Undefined ate o React setar -> no-op.
        if (this.onComponentAdded) this.onComponentAdded(comp);
        return comp;
    }

    removeComponent(id) {
        this._pushHistory();
        this.connections = this.connections.filter(c => c.from.componentId !== id && c.to.componentId !== id);
        this.components = this.components.filter(c => c.id !== id);
        const el = this.componentsGroup.querySelector(`[data-id="${id}"]`);
        if (el) el.remove();
        this._renderConnections();
        if (this.selectedId === id) this._deselect();
        if (this.onChange) this.onChange();
    }

    updateComponentProps(id, props) {
        this._pushHistory();
        const comp = this.components.find(c => c.id === id);
        if (!comp) return;
        Object.assign(comp.props, props);
        this._renderComponent(comp);
        if (this.onChange) this.onChange();
    }

    // ---- Connection Management ----
    addConnection(fromId, fromPort, toId, toPort, style) {
        const exists = this.connections.find(c =>
            (c.from.componentId === fromId && c.from.port === fromPort && c.to.componentId === toId && c.to.port === toPort) ||
            (c.from.componentId === toId && c.from.port === toPort && c.to.componentId === fromId && c.to.port === fromPort)
        );
        if (exists) return;
        this._pushHistory();
        const conn = {
            id: 'conn' + (this.nextId++),
            from: { componentId: fromId, port: fromPort },
            to: { componentId: toId, port: toPort },
            style: style || 'rs485',
        };
        this.connections.push(conn);
        this._reassignModbusAddresses();
        this._renderConnections();
        if (this.onChange) this.onChange();
        return conn;
    }

    // Reassign modbus addresses based on distance from TON controller
    // Only auto-assigns devices that don't have _addr_manual flag
    _reassignModbusAddresses() {
        const tons = this.components.filter(c => !!TON_CAPS[c.type]);
        if (!tons.length) return;

        for (const ton of tons) {
            const visited = new Set();
            const queue = [{ id: ton.id, dist: 0 }];
            visited.add(ton.id);
            const devicesByType = {};

            while (queue.length) {
                const { id: curId, dist } = queue.shift();
                const neighbors = this.connections
                    .filter(c => c.from.componentId === curId || c.to.componentId === curId)
                    .map(c => c.from.componentId === curId ? c.to.componentId : c.from.componentId);

                for (const nId of neighbors) {
                    if (visited.has(nId)) continue;
                    visited.add(nId);
                    const comp = this.components.find(c => c.id === nId);
                    if (!comp) continue;
                    const def = COMPONENT_TYPES[comp.type];
                    if (def && def.category === 'device' && 'modbus_address' in comp.props) {
                        if (!devicesByType[comp.type]) devicesByType[comp.type] = [];
                        devicesByType[comp.type].push({ comp, dist: dist + 1 });
                    }
                    if (def && def.category !== 'controller') {
                        queue.push({ id: nId, dist: dist + 1 });
                    }
                }
            }

            // Assign addresses: closer to TON = lower ID
            // Skip devices with manual address (_addr_manual flag)
            for (const type of Object.keys(devicesByType)) {
                const devices = devicesByType[type].sort((a, b) => a.dist - b.dist);
                // Number(): o modal grava texto ("2") e o contador e' numero — sem isso o
                // endereco manual nao era reservado e o automatico podia repeti-lo.
                const manualAddrs = new Set(
                    devices.filter(d => d.comp.props._addr_manual).map(d => Number(d.comp.props.modbus_address))
                );
                let nextAddr = 1;
                devices.forEach(d => {
                    if (d.comp.props._addr_manual) return; // keep manual
                    while (manualAddrs.has(nextAddr)) nextAddr++;
                    d.comp.props.modbus_address = nextAddr++;
                    this._renderComponent(d.comp);
                });
            }
        }
    }

    // Check if a modbus address conflicts with same-type siblings
    checkModbusConflict(compId, newAddress) {
        const comp = this.components.find(c => c.id === compId);
        if (!comp) return null;
        const sameType = this.components.filter(c =>
            c.type === comp.type && c.id !== compId && parseInt(c.props.modbus_address) === parseInt(newAddress)
        );
        return sameType.length > 0 ? sameType[0] : null;
    }

    removeConnection(id) {
        this._pushHistory();
        this.connections = this.connections.filter(c => c.id !== id);
        this._renderConnections();
        if (this.onChange) this.onChange();
    }

    changeConnectionStyle(id, newStyle) {
        const conn = this.connections.find(c => c.id === id);
        if (!conn) return;
        this._pushHistory();
        conn.style = newStyle;
        this._renderConnections();
        if (this.onChange) this.onChange();
    }

    /**
     * Returns which connection styles are valid for a pair of components.
     */
    // Fase 3 (SHADOW): estilo do link (rs485/tcp/lora/wifi/eth) data-driven por
    // PAPEL (conn.role); roda em paralelo e loga divergencia, legacy ainda MANDA.
    _getAllowedStyles(fromId, toId) {
        const legacy = this._getAllowedStylesLegacy(fromId, toId);
        try {
            const from = this.components.find(c => c.id === fromId);
            const to = this.components.find(c => c.id === toId);
            const data = (from && to) ? this._getAllowedStylesData(from, to) : null;
            if (data && data.slice().sort().join(',') !== legacy.slice().sort().join(',')) {
                console.warn('[IoT][style-shadow] divergencia', from.type, '<->', to.type,
                    '| data=', data.join('/'), 'legacy=', legacy.join('/'));
            }
        } catch (e) { /* sombra nunca afeta */ }
        return legacy;
    }

    // Resolve o estilo por PAPEL dos dois nos (conn.role). Mesma precedencia do
    // legacy: LoRa > Router > Broker > Datalogger/Conversor > TON<->device > Gateway
    // > default(rs485). null se faltar role.
    _getAllowedStylesData(from, to) {
        const A = COMPONENT_TYPES[from.type], B = COMPONENT_TYPES[to.type];
        const ra = A && A.conn && A.conn.role, rb = B && B.conn && B.conn.role;
        if (!ra || !rb) return null;
        if (isLoraNode(from.type) && isLoraNode(to.type)) return ['lora_radio'];
        if (ra === 'router' || rb === 'router') return ['wifi', 'ethernet'];
        if (ra === 'broker' || rb === 'broker') return ['wifi', 'ethernet'];
        if (ra === 'ssu' || rb === 'ssu') return ['ssu'];
        const other = (self) => (ra === self ? rb : ra);
        if (ra === 'datalogger' || rb === 'datalogger') {
            const o = other('datalogger');
            if (o === 'device') return ['rs485'];
            if (o === 'ton') return ['tcp'];
            if (o === 'router') return ['wifi', 'ethernet'];
            return ['tcp'];
        }
        if (ra === 'conversor' || rb === 'conversor') {
            const o = other('conversor');
            if (o === 'device') return ['rs485'];
            return ['tcp'];
        }
        if ((ra === 'ton' && rb === 'device') || (ra === 'device' && rb === 'ton')) return ['rs485', 'tcp'];
        if (ra === 'gateway' || rb === 'gateway') return ['rs485'];
        return ['rs485'];
    }

    _getAllowedStylesLegacy(fromId, toId) {
        const from = this.components.find(c => c.id === fromId);
        const to = this.components.find(c => c.id === toId);
        if (!from || !to) return ['rs485'];
        const types = [from.type, to.type];
        const tonTypes = Object.keys(TON_CAPS);

        // TON com LoRa ↔ TON com LoRa = LoRa (TON2 e TON4 têm LoRa)
        if (types.every(t => isLoraNode(t))) return ['lora_radio'];

        // Anything ↔ Router = wifi or ethernet (RJ45)
        if (types.includes('wifi_router')) return ['wifi', 'ethernet'];

        // Router ↔ Broker = wifi or ethernet
        if (types.includes('mqtt_broker')) return ['wifi', 'ethernet'];

        // Datalogger de inversor: RS485 para inversores, TCP para TON/Router
        if (types.includes('inverter_datalogger')) {
            const other = from.type === 'inverter_datalogger' ? to.type : from.type;
            // Datalogger ↔ Dispositivo (inversor / medidor / rele) = RS485
            if (other === 'inversor' || other === 'power_meter' ||
                other === 'medidor_comum' || other === 'rele_protecao' || other === 'encoder') return ['rs485'];
            // Datalogger ↔ TON = TCP (via rede)
            if (tonTypes.includes(other)) return ['tcp'];
            // Datalogger ↔ Router = WiFi ou Ethernet
            if (other === 'wifi_router') return ['wifi', 'ethernet'];
            return ['tcp'];
        }

        // Conversor serial->TCP: RS485 para os medidores, TCP para o TON
        if (types.includes('conversor')) {
            const other = from.type === 'conversor' ? to.type : from.type;
            if (other === 'inversor' || other === 'power_meter' ||
                other === 'medidor_comum' || other === 'rele_protecao' || other === 'encoder') return ['rs485'];
            if (tonTypes.includes(other)) return ['tcp'];
            return ['tcp'];
        }

        // Medidor Concessionária ligado DIRETO na TON (v2) = SSU (Saida Serial de Usuario na SU+/IO48).
        // E' o MESMO medidor do caminho via Gateway A966 — o transporte e' decidido pela ligacao.
        if (types.includes('medidor_comum') && types.some(t => tonTypes.includes(t))) return ['ssu'];
        // Medidor SSU (NBR 14522) ↔ TON v2 = SSU (Saida Serial de Usuario na entrada SU+/IO48)
        if (types.includes('medidor_ssu')) return ['ssu'];

        // TON ↔ device = rs485 or tcp
        const deviceTypes = ['inversor', 'power_meter', 'medidor_comum', 'rele_protecao', 'encoder'];
        if (types.some(t => tonTypes.includes(t)) && types.some(t => deviceTypes.includes(t))) {
            return ['rs485', 'tcp'];
        }

        // A966 ↔ medidor = rs485
        if (types.includes('meter_gateway')) return ['rs485'];

        return ['rs485'];
    }

    // ---- Port Positions ----
    _getPortPos(comp, port) {
        const s = NODE_SIZE;
        const cx = comp.x + s / 2;
        const cy = comp.y + s / 2;
        switch (port) {
            case 'top':    return { x: cx, y: comp.y };
            case 'bottom': return { x: cx, y: comp.y + s };
            case 'left':   return { x: comp.x, y: cy };
            case 'right':  return { x: comp.x + s, y: cy };
        }
        return { x: cx, y: cy };
    }

    // ---- Rendering: Node (NexOn style - 80x80, color accent bar, icon, label) ----
    _renderComponent(comp) {
        const def = COMPONENT_TYPES[comp.type];
        const s = NODE_SIZE;
        let g = this.componentsGroup.querySelector(`[data-id="${comp.id}"]`);
        if (g) g.remove();

        g = svgEl('g', { 'data-id': comp.id });
        g.setAttribute('transform', `translate(${comp.x},${comp.y})`);
        g.style.cursor = 'pointer';

        const isSelected = comp.id === this.selectedId || this.selectedIds.has(comp.id);

        // Shadow
        const shadow = svgEl('rect', {
            x: '2', y: '2', width: s, height: s, rx: '10',
            fill: 'rgba(0,0,0,0.2)', filter: 'blur(4px)'
        });
        g.appendChild(shadow);

        // Main rect
        const rect = svgEl('rect', {
            x: '0', y: '0', width: s, height: s, rx: '10',
            fill: this.T.nodeFill,
            stroke: isSelected ? this.T.selection : this.T.nodeStroke,
            'stroke-width': isSelected ? '2.5' : '1',
        });
        if (isSelected) {
            rect.setAttribute('stroke-dasharray', '8,4');
            rect.classList.add('nexon-selected');
        }
        g.appendChild(rect);

        // Color accent bar (top, 4px)
        const accent = svgEl('rect', {
            x: '0', y: '0', width: s, height: '4', rx: '10',
            fill: def.color
        });
        // Clip to top corners only
        const clipRect = svgEl('rect', {
            x: '0', y: '0', width: s, height: '10', fill: def.color
        });
        // Simpler: just a rect at top
        const accentBar = svgEl('rect', {
            x: '1', y: '1', width: s - 2, height: '4',
            rx: '9', fill: def.color, opacity: '0.9'
        });
        g.appendChild(accentBar);

        // Icon (centered in box, like NexOn)
        const iconG = svgEl('g');
        iconG.setAttribute('transform', `translate(${s / 2 - 12},${s / 2 - 12}) scale(1)`);
        const icon = svgEl('path', {
            d: def.icon, fill: 'none', stroke: def.color,
            'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
        });
        iconG.appendChild(icon);
        g.appendChild(iconG);

        // Emulador Modbus RTU (props.emulado): o nó é do tipo real, mas quem responde no
        // RS485 é o PC. Borda tracejada laranja + selo "EMU" pra não confundir com o real.
        if (comp.props && comp.props.emulado) {
            const emuColor = '#F97316';
            g.appendChild(svgEl('rect', {
                x: '-3', y: '-3', width: s + 6, height: s + 6, rx: '12',
                fill: 'none', stroke: emuColor, 'stroke-width': '2', 'stroke-dasharray': '5,3'
            }));
            g.appendChild(svgEl('rect', { x: '-6', y: '-10', width: '30', height: '14', rx: '4', fill: emuColor }));
            const emuTxt = svgEl('text', {
                x: '9', y: '1', 'text-anchor': 'middle', fill: '#fff',
                'font-size': '9', 'font-weight': '800', 'font-family': 'system-ui, sans-serif'
            });
            emuTxt.textContent = 'EMU';
            g.appendChild(emuTxt);
        }

        // TON2 antenna — tall antenna sticking out from top of box
        if (def.has_lora) {
            const antColor = '#A855F7';
            // Antenna mast (vertical line from top of box going up)
            const mastX = s - 16;
            const mastTop = -22;
            const mast = svgEl('line', {
                x1: mastX, y1: 4, x2: mastX, y2: mastTop,
                stroke: antColor, 'stroke-width': '2', 'stroke-linecap': 'round'
            });
            g.appendChild(mast);
            // Antenna tip (small circle)
            const tip = svgEl('circle', {
                cx: mastX, cy: mastTop, r: '2.5',
                fill: antColor
            });
            g.appendChild(tip);
            // Radio waves (3 arcs emanating from tip)
            const wave1 = svgEl('path', {
                d: `M${mastX + 5},${mastTop + 2} A6,6 0 0,0 ${mastX + 5},${mastTop - 6}`,
                fill: 'none', stroke: antColor, 'stroke-width': '1.5', 'stroke-linecap': 'round', opacity: '0.8'
            });
            const wave2 = svgEl('path', {
                d: `M${mastX + 9},${mastTop + 4} A10,10 0 0,0 ${mastX + 9},${mastTop - 8}`,
                fill: 'none', stroke: antColor, 'stroke-width': '1.2', 'stroke-linecap': 'round', opacity: '0.5'
            });
            const wave3 = svgEl('path', {
                d: `M${mastX + 13},${mastTop + 6} A14,14 0 0,0 ${mastX + 13},${mastTop - 10}`,
                fill: 'none', stroke: antColor, 'stroke-width': '1', 'stroke-linecap': 'round', opacity: '0.3'
            });
            g.appendChild(wave1);
            g.appendChild(wave2);
            g.appendChild(wave3);

            // "LoRa" label next to antenna
            const loraLabel = svgEl('text', {
                x: mastX - 6, y: mastTop + 2, 'text-anchor': 'end',
                fill: antColor, 'font-size': '8', 'font-weight': '700',
                'font-family': 'system-ui, sans-serif', opacity: '0.9'
            });
            loraLabel.textContent = 'LoRa';
            g.appendChild(loraLabel);
        }

        // Label rendered in separate top-layer group (labelsGroup) so it's never hidden by connections
        const labelText = (comp.props.name || def.label).toUpperCase();
        const labelFontSize = 11;
        const labelW = labelText.length * 6.5 + 10;
        const labelH = 16;
        const labelY = s + 16;

        // Remove old label for this component
        const oldLabel = this.labelsGroup.querySelector(`[data-label-id="${comp.id}"]`);
        if (oldLabel) oldLabel.remove();

        const labelG = svgEl('g', { 'data-label-id': comp.id });
        labelG.setAttribute('transform', `translate(${comp.x},${comp.y})`);
        const labelBg = svgEl('rect', {
            x: s / 2 - labelW / 2, y: labelY - labelH + 3, width: labelW, height: labelH,
            rx: '4', fill: this.T.bg, opacity: '0.9'
        });
        labelG.appendChild(labelBg);
        const label = svgEl('text', {
            x: s / 2, y: labelY, 'text-anchor': 'middle',
            fill: this.T.nodeText, 'font-size': labelFontSize, 'font-weight': '600',
            'font-family': 'system-ui, sans-serif'
        });
        label.textContent = labelText;
        labelG.appendChild(label);
        this.labelsGroup.appendChild(labelG);

        // Ports (visible on hover in edit mode, always hidden in view mode)
        def.ports.forEach(port => {
            const pos = this._getPortPos({ ...comp, x: 0, y: 0 }, port);
            const portG = svgEl('g', { 'data-port': port, 'data-component': comp.id });

            // Port outer ring (larger hit area)
            const hitArea = svgEl('circle', {
                cx: pos.x, cy: pos.y, r: '12',
                fill: 'transparent', stroke: 'none'
            });
            hitArea.style.cursor = this.editMode ? 'crosshair' : 'default';
            portG.appendChild(hitArea);

            // Port circle
            const circle = svgEl('circle', {
                cx: pos.x, cy: pos.y, r: PORT_RADIUS,
                fill: this.T.port, stroke: '#FFFFFF', 'stroke-width': '2'
            });
            circle.style.transition = 'r 0.15s, opacity 0.15s';
            circle.style.opacity = this.connectingFrom ? '1' : '0';

            if (!this.editMode) {
                portG.style.display = 'none';
            }

            portG.appendChild(circle);

            // Hover effects
            portG.addEventListener('mouseenter', () => {
                circle.style.opacity = '1';
                circle.setAttribute('r', PORT_RADIUS_HOVER);
            });
            portG.addEventListener('mouseleave', () => {
                if (!this.connectingFrom) circle.style.opacity = '0';
                circle.setAttribute('r', PORT_RADIUS);
            });

            // Click to connect
            portG.addEventListener('mousedown', (e) => {
                e.stopPropagation();
                if (!this.editMode) return;
                if (this.connectingFrom) {
                    if (this.connectingFrom.componentId !== comp.id) {
                        const validation = this._validateConnection(this.connectingFrom.componentId, comp.id);
                        if (validation.allowed) {
                            const style = this._guessConnectionStyle(this.connectingFrom.componentId, comp.id);
                            this.addConnection(
                                this.connectingFrom.componentId, this.connectingFrom.port,
                                comp.id, port, style
                            );
                        } else if (this.onValidationError) {
                            this.onValidationError(validation.reason);
                        }
                    }
                    this.connectingFrom = null;
                    this.tempLine.setAttribute('display', 'none');
                    this.svg.style.cursor = 'grab';
                    this._renderAll();
                } else {
                    this.connectingFrom = { componentId: comp.id, port };
                    const absPos = this._getPortPos(comp, port);
                    this.tempLine.setAttribute('d', `M${absPos.x},${absPos.y} L${absPos.x},${absPos.y}`);
                    this.tempLine.setAttribute('stroke', this.T.port);
                    this.tempLine.setAttribute('display', '');
                    this.svg.style.cursor = 'crosshair';
                    this._renderAll();
                }
            });

            g.appendChild(portG);
        });

        // Node hover: show ports in edit mode
        g.addEventListener('mouseenter', () => {
            if (!this.editMode) return;
            this._hoveredNode = comp.id;
            g.querySelectorAll('[data-port] circle:last-child').forEach(c => {
                c.style.opacity = '1';
            });
        });
        g.addEventListener('mouseleave', () => {
            this._hoveredNode = null;
            if (!this.connectingFrom) {
                g.querySelectorAll('[data-port] circle:last-child').forEach(c => {
                    c.style.opacity = '0';
                });
            }
        });

        // Drag (edit mode only)
        rect.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            if (this.connectingFrom) return;
            if (!this.editMode) return;

            // In select mode: toggle selection, allow drag of selected group
            if (this.toolMode === 'select') {
                if (e.shiftKey) {
                    // Shift+click toggles individual selection
                    if (this.selectedIds.has(comp.id)) {
                        this.selectedIds.delete(comp.id);
                    } else {
                        this.selectedIds.add(comp.id);
                    }
                } else if (!this.selectedIds.has(comp.id)) {
                    // Click without shift on unselected: start fresh selection
                    this.selectedIds.clear();
                    this.selectedIds.add(comp.id);
                }
                this.selectedId = comp.id;
                this._renderAll();
            } else {
                // Move mode: single select
                this.selectedIds.clear();
                this._select(comp.id);
            }

            // Save state before drag starts (for undo on move)
            this._pushHistory();
            // Start drag regardless of mode
            const svgRect = this.svg.getBoundingClientRect();
            const mx = (e.clientX - svgRect.left - this.pan.x) / this.zoom;
            const my = (e.clientY - svgRect.top - this.pan.y) / this.zoom;
            this.dragging = {
                componentId: comp.id,
                offsetX: mx - comp.x,
                offsetY: my - comp.y,
            };
        });

        // Click to select (view mode = open config)
        g.addEventListener('click', (e) => {
            if (!this.dragging) this._select(comp.id);
        });

        // Double-click to open properties (works in any mode)
        g.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            if (this.onDblClick) this.onDblClick(comp);
        });

        // Delete button (appears when selected in edit mode)
        if (this.editMode && isSelected) {
            const delG = svgEl('g', { 'data-delete': comp.id });
            delG.style.cursor = 'pointer';
            // Red circle at top-right corner
            const delBg = svgEl('circle', {
                cx: s + 4, cy: -4, r: '11',
                fill: '#EF4444', stroke: '#1A1A1A', 'stroke-width': '2'
            });
            delG.appendChild(delBg);
            // X icon
            const delIcon = svgEl('path', {
                d: 'M-4,-4 L4,4 M4,-4 L-4,4',
                transform: `translate(${s + 4},-4)`,
                stroke: '#FFFFFF', 'stroke-width': '2', 'stroke-linecap': 'round',
                fill: 'none'
            });
            delG.appendChild(delIcon);
            delG.addEventListener('mousedown', (e) => {
                e.stopPropagation();
                this.removeComponent(comp.id);
            });
            // Hover effect
            delG.addEventListener('mouseenter', () => delBg.setAttribute('fill', '#DC2626'));
            delG.addEventListener('mouseleave', () => delBg.setAttribute('fill', '#EF4444'));
            g.appendChild(delG);
        }

        this.componentsGroup.appendChild(g);
    }

    // ---- Rendering: Connections (orthogonal routing) ----
    _renderConnections() {
        this.connectionsGroup.innerHTML = '';

        this.connections.forEach(conn => {
            const fromComp = this.components.find(c => c.id === conn.from.componentId);
            const toComp = this.components.find(c => c.id === conn.to.componentId);
            if (!fromComp || !toComp) return;

            const from = this._getPortPos(fromComp, conn.from.port);
            const to = this._getPortPos(toComp, conn.to.port);
            const cStyle = CONNECTION_STYLES[conn.style] || CONNECTION_STYLES.rs485;

            const pathD = this._calcRoute(from, conn.from.port, to, conn.to.port);

            // Hit area (wider invisible path for easier clicking)
            const hitPath = svgEl('path', {
                d: pathD, fill: 'none', stroke: 'transparent', 'stroke-width': '12'
            });
            hitPath.style.cursor = 'pointer';
            this.connectionsGroup.appendChild(hitPath);

            // Visible path
            const pathEl = svgEl('path', {
                d: pathD, fill: 'none',
                stroke: cStyle.stroke || this.T.connection,
                'stroke-width': cStyle.width,
                'stroke-linecap': 'round', 'stroke-linejoin': 'round'
            });
            if (cStyle.dasharray) pathEl.setAttribute('stroke-dasharray', cStyle.dasharray);
            pathEl.style.transition = 'stroke 0.15s';
            this.connectionsGroup.appendChild(pathEl);

            // Connection type label at midpoint
            const mid = this._pathMidpoint(from, to);
            const labelBg = svgEl('rect', {
                x: mid.x - 16, y: mid.y - 8, width: '32', height: '16',
                rx: '4', fill: this.T.nodeFill, stroke: this.T.nodeStroke, 'stroke-width': '0.5',
                opacity: '0.9'
            });
            this.connectionsGroup.appendChild(labelBg);
            const labelText = svgEl('text', {
                x: mid.x, y: mid.y + 3, 'text-anchor': 'middle',
                fill: cStyle.stroke || this.T.nodeTextSub, 'font-size': '8', 'font-weight': '600',
                'font-family': 'system-ui, sans-serif'
            });
            // Pivô ↔ TON e' fio de reles/entradas (BO/BI), nao barramento RS485: so' o
            // rotulo muda (o estilo segue 'rs485', que o gerador usa p/ achar o pivo).
            labelText.textContent = (conn.style === 'rs485' && (fromComp.type === 'pivo' || toComp.type === 'pivo'))
                ? 'E/S' : cStyle.label;
            this.connectionsGroup.appendChild(labelText);

            // Edit mode: click on connection to show context menu
            if (this.editMode) {
                const openConnMenu = (e) => {
                    e.stopPropagation();
                    // Get allowed styles for this connection
                    const allowed = this._getAllowedStyles(conn.from.componentId, conn.to.componentId);
                    if (this.onConnectionMenu) {
                        this.onConnectionMenu(conn, allowed, e);
                    }
                };
                hitPath.addEventListener('mousedown', (e) => { e.stopPropagation(); openConnMenu(e); });
                labelBg.addEventListener('mousedown', (e) => { e.stopPropagation(); openConnMenu(e); });
                labelText.addEventListener('mousedown', (e) => { e.stopPropagation(); openConnMenu(e); });
                hitPath.style.cursor = 'pointer';
                labelBg.style.cursor = 'pointer';
                labelText.style.cursor = 'pointer';

                // Hover highlight
                const highlight = () => { pathEl.setAttribute('stroke', this.T.connectionHover); pathEl.setAttribute('stroke-width', cStyle.width + 1); };
                const unhighlight = () => { pathEl.setAttribute('stroke', cStyle.stroke || this.T.connection); pathEl.setAttribute('stroke-width', cStyle.width); };
                hitPath.addEventListener('mouseenter', highlight);
                hitPath.addEventListener('mouseleave', unhighlight);
                labelBg.addEventListener('mouseenter', highlight);
                labelBg.addEventListener('mouseleave', unhighlight);
            } else {
                // View mode — just hover highlight
                const highlight = () => { pathEl.setAttribute('stroke', this.T.connectionHover); pathEl.setAttribute('stroke-width', cStyle.width + 1); };
                const unhighlight = () => { pathEl.setAttribute('stroke', cStyle.stroke || this.T.connection); pathEl.setAttribute('stroke-width', cStyle.width); };
                hitPath.addEventListener('mouseenter', highlight);
                hitPath.addEventListener('mouseleave', unhighlight);
            }
        });
    }

    _pathMidpoint(from, to) {
        return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    }

    _calcRoute(from, fromPort, to, toPort) {
        const off = ROUTE_OFFSET;
        let fx = from.x, fy = from.y, tx = to.x, ty = to.y;
        let fx2 = fx, fy2 = fy, tx2 = tx, ty2 = ty;

        if (fromPort === 'top') fy2 -= off;
        else if (fromPort === 'bottom') fy2 += off;
        else if (fromPort === 'left') fx2 -= off;
        else if (fromPort === 'right') fx2 += off;

        if (toPort === 'top') ty2 -= off;
        else if (toPort === 'bottom') ty2 += off;
        else if (toPort === 'left') tx2 -= off;
        else if (toPort === 'right') tx2 += off;

        const midX = (fx2 + tx2) / 2;
        const midY = (fy2 + ty2) / 2;

        if ((fromPort === 'left' || fromPort === 'right') && (toPort === 'left' || toPort === 'right')) {
            return `M${fx},${fy} L${fx2},${fy2} L${midX},${fy2} L${midX},${ty2} L${tx2},${ty2} L${tx},${ty}`;
        }
        if ((fromPort === 'top' || fromPort === 'bottom') && (toPort === 'top' || toPort === 'bottom')) {
            return `M${fx},${fy} L${fx2},${fy2} L${fx2},${midY} L${tx2},${midY} L${tx2},${ty2} L${tx},${ty}`;
        }
        // Mixed: one vertical port + one horizontal port
        const fromVertical = (fromPort === 'top' || fromPort === 'bottom');
        if (fromVertical) {
            // Source exits vertically → go to target's Y level, then horizontal
            return `M${fx},${fy} L${fx2},${fy2} L${fx2},${ty2} L${tx2},${ty2} L${tx},${ty}`;
        } else {
            // Source exits horizontally → go to target's X level, then vertical
            return `M${fx},${fy} L${fx2},${fy2} L${tx2},${fy2} L${tx2},${ty2} L${tx},${ty}`;
        }
    }

    /**
     * Validate if a connection between two components is allowed.
     * Returns { allowed: true } or { allowed: false, reason: 'message' }
     */
    // Fase 3 (SHADOW): motor data-driven de regras roda em paralelo e LOGA
    // divergências; o resultado imperativo (legacy) ainda MANDA ate validarmos.
    // Zero '[conn-shadow] divergencia' no uso real => trocar o return por `data`
    // e remover o legacy.
    _validateConnection(fromId, toId) {
        const legacy = this._validateConnectionLegacy(fromId, toId);
        try {
            const from = this.components.find(c => c.id === fromId);
            const to = this.components.find(c => c.id === toId);
            const data = (from && to) ? this._validateConnectionData(from, to) : null;
            if (data && data.allowed !== legacy.allowed) {
                console.warn('[IoT][conn-shadow] divergencia', from.type, '<->', to.type,
                    '| data=', data.allowed, 'legacy=', legacy.allowed);
            }
        } catch (e) { /* sombra nunca afeta o resultado */ }
        return legacy;
    }

    // Regras como DADO: permitido sse B in A.conn.targets E A in B.conn.targets
    // (modelo mutuo). Token 'ton' casa qualquer TON. TON<->TON exige LoRa nos dois.
    // null se faltar metadado (sem sombra a comparar).
    _validateConnectionData(from, to) {
        const A = COMPONENT_TYPES[from.type], B = COMPONENT_TYPES[to.type];
        const aT = A && A.conn && A.conn.targets, bT = B && B.conn && B.conn.targets;
        if (!aT || !bT) return null;
        const tonTypes = Object.keys(TON_CAPS);
        const match = (targets, type) => targets.includes(type) || (targets.includes('ton') && tonTypes.includes(type));
        if (!match(aT, to.type)) return { allowed: false, reason: A.conn.hint || 'Conexao nao permitida' };
        if (!match(bT, from.type)) return { allowed: false, reason: B.conn.hint || 'Conexao nao permitida' };
        if (tonTypes.includes(from.type) && tonTypes.includes(to.type) && (!isLoraNode(from.type) || !isLoraNode(to.type))) {
            return { allowed: false, reason: 'Conexao entre TONs so e permitida entre nos com capacidade LoRa' };
        }
        return { allowed: true };
    }

    _validateConnectionLegacy(fromId, toId) {
        const from = this.components.find(c => c.id === fromId);
        const to = this.components.find(c => c.id === toId);
        if (!from || !to) return { allowed: false, reason: 'Componente não encontrado' };

        const types = [from.type, to.type];
        const tonTypes = Object.keys(TON_CAPS);
        const deviceTypes = ['inversor', 'power_meter', 'medidor_comum', 'rele_protecao', 'encoder'];

        // Rule 1: TON to TON — apenas entre TONs com LoRa (TON2 ou TON4).
        // Topologia gateway/satellite: TON2 (com WiFi/Eth + LoRa) atua como
        // ponte MQTT<->LoRa, TON4s (sem WiFi, só LoRa+RS485) ficam em campo
        // remoto e recebem comandos via LoRa do TON2.
        if (types.every(t => tonTypes.includes(t))) {
            if (!isLoraNode(from.type) || !isLoraNode(to.type)) {
                return { allowed: false, reason: 'Conexão entre TONs só é permitida entre nós com capacidade LoRa' };
            }
            // TON4↔TON4 (sat↔sat) É PERMITIDO: malha LoRa com repasse (forwarding TTL+dedup).
        }

        // Rule 2: MQTT Broker only connects to Router WiFi
        if (types.includes('mqtt_broker')) {
            const other = from.type === 'mqtt_broker' ? to.type : from.type;
            if (other !== 'wifi_router') {
                return { allowed: false, reason: 'Broker MQTT só se conecta ao Roteador WiFi' };
            }
        }

        // Rule 3: A966 (meter_gateway) only connects to medidor_comum
        if (types.includes('meter_gateway')) {
            const other = from.type === 'meter_gateway' ? to.type : from.type;
            if (other !== 'medidor_comum') {
                return { allowed: false, reason: 'Gateway A966 só se conecta ao Medidor Concessionária' };
            }
        }

        // Rule 4: Medidor Concessionária liga no Gateway A966 (TON v1) OU direto numa TON v2
        // (Saida Serial de Usuario na entrada SU+/IO48). Uma ligacao so' por medidor; 1 por TON v2.
        if (types.includes('medidor_comum')) {
            const med = from.type === 'medidor_comum' ? from : to;
            const outro = from.type === 'medidor_comum' ? to : from;
            const conns = this.connections || [];
            if (conns.some(c => c.from.componentId === med.id || c.to.componentId === med.id)) {
                return { allowed: false, reason: 'Este Medidor Concessionária já está ligado (Gateway A966 ou TON v2 — um dos dois)' };
            }
            if (outro.type !== 'meter_gateway') {
                const cap = TON_CAPS[outro.type];
                if (!cap || cap.versao !== 2) {
                    return { allowed: false, reason: 'Medidor Concessionária liga no Gateway A966 ou direto numa TON v2 (entrada SU+)' };
                }
                const ssuNaTon = conns.some(c => {
                    const a = this.components.find(x => x.id === c.from.componentId);
                    const b = this.components.find(x => x.id === c.to.componentId);
                    if (!a || !b || (a.id !== outro.id && b.id !== outro.id)) return false;
                    const oposto = a.id === outro.id ? b : a;
                    return oposto.type === 'medidor_ssu' || oposto.type === 'medidor_comum';
                });
                if (ssuNaTon) return { allowed: false, reason: 'Esta TON já tem um medidor na entrada SU+ (só há uma)' };
            }
        }

        // Rule 4b: Medidor SSU (NBR 14522) só se conecta a UMA TON v2 (entrada SU+/IO48), 1 por TON.
        if (types.includes('medidor_ssu')) {
            const ssu = from.type === 'medidor_ssu' ? from : to;
            const other = from.type === 'medidor_ssu' ? to : from;
            const cap = TON_CAPS[other.type];
            if (!cap || cap.versao !== 2) {
                return { allowed: false, reason: 'Medidor SSU só se conecta a uma TON v2 (entrada SU+ / IO48)' };
            }
            const conns = this.connections || [];
            const outroSsuNaTon = conns.some(c => {
                const a = this.components.find(x => x.id === c.from.componentId);
                const b = this.components.find(x => x.id === c.to.componentId);
                if (!a || !b) return false;
                const envolveTon = a.id === other.id || b.id === other.id;
                const outroSsu = (a.type === 'medidor_ssu' && a.id !== ssu.id) || (b.type === 'medidor_ssu' && b.id !== ssu.id);
                return envolveTon && outroSsu;
            });
            if (outroSsuNaTon) return { allowed: false, reason: 'Esta TON já tem um Medidor SSU (só há uma entrada SU+)' };
            const ssuJaLigado = conns.some(c => c.from.componentId === ssu.id || c.to.componentId === ssu.id);
            if (ssuJaLigado) return { allowed: false, reason: 'Este Medidor SSU já está ligado a uma TON' };
        }

        // Rule 5: TON connects to: Router WiFi, devices (RS485), Datalogger (TCP), or another TON2 (LoRa)
        if (types.some(t => tonTypes.includes(t))) {
            const otherType = tonTypes.includes(from.type) ? to.type : from.type;
            const allowedTargets = ['wifi_router', 'inverter_datalogger', 'conversor', ...deviceTypes, ...tonTypes.filter(t => isLoraNode(t)), 'pivo', 'bomba', 'carregador', 'medidor_ssu'];
            if (!allowedTargets.includes(otherType)) {
                return { allowed: false, reason: 'TON se conecta a: Router WiFi, Datalogger, Conversor, dispositivos, Medidor SSU, Pivô ou Bomba' };
            }
        }

        // Rule 6: Devices connect to TON, Datalogger, or to each other (daisy-chain RS485 série)
        // But NOT to Router/Broker directly
        if (types.some(t => deviceTypes.includes(t))) {
            const other = deviceTypes.includes(from.type) ? to.type : from.type;
            if (other === 'wifi_router' || other === 'mqtt_broker') {
                return { allowed: false, reason: 'Dispositivos não se conectam diretamente ao Router/Broker' };
            }
        }

        // Rule 7: Datalogger conecta a: Dispositivos Modbus (RS485), Router (WiFi/Eth), TON (TCP)
        if (types.includes('inverter_datalogger')) {
            const other = from.type === 'inverter_datalogger' ? to.type : from.type;
            const allowedTargets = ['inversor', 'power_meter', 'medidor_comum', 'rele_protecao', 'encoder', 'wifi_router', ...tonTypes];
            if (!allowedTargets.includes(other)) {
                return { allowed: false, reason: 'Datalogger se conecta a: Dispositivos Modbus (RS485), Router (WiFi) ou TON (TCP)' };
            }
        }

        // Rule 7b: Conversor conecta a: Dispositivos Modbus (RS485) ou TON (TCP)
        if (types.includes('conversor')) {
            const other = from.type === 'conversor' ? to.type : from.type;
            const allowedTargets = ['inversor', 'power_meter', 'medidor_comum', 'rele_protecao', 'encoder', ...tonTypes];
            if (!allowedTargets.includes(other)) {
                return { allowed: false, reason: 'Conversor se conecta a: Dispositivos Modbus (RS485) ou TON (TCP)' };
            }
        }

        // Rule 8: Pivô conecta só a uma TON (que o controla via relés/entradas digitais)
        if (types.includes('pivo')) {
            const other = from.type === 'pivo' ? to.type : from.type;
            if (!tonTypes.includes(other)) {
                return { allowed: false, reason: 'Pivô só se conecta a uma TON (que o controla via relés/entradas)' };
            }
        }

        // Rule 8b: Bomba de combustível conecta só a uma TON (que a controla via BO/BI
        // e lê o nível pela AI; a comunicação Modbus dos sensores externos também sai
        // pela mesma TON). Mesmo espírito do pivô.
        if (types.includes('bomba')) {
            const other = from.type === 'bomba' ? to.type : from.type;
            if (!tonTypes.includes(other)) {
                return { allowed: false, reason: 'Bomba só se conecta a uma TON (que a controla via BO/BI/AI e Modbus)' };
            }
        }

        // Rule 8c: Carregador elétrico conecta só a uma TON (habilita/lê via BO/BI +
        // kWh por Modbus ou pelo próprio carregador no broker).
        if (types.includes('carregador')) {
            const other = from.type === 'carregador' ? to.type : from.type;
            if (!tonTypes.includes(other)) {
                return { allowed: false, reason: 'Carregador só se conecta a uma TON (que o habilita e mede kWh)' };
            }
        }

        return { allowed: true };
    }

    _guessConnectionStyle(fromId, toId) {
        const from = this.components.find(c => c.id === fromId);
        const to = this.components.find(c => c.id === toId);
        if (!from || !to) return 'rs485';
        const types = [from.type, to.type];
        const tonTypes = Object.keys(TON_CAPS);
        const deviceTypes = ['inversor', 'power_meter', 'medidor_comum', 'rele_protecao', 'encoder'];
        // TON com LoRa ↔ TON com LoRa = LoRa (TON2 e TON4)
        if (types.some(t => isLoraNode(t)) && types.every(t => tonTypes.includes(t))) return 'lora_radio';
        // Pivô ↔ TON = controle (fio de relés/entradas; visualmente como RS485)
        if (types.includes('pivo')) return 'rs485';
        // Medidor SSU ↔ TON v2 = Saida Serial de Usuario (entrada SU+)
        if (types.includes('medidor_ssu')) return 'ssu';
        // Medidor Concessionária direto na TON (v2) = SSU
        if (types.includes('medidor_comum') && types.some(t => tonTypes.includes(t))) return 'ssu';
        // Router to Broker MQTT = WiFi
        if (types.includes('mqtt_broker') && types.includes('wifi_router')) return 'wifi';
        // Datalogger ↔ Inversor = RS485
        // Datalogger ↔ Dispositivo Modbus (inversor / medidor / rele) = RS485
        if (types.includes('inverter_datalogger') && (
            types.includes('inversor') || types.includes('power_meter') ||
            types.includes('medidor_comum') || types.includes('rele_protecao') || types.includes('encoder')
        )) return 'rs485';
        // Datalogger ↔ TON = TCP
        if (types.includes('inverter_datalogger') && types.some(t => tonTypes.includes(t))) return 'tcp';
        // Conversor ↔ Dispositivo Modbus = RS485
        if (types.includes('conversor') && (
            types.includes('inversor') || types.includes('power_meter') ||
            types.includes('medidor_comum') || types.includes('rele_protecao') || types.includes('encoder')
        )) return 'rs485';
        // Conversor ↔ TON = TCP
        if (types.includes('conversor') && types.some(t => tonTypes.includes(t))) return 'tcp';
        // TON/anything to Router = WiFi (default, can switch to ethernet)
        if (types.includes('wifi_router')) return 'wifi';
        // TON to device = RS485 (via conversor integrado)
        if (types.some(t => tonTypes.includes(t)) && types.some(t => deviceTypes.includes(t))) return 'rs485';
        // A966 to medidor = RS485
        if (types.includes('meter_gateway') && types.includes('medidor_comum')) return 'rs485';
        return 'rs485';
    }

    _renderAll() {
        // Clear and re-render
        while (this.componentsGroup.firstChild) this.componentsGroup.removeChild(this.componentsGroup.firstChild);
        while (this.labelsGroup.firstChild) this.labelsGroup.removeChild(this.labelsGroup.firstChild);
        this.components.forEach(c => this._renderComponent(c));
        this._renderConnections();
        this._updateGridVisibility();
    }

    // ---- Selection ----
    _select(id) {
        this.selectedId = id;
        this._renderAll();
        const comp = this.components.find(c => c.id === id);
        if (this.onSelect) this.onSelect(comp || null);
    }

    _deselect() {
        this.selectedId = null;
        this.selectedIds.clear();
        this._renderAll();
        if (this.onSelect) this.onSelect(null);
    }

    // ---- Undo / Redo ----
    _snapshot() {
        return JSON.stringify({
            components: this.components.map(c => ({ id: c.id, type: c.type, x: c.x, y: c.y, props: { ...c.props } })),
            connections: this.connections.map(c => ({ id: c.id, from: { ...c.from }, to: { ...c.to }, style: c.style })),
            nextId: this.nextId,
        });
    }

    _pushHistory() {
        const snap = this._snapshot();
        // Don't push if identical to current top
        if (this._undoStack.length && this._undoStack[this._undoStack.length - 1] === snap) return;
        this._undoStack.push(snap);
        if (this._undoStack.length > this._maxHistory) this._undoStack.shift();
        this._redoStack = [];
    }

    _restoreSnapshot(json) {
        const data = JSON.parse(json);
        this.components = data.components.map(c => ({ ...c, props: { ...c.props } }));
        this.connections = data.connections.map(c => ({ ...c, from: { ...c.from }, to: { ...c.to } }));
        this.nextId = data.nextId;
        this.selectedId = null;
        this.selectedIds.clear();
        this._renderAll();
        if (this.onChange) this.onChange();
    }

    undo() {
        if (!this._undoStack.length) return false;
        this._redoStack.push(this._snapshot());
        const snap = this._undoStack.pop();
        this._restoreSnapshot(snap);
        return true;
    }

    redo() {
        if (!this._redoStack.length) return false;
        this._undoStack.push(this._snapshot());
        const snap = this._redoStack.pop();
        this._restoreSnapshot(snap);
        return true;
    }

    // ---- Copy / Paste ----
    _copySelected() {
        const ids = new Set();
        if (this.selectedIds.size > 0) {
            this.selectedIds.forEach(id => ids.add(id));
        } else if (this.selectedId) {
            ids.add(this.selectedId);
        }
        if (ids.size === 0) return;

        const comps = this.components.filter(c => ids.has(c.id))
            .map(c => ({ type: c.type, x: c.x, y: c.y, props: { ...c.props }, _origId: c.id }));
        // Copy connections that are fully within selected set
        const conns = this.connections.filter(c => ids.has(c.from.componentId) && ids.has(c.to.componentId))
            .map(c => ({ from: { ...c.from }, to: { ...c.to }, style: c.style }));

        this._clipboard = { components: comps, connections: conns };
        if (typeof showToast === 'function') showToast(`Copiado (${comps.length})`);
    }

    _pasteClipboard() {
        if (!this._clipboard || !this._clipboard.components.length) return;
        this._pushHistory();

        const OFFSET = GRID_SIZE; // offset pasted items by one grid cell
        const idMap = {}; // old _origId -> new id

        // Create new components
        const newIds = [];
        this._clipboard.components.forEach(c => {
            const id = this.nextId++;
            idMap[c._origId] = id;
            this.components.push({
                id, type: c.type,
                x: c.x + OFFSET, y: c.y + OFFSET,
                props: { ...c.props, name: (c.props.name || '') }
            });
            newIds.push(id);
        });

        // Recreate connections with new IDs
        this._clipboard.connections.forEach(c => {
            const fromId = idMap[c.from.componentId];
            const toId = idMap[c.to.componentId];
            if (fromId && toId) {
                this.connections.push({
                    id: this.nextId++,
                    from: { componentId: fromId, port: c.from.port },
                    to: { componentId: toId, port: c.to.port },
                    style: c.style
                });
            }
        });

        // Update clipboard offset for consecutive pastes
        this._clipboard = {
            components: this._clipboard.components.map(c => ({ ...c, x: c.x + OFFSET, y: c.y + OFFSET })),
            connections: this._clipboard.connections
        };

        // Select pasted components
        this.selectedIds.clear();
        newIds.forEach(id => this.selectedIds.add(id));
        this.selectedId = newIds.length === 1 ? newIds[0] : null;

        this._renderAll();
        if (this.onChange) this.onChange();
        if (typeof updateSidebarEquipList === 'function') updateSidebarEquipList();
        if (typeof showToast === 'function') showToast(`Colado (${newIds.length})`);
    }

    _mirrorSelected() {
        if (!this._clipboard || !this._clipboard.components.length) {
            // If nothing in clipboard, copy first
            this._copySelected();
        }
        if (!this._clipboard || !this._clipboard.components.length) return;
        this._pushHistory();

        const comps = this._clipboard.components;
        const conns = this._clipboard.connections;

        // Find bounding box center X of copied components
        let minX = Infinity, maxX = -Infinity;
        comps.forEach(c => { minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x); });
        const centerX = (minX + maxX) / 2;
        const groupWidth = maxX - minX;

        // Place mirrored group to the right with a gap
        const gap = GRID_SIZE * 3;
        const offsetX = groupWidth + gap;

        const idMap = {};
        const newIds = [];

        // Mirror port horizontally
        const mirrorPort = (port) => {
            if (port === 'left') return 'right';
            if (port === 'right') return 'left';
            return port; // top/bottom unchanged
        };

        // Create mirrored components
        comps.forEach(c => {
            const id = this.nextId++;
            idMap[c._origId] = id;
            // Mirror X position relative to center, then shift right
            const mirroredX = centerX - (c.x - centerX) + offsetX;
            const snappedX = Math.round(mirroredX / GRID_SIZE) * GRID_SIZE;
            this.components.push({
                id, type: c.type,
                x: snappedX, y: c.y,
                props: { ...c.props }
            });
            newIds.push(id);
        });

        // Recreate connections with mirrored ports
        conns.forEach(c => {
            const fromId = idMap[c.from.componentId];
            const toId = idMap[c.to.componentId];
            if (fromId && toId) {
                this.connections.push({
                    id: this.nextId++,
                    from: { componentId: fromId, port: mirrorPort(c.from.port) },
                    to: { componentId: toId, port: mirrorPort(c.to.port) },
                    style: c.style
                });
            }
        });

        // Select mirrored components
        this.selectedIds.clear();
        newIds.forEach(id => this.selectedIds.add(id));
        this.selectedId = newIds.length === 1 ? newIds[0] : null;

        this._renderAll();
        if (this.onChange) this.onChange();
        if (typeof updateSidebarEquipList === 'function') updateSidebarEquipList();
        if (typeof showToast === 'function') showToast(`Espelhado (${newIds.length})`);
    }

    // ---- Zoom controls ----
    zoomTo(level) {
        const rect = this.svg.getBoundingClientRect();
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        const newZoom = Math.min(3, Math.max(0.2, level));
        this.pan.x = cx - (cx - this.pan.x) * (newZoom / this.zoom);
        this.pan.y = cy - (cy - this.pan.y) * (newZoom / this.zoom);
        this.zoom = newZoom;
        this._updateTransform();
        this._updateGridVisibility();
        if (this.onZoomChange) this.onZoomChange(this.zoom);
    }

    zoomIn() { this.zoomTo(this.zoom * 1.2); }
    zoomOut() { this.zoomTo(this.zoom / 1.2); }

    // ---- Serialization ----
    toJSON() {
        return {
            components: this.components.map(c => ({ id: c.id, type: c.type, x: c.x, y: c.y, props: { ...c.props } })),
            connections: this.connections.map(c => ({ id: c.id, from: { ...c.from }, to: { ...c.to }, style: c.style })),
            pan: { ...this.pan },
            zoom: this.zoom,
            nextId: this.nextId,
        };
    }

    fromJSON(data) {
        if (!data) return;
        this.components = (data.components || []).map(c => ({ ...c, props: { ...c.props } }));
        this.connections = (data.connections || []).map(c => ({ ...c, from: { ...c.from }, to: { ...c.to } }));
        this.pan = data.pan || { x: 0, y: 0 };
        this.zoom = data.zoom || 1;
        this.nextId = data.nextId || this.components.length + this.connections.length + 1;
        this.selectedId = null;
        this._updateTransform();
        this._renderAll();
    }

    // ---- Drop from palette ----
    handleDrop(type, clientX, clientY) {
        const rect = this.svg.getBoundingClientRect();
        const x = (clientX - rect.left - this.pan.x) / this.zoom;
        const y = (clientY - rect.top - this.pan.y) / this.zoom;
        const snapped = this._snap(x, y);
        return this.addComponent(type, snapped.x, snapped.y);
    }

    // ---- Center view ----
    centerView() {
        const cw = this.container.clientWidth || this.svg.clientWidth || 800;
        const ch = this.container.clientHeight || this.svg.clientHeight || 600;

        if (!this.components.length) {
            this.pan = { x: 0, y: 0 };
            this.zoom = 1;
        } else {
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            this.components.forEach(c => {
                minX = Math.min(minX, c.x);
                minY = Math.min(minY, c.y);
                maxX = Math.max(maxX, c.x + NODE_SIZE);
                maxY = Math.max(maxY, c.y + NODE_SIZE + 20); // +20 for label below
            });
            const contentW = maxX - minX + 120;
            const contentH = maxY - minY + 120;
            const fitZoom = Math.min(cw / contentW, ch / contentH);
            // Piso 0.15 (era 0.4): diagrama largo precisa caber numa tela ~360px.
            this.zoom = Math.max(0.15, Math.min(1.5, fitZoom));
            const centerX = (minX + maxX) / 2;
            const centerY = (minY + maxY) / 2;
            this.pan.x = cw / 2 - centerX * this.zoom;
            this.pan.y = ch / 2 - centerY * this.zoom;
        }
        this._updateTransform();
        this._updateGridVisibility();
        if (this.onZoomChange) this.onZoomChange(this.zoom);
    }

    // ---- Fullscreen toggle ----
    toggleFullscreen() {
        if (!document.fullscreenElement) {
            this.container.closest('.diagram-wrapper')?.requestFullscreen?.() ||
            this.container.requestFullscreen?.();
        } else {
            document.exitFullscreen?.();
        }
    }

    destroy() {
        this._themeObserver?.disconnect();
        this.stopSimulation();
    }

    // ================================================================
    // SIMULATION MODE - animated data flow visualization
    // ================================================================
    startSimulation() {
        if (this._simRunning) return;
        this._simRunning = true;

        // Create simulation overlay layer (above connections, below labels)
        if (!this._simGroup) {
            this._simGroup = svgEl('g');
            this._simGroup.setAttribute('class', 'sim-layer');
            // Insert after connections, before components
            this.mainGroup.insertBefore(this._simGroup, this.labelsGroup);
        }
        this._simGroup.innerHTML = '';
        this._simParticles = [];
        this._simStep = 0;

        // Build the data flow sequence from topology
        this._simFlows = this._buildSimFlows();
        this._simCycleTime = 0;
        this._simLastTime = performance.now();

        // Add glow filter for particles
        if (!this.svg.querySelector('#simGlow')) {
            const defs = this.svg.querySelector('defs') || svgEl('defs');
            if (!defs.parentNode) this.svg.insertBefore(defs, this.svg.firstChild);
            defs.innerHTML += `
                <filter id="simGlow" x="-50%" y="-50%" width="200%" height="200%">
                    <feGaussianBlur stdDeviation="3" result="blur"/>
                    <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
                </filter>
                <radialGradient id="simPulse" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stop-color="#3B82F6" stop-opacity="0.6"/>
                    <stop offset="100%" stop-color="#3B82F6" stop-opacity="0"/>
                </radialGradient>`;
        }

        this._simRAF = requestAnimationFrame((t) => this._simTick(t));
    }

    stopSimulation() {
        this._simRunning = false;
        if (this._simRAF) cancelAnimationFrame(this._simRAF);
        if (this._simGroup) this._simGroup.innerHTML = '';
        // Remove component pulse effects
        this.componentsGroup.querySelectorAll('.sim-pulse').forEach(el => el.remove());
        this._simParticles = [];
    }

    _buildSimFlows() {
        // Find TON controllers and build sequential data flow
        const tons = this.components.filter(c => !!TON_CAPS[c.type]);
        const flows = [];

        for (const ton of tons) {
            // Find connected devices via BFS
            const devices = [];
            const visited = new Set([ton.id]);
            const queue = [ton.id];

            while (queue.length) {
                const curId = queue.shift();
                const neighbors = this.connections
                    .filter(c => c.from.componentId === curId || c.to.componentId === curId)
                    .map(c => c.from.componentId === curId
                        ? { id: c.to.componentId, conn: c }
                        : { id: c.from.componentId, conn: c });

                for (const n of neighbors) {
                    if (visited.has(n.id)) continue;
                    visited.add(n.id);
                    const comp = this.components.find(c => c.id === n.id);
                    if (!comp) continue;
                    const def = COMPONENT_TYPES[comp.type];
                    if (def?.category === 'device') {
                        devices.push({ comp, conn: n.conn });
                    }
                    if (def?.category !== 'controller') queue.push(n.id);
                }
            }

            // Find path from TON to router/wifi
            const router = this._findConnectedByType(ton.id, 'wifi_router');
            // Find path from router to broker
            const broker = router ? this._findConnectedByType(router.comp.id, 'mqtt_broker') : null;

            // Build full pipeline per device: REQ → RES → WiFi → MQTT
            const pathToRouter = router ? this._getConnectionPath(ton.id, router.comp.id) : null;
            const pathToBroker = (router && broker) ? this._getConnectionPath(router.comp.id, broker.comp.id) : null;

            for (const dev of devices) {
                const pathToDevice = this._getConnectionPath(ton.id, dev.comp.id);
                if (!pathToDevice) continue;
                const pathFromDevice = [...pathToDevice].reverse().map(s => ({ ...s, reverse: !s.reverse }));

                const steps = [
                    { segments: pathToDevice, color: '#3B82F6', label: 'REQ', pulseComp: ton.id, targetComp: dev.comp.id },
                    { segments: pathFromDevice, color: '#10B981', label: 'RES', pulseComp: dev.comp.id, targetComp: ton.id },
                ];
                if (pathToRouter) {
                    steps.push({ segments: pathToRouter, color: '#06B6D4', label: 'WiFi', pulseComp: ton.id, targetComp: router.comp.id });
                }
                if (pathToBroker) {
                    steps.push({ segments: pathToBroker, color: '#F97316', label: 'MQTT', pulseComp: router.comp.id, targetComp: broker.comp.id });
                }
                flows.push({ type: 'pipeline', steps });
            }
        }

        return flows;
    }

    _findConnectedByType(fromId, targetType) {
        const visited = new Set([fromId]);
        const queue = [fromId];
        while (queue.length) {
            const curId = queue.shift();
            const neighbors = this.connections
                .filter(c => c.from.componentId === curId || c.to.componentId === curId)
                .map(c => c.from.componentId === curId ? c.to.componentId : c.from.componentId);
            for (const nId of neighbors) {
                if (visited.has(nId)) continue;
                visited.add(nId);
                const comp = this.components.find(c => c.id === nId);
                if (!comp) continue;
                if (comp.type === targetType) return { comp };
                queue.push(nId);
            }
        }
        return null;
    }

    _getConnectionPath(fromId, toId) {
        // BFS to find path of connection segments
        const visited = new Set([fromId]);
        const queue = [{ id: fromId, path: [] }];
        while (queue.length) {
            const { id: curId, path } = queue.shift();
            const conns = this.connections.filter(c =>
                c.from.componentId === curId || c.to.componentId === curId
            );
            for (const conn of conns) {
                const otherId = conn.from.componentId === curId ? conn.to.componentId : conn.from.componentId;
                if (visited.has(otherId)) continue;
                visited.add(otherId);

                const fromComp = this.components.find(c => c.id === conn.from.componentId);
                const toComp = this.components.find(c => c.id === conn.to.componentId);
                if (!fromComp || !toComp) continue;

                const isForward = conn.from.componentId === curId;
                const from = this._getPortPos(fromComp, conn.from.port);
                const to = this._getPortPos(toComp, conn.to.port);
                const pathD = this._calcRoute(from, conn.from.port, to, conn.to.port);

                const segment = { pathD, reverse: !isForward, conn };
                const newPath = [...path, segment];

                if (otherId === toId) return newPath;
                const comp = this.components.find(c => c.id === otherId);
                const def = comp ? COMPONENT_TYPES[comp.type] : null;
                if (def && def.category !== 'controller') {
                    queue.push({ id: otherId, path: newPath });
                }
            }
        }
        return null;
    }

    _simTick(time) {
        if (!this._simRunning) return;

        const dt = time - this._simLastTime;
        this._simLastTime = time;
        this._simCycleTime += dt;

        const DUR = 800;             // ms for a particle to travel one step
        const STEP_GAP = 100;        // ms gap between steps in same pipeline
        const PIPELINE_STAGGER = 250; // ms offset between device pipelines
        const pipelines = this._simFlows;

        if (pipelines.length === 0) {
            this._simRAF = requestAnimationFrame((t) => this._simTick(t));
            return;
        }

        // Calculate total cycle duration
        const maxSteps = Math.max(...pipelines.map(p => p.steps?.length || 0));
        const pipelineDur = maxSteps * DUR + (maxSteps - 1) * STEP_GAP;
        const lastPipelineStart = (pipelines.length - 1) * PIPELINE_STAGGER;
        const totalCycle = lastPipelineStart + pipelineDur + 1200;
        const cyclePos = this._simCycleTime % totalCycle;

        // Clear
        this._simGroup.innerHTML = '';
        this.componentsGroup.querySelectorAll('.sim-pulse').forEach(el => el.remove());

        // Render each pipeline
        for (let i = 0; i < pipelines.length; i++) {
            const pipeline = pipelines[i];
            if (!pipeline.steps) continue;
            const pipeStart = i * PIPELINE_STAGGER;

            for (let s = 0; s < pipeline.steps.length; s++) {
                const stepStart = pipeStart + s * (DUR + STEP_GAP);
                const elapsed = cyclePos - stepStart;
                if (elapsed < 0 || elapsed > DUR) continue;
                this._drawFlowParticle(pipeline.steps[s], elapsed / DUR);
            }
        }

        this._simRAF = requestAnimationFrame((t) => this._simTick(t));
    }

    _drawFlowParticle(flow, progress) {
        const segs = flow.segments;
        if (!segs || !segs.length) return;
        const totalSegments = segs.length;

        // Pulse source
        if (flow.pulseComp) {
            this._addCompPulse(flow.pulseComp, flow.color, progress < 0.3 ? progress / 0.3 : 1);
        }
        // Pulse target on arrival
        if (flow.targetComp && progress > 0.85) {
            this._addCompPulse(flow.targetComp, flow.color, (progress - 0.85) / 0.15);
        }

        // Trail particles
        for (let pi = 0; pi < 3; pi++) {
            const pProgress = Math.max(0, Math.min(1, progress - pi * 0.1));
            if (pProgress <= 0) continue;
            const opacity = pi === 0 ? 1 : 0.5 - pi * 0.15;
            const radius = pi === 0 ? 5 : 3;

            const segFloat = pProgress * totalSegments;
            const segIdx = Math.min(Math.floor(segFloat), totalSegments - 1);
            const segProg = segFloat - segIdx;

            const seg = segs[segIdx];
            const pos = this._getPointOnPath(seg.pathD, seg.reverse ? 1 - segProg : segProg);
            if (!pos) continue;

            this._simGroup.appendChild(svgEl('circle', {
                cx: pos.x, cy: pos.y, r: radius + 4,
                fill: flow.color, opacity: opacity * 0.3, filter: 'url(#simGlow)'
            }));
            this._simGroup.appendChild(svgEl('circle', {
                cx: pos.x, cy: pos.y, r: radius,
                fill: flow.color, opacity: opacity,
            }));
        }

        // Label
        const segFloat = progress * totalSegments;
        const segIdx = Math.min(Math.floor(segFloat), totalSegments - 1);
        const segProg = segFloat - segIdx;
        const seg = segs[segIdx];
        const leadPos = this._getPointOnPath(seg.pathD, seg.reverse ? 1 - segProg : segProg);
        if (leadPos) {
            const label = svgEl('text', {
                x: leadPos.x, y: leadPos.y - 12, 'text-anchor': 'middle',
                fill: flow.color, 'font-size': '9', 'font-weight': '700',
                'font-family': 'system-ui, sans-serif', opacity: '0.9'
            });
            label.textContent = flow.label;
            this._simGroup.appendChild(label);
        }
    }

    _addCompPulse(compId, color, intensity) {
        const comp = this.components.find(c => c.id === compId);
        if (!comp) return;
        const g = this.componentsGroup.querySelector(`[data-id="${compId}"]`);
        if (!g) return;

        const s = NODE_SIZE;
        const pulse = svgEl('rect', {
            x: '-4', y: '-4', width: s + 8, height: s + 8, rx: '14',
            fill: 'none', stroke: color,
            'stroke-width': '2',
            opacity: String(intensity * 0.7),
        });
        pulse.classList.add('sim-pulse');
        g.appendChild(pulse);
    }

    _getPointOnPath(pathD, t) {
        // Parse path and interpolate position at t (0-1)
        const commands = pathD.match(/[ML][^ML]*/g);
        if (!commands) return null;

        const points = commands.map(cmd => {
            const nums = cmd.trim().substring(1).split(/[,\s]+/).map(Number);
            return { x: nums[0], y: nums[1] };
        });

        if (points.length < 2) return points[0] || null;

        // Calculate total length
        let totalLen = 0;
        const segments = [];
        for (let i = 1; i < points.length; i++) {
            const dx = points[i].x - points[i - 1].x;
            const dy = points[i].y - points[i - 1].y;
            const len = Math.sqrt(dx * dx + dy * dy);
            segments.push({ from: points[i - 1], to: points[i], len });
            totalLen += len;
        }

        if (totalLen === 0) return points[0];

        const targetLen = t * totalLen;
        let accumulated = 0;
        for (const seg of segments) {
            if (accumulated + seg.len >= targetLen || seg === segments[segments.length - 1]) {
                const segT = seg.len === 0 ? 0 : (targetLen - accumulated) / seg.len;
                return {
                    x: seg.from.x + (seg.to.x - seg.from.x) * Math.min(1, segT),
                    y: seg.from.y + (seg.to.y - seg.from.y) * Math.min(1, segT),
                };
            }
            accumulated += seg.len;
        }
        return points[points.length - 1];
    }
}
