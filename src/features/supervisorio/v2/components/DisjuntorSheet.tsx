import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Activity } from 'lucide-react';
import { api } from '@/config/api';
import { acionarPontoApi } from '@/services/acionar-ponto.services';
import { useUserStore } from '@/store/useUserStore';
import { PainelOscilografias } from '@/features/oscilografias/PainelOscilografias';
import { useOscilografiasResumo } from '@/features/oscilografias/useOscilografiasResumo';
import { useBuscarCameraDoEquipamento } from '@/features/supervisorio/cameras/hooks/useCamerasDoEquipamento';
import type { CameraDoEquipamento } from '@/features/supervisorio/cameras/types';
import { SsuOperacao } from './sheets/MedidorSheet';
import { NX, NX_MONO, s, NxShell, NxDialog, NxDialogButtons, NxTabsLinha, type NxTone } from './sheets/nxMock';
import { HistoricoEventosCard } from '@/features/historico-eventos/HistoricoEventosCard';
import { Bloco, Rotulo, RotulosUnifilar, Exclama, LinhasNx, Duas, Coluna } from './sheets/InversorSheet';
import { GraficoFluxoDJ } from './disjuntor/GraficoFluxoDJ';
import { DisjuntorMedicao, SeloMedicao } from './disjuntor/DisjuntorMedicao';
import { comSinal, fpDasFases, fpTotal, situacaoMedicao } from './disjuntor/medicao';
import { DialogoComandoCamera, TEMPO_LIMITE_COMANDO_S } from './disjuntor/DialogoComandoCamera';

/**
 * Modal do DJ no web — tela "Equipamento · DJ UBS" do app (NEXON-5) adaptada ao
 * padrão dos modais web (Pivô/Medidor). Data-driven pelo que foi DECLARADO no
 * cadastro (colunas scs_*) e VINCULADO no arqIoT (PM/relé/ton_bo). Lê:
 *   - GET /iot/disjuntor/:id/scs-bundle  (declaração + PM + fonte de status + comandos)
 *   - GET /equipamentos/:pmId/dados/atual  (telemetria do PM associado — medição 'pm')
 *   - GET /equipamentos/:releId/dados/atual (status aberto/fechado via relé; medição 'ied')
 *   - GET /equipamentos-dados/:pmId/fluxo (gráfico consumida × injetada, NEXON-219)
 *   - GET /cameras/do-equipamento/:id (vídeo no diálogo de Abrir/Fechar, NEXON-219)
 * Comando: POST /equipamentos/:id/pontos/:pontoId/acionar — o ponto Abrir/Fechar vem
 * de `comandos` (ton_bo), sempre com o diálogo "Abrir/Fechar <DJ>?".
 *
 * Layout (NEXON-219, mockup web-modal): esquerda = Proteção atuada (só com proteção/86) →
 * Posição · Comando · Mola (três colunas) → botão de comando → Fase (FF | FN); direita = Potência;
 * largura total = Gráfico → Histórico de eventos (compacto). Oscilografias pelo ícone do cabeçalho.
 *
 * DJ SÓ COM MEDIÇÃO (PM alocado, sem comando e sem status, NEXON-256): mesma grade, com o cartão Custo no
 * lugar do status e do botão, «Grandezas» com sinal e o selo de comunicação no cabeçalho (DisjuntorMedicao).
 */
interface Bundle {
  equipamento: { id: string; nome: string | null; tipo?: string | null };
  scs: { habilitado: boolean; comando: boolean; status: boolean; medicao: string };
  pm: { equipamento_id: string; nome: string | null } | null;
  status_fonte: { rele_equipamento_id: string; rele_nome: string | null; campo_aberto: string | null; campo_fechado: string | null } | null;
  comandos: Array<{ ponto: string; ponto_id: string; bo_numero: number; pulso_ms: number; ton_id: string }>;
  cadastro?: { corrente_nominal_a: number | null; tensao_nominal_v: number | null; alimentado_por: string[]; alimenta: string[] };
  manobras?: { hoje: number; ultima_em: string | null; ultima_msg: string | null };
  pm_hoje?: { fp_min: number | null; pt_max_kw: number | null; corrente_max_a?: number | null; leituras: number } | null;
  /** NEXON-217: Reset remoto do relé bloqueado até a validação; true só no DJ/relé liberado. */
  reset_remoto_liberado?: boolean;
}

type Telemetria = Record<string, unknown>;

/** Diálogo com câmera: espera do relé até a posição nova (NEXON-219). */
const ESPERA_POSICAO_MS = TEMPO_LIMITE_COMANDO_S * 1000;
/** Depois de «confirmado pelo equipamento», o diálogo com câmera fecha sozinho. */
const FECHA_CONCLUIDO_MS = 2_000;
const POLL_POSICAO_MS = 1_000;

