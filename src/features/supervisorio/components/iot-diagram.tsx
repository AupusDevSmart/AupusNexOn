import { useEffect, useRef, useCallback, useState, useMemo, Fragment, useSyncExternalStore } from 'react';
import { DiagramaSkeleton } from '@/features/supervisorio/sinoptico/components/SinopticoSkeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Plus, Play, Download, Edit3, Maximize2, Minimize2, ZoomIn, Trash2, FolderPlus, Move, MousePointer2, Save, X, Network, Zap, Terminal, Power, BookOpen } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ESPLoader, Transport } from 'esptool-js';
import { api } from '@/config/api';
import { BASE_URL } from '@/config/constants';
import { iotApiService, type IoTProjeto, type IoTDiagrama, type VinculosBoPorEquip } from '@/services/iot.services';
import { TonBoConfigModal } from './TonBoConfigModal';
import { TonBiConfigModal } from './TonBiConfigModal';
import { TonAiConfigModal } from './TonAiConfigModal';
import { ConfigScsTonModal } from './ConfigScsTonModal';
import { VinculosTonSheet } from './VinculosTonSheet';
import { DeviceIoConfigModal, tipoTemIo, type DeviceIoConfig } from './DeviceIoConfigModal';
import { GuiaInstalacaoA966 } from './GuiaInstalacaoA966';
import { InstrucoesInstalacaoModal, type ContextoInstalacao } from './InstrucoesInstalacaoModal';
import { dominioDoTipo } from '../v2/utils/dominioEquipamento';
import { AcompanhamentoOta } from './AcompanhamentoOta';
import { EmuladorModal, type AlvosUnifilar } from './emulador/EmuladorModal';
import { emuladorSessoes } from './emulador/emulador-sessao';

/**
 * Resposta do OtaController.compileAndPublish (com envelope ResponseInterceptor):
 *   { success: true, data: { published, topic, url, version, md5, size }, meta? }
 */
// Atenção: o interceptor de response em src/config/api.ts já desempacota
// o envelope {success, data, meta} do NexOn — então resp.data aqui já é a
// payload achatada {published, topic, url, ...}. NÃO acessar resp.data.data.
interface OtaCompilePublishResponse {
  published: boolean;
  topic: string;
  url: string;
  version: string;
  md5: string;
  size: number;
  /** FIRMWARE_VERSION do binário (o que a TON anuncia ao voltar). */
  versao_firmware?: string | null;
  execucao_id?: string | null;
}

interface OtaCompileFiles {
  files: Record<string, string>;
  name: string;
}

// =============================================================================
// ESP32 Flash via Web Serial (esptool-js)
// =============================================================================
const ESP_FILTERS = [
  { usbVendorId: 0x303A },  // Espressif
  { usbVendorId: 0x10C4 },  // CP210x
  { usbVendorId: 0x1A86 },  // CH340
  { usbVendorId: 0x0403 },  // FTDI
  { usbVendorId: 0x067B },  // PL2303
];
const VENDOR_NAMES: Record<number, string> = {
  0x303A: 'Espressif ESP32',
  0x10C4: 'CP210x',
  0x1A86: 'CH340',
  0x0403: 'FTDI',
  0x067B: 'PL2303',
};

interface FlashLog {
  (msg: string): void;
}

