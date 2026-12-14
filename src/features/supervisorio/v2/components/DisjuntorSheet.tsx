import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/config/api';
import { acionarPontoApi } from '@/services/acionar-ponto.services';
import { useUserStore } from '@/store/useUserStore';
import type { CustosEnergiaResponseDto } from '@/types/dtos/custos-energia-dto';
import { SsuOperacao } from './sheets/MedidorSheet';
import { NX, s, NxShell, NxDialog, NxDialogHead, NxDialogButtons, type NxTone } from './sheets/nxMock';
import { linhasPosto, brl } from './sheets/equipUi';
import { HistoricoEventosCard } from '@/features/historico-eventos/HistoricoEventosCard';
import { OscilografiasCard } from './sheets/OscilografiasCard';
import { Bloco, Rotulo, RotulosUnifilar, StatusNx, Exclama, LinhasNx, FasesNx, Duas, Coluna, GraficoNx, type GrupoGrandezaNx, type LinhaNx } from './sheets/InversorSheet';

/**
 * Modal do DJ no web — tela "Equipamento · DJ UBS" do app (NEXON-5) adaptada ao
 * padrão dos modais web (Pivô/Medidor). Data-driven pelo que foi DECLARADO no
 * cadastro (colunas scs_*) e VINCULADO no arqIoT (PM/relé/ton_bo). Lê:
 *   - GET /iot/disjuntor/:id/scs-bundle  (declaração + PM + fonte de status + comandos)
 *   - GET /equipamentos/:pmId/dados/atual  (telemetria do PM associado — medição 'pm')
 *   - GET /equipamentos/:releId/dados/atual (status aberto/fechado via relé; medição 'ied')
 *   - GET /equipamentos-dados/:pmId/custos-energia?periodo=dia (consumo/custo de hoje)
 * Comando: POST /equipamentos/:id/pontos/:pontoId/acionar — o ponto Abrir/Fechar vem
 * de `comandos` (ton_bo), sempre com o diálogo "Abrir/Fechar <DJ>?".
 */
interface Bundle {
  equipamento: { id: string; nome: string | null; tipo?: string | null };
  scs: { habilitado: boolean; comando: boolean; status: boolean; medicao: string };
  pm: { equipamento_id: string; nome: string | null } | null;
  status_fonte: { rele_equipamento_id: string; rele_nome: string | null; campo_aberto: string | null; campo_fechado: string | null } | null;
  comandos: Array<{ ponto: string; ponto_id: string; bo_numero: number; pulso_ms: number; ton_id: string }>;
  cadastro?: { corrente_nominal_a: number | null; tensao_nominal_v: number | null; alimentado_por: string[]; alimenta: string[] };
  manobras?: { hoje: number; ultima_em: string | null; ultima_msg: string | null };
  pm_hoje?: { fp_min: number | null; pt_max_kw: number | null; leituras: number } | null;
  /** NEXON-217: Reset remoto do relé bloqueado até a validação; true só no DJ/relé liberado. */
  reset_remoto_liberado?: boolean;
}

type Telemetria = Record<string, unknown>;
type CustosHoje = Partial<CustosEnergiaResponseDto>;