/** created_at vem sem fuso (UTC) → Date local. */
const dataUtc = (iso?: string | null) => {
  if (!iso) return null;
  const d = new Date(/Z|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

type Acao = 'Abrir' | 'Fechar' | 'Reset';

/**
 * Relé de proteção usado como medição (URP6000: va/ia/pa_total/freq/cosfi_*) publica nomes
 * diferentes do contrato do medidor (Va/Ia/Pt/Freq/FPt). Normaliza para o contrato do medidor
 * sem sobrescrever o que já vier nele. Potências do relé já vêm em W/var (manual, reg 0815).
 * O reativo total do URP6000 (reg 0816) não tem sinal → `_qSemSinal`: não dá para dizer
 * indutivo/capacitivo (antes, injetando com Q ≥ 0 virava sempre "capacitivo").
 */
function medicaoNormalizada<T extends Record<string, unknown> | null | undefined>(d: T): T {
  if (!d || d.Pt != null || d.pa_total == null && d.va == null && d.ia == null) return d;
  const n = (k: string) => { const v = Number(d[k]); return d[k] == null || d[k] === '' || !Number.isFinite(v) ? null : v; };
  const P = n('pa_total'), Q = n('pr_total');
  const S = P != null && Q != null ? Math.hypot(P, Q) : null;
  const cos = ['cosfi_a', 'cosfi_b', 'cosfi_c'].map(n).filter((v): v is number => v != null);
  const out: Record<string, unknown> = { ...d };
  const set = (k: string, v: unknown) => { if (out[k] == null && v != null) out[k] = v; };
  set('Pt', P); set('Qt', Q); set('St', S);
  set('FPt', S && S > 0 && P != null ? P / S : cos.length ? cos.reduce((a, b) => a + b, 0) / cos.length : null);
  set('Freq', n('freq'));
  (['a', 'b', 'c'] as const).forEach((f) => { set(`I${f}`, n(`i${f}`)); set(`V${f}`, n(`v${f}`)); });
  set('In', n('in'));
  if (Q != null && d.Qt == null) out._qSemSinal = true;
  return out as T;
}

// Bandeirolas de proteção publicadas pelo relé (URP6000: f27a, f51n, f86…). Fase no sufixo.
// Nomes curtos: o cartão mostra «Trip: <nome>» numa linha só.
const PROTECOES: Array<[RegExp, string]> = [
  [/^f27([abcn])?$/, 'Subtensão (27)'], [/^f59([abcn])?$/, 'Sobretensão (59)'],
  [/^f50([abcn])?$/, 'Sobrecorrente Inst. (50)'], [/^f51([abcn])?$/, 'Sobrecorrente Temp. (51)'],
  [/^f67([abcn])?$/, 'Sobrecorrente Dir. (67)'], [/^f32([abcn])?$/, 'Potência Dir. (32)'],
  [/^f46()$/, 'Deseq. Corrente (46)'], [/^f47()$/, 'Seq. de Fase (47)'],
  [/^f78()$/, 'Osc. Potência (78)'], [/^f81()$/, 'Frequência (81)'],
  [/^f86()$/, 'Bloqueio (86)'], [/^fba()$/, 'Falha Bobina Abertura'],
  // ABB Emax 2 (Ekip): funções LSIG e 2º estágio, sem fase no nome.
  [/^f49_L$/, 'Sobrecarga L (49)'], [/^f51_S2?$/, 'Curto retardado S (51)'],
  [/^f50_I(?:inst)?$/, 'Curto instantâneo I (50)'], [/^f51G(?:_ext)?$/, 'Falta à terra G (51G)'],
  [/^f27_2$/, 'Subtensão (27)'], [/^f59_2$/, 'Sobretensão (59)'],
  [/^f81[uo](?:_2)?$/, 'Frequência (81)'], [/^f47_IU$/, 'Deseq. Tensão (47)'],
  [/^trip_entrada_ext$/, 'Trip externo'],
];
function protecoesAtuadas(d: Record<string, unknown> | null): Array<{ nome: string; fases: string[] }> {
  if (!d) return [];
  const m = new Map<string, string[]>();
  for (const [k, v] of Object.entries(d)) {
    if (!Number(v)) continue;
    for (const [re, nome] of PROTECOES) {
      const x = re.exec(k);
      if (!x) continue;
      const fs = m.get(nome) ?? [];
      if (x[1]) fs.push(x[1].toUpperCase());
      m.set(nome, fs);
      break;
    }
  }
  return [...m].map(([nome, fases]) => ({ nome, fases: fases.sort() }));
}

/** Número pt-BR; abaixo de meia casa decimal vira 0 (nunca "-0,0"). */
const fmt = (n: unknown, d = 1) => {
  if (n == null || n === '' || Number.isNaN(Number(n))) return '—';
  const x = Math.abs(Number(n)) < 0.5 / 10 ** d ? 0 : Number(n);
  return x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
};

function useDados(equipamentoId?: string | null, intervaloMs = 5000) {
  const [dados, setDados] = useState<Telemetria | null>(null);
  const [ts, setTs] = useState<string | null>(null);
  /** Quando a leitura chegou ao NexON (o relógio do aparelho pode estar errado). */
  const [chegada, setChegada] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // `reload` força uma leitura fora do polling de 5 s (usado logo após um comando).
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!equipamentoId) { setDados(null); return; }
    let vivo = true;
    const load = () =>
      api.get(`/equipamentos/${equipamentoId.trim()}/dados/atual`)
        .then((r) => {
          if (!vivo) return;
          const dado = r?.data?.dado ?? r?.data?.data?.dado ?? null;
          setDados((dado?.dados ?? null) as Telemetria | null);
          setTs((dado?.timestamp_dados ?? dado?.created_at ?? dado?.timestamp ?? null) as string | null);
          setChegada((dado?.created_at ?? null) as string | null);
        })
        .catch(() => { if (vivo) { setDados(null); setTs(null); setChegada(null); } });
    load();
    // 5 s: a TON publica na hora quando o estado do DJ/seletora muda — o sheet acompanha rápido.
    // 1 s enquanto o diálogo com câmera espera o relé confirmar a posição (NEXON-219).
    const t = setInterval(load, intervaloMs);
    return () => { vivo = false; clearInterval(t); };
  }, [equipamentoId, tick, intervaloMs]);
  return { dados, reload, ts, chegada };
}

/** Parâmetros de proteção do mockup (sem leitura/gravação pelo NexON ainda). */
const PARAMS_DJ = [
  { key: 'sobV', label: 'Sobretensão', faixa: '400 a 440', unit: 'V' },
  { key: 'subV', label: 'Subtensão', faixa: '300 a 380', unit: 'V' },
  { key: 'sobI', label: 'Sobrecorrente', faixa: '50 a 400', unit: 'A' },
  { key: 'deseq', label: 'Desequilíbrio de tensão', faixa: '1,0 a 10,0', unit: '%' },
  { key: 'fpMin', label: 'FP mínimo', faixa: '0,80 a 1,00', unit: '' },
];

/** Coluna do cartão de status: valor em cima, rótulo embaixo (Posição · Comando · Mola) — NEXON-219. */
function ColunaStatus({ k, v, cor, grande, primeira }: { k: string; v: ReactNode; cor?: string; grande: boolean; primeira?: boolean }) {
  return (
    <div style={{ flex: 1, minWidth: 0, textAlign: 'center', padding: '0 4px', ...(primeira ? {} : { borderLeft: `1px solid ${NX.borda}` }) }}>
      {/* No celular a fonte encolhe com a tela: «Descarregada» cabe na coluna sem cortar. */}
      <div style={{ fontWeight: 800, fontSize: grande ? 'clamp(15px, 4.2vw, 20px)' : 'clamp(14px, 3.8vw, 16px)', lineHeight: 1.25, color: cor ?? NX.texto, overflowWrap: 'anywhere' }}>{v}</div>
      <div style={{ fontSize: grande ? 14 : 13, color: NX.mudo, marginTop: 4 }}>{k}</div>
    </div>
  );
}

/** Cores das fases (A azul · B cinza · C vermelho), as mesmas da oscilografia. */
const COR_FASE_DJ = ['var(--chart-2)', 'var(--chart-fase-b)', 'var(--chart-fase-c)'];