// address: 0x10000 (padrao) = so o app; 0x0 = imagem completa (bootloader + particoes +
// boot_app0 + app, gerada por esptool merge_bin) — necessaria em placa virgem/apagada,
// que sem bootloader em 0x0 fica em loop "invalid header: 0xffffffff".
async function flashESP32(
  firmwareBase64: string,
  logFn: FlashLog,
  address = 0x10000,
  /** Recebe a porta usada na gravação (fechada) — a tela reabre para ler o MAC no boot. */
  aoGravar?: (port: any) => void,
): Promise<boolean> {
  if (!('serial' in navigator)) {
    logFn('Web Serial nao suportado. Use Chrome ou Edge (v89+).');
    return false;
  }

  logFn('Selecione a porta serial do ESP32...');

  // Web Serial API: tipos disponiveis em @types/web-bluetooth ou @types/w3c-web-serial.
  // Como nao temos as definicoes instaladas, usamos any com cast minimal.
  let port: any;
  try {
    port = await (navigator as any).serial.requestPort({ filters: ESP_FILTERS });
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
function extrairMacDaLinha(line: string): string | null {
  let m = /\[BOOT\]\s*MAC:\s*([0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5})/.exec(line);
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
async function escutarMacAposGravar(port: any, logFn: FlashLog, timeoutMs = 45000): Promise<string | null> {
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

declare global {
  interface Window {
    DiagramEditor: any;
    COMPONENT_TYPES: any;
    CATEGORIES: any;
    FirmwareGenerator: any;
    FirmwareGeneratorTonV2: any;
    __iotScriptsReady: boolean;
  }
  // Functions from iot-device-catalog.js (loaded as global script)
  function getCatalogByType(tipo: string): any[];
  function getCatalogDevice(catalogId: string): any;
  function getDevicePoints(tipo: string): any;
  function getResolvedPoints(catalogId: string): any;
  // Constants from iot-diagram.js
  var COMPONENT_TYPES: any;
  var CATEGORIES: any;
  var CONNECTION_STYLES: any;
  var DEVICE_POINTS: any;
  var DEVICE_MODELS: any;
  var BENCH_TESTS: any[];
}

/**
 * Shape minimo que o componente consome da API de projetos IoT.
 * Mantemos um alias local em vez de usar IoTProjeto direto pra deixar
 * explicito quais campos sao usados aqui (id/nome/diagrama).
 */
type IoTProject = Pick<IoTProjeto, 'id' | 'nome' | 'diagrama'>;

interface IoTDiagramProps { unidadeId: string; unidadeNome?: string; }

// Load IoT scripts ONCE globally (outside React lifecycle)
function ensureIoTScripts(): Promise<void> {
  if (window.__iotScriptsReady && window.DiagramEditor) return Promise.resolve();
  if ((window as any).__iotScriptsPromise) return (window as any).__iotScriptsPromise;

  (window as any).__iotScriptsPromise = new Promise<void>((resolve, reject) => {
    // Cache-buster: bumpe esta string sempre que editar qualquer iot-*.v2.js
    // ESTATICO. Browsers respeitam Cache-Control immutable mesmo em hard
    // refresh, então a única forma garantida de forçar fetch é mudar a URL.
    //
    // O catalogo de dispositivos foi movido pro backend (GET /iot-catalog/device-catalog.js)
    // — ele revalida sozinho via ETag. Os demais ainda sao estaticos.
    const IOT_SCRIPTS_VERSION = '20261214b-osc-bloco-adaptativo';
    const scripts = [
      `${BASE_URL}/iot-catalog/device-catalog.js`,
      // Pivo na TON (lib pivo_local + glue), usado pelos 2 geradores: gerado por tools/sync-pivo-lib.mjs
      `/iot-firmware-pivo.js?v=${IOT_SCRIPTS_VERSION}`,
      // Agenda de leitura por tipo de equipamento (leitura_s do catálogo), usada pelos 2 geradores
      `/iot-firmware-agenda.js?v=${IOT_SCRIPTS_VERSION}`,
      `/iot-firmware-controle.js?v=${IOT_SCRIPTS_VERSION}`,
      `/iot-firmware-base.v2.js?v=${IOT_SCRIPTS_VERSION}`,
      `/iot-firmware-generator.v2.js?v=${IOT_SCRIPTS_VERSION}`,
      // TON-V2 (placa SCH-TON-v1b): base + gerador em arquivos SEPARADOS.
      // O gerador V1 ignora os tipos ton*v2 e vice-versa; o iot-diagram.v2.js
      // (carregado por último) define TON_CAPS/COMPONENT_TYPES com os 2 mundos.
      `/iot-firmware-base.ton-v2.js?v=${IOT_SCRIPTS_VERSION}`,
      `/iot-firmware-generator.ton-v2.js?v=${IOT_SCRIPTS_VERSION}`,
      `/iot-bench-tests.v2.js?v=${IOT_SCRIPTS_VERSION}`,
      `/iot-diagram.v2.js?v=${IOT_SCRIPTS_VERSION}`,
    ];
    let idx = 0;
    const loadNext = () => {
      if (idx >= scripts.length) {
        window.__iotScriptsReady = true;
        resolve();
        return;
      }
      const el = document.createElement('script');
      el.src = scripts[idx];
      el.onload = () => { idx++; loadNext(); };
      el.onerror = () => {
        const failed = scripts[idx];
        console.error('[IoT] Failed:', failed);
        // O catalogo (primeiro script) eh load-bearing: sem ele, DEVICE_POINTS e
        // DEVICE_MODELS ficam undefined e o editor abre quebrado com erros opacos.
        // Em vez de seguir silenciosamente, aborta o load e expoe a falha pro UI.
        if (failed.includes('device-catalog.js')) {
          (window as any).__iotScriptsPromise = null;
          window.__iotScriptsReady = false;
          const err = new Error(
            `Falha ao carregar catálogo de dispositivos (${failed}). Editor de topologia indisponível.`,
          );
          (err as any).isCatalogLoadError = true;
          // Sonner toast pra UX imediata.
          import('sonner').then(({ toast }) => toast.error(err.message));
          // Rejeitar a promise — useEffect que aguarda ensureIoTScripts
          // captura via .catch e renderiza estado de falha.
          reject(err);
          return;
        }
        // Demais scripts seguem o comportamento antigo (warning + continua).
        idx++;
        loadNext();
      };
      document.body.appendChild(el);
    };
    // Fase 2: busca a paleta do DB ANTES de carregar o iot-diagram.v2.js.
    // Se falhar, __IOT_PALETTE__ fica undefined -> o editor usa a paleta EMBUTIDA
    // (fallback; nunca abre quebrado).
    fetch(`${BASE_URL}/iot-catalog/palette`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { (window as any).__IOT_PALETTE__ = (j && (j.data || j)) || undefined; })
      .catch(() => { /* mantem paleta embutida */ })
      .finally(() => loadNext());
  });
  return (window as any).__iotScriptsPromise;
}

// Agrupa os BOs (comandos) por dispositivo-alvo (ponto.equipamento_nome) pro
// painel de comando de teste exibir "SoftStarter_1: [ligar] [desligar]".
function groupBosByDevice(bos: any[]): Record<string, any[]> {
  const g: Record<string, any[]> = {};
  for (const b of bos) {
    const dev = b?.ponto?.equipamento_nome || 'Dispositivo';
    (g[dev] = g[dev] || []).push(b);
  }
  return g;
}

/**
 * FASE 6 — devolve um editor ESPELHO com props.io_config.bo de cada relé hidratado a
 * partir da projeção dos vínculos (iot_vinculos/modbus_bo). NÃO muta o editor real:
 * clona só os componentes que mudam; o gerador lê components/connections e o resto do
 * editor (connections/loraAutonomous/simulate) é preservado por spread. Merge por
 * comando — o vínculo sobrescreve, o props preenche lacuna (fallback reversível).
 * Componentes sem vínculo ficam intactos. Byte-idêntico validado no harness fw-regress.
 */
function hydrateIoConfigBo(editor: any, vinculosBo: VinculosBoPorEquip): any {
  if (!editor || !Array.isArray(editor.components)) return editor;
  const components = editor.components.map((c: any) => {
    const eq = (c?.props?.equipamento_id || '').trim();
    const vin = eq ? vinculosBo[eq] : undefined;
    if (!vin || Object.keys(vin).length === 0) return c; // sem vínculo: props intacto
    const propsBo =
      c.props?.io_config?.bo && typeof c.props.io_config.bo === 'object' ? c.props.io_config.bo : {};
    const bo = { ...propsBo, ...vin };
    return { ...c, props: { ...c.props, io_config: { ...(c.props?.io_config || {}), bo } } };
  });
  return { ...editor, components };
}

export function IoTDiagram({ unidadeId, unidadeNome }: IoTDiagramProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<any>(null);
  const saveTimerRef = useRef<any>(null);
  const initDoneRef = useRef(false);
  const selectedProjectIdRef = useRef<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const [ready, setReady] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [toolMode, setToolModeState] = useState<'move' | 'select'>('move');
  const [simulating, setSimulating] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [compCount, setCompCount] = useState(0);
  const [connCount, setConnCount] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  // Component properties modal
  const [propsModalOpen, setPropsModalOpen] = useState(false);
  const [propsComp, setPropsComp] = useState<any>(null);
  // Modal de configuracao de BOs (Binary Outputs) — aberto para TONs com has_relays.
  // Estado segura o id do equipamento alvo + nome para o header.
  const [boConfigOpen, setBoConfigOpen] = useState(false);
  const [boConfigTonId, setBoConfigTonId] = useState<string | null>(null);
  const [boConfigTonNome, setBoConfigTonNome] = useState<string | undefined>(undefined);
  // Modal de configuracao/estado de BIs (Boolean Inputs) — toda TON tem 6 entradas opto.
  const [biConfigOpen, setBiConfigOpen] = useState(false);
  const [biConfigTonId, setBiConfigTonId] = useState<string | null>(null);
  const [biConfigTonNome, setBiConfigTonNome] = useState<string | undefined>(undefined);
  // Modal de configuracao de AIs (Analog Inputs) — canais AN1/AN2 (nivel de tanque etc.).
  const [aiConfigOpen, setAiConfigOpen] = useState(false);
  const [aiConfigTonId, setAiConfigTonId] = useState<string | null>(null);
  const [aiConfigTonNome, setAiConfigTonNome] = useState<string | undefined>(undefined);

  // Modal "Configurações SCS" da TON — associa cada device conectado (ex.: PM) a um
  // elemento do unifilar com SCS habilitado (Fase 6, reestruturação IoT).
  const [scsConfigTon, setScsConfigTon] = useState<{ id: string; nome?: string } | null>(null);
  // Vínculo SCS / correspondência de pontos: o backend já gravou no JSON do diagrama.
  // Ajusta a cópia em memória do editor (sem marcar "não salvo") — senão o próximo
  // Salvar regravava as props antigas e o vínculo "voltava sozinho".
  const aplicarPropsDevice = useCallback((diagramId: string, patch: Record<string, unknown>) => {
    const comp = (editorRef.current?.components ?? []).find((c: any) => String(c.id) === diagramId);
    if (!comp) return;
    comp.props = { ...(comp.props ?? {}) };
    for (const [k, v] of Object.entries(patch)) {
      if (v == null) delete comp.props[k];
      else comp.props[k] = v;
    }
  }, []);

  // Sheet de vínculos da TON (Comando/Status/Medições) — Fase 7.
  const [vinculosTon, setVinculosTon] = useState<{ id: string; nome: string; aba: 'comando' | 'status' | 'medicao' } | null>(null);

  /**
   * Campos do sheet de propriedades (Fase 7): o "Nome" vira **TAG**, e o vínculo
   * com o equipamento do NexON some da tela nas TONs — ele é criado e associado
   * automaticamente no save (ensureTonEquipamentos), então não há o que digitar.
   */
  const camposProps = useMemo(() => {
    const isTon = String(propsComp?.type ?? '').toLowerCase().startsWith('ton');
    // Power Meter é só-IoT (não existe no unifilar): o ativo que guarda a leitura é criado
    // no save; o vínculo com o unifilar é o DISJUNTOR associado (campo próprio abaixo).
    const isPm = String(propsComp?.type ?? '').toLowerCase() === 'power_meter';
    return ((propsComp?._def?.fields ?? []) as any[])
      .filter((f: any) => !((isTon || isPm) && f.key === 'equipamento_id'))
      .filter((f: any) => f.key !== '_topic_preview')   // placeholder nunca implementado: só mostrava o título vazio
      .map((f: any) => (f.key === 'name' ? { ...f, label: 'TAG' } : f));
  }, [propsComp]);

  // Modal de I/O genérico (catálogo-driven) — relé e devices com BI/BO no catálogo.
  const [ioModalOpen, setIoModalOpen] = useState(false);
  // Instruções de instalação POR MODELO (catálogo) — PM, Medidor Concessionária, inversor.
  const [instrucoesOpen, setInstrucoesOpen] = useState(false);
  const TIPOS_COM_INSTRUCAO = ['power_meter', 'medidor_comum', 'medidor_ssu', 'inversor'];
  // Contexto de ligação do componente no diagrama: muda a instrução (ex.: medidor via A966 ≠ via SSU da TON).
  const contextoInstalacao = (comp: any): ContextoInstalacao => {
    const ed = editorRef.current;
    if (!comp || !ed) return 'padrao';
    if (String(comp.type) === 'medidor_ssu') return 'ton_ssu';
    const conns: any[] = (ed.connections ?? []).filter((c: any) => c?.from?.componentId === comp.id || c?.to?.componentId === comp.id);
    const outro = (c: any) => (ed.components ?? []).find((x: any) => x.id === (c.from.componentId === comp.id ? c.to.componentId : c.from.componentId));
    if (conns.some((c) => String(outro(c)?.type) === 'meter_gateway')) return 'a966';
    if (conns.some((c) => String(c?.style) === 'ssu')) return 'ton_ssu';
    if (conns.some((c) => ['tcp', 'mbap'].includes(String(c?.style)))) return 'tcp';
    if (conns.some((c) => String(c?.style) === 'rs485')) return 'rs485';
    return 'padrao';
  };
  // FASE 6: bo lido do VÍNCULO (fonte da verdade) ao abrir "Configurar I/O".
  // null = ainda não buscado / falhou → o modal cai no props.io_config.bo (fallback).
  const [ioModalVinculoBo, setIoModalVinculoBo] = useState<Record<string, any> | null>(null);
  const [propsValues, setPropsValues] = useState<Record<string, any>>({});
  // io_config passado ao DeviceIoConfigModal: bi vem do props; bo vem do vínculo
  // (merge com props como fallback, pra nunca sumir config na tela). Memoizado pra
  // não re-inicializar o modal a cada render.
  const ioModalConfig = useMemo(() => {
    const io = (propsValues.io_config ?? {}) as Record<string, any>;
    const propsBo = (io.bo ?? {}) as Record<string, any>;
    const bo = ioModalVinculoBo == null ? propsBo : { ...propsBo, ...ioModalVinculoBo };
    return { ...io, bo };
  }, [propsValues.io_config, ioModalVinculoBo]);
  // Disjuntores da unidade (unifilar) — pra associar um Power Meter ao disjuntor que ele
  // mede. O PM é só-IoT; sua exibição acontece via o disjuntor associado (Fase C).
  const [disjuntoresUnidade, setDisjuntoresUnidade] = useState<Array<{ id: string; nome: string }>>([]);

  // Prompt "qual ativo do unifilar é este?" ao CRIAR inversor/medidor/TON no IoT.
  const [associarComp, setAssociarComp] = useState<any>(null);
  const [associarLista, setAssociarLista] = useState<Array<{ id: string; nome: string }>>([]);
  const [associarBusy, setAssociarBusy] = useState(false);

  // Emulador Modbus RTU: nó do tipo real com props.emulado = true (o firmware não muda).
  // comp = null → criando um novo pela paleta.
  const [emuModal, setEmuModal] = useState<{ comp: { id: string; type: string; props: Record<string, any> } | null } | null>(null);
  // O emulador escolhe o ativo do unifilar dentro do próprio modal — suprime o prompt de associação.
  const suprimirAssociarRef = useRef(false);
  const emuSessoesVersao = useSyncExternalStore(emuladorSessoes.subscribe, emuladorSessoes.versao);
  const emuAtivas = useMemo(() => emuladorSessoes.ativas(), [emuSessoesVersao]);

  // Picker de equipamento NexOn para o campo `equipamento_id` dos componentes TON.
  // Substitui input de texto livre (CUID 26 chars) por um select com TONs da unidade.
  // Carregado quando o modal de props abre para um componente com has_relays/has_lora.
  const [availableTonsForPicker, setAvailableTonsForPicker] = useState<
    { id: string; nome: string }[]
  >([]);

  // Connection context menu
  const [connMenu, setConnMenu] = useState<{ conn: any; allowed: string[]; x: number; y: number } | null>(null);

  // Project state
  const [projects, setProjects] = useState<IoTProject[]>([]);
  const [selectedProjectId, _setSelectedProjectId] = useState<string | null>(null);
  const tituloTopologia = unidadeNome ? `Topologia de Comunicação: ${unidadeNome}` : 'Topologia de Comunicação';
  const setSelectedProjectId = (id: string | null) => { selectedProjectIdRef.current = id; _setSelectedProjectId(id); };
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [catalogLoadError, setCatalogLoadError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');

  // Step 1: Load scripts + projects in parallel, then init editor
  useEffect(() => {
    let cancelled = false;

    async function init() {
      // Load scripts — bail fora se o catalogo falhar
      try {
        await ensureIoTScripts();
      } catch (e: any) {
        if (cancelled) return;
        const msg = e?.message ?? 'Falha ao carregar scripts da topologia.';
        console.error('[IoT] Script load aborted:', e);
        setCatalogLoadError(msg);
        setLoadingProjects(false);
        setReady(false);
        return;
      }
      if (cancelled) return;

      // Load projects via service centralizado (axios + interceptor de auth).
      try {
        const list = await iotApiService.listByUnidade(unidadeId);
        if (cancelled) return;
        setProjects(list);
        if (list.length > 0) {
          setSelectedProjectId(list[0].id);
          // Wait for DOM then init editor
          requestAnimationFrame(() => {
            if (!cancelled) initEditor(list[0]);
          });
        }
      } catch (e) {
        console.error('[IoT] Falha ao listar projetos:', e);
        if (!cancelled) setProjects([]);
      } finally {
        if (!cancelled) { setLoadingProjects(false); setReady(true); }
      }
    }

    function initEditor(proj: IoTProject) {
      const waitForContainer = () => {
        const container = containerRef.current;
        if (!container || container.clientWidth === 0) {
          requestAnimationFrame(waitForContainer);
          return;
        }
        createEditor(container, proj);
      };
      requestAnimationFrame(waitForContainer);
    }

    function createEditor(container: HTMLDivElement, proj: IoTProject) {
      if (!window.DiagramEditor || initDoneRef.current) return;
      initDoneRef.current = true;
      container.innerHTML = '';

      try {
        const editor = new window.DiagramEditor(container.id);
        editorRef.current = editor;

        editor.onZoomChange = (z: number) => setZoom(Math.round(z * 100));
        editor.onChange = () => {
          setCompCount(editor.components.length);
          setConnCount(editor.connections.length);
          setDirty(true);
        };
        editor.onSelect = (comp: any) => { if (comp && !editor.editMode) openComponentProps(comp); };
        editor.onDblClick = (comp: any) => { if (comp) openComponentProps(comp); };
        editor.onComponentAdded = (comp: any) => { abrirAssociar(comp); };
        editor.onConnectionMenu = (conn: any, allowed: string[], e: MouseEvent) => {
          setConnMenu({ conn, allowed, x: e.clientX, y: e.clientY });
        };

        if (proj?.diagrama) {
          editor.fromJSON(proj.diagrama);
        }
        setCompCount(editor.components.length);
        setConnCount(editor.connections.length);

        setTimeout(() => {
          editor.centerView();
          setZoom(Math.round(editor.zoom * 100));
        }, 200);
      } catch (e) {
        console.error('[IoT] Editor init error:', e);
      }
    }

    init();
    return () => { cancelled = true; initDoneRef.current = false; clearTimeout(saveTimerRef.current); };
  }, [unidadeId]);

  // Re-init when switching projects
  useEffect(() => {
    if (!ready || !selectedProjectId || !window.DiagramEditor || !containerRef.current) return;

    const container = containerRef.current;
    if (container.clientWidth === 0) return;

    container.innerHTML = '';
    initDoneRef.current = false;

    const editor = new window.DiagramEditor(container.id);
    editorRef.current = editor;
    editor.onZoomChange = (z: number) => setZoom(Math.round(z * 100));
    editor.onChange = () => {
      setCompCount(editor.components.length);
      setConnCount(editor.connections.length);
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => saveCurrentDiagram(), 1500);
    };
    // Mostra o motivo quando uma conexão é rejeitada (antes falhava em silêncio).
    editor.onValidationError = (reason: string) => {
      import('sonner').then(({ toast }) => toast.error(reason));
    };
    editor.onSelect = (comp: any) => { if (comp && !editor.editMode) openComponentProps(comp); };
    editor.onDblClick = (comp: any) => { if (comp) openComponentProps(comp); };
    editor.onComponentAdded = (comp: any) => { abrirAssociar(comp); };
    editor.onConnectionMenu = (conn: any, allowed: string[], e: MouseEvent) => {
      setConnMenu({ conn, allowed, x: e.clientX, y: e.clientY });
    };

    const proj = projects.find(p => p.id === selectedProjectId);
    if (proj?.diagrama) editor.fromJSON(proj.diagrama);
    setCompCount(editor.components.length);
    setConnCount(editor.connections.length);
    setEditMode(false);
    setTimeout(() => { editor.centerView(); setZoom(Math.round(editor.zoom * 100)); }, 200);
  }, [selectedProjectId]);

  // Re-fit (centerView) quando o container muda de tamanho ou ao girar o aparelho.
  // Antes o fit so rodava no init/troca de projeto, entao orientacao/abrir-fechar a
  // barra do navegador no mobile deixava o diagrama desalinhado.
  useEffect(() => {
    if (!ready) return;
    const el = containerRef.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout>;
    const reFit = () => {
      clearTimeout(t);
      t = setTimeout(() => editorRef.current?.centerView?.(), 120);
    };
    const ro = new ResizeObserver(reFit);
    ro.observe(el);
    window.addEventListener('orientationchange', reFit);
    return () => {
      clearTimeout(t);
      ro.disconnect();
      window.removeEventListener('orientationchange', reFit);
    };
  }, [ready]);

  const saveCurrentDiagram = useCallback(async () => {
    const projId = selectedProjectIdRef.current;
    if (!projId || !editorRef.current) return;
    setSaving(true);
    try {
      const diagrama: IoTDiagrama = editorRef.current.toJSON();
      const updated = await iotApiService.update(projId, { diagrama });
      // O backend AUTO-CRIA/associa equipamentos (TON, devices Modbus, bomba) e
      // carimba `equipamento_id` no JSON que salva. Reflete isso no editor em
      // memória — senão a associação só aparece após recarregar (o dropdown
      // "Equipamento NexON" fica vazio mesmo tendo criado). Aplica só o
      // equipamento_id, casando por id de componente (não mexe no resto).
      const compsSalvos = (updated as unknown as { diagrama?: { components?: any[] } })?.diagrama?.components;
      if (Array.isArray(compsSalvos) && editorRef.current) {
        for (const cs of compsSalvos) {
          const eqId = String(cs?.props?.equipamento_id ?? '').trim();
          if (!eqId || !cs?.id) continue;
          const local = (editorRef.current.components || []).find((c: any) => c.id === cs.id);
          if (local && String(local.props?.equipamento_id ?? '').trim() !== eqId) {
            editorRef.current.updateComponentProps(cs.id, { ...local.props, equipamento_id: eqId });
          }
        }
      }
      setDirty(false);
    } catch (e) {
      console.error('[IoT] Save failed:', e);
    } finally {
      setSaving(false);
    }
  }, []);

  // Project CRUD
  const openCreateModal = () => { setNewProjectName(''); setShowCreateModal(true); };

  const createProject = async () => {
    if (!newProjectName.trim()) return;
    setShowCreateModal(false);
    try {
      const created = await iotApiService.create(unidadeId, newProjectName.trim());
      setProjects(prev => [...prev, created]);
      setSelectedProjectId(created.id);
    } catch (e) {
      console.error('[IoT] Falha ao criar projeto:', e);
    }
  };

  const renameProject = async (id: string, nome: string) => {
    try {
      await iotApiService.update(id, { nome });
      setProjects(prev => prev.map(p => (p.id === id ? { ...p, nome } : p)));
    } catch (e) {
      console.error('[IoT] Falha ao renomear projeto:', e);
    }
    setRenamingId(null);
  };

  // NOTA: a UI atualmente nao expoe botao para deletar projeto. Quando o
  // menu de acoes for implementado, basta voltar com a funcao chamando
  // iotApiService.delete(id) — pattern identico ao renameProject acima.

  // Close connection menu on outside click
  useEffect(() => {
    if (!connMenu) return;
    const close = (e: MouseEvent) => {
      const menu = document.querySelector('[data-conn-menu]');
      if (menu && !menu.contains(e.target as Node)) setConnMenu(null);
    };
    setTimeout(() => window.addEventListener('mousedown', close), 10);
    return () => window.removeEventListener('mousedown', close);
  }, [connMenu]);

  // Expose global functions that diagram.js keyboard handlers call
  useEffect(() => {
    (window as any).setToolMode = (mode: string) => {
      setToolModeState(mode as 'move' | 'select');
    };
    (window as any).showToast = (_msg: string) => { /* silent — toasts vem via componente Sonner do projeto */ };
    (window as any).updateSidebarEquipList = () => {
      if (editorRef.current) {
        setCompCount(editorRef.current.components.length);
        setConnCount(editorRef.current.connections.length);
      }
    };
  }, []);

  // true se o componente IoT é um Power Meter (medidor) — tipos do diagrama IoT.
  // Todos os equipamentos da unidade. O backend aceita NO MÁXIMO limit=100 (@Max(100)) —
  // pedir 200 dava 400 e a lista de disjuntores vinha vazia. Pagina até acabar (teto 10 págs).
  const equipamentosDaUnidade = async (): Promise<any[]> => {
    if (!unidadeId) return [];
    const { equipamentosApi } = await import('@/services/equipamentos.services');
    const todos: any[] = [];
    for (let page = 1; page <= 10; page++) {
      const resp = await equipamentosApi.findByUnidade(unidadeId, { limit: 100, page } as any);
      const lote = resp.data ?? [];
      todos.push(...lote);
      if (lote.length < 100) break;
    }
    return todos;
  };

  // Medidor da SSU (A-966 / TON-V2): associa ao MEDIDOR CONCESSIONÁRIA do unifilar (o PM vai no DJ).
  const isMedConcComp = (type: any): boolean =>
    ['medidor_comum', 'medidor_ssu'].includes(String(type || '').toLowerCase());
  // PM e medidor da SSU: o vínculo com o unifilar é props.disjuntor_equipamento_id.
  const vinculaPorAlvo = (type: any): boolean =>
    String(type || '').toLowerCase() === 'power_meter' || isMedConcComp(type);

  const isPmComp = (type: any): boolean =>
    ['power_meter', 'medidor_comum', 'medidor_ssu'].includes(String(type || '').toLowerCase());

  // Lista os DISJUNTORES da unidade com SCS ligado (unifilar) pra associar a um medidor.
  // Só esses aparecem na supervisão — associar a um DJ sem SCS não mostraria nada.
  // Mesma fonte dos cards da Visão Geral (escopada por dono).
  const listarDisjuntoresScs = async (): Promise<Array<{ id: string; nome: string }>> => {
    if (!unidadeId) return [];
    const r = await api.get(`/iot/unidade/${unidadeId.trim()}/elementos-scs`);
    const payload = r?.data?.data ?? r?.data;
    const elementos: any[] = payload?.elementos ?? payload?.data?.elementos ?? [];
    return elementos
      .filter((e: any) => /DISJUNTOR|SOFT/i.test(`${e.tipo ?? ''} ${e.rotulo ?? ''}`))
      .map((e: any) => ({ id: String(e.equipamento_id || '').trim(), nome: e.rotulo }));
  };
  // Medidor Concessionária (EQTL001) DESENHADO no unifilar: alvo do medidor lido pelo A-966
  // ou pela SSU da TON-V2 (mesmo vínculo do PM→DJ: props.disjuntor_equipamento_id) — ao
  // clicar nele no unifilar, a ficha mostra os dados deste device.
  const listarMedidoresConcUnifilar = async (): Promise<Array<{ id: string; nome: string }>> => {
    const todos = await equipamentosDaUnidade();
    return todos
      .filter((e: any) => {
        const cod = String(e.tipo_equipamento_rel?.codigo ?? e.tipoEquipamento?.codigo ?? e.tipo_equipamento ?? '').toUpperCase();
        const desenhado = e.posicao_x != null || e.posicaoX != null || (e.posicao_x === undefined && e.posicaoX === undefined);
        return cod === 'EQTL001' && desenhado;
      })
      .map((e: any) => ({ id: String(e.id).trim(), nome: `Medidor Concessionária · ${String(e.tag ?? e.nome ?? '').trim()}` }));
  };
  const carregarDisjuntoresUnidade = async (tipoComp?: string) => {
    try {
      const ehMedidorConc = ['medidor_comum', 'medidor_ssu'].includes(String(tipoComp ?? '').toLowerCase());
      // PM → disjuntor; medidor da SSU (A-966 / TON-V2) → Medidor Concessionária.
      setDisjuntoresUnidade(ehMedidorConc ? await listarMedidoresConcUnifilar() : await listarDisjuntoresScs());
    } catch (err) {
      console.warn('[iot-diagram] carregarDisjuntoresUnidade falhou:', err);
      setDisjuntoresUnidade([]);
    }
  };

  const openComponentProps = async (comp: any, forcarPadrao = false) => {
    if (!comp || !window.COMPONENT_TYPES) return;
    const def = window.COMPONENT_TYPES[comp.type];
    if (!def) return;
    // Nó emulado: abre o modal do emulador (o editor padrão fica em "Propriedades avançadas").
    if (comp.props?.emulado && !forcarPadrao) {
      setEmuModal({ comp: { id: comp.id, type: comp.type, props: { ...comp.props } } });
      return;
    }
    setPropsComp({ ...comp, _def: def });
    setPropsValues({ ...comp.props });
    setPropsModalOpen(true);

    // Picker do campo equipamento_id: MESMA lista do prompt de criação (por família,
    // excluindo os já vinculados a outro nó do diagrama) — mantém consistência.
    const hasEquipamentoIdField = Array.isArray(def.fields)
      && def.fields.some((f: any) => f?.key === 'equipamento_id');
    if (hasEquipamentoIdField && unidadeId) {
      setAvailableTonsForPicker(await listarAtivosParaVinculo(comp));
    }
    // Power Meter: carrega os disjuntores da unidade pro campo "Disjuntor associado".
    if (isPmComp(comp.type)) void carregarDisjuntoresUnidade(comp.type);
  };

  const saveComponentProps = async () => {
    if (!propsComp || !editorRef.current) return;
    // Endereço Modbus editado à mão: marca _addr_manual pra redistribuição automática
    // (roda a cada conexão nova) não sobrescrever. Campo vazio = volta pro automático.
    const valores: Record<string, any> = { ...propsValues };
    if ('modbus_address' in valores) {
      const novo = String(valores.modbus_address ?? '').trim();
      const antes = String(propsComp.props?.modbus_address ?? '').trim();
      if (novo === '') { valores._addr_manual = false; }
      else if (novo !== antes) { valores._addr_manual = true; valores.modbus_address = Number(novo) || novo; }
    }
    const compSalvo = { type: propsComp.type, props: { ...valores } };
    editorRef.current.updateComponentProps(propsComp.id, valores);
    setPropsModalOpen(false);
    setPropsComp(null);
    // Persistir alteracao no backend imediatamente
    await saveCurrentDiagram();
    // Espelha o modelo (catalog_id) no ativo vinculado, se for device 'ambos'.
    await espelharModeloNoAtivo(compSalvo);
  };

  // ---- Associação na criação (inversor/medidor/TON) ----
  // Mapa componente IoT -> tipo_equipamento p/ "Criar novo" (ativos 'ambos').
  // TON não cria aqui (é Fase 2, auto-create no backend). Ids semeados (estáveis).
  const TIPO_POR_COMPONENTE: Record<string, string> = {
    inversor: '01JAQTE1INVERSOR000000005',
    // (o tipo antigo '01JAQTE1MEDIDOR00000001' sumiu na reestruturação de tipos → "Criar novo" falhava)
    power_meter: 'tipo-meter-m160-001',                // Power Meter
    medidor_comum: 'cmsyybblg000jjq1qr1na33zz',        // Medidor Concessionária (EQTL001)
    // Medidor lido pela SSU na TON v2: cai no tipo A966 (categoria Gateway) — mesma
    // ingestão/dashboard do gateway A-966, que ele substitui.
    medidor_ssu: 'tipo-ims-a966-001',
    rele_protecao: '01JAQTE1RELE0000000000016', // Relé de Proteção (cat. Relê Proteção)
    bomba: '41f4145b41662798dca73a9d19', // Bomba de Combustível
    carregador: 'bb0thcmhchstqmauu7re83hx', // Carregador Elétrico Genérico
  };

  const familiaCasa = (tipoComp: string, codigo: string, nome: string): boolean => {
    const hay = `${codigo || ''} ${nome || ''}`;
    if (tipoComp === 'inversor') return /INVERSOR|SUN2000/i.test(hay);
    if (tipoComp === 'medidor_ssu')
      return /A966|A-966|SSU|GATEWAY|LANDIS|E750|MEDIDOR/i.test(hay);
    if (tipoComp === 'medidor_comum')
      return /MEDIDOR|CONCESSION|EQTL|LANDIS|A966/i.test(hay);
    if (tipoComp === 'power_meter')
      return /METER|MEDIDOR|LANDIS|M160|M300|PD666|A966/i.test(hay);
    if (tipoComp === 'rele_protecao') return /RELE/i.test(hay);
    if (tipoComp === 'bomba') return /BOMBA|COMBUST/i.test(hay);
    if (tipoComp === 'carregador') return /CARREGADOR|CHARGER|\bEV\b/i.test(hay);
    return true;
  };

  // Lista os ativos da unidade vinculáveis a ESTE componente: por família
  // (inversor↔inversores, medidor↔medidores, TON↔categoria 'TON') e EXCLUINDO os
  // já vinculados a outro nó deste diagrama (1:1 no projeto → não deixa escolher repetido).
  const listarAtivosParaVinculo = async (comp: any): Promise<Array<{ id: string; nome: string }>> => {
    if (!comp || !unidadeId) return [];
    const tipo = String(comp.type || '').toLowerCase();
    try {
      const resp = { data: await equipamentosDaUnidade() };
      const isTon = tipo.startsWith('ton');
      const jaVinculados = new Set(
        (editorRef.current?.components ?? [])
          .filter((c: any) => c.id !== comp.id)
          .map((c: any) => String(c.props?.equipamento_id || '').trim())
          .filter(Boolean),
      );
      return (resp.data ?? [])
        .filter((e: any) => {
          if (e.deleted_at) return false;
          if (jaVinculados.has(String(e.id || '').trim())) return false;
          const catNome =
            e.tipo_equipamento_rel?.categoria?.nome ?? e.tipoEquipamento?.categoria?.nome ?? '';
          const codigo =
            e.tipo_equipamento_rel?.codigo ?? e.tipoEquipamento?.codigo ?? e.tipo_equipamento ?? '';
          // Nome do TIPO entra na decisão: o medidor da concessionária no unifilar se chama
          // "Padrão de Energia - Ramal de Entrada" (tipo EQTL001 "Medidor Concessionária") —
          // só pelo nome/código do equipamento ele parecia potência e sumia da lista.
          const tipoNome = e.tipo_equipamento_rel?.nome ?? e.tipoEquipamento?.nome ?? '';
          const nomeComTipo = `${e.nome ?? ''} ${tipoNome} ${catNome}`;
          if (isTon) return String(catNome).trim().toUpperCase() === 'TON';
          if ((tipo === 'medidor_comum' || tipo === 'medidor_ssu') && /CONCESSION|EQTL/i.test(`${codigo} ${nomeComTipo}`)) return true;
          // Nó Pivô ↔ equipamento PIVO do unifilar: o pivô é ativo de POTÊNCIA (filtro abaixo
          // o escondia), mas é ele que o nó Pivô vincula (I/O padrão + config). 25/11/2026.
          if (tipo === 'pivo') return /PIVO|PIVÔ/i.test(`${codigo} ${nomeComTipo}`);
          // Identidade = componente IoT ↔ SEU equipamento Modbus (inversor 'ambos',
          // PM/relé 'iot'). Exclui só ativos de POTÊNCIA pura (disjuntor/trafo) — esses
          // não são identidade; o PM apenas os ASSOCIA depois (disjuntor associado).
          if (dominioDoTipo(codigo, nomeComTipo) === 'potencia') return false;
          return familiaCasa(tipo, codigo, nomeComTipo);
        })
        .map((e: any) => ({ id: (e.id || '').trim(), nome: e.nome }));
    } catch (err) {
      console.warn('[iot-diagram] listarAtivosParaVinculo falhou:', err);
      return [];
    }
  };

  // Abre o prompt de associação logo ao criar um inversor/medidor/TON.
  const abrirAssociar = async (comp: any) => {
    if (!comp || !unidadeId) return;
    if (suprimirAssociarRef.current) return;
    const tipo = String(comp.type || '').toLowerCase();
    // TON e' iot-only e autossuficiente na tabela — NAO associa a unifilar (nao ha
    // TON no unifilar). O backend cria+associa o equipamento da TON no save
    // (ensureTonEquipamentos). Idem infra (roteador/broker/conversor/datalogger).
    const linkavel =
      ['inversor', 'power_meter', 'medidor_comum', 'medidor_ssu', 'rele_protecao', 'bomba', 'carregador'].includes(tipo);
    if (!linkavel) return;
    // Relé de proteção é só-IoT: não existe relé no unifilar pra escolher (a lista vinha
    // sempre vazia). O equipamento dele é criado no save (ensureDeviceEquipamentos) e a
    // ligação com o DJ (status CB Open/Closed, comando) é feita em "Configurar I/O".
    if (tipo === 'rele_protecao') {
      import('sonner').then(({ toast }) =>
        toast.info('Relé adicionado. Para ligar ao disjuntor (status e comando), selecione o relé e use "Configurar I/O".'),
      );
      return;
    }
    const lista = tipo === 'power_meter'
      ? await listarDisjuntoresScs().catch(() => [])
      : isMedConcComp(tipo)
        ? await listarMedidoresConcUnifilar().catch(() => [])
        : await listarAtivosParaVinculo(comp);
    setAssociarLista(lista);
    setAssociarComp(comp);
  };

  const aplicarVinculo = async (equipId: string) => {
    if (!associarComp || !editorRef.current) return;
    // Power Meter: a escolha é o DISJUNTOR que ele mede (o ativo do PM é só-IoT, criado no save).
    // Medidor da SSU: a escolha é o MEDIDOR CONCESSIONÁRIA do unifilar (mesmo campo).
    if (vinculaPorAlvo(associarComp.type)) {
      editorRef.current.updateComponentProps(associarComp.id, { ...associarComp.props, disjuntor_equipamento_id: equipId });
      setAssociarComp(null);
      await saveCurrentDiagram();
      return;
    }
    const compVinculado = { type: associarComp.type, props: { ...associarComp.props, equipamento_id: equipId } };
    editorRef.current.updateComponentProps(associarComp.id, {
      ...associarComp.props,
      equipamento_id: equipId,
    });
    setAssociarComp(null);
    await saveCurrentDiagram();
    // Espelha o modelo no ativo recém-vinculado (se já tiver catalog_id).
    await espelharModeloNoAtivo(compVinculado);
  };

  const criarNovoAtivo = async () => {
    if (!associarComp || !unidadeId) return;
    const tipoComp = String(associarComp.type || '').toLowerCase();
    // TON: não cria via /rapido (o equipamento precisa dos campos certos — topico_mqtt,
    // automação). Fecha sem vínculo → o backend cria+associa o TON no save (ensureTonEquipamentos).
    if (tipoComp.startsWith('ton')) {
      setAssociarComp(null);
      import('sonner').then(({ toast }) => toast.info('Novo TON será criado e associado ao salvar.'));
      return;
    }
    const tipoId = TIPO_POR_COMPONENTE[tipoComp];
    if (!tipoId) return;
    setAssociarBusy(true);
    try {
      const { equipamentosApi } = await import('@/services/equipamentos.services');
      const resp = await equipamentosApi.criarEquipamentoRapido(
        unidadeId,
        tipoId,
        associarComp.props?.name,
      );
      const novoId = ((resp?.data as any)?.id || '').trim();
      if (novoId) await aplicarVinculo(novoId);
    } catch (err) {
      console.warn('[iot-diagram] criarNovoAtivo falhou:', err);
      import('sonner').then(({ toast }) => toast.error('Falha ao criar equipamento.'));
    } finally {
      setAssociarBusy(false);
    }
  };

  // Espelha o MODELO do IoT (catalog_id) no ativo vinculado: escreve fabricante+modelo
  // em equipamentos → aparece no unifilar (mesma linha). Só p/ device 'ambos' vinculado.
  const espelharModeloNoAtivo = async (comp: any) => {
    const tipo = String(comp?.type || '').toLowerCase();
    if (!['inversor', 'power_meter', 'medidor_comum', 'rele_protecao'].includes(tipo)) return;
    const equipId = String(comp?.props?.equipamento_id || '').trim();
    const catalogId = String(comp?.props?.catalog_id || '').trim();
    if (!equipId || !catalogId) return;
    if (typeof getCatalogDevice !== 'function') return;
    const dev: any = getCatalogDevice(catalogId);
    if (!dev || (!dev.fabricante && !dev.modelo)) return;
    try {
      const { equipamentosApi } = await import('@/services/equipamentos.services');
      await equipamentosApi.update(equipId, { fabricante: dev.fabricante, modelo: dev.modelo });
      console.warn('[iot-diagram] modelo espelhado no ativo:', equipId, dev.fabricante, dev.modelo);
    } catch (err) {
      console.warn('[iot-diagram] espelharModeloNoAtivo falhou:', err);
    }
  };

  const setToolMode = (mode: 'move' | 'select') => {
    setToolModeState(mode);
    if (editorRef.current) {
      editorRef.current.toolMode = mode;
      editorRef.current.svg.style.cursor = mode === 'move' ? 'grab' : 'default';
      if (mode === 'move') {
        editorRef.current.selectedIds = new Set();
        editorRef.current._renderAll();
      }
    }
  };

  // Editor actions
  const toggleEdit = () => {
    const next = !editMode;
    setEditMode(next);
    if (!next) {
      setToolMode('move');
      if (dirty) saveCurrentDiagram();
    }
    if (editorRef.current) {
      editorRef.current.editMode = next;
      editorRef.current._deselect();
      editorRef.current._renderAll();
    }
  };

  const toggleSimulation = () => {
    if (!editorRef.current) return;
    if (simulating) { editorRef.current.stopSimulation(); setSimulating(false); }
    else { editorRef.current.startSimulation(); setSimulating(true); }
  };

  // ===== Painel de COMANDO DE TESTE (modo Simular) — DATA-DRIVEN =====
  // Espelha o Unifilar: lista os pontos CADASTRADOS da TON (BOs = comandos por
  // dispositivo, ex. "ligar → SoftStarter_1"; BIs = status). Aciona via
  // acionarPonto em modo SIM → o mesmo pulso ON->OFF, mas em TESTE/<topico>/cmd
  // (firmware de simulação), sem tocar produção. Campo manual (avançado) de fallback.
  const [cmdSimModal, setCmdSimModal] = useState<{
    tons: { id: string; name: string }[];
    selected: number;
    loading: boolean;
    loadErr: string | null;
    bos: any[];   // TonBo[] mapeados+ativos (comandos)
    bis: any[];   // TonBi[] mapeados (status)
    acting: string | null;   // ponto.id sendo acionado
    result: { ok: boolean; text: string } | null;
    manualCmd: string;
    sendingManual: boolean;
    benchSats: any[];        // boards de bancada vivos no TESTE/ (discovery)
    benchLoading: boolean;
    testMac: string | null;  // MAC do board de bancada escolhido p/ esta sessão (remap)
  } | null>(null);

  // Discovery dos boards de bancada vivos no TESTE/ (pro remap). Auto-seleciona se
  // só há um; mantém o escolhido se ainda vivo; senão deixa o usuário escolher.
  const loadBenchSats = async () => {
    setCmdSimModal((m) => m && ({ ...m, benchLoading: true }));
    try {
      const { simBenchApi } = await import('@/services/sim-bench.services');
      const sats = await simBenchApi.list();
      setCmdSimModal((m) => {
        if (!m) return m;
        // Auto-casa: board cujo label (nome da TON no firmware 🧪) == TON selecionada.
        // Senão mantém o escolhido se vivo; senão auto-seleciona se só há um.
        const tonName = m.tons[m.selected]?.name;
        const match = sats.find((s: any) => s.label && tonName && s.label === tonName);
        const keep = m.testMac && sats.some((s: any) => s.mac === m.testMac);
        const testMac = match ? match.mac : (keep ? m.testMac : (sats.length === 1 ? sats[0].mac : null));
        return { ...m, benchLoading: false, benchSats: sats, testMac };
      });
    } catch {
      setCmdSimModal((m) => m && ({ ...m, benchLoading: false, benchSats: [] }));
    }
  };

  const loadTonPoints = async (tonEqId: string) => {
    setCmdSimModal((m) => m && ({ ...m, loading: true, loadErr: null, bos: [], bis: [] }));
    try {
      const [{ tonBoApi }, { tonBiApi }] = await Promise.all([
        import('@/services/ton-bo.services'),
        import('@/services/ton-bi.services'),
      ]);
      const [bosAll, bisAll] = await Promise.all([
        tonBoApi.list(tonEqId).catch(() => [] as any[]),
        tonBiApi.list(tonEqId).catch(() => [] as any[]),
      ]);
      const bos = (bosAll || []).filter((b: any) => b.ponto && b.ativo);
      const bis = (bisAll || []).filter((b: any) => b.ponto);
      setCmdSimModal((m) => m && ({ ...m, loading: false, bos, bis }));
    } catch (e: any) {
      setCmdSimModal((m) => m && ({ ...m, loading: false, loadErr: e?.message || 'erro ao carregar pontos' }));
    }
  };

  const openCmdSimModal = () => {
    if (!editorRef.current) return;
    const tons = (editorRef.current.components || [])
      .filter((c: any) => typeof c.type === 'string' && c.type.startsWith('ton') && (c.props?.equipamento_id || '').trim())
      .map((c: any) => ({ id: String(c.props.equipamento_id).trim(), name: c.props?.name || c.type }));
    if (tons.length === 0) {
      alert('Nenhuma TON com equipamento NexOn vinculado no diagrama (defina o equipamento na TON pra poder comandar).');
      return;
    }
    setCmdSimModal({ tons, selected: 0, loading: true, loadErr: null, bos: [], bis: [], acting: null, result: null, manualCmd: 'status', sendingManual: false, benchSats: [], benchLoading: true, testMac: null });
    loadTonPoints(tons[0].id);
    loadBenchSats();
  };

  const selectCmdSimTon = (i: number) => {
    if (!cmdSimModal) return;
    // Re-casa o board de bancada pela TON nova (por nome); senão único; senão nada.
    const tonName = cmdSimModal.tons[i]?.name;
    const match = cmdSimModal.benchSats.find((s: any) => s.label && s.label === tonName);
    const testMac = match ? match.mac : (cmdSimModal.benchSats.length === 1 ? cmdSimModal.benchSats[0].mac : null);
    setCmdSimModal({ ...cmdSimModal, selected: i, result: null, testMac });
    loadTonPoints(cmdSimModal.tons[i].id);
  };

  // Aciona um ponto de comando (pulso ON->OFF) em modo SIM (TESTE/).
  const acionarSimPonto = async (bo: any, ligar?: boolean) => {
    if (!cmdSimModal || !bo?.ponto) return;
    // Se há board(s) de bancada vivos mas nenhum escolhido, exige o remap antes de
    // acionar — senão o comando iria pro MAC cadastrado/placeholder e daria timeout.
    if (cmdSimModal.benchSats.length > 0 && !cmdSimModal.testMac) {
      setCmdSimModal((m) => m && ({ ...m, result: { ok: false, text: 'Escolha abaixo o board de bancada que representa esta TON antes de acionar.' } }));
      return;
    }
    setCmdSimModal((m) => m && ({ ...m, acting: bo.ponto.id, result: null }));
    try {
      const { acionarPontoApi } = await import('@/services/acionar-ponto.services');
      const res: any = await acionarPontoApi.acionar(bo.ponto.equipamento_id, bo.ponto.id, true, cmdSimModal.testMac || undefined, ligar); // sim=true + remap (+ ON/OFF)
      const lat = res?.latency_ms != null ? ` (${res.latency_ms}ms)` : '';
      setCmdSimModal((m) => m && ({ ...m, acting: null, result: { ok: true, text: `${res?.comando_semantico || bo.ponto.nome}: ${res?.status ?? 'ok'}${lat} [${res?.comando_tecnico || ('r' + bo.bo_numero)}]` } }));
    } catch (e: any) {
      const msg = e?.response?.data?.error?.message || e?.response?.data?.message || e?.message || 'erro';
      setCmdSimModal((m) => m && ({ ...m, acting: null, result: { ok: false, text: String(msg) } }));
    }
  };

  // Comando manual (avançado) — texto livre via TESTE/<topico>/cmd.
  const sendSimManual = async () => {
    if (!cmdSimModal) return;
    const ton = cmdSimModal.tons[cmdSimModal.selected];
    const cmd = (cmdSimModal.manualCmd || '').trim();
    if (!ton || !cmd) return;
    if (cmdSimModal.benchSats.length > 0 && !cmdSimModal.testMac) {
      setCmdSimModal((m) => m && ({ ...m, result: { ok: false, text: 'Escolha abaixo o board de bancada antes de enviar o comando.' } }));
      return;
    }
    setCmdSimModal((m) => m && ({ ...m, sendingManual: true, result: null }));
    try {
      const { equipamentosApi } = await import('@/services/equipamentos.services');
      const res: any = await equipamentosApi.sendCommand(ton.id, cmd, true, cmdSimModal.testMac || undefined);
      const lat = res?.latency_ms != null ? ` (${res.latency_ms}ms)` : '';
      setCmdSimModal((m) => m && ({ ...m, sendingManual: false, result: { ok: true, text: `ack: ${res?.status ?? '?'}${res?.msg ? ' — ' + res.msg : ''}${lat}` } }));
    } catch (e: any) {
      const msg = e?.response?.data?.error?.message || e?.response?.data?.message || e?.message || 'erro';
      setCmdSimModal((m) => m && ({ ...m, sendingManual: false, result: { ok: false, text: String(msg) } }));
    }
  };

  const handleAddComponent = (type: string) => {
    if (!editorRef.current || !editMode) return;
    const c = containerRef.current;
    if (!c) return;
    const cx = (c.clientWidth / 2 - editorRef.current.pan.x) / editorRef.current.zoom;
    const cy = (c.clientHeight / 2 - editorRef.current.pan.y) / editorRef.current.zoom;
    editorRef.current.addComponent(type, Math.round(cx / 40) * 40, Math.round(cy / 40) * 40);
    setCompCount(editorRef.current.components.length);
  };

  // ---- Emulador Modbus RTU ----
  // Cria (id null) ou atualiza o nó do tipo real com props.emulado e salva o diagrama.
  const salvarEmulador = async ({ id, type, props }: { id: string | null; type: string; props: Record<string, any> }): Promise<string | null> => {
    const ed = editorRef.current;
    if (!ed) return null;
    let nodeId = id;
    if (!nodeId) {
      const c = containerRef.current;
      const cx = c ? (c.clientWidth / 2 - ed.pan.x) / ed.zoom : 200;
      const cy = c ? (c.clientHeight / 2 - ed.pan.y) / ed.zoom : 200;
      suprimirAssociarRef.current = true;
      try {
        const novo = ed.addComponent(type, Math.round(cx / 40) * 40, Math.round(cy / 40) * 40);
        nodeId = novo?.id ?? null;
      } finally {
        suprimirAssociarRef.current = false;
      }
      if (!nodeId) return null;
      setCompCount(ed.components.length);
    }
    const atual = (ed.components || []).find((c: any) => c.id === nodeId);
    ed.updateComponentProps(nodeId, { ...(atual?.props ?? {}), ...props });
    await saveCurrentDiagram();
    await espelharModeloNoAtivo({ type, props });
    const salvo = (ed.components || []).find((c: any) => c.id === nodeId);
    if (salvo) setEmuModal((m) => (m ? { comp: { id: salvo.id, type: salvo.type, props: { ...salvo.props } } } : m));
    return nodeId;
  };

  // Mesmo alvo de associação do fluxo normal (abrirAssociar): PM → disjuntor com SCS;
  // medidor concessionária → EQTL001 do unifilar; demais → ativo da mesma família.
  const carregarAlvosEmulador = async (type: string, compId: string | null): Promise<AlvosUnifilar> => {
    const t = String(type).toLowerCase();
    if (t === 'encoder') return { campo: 'equipamento_id', rotulo: 'Encoder (não associa ao unifilar)', lista: [], naoAssocia: true };
    if (vinculaPorAlvo(t)) {
      const lista = t === 'power_meter' ? await listarDisjuntoresScs().catch(() => []) : await listarMedidoresConcUnifilar().catch(() => []);
      return {
        campo: 'disjuntor_equipamento_id',
        rotulo: t === 'power_meter' ? 'Disjuntor do unifilar que este medidor mede (com SCS)' : 'Medidor Concessionária do unifilar',
        lista,
      };
    }
    return { campo: 'equipamento_id', rotulo: 'Equipamento do unifilar', lista: await listarAtivosParaVinculo({ id: compId ?? '__emulador_novo__', type: t }) };
  };

  // Conflito de endereço no MESMO barramento RS485 (qualquer tipo de device, não só o mesmo
  // tipo como no checkModbusConflict do editor). Barramento = tudo alcançável da(s) TON(s)
  // do nó por conexões RS485, sem atravessar outra controladora.
  const conflitoEnderecoEmulador = (compId: string | null, _type: string, endereco: number): string | null => {
    const ed = editorRef.current;
    if (!ed || !compId) return null;
    const comps: any[] = ed.components || [];
    const conns: any[] = (ed.connections || []).filter((c: any) => (c.style || 'rs485') === 'rs485');
    const tonCaps = (window as any).TON_CAPS || {};
    const vizinhos = (id: string) => conns
      .filter((c) => c.from.componentId === id || c.to.componentId === id)
      .map((c) => (c.from.componentId === id ? c.to.componentId : c.from.componentId));
    const byId = new Map(comps.map((c) => [c.id, c]));
    const isTon = (c: any) => !!tonCaps[c?.type];
    const isController = (c: any) => window.COMPONENT_TYPES?.[c?.type]?.category === 'controller' || isTon(c);
    // 1) TONs ligadas ao nó
    const tons = new Set<string>();
    const vis = new Set<string>([compId]);
    const fila = [compId];
    while (fila.length) {
      const id = fila.shift()!;
      for (const n of vizinhos(id)) {
        if (vis.has(n)) continue;
        vis.add(n);
        const c = byId.get(n);
        if (isTon(c)) tons.add(n);
        else if (!isController(c)) fila.push(n);
      }
    }
    if (!tons.size) return null;
    // 2) devices no barramento dessas TONs
    for (const tonId of tons) {
      const v2 = new Set<string>([tonId]);
      const f2 = [tonId];
      while (f2.length) {
        const id = f2.shift()!;
        for (const n of vizinhos(id)) {
          if (v2.has(n)) continue;
          v2.add(n);
          const c = byId.get(n);
          if (!c || isController(c)) continue;
          f2.push(n);
          if (n === compId || c.type === 'medidor_ssu' || !('modbus_address' in (c.props || {}))) continue;
          if (Number(c.props.modbus_address) === endereco) {
            const label = window.COMPONENT_TYPES?.[c.type]?.label ?? c.type;
            const ton = byId.get(tonId);
            return `Endereço ${endereco} já é usado por "${c.props.name || label}" (${label}) no RS485 da TON "${ton?.props?.name || ton?.type}". Dois escravos com o mesmo endereço colidem no fio.`;
          }
        }
      }
    }
    return null;
  };

  const [benchTestModal, setBenchTestModal] = useState<{
    selectedTest: number;
    checklist: Record<string, boolean>;
    /** Teste por OTA (11/12/2026): TON escolhida (equipamento) e o resultado do envio. */
    otaTon?: string;
    otaMsg?: string;
    otaEnviando?: boolean;
  } | null>(null);
  /** Teste de bancada por OTA: qual firmware (pelo .bin do catálogo). null = este teste não vai por OTA. */
  const modeloOtaTeste = (bin?: string | null): 'ton-v1' | 'ton-v2' | null =>
    bin === 'ton-teste-v2.full.bin' ? 'ton-v1' : bin === 'ton-teste-ton-v2.full.bin' ? 'ton-v2' : null;
  const enviarTesteOta = async (equipamentoId: string, nome: string, modelo: 'ton-v1' | 'ton-v2') => {
    if (!window.confirm(`Gravar o firmware de TESTE DE BANCADA na ${nome} por OTA?\n\n`
      + 'A TON para de funcionar normalmente (leituras, comandos, LoRa) até você voltar o firmware normal.\n'
      + 'Para voltar: Firmware → Implantar OTA nesta mesma TON (vai pelo canal de teste, cabo ou WiFi).')) return;
    setBenchTestModal(prev => prev ? { ...prev, otaEnviando: true, otaMsg: 'Enviando…' } : null);
    try {
      const resp = await api.post<any>(`/equipamentos/${encodeURIComponent(equipamentoId)}/ota/teste-bancada`, { modelo }, { timeout: 60000 });
      const d = resp.data;
      setBenchTestModal(prev => prev ? { ...prev, otaEnviando: false,
        otaMsg: `Comando OTA publicado em ${d?.topic ?? '—'} (${d?.size ? (d.size / 1024).toFixed(0) + ' KB' : ''}). A TON baixa, grava e reinicia no teste em ~1 min. Acompanhe pelo Serial ou pelo status da TON.` } : null);
    } catch (e: any) {
      const m = e?.response?.data?.error?.message ?? e?.response?.data?.message ?? e?.message ?? 'erro';
      setBenchTestModal(prev => prev ? { ...prev, otaEnviando: false, otaMsg: `Não enviado: ${typeof m === 'string' ? m : JSON.stringify(m)}` } : null);
    }
  };

  // Serial Monitor state — suporta 1 ou 2 paineis
  const [serialOpen, setSerialOpen] = useState(false);
  const [serialPanelCount, setSerialPanelCount] = useState(1);

  interface SerialPanel {
    lines: string[];
    input: string;
    connected: boolean;
    port: any;
    reader: any;
    writer: any;
    reading: boolean;
    label: string;
  }
  const [serialPanels, setSerialPanels] = useState<[SerialPanel, SerialPanel]>([
    { lines: [], input: '', connected: false, port: null, reader: null, writer: null, reading: false, label: '' },
    { lines: [], input: '', connected: false, port: null, reader: null, writer: null, reading: false, label: '' },
  ]);
  const serialLogRefs = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];

  const serialAddLine = useCallback((idx: number, line: string) => {
    setSerialPanels(prev => {
      const next = [...prev] as [SerialPanel, SerialPanel];
      const lines = [...next[idx].lines, line];
      next[idx] = { ...next[idx], lines: lines.length > 500 ? lines.slice(-500) : lines };
      return next;
    });
  }, []);

  // Auto-scroll
  useEffect(() => {
    serialLogRefs.forEach((ref, i) => {
      if (ref.current && i < serialPanelCount) {
        ref.current.scrollTop = ref.current.scrollHeight;
      }
    });
  }, [serialPanels, serialPanelCount]);

  const serialConnect = useCallback(async (idx: number) => {
    if (!('serial' in navigator)) {
      serialAddLine(idx, '[ERRO] Web Serial nao suportado. Use Chrome ou Edge.');
      return;
    }
    try {
      const port = await (navigator as any).serial.requestPort({ filters: ESP_FILTERS });
      await port.open({ baudRate: 115200 });

      const portInfo = port.getInfo?.() || {};
      const chipName = VENDOR_NAMES[portInfo.usbVendorId] || 'Dispositivo serial';
      const label = `${chipName} (PID:${(portInfo.usbProductId || 0).toString(16)})`;
      serialAddLine(idx, `[CONECTADO] ${chipName} (115200 baud)`);

      const writer = port.writable.getWriter();
      const reader = port.readable.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      // Guarda reader+writer no estado pra o Desconectar conseguir cancelar.
      // (Bug anterior: o reader nunca era salvo -> cancel() no disconnect nao
      //  fazia nada -> o read loop seguia segurando o lock da porta -> close()
      //  falhava em silencio e a serial "continuava conectada".)
      setSerialPanels(prev => {
        const next = [...prev] as [SerialPanel, SerialPanel];
        next[idx] = { ...next[idx], connected: true, port, writer, reader, reading: true, label };
        return next;
      });

      (async () => {
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;  // reader.cancel() (disconnect) resolve aqui
            buffer += decoder.decode(value, { stream: true });
            const parts = buffer.split('\n');
            buffer = parts.pop() || '';
            for (const line of parts) {
              const trimmed = line.replace(/\r/g, '').trim();
              if (trimmed) serialAddLine(idx, trimmed);
            }
          }
        } catch (e: unknown) {
          // Device desplugado fisicamente cai aqui; cancel() manual nao (resolve done).
          serialAddLine(idx, `[DESCONECTADO] ${e instanceof Error ? e.message : ''}`);
        } finally {
          // Cleanup unico (disconnect manual OU device caiu): solta os locks e
          // FECHA a porta de verdade, depois limpa o estado.
          try { reader.releaseLock(); } catch {}
          try { writer.releaseLock(); } catch {}
          try { await port.close(); } catch {}
          setSerialPanels(prev => {
            const next = [...prev] as [SerialPanel, SerialPanel];
            next[idx] = { ...next[idx], connected: false, port: null, reader: null, writer: null, reading: false };
            return next;
          });
        }
      })();

    } catch (e: unknown) {
      // Web Serial requestPort cancelado pelo usuario lanca DOMException 'NotFoundError'
      if (e instanceof Error && e.name !== 'NotFoundError') {
        serialAddLine(idx, `[ERRO] ${e.message}`);
      }
    }
  }, [serialAddLine]);

  const serialDisconnect = useCallback(async (idx: number) => {
    const panel = serialPanels[idx];
    // Cancela o reader -> o read loop quebra (done) e faz TODO o cleanup no
    // finally (releaseLock + port.close + limpa estado). Nao mexemos no lock/
    // porta aqui pra nao competir com o loop que ainda segura o reader.
    try { await panel.reader?.cancel(); } catch {}
    serialAddLine(idx, '[DESCONECTADO]');
  }, [serialPanels, serialAddLine]);

  const serialSend = useCallback(async (idx: number, cmd: string) => {
    if (!serialPanels[idx].writer || !cmd.trim()) return;
    try {
      const encoder = new TextEncoder();
      await serialPanels[idx].writer.write(encoder.encode(cmd + '\n'));
      serialAddLine(idx, `> ${cmd}`);
      setSerialPanels(prev => {
        const next = [...prev] as [SerialPanel, SerialPanel];
        next[idx] = { ...next[idx], input: '' };
        return next;
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      serialAddLine(idx, `[ERRO TX] ${msg}`);
    }
  }, [serialPanels, serialAddLine]);

  const [firmwareModal, setFirmwareModal] = useState<{
    projects: any[];
    selected: number;
    status: 'idle' | 'compiling' | 'compiled' | 'flashing' | 'deploying' | 'deployed' | 'done' | 'error';
    log: string[];
    binData: any | null;
    simulate?: boolean;
    /** Equipamento da TON do último OTA disparado — o modal acompanha até a confirmação. */
    otaEquipamentoId?: string;
    /** MAC lido pela USB logo após gravar (e se ficou anotado na TON). */
    macUsb?: { mac: string; salvo: boolean; msg: string };
  } | null>(null);

  // Monta o mapa BO/BI da(s) bomba(s) a partir do mapeamento PADRÃO da TON
  // (Configurar BOs/BIs → ton_bo/ton_bi). Resolve por PAPEL pelo nome do ponto da
  // bomba (Ligar/Desligar/Solenoide = comando; Cartão/Emergência = status) e
  // devolve { [equipamentoIdDaBomba]: { bo:{liga,desliga,solenoide}, bi:{cartao,estop} } }.
  // Chaveado pelo equipamento do PONTO (ponto.equipamento_id) — assim uma TON que
  // controle mais de um equipamento não mistura os papéis.
  const buildBombaIoMap = async (): Promise<Record<string, { bo: Record<string, number>; bi: Record<string, number>; ai: Record<string, { ch: number; mv0: number; mv100: number }> }>> => {
    const map: Record<string, { bo: Record<string, number>; bi: Record<string, number>; ai: Record<string, { ch: number; mv0: number; mv100: number }> }> = {};
    const comps = editorRef.current?.components || [];
    const tonEqIds = Array.from(new Set(
      comps
        .filter((c: any) => typeof c.type === 'string' && c.type.startsWith('ton') && (c.props?.equipamento_id || '').trim())
        .map((c: any) => String(c.props.equipamento_id).trim()),
    )) as string[];
    if (tonEqIds.length === 0) return map;
    const norm = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const boRole = (nome: string): string | null => {
      const n = norm(nome);
      // posto de combustivel (lib bomba_posto): liga (pulso) / permissao (mantida) / solenoide / sinaleiro
      if (/permiss|manten/.test(n)) return 'permissao';
      if (/solenoid|valvul|bloque/.test(n)) return 'solenoide';
      if (/sinaleir|buzzer|sirene|lampad|luz/.test(n)) return 'sinaleiro';
      if (/desabilit/.test(n)) return 'desabilitar';   // carregador (antes de habilitar)
      if (/habilit|energiz|carga/.test(n)) return 'habilitar';
      if (/deslig/.test(n)) return 'desliga';          // legado (firmware antigo da bomba)
      if (/\blig|acion|partid|pulso/.test(n)) return 'liga';
      return null;
    };
    const biRole = (nome: string): string | null => {
      const n = norm(nome);
      if (/contator|k1|auxiliar|confirm/.test(n)) return 'contator';
      if (/auto|manual|chave|seletor/.test(n)) return 'automatico';
      if (/emerg|estop|parad|seg/.test(n)) return 'estop';
      if (/bico|suporte|gatilho/.test(n)) return 'bico';
      if (/(boia|nivel|level).*(min|baix)|minim/.test(n)) return 'boia_min';
      if (/(boia|nivel|level).*(alt|max)|maxim/.test(n)) return 'boia_alta';
      if (/cart|rfid|leitor|tag/.test(n)) return 'cartao';          // legado
      if (/conect|plug|pilot|acoplad/.test(n)) return 'conectado';   // carregador
      return null;
    };
    const aiRole = (nome: string): string | null => {
      const n = norm(nome);
      if (/nivel|tanque|level|volume/.test(n)) return 'nivel';
      return null;
    };
    try {
      const [{ tonBoApi }, { tonBiApi }, { tonAiApi }] = await Promise.all([
        import('@/services/ton-bo.services'),
        import('@/services/ton-bi.services'),
        import('@/services/ton-ai.services'),
      ]);
      await Promise.all(tonEqIds.map(async (tonId) => {
        try {
          const [bos, bis, aisList] = await Promise.all([tonBoApi.list(tonId), tonBiApi.list(tonId), tonAiApi.list(tonId)]);
          for (const bo of bos) {
            if (!bo?.ativo || !bo?.ponto?.equipamento_id) continue;
            const role = boRole(bo.ponto.nome);
            if (!role) continue;
            const eq = String(bo.ponto.equipamento_id).trim();
            (map[eq] ||= { bo: {}, bi: {}, ai: {} }).bo[role] = bo.bo_numero;
          }
          for (const bi of bis) {
            // Falta de energia da rede (NEXON-146): ponto de BI da TON com nome de rede/energia vira
            // a entrada do aviso, indexada pela PROPRIA TON (o ponto pode estar no medidor/planta).
            const nomeBi = norm(bi?.ponto?.nome || '');
            if (bi?.ativo && /energi|\brede\b|concession|falta de fase/.test(nomeBi)) {
              const ativoFechado = !bi.invertido;
              const pontoDeFalta = /falta|queda|sem rede|ausen/.test(nomeBi);
              const alvo = (map[tonId] ||= { bo: {}, bi: {}, ai: {} });
              alvo.bi.energia = bi.bi_numero;
              alvo.bi.energia_ok_fechado = (pontoDeFalta ? !ativoFechado : ativoFechado) ? 1 : 0;
              continue;
            }
            if (!bi?.ativo || !bi?.ponto?.equipamento_id) continue;
            const role = biRole(bi.ponto.nome);
            if (!role) continue;
            const eq = String(bi.ponto.equipamento_id).trim();
            (map[eq] ||= { bo: {}, bi: {}, ai: {} }).bi[role] = bi.bi_numero;
          }
          for (const ai of aisList) {
            if (!ai?.ativo || !ai?.ponto?.equipamento_id) continue;
            const role = aiRole(ai.ponto.nome);
            if (!role) continue;
            const eq = String(ai.ponto.equipamento_id).trim();
            (map[eq] ||= { bo: {}, bi: {}, ai: {} }).ai[role] = { ch: ai.ai_numero, mv0: ai.mv_0, mv100: ai.mv_100 };
          }
        } catch (err) {
          console.warn('[iot-diagram] Falha ao ler ton_bo/bi/ai da TON', tonId, err);
        }
      }));
    } catch (err) {
      console.warn('[iot-diagram] Falha ao carregar serviços ton_bo/ton_bi:', err);
    }
    return map;
  };

  const handleGenerateFirmware = async (simulate: boolean = simulating) => {
    if (!editorRef.current) return;
    if (!window.FirmwareGenerator) {
      alert('Os scripts do gerador de firmware não carregaram. Recarregue a página (Ctrl+F5). Se persistir, avise o suporte.');
      return;
    }
    // Modo simulação/lab: ligado ao botão "Simular" do diagrama. Se a simulação
    // está ativa, o firmware sai em modo LAB — leitores devolvem valores plausíveis
    // (sem periférico real) e o tópico ganha prefixo "TESTE/". Reseta logo após
    // gerar pra não vazar. (Pode forçar via argumento, mas o padrão é o estado.)
    (window as any).IOT_SIMULATE = simulate;
    // Bomba de combustível: o firmware precisa dos números FÍSICOS de BO/BI, mas a
    // bomba não os guarda — a fonte da verdade é o mapeamento PADRÃO da TON
    // (Configurar BOs/BIs → ton_bo/ton_bi). Lê aqui (async, antes de gerar), resolve
    // por PAPEL (pelo nome do ponto: Ligar/Desligar/Solenoide, Cartão/Emergência) e
    // injeta em _bombaIoByEquip pra o gerador (que é síncrono) consumir. Chave = id
    // do equipamento da bomba (vem no ponto do ton_bo/ton_bi).
    const bombaIoByEquip = await buildBombaIoMap();
    // FASE 6: comando de relé (io_config.bo) passa a vir da tabela unificada iot_vinculos.
    // Hidrata props.io_config.bo de cada relé com a projeção do backend ANTES de gerar —
    // merge por comando (vínculo sobrescreve, props preenche lacuna = fallback reversível).
    // O gerador fica INTOCADO; byte-idêntico ao props validado no harness tools/fw-regress.
    let vinculosBo: VinculosBoPorEquip = {};
    try {
      const projId = selectedProjectIdRef.current;
      if (projId) vinculosBo = await iotApiService.projetarVinculosBo(projId);
    } catch (err) {
      console.warn('[iot-diagram] Falha ao projetar vínculos modbus_bo (usando props.io_config):', err);
    }
    const editorForGen = hydrateIoConfigBo(editorRef.current, vinculosBo);
    // Dispatch V1 + V2: cada gerador só enxerga os próprios tipos (V1 filtra
    // ton1..ton4; V2 filtra ton1v2..ton4v2) — diagrama misto gera N+M projetos.
    const gen = new window.FirmwareGenerator(editorForGen);
    (gen as any)._bombaIoByEquip = bombaIoByEquip;
    (gen as any)._carregadorIoByEquip = bombaIoByEquip;
    const projects = gen.generateAll();
    if (window.FirmwareGeneratorTonV2) {
      const genV2 = new window.FirmwareGeneratorTonV2(editorForGen);
      (genV2 as any)._bombaIoByEquip = bombaIoByEquip;
      (genV2 as any)._carregadorIoByEquip = bombaIoByEquip;
      projects.push(...genV2.generateAll());
    }
    (window as any).IOT_SIMULATE = false;
    if (projects.length === 0) {
      alert('Nenhum controlador TON encontrado no diagrama.');
      return;
    }
    // Resolve o nome do equipamento NexOn vinculado a cada TON (equipamento_id ->
    // nome, ex: "TON4-1") pra rotular o seletor de controlador. Carrega aqui
    // porque availableTonsForPicker só é populado ao abrir o painel de
    // propriedades de uma TON — e o usuário gera firmware sem necessariamente
    // ter aberto esse painel. Atribui direto em _displayName pra não depender
    // do timing do setState.
    const idToNome = new Map<string, string>();
    try {
      if (unidadeId) {
        const { equipamentosApi } = await import('@/services/equipamentos.services');
        const resp = await equipamentosApi.findByUnidade(unidadeId, { limit: 100 });
        (resp.data ?? []).forEach((e: any) => {
          if (e?.id) idToNome.set(String(e.id).trim(), e.nome);
        });
      }
    } catch (err) {
      console.warn('[iot-diagram] Falha ao resolver nomes de TON pro seletor:', err);
    }
    // Rótulo: o nome do NÓ no diagrama manda (é o que o usuário renomeia; o nome do
    // equipamento no cadastro não acompanha o rename) — o do cadastro só entra quando o
    // nó ficou com o nome genérico do tipo. Se ainda assim dois rótulos colidirem
    // (ex.: duas "TON1"), acrescenta o Tópico Base para dar para diferenciar.
    const rotulos = projects.map((p: any) => {
      const eqId = (p?.spec?.equipamentoId || '').trim();
      const tipo = String(p?.spec?.tonType || '').toUpperCase();
      const noDiagrama = String(p?.name || '').trim();
      const custom = noDiagrama && noDiagrama.toUpperCase() !== tipo ? noDiagrama : '';
      return custom || (eqId && idToNome.get(eqId)) || noDiagrama || '';
    });
    const enriched = projects.map((p: any, i: number) => {
      const r = rotulos[i];
      const topo = String(p?.spec?.topicBase || p?.spec?.mqtt?.topic_base || '').trim();
      const repetido = r && rotulos.filter((x: string) => x === r).length > 1;
      return { ...p, _displayName: repetido ? `${r} — ${topo || `#${i + 1}`}` : r };
    });
    setFirmwareModal({ projects: enriched, selected: 0, status: 'idle', log: [], binData: null, simulate });
  };

  const firmwareCompile = async () => {
    if (!firmwareModal) return;
    const proj = firmwareModal.projects[firmwareModal.selected];
    setFirmwareModal(prev => prev ? { ...prev, status: 'compiling', log: ['Enviando para compilacao...'] } : null);

    try {
      // Compila pela API (login + permissão + auditoria). O compilador não aceita mais chamada direta (NEXON-204).
      const eqId = (proj?.spec?.equipamentoId || '').trim();
      let data: any;
      try {
        const r: any = await api.post('/firmware/compilar',
          { files: proj.files, name: proj.name, ...(eqId ? { equipamento_id: eqId } : {}) },
          { timeout: 180000 });
        data = r?.data?.data ?? r?.data ?? {};
      } catch (err: any) {
        const body = err?.response?.data ?? {};
        const erro = body?.message ?? body?.error ?? (err instanceof Error ? err.message : 'Compilacao falhou');
        const details = body?.details ?? body?.data?.details;
        setFirmwareModal(prev => prev ? {
          ...prev, status: 'error',
          log: [...prev.log, 'ERRO: ' + (Array.isArray(erro) ? erro.join('; ') : String(erro)), ...(details ? [String(details)] : [])],
        } : null);
        return;
      }

      setFirmwareModal(prev => prev ? {
        ...prev, status: 'compiled', binData: data,
        log: [...prev.log,
          `Compilado em ${data.build_time_ms}ms`,
          `Firmware: ${(data.firmware_size / 1024).toFixed(1)} KB`,
          data.ram_usage ? `RAM: ${data.ram_usage} | Flash: ${data.flash_usage}` : '',
          'Pronto para gravar! Conecte a TON via USB e clique "Gravar".',
        ].filter(Boolean),
      } : null);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setFirmwareModal(prev => prev ? {
        ...prev, status: 'error',
        log: [...prev.log, 'Erro de conexao: ' + msg],
      } : null);
    }
  };

  const firmwareFlash = async () => {
    if (!firmwareModal?.binData) return;

    setFirmwareModal(prev => prev ? {
      ...prev, status: 'flashing',
      log: [...prev.log, '--- Gravacao via USB (esptool-js) ---'],
    } : null);

    const logFn = (msg: string) => {
      setFirmwareModal(prev => prev ? {
        ...prev, log: [...prev.log, msg],
      } : null);
    };

    let portaGravada: any = null;
    const success = await flashESP32(firmwareModal.binData.firmware, logFn, 0x10000, (p) => { portaGravada = p; });

    // Confirmação igual à do OTA: registra a versão gravada e o NexON confirma quando a TON
    // anunciar essa versão (status ao vivo; satélite LoRa via gateway). Firmware 🧪 publica
    // em TESTE/ — não há o que confirmar no cadastro.
    const proj = firmwareModal.projects[firmwareModal.selected];
    const eqId = String(proj?.spec?.equipamentoId || '').trim();
    const versao = Object.values(proj?.files ?? {})
      .map((c) => (typeof c === 'string' ? /#define\s+FIRMWARE_VERSION\s+"([^"]+)"/.exec(c)?.[1] : undefined))
      .find(Boolean);
    let confirmarEm: string | undefined;
    if (success && eqId && versao && !firmwareModal.simulate) {
      try {
        await api.post(`/equipamentos/${encodeURIComponent(eqId)}/ota/gravacao-usb`, { versao_firmware: versao });
        confirmarEm = eqId;
      } catch {
        logFn('Aviso: não foi possível registrar a confirmação da versão (a gravação foi feita).');
      }
    }

    // Descobre o MAC no boot e anota na TON (é a placa que acabou de receber o firmware
    // dela). Firmware 🧪 roda em placa de bancada: só mostra, não mexe no cadastro.
    let macUsb: { mac: string; salvo: boolean; msg: string } | undefined;
    if (success && portaGravada) {
      const mac = await escutarMacAposGravar(portaGravada, logFn);
      if (mac) {
        if (firmwareModal.simulate) {
          macUsb = { mac, salvo: false, msg: 'Firmware de teste — MAC não anotado no cadastro.' };
        } else if (!eqId) {
          macUsb = { mac, salvo: false, msg: 'Esta TON ainda não tem equipamento no NexON (salve o diagrama) — MAC não anotado.' };
        } else {
          try {
            const r: any = await api.post(`/equipamentos/${encodeURIComponent(eqId)}/ota/mac-usb`, { mac_address: mac });
            const d = r?.data?.data ?? r?.data ?? {};
            macUsb = {
              mac, salvo: true,
              msg: d.alterado === false ? 'Já estava anotado nesta TON.'
                : d.anterior ? `Anotado na TON (substituiu ${d.anterior} — placa trocada).` : 'Anotado na TON.',
            };
          } catch (e: any) {
            const det = e?.response?.data?.message ?? e?.response?.data?.data?.message ?? e?.message ?? String(e);
            macUsb = { mac, salvo: false, msg: `Não anotado: ${Array.isArray(det) ? det.join('; ') : det}` };
          }
        }
        logFn(`MAC da TON: ${mac} — ${macUsb.msg}`);
      }
    }

    setFirmwareModal(prev => prev ? {
      ...prev,
      status: success ? 'done' : 'compiled',
      macUsb: macUsb ?? prev.macUsb,
      otaEquipamentoId: confirmarEm ?? prev.otaEquipamentoId,
      log: [...prev.log, success
        ? `Gravacao concluida!${confirmarEm ? ` Aguardando a TON anunciar ${versao}...` : ''} Abrindo Serial Monitor...`
        : 'Falha na gravacao. Tente novamente ou baixe o .bin.'],
    } : null);

    // Abrir Serial Monitor automaticamente apos flash bem-sucedido
    if (success) {
      setTimeout(() => setSerialOpen(true), 1000);
    }
  };

  const firmwareDownloadBin = () => {
    if (!firmwareModal?.binData) return;
    const binBytes = Uint8Array.from(atob(firmwareModal.binData.firmware), c => c.charCodeAt(0));
    const blob = new Blob([binBytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${firmwareModal.projects[firmwareModal.selected].name}.bin`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const firmwareDownloadCode = () => {
    if (!firmwareModal) return;
    const proj = firmwareModal.projects[firmwareModal.selected];
    const content = Object.entries(proj.files).map(([path, code]) =>
      `// ========== ${path} ==========\n${code}\n`
    ).join('\n');
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${proj.name}-source.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /**
   * Implanta OTA no TON em campo via /api/v1/equipamentos/:id/ota/compilar-e-publicar.
   * Pré-requisito: o componente TON do diagrama precisa ter `equipamento_id`
   * preenchido (CUID 26 chars de um equipamento NexOn com mqtt_habilitado).
   *
   * Backend (OtaService.compileAndPublish):
   *   1. Consulta equipamentos.topico_mqtt
   *   2. Chama firmware-compiler /publish-artifact
   *   3. Publica MQTT em <topico_mqtt>/ota/cmd com {url, version, md5}
   *   4. TON recebe, baixa via HTTP, valida MD5 com Update.h, reinicia.
   */
  const firmwareDeployOta = async () => {
    if (!firmwareModal) return;
    const proj = firmwareModal.projects[firmwareModal.selected];
    const equipamentoId = (proj.spec?.equipamentoId || '').trim();

    if (!equipamentoId) {
      setFirmwareModal(prev => prev ? {
        ...prev, status: 'error',
        log: [...prev.log,
          'ERRO: TON sem equipamento NexOn vinculado.',
          'Abra as Propriedades do controlador (duplo-clique no diagrama)',
          'e preencha o campo "Equipamento NexOn (ID)".',
        ],
      } : null);
      return;
    }

    // Versão derivada do timestamp local — backend valida o formato com regex.
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const version = `1.0.${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}`;

    setFirmwareModal(prev => prev ? {
      ...prev, status: 'deploying',
      log: [...prev.log,
        '--- Implantando OTA via NestJS ---',
        `Equipamento: ${equipamentoId}`,
        `Versão alvo: ${version}`,
        'Compilando + publicando artefato + comando MQTT (~60s)...',
      ],
    } : null);

    try {
      const body: OtaCompileFiles & { version: string } = {
        files: proj.files,
        name: proj.name,
        version,
      };
      // Timeout estendido: compile (~40s) + publish-artifact + publish MQTT
      // pode passar de 60s. Default global do api é 30s, insuficiente.
      const resp = await api.post<OtaCompilePublishResponse>(
        `/equipamentos/${encodeURIComponent(equipamentoId)}/ota/compilar-e-publicar`,
        body,
        { timeout: 180000 },
      );
      // resp.data já vem desempacotado pelo interceptor (vide src/config/api.ts).
      const payload = resp.data;
      setFirmwareModal(prev => prev ? {
        ...prev, status: 'deployed', otaEquipamentoId: equipamentoId,
        log: [...prev.log,
          'Comando OTA publicado!',
          `Tópico: ${payload.topic}`,
          `URL: ${payload.url}`,
          `Tamanho: ${(payload.size / 1024).toFixed(1)} KB`,
          `MD5: ${payload.md5.slice(0, 12)}…`,
          ...(payload.versao_firmware ? [`Versão do firmware: ${payload.versao_firmware}`] : []),
          ...((payload as any).via_teste ? ['A TON estava no teste de bancada: o comando foi também pelo canal de teste (AUPUS_TESTE/ota/cmd).'] : []),
          'Acompanhe abaixo: só fica "confirmado" quando a TON volta anunciando a versão nova.',
        ],
      } : null);
    } catch (e: unknown) {
      // axios coloca a resposta de erro em e.response.data; o envelope do NexOn eh
      // { success: false, error: { code, message }, ... }
      const stringify = (v: unknown): string =>
        typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v);
      const err = e as { response?: { data?: { error?: { message?: unknown; code?: unknown }; message?: unknown; details?: unknown }; status?: number }; message?: string };
      const data = err.response?.data;
      const msg =
        stringify(data?.error?.message) ||
        stringify(data?.error?.code) ||
        stringify(data?.message) ||
        err.message ||
        `HTTP ${err.response?.status ?? '???'}`;
      const detail = stringify(data?.details);
      setFirmwareModal(prev => prev ? {
        ...prev, status: 'error',
        log: [...prev.log, 'ERRO: ' + msg, ...(detail ? [detail] : [])],
      } : null);
    }
  };

  const handleCenter = () => {
    editorRef.current?.centerView();
    setZoom(Math.round((editorRef.current?.zoom || 1) * 100));
  };

  const toggleFullscreen = () => {
    const w = containerRef.current?.parentElement?.parentElement;
    if (!w) return;
    if (!document.fullscreenElement) { w.requestFullscreen?.(); setFullscreen(true); }
    else { document.exitFullscreen?.(); setFullscreen(false); }
  };

  // No project selected
  if (!selectedProjectId && !loadingProjects) {
    return (
      <div className="flex-1 flex flex-col min-h-0">
        <div className="flex items-center justify-between px-4 py-2 bg-muted/30">
          <span className="text-sm font-medium">Projetos de Topologia</span>
          <Button variant="outline" size="sm" onClick={openCreateModal}>
            <Plus className="h-4 w-4 mr-1" /> Novo Projeto
          </Button>
        </div>
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <p className="text-muted-foreground mb-3">Nenhuma topologia de comunicação nesta unidade</p>
            <Button onClick={openCreateModal}><Plus className="h-4 w-4 mr-2" /> Criar Primeiro Projeto</Button>
          </div>
        </div>
        <Dialog open={showCreateModal} onOpenChange={setShowCreateModal}>
          <DialogContent className="sm:max-w-md overflow-y-auto">
            <DialogHeader><DialogTitle className="flex items-center gap-2"><FolderPlus className="h-5 w-5" />Novo Projeto de Topologia</DialogTitle></DialogHeader>
            <div className="space-y-4 py-2"><div className="space-y-2"><Label htmlFor="pn">Nome do Projeto</Label><Input id="pn" placeholder="Ex: Monitoramento Usina" value={newProjectName} onChange={e => setNewProjectName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') createProject(); }} autoFocus /></div></div>
            <DialogFooter><Button variant="outline" onClick={() => setShowCreateModal(false)}>Cancelar</Button><Button onClick={createProject} disabled={!newProjectName.trim()}>Criar Projeto</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  if (catalogLoadError) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-3">
          <div className="text-destructive font-medium">Editor de topologia indisponível</div>
          <p className="text-sm text-muted-foreground">{catalogLoadError}</p>
          <p className="text-xs text-muted-foreground">
            Verifique se o backend esta no ar e que o endpoint /iot-catalog/device-catalog.js responde.
            Recarregue a pagina apos confirmar.
          </p>
          <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
            Recarregar pagina
          </Button>
        </div>
      </div>
    );
  }

  if (loadingProjects) {
    return (
      <div className="relative flex-1 min-h-[60vh]">
        <DiagramaSkeleton />
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">

      {/* View mode header */}
      {!editMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-2 bg-muted/30 min-h-[48px]">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 sm:flex-initial">
            <h3 className="flex text-sm font-semibold text-foreground items-center gap-2 min-w-0" title={tituloTopologia}>
              <Network className="h-4 w-4 shrink-0" />
              <span className="truncate">{tituloTopologia}</span>
            </h3>
            {/* Project tabs: com 1 projeto só o título basta (o nome do projeto virava o chip "IOT") */}
            <div className="flex items-center gap-0.5 sm:ml-2 min-w-0 overflow-x-auto shrink-0">
              {projects.length > 1 && projects.map(p => (
                <div key={p.id} className="flex items-center">
                  {renamingId === p.id ? (
                    <input autoFocus className="px-2 py-0.5 text-xs bg-background border rounded w-32" value={renameValue}
                      onChange={e => setRenameValue(e.target.value)}
                      onBlur={() => renameProject(p.id, renameValue)}
                      onKeyDown={e => { if (e.key === 'Enter') renameProject(p.id, renameValue); if (e.key === 'Escape') setRenamingId(null); }}
                    />
                  ) : (
                    <button onClick={() => setSelectedProjectId(p.id)} onDoubleClick={() => { setRenamingId(p.id); setRenameValue(p.nome); }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors truncate max-w-[55vw] sm:max-w-none ${p.id === selectedProjectId ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                      title="Duplo-clique para renomear">{p.nome}</button>
                  )}
                </div>
              ))}
              <button onClick={openCreateModal} className="px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground rounded-md hover:bg-muted shrink-0" title="Novo projeto"><Plus className="h-3.5 w-3.5" /></button>
            </div>
            <span className="hidden md:inline text-muted-foreground text-xs ml-2 shrink-0">{compCount} componentes · {connCount} conexões</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <Button variant="outline" size="sm" onClick={handleCenter}><ZoomIn className="h-4 w-4 mr-1" />{zoom}%</Button>
            <Button variant="outline" size="sm" onClick={toggleFullscreen}>{fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</Button>
            <Button variant="outline" size="sm" onClick={toggleSimulation}>
              <Play className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">{simulating ? 'Parar' : 'Simular'}</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => handleGenerateFirmware()}
              className={simulating ? 'border-amber-500 text-amber-600' : undefined}
              title={simulating
                ? 'Modo Simular ATIVO → gera firmware de LAB: dados plausíveis (sem periférico real), publica em TESTE/, sem OTA. Pare a simulação pra gerar o firmware real.'
                : 'Gera o firmware real do projeto'}>
              <Download className="h-4 w-4 sm:mr-1" />
              <span className="hidden sm:inline">{simulating ? 'Firmware 🧪' : 'Firmware'}</span>
            </Button>
            {simulating && (
              <Button variant="outline" size="sm" onClick={openCmdSimModal}
                className="border-amber-500 text-amber-600"
                title="Envia comando de teste pra TON de simulação (publica em TESTE/<tópico>/cmd). Testa o pipeline de comando sem tocar o equipamento de produção.">
                <Zap className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">Comando 🧪</span>
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setBenchTestModal({ selectedTest: 0, checklist: {} })}>
              <Zap className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">Teste Bancada</span>
            </Button>
            <Button variant={serialOpen ? 'default' : 'outline'} size="sm" onClick={() => setSerialOpen(!serialOpen)}>
              <Terminal className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">Serial</span>
            </Button>
            <Button variant="outline" size="sm" onClick={toggleEdit}>
              <Edit3 className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">Editar</span>
            </Button>
          </div>
        </div>
      )}

      {/* Edit mode toolbar — matches Unifilar style */}
      {editMode && (
        <div className="border-b bg-white dark:bg-gray-900 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3">
            <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
              <Network className="h-5 w-5" />
              {tituloTopologia}
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={saveCurrentDiagram} disabled={saving} className="flex items-center gap-2">
                {saving ? (
                  <><div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current" /><span className="hidden sm:inline">Salvando...</span></>
                ) : (
                  <><Save className="h-4 w-4" /><span className="hidden sm:inline">Salvar</span></>
                )}
              </Button>
              <div className="hidden md:flex text-xs text-muted-foreground items-center gap-3">
                <span>Componentes: {compCount}</span>
                <span>Conexões: {connCount}</span>
              </div>
              <Button variant="default" size="sm" onClick={toggleEdit} disabled={saving} className="flex items-center gap-2">
                <X className="h-4 w-4" /><span className="hidden sm:inline">Sair da Edição</span>
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 px-3 pb-3">
            {/* Tool mode */}
            <div className="flex items-center gap-2 border-r pr-4">
              <span className="text-sm font-medium">Modo:</span>
              <div className="flex gap-1">
                <Button variant={toolMode === 'move' ? 'default' : 'outline'} size="sm" onClick={() => setToolMode('move')} className="flex items-center gap-1">
                  <Move className="h-4 w-4" />Mover
                </Button>
                <Button variant={toolMode === 'select' ? 'default' : 'outline'} size="sm" onClick={() => setToolMode('select')} className="flex items-center gap-1">
                  <MousePointer2 className="h-4 w-4" />Selecionar
                </Button>
              </div>
            </div>
            {/* Add component */}
            <div className="flex items-center gap-2 border-r pr-4">
              <span className="text-sm font-medium">Adicionar:</span>
              <select
                className="h-8 px-3 py-1 text-sm border border-input bg-background rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-ring min-w-[220px]"
                onChange={(e) => {
                  const v = e.target.value;
                  e.target.value = '';
                  if (v === '__emulador__') setEmuModal({ comp: null });
                  else if (v) handleAddComponent(v);
                }}
                defaultValue=""
                data-testid="iot-add-select"
              >
                <option value="" disabled>Selecione um equipamento</option>
                {window.CATEGORIES?.map((cat: any) => (
                  <optgroup key={cat.id} label={cat.label}>
                    {cat.types.map((typeId: string) => {
                      const t = window.COMPONENT_TYPES?.[typeId];
                      return t ? <option key={typeId} value={typeId}>{t.label}</option> : null;
                    })}
                  </optgroup>
                ))}
                <optgroup label="Teste">
                  <option value="__emulador__">Emulador (PC no RS485)</option>
                </optgroup>
              </select>
            </div>
            {/* Zoom */}
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleCenter}><ZoomIn className="h-4 w-4 mr-1" />{zoom}%</Button>
              <Button variant="outline" size="sm" onClick={toggleFullscreen}>{fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</Button>
            </div>
          </div>
        </div>
      )}

      {/* Emulações ativas (continuam com o modal fechado) */}
      {emuAtivas.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-orange-500/30 bg-orange-500/10 px-3 py-1.5 text-xs" data-testid="emu-ativas">
          <span className="font-semibold text-orange-600 dark:text-orange-400">Emulando:</span>
          {emuAtivas.map((s) => (
            <button
              key={s.nodeId}
              type="button"
              className="rounded border border-orange-500/40 px-2 py-0.5 hover:bg-orange-500/20"
              onClick={() => {
                const c = (editorRef.current?.components || []).find((x: any) => x.id === s.nodeId);
                if (c) setEmuModal({ comp: { id: c.id, type: c.type, props: { ...c.props } } });
              }}
            >
              {s.nome} · end. {s.endereco} · {s.leituras} leituras
            </button>
          ))}
          <button type="button" className="ml-auto text-red-600 hover:underline" onClick={() => void emuladorSessoes.pararTodas()}>parar todas</button>
        </div>
      )}

      {/* Canvas */}
      <div id="iotDiagramCanvas" ref={containerRef} className="min-h-[360px] sm:min-h-[500px]" style={{ position: 'relative', overflow: 'hidden', background: '#0a0a0a', flex: '1 1 0%' }} />

      {/* Connection Context Menu */}
      {connMenu && (
        <div
          className="fixed z-[9999] rounded-lg shadow-2xl p-1.5 min-w-[180px] border"
          data-conn-menu
          style={{ left: connMenu.x, top: connMenu.y, background: '#1a1a2e', borderColor: '#2a2a4a' }}
          onMouseDown={e => e.stopPropagation()}
        >
          <div className="px-3 py-2 text-xs font-bold text-white border-b border-white/10 mb-1">
            Conexão: {connMenu.conn.style?.toUpperCase()}
          </div>
          {connMenu.allowed.map((style: string) => (
            <button
              key={style}
              className="w-full text-left px-3 py-2 text-sm rounded flex items-center gap-2 transition-colors"
              style={{
                color: connMenu.conn.style === style ? '#60a5fa' : '#e2e8f0',
                fontWeight: connMenu.conn.style === style ? 600 : 400,
                background: connMenu.conn.style === style ? 'rgba(96,165,250,0.1)' : 'transparent',
              }}
              onMouseEnter={e => { if (connMenu.conn.style !== style) (e.target as HTMLElement).style.background = 'rgba(255,255,255,0.08)'; }}
              onMouseLeave={e => { (e.target as HTMLElement).style.background = connMenu.conn.style === style ? 'rgba(96,165,250,0.1)' : 'transparent'; }}
              onClick={() => {
                if (editorRef.current) {
                  const c = editorRef.current.connections.find((x: any) => x.id === connMenu.conn.id);
                  if (c) { c.style = style; editorRef.current._renderAll(); editorRef.current.onChange?.(); }
                }
                setConnMenu(null);
              }}
            >
              {connMenu.conn.style === style ? '✓' : '\u00A0\u00A0'} {style.toUpperCase()}
            </button>
          ))}
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', marginTop: 4, paddingTop: 4 }}>
            <button
              className="w-full text-left px-3 py-2 text-sm rounded flex items-center gap-2 transition-colors"
              style={{ color: '#f87171' }}
              onMouseEnter={e => (e.target as HTMLElement).style.background = 'rgba(248,113,113,0.1)'}
              onMouseLeave={e => (e.target as HTMLElement).style.background = 'transparent'}
              onClick={() => {
                if (editorRef.current) {
                  editorRef.current.removeConnection(connMenu.conn.id);
                  editorRef.current.onChange?.();
                }
                setConnMenu(null);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Excluir Conexão
            </button>
          </div>
        </div>
      )}

      {/* Component Properties Modal */}
      {/* Associação na CRIAÇÃO: "qual ativo do unifilar é este?" */}
      <Dialog open={!!associarComp} onOpenChange={(o) => { if (!o) setAssociarComp(null); }}>
        <DialogContent className="sm:max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {String(associarComp?.type || '').toLowerCase() === 'power_meter' ? 'Qual disjuntor este Power Meter mede?'
                : isMedConcComp(associarComp?.type) ? 'Qual Medidor Concessionária do unifilar é este?' : <>Qual {String(associarComp?.type || '').toLowerCase().startsWith('ton')
                ? 'TON'
                : String(associarComp?.type || '').toLowerCase() === 'inversor'
                ? 'inversor'
                : String(associarComp?.type || '').toLowerCase() === 'rele_protecao'
                ? 'relé'
                : 'medidor'} do unifilar é este?</>}
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1 max-h-[50dvh] overflow-y-auto py-1">
            {associarLista.length === 0 && (
              isMedConcComp(associarComp?.type) ? (
                <p className="text-xs text-muted-foreground py-2">
                  Nenhum Medidor Concessionária desenhado no unifilar desta unidade. Desenhe-o no unifilar e associe depois nas propriedades deste medidor.
                </p>
              ) : String(associarComp?.type || '').toLowerCase() === 'power_meter' ? (
                <p className="text-xs text-muted-foreground py-2">
                  Nenhum disjuntor com SCS ligado nesta unidade. Ligue o SCS (medição PM) no cadastro do disjuntor no unifilar e associe depois nas propriedades do Power Meter.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground py-2">
                  Nenhum ativo dessa família disponível nesta unidade.
                  {!String(associarComp?.type || '').toLowerCase().startsWith('ton') && ' Crie um novo abaixo.'}
                </p>
              )
            )}
            {associarLista.map((a) => (
              <button
                key={a.id}
                onClick={() => aplicarVinculo(a.id)}
                className="text-left text-sm rounded border border-input px-3 py-2 hover:bg-accent"
              >
                {a.nome}
              </button>
            ))}
          </div>
          <DialogFooter className="gap-2">
            {!vinculaPorAlvo(associarComp?.type) && (
              <Button onClick={criarNovoAtivo} disabled={associarBusy}>
                <Plus className="h-4 w-4 mr-1" />
                {associarBusy ? 'Criando…' : 'Criar novo'}
              </Button>
            )}
            {/* TON sempre tem equipamento (comando/OTA ancoram nele) → sem "sem vínculo". */}
            {associarComp && !String(associarComp.type || '').toLowerCase().startsWith('ton') && (
              <Button variant="outline" onClick={() => setAssociarComp(null)}>
                {vinculaPorAlvo(associarComp.type) ? 'Associar depois' : 'Deixar sem vínculo'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <EmuladorModal
        open={!!emuModal}
        comp={emuModal?.comp ?? null}
        onClose={() => setEmuModal(null)}
        carregarAlvos={carregarAlvosEmulador}
        conflitoEndereco={conflitoEnderecoEmulador}
        onSalvar={salvarEmulador}
        onAbrirPropriedades={(id) => {
          const c = (editorRef.current?.components || []).find((x: any) => x.id === id);
          setEmuModal(null);
          if (c) void openComponentProps(c, true);
        }}
      />

      <Sheet open={propsModalOpen} onOpenChange={setPropsModalOpen}>
        <SheetContent side="right" className="w-full sm:max-w-xl p-0 flex flex-col gap-0">
          <SheetHeader className="px-5 py-4 border-b shrink-0 space-y-0">
            <SheetTitle className="flex items-center gap-2">
              {propsComp && <div className="w-3 h-3 rounded-full" style={{ background: propsComp._def?.color }} />}
              {propsComp?.props?.name || propsComp?._def?.label || 'Propriedades'}
            </SheetTitle>
          </SheetHeader>
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 py-3">
            {String(propsComp?.type ?? '') === 'meter_gateway' && (
              <div className="sm:col-span-2 rounded-md border bg-muted/30 p-3 space-y-2 text-xs">
                <div className="font-semibold text-sm">Como acessar o A966</div>
                <ol className="list-decimal pl-4 space-y-1 text-muted-foreground">
                  <li>Ligue o A966. No celular, abra o Wi-Fi e conecte na rede que <b>o próprio A966 cria</b> (aparece na lista quando ele está ligado).</li>
                  <li>Desligue os dados móveis do celular (senão o navegador tenta a internet e não abre a página).</li>
                  <li>No navegador, abra <b>http://192.168.4.1</b> e entre com usuário <b>IMS</b> e senha <b>IMS</b>.</li>
                  <li>Preencha cada tela com os valores abaixo e toque em <b>Salvar</b> em cada bloco.</li>
                </ol>
                <div className="font-semibold text-sm pt-1">Broker Aupus (padrão — não muda)</div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-muted-foreground">
                  <span>Broker</span><b className="text-foreground">72.60.158.163</b>
                  <span>Porta</span><b className="text-foreground">1883</b>
                  <span>TLS</span><b className="text-foreground">desligado</b>
                  <span>Plataforma</span><b className="text-foreground">Personalizado</b>
                  <span>Usuário / senha</span><span>pode deixar como está — o broker aceita conexão sem login</span>
                </div>
              </div>
            )}
            {camposProps.map((f: any) => (
              <Fragment key={f.key}>
                {f.section && (
                  <div className="sm:col-span-2 mt-1 border-b border-border pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {f.section}
                  </div>
                )}
              <div className={`space-y-1 ${(f.wide || f.key === 'equipamento_id') ? 'sm:col-span-2' : ''}`}>
                <Label className="text-xs">{f.label}</Label>
                {/* Caso especial: campo equipamento_id (TON) — vira picker em vez de
                    input texto livre. Lista TONs da unidade categorizados como 'TON'. */}
                {f.key === 'equipamento_id' && (
                  <>
                    <select
                      value={propsValues[f.key] ?? ''}
                      onChange={e =>
                        setPropsValues(prev => ({ ...prev, [f.key]: e.target.value }))
                      }
                      className="w-full h-8 text-sm rounded border border-input bg-background dark:bg-black px-2 focus:outline-none focus:ring-1 focus:ring-ring"
                    >
                      <option value="">— Selecionar equipamento do NexON —</option>
                      {availableTonsForPicker.map((ton) => (
                        <option key={ton.id} value={ton.id}>
                          {ton.nome}
                        </option>
                      ))}
                      {/* Se a TON atual nao esta na lista (deletada/categoria diferente), preserva o valor */}
                      {propsValues[f.key]
                        && !availableTonsForPicker.some((t) => t.id === propsValues[f.key])
                        && (
                          <option value={propsValues[f.key]} className="text-amber-600">
                            ⚠ {String(propsValues[f.key])} (fora da unidade ou removido)
                          </option>
                        )}
                    </select>
                    <p className="text-[10px] text-muted-foreground">
                      Vincula o ativo real desta unidade ao nó da topologia (TON, inversor ou medidor).
                    </p>
                    {String(propsComp?.type || '').toLowerCase().startsWith('ton')
                      && !String(propsValues['equipamento_id'] || '').trim() && (
                        <p className="text-[10px] text-sky-600">
                          ℹ Ao <b>salvar</b>, a TON é <b>criada e associada</b> automaticamente
                          (igual aos outros ativos). Preencha o <b>Tópico Base</b> (formato
                          PROPRIETARIO/ESTADO/PLANTA/INSTALACAO) para habilitar comando, OTA e telemetria —
                          pode ser depois.
                        </p>
                      )}
                    {String(propsComp?.type || '').toLowerCase().startsWith('ton')
                      && !!String(propsValues['equipamento_id'] || '').trim()
                      && !String(propsValues['mqtt_topic_base'] || '').trim() && (
                        <p className="text-[10px] text-amber-600">
                          ⚠ TON associada, mas <b>sem Tópico Base</b> — comando, OTA e telemetria ficam
                          inativos até você preencher o tópico e salvar.
                        </p>
                      )}
                  </>
                )}
                {f.key !== 'equipamento_id' && (f.type === 'text' || f.type === 'number') && (
                  <Input
                    type={f.type === 'number' ? 'number' : 'text'}
                    value={propsValues[f.key] ?? ''}
                    placeholder={f.placeholder || ''}
                    onChange={e => setPropsValues(prev => ({ ...prev, [f.key]: f.type === 'number' ? parseFloat(e.target.value) || 0 : e.target.value }))}
                    className="h-8 text-sm"
                  />
                )}
                {f.type === 'toggle' && (
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={!!propsValues[f.key]}
                      onChange={e => setPropsValues(prev => ({ ...prev, [f.key]: e.target.checked }))}
                      className="rounded"
                    />
                    <span className="text-xs text-muted-foreground">{f.label}</span>
                  </div>
                )}
                {f.type === 'select' && (
                  <select
                    value={propsValues[f.key] ?? ''}
                    onChange={e => setPropsValues(prev => ({ ...prev, [f.key]: e.target.value }))}
                    className="w-full h-8 text-sm rounded-md border bg-background px-2"
                  >
                    {f.options?.map((o: any) => <option key={o[0]} value={o[0]}>{o[1]}</option>)}
                  </select>
                )}
                {f.type === 'device_select' && (
                  <select
                    value={propsValues[f.key] ?? ''}
                    onChange={e => {
                      const catalogId = e.target.value;
                      setPropsValues(prev => {
                        const next: Record<string, unknown> = { ...prev, [f.key]: catalogId };
                        // Auto-preenche dados padrao do modelo selecionado (catalogo legado em JS, dev:any).
                        if (catalogId && typeof getCatalogDevice === 'function') {
                          const dev = getCatalogDevice(catalogId);
                          if (dev) {
                            if (dev.num_mppts !== undefined) next['num_mppts'] = dev.num_mppts;
                            if (dev.num_strings !== undefined) next['num_strings'] = dev.num_strings;
                            if (dev.modbus_address_default !== undefined && !next['modbus_address']) {
                              next['modbus_address'] = dev.modbus_address_default;
                            }
                          }
                        }
                        return next;
                      });
                    }}
                    className="w-full h-8 text-sm rounded-md border bg-background px-2"
                  >
                    <option value="">-- Selecionar Modelo --</option>
                    {(typeof getCatalogByType === 'function' ? getCatalogByType(f.device_type) : []).filter((d: any) => !(Array.isArray((f as any).excluir) && (f as any).excluir.includes(d.id))).map((d: any) => (
                      <option key={d.id} value={d.id}>
                        {d.fabricante} {d.modelo}{d.protocolo ? ` · ${String(d.protocolo).toUpperCase()}` : ''}
                      </option>
                    ))}
                  </select>
                )}
                {/* Ajuda do campo (catálogo/paleta: f.hint) — o formulário também instrui. */}
                {f.hint && <p className="text-[10px] leading-snug text-muted-foreground">{f.hint}</p>}
              </div>
              </Fragment>
            ))}

            {/* Instruções de instalação do MODELO escolhido (catálogo → instrucoes por contexto). */}
            {TIPOS_COM_INSTRUCAO.includes(String(propsComp?.type ?? '')) && (
              <div className="pt-3 border-t sm:col-span-2">
                <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setInstrucoesOpen(true)}>
                  <BookOpen className="h-4 w-4" />Instruções de instalação
                </Button>
              </div>
            )}

            {/* A966: não gera firmware — é o guia de instalação da interface web dele. */}
            {String(propsComp?.type ?? '') === 'meter_gateway' && (() => {
              const ed = editorRef.current;
              const comps: any[] = ed?.components ?? [];
              const conns: any[] = ed?.connections ?? [];
              const vizinhos = new Set<string>();
              for (const c of conns) {
                if (c?.from?.componentId === propsComp.id) vizinhos.add(c?.to?.componentId);
                if (c?.to?.componentId === propsComp.id) vizinhos.add(c?.from?.componentId);
              }
              // Prefere roteador/broker ligados ao A966; senão, o primeiro do projeto.
              const acha = (tipo: string) =>
                comps.find((c) => c.type === tipo && vizinhos.has(c.id)) ?? comps.find((c) => c.type === tipo);
              const medidor = comps.find((c) => c.type === 'medidor_comum' && vizinhos.has(c.id));
              return (
                <div className="space-y-2 pt-3 border-t sm:col-span-2">
                  <Label className="text-sm font-semibold">Guia de instalação do A966</Label>
                  <p className="text-[11px] text-muted-foreground">O A966 não usa firmware do NexON: configure-o pela interface web dele seguindo os passos abaixo (valores prontos para copiar).</p>
                  <GuiaInstalacaoA966
                    valores={propsValues}
                    roteador={acha('wifi_router')?.props ?? null}
                    broker={acha('mqtt_broker')?.props ?? null}
                    medidorNome={medidor ? String(medidor.props?.name ?? 'Medidor') : null}
                  />
                </div>
              );
            })()}

            {/* Power Meter: disjuntor associado (o PM é só-IoT; exibido via disjuntor). */}
            {isPmComp(propsComp?.type) && (
              <div className="space-y-1 pt-2 border-t sm:col-span-2">
                <Label className="text-xs">
                  {['medidor_comum', 'medidor_ssu'].includes(String(propsComp?.type ?? '').toLowerCase())
                    ? 'Medidor Concessionária associado (unifilar)'
                    : 'Disjuntor associado (unifilar)'}
                </Label>
                <select
                  value={propsValues['disjuntor_equipamento_id'] ?? ''}
                  onChange={e => setPropsValues(prev => ({ ...prev, disjuntor_equipamento_id: e.target.value }))}
                  className="w-full h-8 text-sm rounded border border-input bg-background dark:bg-black px-2 focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  <option value="">— Nenhum —</option>
                  {disjuntoresUnidade.map(d => (
                    <option key={d.id} value={d.id}>{d.nome}</option>
                  ))}
                  {propsValues['disjuntor_equipamento_id']
                    && !disjuntoresUnidade.some(d => d.id === propsValues['disjuntor_equipamento_id'])
                    && (
                      <option value={propsValues['disjuntor_equipamento_id']} className="text-amber-600">
                        ⚠ {String(propsValues['disjuntor_equipamento_id'])} (sem SCS, fora da unidade ou removido)
                      </option>
                    )}
                </select>
                <p className="text-[10px] text-muted-foreground">
                  {['medidor_comum', 'medidor_ssu'].includes(String(propsComp?.type ?? '').toLowerCase())
                    ? (disjuntoresUnidade.length === 0
                        ? 'Nenhum Medidor Concessionária desenhado no unifilar desta unidade.'
                        : 'Os dados da SSU aparecem ao clicar neste Medidor Concessionária no unifilar.')
                    : (disjuntoresUnidade.length === 0
                        ? 'Nenhum disjuntor com SCS ligado nesta unidade — ligue o SCS no cadastro do disjuntor (unifilar) para ele aparecer aqui.'
                        : 'Só disjuntores com SCS ligado. Os dados deste medidor aparecem ao clicar no disjuntor associado no unifilar.')}
                </p>
              </div>
            )}

            {/* Show connections */}
            {propsComp && editorRef.current && (() => {
              const conns = editorRef.current.connections.filter((c: any) =>
                c.from.componentId === propsComp.id || c.to.componentId === propsComp.id
              );
              if (conns.length === 0) return null;
              return (
                <div className="pt-2 border-t">
                  <Label className="text-xs">Conexões</Label>
                  <div className="space-y-1 mt-1">
                    {conns.map((c: any) => {
                      const otherId = c.from.componentId === propsComp.id ? c.to.componentId : c.from.componentId;
                      const other = editorRef.current.components.find((x: any) => x.id === otherId);
                      return (
                        <div key={c.id} className="flex justify-between text-xs p-1.5 rounded bg-muted/50">
                          <span className="font-medium">{c.style?.toUpperCase()}</span>
                          <span className="text-muted-foreground">{other?.props?.name || '?'}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>
          </div>
          <div className="px-5 py-3 border-t shrink-0 flex flex-wrap justify-end gap-2">
            {/* Vínculos por CAPACIDADE (Fase 7). O cadastro do unifilar DECLARA
                comando/status/medição; aqui se escolhe DE ONDE vem cada dado.
                Substitui "Configurar BOs/BIs/AIs" e "Configurações SCS". */}
            {String(propsComp?.type ?? '').toLowerCase().startsWith('ton') && (() => {
              const eid = String(propsValues.equipamento_id ?? '').trim();
              const nome = String(propsValues.name ?? propsComp?._def?.label ?? 'TON');
              const abas: Array<['comando' | 'status' | 'medicao', string]> = [
                ['comando', 'Comando'], ['status', 'Status'], ['medicao', 'Medições'],
              ];
              return abas.map(([k, rotulo]) => (
                <Button
                  key={k}
                  type="button"
                  variant="outline"
                  disabled={!eid}
                  title={eid ? `Vincular ${rotulo.toLowerCase()} dos elementos do unifilar` : 'Salve o diagrama primeiro (a TON é associada automaticamente)'}
                  onClick={() => { if (eid) setVinculosTon({ id: eid, nome, aba: k }); }}
                >
                  {rotulo}
                </Button>
              ));
            })()}
            {/* Botao "Configurar I/O" — devices com BI/BO no catalogo (relé, etc.). */}
            {tipoTemIo(propsComp?.type) && (
              <Button type="button" variant="outline" onClick={async () => {
                // FASE 6: lê o bo do VÍNCULO (fonte da verdade) antes de abrir; se falhar,
                // ioModalVinculoBo=null e o modal usa o props.io_config.bo (fallback).
                const relayEquipId = String((propsValues as any).equipamento_id ?? '').trim();
                const projId = selectedProjectIdRef.current;
                let boFromVinculo: Record<string, any> | null = null;
                if (relayEquipId && projId) {
                  try {
                    const proj = await iotApiService.projetarVinculosBo(projId);
                    boFromVinculo = (proj[relayEquipId] ?? {}) as Record<string, any>;
                  } catch (err) {
                    console.warn('[iot-diagram] Falha ao ler vínculos modbus_bo (fallback props):', err);
                  }
                }
                setIoModalVinculoBo(boFromVinculo);
                setIoModalOpen(true);
              }}>
                Configurar I/O
              </Button>
            )}
            {/* "Fechar" removido: "Salvar" já fecha (saveComponentProps). O X do sheet cancela sem salvar. */}
            <Button onClick={saveComponentProps}>Salvar</Button>
          </div>
        </SheetContent>
      </Sheet>

      {vinculosTon && (
        <VinculosTonSheet
          open
          onClose={() => setVinculosTon(null)}
          tonEquipId={vinculosTon.id}
          tonNome={vinculosTon.nome}
          abaInicial={vinculosTon.aba}
          onDeviceProps={aplicarPropsDevice}
        />
      )}

      {scsConfigTon && (
        <ConfigScsTonModal
          tonEquipId={scsConfigTon.id}
          tonNome={scsConfigTon.nome}
          onClose={() => setScsConfigTon(null)}
          onDeviceProps={aplicarPropsDevice}
        />
      )}

      <TonBoConfigModal
        open={boConfigOpen}
        onClose={() => setBoConfigOpen(false)}
        tonId={boConfigTonId}
        unidadeId={unidadeId}
        tonNome={boConfigTonNome}
      />

      <TonBiConfigModal
        open={biConfigOpen}
        onClose={() => setBiConfigOpen(false)}
        tonId={biConfigTonId}
        unidadeId={unidadeId}
        tonNome={biConfigTonNome}
      />

      <TonAiConfigModal
        open={aiConfigOpen}
        onClose={() => setAiConfigOpen(false)}
        tonId={aiConfigTonId}
        unidadeId={unidadeId}
        tonNome={aiConfigTonNome}
      />

      {/* Config de I/O genérica (catálogo-driven): relé e devices com BI/BO. */}
      <InstrucoesInstalacaoModal
        open={instrucoesOpen}
        onClose={() => setInstrucoesOpen(false)}
        catalogId={propsValues?.catalog_id}
        modeloNome={(() => {
          const d = typeof getCatalogDevice === 'function' && propsValues?.catalog_id ? (getCatalogDevice as any)(propsValues.catalog_id) : null;
          return d ? [d.fabricante, d.modelo].filter(Boolean).join(' ') : undefined;
        })()}
        contexto={contextoInstalacao(propsComp)}
      />
      <DeviceIoConfigModal
        open={ioModalOpen}
        onClose={() => setIoModalOpen(false)}
        compType={String(propsComp?.type ?? '')}
        compNome={String(propsValues.name ?? propsComp?._def?.label ?? '')}
        catalogId={String(propsValues.catalog_id ?? '')}
        unidadeId={unidadeId}
        ioConfig={ioModalConfig as DeviceIoConfig}
        onSave={async (ioCfg) => {
          if (!propsComp || !editorRef.current) return;
          // FASE 6: o COMANDO de relé (bo) é gravado DIRETO no vínculo (fonte da verdade).
          // Só depois que o vínculo confirma é que PARAMOS de persistir o bo no props —
          // aí o io_config.bo some do diagrama. Se a gravação falhar, mantemos o bo no
          // props como reserva (nada é perdido) e avisamos.
          const relayEquipId = String((propsValues as any).equipamento_id ?? '').trim();
          let vinculoOk = false;
          if (relayEquipId) {
            try {
              const escritos = await iotApiService.escreverVinculosBo(relayEquipId, (ioCfg.bo ?? {}) as any);
              // Só considera OK (e só remove o bo do props) se ALGO foi gravado — senão
              // mantém o io_config.bo no props como reserva (evita perder comando).
              vinculoOk = escritos > 0;
              if (!vinculoOk) {
                console.warn('[iot-diagram] Nenhum comando gravado no vínculo — mantendo io_config.bo no props (reserva).');
              }
            } catch (err) {
              console.warn('[iot-diagram] Falha ao gravar vínculos modbus_bo:', err);
              const { toast } = await import('sonner');
              toast.error('Não consegui salvar o comando do relé no servidor — mantido no diagrama como reserva.');
            }
          }
          // bi continua no props (status ainda é props-source). bo só some se o vínculo ok.
          const io_config: DeviceIoConfig = vinculoOk ? { bi: ioCfg.bi } : ioCfg;
          const merged = { ...propsValues, io_config };
          setPropsValues(merged);
          editorRef.current.updateComponentProps(propsComp.id, merged);
          void saveCurrentDiagram();
        }}
        onEnviarComando={async (cmdId, cmdLabel) => {
          if (!propsComp || !editorRef.current) return;
          // Resolve a TON gateway pela topologia (BFS nas conexões do diagrama):
          // o comando do relé vai pro tópico da TON que o lê; a TON faz o write Modbus.
          const ed: any = editorRef.current;
          const comps: any[] = ed.components ?? [];
          const conns: any[] = ed.connections ?? [];
          const isTon = (t: string) => String(t || '').toLowerCase().startsWith('ton');
          const adj = new Map<string, string[]>();
          for (const c of conns) {
            const a = c?.from?.componentId, b = c?.to?.componentId;
            if (!a || !b) continue;
            if (!adj.has(a)) adj.set(a, []);
            if (!adj.has(b)) adj.set(b, []);
            adj.get(a)!.push(b); adj.get(b)!.push(a);
          }
          const byId = new Map<string, any>(comps.map((c) => [c.id, c]));
          const start = propsComp.id;
          const visited = new Set<string>([start]);
          const queue: string[] = [start];
          let ton: any = null;
          while (queue.length) {
            const id = queue.shift() as string;
            const comp = byId.get(id);
            if (id !== start && comp && isTon(comp.type) && String(comp.props?.equipamento_id ?? '').trim()) { ton = comp; break; }
            for (const nb of (adj.get(id) ?? [])) { if (!visited.has(nb)) { visited.add(nb); queue.push(nb); } }
          }
          const { toast } = await import('sonner');
          if (!ton) { toast.error('TON gateway não encontrada — ligue o relé a uma TON (com equipamento) no diagrama.'); return; }
          const tonEquipId = String(ton.props.equipamento_id).trim();
          const relayName = String(propsValues.name ?? propsComp?._def?.label ?? '');
          try {
            const { equipamentosApi } = await import('@/services/equipamentos.services');
            const payload = JSON.stringify({ device: relayName, cmd: cmdId });
            const res = await equipamentosApi.sendCommand(tonEquipId, payload as never, false);
            const msg = (res as { msg?: string } | undefined)?.msg;
            toast.success(`"${cmdLabel}" enviado via ${String(ton.props?.name ?? 'TON')}`, { description: typeof msg === 'string' ? msg : undefined });
          } catch {
            toast.error(`Falha ao enviar "${cmdLabel}"`);
          }
        }}
      />

      {/* Create Project Modal */}
      <Dialog open={showCreateModal} onOpenChange={setShowCreateModal}>
        <DialogContent className="sm:max-w-md overflow-y-auto">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><FolderPlus className="h-5 w-5" />Novo Projeto de Topologia</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2"><div className="space-y-2"><Label htmlFor="project-name">Nome do Projeto</Label><Input id="project-name" placeholder="Ex: Monitoramento Usina" value={newProjectName} onChange={e => setNewProjectName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') createProject(); }} autoFocus /></div></div>
          <DialogFooter><Button variant="outline" onClick={() => setShowCreateModal(false)}>Cancelar</Button><Button onClick={createProject} disabled={!newProjectName.trim()}>Criar Projeto</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Serial Monitor Sheet */}
      <Sheet open={serialOpen} onOpenChange={(open: boolean) => { if (!open) { setSerialOpen(false); } }}>
        <SheetContent side="right" className={`${serialPanelCount === 2 ? 'w-full md:w-[850px] sm:max-w-[850px]' : 'w-full sm:w-[430px] sm:max-w-[430px]'} p-0 flex flex-col [&>button.absolute]:text-gray-400 [&>button.absolute]:hover:text-white [&>button.absolute]:bg-gray-800 [&>button.absolute]:rounded [&>button.absolute]:p-1 [&>button.absolute]:top-2.5 [&>button.absolute]:right-2.5 [&>button.absolute]:z-10`}>
          {/* Top bar */}
          <div className="flex items-center justify-between px-3 py-2 border-b bg-gray-900 shrink-0 pr-12">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-green-400" />
              <span className="text-sm font-bold text-white">Serial Monitor</span>
            </div>
            <button
              onClick={() => setSerialPanelCount(serialPanelCount === 1 ? 2 : 1)}
              className="text-xs px-2 py-1 bg-gray-700 text-gray-300 rounded hover:bg-gray-600"
              title={serialPanelCount === 1 ? 'Abrir segundo monitor' : 'Fechar segundo monitor'}
            >
              {serialPanelCount === 1 ? '+ Dual' : '- Single'}
            </button>
          </div>

          {/* Panel container */}
          <div className={`flex-1 flex ${serialPanelCount === 2 ? 'flex-row divide-x divide-gray-700' : 'flex-col'}`} style={{ minHeight: 0 }}>
            {Array.from({ length: serialPanelCount }).map((_, idx) => {
              const panel = serialPanels[idx];
              return (
                <div key={idx} className="flex-1 flex flex-col min-w-0" style={{ minHeight: 0 }}>
                  {/* Panel header */}
                  <div className="flex items-center justify-between px-3 py-1.5 bg-gray-900 border-b border-gray-700 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${panel.connected ? 'bg-green-500' : 'bg-gray-600'}`} />
                      <span className="text-[11px] text-gray-400 truncate max-w-[150px]">
                        {panel.connected ? panel.label || 'Conectado' : `Monitor ${idx + 1}`}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {!panel.connected ? (
                        <button onClick={() => serialConnect(idx)} className="text-[10px] px-2 py-0.5 bg-green-600 text-white rounded hover:bg-green-700">
                          Conectar
                        </button>
                      ) : (
                        <button onClick={() => serialDisconnect(idx)} className="text-[10px] px-2 py-0.5 bg-red-600 text-white rounded hover:bg-red-700">
                          Desconectar
                        </button>
                      )}
                      <button onClick={() => setSerialPanels(prev => {
                        const next = [...prev] as [typeof prev[0], typeof prev[1]];
                        next[idx] = { ...next[idx], lines: [] };
                        return next;
                      })} className="text-[10px] px-2 py-0.5 bg-gray-700 text-gray-400 rounded hover:bg-gray-600">
                        Limpar
                      </button>
                    </div>
                  </div>

                  {/* Terminal */}
                  <div
                    ref={serialLogRefs[idx]}
                    className="flex-1 overflow-y-auto bg-gray-950 px-2 py-1 font-mono text-[11px] leading-4 select-text"
                    style={{ minHeight: 0 }}
                  >
                    {panel.lines.length === 0 && (
                      <div className="text-gray-600 py-8 text-center text-[10px]">
                        <Terminal className="h-6 w-6 mx-auto mb-1 opacity-20" />
                        Clique "Conectar" | 115200 baud
                      </div>
                    )}
                    {panel.lines.map((line, i) => (
                      <div key={i} className={
                        line.startsWith('>')        ? 'text-cyan-400' :
                        line.startsWith('[OK]')     ? 'text-green-400' :
                        line.startsWith('[FAIL]')   ? 'text-red-400' :
                        line.startsWith('[ERRO')    ? 'text-red-400' :
                        line.startsWith('[CONECTADO') ? 'text-green-400 font-bold' :
                        line.startsWith('[DESCONECTADO') ? 'text-yellow-400 font-bold' :
                        line.startsWith('[MQTT]')   ? 'text-blue-400' :
                        line.startsWith('[WIFI]')   ? 'text-purple-400' :
                        line.startsWith('[LORA]')   ? 'text-orange-400' :
                        line.startsWith('[CMD]')    ? 'text-yellow-300' :
                        line.startsWith('[SCAN]')   ? 'text-teal-400' :
                        line.startsWith('[ETH]')    ? 'text-indigo-400' :
                        line.startsWith('===')      ? 'text-white font-bold' :
                                                      'text-gray-300'
                      }>{line}</div>
                    ))}
                  </div>

                  {/* Input */}
                  <div className="border-t border-gray-700 bg-gray-900 px-2 py-1.5 flex gap-1 shrink-0">
                    <input
                      type="text"
                      value={panel.input}
                      onChange={e => setSerialPanels(prev => {
                        const next = [...prev] as [typeof prev[0], typeof prev[1]];
                        next[idx] = { ...next[idx], input: e.target.value };
                        return next;
                      })}
                      onKeyDown={e => { if (e.key === 'Enter') serialSend(idx, panel.input); }}
                      placeholder={panel.connected ? 'Comando...' : 'Conecte primeiro'}
                      disabled={!panel.connected}
                      className="flex-1 bg-gray-800 text-white text-[11px] font-mono px-2 py-1 rounded border border-gray-700 focus:border-green-500 focus:outline-none disabled:opacity-40 min-w-0"
                    />
                    <button
                      onClick={() => serialSend(idx, panel.input)}
                      disabled={!panel.connected || !panel.input.trim()}
                      className="px-2 py-1 bg-green-600 text-white text-[10px] rounded hover:bg-green-700 disabled:opacity-30 shrink-0"
                    >
                      Enviar
                    </button>
                  </div>

                  {/* Quick commands */}
                  {panel.connected && (
                    <div className="border-t border-gray-700 bg-gray-900 px-2 py-1 shrink-0">
                      <div className="flex flex-wrap gap-0.5">
                        {['guia','help','id','all','scan','din','rtest','trtest','adc','pwmtest','eth','sd','modbus','lora eco'].map(cmd => (
                          <button
                            key={cmd}
                            onClick={() => serialSend(idx, cmd)}
                            className="px-1.5 py-0.5 text-[9px] font-mono bg-gray-800 text-green-400 rounded border border-gray-700 hover:bg-gray-700 hover:border-green-600"
                          >
                            {cmd}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>

      {/* Painel de Comando de Teste (modo Simular) — data-driven pelos pontos cadastrados, em TESTE/ */}
      {cmdSimModal && (
        <Dialog open={true} onOpenChange={() => setCmdSimModal(null)}>
          <DialogContent className="max-w-lg overflow-y-auto">
            <DialogHeader>
              <DialogTitle>🧪 Comando de Teste (Simulação)</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <p className="text-xs text-amber-600">
                Aciona os pontos <b>cadastrados</b> desta TON em <code>TESTE/&lt;tópico&gt;/cmd</code> — mesmo pulso ON→OFF do Unifilar, no tópico de teste. Os relés acionam de verdade na bancada. Não toca produção.
              </p>
              {/* TON selector */}
              <div className="flex flex-wrap gap-1">
                {cmdSimModal.tons.map((t, i) => (
                  <Button key={t.id} size="sm" variant={i === cmdSimModal.selected ? 'default' : 'outline'}
                    onClick={() => selectCmdSimTon(i)}>{t.name}</Button>
                ))}
              </div>

              {/* Board de bancada — auto-casado pelo NOME que o firmware 🧪 anuncia
                  (você não lida com MAC). MAC distinto do de campo => nunca aciona o real. */}
              {(() => {
                const tonName = cmdSimModal.tons[cmdSimModal.selected]?.name;
                const matched = cmdSimModal.benchSats.find((s: any) => s.label && s.label === tonName);
                const selectedSat = cmdSimModal.benchSats.find((s: any) => s.mac === cmdSimModal.testMac);
                return (
                  <div className="border rounded p-2 bg-amber-50/40">
                    <div className="flex items-center justify-between mb-1">
                      <Label className="text-xs font-semibold">Board de bancada</Label>
                      <Button size="sm" variant="ghost" className="h-6 px-2 text-xs"
                        onClick={loadBenchSats} disabled={cmdSimModal.benchLoading}>
                        {cmdSimModal.benchLoading ? '…' : '↻ atualizar'}
                      </Button>
                    </div>
                    {cmdSimModal.benchLoading ? (
                      <p className="text-[11px] text-muted-foreground">procurando boards de bancada…</p>
                    ) : cmdSimModal.benchSats.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground">
                        Nenhum board vivo no TESTE/. Grave o <b>Firmware 🧪</b> de <b>{tonName}</b> e ligue o board — ele se identifica e aparece aqui sozinho.
                      </p>
                    ) : matched ? (
                      <p className="text-[11px] text-green-700">
                        ✓ <b>{tonName}</b> → board vivo <code>{matched.mac}</code> ({Math.round((matched.ageMs || 0) / 1000)}s). Comandos roteados pra ele — cadastro intocado.
                      </p>
                    ) : (
                      <>
                        <p className="text-[11px] text-amber-700">
                          Nenhum board anunciou ser <b>{tonName}</b>. Regrave o <b>Firmware 🧪</b> (passa a se identificar sozinho) ou escolha manualmente:
                        </p>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {cmdSimModal.benchSats.map((s: any) => (
                            <Button key={s.mac} size="sm" variant={cmdSimModal.testMac === s.mac ? 'default' : 'outline'}
                              className="h-7 text-[11px]"
                              onClick={() => setCmdSimModal((m) => m && ({ ...m, testMac: s.mac, result: null }))}>
                              <span className={s.label ? '' : 'font-mono'}>{s.label || s.mac}</span>
                              <span className="opacity-50 ml-1">{Math.round((s.ageMs || 0) / 1000)}s</span>
                            </Button>
                          ))}
                        </div>
                        {selectedSat && (
                          <p className="text-[10px] text-green-700 mt-1">
                            Roteando pro board <code>{selectedSat.label || selectedSat.mac}</code> (cadastro intocado).
                          </p>
                        )}
                      </>
                    )}
                  </div>
                );
              })()}

              {cmdSimModal.loading && <p className="text-sm text-muted-foreground">Carregando pontos cadastrados…</p>}
              {cmdSimModal.loadErr && <p className="text-sm text-red-600">Erro ao carregar pontos: {cmdSimModal.loadErr}</p>}

              {!cmdSimModal.loading && !cmdSimModal.loadErr && (
                <>
                  {/* COMANDOS (BOs) agrupados por dispositivo */}
                  {cmdSimModal.bos.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Nenhum comando cadastrado nesta TON. Configure os pontos (BO) em <b>"Configurar pontos"</b> do equipamento — vincule o dispositivo (ex. SoftStarter) a um relé.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <Label className="text-xs font-semibold">Comandos</Label>
                      {Object.entries(groupBosByDevice(cmdSimModal.bos)).map(([dev, list]) => (
                        <div key={dev} className="border rounded p-2">
                          <div className="text-xs text-muted-foreground mb-1">{dev}</div>
                          <div className="flex flex-wrap gap-1">
                            {(list as any[]).map((bo: any) => bo.pulso_ms === 0 ? (
                              // Saída ON/OFF (alto permanente): liga e desliga separados
                              <span key={bo.id || bo.bo_numero} className="inline-flex">
                                <Button size="sm" variant="outline" className="h-7 rounded-r-none"
                                  disabled={cmdSimModal.acting === bo.ponto.id}
                                  onClick={() => acionarSimPonto(bo, true)}>
                                  <Power className="h-3 w-3 mr-1" />
                                  {bo.ponto.nome} ON<span className="opacity-50 ml-1">R{bo.bo_numero}</span>
                                </Button>
                                <Button size="sm" variant="outline" className="h-7 rounded-l-none border-l-0"
                                  disabled={cmdSimModal.acting === bo.ponto.id}
                                  onClick={() => acionarSimPonto(bo, false)}>
                                  OFF
                                </Button>
                              </span>
                            ) : (
                              <Button key={bo.id || bo.bo_numero} size="sm" variant="outline" className="h-7"
                                disabled={cmdSimModal.acting === bo.ponto.id}
                                onClick={() => acionarSimPonto(bo)}>
                                <Power className="h-3 w-3 mr-1" />
                                {bo.ponto.nome}<span className="opacity-50 ml-1">R{bo.bo_numero}</span>
                              </Button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* STATUS (BIs cadastrados) */}
                  {cmdSimModal.bis.length > 0 && (
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Status (entradas cadastradas)</Label>
                      <div className="flex flex-wrap gap-1">
                        {cmdSimModal.bis.map((bi: any) => (
                          <span key={bi.id || bi.bi_numero} className="text-xs border rounded px-2 py-0.5 text-muted-foreground">
                            {bi.ponto.nome} <span className="opacity-50">({bi.ponto.equipamento_nome} · D{bi.bi_numero})</span>
                          </span>
                        ))}
                      </div>
                      <p className="text-[10px] text-muted-foreground">Estado ao vivo do BI ainda não em simulação (o backend lê do tópico real, não do TESTE/).</p>
                    </div>
                  )}
                </>
              )}

              {/* Resultado do acionamento */}
              {cmdSimModal.result && (
                <div className={`text-sm rounded p-2 ${cmdSimModal.result.ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                  {cmdSimModal.result.ok ? '✅ ' : '❌ '}{cmdSimModal.result.text}
                </div>
              )}

              {/* Comando manual (avançado) */}
              <details className="text-xs">
                <summary className="cursor-pointer text-muted-foreground">Comando manual (avançado)</summary>
                <div className="flex gap-2 mt-1">
                  <Input value={cmdSimModal.manualCmd}
                    onChange={(e) => setCmdSimModal({ ...cmdSimModal, manualCmd: e.target.value })}
                    placeholder="ex: r1 on, status"
                    onKeyDown={(e) => { if (e.key === 'Enter') sendSimManual(); }} />
                  <Button size="sm" onClick={sendSimManual} disabled={cmdSimModal.sendingManual || !cmdSimModal.manualCmd.trim()}>
                    {cmdSimModal.sendingManual ? '…' : 'Enviar'}
                  </Button>
                </div>
              </details>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Bench Test Modal */}
      {benchTestModal && window.BENCH_TESTS && (
        <Dialog open={true} onOpenChange={() => setBenchTestModal(null)}>
          <DialogContent className="sm:max-w-3xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Zap className="h-5 w-5" />
                Teste de Bancada
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4">
              {/* Test selector */}
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">Tipo de Teste:</span>
                <select
                  className="h-8 px-3 py-1 text-sm border rounded-md bg-background flex-1"
                  value={benchTestModal.selectedTest}
                  onChange={e => setBenchTestModal({ selectedTest: parseInt(e.target.value), checklist: {} })}
                >
                  {window.BENCH_TESTS.map((t: any, i: number) => (
                    <option key={t.id} value={i}>{t.name} v{t.version} — {t.category}</option>
                  ))}
                </select>
              </div>

              {(() => {
                const test = window.BENCH_TESTS[benchTestModal.selectedTest];
                if (!test) return null;
                return (
                  <>
                    {/* Description */}
                    <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-md p-3">
                      <p className="text-sm">{test.description}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Compativel: {test.targets.map((t: string) => t.toUpperCase()).join(', ')}
                      </p>
                    </div>

                    {/* Instructions */}
                    <div>
                      <p className="text-sm font-medium mb-2">Instrucoes:</p>
                      <ol className="text-xs space-y-1 list-decimal list-inside text-muted-foreground">
                        {test.instructions.map((inst: string, i: number) => (
                          <li key={i}>{inst}</li>
                        ))}
                      </ol>
                    </div>

                    {/* Commands */}
                    {test.commands.length > 0 && (
                      <div>
                        <p className="text-sm font-medium mb-2">Comandos Serial Monitor:</p>
                        <div className="bg-gray-900 rounded-md p-3 max-h-48 overflow-y-auto">
                          <table className="w-full text-xs font-mono">
                            <tbody>
                              {test.commands.map((c: any, i: number) => (
                                <tr key={i} className="border-b border-gray-700 last:border-0">
                                  <td className="text-green-400 py-1 pr-4 whitespace-nowrap font-bold">{c.cmd}</td>
                                  <td className="text-gray-400 py-1">{c.desc}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Checklist */}
                    {(() => {
                      const totalItens = test.checklist.length;
                      const marcados = test.checklist.filter((c: any) => benchTestModal.checklist[c.key]).length;
                      const todosMarcados = totalItens > 0 && marcados === totalItens;
                      const toggleTodos = () => {
                        const novoEstado = !todosMarcados;
                        setBenchTestModal(prev => prev ? {
                          ...prev,
                          checklist: test.checklist.reduce(
                            (acc: Record<string, boolean>, c: any) => {
                              acc[c.key] = novoEstado;
                              return acc;
                            },
                            { ...prev.checklist },
                          ),
                        } : null);
                      };
                      return (
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <p className="text-sm font-medium">Checklist de Validacao:</p>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={toggleTodos}
                            >
                              {todosMarcados ? 'Limpar todos' : 'Selecionar todos'}
                            </Button>
                          </div>
                          <div className="space-y-1">
                            {test.checklist.map((c: any) => (
                              <label key={c.key} className="flex items-center gap-2 text-xs cursor-pointer hover:bg-muted/50 rounded px-2 py-1">
                                <input
                                  type="checkbox"
                                  checked={benchTestModal.checklist[c.key] || false}
                                  onChange={e => setBenchTestModal(prev => prev ? {
                                    ...prev,
                                    checklist: { ...prev.checklist, [c.key]: e.target.checked }
                                  } : null)}
                                  className="rounded"
                                />
                                <span className={benchTestModal.checklist[c.key] ? 'text-green-600 dark:text-green-400 line-through' : ''}>
                                  {c.item}
                                </span>
                              </label>
                            ))}
                          </div>
                          <p className="text-xs text-muted-foreground mt-2">
                            {marcados} / {totalItens} itens verificados
                          </p>
                        </div>
                      );
                    })()}
                  </>
                );
              })()}
            </div>

            {(() => {
              const test = window.BENCH_TESTS[benchTestModal.selectedTest];
              const modelo = modeloOtaTeste(test?.bin);
              if (!test || !modelo) return null;
              const tons = (editorRef.current?.components || [])
                .filter((c: any) => typeof c.type === 'string' && (test.targets || []).includes(c.type) && String(c.props?.equipamento_id || '').trim())
                .map((c: any) => ({ id: String(c.props.equipamento_id).trim(), name: c.props?.name || c.type }));
              const sel = benchTestModal.otaTon && tons.some((t: any) => t.id === benchTestModal.otaTon) ? benchTestModal.otaTon : tons[0]?.id;
              return (
                <div className="border rounded-md p-3 space-y-2">
                  <p className="text-sm font-medium">Gravar por OTA (TON em campo, cabo ou WiFi)</p>
                  {tons.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Nenhuma TON compatível ({test.targets.map((t: string) => t.toUpperCase()).join(', ')}) com equipamento NexOn neste diagrama.</p>
                  ) : (
                    <div className="flex items-center gap-2">
                      <select className="h-8 px-3 py-1 text-sm border rounded-md bg-background flex-1" value={sel}
                        onChange={e => setBenchTestModal(prev => prev ? { ...prev, otaTon: e.target.value, otaMsg: undefined } : null)}>
                        {tons.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                      <Button size="sm" disabled={!!benchTestModal.otaEnviando}
                        onClick={() => { const t = tons.find((x: any) => x.id === sel); if (t) void enviarTesteOta(t.id, t.name, modelo); }}>
                        Enviar teste por OTA
                      </Button>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">Para voltar ao firmware normal: Firmware → Implantar OTA nesta mesma TON — o NexON manda também pelo canal de teste.</p>
                  {benchTestModal.otaMsg && <p className="text-xs">{benchTestModal.otaMsg}</p>}
                </div>
              );
            })()}

            <DialogFooter className="flex gap-2">
              {window.BENCH_TESTS[benchTestModal.selectedTest]?.bin && (
                <>
                  <Button variant="outline" onClick={async () => {
                    const test = window.BENCH_TESTS[benchTestModal.selectedTest];
                    try {
                      const resp = await fetch(`/iot-compile/prebuilt/${test.bin}`);
                      const data = await resp.json();
                      if (data.firmware) {
                        const binBytes = Uint8Array.from(atob(data.firmware), c => c.charCodeAt(0));
                        const blob = new Blob([binBytes], { type: 'application/octet-stream' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `${test.bin}`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }
                    } catch (e) {
                      alert('Erro ao baixar firmware de teste');
                    }
                  }}>
                    <Download className="h-4 w-4 mr-1" /> Baixar .bin
                  </Button>
                  <Button onClick={async () => {
                    const test = window.BENCH_TESTS[benchTestModal.selectedTest];
                    try {
                      setBenchTestModal(prev => prev ? { ...prev, checklist: { ...prev.checklist, _flashing: true } } : null);
                      const resp = await fetch(`/iot-compile/prebuilt/${test.bin}`);
                      const data = await resp.json();
                      if (!data.firmware) { alert('Firmware nao encontrado no servidor'); return; }

                      const logs: string[] = [];
                      const success = await flashESP32(data.firmware, (msg) => {
                        logs.push(msg);
                      }, typeof test.binAddress === 'number' ? test.binAddress : 0x10000);

                      if (success) {
                        alert('Firmware de teste gravado com sucesso!\n\nAbra o Serial Monitor (115200 baud) e digite "help".');
                      } else {
                        alert('Falha na gravacao.\n\nLog:\n' + logs.slice(-5).join('\n'));
                      }
                    } catch (e: unknown) {
                      alert('Erro: ' + (e instanceof Error ? e.message : String(e)));
                    } finally {
                      setBenchTestModal(prev => prev ? { ...prev, checklist: { ...prev.checklist, _flashing: false } } : null);
                    }
                  }}>
                    <Zap className="h-4 w-4 mr-1" /> Gravar via USB
                  </Button>
                </>
              )}
              <Button variant="outline" onClick={() => setBenchTestModal(null)}>Fechar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Firmware Build & Flash Modal */}
      {firmwareModal && (
        <Dialog open={true} onOpenChange={() => setFirmwareModal(null)}>
          <DialogContent className="w-[95vw] sm:max-w-2xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Zap className="h-5 w-5" />
                Firmware - Compilar e Gravar
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4">
              {/* TON selector */}
              {firmwareModal.projects.length > 1 && (
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">Controlador:</span>
                  <select
                    className="h-8 px-3 py-1 text-sm border rounded-md bg-background"
                    value={firmwareModal.selected}
                    onChange={e => setFirmwareModal(prev => prev ? { ...prev, selected: parseInt(e.target.value), status: 'idle', log: [], binData: null, macUsb: undefined } : null)}
                  >
                    {firmwareModal.projects.map((p: any, i: number) => {
                      // Rótulo limpo: nome do equipamento NexOn vinculado (resolvido
                      // em handleGenerateFirmware -> _displayName, ex: "TON4-1").
                      // Fallback: nome do componente no diagrama (se renomeado) >
                      // "tipo #índice" como último recurso (garante unicidade).
                      const spec = p.spec || {};
                      const tonType = spec.tonType?.toUpperCase() || 'TON';
                      const label = p._displayName
                        || (p.name && p.name !== tonType ? p.name : '')
                        || `${tonType} #${i + 1}`;
                      return (
                        <option key={i} value={i}>{label}</option>
                      );
                    })}
                  </select>
                </div>
              )}

              {/* Warnings */}
              {firmwareModal.projects[firmwareModal.selected]?.warnings?.length > 0 && (
                <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-md p-3">
                  <p className="text-sm font-medium text-yellow-800 dark:text-yellow-200 mb-1">Avisos:</p>
                  {firmwareModal.projects[firmwareModal.selected].warnings.map((w: string, i: number) => (
                    <p key={i} className="text-xs text-yellow-700 dark:text-yellow-300">- {w}</p>
                  ))}
                </div>
              )}

              {/* Project info */}
              <div className="bg-muted/50 rounded-md p-3 text-xs font-mono">
                <p><strong>Projeto:</strong> {
                  firmwareModal.projects[firmwareModal.selected]?._displayName
                  || firmwareModal.projects[firmwareModal.selected]?.name
                }</p>
                <p><strong>Tipo:</strong> {firmwareModal.projects[firmwareModal.selected]?.spec?.tonType?.toUpperCase()}</p>
                <p><strong>Arquivos:</strong> {Object.keys(firmwareModal.projects[firmwareModal.selected]?.files || {}).join(', ')}</p>
                {firmwareModal.projects[firmwareModal.selected]?.spec?.rs485_devices?.length > 0 && (
                  <p><strong>Dispositivos RS485:</strong> {firmwareModal.projects[firmwareModal.selected].spec.rs485_devices.map((d: any) => d.name).join(', ')}</p>
                )}
              </div>

              {firmwareModal.macUsb && (
                <div className={`rounded-md border p-3 text-sm ${firmwareModal.macUsb.salvo
                  ? 'border-green-300 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-900/20 dark:text-green-200'
                  : 'border-yellow-300 bg-yellow-50 text-yellow-900 dark:border-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-200'}`}>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">MAC da TON:</span>
                    <code className="font-mono">{firmwareModal.macUsb.mac}</code>
                    <Button size="sm" variant="ghost" className="h-6 px-2 text-xs"
                      onClick={() => navigator.clipboard?.writeText(firmwareModal.macUsb!.mac)}>Copiar</Button>
                  </div>
                  <p className="text-xs mt-1">{firmwareModal.macUsb.salvo ? '✓ ' : '⚠ '}{firmwareModal.macUsb.msg}</p>
                </div>
              )}

              {(firmwareModal.status === 'deployed' || firmwareModal.status === 'done') && firmwareModal.otaEquipamentoId && (
                <AcompanhamentoOta equipamentoId={firmwareModal.otaEquipamentoId} />
              )}

              {/* Log output */}
              {firmwareModal.log.length > 0 && (
                <div className="bg-gray-900 text-green-400 rounded-md p-3 text-xs font-mono max-h-48 overflow-y-auto">
                  {firmwareModal.log.map((line, i) => (
                    <div key={i} className={line.startsWith('ERRO') ? 'text-red-400' : ''}>{line}</div>
                  ))}
                  {firmwareModal.status === 'compiling' && (
                    <div className="animate-pulse">Compilando...</div>
                  )}
                </div>
              )}
            </div>

            <DialogFooter className="flex gap-2">
              {firmwareModal.status === 'idle' && (
                <>
                  <Button variant="outline" onClick={firmwareDownloadCode}>
                    <Download className="h-4 w-4 mr-1" /> Codigo Fonte
                  </Button>
                  {firmwareModal.simulate ? (
                    <span className="text-xs text-amber-600 self-center mr-auto" title="Firmware de simulação não usa OTA: o OTA registra versão/MAC no banco e mira o equipamento real. Grave por USB.">
                      🧪 Simulação — só USB (não toca o banco)
                    </span>
                  ) : (
                    <Button variant="outline" onClick={firmwareDeployOta} title="Compila no servidor e envia OTA via MQTT (TON em campo)">
                      <Zap className="h-4 w-4 mr-1" /> Implantar OTA
                    </Button>
                  )}
                  <Button onClick={firmwareCompile} title="Compila no servidor para gravar via USB local (Web Serial)">
                    <Zap className="h-4 w-4 mr-1" /> Compilar
                  </Button>
                </>
              )}
              {firmwareModal.status === 'compiling' && (
                <Button disabled><div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current mr-2" /> Compilando...</Button>
              )}
              {firmwareModal.status === 'deploying' && (
                <Button disabled><div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current mr-2" /> Implantando OTA...</Button>
              )}
              {firmwareModal.status === 'compiled' && (
                <>
                  <Button variant="outline" onClick={firmwareDownloadCode}>
                    <Download className="h-4 w-4 mr-1" /> Codigo Fonte
                  </Button>
                  <Button variant="outline" onClick={firmwareDownloadBin}>
                    <Download className="h-4 w-4 mr-1" /> Baixar .bin
                  </Button>
                  <Button onClick={firmwareFlash}>
                    <Zap className="h-4 w-4 mr-1" /> Gravar via USB
                  </Button>
                </>
              )}
              {firmwareModal.status === 'deployed' && (
                <Button variant="outline" onClick={() => setFirmwareModal(null)}>
                  Fechar
                </Button>
              )}
              {firmwareModal.status === 'done' && (
                <>
                  <Button variant="outline" onClick={firmwareDownloadBin}>
                    <Download className="h-4 w-4 mr-1" /> Baixar .bin
                  </Button>
                  <Button variant="outline" onClick={() => setFirmwareModal(null)}>
                    Fechar
                  </Button>
                </>
              )}
              {firmwareModal.status === 'error' && (
                <>
                  <Button variant="outline" onClick={firmwareDownloadCode}>
                    <Download className="h-4 w-4 mr-1" /> Ver Codigo
                  </Button>
                  <Button onClick={firmwareCompile}>
                    <Zap className="h-4 w-4 mr-1" /> Tentar Novamente
                  </Button>
                </>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
