/**
 * IoT NexOn - Base Firmware Template TON-V2
 * FORK do iot-firmware-base.v2.js para a placa TON-V2 (SCH-TON-v1b, 2026-07).
 * ESP32-S3-WROOM-1-N8R2 (board: lolin_s3) — mesmo MCU da v1.
 *
 * Diferenças vs v1: 8 DIN (MCP 0x26 GP0-GP7) · 8 relés (MCP 0x27 GP0-GP7,
 * bobina 5V) · PCA9685@0x42 com 8 PWM AO3400 (X88) · ADC divisor 7.67 ·
 * 2 entradas 4-20mA (AN_C, X77) · entrada SU+ (IO48/X14) · LoRa M0/M1 em GND
 * (módulo pré-configurado) · OTA com checagem de target_mac.
 * Consumido SOMENTE pelo FirmwareGeneratorTonV2. NÃO tocar o base da v1.
 */

var FIRMWARE_BASE_TON_V2 = {

// ================================================================
// platformio.ini
// ================================================================
'platformio.ini': `; ==============================================================================
; TON - Gerado pelo NexOn IoT
; ESP32-S3-WROOM-1-N8R2
; ==============================================================================

[env:ton]
platform = espressif32
board = lolin_s3
framework = arduino

monitor_speed = 115200
upload_speed = 921600

board_upload.use_1200bps_touch = true
board_upload.wait_for_upload_port = true
board_build.arduino.memory_type = qio_qspi

; Particionamento com 2 slots OTA (app0/app1) + SPIFFS
; Necessario para que Update.h possa gravar em partition nao-ativa
board_build.partitions = default_8MB.csv

lib_deps =
    adafruit/Adafruit MCP23017 Arduino Library@^2.3.2
    adafruit/Adafruit BusIO@^1.16.1
    adafruit/Adafruit PWM Servo Driver Library@^3.0.2
    knolleary/PubSubClient@^2.8
    4-20ma/ModbusMaster@^2.0.1
    bblanchon/ArduinoJson@^7
    arduino-libraries/Ethernet@^2.0.2

build_flags =
    -DCORE_DEBUG_LEVEL=3
    -DBOARD_HAS_PSRAM=0
    -DCONFIG_SPIRAM_MODE_OCT=0
    -DARDUINO_USB_CDC_ON_BOOT=1
`,

// ================================================================
// include/hal.h — Pinagem fixa TON-V2 (SCH-TON-v1b)
// Extraída do esquemático 2026-07-21; validar em bancada no bring-up
// ================================================================
'include/hal.h': `#ifndef HAL_H
#define HAL_H

// USB nativo
#define USB_DN              19
#define USB_DP              20

// I2C
#define I2C_SDA             4
#define I2C_SCL             5

// SPI1 - SD Card (SPI3_HOST, zona MSPI)
#define SPI1_MOSI_PIN       35
#define SPI1_MISO_PIN       37
#define SPI1_SCLK_PIN       36
#define SD_CS               38

// SPI2 - W5500 Ethernet
#define SPI2_MOSI_PIN       11
#define SPI2_MISO_PIN       13
#define SPI2_SCLK_PIN       12
#define W5500_CS            10
#define W5500_RST           14

// UART1 (RS485)
#define UART1_TX            18
#define UART1_RX            17

// UART2 (LoRa)
#define UART2_TX            16
#define UART2_RX            15

// RS485 direction
#define RS485_DIR           8

// LoRa E220
#define LORA_AUX            47

// Transistor outputs (BC817)
#define TR1                 1
#define TR2                 2
#define TR3                 42
#define TR4                 41

// Analog inputs (divisor 22K/3K3 = 7.67x na V2)
#define AN1                 6
#define AN2                 7

// Entradas 4-20mA (shunt 165R + polyfuse -> X77). ATENCAO: IO39/40 NAO tem
// ADC no ESP32-S3 (ADC1=GPIO1-10, ADC2=GPIO11-20) — leitura analogica
// pendente de revisao de hardware; caminho de codigo pronto (decisao 2026-07-21).
#define AN_C1               40
#define AN_C2               39

// Entrada de supervisao SU+ (contato seco X14, pull-up 3V3 externo + TVS)
#define SU_PIN              48

// IO46 (PWM da v1 via AOD7N65) esta LIVRE na V2 — PWM agora e' o PCA9685.

#endif
`,

// ================================================================
// include/inputs.h
// ================================================================
'include/inputs.h': `#ifndef INPUTS_H
#define INPUTS_H
#include <stdint.h>

bool inputs_init();
void inputs_scan();
uint8_t inputs_get_state();
bool inputs_changed();

// SU+ (entrada de supervisao, contato seco X14 -> IO48). Debounce proprio,
// escaneado junto com inputs_scan().
bool su_get_state();
bool su_changed();

#endif
`,

// ================================================================
// src/inputs.cpp
// ================================================================
'src/inputs.cpp': `#include "inputs.h"
#include "hal.h"
#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_MCP23X08.h>

#define MCP_IN_ADDR  0x26
#define INPUT_COUNT  8

static Adafruit_MCP23X08 _mcp;
static bool _ok = false;
static uint8_t _state = 0;
static uint8_t _prev = 0;
static bool _changed = false;
static uint8_t _debounce[INPUT_COUNT] = {0};

// SU+ (IO48, contato seco)
static bool _su_state = false;
static bool _su_changed_f = false;
static uint8_t _su_deb = 0;
static void _su_scan();

bool inputs_init() {
    // V2: DIN1-8 = GP0-GP7 (SCH-TON-v1b). M0/M1 do LoRa estao em GND no PCB
    // (nao passam mais pelo MCP — GP6/GP7 viraram DIN7/DIN8).
    if (!_mcp.begin_I2C(MCP_IN_ADDR, &Wire)) return false;
    for (int i = 0; i < INPUT_COUNT; i++)
        _mcp.pinMode(i, INPUT_PULLUP);
    pinMode(SU_PIN, INPUT);   // pull-up 3V3 externo + TVS na placa
    _ok = true;
    return true;
}

void inputs_scan() {
    if (!_ok) return;
    uint8_t reading = 0;
    for (int i = 0; i < INPUT_COUNT; i++) {
        bool val = !_mcp.digitalRead(i);   // V2: DINn = GP(n-1)
        if (val == ((_state >> i) & 1)) {
            _debounce[i] = 0;
        } else {
            _debounce[i]++;
            if (_debounce[i] >= 3) {
                if (val) reading |= (1 << i);
                _debounce[i] = 0;
            } else {
                if ((_state >> i) & 1) reading |= (1 << i);
            }
            continue;
        }
        if (val) reading |= (1 << i);
    }
    _prev = _state;
    _state = reading;
    if (_state != _prev) _changed = true;
    _su_scan();
}

uint8_t inputs_get_state() { return _state; }
bool inputs_changed() { bool c = _changed; _changed = false; return c; }

static void _su_scan() {
    bool val = !digitalRead(SU_PIN);   // contato fechado (puxa p/ GND) = 1
    if (val == _su_state) { _su_deb = 0; return; }
    if (++_su_deb >= 3) { _su_state = val; _su_deb = 0; _su_changed_f = true; }
}

bool su_get_state() { return _su_state; }
bool su_changed() { bool c = _su_changed_f; _su_changed_f = false; return c; }
`,

// ================================================================
// include/relays.h
// ================================================================
'include/relays.h': `#ifndef RELAYS_H
#define RELAYS_H
#include <stdint.h>

bool relays_init();
void relay_set(uint8_t num, bool state);
void relays_all_on();
void relays_all_off();
uint8_t relays_get_state();
bool relay_get(uint8_t num);   // estado DESEJADO do rele num (1..N)
// Anti-travamento (C3/C4): confere os reles no I2C; true = sem controle dos reles.
bool relays_io_fault();
void relays_health_tick();
unsigned long relays_io_fault_ms();

#endif
`,

// ================================================================
// src/relays.cpp
// ================================================================
'src/relays.cpp': `#include "relays.h"
#include <Wire.h>
#include <Adafruit_MCP23X08.h>
#include "hal.h"
// Estado dos reles preservado em reinicio por SOFTWARE (watchdog, panic, reinicio automatico
// ou por comando): um reinicio da TON nao pode desligar um rele ligado por comando. Em
// queda de energia (power-on/brownout) tudo comeca desligado, como sempre. Projetos com
// posto/pivo/carregador NAO restauram (RELAYS_RESTORE_ON_SW_RESET 0): esses modulos
// comecam desligados por seguranca.
#include "config.h"
#include "blackbox.h"
#include <esp_system.h>
#include <esp_attr.h>
#ifndef RELAYS_RESTORE_ON_SW_RESET
#define RELAYS_RESTORE_ON_SW_RESET 0
#endif
RTC_NOINIT_ATTR static uint32_t _rtcRelMagic;
RTC_NOINIT_ATTR static uint8_t  _rtcRelState;

#define MCP_OUT_ADDR 0x27
#define RELAY_COUNT  8

static Adafruit_MCP23X08 _mcp;
static bool _ok = false;
static uint8_t _state = 0;

// ---- C3/C4 anti-travamento: rele VERIFICADO + recuperacao do barramento I2C ----
// Os dois MCP23008 (entradas 0x26, reles 0x27) dividem o I2C. Com SDA preso a lib nao
// trava, mas o rele fica no ultimo estado e a escrita "some". Agora toda escrita e'
// conferida (ACK + leitura do registrador GPIO); falhou -> libera o barramento (9 pulsos
// de clock + STOP), reinicializa os MCP e reaplica o estado DESEJADO. Sem sucesso ->
// relays_io_fault() = true (o posto bloqueia e pede reinicio; ver bomba.cpp).
uint32_t diag_i2c_resets = 0;
static bool _ioFault = false;
static unsigned long _lastHealth = 0;
static unsigned long _faultDesde = 0;   // reles sem controle desde (0 = ok)
static uint8_t _pinOf(uint8_t num) { return (uint8_t)(num - 1); }
static uint8_t _bitOf(uint8_t num) { return (uint8_t)(num - 1); }
// Le o LATCH de saida (OLAT, reg 0x0A do MCP23008): prova que a escrita chegou ao chip.
// Nao usa o nivel do pino (GPIO) para nao dar falso alarme por carga eletrica no rele.
static int _readOlat() {
    Wire.beginTransmission(MCP_OUT_ADDR);
    Wire.write((uint8_t)0x0A);
    if (Wire.endTransmission(false) != 0) return -1;
    if (Wire.requestFrom((uint8_t)MCP_OUT_ADDR, (uint8_t)1) != 1) return -1;
    return Wire.read();
}
static bool _conferir() {
    int olat = _readOlat();
    if (olat < 0) return false;
    uint8_t g = (uint8_t)olat;
    for (uint8_t n = 1; n <= RELAY_COUNT; n++) {
        bool quero = (_state >> _bitOf(n)) & 1;
        if ((bool)((g >> _pinOf(n)) & 1) != quero) return false;
    }
    return true;
}
static void _i2cBusClear() {
    Wire.end();
    pinMode(I2C_SDA, INPUT_PULLUP);
    pinMode(I2C_SCL, OUTPUT_OPEN_DRAIN);
    for (int i = 0; i < 9; i++) {           // um escravo segurando SDA solta com ate 9 clocks
        digitalWrite(I2C_SCL, LOW); delayMicroseconds(5);
        digitalWrite(I2C_SCL, HIGH); delayMicroseconds(5);
        if (digitalRead(I2C_SDA)) break;
    }
    pinMode(I2C_SDA, OUTPUT_OPEN_DRAIN);    // STOP: SDA sobe com SCL alto
    digitalWrite(I2C_SDA, LOW); delayMicroseconds(5);
    digitalWrite(I2C_SCL, HIGH); delayMicroseconds(5);
    digitalWrite(I2C_SDA, HIGH); delayMicroseconds(5);
    Wire.begin(I2C_SDA, I2C_SCL);
    Wire.setTimeOut(50);
}
extern bool inputs_init();
static bool _recuperar() {
    diag_i2c_resets++;
    bb_log("i2c: recuperando barramento/MCP");
    Serial.println("[I2C] escrita de rele nao conferiu - recuperando o barramento e os MCP");
    _i2cBusClear();
    inputs_init();                           // MCP de entradas (pull-ups) caso tenha resetado
    if (_mcp.begin_I2C(MCP_OUT_ADDR, &Wire)) {
        for (uint8_t n = 1; n <= RELAY_COUNT; n++) {
            _mcp.pinMode(_pinOf(n), OUTPUT);
            _mcp.digitalWrite(_pinOf(n), ((_state >> _bitOf(n)) & 1) ? HIGH : LOW);
        }
    }
    bool ok = _conferir();
    if (ok != !_ioFault) {
        _ioFault = !ok;
        if (!ok) _faultDesde = millis();
        Serial.println(ok ? "[I2C] reles de volta ao estado desejado" : "[I2C] FALHA: reles sem controle (io_falha)");
        bb_log(ok ? "i2c: reles recuperados" : "i2c: FALHA reles sem controle");
    }
    return ok;
}
bool relays_io_fault() { return _ioFault; }
// ms seguidos com os reles sem controle (0 = ok) — o pivo reinicia a TON se nao voltar
unsigned long relays_io_fault_ms() { return _ioFault ? millis() - _faultDesde : 0; }
// Chamar a cada volta do laco: confere os reles a cada 2 s (1 transacao I2C).
void relays_health_tick() {
    if (!_ok) return;
    if (millis() - _lastHealth < 2000UL) return;
    _lastHealth = millis();
    if (!_conferir()) _recuperar();
    else if (_ioFault) { _ioFault = false; Serial.println("[I2C] reles conferidos: ok"); }
}

bool relays_init() {
    Wire.setTimeOut(50);   // I2C morto nao pode custar 1 s por leitura (default do core)
    // V2: RL1-8 = GP0-GP7 (SCH-TON-v1b; na v1 era RL1-6 = GP1-GP6)
    if (!_mcp.begin_I2C(MCP_OUT_ADDR, &Wire)) return false;
    for (int i = 0; i < RELAY_COUNT; i++) {
        _mcp.pinMode(i, OUTPUT);
        _mcp.digitalWrite(i, LOW);
    }
    _ok = true;
#if RELAYS_RESTORE_ON_SW_RESET
    {
        esp_reset_reason_t r = esp_reset_reason();
        if (_rtcRelMagic == 0x52454C53UL && r != ESP_RST_POWERON && r != ESP_RST_BROWNOUT && _rtcRelState) {
            _state = _rtcRelState;
            for (uint8_t n = 1; n <= RELAY_COUNT; n++)
                if ((_state >> _bitOf(n)) & 1) _mcp.digitalWrite(_pinOf(n), HIGH);
            bb_log("reles restaurados apos reinicio (%02X)", (unsigned)_state);
        }
    }
#endif
    _rtcRelMagic = 0x52454C53UL; _rtcRelState = _state;
    return true;
}

void relay_set(uint8_t num, bool state) {
    if (!_ok || num < 1 || num > RELAY_COUNT) return;
    // estado DESEJADO primeiro: a recuperacao reaplica o que se quer, nao o que se leu
    if (state) _state |= (1 << _bitOf(num)); else _state &= ~(1 << _bitOf(num));
    _rtcRelState = _state;
    // Barramento em falha: NAO insiste aqui. Cada tentativa custa timeouts de I2C e, com varias
    // saidas reafirmadas por segundo, o laco travava (LoRa/MQTT surdos, desligar nao chegava —
    // bancada 12/11, rele do canhao). A recuperacao fica no relays_health_tick (1x a cada 2 s)
    // e reaplica o estado DESEJADO quando o barramento voltar.
    if (_ioFault) return;
    _mcp.digitalWrite(_pinOf(num), state ? HIGH : LOW);
    if (!_conferir()) _recuperar();
}

void relays_all_on() { for (int i = 1; i <= RELAY_COUNT; i++) relay_set(i, true); }
void relays_all_off() { for (int i = 1; i <= RELAY_COUNT; i++) relay_set(i, false); }
uint8_t relays_get_state() { return _state; }
bool relay_get(uint8_t num) { return num >= 1 && num <= RELAY_COUNT && ((_state >> _bitOf(num)) & 1); }
`,

// ================================================================
// include/outputs.h
// ================================================================
'include/outputs.h': `#ifndef OUTPUTS_H
#define OUTPUTS_H
#include <stdint.h>

void outputs_init();
void output_set(uint8_t num, bool state);
void outputs_all_on();
void outputs_all_off();
uint8_t outputs_get_state();

#endif
`,

// ================================================================
// src/outputs.cpp
// ================================================================
'src/outputs.cpp': `#include "outputs.h"
#include "hal.h"
#include <Arduino.h>

static const uint8_t _pins[] = { TR1, TR2, TR3, TR4 };
static uint8_t _state = 0;

void outputs_init() {
    for (int i = 0; i < 4; i++) {
        pinMode(_pins[i], OUTPUT);
        digitalWrite(_pins[i], LOW);
    }
}

void output_set(uint8_t num, bool state) {
    if (num < 1 || num > 4) return;
    digitalWrite(_pins[num - 1], state ? HIGH : LOW);
    if (state) _state |= (1 << (num-1)); else _state &= ~(1 << (num-1));
}

void outputs_all_on() { for (int i = 1; i <= 4; i++) output_set(i, true); }
void outputs_all_off() { for (int i = 1; i <= 4; i++) output_set(i, false); }
uint8_t outputs_get_state() { return _state; }
`,

// ================================================================
// include/adc.h
// ================================================================
'include/adc.h': `#ifndef ADC_H
#define ADC_H

void adc_init();
// channel: 1=AN1, 2=AN2 (mV apos divisor), 3=AN_C1, 4=AN_C2 (mV no shunt)
float adc_read_mv(int channel);
// Corrente de loop (mA) nas entradas 4-20mA: channel 3=AN_C1, 4=AN_C2
float adc_read_ma(int channel);

#endif
`,

// ================================================================
// src/adc.cpp
// ================================================================
'src/adc.cpp': `#include "adc.h"
#include "hal.h"
#include <Arduino.h>

#define ADC_DIVIDER 7.67   // V2: divisor 22K/3K3 (v1 era 8.01)

void adc_init() {
    analogReadResolution(12);
    analogSetPinAttenuation(AN1, ADC_11db);
    analogSetPinAttenuation(AN2, ADC_11db);
    // AN_C1/AN_C2 (4-20mA): IO39/40 NAO tem ADC no ESP32-S3 — nesta revisao
    // da placa a leitura retorna 0. Caminho mantido por decisao de 2026-07-21
    // ("tratar como AN1/AN2"); validar em bancada / proxima revisao.
}

float adc_read_mv(int channel) {
    int pin = (channel == 1) ? AN1
            : (channel == 2) ? AN2
            : (channel == 3) ? AN_C1
            : AN_C2;
    if (channel <= 2) return analogReadMilliVolts(pin) * ADC_DIVIDER;
    return analogReadMilliVolts(pin);   // AN_C: sem divisor (shunt 165R direto)
}

float adc_read_ma(int channel) {
    return adc_read_mv(channel) / 165.0f;   // shunt 165R: 20mA -> 3300mV
}
`,

// ================================================================
// include/pwm.h — 8 saidas PWM via PCA9685 (V2)
// ================================================================
'include/pwm.h': `#ifndef PWM_H
#define PWM_H
#include <stdint.h>

bool pwm_init();
// num = 1..8 (X88-1..8), pct = 0..100 (%). false se fora de faixa/sem chip.
bool pwm_set_percent(uint8_t num, uint8_t pct);
uint8_t pwm_get_percent(uint8_t num);

#endif
`,

// ================================================================
// src/pwm.cpp — PCA9685 @0x42, canais LED0-7 -> MOSFETs AO3400 (X88-1..8)
// O pino EXTCLK do chip recebe 25MHz externo mas NAO e' habilitado
// (MODE1.EXTCLK fica 0) — o oscilador interno de 25MHz da o mesmo resultado.
// ================================================================
'src/pwm.cpp': `#include "pwm.h"
#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>

#define PCA9685_ADDR 0x42
#define PWM_COUNT    8
#define PWM_FREQ     1000

static Adafruit_PWMServoDriver _pca(PCA9685_ADDR, Wire);
static bool _ok = false;
static uint8_t _pct[PWM_COUNT] = {0};

bool pwm_init() {
    if (!_pca.begin()) return false;
    _pca.setPWMFreq(PWM_FREQ);
    for (int i = 0; i < PWM_COUNT; i++) _pca.setPin(i, 0);
    _ok = true;
    return true;
}

bool pwm_set_percent(uint8_t num, uint8_t pct) {
    if (!_ok || num < 1 || num > PWM_COUNT) return false;
    if (pct > 100) pct = 100;
    _pct[num - 1] = pct;
    _pca.setPin(num - 1, (uint16_t)((4095UL * pct) / 100));
    return true;
}

uint8_t pwm_get_percent(uint8_t num) {
    if (num < 1 || num > PWM_COUNT) return 0;
    return _pct[num - 1];
}
`,

// ================================================================
// include/ota.h — OTA via MQTT + HTTP
// ================================================================
'include/ota.h': `#ifndef OTA_H
#define OTA_H
#include <stdint.h>

void ota_init();

// Processa um comando OTA recebido via MQTT (JSON: url, version, md5).
// Bloqueante: baixa o firmware, grava, reinicia.
void ota_handle_command(const char* payload);

// True durante o download/flash. loop() principal deve ceder tempo nesse estado.
bool ota_in_progress();

// ----- Rollback automático (proteção pós-OTA) -----
// Detecta no boot se o firmware atual está em estado PENDING_VERIFY
// (entrou agora via OTA e ainda não foi confirmado válido). Se sim,
// arma um contador interno de validação. Chamar UMA vez no setup().
void ota_check_pending_verify();

// Sinaliza uma execução saudável (chamar após cada mqtt_publish OK).
// Após N sinalizações consecutivas, marca a partição como válida e
// desliga o rollback. Se o firmware travar antes, no próximo reset
// o bootloader detecta PENDING_VERIFY e reverte para a partição anterior.
void ota_confirm_valid_if_needed();

#endif
`,

// ================================================================
// src/ota.cpp — Download HTTP + self-flash via Update.h
// Formato do payload:
//   { "url": "https://.../firmware.bin",
//     "version": "1.2.3",
//     "md5": "a3b1..." }
// Publica progresso em MQTT_TOPIC_BASE/ota/status (state, progress, msg).
// ================================================================
'src/ota.cpp': `#include "ota.h"
#include "config.h"
#include "blackbox.h"
#include "mqtt.h"
#include "eth.h"
#include <WiFi.h>
#include <Ethernet.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <Update.h>
#include <ArduinoJson.h>
#include <esp_task_wdt.h>
#include <esp_ota_ops.h>

static volatile bool _inProgress = false;

// Rollback automático: estado pós-boot
// Quantas publicações MQTT bem-sucedidas precisamos para declarar este
// firmware "válido" e cancelar o rollback do bootloader.
#ifndef OTA_VALIDATION_PUBS
#define OTA_VALIDATION_PUBS  3
#endif

static bool _otaPendingVerify  = false; // boot atual está em "trial"?
static int  _otaPostBootPubs   = 0;     // contador de publicações OK
static bool _otaConfirmedValid = false; // já marcou como válido?

static void _publishStatus(const char* state, int pct, const char* msg) {
    char topic[160];
    snprintf(topic, sizeof(topic), "%s/ota/status", MQTT_TOPIC_BASE);
    StaticJsonDocument<256> j;
    j["state"]    = state;
    j["progress"] = pct;
    j["version"]  = FIRMWARE_VERSION;
    j["device"]   = DEVICE_ID;
    if (msg) j["msg"] = msg;
    char payload[256];
    serializeJson(j, payload, sizeof(payload));
    mqtt_publish(topic, payload);
}

void ota_init() {
    _inProgress = false;
}

bool ota_in_progress() {
    return _inProgress;
}

// ----- HTTP GET manual via Client genérico (Ethernet/WiFi) -----
// HTTPClient da Arduino-ESP32 só aceita WiFiClient. Para Ethernet (W5500),
// implementamos GET HTTP/1.1 plain manualmente sobre Client&.
//
// Parse simplificado da URL: aceita "http://host[:port]/path".
// Retorna Content-Length lido dos headers (>0) ou -1 em erro.
struct UrlParts { String host; uint16_t port; String path; };
static bool _parseHttpUrl(const char* url, UrlParts& out) {
    if (strncmp(url, "http://", 7) != 0) return false;
    const char* p = url + 7;
    const char* slash = strchr(p, '/');
    String hostPort = slash ? String(p, slash - p) : String(p);
    out.path = slash ? String(slash) : String("/");
    int colon = hostPort.indexOf(':');
    if (colon >= 0) {
        out.host = hostPort.substring(0, colon);
        out.port = (uint16_t) hostPort.substring(colon + 1).toInt();
    } else {
        out.host = hostPort;
        out.port = 80;
    }
    return out.host.length() > 0;
}

// Lê uma linha (até \\n), descarta CR. Retorna false se timeout.
static bool _readLine(Client& c, String& line, unsigned long timeoutMs) {
    line = "";
    unsigned long start = millis();
    while (millis() - start < timeoutMs) {
        while (c.available()) {
            int ch = c.read();
            if (ch < 0) break;
            if (ch == '\\r') continue;
            if (ch == '\\n') return true;
            line += (char) ch;
            if (line.length() > 512) return true; // safety
        }
        delay(2);
    }
    return false;
}

// Faz GET via Client genérico, parseia headers, retorna Content-Length.
// Após retornar, o stream do client está posicionado no início do body.
static int _httpGet(Client& c, const UrlParts& u) {
    if (!c.connect(u.host.c_str(), u.port)) return -1;
    // Request line + headers mínimos
    c.print("GET "); c.print(u.path); c.println(" HTTP/1.1");
    c.print("Host: "); c.println(u.host);
    c.println("User-Agent: NexOn-OTA/1.0");
    c.println("Accept: */*");
    c.println("Connection: close");
    c.println();
    c.flush();

    // Status line
    String line;
    if (!_readLine(c, line, 15000)) return -1;
    int sp1 = line.indexOf(' ');
    int sp2 = line.indexOf(' ', sp1 + 1);
    if (sp1 < 0 || sp2 < 0) return -1;
    int status = line.substring(sp1 + 1, sp2).toInt();
    if (status != 200) return -1 - status;  // codifica status no retorno (negativo)

    // Headers
    int contentLength = -1;
    while (_readLine(c, line, 15000)) {
        if (line.length() == 0) break;  // fim dos headers
        line.toLowerCase();
        if (line.startsWith("content-length:")) {
            contentLength = line.substring(15).toInt();
        }
    }
    return contentLength;
}

// Streama o body do Client para Update.write em chunks de 1024 bytes.
// Reporta progresso via _publishStatus a cada 5% / 3s.
// Retorna true em sucesso, false em erro (e publica status apropriado).
static bool _streamToUpdate(Client& c, int total) {
    uint8_t buf[1024];
    size_t written = 0;
    int lastReport = -1;
    unsigned long lastProgressMs = 0;
    unsigned long lastDataMs = millis();

    while (c.connected() && written < (size_t) total) {
        esp_task_wdt_reset();
        size_t avail = c.available();
        if (avail) {
            size_t n = c.readBytes(buf, avail > sizeof(buf) ? sizeof(buf) : avail);
            if (Update.write(buf, n) != n) {
                _publishStatus("error", 0, Update.errorString());
                Update.abort();
                return false;
            }
            written += n;
            lastDataMs = millis();

            int pct = (int)((written * 100) / (size_t) total);
            unsigned long now = millis();
            if (pct != lastReport && (pct - lastReport >= 5 || now - lastProgressMs > 3000)) {
                lastReport = pct;
                lastProgressMs = now;
                _publishStatus("downloading", pct, nullptr);
                mqtt_loop();
            }
        } else {
            // Sem dados há 30s = stall
            if (millis() - lastDataMs > 30000) {
                _publishStatus("error", 0, "stream_stalled");
                return false;
            }
            delay(1);
        }
    }
    return written == (size_t) total;
}

// Compara target_mac (qualquer formato aa:bb:.. / aabb..) com o MAC STA local.
// Vazio/ausente = aceita (retrocompat com trigger antigo). Igual a lib ota_safety.
static bool _ota_mac_matches(const char* target_mac) {
    if (!target_mac || !target_mac[0]) return true;
    String mine = WiFi.macAddress();   // "AA:BB:CC:DD:EE:FF"
    char a[13], b[13]; int ai = 0, bi = 0;
    for (const char* p = mine.c_str(); *p && ai < 12; p++)
        if (isxdigit((unsigned char)*p)) a[ai++] = (char)tolower((unsigned char)*p);
    for (const char* p = target_mac; *p && bi < 12; p++)
        if (isxdigit((unsigned char)*p)) b[bi++] = (char)tolower((unsigned char)*p);
    a[ai] = 0; b[bi] = 0;
    return ai == 12 && bi == 12 && strcmp(a, b) == 0;
}

// NEXON-204: o broker ainda aceita qualquer cliente, entao o comando de OTA nao prova
// quem mandou. A TON so grava firmware dos artefatos do NexON e com MD5 (32 hex).
static bool _ota_url_permitida(const char* url) {
    static const char* const PREFIXOS[] = {
        "https://aupus-nexon-api.aupusenergia.com.br/iot-compile/artifacts/",
        "http://aupus-nexon-api.aupusenergia.com.br/iot-compile/artifacts/",
        "https://staging-nexon.aupusenergia.com.br/iot-compile/artifacts/",
        "http://staging-nexon.aupusenergia.com.br/iot-compile/artifacts/",
    };
    if (!url || strstr(url, "..") || strchr(url, '@') || strchr(url, '?') || strchr(url, '#')) return false;
    for (size_t i = 0; i < sizeof(PREFIXOS) / sizeof(PREFIXOS[0]); i++) {
        size_t n = strlen(PREFIXOS[i]);
        if (strncmp(url, PREFIXOS[i], n) == 0 && url[n]) return true;
    }
    return false;
}

static bool _ota_md5_valido(const char* md5) {
    if (!md5 || strlen(md5) != 32) return false;
    for (const char* p = md5; *p; p++) if (!isxdigit((unsigned char)*p)) return false;
    return true;
}

void ota_handle_command(const char* payload) {
    if (_inProgress) {
        _publishStatus("error", 0, "already_in_progress");
        return;
    }
    if (!payload || !*payload) return;

    StaticJsonDocument<512> doc;
    DeserializationError err = deserializeJson(doc, payload);
    if (err) { _publishStatus("error", 0, "invalid_json"); return; }

    const char* url            = doc["url"]     | (const char*)nullptr;
    const char* target_version = doc["version"] | "";
    const char* md5            = doc["md5"]     | "";
    const char* target_mac     = doc["target_mac"] | "";

    if (!url) { _publishStatus("error", 0, "missing_url"); return; }
    if (!_ota_url_permitida(url)) { _publishStatus("error", 0, "url_not_allowed"); return; }
    if (!_ota_md5_valido(md5)) { _publishStatus("error", 0, "md5_required"); return; }
    // V2: dupla checagem de destino — ignora OTA retained/residual de outro board
    if (!_ota_mac_matches(target_mac)) {
        Serial.printf("[OTA] Ignorado: target_mac=%s nao e' este device\\n", target_mac);
        _publishStatus("skipped", 0, "target_mac_mismatch");
        return;
    }
    if (target_version[0] && strcmp(target_version, FIRMWARE_VERSION) == 0) {
        _publishStatus("skipped", 0, "already_on_version");
        return;
    }

    _inProgress = true;
    _publishStatus("downloading", 0, url);
    mqtt_loop();
    esp_task_wdt_reset();

    // Detecta interface ativa. Quando o TON está em Ethernet (W5500),
    // HTTPClient do Arduino-ESP32 NÃO aceita EthernetClient (overload
    // só existe para WiFiClient), então fazemos HTTP plain manual.
    // Em qualquer caminho a integridade é validada pelo MD5 abaixo.
    bool ethActive  = eth_link_up() && eth_has_ip();
    bool wifiActive = (WiFi.status() == WL_CONNECTED);
    Serial.printf("[OTA] interfaces: eth=%s wifi=%s\\n",
                  ethActive  ? "active" : "off",
                  wifiActive ? "active" : "off");

    int total = -1;
    bool ok = false;

    if (ethActive) {
        // ===== Caminho Ethernet: HTTP plain manual via EthernetClient =====
        // Converte https:// → http:// (W5500 não tem TLS confiável)
        String effUrl = url;
        if (strncmp(url, "https://", 8) == 0) {
            effUrl = String("http://") + (url + 8);
            Serial.printf("[OTA] Ethernet sem TLS — usando %s\\n", effUrl.c_str());
        }
        UrlParts parts;
        if (!_parseHttpUrl(effUrl.c_str(), parts)) {
            _publishStatus("error", 0, "url_parse_failed");
            _inProgress = false; return;
        }

        EthernetClient ethC;  // socket próprio (separado do MQTT)
        ethC.setTimeout(15000);
        total = _httpGet(ethC, parts);
        esp_task_wdt_reset();
        if (total < 0) {
            char m[32]; snprintf(m, sizeof(m), "eth_http_%d", total);
            _publishStatus("error", 0, m);
            ethC.stop(); _inProgress = false; return;
        }
        if (total == 0) {
            _publishStatus("error", 0, "no_content_length");
            ethC.stop(); _inProgress = false; return;
        }

        if (!Update.begin(total)) {
            _publishStatus("error", 0, Update.errorString());
            ethC.stop(); _inProgress = false; return;
        }
        esp_task_wdt_reset();
        if (md5[0]) Update.setMD5(md5);

        ok = _streamToUpdate(ethC, total);
        ethC.stop();
    } else {
        // ===== Caminho WiFi: HTTPClient como antes =====
        HTTPClient http;
        http.setTimeout(60000);
        http.setConnectTimeout(15000);

        bool isHttps = (strncmp(url, "https://", 8) == 0);
        WiFiClientSecure secureClient;
        WiFiClient plainWifi;

        bool beginOk;
        if (isHttps) {
            // TODO: pinar CA Let's Encrypt em produção (substituir setInsecure)
            secureClient.setInsecure();
            beginOk = http.begin(secureClient, url);
        } else {
            beginOk = http.begin(plainWifi, url);
        }
        if (!beginOk) {
            _publishStatus("error", 0, "http_begin_failed");
            _inProgress = false; return;
        }
        esp_task_wdt_reset();

        int code = http.GET();
        esp_task_wdt_reset();
        if (code != 200) {
            char m[48]; snprintf(m, sizeof(m), "http_%d", code);
            _publishStatus("error", 0, m);
            http.end(); _inProgress = false; return;
        }
        total = http.getSize();
        if (total <= 0) {
            _publishStatus("error", 0, "no_content_length");
            http.end(); _inProgress = false; return;
        }
        if (!Update.begin(total)) {
            _publishStatus("error", 0, Update.errorString());
            http.end(); _inProgress = false; return;
        }
        esp_task_wdt_reset();
        if (md5[0]) Update.setMD5(md5);

        // HTTPClient retorna o stream genérico via getStream() (Stream&)
        ok = _streamToUpdate(http.getStream(), total);
        http.end();
    }

    if (!ok) {
        // _streamToUpdate já publicou o status de erro
        _inProgress = false;
        return;
    }

    if (!Update.end(true)) {
        _publishStatus("error", 0, Update.errorString());
        _inProgress = false; return;
    }

    _publishStatus("success", 100, "rebooting");
    mqtt_loop();
    delay(500);
    bb_marcar_reinicio("ota");
    ESP.restart();
}

// ================================================================
// Rollback automático
// ================================================================
// Chamar UMA vez no setup() — antes de iniciar WiFi/MQTT já é OK,
// pois lê apenas a partição em execução (não depende de rede).
void ota_check_pending_verify() {
    const esp_partition_t* running = esp_ota_get_running_partition();
    esp_ota_img_states_t state;
    if (esp_ota_get_state_partition(running, &state) == ESP_OK) {
        if (state == ESP_OTA_IMG_PENDING_VERIFY) {
            _otaPendingVerify = true;
            _otaPostBootPubs  = 0;
            Serial.println("[OTA] Boot pos-update: aguardando validacao...");
        } else {
            _otaConfirmedValid = true;  // estado normal — nada a confirmar
        }
    }
}

// Chamar após cada publicação MQTT bem-sucedida (telemetria/status).
// Após N publicações OK, marca a partição como válida e cancela o
// rollback automático do bootloader.
void ota_confirm_valid_if_needed() {
    if (_otaConfirmedValid) return;
    if (!_otaPendingVerify)  return;
    _otaPostBootPubs++;
    if (_otaPostBootPubs >= OTA_VALIDATION_PUBS) {
        if (esp_ota_mark_app_valid_cancel_rollback() == ESP_OK) {
            _otaConfirmedValid = true;
            Serial.printf("[OTA] Firmware confirmado valido apos %d pubs OK — rollback cancelado\\n",
                          _otaPostBootPubs);
        } else {
            Serial.println("[OTA] WARN: falha ao marcar firmware valido");
        }
    }
}
`,

// ================================================================
// include/sd_buffer.h - Buffer offline em SD Card
// ================================================================
'include/sd_buffer.h': `#ifndef SD_BUFFER_H
#define SD_BUFFER_H
#include <stdint.h>

// Fila offline de mensagens MQTT no cartao SD (fila SEGMENTADA, rev. 2026-09-23).
// Fonte canonica: AupusNexOn/firmware-libs/sd_queue/ (testada no host: test_sd_queue.cpp).
// As bases V1 e V2 embutem uma COPIA identica (smoke confere byte a byte).

// Monta o cartao (2 tentativas) e prepara a fila. Retorna true se OK.
bool sd_buffer_init();
bool sd_buffer_ready();

// Guarda { topic, payload } no fim da fila. Chamado quando o MQTT falha.
bool sd_buffer_store(const char* topic, const char* payload);

// Drena a fila: publica no maximo max_send mensagens OU ~300 ms, o que vier primeiro.
// publish_fn: retorna true se publicou. Para na primeira falha (resto fica na fila).
// Retorna quantas mensagens sairam.
typedef bool (*sd_buffer_publish_fn)(const char* topic, const char* payload);
int sd_buffer_drain(sd_buffer_publish_fn publish_fn, int max_send);

// Mensagens pendentes. BARATO (contador em memoria; nunca varre o cartao no laco).
// Enquanto a contagem inicial nao termina, devolve o que ja contou (>=1 se houver fila).
int sd_buffer_pending();

// Manutencao nao-bloqueante: contagem inicial em fatias de ~20 ms e remontagem do
// cartao a cada 10 min quando ele falhou. Chamar a cada volta do laco.
void sd_buffer_tick();

// Estado para o diagnostico: "ok" | "sem_cartao" | "falha" ; mensagens descartadas por
// cartao cheio (as mais antigas).
const char* sd_buffer_state();
uint32_t sd_buffer_discarded();

// Grava o ponteiro de leitura se houver avanco nao salvo (chamar antes de reiniciar).
void sd_buffer_flush();

// Comando remoto "sd limpar confirmo": apaga a fila (e arquivos da versao antiga), zera o
// ponteiro e remonta o cartao. Resolve arquivo corrompido; NAO formata o cartao.
bool sd_buffer_wipe();

#endif
`,

// ================================================================
// src/sd_buffer.cpp - baseado no SUP_PRIME/EV-PD666_USR_MQTT
// Formato linha: "topic\\tpayload\\n"
// ================================================================
'src/sd_buffer.cpp': `// sd_buffer.cpp — fila offline de mensagens MQTT no cartao SD, SEGMENTADA.
//
// Por que (plano anti-travamento 2026-09-23, itens A1..A7):
//  - a versao antiga contava pendentes lendo o arquivo inteiro byte a byte (ate 5 MB) a cada
//    10 s e, para mandar 5 mensagens, regravava o arquivo inteiro: podia estourar o watchdog
//    (reinicio em loop) e uma queda de energia no meio corrompia a fila.
// Como funciona agora:
//  - mensagens vao para segmentos /q/NNNNNNNN.txt de ate SDQ_SEG_MAX bytes (so' append);
//  - um PONTEIRO de leitura (segmento, deslocamento) fica no NVS numa UNICA chave de 64 bits
//    (escrita atomica: queda de energia mantem o valor anterior);
//  - o ponteiro so' avanca DEPOIS do lote publicado e e' gravado a cada SDQ_SAVE_EVERY lotes
//    (ou no fim de um segmento, ou antes de reiniciar): poupa a flash; queda de energia pode
//    reenviar ate SDQ_SAVE_EVERY lotes, nunca perder (entrega "pelo menos uma vez");
//  - segmento lido ate o fim e' apagado so' depois do ponteiro avancar;
//  - linha incompleta (queda no meio da gravacao) e' descartada, nunca emendada na proxima;
//  - pendentes = contador em memoria; a contagem inicial roda em fatias (sd_buffer_tick);
//  - cartao cheio (SDQ_TOTAL_MAX) descarta o segmento MAIS ANTIGO;
//  - 3 falhas seguidas de abrir/gravar -> cartao marcado em falha, remonta a cada 10 min;
//  - o arquivo antigo /mqtt_buf.txt (ou .tmp) e' migrado para a fila no primeiro boot.
// Sem barra invertida, crase ou cifrao-chave neste arquivo: ele e' embutido literalmente
// num template JS das bases do gerador.

#include "sd_buffer.h"
#include <string.h>
#include <stdlib.h>
#include <stdio.h>

#ifdef SDQ_HOST
#include "sdq_host_shim.h"
#define SDQ_EVENT(m) ((void)0)
#else
#include "hal.h"
#include "diag.h"
#include <Arduino.h>
#include <SPI.h>
#include <SD.h>
#include <Preferences.h>
#include <esp_task_wdt.h>
#define SDQ_WDT() esp_task_wdt_reset()
#include "blackbox.h"
#define SDQ_EVENT(m) bb_log("%s", m)
#include <driver/gpio.h>
static SPIClass _spiSD(HSPI);

// Sondagem RAPIDA do cartao (CMD0 = GO_IDLE_STATE) antes do SD.begin. Sem cartao, o
// SD.begin da lib so' desiste depois de varios timeouts de ~6 s (TON V2 em bancada: 36 s
// tentando, task watchdog de 60 s estourou e a placa entrou em ciclo de reinicio).
// MISO com pull-up: sem cartao a linha fica em 1 (0xFF), nao flutuando. Cartao presente
// responde R1 (bit 7 = 0) em ate' 8 bytes.
static bool _sdProbe() {
    pinMode(SD_CS, OUTPUT);
    digitalWrite(SD_CS, HIGH);
    _spiSD.beginTransaction(SPISettings(400000, MSBFIRST, SPI_MODE0));
    for (int i = 0; i < 10; i++) _spiSD.transfer(0xFF);      // >= 74 clocks com CS alto
    digitalWrite(SD_CS, LOW);
    const uint8_t cmd0[6] = { 0x40, 0x00, 0x00, 0x00, 0x00, 0x95 };
    for (int i = 0; i < 6; i++) _spiSD.transfer(cmd0[i]);
    uint8_t r = 0xFF;
    for (int i = 0; i < 16 && (r & 0x80); i++) r = _spiSD.transfer(0xFF);
    digitalWrite(SD_CS, HIGH);
    _spiSD.transfer(0xFF);
    _spiSD.endTransaction();
    return (r & 0x80) == 0;
}

static bool _sdMountHw() {
    _spiSD.begin(SPI1_SCLK_PIN, SPI1_MISO_PIN, SPI1_MOSI_PIN, SD_CS);
    gpio_pullup_en((gpio_num_t)SPI1_MISO_PIN);
    bool tem = false;
    for (int t = 0; t < 3 && !tem; t++) { tem = _sdProbe(); if (!tem) delay(5); }
    if (!tem) return false;                                  // sem cartao: falha em milissegundos
    SDQ_WDT();
    bool ok = SD.begin(SD_CS, _spiSD, 8000000);
    SDQ_WDT();
    return ok;
}
static void _sdUnmountHw() { SD.end(); }
#endif

#ifndef SDQ_SLOW_FAIL_MS
#define SDQ_SLOW_FAIL_MS   3000UL
#endif
#ifndef SDQ_SEG_MAX
#define SDQ_SEG_MAX        65536UL             // bytes por segmento
#endif
#ifndef SDQ_TOTAL_MAX
#define SDQ_TOTAL_MAX      (8UL * 1024UL * 1024UL)   // teto total da fila no cartao
#endif
#define SDQ_DRAIN_BUDGET_MS 300UL
#define SDQ_TICK_BUDGET_MS  20UL
#define SDQ_REMOUNT_MS      600000UL           // cartao que funcionava e falhou
#define SDQ_REMOUNT_NOCARD_MS 3600000UL        // nunca montou desde o boot (sem cartao): 1x/h
#define SDQ_FAILS_TO_OFF    3
#define SDQ_LINE_MAX        1400
#define SDQ_DIR            "/q"
#define SDQ_SAVE_EVERY     3
#define SDQ_NL             ((char)10)
#define SDQ_TAB            ((char)9)

enum SdqState : uint8_t { SDQ_NOCARD = 0, SDQ_OK, SDQ_FAIL };

static SdqState _st = SDQ_NOCARD;
static bool     _ready = false;
static bool     _everMounted = false;
static uint32_t _rseg = 0, _roff = 0;      // ponteiro de leitura
static uint32_t _wseg = 0, _wsize = 0;     // segmento de escrita
static uint32_t _minSeg = 0;
static uint64_t _total = 0;                // bytes na fila (todos os segmentos)
static int32_t  _pend = 0;                 // pendentes (valido se !_rec)
static bool     _rec = false;              // contagem inicial em andamento
static uint32_t _recSeg = 0, _recOff = 0, _recEndSeg = 0, _recEndOff = 0;
static int32_t  _recCount = 0, _recDelta = 0;
static uint8_t  _fails = 0;
static unsigned long _lastMount = 0;
// Montagem que falhou DEVAGAR (> SDQ_SLOW_FAIL_MS): o barramento do SD nao responde (sem
// cartao numa placa cujo MISO nao fica em 1, ou defeito). Cada nova tentativa travaria o
// laco por dezenas de segundos → nao repete neste boot (nem a remontagem periodica).
static bool     _slowFail = false;
static uint32_t _discarded = 0;
static char     _line[SDQ_LINE_MAX + 1];
static uint8_t  _unsaved = 0;             // lotes com avanco ainda nao gravado no NVS

static void _path(uint32_t seg, char* out, size_t n) { snprintf(out, n, SDQ_DIR "/%08lu.txt", (unsigned long)seg); }

static void _loadPtr() {
    Preferences p;
    uint64_t v = 0;
    if (p.begin("sdq", true)) { v = p.getULong64("ptr", 0); p.end(); }
    _rseg = (uint32_t)(v >> 32); _roff = (uint32_t)(v & 0xFFFFFFFFULL);
}
static void _savePtr() {
    Preferences p;
    if (p.begin("sdq", false)) { p.putULong64("ptr", ((uint64_t)_rseg << 32) | (uint64_t)_roff); p.end(); }
}

static uint32_t _fileSize(const char* path) {
    File f = SD.open(path, FILE_READ);
    if (!f) return 0;
    uint32_t s = (uint32_t)f.size(); f.close(); return s;
}

// Lista /q: menor e maior segmento, bytes totais. false se a pasta nao abre.
static bool _scan(uint32_t* mn, uint32_t* mx, uint64_t* tot, bool* any) {
    *any = false; *mn = 0xFFFFFFFFUL; *mx = 0; *tot = 0;
    File d = SD.open(SDQ_DIR, FILE_READ);
    if (!d || !d.isDirectory()) return false;
    for (File e = d.openNextFile(); e; e = d.openNextFile()) {
        const char* nm = e.name();
        const char* b = strrchr(nm, '/'); b = b ? b + 1 : nm;
        char* end = nullptr;
        unsigned long seg = strtoul(b, &end, 10);
        if (end && end != b && strcmp(end, ".txt") == 0) {
            *any = true;
            if (seg < *mn) *mn = (uint32_t)seg;
            if (seg > *mx) *mx = (uint32_t)seg;
            *tot += (uint64_t)e.size();
        }
        e.close();
        SDQ_WDT();
    }
    d.close();
    return true;
}

static bool _segExists(uint32_t seg) { char p[32]; _path(seg, p, sizeof(p)); return SD.exists(p); }

// Proximo segmento existente depois de 'seg' (ate _wseg). Buracos vem de descarte.
static uint32_t _nextSeg(uint32_t seg) {
    uint32_t s = seg + 1;
    while (s < _wseg && !_segExists(s)) s++;
    return s;
}

static bool _hasData() {
    if (!_ready) return false;
    if (_rseg < _wseg) return true;
    return _rseg == _wseg && _roff < _wsize;
}

static void _startRecount() {
    _rec = true; _recSeg = _rseg; _recOff = _roff; _recEndSeg = _wseg; _recEndOff = _wsize;
    _recCount = 0; _recDelta = 0;
}

static void _markFail(const char* what) {
    diag_sd_write_errors++;
    if (++_fails >= SDQ_FAILS_TO_OFF && _ready) {
        Serial.printf("[SD-BUF] cartao em FALHA (%s x%u) - desativado, nova tentativa em 10 min", what, (unsigned)_fails);
        Serial.println();
        _ready = false; _st = SDQ_FAIL; diag_sd_available = false;
        _lastMount = millis();
        _sdUnmountHw();
        SDQ_EVENT("sd: cartao em falha, desativado");
    }
}

// Migra o arquivo da versao antiga. .tmp (sobra de drenagem interrompida) contem tudo.
static void _migrateLegacy(bool dirEmpty) {
    const char* src = nullptr;
    if (SD.exists("/mqtt_buf.tmp")) { src = "/mqtt_buf.tmp"; if (SD.exists("/mqtt_buf.txt")) SD.remove("/mqtt_buf.txt"); }
    else if (SD.exists("/mqtt_buf.txt")) src = "/mqtt_buf.txt";
    if (!src) return;
    char dst[32];
    uint32_t seg = dirEmpty ? 0 : _wseg + 1;
    _path(seg, dst, sizeof(dst));
    if (SD.rename(src, dst)) {
        Serial.printf("[SD-BUF] fila antiga migrada para %s", dst); Serial.println();
        if (dirEmpty) { _rseg = 0; _roff = 0; _savePtr(); }
    } else {
        Serial.println("[SD-BUF] falha ao migrar a fila antiga (mantida)");
    }
}

static bool _open() {
    unsigned long t0 = millis();
    bool ok = _sdMountHw();
    // 2a tentativa so' se a 1a falhou RAPIDO (contato/encaixe); falha lenta nao repete.
    if (!ok && millis() - t0 < SDQ_SLOW_FAIL_MS) { SDQ_WDT(); _sdUnmountHw(); ok = _sdMountHw(); }
    if (!ok) {
        if (millis() - t0 >= SDQ_SLOW_FAIL_MS) {
            _slowFail = true;
            SDQ_EVENT("sd: montagem lenta falhou, sem novas tentativas neste boot");
        }
        return false;
    }
    if (!SD.exists(SDQ_DIR)) SD.mkdir(SDQ_DIR);
    _loadPtr();
    uint32_t mn, mx; uint64_t tot; bool any;
    if (!_scan(&mn, &mx, &tot, &any)) return false;
    _wseg = any ? mx : _rseg;
    _migrateLegacy(!any);
    if (!_scan(&mn, &mx, &tot, &any)) return false;
    _total = tot;
    if (!any) {                                   // fila vazia
        _wseg = _rseg; _wsize = 0; _minSeg = _rseg;
    } else {
        _minSeg = mn;
        if (_rseg < mn) { _rseg = mn; _roff = 0; _savePtr(); }
        // Ponteiro alem do ultimo segmento: tudo foi lido; escrita continua no segmento do ponteiro.
        _wseg = (_rseg > mx) ? _rseg : mx;
        // restos ja' lidos (queda entre salvar o ponteiro e apagar): apaga
        for (uint32_t s = mn; s < _rseg; s++) {
            char p[32]; _path(s, p, sizeof(p));
            if (SD.exists(p)) { _total -= _fileSize(p); SD.remove(p); }
            SDQ_WDT();
        }
        char wp[32]; _path(_wseg, wp, sizeof(wp));
        _wsize = _fileSize(wp);
        // Linha incompleta no fim do segmento de escrita (queda no meio): nao emenda.
        if (_wsize > 0) {
            File f = SD.open(wp, FILE_READ);
            if (f) {
                f.seek(_wsize - 1);
                int c = f.read();
                f.close();
                if (c != SDQ_NL) { _wseg++; _wsize = 0; }
            }
        }
    }
    if (_rseg == _wseg && _roff > _wsize) _roff = _wsize;
    _ready = true; _everMounted = true; _st = SDQ_OK; _fails = 0;
    diag_sd_available = true;
    _startRecount();
    return true;
}

bool sd_buffer_init() {
    _lastMount = millis();
    if (!_open()) {
        Serial.println("[SD-BUF] Inicializacao falhou (sem cartao ou cartao com defeito)");
        _ready = false; _st = SDQ_FAIL; diag_sd_available = false;
        return false;
    }
    Serial.printf("[SD-BUF] OK - fila: leitura %lu:%lu, escrita %lu:%lu, %lu bytes",
                  (unsigned long)_rseg, (unsigned long)_roff, (unsigned long)_wseg,
                  (unsigned long)_wsize, (unsigned long)_total);
    Serial.println();
    return true;
}

bool sd_buffer_ready() { return _ready; }

const char* sd_buffer_state() {
    if (_st == SDQ_OK) return "ok";
    return _everMounted ? "falha" : "sem_cartao";
}

uint32_t sd_buffer_discarded() { return _discarded; }

// Conta linhas de um segmento a partir de 'off' (usado no descarte).
static int32_t _countLines(const char* path, uint32_t off) {
    File f = SD.open(path, FILE_READ);
    if (!f) return 0;
    f.seek(off);
    int32_t n = 0; uint8_t b[256];
    for (;;) {
        int r = f.read(b, sizeof(b));
        if (r <= 0) break;
        for (int i = 0; i < r; i++) if (b[i] == (uint8_t)SDQ_NL) n++;
    }
    f.close();
    return n;
}

static void _pendAdd(int32_t d) {
    if (_rec) _recDelta += d;
    else { _pend += d; if (_pend < 0) _pend = 0; }
}

// Cartao cheio: descarta o segmento mais antigo (o que esta sendo lido).
static bool _dropOldest() {
    if (_rseg >= _wseg) return false;
    char p[32]; _path(_rseg, p, sizeof(p));
    uint32_t sz = _fileSize(p);
    int32_t lines = _countLines(p, _roff);
    uint32_t old = _rseg;
    _rseg = _nextSeg(_rseg); _roff = 0;
    _savePtr();
    SD.remove(p);
    _total = (_total > sz) ? _total - sz : 0;
    _discarded += (uint32_t)lines;
    SDQ_EVENT("sd: cheio, descartou segmento antigo");
    if (_rec) _startRecount(); else _pendAdd(-lines);
    Serial.printf("[SD-BUF] cartao cheio: segmento %lu descartado (%ld mensagens antigas)", (unsigned long)old, (long)lines);
    Serial.println();
    return true;
}

bool sd_buffer_store(const char* topic, const char* payload) {
    if (!_ready) { diag_sd_write_errors++; return false; }
    size_t lt = strlen(topic), lp = strlen(payload), need = lt + lp + 2;
    if (need > SDQ_LINE_MAX) { diag_sd_write_errors++; Serial.println("[SD-BUF] mensagem grande demais, descartada"); return false; }
    if (_wsize >= SDQ_SEG_MAX) { _wseg++; _wsize = 0; }
    while (_total + need > SDQ_TOTAL_MAX && _dropOldest()) { SDQ_WDT(); }
    char p[32]; _path(_wseg, p, sizeof(p));
    File f = SD.open(p, FILE_APPEND);
    if (!f) { _markFail("abrir"); return false; }
    // Linha montada inteira e gravada numa unica chamada.
    memcpy(_line, topic, lt); _line[lt] = SDQ_TAB; memcpy(_line + lt + 1, payload, lp); _line[lt + 1 + lp] = SDQ_NL;
    size_t w = f.write((const uint8_t*)_line, need);
    f.close();
    if (w != need) {
        if (w > 0) { _wseg++; _wsize = 0; _total += w; }   // linha parcial: fecha o segmento
        _markFail("gravar");
        return false;
    }
    _fails = 0;
    _wsize += (uint32_t)need; _total += need;
    _pendAdd(1);
    diag_sd_writes++;
    return true;
}

int sd_buffer_pending() {
    if (!_hasData()) return 0;
    int32_t n = _rec ? (_recCount + _recDelta) : _pend;
    return n > 0 ? (int)n : 1;
}

void sd_buffer_tick() {
    unsigned long now = millis();
    if (!_ready) {
        if (_st == SDQ_FAIL && !_slowFail && now - _lastMount >= (_everMounted ? SDQ_REMOUNT_MS : SDQ_REMOUNT_NOCARD_MS)) {
            _lastMount = now;
            Serial.println("[SD-BUF] tentando remontar o cartao...");
            _sdUnmountHw();
            if (_open()) { Serial.println("[SD-BUF] cartao de volta"); SDQ_EVENT("sd: cartao remontado"); }
            else { _st = SDQ_FAIL; diag_sd_available = false; _sdUnmountHw(); }
        }
        return;
    }
    if (!_rec) return;
    // Contagem inicial em fatias: [ponteiro no inicio da contagem, fim da escrita naquele instante)
    unsigned long t0 = millis();
    while (millis() - t0 < SDQ_TICK_BUDGET_MS) {
        if (_recSeg > _recEndSeg || (_recSeg == _recEndSeg && _recOff >= _recEndOff)) {
            _rec = false; _pend = _recCount + _recDelta; if (_pend < 0) _pend = 0;
            Serial.printf("[SD-BUF] %ld mensagens pendentes na fila", (long)_pend); Serial.println();
            return;
        }
        char p[32]; _path(_recSeg, p, sizeof(p));
        File f = SD.open(p, FILE_READ);
        if (!f) { _recSeg = (_recSeg < _recEndSeg) ? _nextSeg(_recSeg) : _recEndSeg + 1; _recOff = 0; continue; }
        uint32_t lim = (_recSeg == _recEndSeg) ? _recEndOff : (uint32_t)f.size();
        f.seek(_recOff);
        uint8_t b[512];
        bool fim = false;
        while (millis() - t0 < SDQ_TICK_BUDGET_MS) {
            if (_recOff >= lim) { fim = true; break; }
            uint32_t want = lim - _recOff; if (want > sizeof(b)) want = sizeof(b);
            int r = f.read(b, want);
            if (r <= 0) { fim = true; break; }
            for (int i = 0; i < r; i++) if (b[i] == (uint8_t)SDQ_NL) _recCount++;
            _recOff += (uint32_t)r;
        }
        f.close();
        if (fim) {
            if (_recSeg < _recEndSeg) { _recSeg = _nextSeg(_recSeg); _recOff = 0; }
            else { _recSeg = _recEndSeg; _recOff = _recEndOff; }
        }
    }
}

int sd_buffer_drain(sd_buffer_publish_fn publish_fn, int max_send) {
    if (!publish_fn || !_hasData()) return 0;
    unsigned long t0 = millis();
    int limit = max_send > 0 ? max_send : 10;
    int sent = 0;
    bool moved = false, parar = false;
    while (!parar && sent < limit && millis() - t0 < SDQ_DRAIN_BUDGET_MS && _hasData()) {
        char p[32]; _path(_rseg, p, sizeof(p));
        File f = SD.open(p, FILE_READ);
        if (!f) {
            if (_rseg < _wseg) { _rseg = _nextSeg(_rseg); _roff = 0; moved = true; continue; }
            _markFail("ler"); break;
        }
        uint32_t size = (uint32_t)f.size();
        bool segFim = false;
        while (sent < limit && millis() - t0 < SDQ_DRAIN_BUDGET_MS) {
            SDQ_WDT();
            if (_roff >= size) { segFim = true; break; }
            f.seek(_roff);
            int r = f.read((uint8_t*)_line, SDQ_LINE_MAX);
            if (r <= 0) { segFim = true; break; }
            int nl = -1;
            for (int i = 0; i < r; i++) if (_line[i] == SDQ_NL) { nl = i; break; }
            if (nl < 0) {
                if (r >= SDQ_LINE_MAX) { _roff += (uint32_t)r; moved = true; continue; }   // lixo sem quebra: pula
                // Sem quebra no fim do arquivo = linha incompleta (queda no meio da gravacao).
                if (_rseg < _wseg) { _roff = size; moved = true; segFim = true; }
                else parar = true;   // segmento de escrita: nao consome
                break;
            }
            _line[nl] = 0;
            char* tab = strchr(_line, SDQ_TAB);
            if (!tab || tab == _line) { _roff += (uint32_t)nl + 1; moved = true; _pendAdd(-1); continue; }   // corrompida
            *tab = 0;
            if (!publish_fn(_line, tab + 1)) { parar = true; break; }
            _roff += (uint32_t)nl + 1; moved = true; sent++;
            diag_sd_resends++;
            _pendAdd(-1);
        }
        f.close();
        if (segFim && _rseg < _wseg) {
            uint32_t old = _rseg;
            _rseg = _nextSeg(_rseg); _roff = 0;
            _savePtr(); _unsaved = 0; moved = false; // ponteiro antes de apagar
            char op[32]; _path(old, op, sizeof(op));
            SD.remove(op);
            _total = (_total > size) ? _total - size : 0;
        } else if (segFim) {
            break;                                   // alcancou o fim da escrita
        }
    }
    if (moved && ++_unsaved >= SDQ_SAVE_EVERY) { _savePtr(); _unsaved = 0; }
    if (sent > 0) {
        Serial.printf("[SD-BUF] %d reenviadas (pendentes: %d)", sent, sd_buffer_pending());
        Serial.println();
    }
    return sent;
}

void sd_buffer_flush() {
    if (_unsaved && _ready) { _savePtr(); _unsaved = 0; }
}

bool sd_buffer_wipe() {
    if (!_ready) { _sdUnmountHw(); if (!_sdMountHw()) return false; }
    uint32_t mn, mx; uint64_t tot; bool any;
    if (_scan(&mn, &mx, &tot, &any) && any) {
        for (uint32_t s = mn; s <= mx; s++) {
            char p[32]; _path(s, p, sizeof(p));
            if (SD.exists(p)) SD.remove(p);
            SDQ_WDT();
        }
    }
    if (SD.exists("/mqtt_buf.txt")) SD.remove("/mqtt_buf.txt");
    if (SD.exists("/mqtt_buf.tmp")) SD.remove("/mqtt_buf.tmp");
    _rseg = 0; _roff = 0; _savePtr(); _unsaved = 0;
    _sdUnmountHw();
    bool ok = _open();
    if (ok) { _pend = 0; _rec = false; }
    SDQ_EVENT(ok ? "sd: fila apagada por comando" : "sd: limpar falhou (cartao nao monta)");
    return ok;
}

#ifdef SDQ_HOST
// So' no teste de host: simula o reinicio da TON (RAM zera; cartao e NVS ficam).
void sdq_host_reboot() {
    _st = SDQ_NOCARD; _ready = false; _everMounted = false;
    _rseg = _roff = _wseg = _wsize = _minSeg = 0; _total = 0; _pend = 0;
    _rec = false; _recSeg = _recOff = _recEndSeg = _recEndOff = 0; _recCount = _recDelta = 0;
    _fails = 0; _lastMount = 0; _discarded = 0; _unsaved = 0; _slowFail = false;
}
#endif
`,

// ================================================================
// caixa-preta (firmware-libs/blackbox)
// ================================================================
'include/blackbox.h': `#ifndef BLACKBOX_H
#define BLACKBOX_H
#include <stdint.h>

// CAIXA-PRETA da TON (plano anti-travamento, 2026-09-23). Fonte canonica:
// AupusNexOn/firmware-libs/blackbox/ (as bases V1 e V2 embutem copia identica).
//  - anel dos ultimos 40 eventos em memoria RTC (sobrevive a reinicio/watchdog/panic);
//  - os ultimos 16 sao copiados no NVS no maximo a cada 15 min, no boot e antes de todo
//    reinicio pedido pelo firmware (sobrevive a quem tira da tomada);
//  - guarda a ETAPA do laco em execucao: depois de um watchdog, diz onde a TON travou;
//  - publicado em <base>/log ao reconectar (so' o que ainda nao foi) e pelo comando "log".

void bb_init();                                   // cedo no setup (depois do Serial)
void bb_log(const char* fmt, ...);                // evento curto (ate 43 caracteres)
void bb_stage(uint8_t etapa);                     // marca a etapa atual do laco
void bb_flush();                                  // grava no NVS o que estiver pendente
// Motivo do ULTIMO reinicio (12/11): reset do ESP32 + quem pediu o reinicio por software
void bb_marcar_reinicio(const char* por);           // chamar ANTES de ESP.restart() (ota, comando, rede, reles...)
const char* bb_reset_curto();                       // "Power-on", "Brownout", "Watchdog", "Panic", "SW:ota"... (<= 23)
const char* bb_stage_name(uint8_t etapa);
uint32_t bb_boot_count();                        // numero do boot (vai no status: NexON registra cada boot 1x)

enum BbEtapa : uint8_t {
    BB_INICIO = 0, BB_REDE = 1, BB_ENTRADAS = 2, BB_MODBUS_RTU = 3, BB_PUBLICACAO = 4,
    BB_MODBUS_TCP = 5, BB_POSTO = 6, BB_SD = 7, BB_OTA = 8, BB_OUTROS = 9
};

typedef bool (*bb_publish_fn)(const char* topic, const char* payload);
// so_novos: true = so' eventos ainda nao publicados; false = o anel inteiro. Retorna quantos.
int bb_publish(bb_publish_fn pub, const char* topic_base, bool so_novos);

#endif
`,

'src/blackbox.cpp': `// blackbox.cpp — ver blackbox.h. Sem barra invertida/crase/cifrao-chave: embutido
// literalmente num template JS das bases do gerador.
#include "blackbox.h"
#include <Arduino.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <esp_system.h>
#include <esp_attr.h>
#include <time.h>
#include <stdarg.h>
#include <string.h>

#define BB_N          40
#define BB_MSG        44
#define BB_NVS_N      16
#define BB_MAGIC      0x42424F58UL
#define BB_NVS_MIN_MS 900000UL
#define BB_PAGE       10

struct BbEntry { uint32_t seq; uint32_t epoch; uint32_t up; char msg[BB_MSG]; };
struct BbRtc {
    uint32_t magic, seq, sent, boots;
    uint8_t  stage, pad[3];
    BbEntry  e[BB_N];
};
RTC_NOINIT_ATTR static BbRtc _bb;
static uint8_t  _stageAtReset = 0;
static const char* _resetTxt = "?";
// Quem pediu o reinicio por software: sobrevive ao reset na RTC (some com tirar da tomada)
RTC_NOINIT_ATTR static uint32_t _rstPorMagic;
RTC_NOINIT_ATTR static char     _rstPor[16];
static char _resetCurto[24] = "?";
void bb_marcar_reinicio(const char* por) {
    snprintf(_rstPor, sizeof(_rstPor), "%s", por && por[0] ? por : "sw");
    _rstPorMagic = 0x52535450UL;
}
const char* bb_reset_curto() { return _resetCurto; }
static unsigned long _lastNvs = 0;
static bool _dirty = false;
static bool _ok = false;

static const char* const _stages[] = {
    "inicio", "rede_mqtt", "entradas", "modbus_rtu", "publicacao",
    "modbus_tcp", "posto", "sd", "ota", "outros"
};
const char* bb_stage_name(uint8_t s) { return s < 10 ? _stages[s] : "?"; }

static const char* _resetName(esp_reset_reason_t r) {
    switch (r) {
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

static void _nvsSave() {
    Preferences p;
    if (!p.begin("bb", false)) return;
    BbEntry tmp[BB_NVS_N];
    memset(tmp, 0, sizeof(tmp));
    int k = 0;
    uint32_t from = (_bb.seq > BB_NVS_N) ? _bb.seq - BB_NVS_N + 1 : 1;
    for (uint32_t s = from; s <= _bb.seq && k < BB_NVS_N; s++) {
        const BbEntry& e = _bb.e[s % BB_N];
        if (e.seq == s) tmp[k++] = e;
    }
    p.putBytes("ev", tmp, sizeof(tmp));
    p.putULong("seq", _bb.seq);
    p.putULong("sent", _bb.sent);
    p.putULong("boots", _bb.boots);
    p.end();
    _lastNvs = millis();
    _dirty = false;
}

static void _nvsLoad() {
    Preferences p;
    if (!p.begin("bb", true)) return;
    _bb.seq = p.getULong("seq", 0);
    _bb.sent = p.getULong("sent", 0);
    _bb.boots = p.getULong("boots", 0);
    BbEntry tmp[BB_NVS_N];
    memset(tmp, 0, sizeof(tmp));
    if (p.getBytesLength("ev") == sizeof(tmp)) p.getBytes("ev", tmp, sizeof(tmp));
    p.end();
    for (int i = 0; i < BB_NVS_N; i++) {
        if (tmp[i].seq == 0) continue;
        tmp[i].msg[BB_MSG - 1] = 0;
        _bb.e[tmp[i].seq % BB_N] = tmp[i];
    }
}

void bb_init() {
    esp_reset_reason_t r = esp_reset_reason();
    _resetTxt = _resetName(r);
    bool rtcOk = (_bb.magic == BB_MAGIC) && r != ESP_RST_POWERON && r != ESP_RST_BROWNOUT;
    if (!rtcOk) {
        memset(&_bb, 0, sizeof(_bb));
        _bb.magic = BB_MAGIC;
        _nvsLoad();                                  // tirou da tomada: recupera do NVS
    }
    _stageAtReset = _bb.stage;
    _bb.boots++;
    _bb.stage = BB_INICIO;
    _ok = true;
    bool travou = (r == ESP_RST_TASK_WDT || r == ESP_RST_INT_WDT || r == ESP_RST_WDT || r == ESP_RST_PANIC);
    if (travou) bb_log("boot %lu %s etapa=%s", (unsigned long)_bb.boots, _resetTxt, bb_stage_name(_stageAtReset));
    else        bb_log("boot %lu %s", (unsigned long)_bb.boots, _resetTxt);
    // Reinicio por software: quem pediu (ota, comando, rede, reles...) — vai no heartbeat/diagnostico
    if (r == ESP_RST_SW && _rstPorMagic == 0x52535450UL) {
        _rstPor[sizeof(_rstPor) - 1] = 0;
        // Curto (cabe no heartbeat LoRa): comando->cmd, sem_broker/rede->rede; o resto ate' 5 letras
        const char* c = !strcmp(_rstPor, "comando") ? "cmd" : (strstr(_rstPor, "broker") || strstr(_rstPor, "rede") || strstr(_rstPor, "wifi")) ? "rede" : _rstPor;
        snprintf(_resetCurto, sizeof(_resetCurto), "SW:%.5s", c);
        bb_log("reinicio pedido por %s", _rstPor);
    } else {
        snprintf(_resetCurto, sizeof(_resetCurto), "%s", _resetTxt);
    }
    _rstPorMagic = 0;
    _nvsSave();
}

void bb_log(const char* fmt, ...) {
    if (!_ok) return;
    _bb.seq++;
    BbEntry& e = _bb.e[_bb.seq % BB_N];
    e.seq = _bb.seq;
    time_t now = time(nullptr);
    e.epoch = (now > 1700000000) ? (uint32_t)now : 0;
    e.up = (uint32_t)(millis() / 1000UL);
    va_list a; va_start(a, fmt);
    vsnprintf(e.msg, sizeof(e.msg), fmt, a);
    va_end(a);
    for (char* c = e.msg; *c; c++) if (*c == 34 || *c == 92 || *c < 32) *c = 39;   // aspas/barra/controle -> apostrofo
    Serial.printf("[BB] %s", e.msg);
    Serial.println();
    _dirty = true;
    if (millis() - _lastNvs > BB_NVS_MIN_MS) _nvsSave();
}

void bb_stage(uint8_t s) { _bb.stage = s; }

uint32_t bb_boot_count() { return _bb.boots; }

void bb_flush() { if (_ok && _dirty) _nvsSave(); }

int bb_publish(bb_publish_fn pub, const char* topic_base, bool so_novos) {
    if (!_ok || !pub || !topic_base) return 0;
    uint32_t primeiro = (_bb.seq >= BB_N) ? _bb.seq - BB_N + 1 : 1;
    if (so_novos && _bb.sent + 1 > primeiro) primeiro = _bb.sent + 1;
    if (primeiro > _bb.seq) return 0;
    char topic[160];
    snprintf(topic, sizeof(topic), "%s/log", topic_base);
    int total = 0;
    uint32_t s = primeiro;
    while (s <= _bb.seq) {
        StaticJsonDocument<2048> doc;
        doc["boot"] = _bb.boots;
        doc["reset"] = _resetTxt;
        doc["etapa_no_reset"] = bb_stage_name(_stageAtReset);
        JsonArray ev = doc.createNestedArray("ev");
        int n = 0;
        for (; s <= _bb.seq && n < BB_PAGE; s++) {
            const BbEntry& e = _bb.e[s % BB_N];
            if (e.seq != s) continue;
            JsonArray x = ev.createNestedArray();
            x.add(e.seq); x.add(e.epoch); x.add(e.up); x.add(e.msg);
            n++;
        }
        if (n == 0) continue;
        char buf[2048];
        if (serializeJson(doc, buf, sizeof(buf)) == 0) break;
        if (!pub(topic, buf)) return total;          // broker caiu: o resto vai na proxima
        total += n;
        if (so_novos) { _bb.sent = s - 1; _dirty = true; }
    }
    return total;
}
`,

};
