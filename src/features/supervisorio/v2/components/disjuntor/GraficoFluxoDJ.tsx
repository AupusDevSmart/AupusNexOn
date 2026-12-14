import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { curveMonotoneX } from '@visx/curve';
import { api } from '@/config/api';
import { LineChart } from '@/components/charts/line-chart';
import { Line } from '@/components/charts/line';
import { Area } from '@/components/charts/area';
import { Grid } from '@/components/charts/grid';
import { XAxis } from '@/components/charts/x-axis';
import { YAxis } from '@/components/charts/y-axis';
import { BarChart } from '@/components/charts/bar-chart';
import { Bar } from '@/components/charts/bar';
import { BarXAxis } from '@/components/charts/bar-x-axis';
import { ChartTooltip } from '@/components/charts/tooltip';
import { COR as COR_GRAF } from '@/components/graficos/cores';
import { NX, NX_MONO, NxTabsLinha, IcoChevron } from '../sheets/nxMock';
import { Bloco } from '../sheets/InversorSheet';

/**
 * Gráfico do modal do DJ (NEXON-219): consumida × injetada do medidor do DJ (PM; sem PM, o relé).
 * Fonte única: `GET /equipamentos-dados/:id/fluxo?periodo=dia|semana|mes&data=YYYY-MM-DD`.
 *  - Hoje: duas curvas positivas em kW (consumida azul, injetada verde), ponto a cada 5 min.
 *  - Semana / Mês: barras duplas por dia em kWh (a do dia sob o mouse fica cheia, as outras claras).
 * Tooltip escuro com o instante (ou o dia), o valor de cada série e, em Hoje, o total do dia;
 * pílula com a hora sob o eixo. O eixo Y nunca mostra "-0,0".
 */

type PeriodoFluxo = 'dia' | 'semana' | 'mes';
interface PontoFluxo { em: string; consumida_kw: number | null; injetada_kw: number | null }
interface DiaFluxo { dia: string; consumida_kwh: number | null; injetada_kwh: number | null }
interface Totais { consumida_kwh: number | null; injetada_kwh: number | null }
interface RespostaFluxo { periodo: PeriodoFluxo; inicio: string; fim: string; pontos?: PontoFluxo[]; dias?: DiaFluxo[]; totais?: Totais | null }

const ALTURA = 240;
const CONSUMIDA = COR_GRAF.potencia; // azul
const INJETADA = COR_GRAF.geracao;   // verde Aupus
const MARGEM = { top: 12, right: 8, bottom: 26, left: 56 };

const pad2 = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** "YYYY-MM-DD" → meia-noite local (o `new Date('YYYY-MM-DD')` cairia em UTC). */
const diaLocal = (s: string) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const numOuNull = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Number(v)));
const semPonto = (s: string) => s.replace('.', '');
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Número pt-BR sem "-0": tudo abaixo de meia casa decimal vira 0 positivo. */
function numBr(v: number | null | undefined, casas = 1): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const x = Math.abs(v) < 0.5 / 10 ** casas ? 0 : v;
  return x.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}
/** Rótulo do eixo Y: inteiro sem casa, demais com uma (kW) ou nenhuma acima de 100. */
const rotuloEixo = (u: string) => (v: number) => {
  const x = Math.abs(v) < 1e-6 ? 0 : v;
  return `${numBr(x, Number.isInteger(x) || Math.abs(x) >= 100 ? 0 : 1)} ${u}`;
};
const kwh = (v: number | null | undefined) => (v == null ? '—' : `${numBr(v, Math.abs(v) >= 100 ? 0 : 1)} kWh`);

function useFluxo(id: string | null | undefined, periodo: PeriodoFluxo, data: string, ativo: boolean) {
  return useQuery<RespostaFluxo | null>({
    queryKey: ['dj-fluxo', id?.trim(), periodo, data],
    queryFn: async () => {
      const r = await api.get(`/equipamentos-dados/${id!.trim()}/fluxo`, { params: { periodo, data } });
      const b = r?.data as { data?: unknown } | RespostaFluxo | null;
      return ((b && 'data' in b && b.data && typeof b.data === 'object' ? b.data : b) ?? null) as RespostaFluxo | null;
    },
    enabled: ativo && !!id?.trim(),
    // Hoje acompanha o dia (ponto novo a cada 5 min); semana e mês mudam pouco.
    refetchInterval: periodo === 'dia' ? 60_000 : false,
    staleTime: 30_000,
  });
}

