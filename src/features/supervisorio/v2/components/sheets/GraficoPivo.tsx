import { useMemo, useState, type ReactNode } from 'react';
import { curveMonotoneX } from '@visx/curve';
import { LineChart } from '@/components/charts/line-chart';
import { Line } from '@/components/charts/line';
import { Grid } from '@/components/charts/grid';
import { XAxis } from '@/components/charts/x-axis';
import { YAxis } from '@/components/charts/y-axis';
import { BarChart } from '@/components/charts/bar-chart';
import { Bar } from '@/components/charts/bar';
import { BarXAxis } from '@/components/charts/bar-x-axis';
import { ChartTooltip } from '@/components/charts/tooltip';
import { COR as COR_GRAF } from '@/components/graficos/cores';
import { NX, NX_MONO, NxTabsLinha, IcoChevron, s } from './nxMock';
import { BotaoPeriodo } from '../disjuntor/GraficoMedicaoDJ';
import { diaLocal, kwh, maiuscula, numBr, numOuNull, pad2, rotuloEixo, semPonto, useFluxo, ymd, type DiaFluxo } from '../disjuntor/fluxo';
import { periodoDoGrafico, type Aba } from '../disjuntor/medicao';
import { seriePotencia, type PontoPotencia } from './pivoGrafico';

/**
 * Card «Gráfico» do pivô (NEXON-257): dia = linha de Potência (kW); Semana (7 dias corridos) e Mês = barras de
 * Energia (kWh) por dia. O valor aparece só no cursor; sem leitura fica a lacuna, nunca 0.
 */

const ALTURA = 210;
const MARGEM = { top: 10, right: 12, bottom: 26, left: 60 };
const POTENCIA = COR_GRAF.potencia;
const ENERGIA = NX.acao;

function Legenda({ cor, texto }: { cor: string; texto: string }) {
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span aria-hidden style={{ width: 10, height: 10, borderRadius: 2, background: cor }} />{texto}</span>;
}

/** Caixinha do cursor. */
function Caixinha({ titulo, linhas }: { titulo: string; linhas: Array<[string, string]> }) {
  return (
    <div className="px-3.5 py-2.5 text-[13px] text-chart-tooltip-foreground">
      <div className="text-chart-tooltip-muted">{titulo}</div>
      {linhas.map(([r, v]) => (
        <div key={r} className="flex justify-between gap-4 whitespace-nowrap"><span>{r}</span><b style={{ fontFamily: NX_MONO }}>{v}</b></div>
      ))}
    </div>
  );
}

const centro = { height: ALTURA, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 13, color: NX.mudo } as const;

