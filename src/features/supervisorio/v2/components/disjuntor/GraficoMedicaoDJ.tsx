import { useMemo, useState, type ReactNode } from 'react';
import { curveMonotoneX } from '@visx/curve';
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
import { diaLocal, kwh, maiuscula, numOuNull, pad2, rotuloEixo, semPonto, useFluxo, ymd, type DiaFluxo } from './fluxo';
import { comSinal, periodoDoGrafico, semPicos, type Aba } from './medicao';

/**
 * Gráfico do DJ só com medição (NEXON-256): Hoje · Semana · Mês com ‹ › em todas.
 *  - Dia: uma curva de potência (kW) com sinal; área azul acima de zero (consumindo), verde abaixo (injetando).
 *  - Semana (7 dias corridos) / Mês: barras de energia por dia; tocar na barra fixa o valor embaixo.
 */

const ALTURA = 240;
const CONSUMIDA = COR_GRAF.potencia;
const INJETADA = COR_GRAF.geracao;
const MARGEM = { top: 12, right: 8, bottom: 26, left: 56 };

export function BotaoPeriodo({ lado, onClick, disabled }: { lado: 'anterior' | 'proximo'; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={lado === 'anterior' ? 'Período anterior' : 'Próximo período'}
      style={{ width: 44, height: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : 1 }}>
      <IcoChevron size={18} style={{ transform: `rotate(${lado === 'anterior' ? 90 : -90}deg)` }} />
    </button>
  );
}

function Legenda({ cor, texto }: { cor: string; texto: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <span aria-hidden style={{ width: 10, height: 10, borderRadius: 2, background: cor }} />{texto}
    </span>
  );
}

