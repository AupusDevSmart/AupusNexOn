// Gravação de ESP32 pela USB (esptool-js) + leitura do MAC no boot.
// Compartilhado: diagrama IoT (gravar firmware) e Cadastros → TONs (ler MAC / gravar teste).
import { ESPLoader, Transport } from 'esptool-js';

// =============================================================================
// ESP32 Flash via Web Serial (esptool-js)
// =============================================================================
export const ESP_FILTERS = [
  { usbVendorId: 0x303A },  // Espressif
  { usbVendorId: 0x10C4 },  // CP210x
  { usbVendorId: 0x1A86 },  // CH340
  { usbVendorId: 0x0403 },  // FTDI
  { usbVendorId: 0x067B },  // PL2303
];
export const VENDOR_NAMES: Record<number, string> = {
  0x303A: 'Espressif ESP32',
  0x10C4: 'CP210x',
  0x1A86: 'CH340',
  0x0403: 'FTDI',
  0x067B: 'PL2303',
};

export interface FlashLog {
  (msg: string): void;
}

// address: 0x10000 (padrao) = so o app; 0x0 = imagem completa (bootloader + particoes +
// boot_app0 + app, gerada por esptool merge_bin) — necessaria em placa virgem/apagada,
// que sem bootloader em 0x0 fica em loop "invalid header: 0xffffffff".
export async function flashESP32(
  firmwareBase64: string,
  logFn: FlashLog,
  address = 0x10000,
  /** Recebe a porta usada na gravação (fechada) — a tela reabre para ler o MAC no boot. */
  aoGravar?: (port: any) => void,
  /** Porta já escolhida pelo usuário (pula o seletor). */
  portaEscolhida?: any,
): Promise<boolean> {
  if (!('serial' in navigator)) {
    logFn('Web Serial nao suportado. Use Chrome ou Edge (v89+).');
    return false;
  }

  if (!portaEscolhida) logFn('Selecione a porta serial do ESP32...');

  // Web Serial API: tipos disponiveis em @types/web-bluetooth ou @types/w3c-web-serial.
  // Como nao temos as definicoes instaladas, usamos any com cast minimal.
  let port: any;
  try {
    port = portaEscolhida ?? await (navigator as any).serial.requestPort({ filters: ESP_FILTERS });
  } catch (e: unknown) {
    if (e instanceof DOMException && e.name === 'NotFoundError') {
      logFn('Nenhum ESP32 encontrado. Conecte via USB e tente novamente.');
    } else {
      logFn('Selecao cancelada.');
    }
    return false;
  }

  const portInfo = port.getInfo?.() || {};
  const chipName = VENDOR_NAMES[portInfo.usbVendorId] || 'Dispositivo serial';
  logFn(`Dispositivo: ${chipName} (VID:0x${(portInfo.usbVendorId || 0).toString(16).toUpperCase()})`);

  // Se a porta ficou ABERTA de uma tentativa anterior (o esptool não fechou, ou um
  // monitor serial na mesma aba a segura), fecha antes — senão o open() falha com
  // "The port is already open". readable/writable != null indica porta aberta.
  if (port.readable || port.writable) {
    logFn('Porta estava aberta — fechando antes de gravar...');
    try { await port.close(); } catch { /* ignora */ }
  }

  const transport = new Transport(port);

  const terminal = {
    clean: () => {},
    writeLine: (data: string) => logFn(data),
    write: (data: string) => {
      const trimmed = data.trim();
      if (trimmed) logFn(trimmed);
    },
  };

  try {
    logFn('Conectando ao bootloader...');
    const loader = new ESPLoader({
      transport,
      baudrate: 115200,
      terminal,
    } as any);

    const chip = await loader.main();
    logFn(`Chip detectado: ${chip}`);

    logFn('Configurando velocidade de flash (460800 baud)...');
    // esptool-js@0.6 declara changeBaud() sem parametros nos types, mas o
    // runtime aceita o novo baud rate. Cast preserva a chamada correta.
    await (loader as unknown as { changeBaud: (baud: number) => Promise<void> }).changeBaud(460800);

    const firmwareBytes = Uint8Array.from(atob(firmwareBase64), c => c.charCodeAt(0));
    logFn(`Firmware: ${(firmwareBytes.length / 1024).toFixed(1)} KB`);

    // otadata em 0xe000 (8KB). Quando todo 0xFF (estado apagado), bootloader
    // cai no app0. Sem isso, USB grave em 0x10000 não vence se uma OTA prévia
    // tiver deixado otadata apontando pra app1 — bootloader segue boot em app1.
    const otadataReset = new Uint8Array(0x2000).fill(0xff);
    // Imagem completa em 0x0 ja traz o boot_app0 (otadata limpo) em 0xe000.
    const fileArray = address === 0x0
      ? [{ data: firmwareBytes, address: 0x0 }]
      : [{ data: otadataReset, address: 0xe000 }, { data: firmwareBytes, address: 0x10000 }];

    logFn(address === 0x0
      ? 'Gravando imagem completa (bootloader + particoes + firmware) em 0x0...'
      : 'Gravando otadata (0xe000) + firmware (0x10000)...');

    await loader.writeFlash({
      fileArray,
      flashSize: 'keep',
      flashMode: 'keep',
      flashFreq: 'keep',
      eraseAll: false,
      compress: true,
      reportProgress: (_fileIndex: number, written: number, total: number) => {
        const pct = Math.round((written / total) * 100);
        logFn(`Progresso: ${pct}% (${(written / 1024).toFixed(0)}/${(total / 1024).toFixed(0)} KB)`);
      },
    } as any);

    logFn('Flash concluido! Reiniciando...');
    try { await (loader as any).hardReset(); } catch {}
    try { await transport.disconnect(); } catch {}

    logFn('ESP32 reiniciado com sucesso!');
    aoGravar?.(port);
    return true;

  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    logFn(`Erro: ${msg}`);
    try { await transport.disconnect(); } catch {}
    return false;
  }
}