export function GraficoPivo({ equipamentoId, resumo }: { equipamentoId: string; resumo: ReactNode }) {
  const [aberto, setAberto] = useState(false);
  const [aba, setAba] = useState<Aba>('dia');
  const [voltas, setVoltas] = useState(0);
  const hoje = ymd(new Date());
  const { inicio, fim, rotulo } = useMemo(() => periodoDoGrafico(aba, voltas, diaLocal(hoje)), [aba, voltas, hoje]);
  const ini = ymd(inicio), ult = ymd(fim);
  const q = useFluxo(equipamentoId, aba, ult, aberto);
  // A API devolve a semana de segunda a domingo: os 7 dias corridos saem de duas semanas.
  const q2 = useFluxo(equipamentoId, 'semana', ini, aberto && aba === 'semana');

  const linha = useMemo(() => (aba === 'dia' ? seriePotencia(q.data?.pontos ?? []) : []), [aba, q.data]);
  const energiaDia = kwh(numOuNull(q.data?.totais?.consumida_kwh));
  const barras = useMemo(() => {
    if (aba === 'dia') return [];
    const porDia = new Map<string, DiaFluxo>();
    for (const d of [...(aba === 'semana' ? q2.data?.dias ?? [] : []), ...(q.data?.dias ?? [])]) porDia.set(d.dia.slice(0, 10), d);
    return [...porDia.entries()].filter(([d]) => aba === 'mes' || (d >= ini && d <= ult)).sort(([a], [b]) => a.localeCompare(b)).map(([d, v]) => {
      const dt = diaLocal(d), semana = semPonto(dt.toLocaleDateString('pt-BR', { weekday: 'short' }));
      const data = `${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}`;
      const lida = numOuNull(v.consumida_kwh);
      return { rotulo: aba === 'semana' ? `${maiuscula(semana.slice(0, 3))} ${pad2(dt.getDate())}` : data, titulo: `${semana} · ${data}`, energia: lida ?? 0, lida };
    });
  }, [aba, q.data, q2.data, ini, ult]);

  const consultas = aba === 'semana' ? [q, q2] : [q];
  const carregando = consultas.some((x) => x.isLoading);
  const erro = consultas.some((x) => x.isError && !x.data);
  const vazio = aba === 'dia' ? linha.length === 0 : !barras.some((d) => d.lida != null);

  return (
    <div style={{ ...s.card, padding: '0 16px' }}>
      <button type="button" aria-expanded={aberto} onClick={() => setAberto((v) => !v)} style={{ width: '100%', minHeight: 52, display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ flex: 1, fontSize: 15, fontWeight: 800 }}>Gráfico</span>
        <span style={{ fontSize: 13, color: NX.mudo, fontVariantNumeric: 'tabular-nums' }}>{resumo}</span>
        <IcoChevron size={18} style={{ transition: 'transform .15s', transform: `rotate(${aberto ? 180 : 0}deg)` }} />
      </button>
      {aberto && (
        <div style={{ borderTop: `1px solid ${NX.linha2}`, padding: '10px 0 14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <NxTabsLinha<Aba> label="Período" value={aba} onChange={(v) => { setAba(v); setVoltas(0); }}
              options={[{ v: 'dia', label: 'Hoje' }, { v: 'semana', label: 'Semana' }, { v: 'mes', label: 'Mês' }]} />
            <span style={{ fontSize: 12, color: NX.mudo }}>
              {aba === 'dia' ? <Legenda cor={POTENCIA} texto="Potência" /> : <Legenda cor={ENERGIA} texto="Energia" />}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
            <BotaoPeriodo lado="anterior" onClick={() => setVoltas(voltas + 1)} />
            <span aria-live="polite" style={{ minWidth: 150, textAlign: 'center', fontSize: 14, fontWeight: 700 }}>{rotulo}</span>
            <BotaoPeriodo lado="proximo" onClick={() => setVoltas(voltas - 1)} disabled={voltas === 0} />
          </div>
          {erro ? (
            <div style={centro}>
              Não foi possível carregar o gráfico.
              <button type="button" onClick={() => consultas.forEach((x) => void x.refetch())} style={{ minHeight: 32, fontSize: 13, fontWeight: 800, color: NX.acao }}>Tentar de novo</button>
            </div>
          ) : vazio && !carregando ? (
            <div style={centro}>Sem leituras no período</div>
          ) : aba === 'dia' ? (
            <div style={{ height: ALTURA, display: 'flex', flexDirection: 'column' }} role="img" aria-label={`Potência em kW, ${rotulo}. Energia do dia: ${energiaDia}`}>
              <LineChart key={ult} data={linha} xDomain={[inicio, new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + 1)]} aspectRatio="auto" className="min-h-0 flex-1"
                margin={MARGEM} animationDuration={0} status={carregando ? 'loading' : 'ready'} loadingLabel="Carregando…">
                <Grid horizontal numTicksRows={4} />
                <Line dataKey="kw" stroke={POTENCIA} strokeWidth={2} curve={curveMonotoneX} quebrarSemValor fadeEdges={false} animate={false} />
                <XAxis numTicks={5} tickMode="domain" />
                <YAxis numTicks={4} formatValue={rotuloEixo('kW')} />
                <ChartTooltip showDatePill={false} content={({ point }) => {
                  const p = point as PontoPotencia;
                  return <Caixinha titulo={p.date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '')}
                    linhas={[['Potência', p.kw == null ? 'sem leitura' : `${numBr(p.kw)} kW`], ['Energia do dia', energiaDia]]} />;
                }} />
              </LineChart>
            </div>
          ) : (
            <div style={{ height: ALTURA, display: 'flex', flexDirection: 'column' }} role="img"
              aria-label={`Energia por dia, ${rotulo}: ${barras.filter((d) => d.lida != null).map((d) => `${d.titulo} ${kwh(d.lida)}`).join('; ')}`}>
              <BarChart key={`${aba}-${ult}`} data={barras} xDataKey="rotulo" aspectRatio="auto" className="min-h-0 flex-1"
                margin={MARGEM} barGap={aba === 'semana' ? 0.5 : 0.3} animationDuration={0} status={carregando ? 'loading' : 'ready'}>
                <Grid horizontal numTicksRows={4} />
                <Bar dataKey="energia" fill={ENERGIA} lineCap={3} />
                <BarXAxis maxLabels={aba === 'semana' ? 7 : 6} />
                <YAxis numTicks={4} formatValue={rotuloEixo('kWh')} />
                <ChartTooltip showDatePill={false} showDots={false} content={({ point }) => {
                  const d = point as (typeof barras)[number];
                  return <Caixinha titulo={d.titulo} linhas={[['Energia', d.lida == null ? 'sem leitura' : kwh(d.lida)]]} />;
                }} />
              </BarChart>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