/** Consumo/custo de HOJE do PM — mesmo cálculo da Gestão de Energia. */
function useCustosHoje(pmId?: string | null) {
  const [c, setC] = useState<CustosHoje | null>(null);
  useEffect(() => {
    if (!pmId) { setC(null); return; }
    let vivo = true;
    const d = new Date();
    const data = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const load = () =>
      api.get(`/equipamentos-dados/${pmId.trim()}/custos-energia`, { params: { periodo: 'dia', data } })
        .then((r) => { if (vivo) setC((r?.data?.data ?? r?.data ?? null) as CustosHoje); })
        .catch(() => { if (vivo) setC(null); });
    load();
    const t = setInterval(load, 300000);
    return () => { vivo = false; clearInterval(t); };
  }, [pmId]);
  return c;
}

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
const PROTECOES: Array<[RegExp, string]> = [
  [/^f27([abcn])?$/, 'Subtensão (27)'], [/^f59([abcn])?$/, 'Sobretensão (59)'],
  [/^f50([abcn])?$/, 'Sobrecorrente instantânea (50)'], [/^f51([abcn])?$/, 'Sobrecorrente temporizada (51)'],
  [/^f67([abcn])?$/, 'Sobrecorrente direcional (67)'], [/^f32([abcn])?$/, 'Potência direcional (32)'],
  [/^f46()$/, 'Desequilíbrio de corrente (46)'], [/^f47()$/, 'Sequência de fase (47)'],
  [/^f78()$/, 'Oscilação de potência (78)'], [/^f81()$/, 'Frequência (81)'],
  [/^f86()$/, 'Bloqueio por selo de trip (86)'], [/^fba()$/, 'Falha da bobina de abertura'],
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

const fmt = (n: unknown, d = 1) =>
  n == null || n === '' || Number.isNaN(Number(n)) ? '—' : Number(n).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

function useDados(equipamentoId?: string | null) {
  const [dados, setDados] = useState<Telemetria | null>(null);
  const [ts, setTs] = useState<string | null>(null);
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
        })
        .catch(() => { if (vivo) { setDados(null); setTs(null); } });
    load();
    // 5 s: a TON publica na hora quando o estado do DJ/seletora muda — o sheet acompanha rápido.
    const t = setInterval(load, 5000);
    return () => { vivo = false; clearInterval(t); };
  }, [equipamentoId, tick]);
  return { dados, reload, ts };
}

/** Parâmetros de proteção do mockup (sem leitura/gravação pelo NexON ainda). */
const PARAMS_DJ = [
  { key: 'sobV', label: 'Sobretensão', faixa: '400 a 440', unit: 'V' },
  { key: 'subV', label: 'Subtensão', faixa: '300 a 380', unit: 'V' },
  { key: 'sobI', label: 'Sobrecorrente', faixa: '50 a 400', unit: 'A' },
  { key: 'deseq', label: 'Desequilíbrio de tensão', faixa: '1,0 a 10,0', unit: '%' },
  { key: 'fpMin', label: 'FP mínimo', faixa: '0,80 a 1,00', unit: '' },
];