/** MAC na saída serial do firmware: `[BOOT] MAC: AA:BB:..` (WiFi.macAddress, o mesmo do
 *  anúncio MQTT) ou o client_id `TON-AABBCCDDEEFF`. Não usar o MAC do esptool (memória). */
export function extrairMacDaLinha(line: string): string | null {
  let m = /\[SN\]\s*mac=([0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5})/.exec(line)
    ?? /\[BOOT\]\s*MAC:\s*([0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5})/.exec(line);
  let mac = m ? m[1].toUpperCase() : null;
  if (!mac) {
    m = /\bTON-([0-9A-Fa-f]{12})\b/.exec(line);
    if (m) mac = m[1].toUpperCase().match(/../g)!.join(':');
  }
  if (!mac || mac === '00:00:00:00:00:00' || mac === 'FF:FF:FF:FF:FF:FF') return null;
  return mac;
}

/**
 * Depois de gravar: reabre a serial (a mesma porta; se a USB re-enumerou, as portas já
 * autorizadas) e escuta o boot até achar o MAC. O firmware espera 2 s antes do banner,
 * dá tempo de reabrir. Sem reset por DTR/RTS (instável no USB nativo do S3): se o boot
 * passou batido, pede o RST manual e segue escutando. Fecha a porta no fim (o Serial
 * Monitor abre depois).
 */
export async function escutarMacAposGravar(port: any, logFn: FlashLog, timeoutMs = 45000): Promise<string | null> {
  const serial = (navigator as any).serial;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const inicio = Date.now();
  let aberta: any = null;
  while (!aberta && Date.now() - inicio < 15000) {
    // a porta da gravação primeiro; outras autorizadas só depois de 3 s (re-enumeração)
    const candidatas = [port];
    if (Date.now() - inicio > 3000) {
      try { for (const p of await serial.getPorts()) if (p !== port) candidatas.push(p); } catch { /* ignora */ }
    }
    for (const c of candidatas) {
      try { await c.open({ baudRate: 115200 }); aberta = c; break; } catch { /* ainda reiniciando */ }
    }
    if (!aberta) await sleep(400);
  }
  if (!aberta) { logFn('MAC: não consegui reabrir a porta serial — leia pelo Serial Monitor.'); return null; }

  logFn('Escutando o boot da TON para descobrir o MAC...');
  const reader = aberta.readable.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let mac: string | null = null;
  let avisouRst = false;
  const fim = inicio + timeoutMs;
  let pendente: Promise<any> | null = null;   // leitura em curso: reaproveitada após um timeout (não perde dados)
  try {
    while (!mac && Date.now() < fim) {
      if (!pendente) pendente = reader.read();
      const r: any = await Promise.race([pendente, sleep(1000).then(() => ({ timeout: true }))]);
      if (!r.timeout) pendente = null;
      if (r.timeout) {
        if (!avisouRst && Date.now() >= inicio + 15000) {
          avisouRst = true;
          logFn('Ainda não vi o boot — aperte o botão RST da TON (sigo escutando).');
        }
        continue;
      }
      if (r.done) break;
      buf += dec.decode(r.value, { stream: true });
      let i: number;
      while (!mac && (i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        mac = extrairMacDaLinha(line);
      }
      if (buf.length > 4096) buf = buf.slice(-1024);
    }
  } catch (e: unknown) {
    logFn(`MAC: leitura interrompida (${e instanceof Error ? e.message : String(e)})`);
  } finally {
    try { await reader.cancel(); } catch { /* ignora */ }
    try { reader.releaseLock(); } catch { /* ignora */ }
    try { await aberta.close(); } catch { /* ignora */ }
  }
  if (!mac) logFn('MAC: a TON não imprimiu o MAC em 45 s — leia pelo Serial Monitor (linha "[BOOT] MAC:").');
  return mac;
}