export function GraficoMedicaoDJ({ equipamentoId, resumo }: { equipamentoId: string; resumo?: ReactNode }) {
  const [aberto, setAberto] = useState(true);
  const [aba, setAba] = useState<Aba>('dia');
  const [voltas, setVoltas] = useState(0);
  const [selecionado, setSelecionado] = useState<string | null>(null);

  const hoje = ymd(new Date());
  const { inicio, fim, rotulo } = useMemo(() => periodoDoGrafico(aba, voltas, diaLocal(hoje)), [aba, voltas, hoje]);
  const ini = ymd(inicio), ult = ymd(fim);
  const q = useFluxo(equipamentoId, aba, ult, aberto);
  // A API devolve a semana de segunda a domingo: os 7 dias corridos saem de duas semanas.
  const q2 = useFluxo(equipamentoId, 'semana', ini, aberto && aba === 'semana');

  const serieDia = useMemo(() => {
    if (aba !== 'dia' || !q.data?.pontos) return [];
    const pontos = q.data.pontos.flatMap((p) => {
      const date = new Date(p.em);
      const c = numOuNull(p.consumida_kw), i = numOuNull(p.injetada_kw);
      return Number.isNaN(date.getTime()) || (c == null && i == null) ? [] : [{ date, kw: (c ?? 0) - (i ?? 0) }];
    });
    return semPicos(pontos).map((p) => ({ ...p, consumindo: Math.max(p.kw, 0), injetando: Math.min(p.kw, 0) }));
  }, [aba, q.data]);

  const serieDias = useMemo(() => {
    if (aba === 'dia') return [];
    const porDia = new Map<string, DiaFluxo>();
    for (const d of [...(aba === 'semana' ? q2.data?.dias ?? [] : []), ...(q.data?.dias ?? [])]) porDia.set(d.dia.slice(0, 10), d);
    return [...porDia.values()]
      .filter((d) => aba === 'mes' || (d.dia >= ini && d.dia <= ult))
      .sort((a, b) => a.dia.localeCompare(b.dia))
      .map((d) => {
        const dt = diaLocal(d.dia);
        const c = numOuNull(d.consumida_kwh), i = numOuNull(d.injetada_kwh);
        const data = `${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}`;
        const semana = semPonto(dt.toLocaleDateString('pt-BR', { weekday: 'short' }));
        return { dia: d.dia, rotulo: aba === 'semana' ? maiuscula(semana.slice(0, 3)) : data, titulo: `${semana} · ${data}`, consumida: c ?? 0, injetada: i ?? 0, c, i };
      });
  }, [aba, q.data, q2.data, ini, ult]);

  const consultas = aba === 'semana' ? [q, q2] : [q];
  const carregando = consultas.some((x) => x.isLoading);
  const erro = consultas.some((x) => x.isError && !x.data);
  const vazio = aba === 'dia' ? serieDia.length === 0 : !serieDias.some((d) => d.c != null || d.i != null);
  const sel = serieDias.find((d) => d.dia === selecionado) ?? null;
  const ir = (v: number) => { setVoltas(v); setSelecionado(null); };

  // Mesma conta do scaleBand do gráfico (padding interno = externo): a área de toque cai em cima da barra.
  const folga = aba === 'semana' ? 0.5 : 0.3;
  const passo = 100 / (serieDias.length + folga || 1);

  return (
    <Bloco style={{ padding: '16px 20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 32 }}>
        <span style={{ flex: 1, fontSize: 16, fontWeight: 800 }}>Gráfico</span>
        {!aberto && resumo && <span style={{ fontFamily: NX_MONO, fontSize: 13, color: NX.mudo, whiteSpace: 'nowrap' }}>{resumo}</span>}
        {aberto && (
          <NxTabsLinha<Aba> label="Período" value={aba} onChange={(v) => { setAba(v); ir(0); }}
            options={[{ v: 'dia', label: 'Hoje' }, { v: 'semana', label: 'Semana' }, { v: 'mes', label: 'Mês' }]} />
        )}
        <button type="button" aria-expanded={aberto} aria-label={aberto ? 'Encolher o gráfico' : 'Expandir o gráfico'} onClick={() => setAberto((v) => !v)}
          style={{ width: 32, height: 32, borderRadius: 8, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
          <IcoChevron size={16} style={{ transition: 'transform .15s', transform: `rotate(${aberto ? 180 : 0}deg)` }} />
        </button>
      </div>
      {aberto && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, marginTop: 4 }}>
            <BotaoPeriodo lado="anterior" onClick={() => ir(voltas + 1)} />
            <span aria-live="polite" style={{ minWidth: 150, textAlign: 'center', fontSize: 14, fontWeight: 700 }}>{rotulo}</span>
            <BotaoPeriodo lado="proximo" onClick={() => ir(voltas - 1)} disabled={voltas === 0} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginTop: 4, fontSize: 12, color: NX.mudo }}>
            <Legenda cor={CONSUMIDA} texto={aba === 'dia' ? '+ consumindo' : 'Consumida'} />
            <Legenda cor={INJETADA} texto={aba === 'dia' ? '− injetando' : 'Injetada'} />
          </div>
          <div style={{ marginTop: 8 }}>
            {erro ? (
              <div style={{ height: ALTURA + MARGEM.bottom, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 13, color: NX.mudo }}>
                Não foi possível carregar o gráfico.
                <button type="button" onClick={() => consultas.forEach((x) => void x.refetch())} style={{ minHeight: 32, fontSize: 13, fontWeight: 800, color: NX.acao }}>Tentar de novo</button>
              </div>
            ) : vazio && !carregando ? (
              <div style={{ height: ALTURA + MARGEM.bottom, display: 'grid', placeItems: 'center', fontSize: 13, color: NX.mudo }}>Sem leituras no período</div>
            ) : aba === 'dia' ? (
              <div style={{ height: ALTURA + MARGEM.bottom, display: 'flex', flexDirection: 'column' }} role="img" aria-label={`Potência em kW, ${rotulo}`}>
                <LineChart key={ult} data={serieDia} xDomain={[inicio, new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + 1)]} aspectRatio="auto" className="min-h-0 flex-1"
                  margin={MARGEM} animationDuration={0} status={carregando ? 'loading' : 'ready'} loadingLabel="Carregando…">
                  <Grid horizontal numTicksRows={3} />
                  <Area dataKey="consumindo" fill={CONSUMIDA} fillOpacity={0.18} showLine={false} showHighlight={false} curve={curveMonotoneX} animate={false} />
                  <Area dataKey="injetando" fill={INJETADA} fillOpacity={0.18} showLine={false} showHighlight={false} curve={curveMonotoneX} animate={false} />
                  <Line dataKey="kw" stroke={CONSUMIDA} strokeWidth={1.8} curve={curveMonotoneX} fadeEdges={false} animate={false} />
                  <XAxis numTicks={5} tickMode="domain" />
                  <YAxis numTicks={3} formatValue={rotuloEixo('kW')} />
                  <ChartTooltip showDatePill showDots={false} content={({ point }) => {
                    const p = point as (typeof serieDia)[number];
                    return (
                      <div className="px-3.5 py-2.5 text-[13px] text-chart-tooltip-foreground">
                        <div className="text-chart-tooltip-muted">{p.date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</div>
                        <div className="font-semibold" style={{ fontFamily: NX_MONO }}>{comSinal(p.kw, 1)} kW</div>
                      </div>
                    );
                  }} />
                </LineChart>
              </div>
            ) : (
              <>
                <div style={{ position: 'relative', height: ALTURA + MARGEM.bottom, display: 'flex', flexDirection: 'column' }}>
                  <BarChart key={`${aba}-${ult}`} data={serieDias} xDataKey="rotulo" aspectRatio="auto" className="min-h-0 flex-1"
                    margin={MARGEM} barGap={folga} animationDuration={0} status={carregando ? 'loading' : 'ready'}>
                    <Grid horizontal numTicksRows={2} />
                    <Bar dataKey="consumida" fill={CONSUMIDA} lineCap={2} groupGap={2} />
                    <Bar dataKey="injetada" fill={INJETADA} lineCap={2} groupGap={2} />
                    <BarXAxis maxLabels={aba === 'semana' ? 7 : 6} />
                    <YAxis numTicks={2} formatValue={rotuloEixo('kWh')} />
                  </BarChart>
                  {!carregando && (
                    <div role="group" aria-label="Energia por dia" style={{ position: 'absolute', top: MARGEM.top, bottom: MARGEM.bottom, left: MARGEM.left, right: MARGEM.right }}>
                      {serieDias.map((d, i) => (
                        <button key={d.dia} type="button" aria-pressed={sel?.dia === d.dia}
                          aria-label={`${d.titulo}, consumida ${kwh(d.c)}, injetada ${kwh(d.i)}`}
                          onClick={() => setSelecionado((s) => (s === d.dia ? null : d.dia))}
                          style={{
                            position: 'absolute', top: 0, bottom: 0, left: `${passo * (folga / 2 + i)}%`, width: `${passo}%`, borderRadius: 6,
                            ...(sel?.dia === d.dia ? { background: 'color-mix(in srgb, var(--nx-texto) 10%, transparent)' } : {}),
                          }} />
                      ))}
                    </div>
                  )}
                </div>
                <p aria-live="polite" style={{ margin: '8px 0 0', minHeight: 20, fontSize: 13, textAlign: 'center', color: sel ? NX.texto : NX.mudo }}>
                  {sel ? <><b>{sel.titulo}</b> · Consumida {kwh(sel.c)} · Injetada {kwh(sel.i)}</> : 'Toque em uma barra para ver o valor do dia'}
                </p>
              </>
            )}
          </div>
        </>
      )}
    </Bloco>
  );
}