export function DisjuntorSheet({ equipamentoId, onClose, onConfigurarPontos }: { equipamentoId: string; onClose: () => void; onConfigurarPontos?: () => void }) {
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [aba, setAba] = useState('op');
  const [ff, setFf] = useState(true);
  const [ffCalc, setFfCalc] = useState(false);   // medição só com FN: FF calculada pelas FN (alternável)
  const [custosAberto, setCustosAberto] = useState(false);
  // PER-36: sem capacidade de comandar, os botões Abrir/Fechar nem aparecem.
  const podeComandar = useUserStore((st) => st.capacidades.comandar);

  useEffect(() => {
    let vivo = true;
    setLoading(true);
    api.get(`/iot/disjuntor/${equipamentoId.trim()}/scs-bundle`)
      .then((r) => { if (vivo) setBundle((r?.data?.data ?? r?.data) as Bundle); })
      .catch(() => { if (vivo) setBundle(null); })
      .finally(() => { if (vivo) setLoading(false); });
    return () => { vivo = false; };
  }, [equipamentoId]);

  const temPm = bundle?.scs.medicao === 'pm';
  const temIed = bundle?.scs.medicao === 'ied';
  const { dados: pmDados, ts: pmTs } = useDados(temPm ? bundle?.pm?.equipamento_id : null);
  const custosHoje = useCustosHoje(temPm ? bundle?.pm?.equipamento_id : null);
  // Relé: fonte do status (aberto/fechado) e, na medição 'ied', das grandezas.
  const { dados: releDadosRaw, reload: reloadRele, ts: releTs } = useDados(
    (bundle?.scs.status || temIed) ? bundle?.status_fonte?.rele_equipamento_id : null,
  );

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
  const [confirmando, setConfirmando] = useState<Acao | null>(null);
  const [enviando, setEnviando] = useState<Acao | null>(null);
  const [ultimo, setUltimo] = useState<{ ok: boolean; texto: string; t: number; acao: Acao } | null>(null);
  // Histórico de eventos relê depois do comando e de novo quando o relé já deve ter mudado de posição.
  const [recargaHist, setRecargaHist] = useState(0);
  const recarregarHist = () => setRecargaHist((n) => n + 1);

  const executar = async (acao: Acao) => {
    const cmd = acao === 'Abrir' ? cmdAbrir : acao === 'Reset' ? cmdReset : cmdFechar;
    if (!cmd || enviando) return;
    setEnviando(acao);
    setUltimo(null);
    try {
      const r = await acionarPontoApi.acionar(equipamentoId, cmd.ponto_id);
      setUltimo({ ok: true, texto: `${acao}: comando recebido pelo equipamento`, t: Date.now(), acao });
      toast.success(`${nome}: ${acao.toUpperCase()} executado`, {
        description: "A posição do disjuntor é conferida no Histórico de eventos.",
      });
      // O relé publica a posição nova logo após a manobra — relê fora do polling.
      [1200, 3000, 6000].forEach((ms) => setTimeout(reloadRele, ms));
      setTimeout(recarregarHist, 6000);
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
      setEnviando(null);
      setConfirmando(null);
    }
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
  const flag = (k: string) => (releDados?.[k] == null ? null : !!releDados[k]);

  const pt = kilo('Pt');
  const iMax = Math.max(...['Ia', 'Ib', 'Ic'].map((k) => num(k) ?? 0));
  const In = bundle?.cadastro?.corrente_nominal_a ?? null;
  // Seletora L/R: 'local'/'remoto' (catálogos antigos) ou 'sel_local'/'sel_remoto' (URP6000:
  // aux da seletora nos XB, reg 0779). Com as duas em 0 a seletora está em DESLIGADO (posição 0).
  const local = flag('local') ?? flag('sel_local');
  const remoto = flag('remoto') ?? flag('sel_remoto');
  const mola = flag('mola_carregada');
  const seletoraZero = releDados?.sel_local != null && local === false && remoto === false;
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
  // DJ só com medição (sem posição nem comando): a coluna da esquerda ficaria só com o status.
  const soMedicao = !temStatus && !temComando;

  // Status (vocabulário do mockup: Normal / Alerta / Falha / Sem comunicação).
  let tone: NxTone; let stLabel: string; let stText: string;
  const releHa = releVelhoMin == null ? null : releVelhoMin < 120 ? `${releVelhoMin} min` : releVelhoMin < 2880 ? `${Math.floor(releVelhoMin / 60)} h` : `${Math.floor(releVelhoMin / 1440)} dias`;
  if (temStatus && releVelho) { tone = 'off'; stLabel = 'Sem comunicação'; stText = `Relé sem leitura há ${releHa ?? '?'}${ultimaPosVelha ? ` · última posição: ${ultimaPosVelha}` : ''}`; }
  else if (temStatus && !releDados) { tone = 'off'; stLabel = 'Sem comunicação'; stText = bundle?.status_fonte ? 'Sem leitura do relé' : 'Nenhum relé de status vinculado'; }
  else if (protecoes.length) { tone = 'bad'; stLabel = 'Proteção atuada'; stText = protecoes.map((p) => p.nome).join(', ') + (posicao ? ` · ${posicao}` : ''); }
  else if (temStatus && !posicao) { tone = 'warn'; stLabel = 'Alerta'; stText = 'Posição indefinida'; }
  else if (temStatus && mola === false && posicao === 'Aberto') { tone = 'warn'; stLabel = 'Alerta'; stText = 'Mola descarregada'; }
  else if (temStatus) { tone = 'ok'; stLabel = 'Normal'; stText = posicao === 'Fechado' ? 'Fechado' : porComando ? 'Aberto por comando' : 'Aberto'; }
  else if ((temPm || temIed) && !medDados && !pmEhSsu) { tone = 'off'; stLabel = 'Sem comunicação'; stText = 'Sem leitura da medição'; }
  else if (temPm && !pmEhSsu && medVelha) { tone = 'off'; stLabel = 'Sem comunicação'; stText = `Última leitura ${medVelha}`; }
  else { tone = 'ok'; stLabel = 'Normal'; stText = 'Posição não monitorada'; }

  const fechado = posicao === 'Fechado';
  // Sem comunicação com o relé (leitura velha ou nenhuma): a TON/relé não está respondendo e não
  // dá pra confirmar seletora nem posição — comando (Abrir/Fechar/Reset) fica indisponível.
  const semComunicacao = temStatus && !releDados;
  const posCor = fechado ? NX.ok : posicao === 'Aberto' ? NX.mudo : NX.neutro;

  // Comando (mockup: um botão — Abrir quando fechado, Fechar quando aberto).
  const botoes: Acao[] = posicao === 'Fechado' ? ['Abrir'] : posicao === 'Aberto' ? ['Fechar'] : ['Abrir', 'Fechar'];
  const alimenta = bundle?.cadastro?.alimenta ?? [];
  const alvo = alimenta.length ? alimenta.join(', ') : 'A instalação';
  const plural = alimenta.length > 1;
  const nota = confirmando === 'Reset'
    ? 'Envia o Reset remoto ao relé (limpa bandeirolas/selo 86 já normalizados).'
    : confirmando === 'Abrir'
    ? `${alvo} ${plural ? 'serão desenergizados' : alimenta.length ? 'será desenergizado' : 'será desenergizada'}.`
    : `${alvo} ${plural ? 'serão energizados' : alimenta.length ? 'será energizado' : 'será energizada'}.`;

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

  const pickN = (k: string, div = 1) => (d: Telemetria) => { const x = medicaoNormalizada(d)?.[k]; const v = Number(x); return x == null || x === '' || !Number.isFinite(v) ? null : v / div; };
  const catalogo: GrupoGrandezaNx[] = [
    { label: 'Potência ativa · kW', unit: 'kW', items: [{ id: 'pAt', label: 'Ativa', short: 'Ativa', pick: pickN('Pt', 1000) }] },
    { label: 'Potência reativa · kvar', unit: 'kvar', items: [{ id: 'pRe', label: 'Reativa', short: 'Reativa', pick: pickN('Qt', 1000) }] },
    { label: 'Corrente · A', unit: 'A', items: (['a', 'b', 'c'] as const).map((f) => ({ id: `i${f}`, label: `Fase ${f.toUpperCase()}`, short: `I ${f.toUpperCase()}`, pick: pickN(`I${f}`) })) },
    { label: 'Tensão · V', unit: 'V', items: (temFF ? [['AB', 'Vab'], ['BC', 'Vbc'], ['CA', 'Vca']] : [['A', 'Va'], ['B', 'Vb'], ['C', 'Vc']]).map(([l, k]) => ({ id: `v${l}`, label: l, short: `V ${l}`, pick: pickN(k) })) },
    { label: 'Fator de potência', unit: 'FP', items: [{ id: 'fp', label: 'FP', short: 'FP', pick: pickN('FPt') }] },
    { label: 'Frequência · Hz', unit: 'Hz', items: [{ id: 'hz', label: 'Frequência', short: 'Freq.', pick: pickN('Freq') }] },
  ];
  const medId = temPm ? bundle?.pm?.equipamento_id : temIed ? bundle?.status_fonte?.rele_equipamento_id : null;

  const potRows: LinhaNx[] = [
    { k: 'Ativa', v: pt != null ? `${fmt(pt, 1)} kW${pt < -0.05 ? ' · injetando' : ''}` : '—' },
    { k: 'Reativa', v: kilo('Qt') != null ? `${fmt(kilo('Qt'), 1)} kvar` : '—' },
    { k: 'Aparente', v: kilo('St') != null ? `${fmt(kilo('St'), 1)} kVA` : '—' },
    { k: 'Fator de potência', v: num('FPt') != null ? `${fmt(Math.abs(num('FPt') as number), 2)}${naturezaFp ? ` · ${naturezaFp}` : ''}` : '—', sub: bundle?.pm_hoje?.fp_min != null ? `menor hoje ${fmt(bundle.pm_hoje.fp_min, 2)}` : undefined },
    { k: 'Frequência', v: num('Freq') != null ? `${fmt(num('Freq'), 2)} Hz` : '—' },
    In
      ? { k: 'Carregamento', v: `${fmt((iMax / In) * 100, 0)}%`, sub: `${fmt(iMax, 0)} A de ${fmt(In, 0)} A`, opcional: !medDados }
      : { k: 'Corrente máxima', v: medDados ? `${fmt(iMax, 0)} A` : '—', opcional: true },
  ];

  const consumo = custosHoje?.consumo;
  const custoOk = !!(custosHoje?.consumo && custosHoje?.custos);
  const demandaMax = consumo?.demanda_maxima_kw ?? bundle?.pm_hoje?.pt_max_kw ?? null;

  const subtitulo = [bundle?.status_fonte?.rele_nome && `via ${bundle.status_fonte.rele_nome}`, bundle?.pm?.nome && `PM ${bundle.pm.nome}`].filter(Boolean).join(' · ') || (ehSoft ? 'Soft-starter' : 'Disjuntor');

  const notaMed = temPm && !bundle?.pm
    ? 'Medição declarada como PM, mas nenhum Power Meter associado — associe em "Configurações SCS" da TON.'
    : temIed && !bundle?.status_fonte
      ? `Medição declarada como IED, mas nenhum relé vinculado a este ${oQue} na Topologia.`
      : !temPm && !temIed ? `Sem medição declarada neste ${oQue}.` : null;

  // Cartão "Consumida / Injetada hoje" (PM) — na coluna da medição, acima da potência.
  const blocoEnergia = (
                    <Bloco style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 16 }}>
                      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
                        {[['Consumida', consumo?.energia_total_kwh], ['Injetada', null]].map(([k, v]) => (
                          <span key={String(k)} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <span style={{ fontSize: 13, color: NX.mudo }}>{k} · hoje</span>
                            <span style={{ fontSize: 24, lineHeight: '30px', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: v == null ? NX.mudo : NX.texto }}>
                              {fmt(v, 1)}<span style={{ fontSize: 14, fontWeight: 700, color: NX.mudo, marginLeft: 4 }}>kWh</span>
                            </span>
                          </span>
                        ))}
                      </div>
                      {custosHoje?.aviso && <Exclama title={custosHoje.aviso} />}
                    </Bloco>
  );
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
              {pmEhSsu && bundle.pm ? (
                <Bloco style={{ padding: '4px 16px 12px 16px' }}><SsuOperacao equipamentoId={bundle.pm.equipamento_id} /></Bloco>
              ) : notaMed || !medOk ? (
                <Bloco style={{ padding: '14px 16px', fontSize: 13, color: NX.mudo }}>{notaMed ?? 'Sem medição.'}</Bloco>
              ) : (
                <>
                  {temPm && blocoEnergia}
                  <LinhasNx titulo="Potência" rows={potRows} />
                </>
              )}
    </>
  );
  // DJ só com medição (sem status/comando): status em cima e a medição embaixo, em largura total —
  // em duas colunas o cartão de energia esticava até a altura da potência.
  const umaColuna = soMedicao;

  return (
    <NxShell
      title={nome}
      subtitle={subtitulo}
      right={<span style={s.pill(tone)}><span style={s.pillDot(tone)} />{stLabel}</span>}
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
      ) : (
        <div style={{ padding: '20px 24px 28px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {umaColuna ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <StatusNx tone={tone} label={stLabel} text={stText} />
              {colunaMedicao}
            </div>
          ) : (
          <Duas>
            <Coluna>
              <StatusNx tone={tone} label={stLabel} text={stText} />
              {temStatus && (
                <Bloco style={{ padding: '14px 0', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                    <span style={{ width: 40, height: 40, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', background: fechado ? 'rgba(46,139,71,0.12)' : 'rgba(138,143,163,0.14)' }}>
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={posCor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 3v5" /><path d="M12 21v-4" /><path d={fechado || !posicao ? 'M12 8v9' : 'M12 17l5-8'} strokeOpacity={posicao ? 1 : 0.4} />
                      </svg>
                    </span>
                    <span style={{ fontSize: 16, fontWeight: 800, color: posicao ? posCor : NX.mudo }}>{posicao ?? (ultimaPosVelha ? `${ultimaPosVelha}?` : '—')}</span>
                    <span style={{ fontSize: 12, color: NX.mudo }}>Posição</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 2, borderLeft: `1px solid ${NX.linha}` }}>
                    <span style={{ fontSize: 16, fontWeight: 800, color: local === true ? NX.warn : modoTxt === '—' ? NX.mudo : NX.texto }}>{modoTxt}</span>
                    <span style={{ fontSize: 12, color: NX.mudo }}>Comando</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 2, borderLeft: `1px solid ${NX.linha}` }}>
                    <span style={{ fontSize: 16, fontWeight: 800, color: mola == null ? NX.mudo : mola ? NX.texto : NX.warn }}>{mola == null ? '—' : mola ? 'Carregada' : 'Descarregada'}</span>
                    <span style={{ fontSize: 12, color: NX.mudo }}>Mola</span>
                  </div>
                </Bloco>
              )}
              {protecoes.length > 0 && (
                <Bloco style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8, background: 'rgba(214,40,40,0.08)', borderColor: 'rgba(214,40,40,0.45)' }}>
                  <span style={{ fontSize: 13, fontWeight: 800, color: NX.bad }}>Proteções atuadas no relé</span>
                  {protecoes.map((p) => (
                    <span key={p.nome} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14 }}>
                      <b>{p.nome}</b>
                      <span style={{ color: NX.mudo, fontVariantNumeric: 'tabular-nums' }}>{p.txt ?? (p.fases.length ? `Fase ${p.fases.join(', ')}` : 'atuada')}</span>
                    </span>
                  ))}
                  {podeComandar && (cmdReset && !bundle?.reset_remoto_liberado ? (
                    <>
                      <button type="button" disabled style={s.cmd('busy')}>Reset remoto bloqueado</button>
                      <span style={{ fontSize: 12, color: NX.mudo }}>Por segurança, o reset remoto do relé está bloqueado até a validação em campo. Faça o reset no painel do relé.</span>
                    </>
                  ) : cmdReset ? (
                    <button type="button" disabled={!!enviando} onClick={() => setConfirmando('Reset')} style={s.cmd(enviando ? 'busy' : 'outline')}>
                      {enviando === 'Reset' ? 'Executando…' : 'Reset do relé'}
                    </button>
                  ) : (
                    <span style={{ fontSize: 12, color: NX.mudo }}>
                      Para resetar daqui: crie um ponto de comando “Reset” neste {oQue} e vincule em Configurar I/O do relé → “Resetar LEDs” (Reset remoto).
                    </span>
                  ))}
                  <span style={{ fontSize: 12, color: NX.mudo }}>
                    O reset só limpa o que já normalizou — se a condição continuar (ex.: tensão ainda abaixo do ajuste do 27), a proteção volta a atuar.
                  </span>
                </Bloco>
              )}
              {temComando && podeComandar && (
                <>
                  {semComunicacao ? (
                    <button type="button" disabled style={s.cmd('busy')}>Comando indisponível</button>
                  ) : local === true ? (
                    <button type="button" disabled style={s.cmd('busy')}>Modo local</button>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${botoes.length}, minmax(0, 1fr))`, gap: 8 }}>
                      {botoes.map((b) => {
                        const c = b === 'Abrir' ? cmdAbrir : cmdFechar;
                        // Seletora em DESLIGADO (0): o painel corta o circuito de fechar — o relé aceitaria o
                        // coil e diria "sucesso" sem nada acontecer. Abrir segue liberado (trip não passa pela seletora).
                        // 86 bloqueado (RL2 caído) ou qualquer proteção atuada: nunca fecha (NEXON-217; a API também recusa).
                        const off = !c || !!enviando || (b === 'Fechar' && (seletoraZero || protecoes.length > 0));
                        return (
                          <button key={b} type="button" disabled={off} onClick={() => setConfirmando(b)}
                            style={s.cmd(off ? 'busy' : b === 'Abrir' ? 'outline' : 'primary')}>
                            {enviando ? 'Executando…' : b}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {semComunicacao && <span style={{ fontSize: 12, color: NX.mudo, textAlign: 'center' }}>Sem comunicação com o relé: comando bloqueado até a leitura voltar.</span>}
                  {local === true && !semComunicacao && <span style={{ fontSize: 12, color: NX.mudo, textAlign: 'center' }}>Disjuntor em modo local: comando remoto bloqueado.</span>}
                  {protecoes.length > 0 && !semComunicacao && local !== true && <span style={{ fontSize: 12, color: NX.bad, textAlign: 'center', fontWeight: 700 }}>{bloq86 ? '86 bloqueado' : 'Proteção atuada'}: fechamento bloqueado. Normalize a condição e faça o reset do relé antes de fechar.</span>}
                  {seletoraZero && !semComunicacao && <span style={{ fontSize: 12, color: NX.mudo, textAlign: 'center' }}>Seletora em DESLIGADO: o fechamento está bloqueado no painel (abrir continua funcionando).</span>}
                  {ultimo && <span style={{ fontSize: 12, fontWeight: 700, color: ultimo.ok ? NX.ok : NX.bad }}>{ultimo.texto}</span>}
                </>
              )}
            </Coluna>
            <Coluna>
              {colunaMedicao}
            </Coluna>
          </Duas>
          )}

          {medOk && temPm && (
            <button type="button" onClick={() => setCustosAberto(true)}
              className="grid grid-cols-1 min-[760px]:grid-cols-3"
              style={{ ...s.card, width: '100%', boxSizing: 'border-box', alignItems: 'center', minHeight: 76, padding: '8px 0' }}>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '4px 20px', minWidth: 0 }}>
                <span style={{ fontSize: 13, color: NX.mudo, whiteSpace: 'nowrap' }}>Valor da energia hoje</span>
                <span style={{ fontSize: 22, fontWeight: 800, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{brl(custosHoje?.custos?.custo_total)}</span>
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '4px 20px', borderLeft: `1px solid ${NX.linha}`, minWidth: 0 }}>
                <span style={{ fontSize: 13, color: NX.mudo, whiteSpace: 'nowrap' }}>Demanda máxima</span>
                <span style={{ fontSize: 22, fontWeight: 800, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{demandaMax != null ? `${fmt(demandaMax, 1)} kW` : '—'}</span>
              </span>
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '0 20px', borderLeft: `1px solid ${NX.linha}`, height: 44, fontSize: 14, fontWeight: 800, color: NX.acao, whiteSpace: 'nowrap' }}>
                <span>Custos por horário</span><span>›</span>
              </span>
            </button>
          )}

          {medOk && (
            <GraficoNx equipamentoId={medId} catalogo={catalogo} padrao={['pAt']}
              resumo={pt != null ? (velha && temPm ? `${fmt(pt, 1)} kW em ${velha.quando}` : `${fmt(pt, 1)} kW agora`) : undefined} />
          )}

          {/* Cartão "Cadastro" removido da visão (24/11 — pedido do usuário); segue na aba de configuração. */}
          {medOk ? (
            <FasesNx rows={fases} ff={mostraFF} onFF={temFF ? setFf : setFfCalc} temToggle={temFN}
              nota={(temPm ? `PM: ${bundle.pm?.nome ?? bundle.pm?.equipamento_id}` : `IED: ${bundle.status_fonte?.rele_nome ?? bundle.status_fonte?.rele_equipamento_id}`)
                + (mostraFF && !temFF ? ' · FF calculada pelas tensões FN' : '') + (velha && temPm ? ` · última leitura ${velha.quando}` : '')} />
          ) : null}

          <OscilografiasCard equipamentoId={equipamentoId} />

          <HistoricoEventosCard equipamentoId={equipamentoId} recarga={recargaHist} />
        </div>
      )}

      <NxDialog open={!!confirmando} onClose={() => { if (!enviando) setConfirmando(null); }} label="Confirmar comando">
        <span style={{ fontSize: 18, fontWeight: 800 }}>{confirmando} {nome}?</span>
        <span style={{ fontSize: 14, color: NX.mudo }}>{nota}</span>
        <span style={{ fontSize: 13, color: NX.mudo }}>O comando vai para o equipamento real.</span>
        <NxDialogButtons onCancel={() => setConfirmando(null)} busy={!!enviando} onConfirm={() => { if (confirmando) void executar(confirmando); }} />
      </NxDialog>

      <NxDialog open={custosAberto} onClose={() => setCustosAberto(false)} label="Custos por horário" width={520}>
        <NxDialogHead title="Custos por horário" sub={`${nome} · hoje${custosHoje?.unidade?.nome ? ` · tarifa da UC ${custosHoje.unidade.nome}` : ''}`} onClose={() => setCustosAberto(false)} />
        {!custoOk ? (
          <span style={{ fontSize: 14, color: NX.mudo, padding: '12px 0' }}>Sem custo calculado para hoje (confira a unidade e a tarifa do PM).</span>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr', fontSize: 11, fontWeight: 700, color: NX.mudo, letterSpacing: 0.4, padding: '6px 0' }}>
              <span>POSTO</span><span style={{ textAlign: 'right' }}>kWh</span><span style={{ textAlign: 'right' }}>R$/kWh</span><span style={{ textAlign: 'right' }}>R$</span>
            </div>
            {linhasPosto(custosHoje as CustosEnergiaResponseDto).map((r) => (
              <div key={r.k} style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr', fontSize: 14, padding: '8px 0', borderTop: `1px solid ${NX.linha}` }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span className={`w-2.5 h-2.5 rounded-[3px] ${r.cor}`} />{r.k}</span>
                <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmt(r.kwh, 0)}</span>
                <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{r.tarifa != null ? fmt(r.tarifa, 2) : '—'}</span>
                <span style={{ textAlign: 'right', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{brl(r.rs)}</span>
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 800, borderTop: `2px solid ${NX.texto}`, paddingTop: 10, marginTop: 2 }}>
              <span>Total</span><span>{brl(custosHoje?.custos?.custo_total)}</span>
            </div>
            <span style={{ fontSize: 13, color: NX.mudo }}>
              {fmt(consumo?.energia_total_kwh, 0)} kWh · demanda máxima {demandaMax != null ? `${fmt(demandaMax, 1)} kW` : '—'}
            </span>
          </>
        )}
        {custosHoje?.aviso && <span style={{ fontSize: 13, color: NX.warn }}>{custosHoje.aviso}</span>}
        <button type="button" onClick={() => setCustosAberto(false)} style={{ height: 44, borderRadius: 12, background: NX.acao, color: '#FFFFFF', fontWeight: 800, textAlign: 'center', marginTop: 8 }}>Fechar</button>
      </NxDialog>
    </NxShell>
  );
}

export default DisjuntorSheet;