export function GraficoFluxoDJ({ equipamentoId, resumo }: { equipamentoId: string | null | undefined; resumo?: ReactNode }) {
  const [aberto, setAberto] = useState(true);
  const [per, setPer] = useState<PeriodoFluxo>('dia');
  const hoje = ymd(new Date());
  const q = useFluxo(equipamentoId, per, hoje, aberto);
  const r = q.data;

  const serieDia = useMemo(() => {
    if (per !== 'dia' || !r?.pontos) return [];
    return r.pontos
      .map((p) => ({ date: new Date(p.em), c: numOuNull(p.consumida_kw), i: numOuNull(p.injetada_kw) }))
      .filter((p) => !Number.isNaN(p.date.getTime()) && (p.c != null || p.i != null))
      .sort((a, b) => a.date.getTime() - b.date.getTime())
      // bklit não desenha buraco: valor ausente vira 0 no traço e "—" no tooltip.
      .map((p) => ({ date: p.date, consumida: p.c ?? 0, injetada: p.i ?? 0, consumidaBruto: p.c, injetadaBruto: p.i }));
  }, [per, r]);

  const serieDias = useMemo(() => {
    if (per === 'dia' || !r?.dias) return [];
    return r.dias.map((d) => {
      const dt = diaLocal(d.dia);
      const c = numOuNull(d.consumida_kwh), i = numOuNull(d.injetada_kwh);
      // Rótulo do eixo e da pílula: «Seg» na semana, «14/11» no mês.
      const rotulo = per === 'semana'
        ? maiuscula(semPonto(dt.toLocaleDateString('pt-BR', { weekday: 'short' })).slice(0, 3))
        : `${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}`;
      return { rotulo, date: dt, consumida: c ?? 0, injetada: i ?? 0, consumidaBruto: c, injetadaBruto: i };
    });
  }, [per, r]);

  const ini = diaLocal(hoje);
  const fim = new Date(ini.getTime() + 86_400_000);
  const vazio = per === 'dia'
    ? serieDia.length === 0
    : !serieDias.some((d) => d.consumidaBruto != null || d.injetadaBruto != null);
  const carregando = q.isLoading || (q.isFetching && !r);
  const totais = r?.totais ?? null;
  const barras = per !== 'dia';

  return (
    <Bloco style={{ padding: '16px 20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 32 }}>
        <span style={{ flex: 1, fontSize: 16, fontWeight: 800 }}>Gráfico</span>
        {!aberto && resumo && <span style={{ fontFamily: NX_MONO, fontSize: 13, color: NX.mudo, marginRight: 4, whiteSpace: 'nowrap' }}>{resumo}</span>}
        {aberto && (
          <NxTabsLinha<PeriodoFluxo> label="Período" value={per} onChange={setPer}
            options={[{ v: 'dia', label: 'Hoje' }, { v: 'semana', label: 'Semana' }, { v: 'mes', label: 'Mês' }]} />
        )}
        <button type="button" aria-expanded={aberto} aria-label={aberto ? 'Encolher o gráfico' : 'Expandir o gráfico'} onClick={() => setAberto((v) => !v)}
          style={{ width: 32, height: 32, borderRadius: 8, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
          <IcoChevron size={16} style={{ transition: 'transform .15s', transform: `rotate(${aberto ? 180 : 0}deg)` }} />
        </button>
      </div>
      {aberto && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginTop: 10, fontSize: 12, color: NX.mudo }}>
            <Legenda cor={CONSUMIDA} texto="Consumida" barra={barras} />
            <Legenda cor={INJETADA} texto="Injetada" barra={barras} />
          </div>
          <div style={{ marginTop: 8 }}>
            {q.isError && !r ? (
              <div style={{ height: ALTURA, display: 'grid', placeItems: 'center', fontSize: 13, color: NX.mudo }}>
                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  Não foi possível carregar o gráfico.
                  <button type="button" onClick={() => void q.refetch()} style={{ fontSize: 13, fontWeight: 800, color: NX.acao }}>Tentar de novo</button>
                </span>
              </div>
            ) : vazio && !carregando ? (
              <div style={{ height: ALTURA, display: 'grid', placeItems: 'center', fontSize: 13, color: NX.mudo }}>Sem leituras no período</div>
            ) : per === 'dia' ? (
              <div style={{ height: ALTURA + MARGEM.bottom, display: 'flex', flexDirection: 'column' }} role="img" aria-label="Potência consumida e injetada hoje, em kW">
                <LineChart data={serieDia} xDomain={[ini, fim]} aspectRatio="auto" className="min-h-0 flex-1"
                  margin={MARGEM} animationDuration={0}
                  status={carregando ? 'loading' : 'ready'} loadingLabel="Carregando…">
                  <Grid horizontal numTicksRows={2} />
                  <Area dataKey="consumida" fill={CONSUMIDA} fillOpacity={0.16} showLine={false} showHighlight={false} curve={curveMonotoneX} animate={false} />
                  <Area dataKey="injetada" fill={INJETADA} fillOpacity={0.16} showLine={false} showHighlight={false} curve={curveMonotoneX} animate={false} />
                  <Line dataKey="consumida" stroke={CONSUMIDA} strokeWidth={1.8} curve={curveMonotoneX} fadeEdges={false} animate={false} />
                  <Line dataKey="injetada" stroke={INJETADA} strokeWidth={1.8} curve={curveMonotoneX} fadeEdges={false} animate={false} />
                  <XAxis numTicks={5} tickMode="domain" />
                  <YAxis numTicks={2} formatValue={rotuloEixo('kW')} />
                  <ChartTooltip showDatePill showDots dotSize={4} dotHaloScale={0} dotStrokeWidth={2} content={({ point }) => {
                    const p = point as (typeof serieDia)[number];
                    const titulo = `${semPonto(p.date.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' }))} ${p.date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
                    return (
                      <ConteudoTooltip
                        titulo={titulo}
                        comTotal
                        linhas={[
                          { cor: CONSUMIDA, rotulo: 'Consumida', valor: p.consumidaBruto == null ? '—' : `${numBr(p.consumidaBruto, 1)} kW`, total: kwh(totais?.consumida_kwh) },
                          { cor: INJETADA, rotulo: 'Injetada', valor: p.injetadaBruto == null ? '—' : `${numBr(p.injetadaBruto, 1)} kW`, total: kwh(totais?.injetada_kwh) },
                        ]}
                      />
                    );
                  }} />
                </LineChart>
              </div>
            ) : (
              <div style={{ height: ALTURA + MARGEM.bottom, display: 'flex', flexDirection: 'column' }} role="img"
                aria-label={`Energia consumida e injetada por dia ${per === 'semana' ? 'na semana' : 'no mês'}, em kWh`}>
                <BarChart data={serieDias} xDataKey="rotulo" aspectRatio="auto" className="min-h-0 flex-1"
                  margin={MARGEM} barGap={per === 'semana' ? 0.5 : 0.3} animationDuration={0}
                  status={carregando ? 'loading' : 'ready'}>
                  <Grid horizontal numTicksRows={2} />
                  <Bar dataKey="consumida" fill={CONSUMIDA} lineCap={2} groupGap={2} fadedOpacity={0.35} />
                  <Bar dataKey="injetada" fill={INJETADA} lineCap={2} groupGap={2} fadedOpacity={0.35} />
                  <BarXAxis maxLabels={per === 'semana' ? 7 : 6} />
                  <YAxis numTicks={2} formatValue={rotuloEixo('kWh')} />
                  <ChartTooltip showDatePill showCrosshair={false} showDots={false} content={({ point }) => {
                    const p = point as (typeof serieDias)[number];
                    const titulo = per === 'semana'
                      ? maiuscula(semPonto(p.date.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })))
                      : p.date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
                    return (
                      <ConteudoTooltip
                        titulo={titulo}
                        linhas={[
                          { cor: CONSUMIDA, rotulo: 'Consumida', valor: kwh(p.consumidaBruto) },
                          { cor: INJETADA, rotulo: 'Injetada', valor: kwh(p.injetadaBruto) },
                        ]}
                      />
                    );
                  }} />
                </BarChart>
              </div>
            )}
          </div>
        </>
      )}
    </Bloco>
  );
}

/** Legenda: traço (curvas de Hoje) ou quadrado (barras de Semana/Mês). */
function Legenda({ cor, texto, barra }: { cor: string; texto: string; barra: boolean }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <span aria-hidden style={barra
        ? { width: 10, height: 10, borderRadius: 2, background: cor }
        : { width: 14, height: 0, borderTop: `2px solid ${cor}` }} />
      {texto}
    </span>
  );
}

interface LinhaTip { cor: string; rotulo: string; valor: string; total?: string }

/** Miolo do tooltip escuro (o painel é do bklit, `--chart-tooltip-*`): título, «agora» e «total do dia». */
function ConteudoTooltip({ titulo, linhas, comTotal }: { titulo: string; linhas: LinhaTip[]; comTotal?: boolean }) {
  return (
    <div className="min-w-[230px] pb-1 text-chart-tooltip-foreground">
      <div className="border-b border-white/15 px-3.5 py-2.5 text-[13px] font-bold">{titulo}</div>
      {comTotal && (
        <div className="flex gap-2 px-3.5 pt-1.5 text-[11px] text-chart-tooltip-muted">
          <span className="flex-1" />
          <span>agora</span>
          <span className="min-w-[56px] text-right">total do dia</span>
        </div>
      )}
      {linhas.map((l) => (
        <div key={l.rotulo} className="flex items-center gap-2 px-3.5 py-[7px] text-[13px]">
          <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: l.cor }} />
          <span className="flex-1 text-chart-tooltip-muted">{l.rotulo}</span>
          <span className="font-semibold" style={{ fontFamily: NX_MONO }}>{l.valor}</span>
          {comTotal && <span className="min-w-[56px] text-right text-chart-tooltip-muted" style={{ fontFamily: NX_MONO }}>{l.total ?? '—'}</span>}
        </div>
      ))}
    </div>
  );
}