/** Cartão «Fase»: abas FF | FN e linhas bolinha + fase + tensão + corrente (números em mono). */
function CartaoFase({ rows, ff, onFF, temToggle, esticar, cor }: {
  rows: Array<[string, string, string]>; ff: boolean; onFF: (v: boolean) => void; temToggle: boolean;
  /** As linhas dividem a altura do cartão (DJ só com medição). */
  esticar?: boolean;
  /** Cor dos valores (cinza = sem dados novos). */
  cor?: string;
}) {
  return (
    <Bloco style={{ padding: '16px 18px', ...(esticar ? { display: 'flex', flexDirection: 'column' } : {}) }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 32 }}>
        <span style={{ flex: 1, fontSize: 12, color: NX.mudo }}>Fase</span>
        {temToggle && (
          <NxTabsLinha<'FF' | 'FN'> label="Tipo de tensão" value={ff ? 'FF' : 'FN'} onChange={(v) => onFF(v === 'FF')}
            options={[{ v: 'FF', label: 'FF', aria: 'Tensão entre fases' }, { v: 'FN', label: 'FN', aria: 'Tensão fase-neutro' }]} />
        )}
      </div>
      <div style={{ height: 6 }} />
      {rows.map((f, i) => (
        <div key={f[0]} style={{ display: 'flex', alignItems: 'center', padding: '9px 0', borderTop: `1px solid ${NX.linha}`, fontSize: 14, ...(esticar ? { flex: 1, minHeight: 40 } : {}) }}>
          <span style={{ flex: 1, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <span aria-hidden style={{ width: 7, height: 7, borderRadius: 4, background: COR_FASE_DJ[i] }} />{f[0]}
          </span>
          <span style={{ fontFamily: NX_MONO, minWidth: 90, textAlign: 'right', whiteSpace: 'nowrap', color: cor }}>{f[1]}</span>
          <span style={{ fontFamily: NX_MONO, minWidth: 90, textAlign: 'right', whiteSpace: 'nowrap', color: cor }}>{f[2]}</span>
        </div>
      ))}
    </Bloco>
  );
}

/** Cartão «Potência» («Grandezas» no DJ só com medição): título com divisor e linhas rótulo → valor que dividem a altura do cartão. */
function CartaoPotencia({ rows, titulo = 'Potência', cor }: { rows: Array<{ k: string; v: string; info?: ReactNode; abaixo?: ReactNode }>; titulo?: string; cor?: string }) {
  return (
    <Bloco style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column' }}>
      <div style={{ fontWeight: 800, fontSize: 16, paddingBottom: 10, borderBottom: `1px solid ${NX.borda}` }}>{titulo}</div>
      {rows.map((r) => (
        <Fragment key={r.k}>
        <div style={{ flex: 1, minHeight: 40, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderBottom: r.abaixo ? undefined : `1px solid ${NX.linha}`, fontSize: 15 }}>
          <span style={{ fontWeight: 700, ...(r.info ? { display: 'inline-flex', alignItems: 'center', gap: 4 } : {}) }}>{r.k}{r.info}</span>
          <span style={{ fontWeight: 800, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: r.v === '—' ? NX.mudo : cor ?? NX.texto }}>{r.v}</span>
        </div>
        {r.abaixo}
        </Fragment>
      ))}
    </Bloco>
  );
}

export function DisjuntorSheet({ equipamentoId, onClose, onConfigurarPontos }: { equipamentoId: string; onClose: () => void; onConfigurarPontos?: () => void }) {
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [aba, setAba] = useState('op');
  const [ff, setFf] = useState(true);
  const [ffCalc, setFfCalc] = useState(false);   // medição só com FN: FF calculada pelas FN (alternável)
  const [oscAberto, setOscAberto] = useState(false);
  const [fpAberto, setFpAberto] = useState(false);
  // PER-36: sem capacidade de comandar, os botões Abrir/Fechar nem aparecem.
  const podeComandar = useUserStore((st) => st.capacidades.comandar);
  const buscarCamera = useBuscarCameraDoEquipamento();

  useEffect(() => {
    let vivo = true;
    setLoading(true);
    api.get(`/iot/disjuntor/${equipamentoId.trim()}/scs-bundle`)
      .then((r) => { if (vivo) setBundle((r?.data?.data ?? r?.data) as Bundle); })
      .catch(() => { if (vivo) setBundle(null); })
      .finally(() => { if (vivo) setLoading(false); });
    return () => { vivo = false; };
  }, [equipamentoId]);

  // ---- Estado do comando (declarado antes da leitura do relé: o diálogo com câmera acelera o polling) ----
  const [confirmando, setConfirmando] = useState<Acao | null>(null);
  const [cmdCam, setCmdCam] = useState<{ acao: 'Abrir' | 'Fechar'; camera: CameraDoEquipamento } | null>(null);
  /** Posição confirmada pelo relé com o diálogo com câmera aberto: mostra «… confirmado pelo equipamento» e fecha. */
  const [concluido, setConcluido] = useState<string | null>(null);
  const cmdCamRef = useRef(cmdCam);
  useEffect(() => { cmdCamRef.current = cmdCam; }, [cmdCam]);
  /** Comando aceito no diálogo com câmera: espera o relé ler a posição nova (leitura posterior ao clique). */
  const [aguardando, setAguardando] = useState<{ esperado: 'Aberto' | 'Fechado'; tsAntes: string | null } | null>(null);
  /** Buscando a câmera do DJ antes de abrir o diálogo (por ação: Abrir não espera o Fechar). */
  const [abrindo, setAbrindo] = useState<'Abrir' | 'Fechar' | null>(null);
  const pedidoRef = useRef(0);
  /** Comandos em voo, por ação: um Abrir pode sair com o Fechar ainda pendente (NEXON-219). */
  const [enviando, setEnviando] = useState<Partial<Record<Acao, true>>>({});
  const ocupado = !!(enviando.Abrir || enviando.Fechar || enviando.Reset);
  /** Último comando disparado: só ele pode deixar o diálogo com câmera esperando a posição. */
  const seqRef = useRef(0);
  const [ultimo, setUltimo] = useState<{ ok: boolean; texto: string; t: number; acao: Acao } | null>(null);
  // Histórico de eventos relê depois do comando e de novo quando o relé já deve ter mudado de posição.
  const [recargaHist, setRecargaHist] = useState(0);
  const recarregarHist = useCallback(() => setRecargaHist((n) => n + 1), []);

  const temPm = bundle?.scs.medicao === 'pm';
  const temIed = bundle?.scs.medicao === 'ied';
  const { dados: pmDados, ts: pmTs, chegada: pmChegada } = useDados(temPm ? bundle?.pm?.equipamento_id : null);
  // Relé: fonte do status (aberto/fechado) e, na medição 'ied', das grandezas.
  const { dados: releDadosRaw, reload: reloadRele, ts: releTs } = useDados(
    (bundle?.scs.status || temIed) ? bundle?.status_fonte?.rele_equipamento_id : null,
    // 1 s com o diálogo com câmera aberto: o intertravamento do Fechar é conferido ao vivo.
    aguardando || cmdCam ? POLL_POSICAO_MS : 5000,
  );
  // Oscilografias são do relé do DJ: sem relé vinculado, nem ícone nem consulta.
  const temOsc = !!bundle?.status_fonte;
  const { naoAnalisadas } = useOscilografiasResumo(temOsc ? equipamentoId : null);

  // Leitura do relé velha (TON/relé offline): não mostra a última posição como se fosse agora.
  const releTsD = dataUtc(releTs);
  const releVelhoMin = releTsD ? Math.floor((Date.now() - releTsD.getTime()) / 60_000) : null;
  const releVelho = !!releDadosRaw && (releVelhoMin == null || releVelhoMin >= 5);
  const releDados = releVelho ? null : releDadosRaw;
  const ultimaPosVelha = (() => {
    const f = bundle?.status_fonte;
    if (!releVelho || !f || !releDadosRaw) return null;
    if (f.campo_fechado && releDadosRaw[f.campo_fechado]) return 'Fechado';
    if (f.campo_aberto && releDadosRaw[f.campo_aberto]) return 'Aberto';
    return null;
  })();
  // Bloqueio 86 do painel pelo RL2 do relé (`lib_86`): 1 = RL2 atuado = LIBERADO; 0 = BLOQUEADO.
  // Sempre da leitura do relé (nada otimista): o cartão só some quando o relé confirma o rearme.
  const bloq86 = releDados?.lib_86 != null && !Number(releDados.lib_86);
  const protecoes = [
    ...(bloq86 ? [{ nome: 'Bloqueio do painel (86)', fases: [] as string[], txt: 'BLOQUEADO' }] : []),
    ...protecoesAtuadas(releDados as Record<string, unknown> | null).map((p) => ({ ...p, txt: undefined as string | undefined })),
  ];

  const posicao = useMemo(() => {
    const f = bundle?.status_fonte;
    if (!f || !releDados) return null;
    const aberto = f.campo_aberto ? !!releDados[f.campo_aberto] : undefined;
    const fechado = f.campo_fechado ? !!releDados[f.campo_fechado] : undefined;
    if (fechado === true || aberto === false) return 'Fechado';
    if (aberto === true || fechado === false) return 'Aberto';
    return null;
  }, [bundle, releDados]);

  // Mesma ficha serve ao soft-starter (papel de manobra igual ao DJ): só muda o rótulo.
  const ehSoft = /SOFT/i.test(bundle?.equipamento.tipo ?? '');
  const oQue = ehSoft ? 'soft-starter' : 'disjuntor';
  const nome = bundle?.equipamento.nome ?? (ehSoft ? 'Soft-starter' : 'Disjuntor');
  const temStatus = !!bundle?.scs.status;
  const temComando = !!bundle?.scs.comando;

  // ---- Comando: ponto Abrir/Fechar resolvido pelo nome do ponto vinculado (ton_bo) ----
  const cmdAbrir = useMemo(() => bundle?.comandos.find((c) => /abrir|open/i.test(c.ponto)) ?? null, [bundle]);
  const cmdFechar = useMemo(() => bundle?.comandos.find((c) => /fechar|close/i.test(c.ponto)) ?? null, [bundle]);
  // Reset do relé (URP6000 coil 48 "Reset remoto"): ponto de comando do DJ com "reset"/"rearm" no nome.
  const cmdReset = useMemo(() => bundle?.comandos.find((c) => /reset|rearm/i.test(c.ponto)) ?? null, [bundle]);

  // Seletora L/R: 'local'/'remoto' (catálogos antigos) ou 'sel_local'/'sel_remoto' (URP6000:
  // aux da seletora nos XB, reg 0779). Com as duas em 0 a seletora está em DESLIGADO (posição 0).
  const flag = (k: string) => (releDados?.[k] == null ? null : !!releDados[k]);
  const local = flag('local') ?? flag('sel_local');
  const remoto = flag('remoto') ?? flag('sel_remoto');
  const seletoraZero = releDados?.sel_local != null && local === false && remoto === false;
  // Sem comunicação com o relé (leitura velha ou nenhuma): a TON/relé não está respondendo e não
  // dá pra confirmar seletora nem posição — comando (Abrir/Fechar/Reset) fica indisponível.
  const semComunicacao = temStatus && !releDados;
  // Intertravamento do Fechar, sempre da leitura mais recente do relé: vale no botão, no diálogo com
  // câmera (até o Confirmar) e no envio. Abrir nunca é bloqueado por isto (NEXON-219).
  const motivoBloqueioFechar = semComunicacao || releVelho
    ? 'Sem comunicação com o relé: comando bloqueado até a leitura voltar.'
    : local === true
      ? 'Disjuntor em modo local: comando remoto bloqueado.'
      : bloq86
        ? '86 bloqueado: fechamento bloqueado. Normalize a condição e faça o reset do relé antes de fechar.'
        : seletoraZero
          ? 'Seletora em DESLIGADO: o fechamento está bloqueado no painel (abrir continua funcionando).'
          : null;
  const bloqueiaFechar = motivoBloqueioFechar != null;
  // Proteção atuada (sem 86): a tela não trava mais o Fechar (18/12/2026, teste no DJ-MED da GYN); só avisa.
  // A API continua recusando (FECHAR_PROTECAO_ATUADA) nos DJs fora da lista de teste do intertravamento-rele.ts.
  const nomesProt = protecoes.filter((p) => !p.txt).map((p) => p.nome);
  const avisoProtecao = !bloq86 && nomesProt.length > 0
    ? `Proteção atuada (${nomesProt.join(', ')}): confira a condição antes de fechar.`
    : null;

  // Diálogo com câmera: fecha quando o relé lê a posição esperada numa leitura posterior ao clique
  // (só se o diálogo ainda estiver mostrando esse comando — um «Abrir agora» não é fechado pelo Fechar).
  useEffect(() => {
    if (!aguardando || posicao !== aguardando.esperado || releTs === aguardando.tsAntes) return;
    const acao = aguardando.esperado === 'Fechado' ? 'Fechar' : 'Abrir';
    setAguardando(null);
    // Diálogo ainda mostrando este comando: o estado final aparece nele (e ele fecha em ~2 s).
    if (cmdCamRef.current?.acao === acao) {
      setConcluido(`${ehSoft ? 'Soft-starter' : 'Disjuntor'} ${aguardando.esperado.toLowerCase()} · confirmado pelo equipamento`);
    } else {
      toast.success(`${nome}: ${aguardando.esperado.toLowerCase()}`, { description: 'Posição confirmada pelo relé.' });
    }
    recarregarHist();
  }, [aguardando, posicao, releTs, nome, ehSoft, recarregarHist]);
  useEffect(() => {
    if (!concluido) return undefined;
    const t = setTimeout(() => { setConcluido(null); setCmdCam(null); }, FECHA_CONCLUIDO_MS);
    return () => clearTimeout(t);
  }, [concluido]);
  // …ou em 30 s sem a posição nova.
  useEffect(() => {
    if (!aguardando) return undefined;
    const esperado = aguardando.esperado.toLowerCase();
    const acao = aguardando.esperado === 'Fechado' ? 'Fechar' : 'Abrir';
    const t = setTimeout(() => {
      toast.warning('Posição não confirmada', {
        description: `O comando foi aceito, mas o relé não leu o ${oQue} ${esperado} em ${TEMPO_LIMITE_COMANDO_S} s. Confira no local e no Histórico de eventos.`,
      });
      setAguardando(null);
      setCmdCam((c) => (c?.acao === acao ? null : c));
      recarregarHist();
    }, ESPERA_POSICAO_MS);
    return () => clearTimeout(t);
  }, [aguardando, oQue, recarregarHist]);

  const executar = async (acao: Acao, comCamera = false) => {
    const cmd = acao === 'Abrir' ? cmdAbrir : acao === 'Reset' ? cmdReset : cmdFechar;
    if (!cmd || enviando[acao]) return;
    // Abrir sai sempre, mesmo com um Fechar pendente. Fechar não sobrepõe outro comando nem espera.
    if (acao === 'Fechar' && (ocupado || aguardando)) return;
    if (acao === 'Reset' && ocupado) return;
    if (acao === 'Fechar' && motivoBloqueioFechar) {
      toast.error('Comando bloqueado por segurança', { description: motivoBloqueioFechar });
      setConfirmando((c) => (c === acao ? null : c));
      return;
    }
    const seq = ++seqRef.current;
    // Leitura do relé no clique: a confirmação só vale com uma leitura posterior a esta.
    const tsAntes = releTs;
    let esperar = false;
    setEnviando((e) => ({ ...e, [acao]: true }));
    setUltimo(null);
    try {
      await acionarPontoApi.acionar(equipamentoId, cmd.ponto_id);
      setUltimo({ ok: true, texto: `${acao}: comando recebido pelo equipamento`, t: Date.now(), acao });
      // Um comando mais novo (ex.: «Abrir agora» com o Fechar em voo) assume o diálogo: este não espera.
      if (comCamera && acao !== 'Reset' && seq === seqRef.current) {
        // Diálogo continua aberto com o vídeo até o relé confirmar (polling de 1 s).
        esperar = true;
        setAguardando({ esperado: acao === 'Fechar' ? 'Fechado' : 'Aberto', tsAntes });
      } else {
        toast.success(`${nome}: ${acao.toUpperCase()} executado`, {
          description: "A posição do disjuntor é conferida no Histórico de eventos.",
        });
        // O relé publica a posição nova logo após a manobra — relê fora do polling.
        [1200, 3000, 6000].forEach((ms) => setTimeout(reloadRele, ms));
        setTimeout(recarregarHist, 6000);
      }
    } catch (err) {
      const e = err as { response?: { status?: number; data?: { message?: string; code?: string; error?: { message?: string; code?: string } } }; message?: string };
      const status = e?.response?.status;
      const apiMsg = e?.response?.data?.error?.message ?? e?.response?.data?.message;
      const apiCode = e?.response?.data?.error?.code ?? e?.response?.data?.code;
      let titulo = `Falha ao ${acao.toLowerCase()}`;
      let desc: string = apiMsg ?? e?.message ?? 'Erro desconhecido';
      if (status === 504) { titulo = 'O equipamento não respondeu'; desc = 'Sem comunicação com a instalação. Tente de novo em instantes.'; }
      else if (status === 502) titulo = 'O equipamento recusou o comando';
      else if (status === 503) titulo = 'NexON sem conexão com os equipamentos';
      else if (status === 400) titulo = 'Configuração incompleta';
      else if (status === 403 && /^(FECHAR_|RESET_|RELE_)/.test(apiCode ?? '')) titulo = 'Comando bloqueado por segurança';
      else if (status === 403) titulo = 'Sem permissão para comandar';
      setUltimo({ ok: false, texto: `${titulo}: ${desc}`, t: Date.now(), acao });
      toast.error(titulo, { description: desc });
    } finally {
      recarregarHist();
      setEnviando((e) => { const n = { ...e }; delete n[acao]; return n; });
      setConfirmando((c) => (c === acao ? null : c));
      if (!esperar) setCmdCam((c) => (c?.acao === acao ? null : c));
    }
  };

  /** Clique em Abrir/Fechar: com câmera vinculada, diálogo largo com o vídeo; sem, o diálogo pequeno. */
  const pedirComando = async (acao: 'Abrir' | 'Fechar') => {
    // Abrir só espera outro Abrir; nunca um Fechar pendente (busca da câmera, envio ou confirmação).
    const barrado = acao === 'Abrir'
      ? abrindo === 'Abrir' || !!enviando.Abrir || aguardando?.esperado === 'Aberto'
      : !!abrindo || ocupado || !!aguardando || bloqueiaFechar;
    if (barrado) return;
    setConcluido(null);
    const pedido = ++pedidoRef.current;
    setAbrindo(acao);
    const camera = await buscarCamera(equipamentoId).catch(() => null);
    if (pedido !== pedidoRef.current) return; // um Abrir pedido depois assumiu
    setAbrindo(null);
    if (camera) setCmdCam({ acao, camera });
    else setConfirmando(acao);
  };

  /** «Abrir agora» no diálogo com câmera enquanto o Fechar espera: sem nova confirmação (o operador está vendo). */
  const abrirAgora = () => {
    setConcluido(null);
    setCmdCam((c) => (c ? { ...c, acao: 'Abrir' } : c));
    void executar('Abrir', true);
  };

  // DJ sem SCS não tem o que ver/comandar — não abre o modal (fecha assim que o
  // bundle chega e revela que está desabilitado). A configuração é na edição do unifilar.
  const scsOff = !!bundle && !bundle.scs.habilitado;
  useEffect(() => { if (scsOff) onClose(); }, [scsOff, onClose]);
  // Não renderiza enquanto carrega o bundle NEM se o SCS está desabilitado (evita o flash).
  if (loading || scsOff) return null;

  // Medição: PM associado (medição 'pm') ou o próprio relé/IED (medição 'ied').
  const medDados = medicaoNormalizada(temPm ? pmDados : temIed ? releDados : null);
  // PM que na verdade é medidor de concessionária lido pela SSU: usa a visão SSU da ficha do medidor.
  const pmEhSsu = temPm && !!pmDados && (pmDados.NSU != null || (pmDados.data as { phf?: unknown } | undefined)?.phf != null);
  const medOk = (temPm && !!bundle?.pm && !pmEhSsu) || (temIed && !!bundle?.status_fonte);
  const num = (k: string) => { const v = medDados?.[k]; return v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v); };
  const kilo = (k: string) => { const v = num(k); return v == null ? null : v / 1000; };
  const pt = kilo('Pt');
  const iMax = Math.max(...['Ia', 'Ib', 'Ic'].map((k) => num(k) ?? 0));
  const In = bundle?.cadastro?.corrente_nominal_a ?? null;
  const mola = flag('mola_carregada');
  const modoTxt = local === true ? 'Local' : seletoraZero ? 'Desligado' : remoto === true || local === false ? 'Remoto' : '—';
  const porComando = posicao === 'Aberto' && /abr/i.test(bundle?.manobras?.ultima_msg ?? (ultimo?.ok ? ultimo.acao : ''));

  // Leitura do PM com mais de 30 min = parada (TON/PM fora do ar): não pode aparecer "Normal".
  const velha = (() => {
    if (!pmTs) return null;
    const d = new Date(pmTs);
    const ms = Date.now() - d.getTime();
    if (Number.isNaN(d.getTime()) || ms < 30 * 60_000) return null;
    const min = Math.floor(ms / 60_000);
    const ha = min < 120 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} dias`;
    return { quando: d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }), ha };
  })();
  const medVelha = velha?.quando ?? null;

  // Estado geral (sem pílula no cabeçalho: o texto aparece no cartão de status quando é alerta ou sem comunicação).
  let tone: NxTone; let stText: string;
  const releHa = releVelhoMin == null ? null : releVelhoMin < 120 ? `${releVelhoMin} min` : releVelhoMin < 2880 ? `${Math.floor(releVelhoMin / 60)} h` : `${Math.floor(releVelhoMin / 1440)} dias`;
  if (temStatus && releVelho) { tone = 'off'; stText = `Relé sem leitura há ${releHa ?? '?'}${ultimaPosVelha ? ` · última posição: ${ultimaPosVelha}` : ''}`; }
  else if (temStatus && !releDados) { tone = 'off'; stText = bundle?.status_fonte ? 'Sem leitura do relé' : 'Nenhum relé de status vinculado'; }
  else if (protecoes.length) { tone = 'bad'; stText = protecoes.map((p) => p.nome).join(', ') + (posicao ? ` · ${posicao}` : ''); }
  else if (temStatus && !posicao) { tone = 'warn'; stText = 'Posição indefinida'; }
  else if (temStatus && mola === false && posicao === 'Aberto') { tone = 'warn'; stText = 'Mola descarregada'; }
  // ABB Emax 2: "ready to close" do Ekip (mola carregada, sem trip pendente/YO acionada).
  else if (temStatus && flag('pronto_fechar') === false && posicao === 'Aberto') { tone = 'warn'; stText = 'Não pronto para fechar (mola ou reset no DJ)'; }
  else if (temStatus) { tone = 'ok'; stText = posicao === 'Fechado' ? 'Fechado' : porComando ? 'Aberto por comando' : 'Aberto'; }
  else if ((temPm || temIed) && !medDados && !pmEhSsu) { tone = 'off'; stText = 'Sem leitura da medição'; }
  else if (temPm && !pmEhSsu && medVelha) { tone = 'off'; stText = `Última leitura ${medVelha}`; }
  else { tone = 'ok'; stText = 'Posição não monitorada'; }

  // Comando (mockup: um botão — Abrir quando fechado, Fechar quando aberto). Com um Fechar pendente
  // o Abrir aparece junto: nunca fica escondido nem bloqueado pelo Fechar (NEXON-219).
  const fecharPendente = !!enviando.Fechar || aguardando?.esperado === 'Fechado';
  const botoes: Array<'Abrir' | 'Fechar'> = posicao === 'Fechado' ? ['Abrir'] : posicao === 'Aberto' && !fecharPendente ? ['Fechar'] : ['Abrir', 'Fechar'];
  const alimenta = bundle?.cadastro?.alimenta ?? [];
  const alvo = alimenta.length ? alimenta.join(', ') : 'A instalação';
  const plural = alimenta.length > 1;
  const notaDe = (a: Acao | null | undefined) => (a === 'Reset'
    ? 'Envia o Reset remoto ao relé (limpa bandeirolas/selo 86 já normalizados). Se a condição continuar, a proteção volta a atuar.'
    : a === 'Abrir'
    ? `${alvo} ${plural ? 'serão desenergizados' : alimenta.length ? 'será desenergizado' : 'será desenergizada'}.`
    : `${alvo} ${plural ? 'serão energizados' : alimenta.length ? 'será energizado' : 'será energizada'}.`);

  // Por fase: FF (Vab/Vbc/Vca) e FN (Va/Vb/Vc) conforme o que a medição publica.
  const temFF = ['Vab', 'Vbc', 'Vca'].some((k) => num(k) != null);
  const temFN = ['Va', 'Vb', 'Vc'].some((k) => num(k) != null);
  const mostraFF = temFF ? (!temFN || ff) : temFN && ffCalc;
  const vTxt = (k: string) => (num(k) == null ? '—' : `${fmt(num(k), 0)} V`);
  const aTxt = (k: string) => (num(k) == null ? '—' : `${fmt(num(k), 1)} A`);
  // Sem FF publicada: Vab = √(Va² + Vb² + Va·Vb) (fasores a 120°) — aproximação, marcada com ≈
  const ffDeFn = (a: string, b: string) => {
    const x = num(a), y = num(b);
    return x == null || y == null ? '—' : `≈ ${fmt(Math.sqrt(x * x + y * y + x * y), 0)} V`;
  };
  const fases: Array<[string, string, string]> = mostraFF
    ? temFF
      ? [['AB', vTxt('Vab'), aTxt('Ia')], ['BC', vTxt('Vbc'), aTxt('Ib')], ['CA', vTxt('Vca'), aTxt('Ic')]]
      : [['AB', ffDeFn('Va', 'Vb'), aTxt('Ia')], ['BC', ffDeFn('Vb', 'Vc'), aTxt('Ib')], ['CA', ffDeFn('Vc', 'Va'), aTxt('Ic')]]
    : [['A', vTxt('Va'), aTxt('Ia')], ['B', vTxt('Vb'), aTxt('Ib')], ['C', vTxt('Vc'), aTxt('Ic')]];
  // Natureza do FP pelo quadrante: P·Q > 0 indutivo (Q1/Q3), < 0 capacitivo (Q2/Q4); FP ≥ 0,995 ou Q ≈ 0 = resistivo
  const naturezaFp = (() => {
    const P = num('Pt'), Q = num('Qt'), fp = num('FPt');
    if (Q == null || medDados?._qSemSinal) return null;
    const S = Math.hypot(P ?? 0, Q);
    if ((fp != null && Math.abs(fp) >= 0.995) || S <= 0 || Math.abs(Q) < 0.01 * S) return 'resistivo';
    return (P ?? 0) * Q >= 0 ? 'indutivo' : 'capacitivo';
  })();
  // Gráfico: medidor do DJ (PM); sem PM, o relé.
  const medId = temPm ? bundle?.pm?.equipamento_id : temIed ? bundle?.status_fonte?.rele_equipamento_id : null;

  // Mockup: Ativa · Reativa · Aparente · Fator de potência · Frequência · Corrente máxima.
  const potRows = [
    { k: 'Ativa', v: pt != null ? `${fmt(pt, 1)} kW${pt < -0.05 ? ' · injetando' : ''}` : '—' },
    { k: 'Reativa', v: kilo('Qt') != null ? `${fmt(kilo('Qt'), 1)} kvar` : '—' },
    { k: 'Aparente', v: kilo('St') != null ? `${fmt(kilo('St'), 1)} kVA` : '—' },
    { k: 'Fator de potência', v: num('FPt') != null ? `${fmt(Math.abs(num('FPt') as number), 2)}${naturezaFp ? ` · ${naturezaFp}` : ''}` : '—' },
    { k: 'Frequência', v: num('Freq') != null ? `${fmt(num('Freq'), 2)} Hz` : '—' },
    // Com corrente nominal no cadastro, o carregamento vai junto (sem linha a mais).
    { k: 'Corrente máxima', v: medDados ? `${fmt(iMax, 0)} A${In ? ` · ${fmt((iMax / In) * 100, 0)}%` : ''}` : '—' },
  ];

  // ---- DJ só com medição (NEXON-256) ----
  const soMedicao = temPm && medOk && !temStatus && !temComando;
  const sitMed = situacaoMedicao(dataUtc(pmTs), dataUtc(pmChegada));
  const selo = <SeloMedicao leitura={dataUtc(pmTs)} chegada={dataUtc(pmChegada)} />;
  const corMed = sitMed.online ? undefined : NX.mudo;
  const fp = fpTotal(num);
  const iMaxDia = Math.max(bundle?.pm_hoje?.corrente_max_a ?? 0, sitMed.online ? iMax : 0);
  const grandezas = [
    { k: 'Ativa', v: pt != null ? `${comSinal(pt, 1)} kW` : '—' },
    ...potRows.slice(1, 3),
    {
      k: 'Fator de potência', v: fp == null ? '—' : comSinal(fp, 2),
      info: (
        <button type="button" onClick={() => setFpAberto((v) => !v)} aria-expanded={fpAberto} aria-label="Fator de potência por fase"
          style={{ width: 32, height: 32, margin: '-6px 0', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
          <span aria-hidden style={{ width: 18, height: 18, borderRadius: 9, border: `1.5px solid ${NX.mudo}`, color: NX.mudo, fontSize: 12, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>i</span>
        </button>
      ),
      abaixo: fpAberto ? (
        <div style={{ display: 'flex', gap: 8, padding: '0 0 10px', borderBottom: `1px solid ${NX.linha}` }}>
          {fpDasFases(num).map((v, i) => (
            <span key={'ABC'[i]} style={{ flex: 1, display: 'flex', justifyContent: 'space-between', gap: 6, padding: '6px 10px', borderRadius: 8, background: NX.caixa, fontSize: 13 }}>
              <span style={{ color: NX.mudo }}>{'ABC'[i]}</span>
              <span style={{ fontFamily: NX_MONO, color: v == null ? NX.mudo : corMed }}>{v == null ? '—' : fmt(v, 2).replace('-', '−')}</span>
            </span>
          ))}
        </div>
      ) : undefined,
    },
    potRows[4],
    { k: 'Corrente máxima', v: iMaxDia > 0 || sitMed.online ? `${fmt(iMaxDia, 0)} A` : '—' },
  ];

  const subtitulo = [bundle?.status_fonte?.rele_nome && `via ${bundle.status_fonte.rele_nome}`, bundle?.pm?.nome && `PM ${bundle.pm.nome}`].filter(Boolean).join(' · ') || (ehSoft ? 'Soft-starter' : 'Disjuntor');

  const notaMed = temPm && !bundle?.pm
    ? 'Medição declarada como PM, mas nenhum Power Meter associado — associe em "Configurações SCS" da TON.'
    : temIed && !bundle?.status_fonte
      ? `Medição declarada como IED, mas nenhum relé vinculado a este ${oQue} na Topologia.`
      : !temPm && !temIed ? `Sem medição declarada neste ${oQue}.` : null;

  // ---- Coluna da direita: Potência ----
  const colunaMedicao = (
    <>
      {velha && temPm && !pmEhSsu && (
        <Bloco style={{ padding: '12px 16px', display: 'flex', gap: 10, alignItems: 'flex-start', background: 'rgba(214,138,0,0.10)', borderColor: 'rgba(214,138,0,0.45)' }}>
          <Exclama title="Medição sem dados recentes" />
          <span style={{ fontSize: 13, lineHeight: '18px' }}>
            <b>Sem dados novos há {velha.ha}.</b> Os valores abaixo são da <b>última leitura ({velha.quando})</b>, não de agora —
            verifique a TON/medidor desta instalação.
          </span>
        </Bloco>
      )}
      {pmEhSsu && bundle?.pm ? (
        <Bloco style={{ padding: '4px 16px 12px 16px' }}><SsuOperacao equipamentoId={bundle.pm.equipamento_id} /></Bloco>
      ) : notaMed || !medOk ? (
        <Bloco style={{ padding: '14px 16px', fontSize: 13, color: NX.mudo }}>{notaMed ?? 'Sem medição.'}</Bloco>
      ) : (
        <CartaoPotencia rows={potRows} />
      )}
    </>
  );

  // ---- Coluna da esquerda ----
  // (a) Proteção atuada: só com proteção ativa ou 86 bloqueado — bolinha, título, «Sobretensão (59) · Aberto», Reset.
  const fasesProt = protecoes.flatMap((p) => p.fases);
  // «Trip: Sobretensão (59)» numa linha. As bandeirolas do relé (Modbus) são de ATUAÇÃO (ficam acesas
  // até o reset), então é sempre «Trip»; «Partida:» (pickup sem trip) só existe nos pontos DNP3 do
  // URP6000 — quando houver fonte, entra aqui. 86/bloqueio só aparece se for o único sinal.
  const principais = protecoes.filter((p) => !/\(86\)/.test(p.nome));
  const nomesTrip = (principais.length ? principais : protecoes).map((p) => p.nome);
  const textoProtecao = `Trip: ${nomesTrip.join(' + ')}`;
  const resetBloqueado = !!cmdReset && !bundle?.reset_remoto_liberado;
  const resetOff = resetBloqueado || ocupado || semComunicacao;
  const cartaoProtecao = protecoes.length > 0 ? (
    <Bloco style={{ padding: '8px 10px 8px 18px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44 }}>
        <span aria-hidden style={{ width: 10, height: 10, borderRadius: 5, background: NX.bad, flex: 'none' }} />
        <span title={`${textoProtecao}${fasesProt.length ? ` · fase ${[...new Set(fasesProt)].join(', ')}` : ''}${posicao ? ` · ${posicao}` : ''}`}
          style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: 16, color: NX.bad, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {textoProtecao}
        </span>
        {podeComandar && cmdReset && (
          <button type="button" disabled={resetOff} onClick={() => setConfirmando('Reset')}
            title={resetBloqueado ? 'Reset remoto bloqueado até a validação em campo' : undefined}
            style={{ minHeight: 44, padding: '0 16px', borderRadius: 12, border: `1px solid ${NX.borda}`, background: NX.card, fontSize: 14, fontWeight: 800, textAlign: 'center', color: resetOff ? NX.desab : NX.texto, flex: 'none' }}>
            {enviando.Reset ? 'Executando…' : 'Reset'}
          </button>
        )}
      </div>
      {podeComandar && resetBloqueado && (
        <span style={{ fontSize: 12, color: NX.mudo, paddingBottom: 4 }}>Por segurança, o reset remoto do relé está bloqueado até a validação em campo. Faça o reset no painel do relé.</span>
      )}
      {podeComandar && !cmdReset && (
        <span style={{ fontSize: 12, color: NX.mudo, paddingBottom: 4 }}>
          Para resetar daqui: crie um ponto de comando “Reset” neste {oQue} e vincule em Configurar I/O do relé → “Resetar LEDs” (Reset remoto).
        </span>
      )}
    </Bloco>
  ) : null;

  // (b) Status: Posição · Comando · Mola em três colunas (mais alto quando não há o cartão de proteção).
  const statusGrande = !cartaoProtecao;
  const notaStatus = !cartaoProtecao && tone === 'off' ? stText : null;
  const cartaoStatus = temStatus ? (
    <Bloco style={{ padding: statusGrande ? '40px 8px 32px' : '14px 8px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <ColunaStatus primeira grande={statusGrande} k="Posição" v={posicao ?? (ultimaPosVelha ? `${ultimaPosVelha}?` : '—')}
          cor={posicao ? undefined : NX.mudo} />
        <ColunaStatus grande={statusGrande} k="Comando" v={modoTxt} cor={local === true ? NX.warn : modoTxt === '—' ? NX.mudo : undefined} />
        <ColunaStatus grande={statusGrande} k="Mola" v={mola == null ? '—' : mola ? 'Carregada' : 'Descarregada'} cor={mola == null ? NX.mudo : mola ? undefined : NX.warn} />
      </div>
      {notaStatus && <span style={{ fontSize: 12, color: NX.mudo, textAlign: 'center', padding: '0 8px' }}>{notaStatus}</span>}
    </Bloco>
  ) : null;

  // (c) Botões de comando, largura toda: «Abrir» vermelho, «Fechar» verde, «Bloqueio (86)» amarelo
  // (até o relé confirmar o rearme); indisponível/executando fica cinza.
  const corCmd = { abrir: NX.bad, fechar: NX.ok, bloqueio: NX.warn } as const;
  const estiloCmd = (tipo: 'fechar' | 'abrir' | 'bloqueio' | 'off'): CSSProperties => ({
    ...s.cmd(tipo === 'off' ? 'busy' : 'primary'), borderRadius: 14, fontSize: 17,
    ...(tipo !== 'off' ? { background: corCmd[tipo], border: `1.5px solid ${corCmd[tipo]}`, color: '#fff' } : {}),
    ...(tipo === 'off' || tipo === 'bloqueio' ? { cursor: 'not-allowed' } : {}),
  });
  const blocoComando = temComando && podeComandar ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {semComunicacao ? (
        <button type="button" disabled style={estiloCmd('off')}>Comando indisponível</button>
      ) : local === true ? (
        <button type="button" disabled style={estiloCmd('off')}>Modo local</button>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${botoes.length}, minmax(0, 1fr))`, gap: 8 }}>
          {botoes.map((b) => {
            const c = b === 'Abrir' ? cmdAbrir : cmdFechar;
            const bloqueio86 = b === 'Fechar' && bloq86;
            // Seletora em DESLIGADO (0): o painel corta o circuito de fechar — o relé aceitaria o
            // coil e diria "sucesso" sem nada acontecer. Abrir segue liberado (trip não passa pela seletora).
            // 86 bloqueado (RL2 caído) ou qualquer proteção atuada: nunca fecha (NEXON-217; a API também recusa).
            // Abrir só espera outro Abrir: um Fechar pendente nunca o bloqueia (NEXON-219).
            const executandoB = b === 'Abrir' ? !!enviando.Abrir || aguardando?.esperado === 'Aberto' : fecharPendente;
            const off = b === 'Abrir'
              ? !c || executandoB || abrindo === 'Abrir'
              : !c || ocupado || !!abrindo || !!aguardando || bloqueiaFechar;
            return (
              <button key={b} type="button" disabled={off} onClick={() => void pedirComando(b)}
                style={estiloCmd(bloqueio86 ? 'bloqueio' : off ? 'off' : b === 'Abrir' ? 'abrir' : 'fechar')}>
                {bloqueio86 ? 'Bloqueio (86)' : executandoB ? 'Executando…' : b}
              </button>
            );
          })}
        </div>
      )}
      {semComunicacao && <span style={{ fontSize: 12, color: NX.mudo, textAlign: 'center' }}>Sem comunicação com o relé: comando bloqueado até a leitura voltar.</span>}
      {local === true && !semComunicacao && <span style={{ fontSize: 12, color: NX.mudo, textAlign: 'center' }}>Disjuntor em modo local: comando remoto bloqueado.</span>}
      {avisoProtecao && !semComunicacao && local !== true && <span style={{ fontSize: 12, color: NX.warn, textAlign: 'center' }}>{avisoProtecao}</span>}
      {seletoraZero && !semComunicacao && <span style={{ fontSize: 12, color: NX.mudo, textAlign: 'center' }}>Seletora em DESLIGADO: o fechamento está bloqueado no painel (abrir continua funcionando).</span>}
    </div>
  ) : null;

  // (d) Grandezas por fase (FF | FN).
  // FF calculada das FN já vem marcada com «≈» no valor.
  const blocoFases = medOk && bundle ? (
    <CartaoFase rows={fases} ff={mostraFF} onFF={temFF ? setFf : setFfCalc} temToggle={temFN} />
  ) : null;
  const temEsquerda = !!(cartaoProtecao || cartaoStatus || blocoComando || blocoFases);

  const resumoGrafico = pt != null ? (velha && temPm ? `${fmt(pt, 1)} kW em ${velha.quando}` : `${fmt(pt, 1)} kW agora`) : undefined;
  const esperadoCam = cmdCam ? (cmdCam.acao === 'Fechar' ? 'Fechado' : 'Aberto') : null;
  const executandoCam = !!cmdCam && (!!enviando[cmdCam.acao] || aguardando?.esperado === esperadoCam);
  const enviandoConfirmando = !!confirmando && !!enviando[confirmando];

  return (
    <NxShell
      className="nx-lexend"
      title={nome}
      // Celular: o selo desce para baixo do subtítulo, senão espreme o nome do DJ.
      subtitle={soMedicao ? <>{subtitulo}<span className="mt-2 flex min-[640px]:hidden">{selo}</span></> : subtitulo}
      right={soMedicao ? <span className="hidden min-[640px]:block">{selo}</span> : temOsc ? (
        // Mockup: só ícones no cabeçalho (oscilografias com bolinha vermelha, engrenagem, fechar).
        <button type="button" onClick={() => setOscAberto(true)} title="Oscilografias"
          aria-label={naoAnalisadas > 0 ? `Oscilografias · ${naoAnalisadas} não analisada${naoAnalisadas > 1 ? 's' : ''}` : 'Oscilografias'}
          style={{ position: 'relative', width: 32, height: 32, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none', color: NX.mudo }}>
          <Activity size={20} strokeWidth={1.8} aria-hidden />
          {naoAnalisadas > 0 && (
            <span aria-hidden style={{ position: 'absolute', top: 3, right: 2, width: 8, height: 8, borderRadius: 4, background: NX.bad, boxShadow: `0 0 0 2px ${NX.fundo}` }} />
          )}
        </button>
      ) : undefined}
      tabs={[{ key: 'op', label: 'Operação' }, { key: 'cfg', label: 'Configuração' }]}
      tab={aba}
      onTab={setAba}
      onClose={onClose}
    >
      {!bundle ? (
        <div style={{ padding: 32, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <span style={{ textAlign: 'center', fontSize: 14, color: NX.mudo }}>Sem dados do equipamento.</span>
          {aba === 'cfg' && <RotulosUnifilar onConfigurar={onConfigurarPontos} />}
        </div>
      ) : aba === 'cfg' ? (
        <div style={{ padding: '20px 24px 28px 24px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <RotulosUnifilar onConfigurar={onConfigurarPontos} />
          <Rotulo style={{ marginTop: 4 }}>Parâmetros do {oQue}</Rotulo>
          {PARAMS_DJ.map((p) => (
            <Bloco key={p.key} style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
              <label htmlFor={`cfg-${p.key}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 15, fontWeight: 700 }}>{p.label}</span>
                <span style={{ fontSize: 12, color: NX.mudo }}>Faixa {p.faixa}{p.unit ? ` ${p.unit}` : ''}</span>
              </label>
              <input id={`cfg-${p.key}`} inputMode="decimal" value="—" disabled readOnly style={s.campo(true)} />
              <span style={{ fontSize: 14, color: NX.mudo, width: 28 }}>{p.unit}</span>
            </Bloco>
          ))}
          <button type="button" disabled style={s.save(true)}>Sem alterações</button>
          <span style={{ fontSize: 12, color: NX.mudo, marginTop: 6 }}>
            Limites de tensão, corrente e FP: o NexON ainda não lê nem grava estes parâmetros no {ehSoft ? 'soft-starter' : 'relé do disjuntor'}.
          </span>
          <Rotulo style={{ marginTop: 10 }}>Cadastro</Rotulo>
          <LinhasNx rows={[
            { k: 'Corrente nominal', v: bundle.cadastro?.corrente_nominal_a ? `${fmt(bundle.cadastro.corrente_nominal_a, 0)} A` : '—' },
            { k: 'Tensão nominal', v: bundle.cadastro?.tensao_nominal_v ? `${fmt(bundle.cadastro.tensao_nominal_v, 0)} V` : '—' },
            { k: 'Alimentado por', v: bundle.cadastro?.alimentado_por?.length ? bundle.cadastro.alimentado_por.join(', ') : '—' },
            { k: 'Alimenta', v: alimenta.length ? alimenta.join(', ') : '—' },
            { k: 'SCS', v: `${bundle.scs.habilitado ? 'Habilitado' : 'Não'} · cmd ${bundle.scs.comando ? 'sim' : 'não'} · sts ${bundle.scs.status ? 'sim' : 'não'} · med ${bundle.scs.medicao}` },
          ]} />
          <span style={{ fontSize: 12, color: NX.mudo, marginTop: 6 }}>Comando, status e medição vêm dos pontos ligados às BO/BI da TON e do PM/relé associado (edição do equipamento no unifilar → Configurações SCS).</span>
        </div>
      ) : soMedicao && bundle.pm ? (
        <DisjuntorMedicao
          equipamentoId={equipamentoId}
          medidorId={bundle.pm.equipamento_id.trim()}
          nome={nome}
          potenciaAgora={pt != null && sitMed.online ? `${comSinal(pt, 1)} kW agora` : undefined}
          fases={<CartaoFase rows={fases} ff={mostraFF} onFF={temFF ? setFf : setFfCalc} temToggle={temFN} esticar cor={corMed} />}
          grandezas={<CartaoPotencia titulo="Grandezas" rows={grandezas} cor={corMed} />}
        />
      ) : (
        <div className="px-4 pb-6 pt-4 min-[640px]:px-6 min-[640px]:pb-7 min-[640px]:pt-5" style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          {temEsquerda ? (
            <Duas>
              <Coluna>
                {cartaoProtecao}
                {cartaoStatus}
                {blocoComando}
                {blocoFases}
              </Coluna>
              <Coluna>
                {colunaMedicao}
              </Coluna>
            </Duas>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>{colunaMedicao}</div>
          )}

          {medOk && <GraficoFluxoDJ equipamentoId={medId} resumo={resumoGrafico} />}

          <HistoricoEventosCard equipamentoId={equipamentoId} recarga={recargaHist} variante="compacta" />
        </div>
      )}

      {/* Sem câmera vinculada (ou Reset): o diálogo pequeno de sempre. */}
      <NxDialog open={!!confirmando} onClose={() => { if (!enviandoConfirmando) setConfirmando(null); }} label="Confirmar comando" className="nx-lexend">
        <span style={{ fontSize: 18, fontWeight: 800 }}>{confirmando} {nome}?</span>
        <span style={{ fontSize: 14, color: NX.mudo }}>{notaDe(confirmando)}</span>
        <span style={{ fontSize: 13, color: NX.mudo }}>O comando vai para o equipamento real.</span>
        {confirmando === 'Fechar' && motivoBloqueioFechar && !enviandoConfirmando && (
          <span role="alert" style={{ fontSize: 13, color: NX.bad, fontWeight: 700 }}>{motivoBloqueioFechar}</span>
        )}
        <NxDialogButtons onCancel={() => setConfirmando(null)} busy={enviandoConfirmando}
          disabled={confirmando === 'Fechar' && bloqueiaFechar}
          onConfirm={() => { if (confirmando) void executar(confirmando); }} />
      </NxDialog>

      {/* Com câmera: vídeo ao vivo + confirmação; fica aberto até o relé confirmar a posição. */}
      <DialogoComandoCamera
        camera={cmdCam?.camera ?? null}
        acao={cmdCam?.acao ?? null}
        nome={nome}
        oQue={oQue}
        nota={notaDe(cmdCam?.acao)}
        executando={executandoCam}
        concluido={concluido}
        bloqueio={cmdCam?.acao === 'Fechar' ? motivoBloqueioFechar : null}
        onAbrirAgora={executandoCam && cmdCam?.acao === 'Fechar' && cmdAbrir ? abrirAgora : undefined}
        // Fechar o diálogo só para de assistir: o comando segue e o resultado chega no aviso/histórico.
        onCancelar={() => { setCmdCam(null); setConcluido(null); }}
        onConfirmar={() => { if (cmdCam) void executar(cmdCam.acao, true); }}
      />

      {temOsc && <PainelOscilografias equipamentoId={equipamentoId} aberto={oscAberto} onFechar={() => setOscAberto(false)} />}
    </NxShell>
  );
}

export default DisjuntorSheet;
