import { useMemo, useState } from 'react';
import { Activity, BarChart3, CalendarDays, ChevronDown, Gauge, Sun, SunDim } from 'lucide-react';
import { curveMonotoneX } from '@visx/curve';
import { ComposedChart } from '@/components/charts/composed-chart';
import { Area } from '@/components/charts/area-chart';
import { Line } from '@/components/charts/line';
import { BarChart } from '@/components/charts/bar-chart';
import { Bar } from '@/components/charts/bar';
import { BarXAxis } from '@/components/charts/bar-x-axis';
import { BarYAxis } from '@/components/charts/bar-y-axis';
import { Grid } from '@/components/charts/grid';
import { XAxis } from '@/components/charts/x-axis';
import { YAxis } from '@/components/charts/y-axis';
import { ChartTooltip } from '@/components/charts/tooltip';
import { Legend, LegendItem, LegendLabel, LegendMarker } from '@/components/charts/legend';
import { COR } from '@/components/graficos/cores';
import { TooltipDestaque } from '@/components/graficos/tooltip-destaque';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { EstadoVazio, Kpi, KpiFaixa, Painel, type Tom } from '@/core/components/common/padrao';
import { cn } from '@/lib/utils';
import { useRegistrosFv } from '../hooks/use-registros-fv';

// ── formatação ──────────────────────────────────────────────────────────────
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
function partesEnergia(kwh: number): { valor: string; unidade: string } {
  const v = Number.isFinite(kwh) ? kwh : 0;
  const a = Math.abs(v);
  if (a >= 1e6) return { valor: (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 }), unidade: 'GWh' };
  if (a >= 1000) return { valor: (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }), unidade: 'MWh' };
  return { valor: Math.round(v).toLocaleString('pt-BR'), unidade: 'kWh' };
}
function fmtEnergia(kwh: number): string {
  const p = partesEnergia(kwh);
  return `${p.valor} ${p.unidade}`;
}
const ddmm = (iso: string) => (iso?.length >= 10 ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : iso);
const mesLabel = (ym: string) => `${MESES[Number(ym.slice(5, 7)) - 1] ?? '?'}/${ym.slice(2, 4)}`;
/** Dia "YYYY-MM-DD" em Date local (nunca por string ISO, que cai em UTC). */
const dataLocal = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
const pctMeta = (realizado: number, previsto: number) => (previsto > 0 ? Math.round((realizado / previsto) * 100) : null);

const COR_REALIZADO = COR.geracao;
const COR_META = COR.neutro;
const COR_CRITICO = 'var(--destructive)';
/** Faixa de eficiência: verde ≥ 95 %, âmbar ≥ 85 %, vermelho abaixo; sem meta = neutro. */
const corPct = (pct: number | null): string =>
  pct == null ? COR.neutro : pct >= 95 ? COR.geracao : pct >= 85 ? COR.consumo : COR_CRITICO;

const yTickK = (v: number) =>
  Math.abs(v) >= 1e6 ? `${Math.round(v / 1e6)}G` : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`;

interface PontoDiario extends Record<string, unknown> {
  data: string;
  label: string;
  date: Date;
  realizado: number;
  previsto: number;
}
interface PontoMensal extends Record<string, unknown> {
  ym: string;
  label: string;
  realizado: number;
  previsto: number;
}
/** Linha do ranking: o % vai numa só das chaves ok/atencao/critico (barras empilhadas). */
interface LinhaRanking extends Record<string, unknown> {
  id: string;
  categoria: string;
  nome: string;
  realizado: number;
  pct: number | null;
  ok: number;
  atencao: number;
  critico: number;
}

const LEGENDA_REAL_META = [
  { label: 'Realizado', value: 0, color: COR_REALIZADO },
  { label: 'Meta', value: 0, color: COR_META },
];
const LEGENDA_FAIXAS = [
  { label: '≥ 95%', value: 0, color: COR.geracao },
  { label: '85–94%', value: 0, color: COR.consumo },
  { label: '< 85%', value: 0, color: COR_CRITICO },
];

function LegendaSeries({ itens }: { itens: Array<{ label: string; value: number; color: string }> }) {
  return (
    <Legend items={itens} className="flex-row flex-wrap gap-x-3 gap-y-1">
      <LegendItem>
        <LegendMarker className="h-2 w-2" />
        <LegendLabel className="text-xs font-medium" />
      </LegendItem>
    </Legend>
  );
}

function TooltipRealizadoMeta({ titulo, realizado, previsto }: { titulo: string; realizado: number; previsto: number }) {
  const pct = pctMeta(realizado, previsto);
  const e = partesEnergia(realizado);
  return (
    <TooltipDestaque
      titulo={titulo}
      valor={e.valor}
      unidade={e.unidade}
      rotulo="Realizado"
      linhas={[
        { label: 'Meta', value: fmtEnergia(previsto), cor: COR_META },
        ...(pct != null ? [{ label: 'Da meta', value: `${pct}%`, cor: corPct(pct) }] : []),
      ]}
    />
  );
}

function SemDados() {
  return <EstadoVazio icone={BarChart3} titulo="Sem dados no período" descricao="Troque a usina, o ano ou o mês." className="h-full py-0" />;
}

/** Tom do indicador pela faixa de eficiência: só pinta quando pede atenção. */
const tomPct = (pct: number | null): Tom | undefined => (pct == null ? undefined : pct < 85 ? 'perigo' : pct < 95 ? 'aviso' : undefined);

/** Alternância Período / Ontem do ranking. */
function Alternar<T extends string>({ valor, opcoes, onChange }: { valor: T; opcoes: Array<{ v: T; l: string }>; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="group">
      {opcoes.map((o) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={valor === o.v}
          onClick={() => onChange(o.v)}
          className={cn(
            'rounded px-2.5 py-1 text-xs font-medium transition-colors',
            valor === o.v ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.l}
        </button>
      ))}
    </div>
  );
}

const TODOS = '__todos__';

/**
 * Painel de Geração Fotovoltaica do BDO. Filtra por usina/ano/mês e agrega client-side
 * (como o dashboard do BDO): indicadores (KpiFaixa) + tendência diária + disponibilidade +
 * geração mensal + ranking de usinas, cada bloco num Painel (NEXON-168).
 */
export function PainelFv({ onIrParaSync }: { onIrParaSync?: () => void } = {}) {
  const { registros, loading } = useRegistrosFv(12);
  const [selUsinas, setSelUsinas] = useState<Set<string>>(new Set()); // vazio = todas
  const [ano, setAno] = useState<string>('');
  const [mes, setMes] = useState<string>('');
  const [rankModo, setRankModo] = useState<'periodo' | 'ontem'>('periodo'); // ranking por eficiência: período (filtro) | ontem
  const [buscaUsina, setBuscaUsina] = useState('');

  const usinas = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of registros) if (!m.has(r.unidade_id)) m.set(r.unidade_id, r.nome);
    return Array.from(m, ([id, nome]) => ({ id, nome })).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [registros]);
  const anos = useMemo(
    () => Array.from(new Set(registros.map((r) => r.data.slice(0, 4)))).sort().reverse(),
    [registros],
  );

  const filtrados = useMemo(
    () => registros.filter((r) =>
      (!selUsinas.size || selUsinas.has(r.unidade_id)) &&
      (!ano || r.data.slice(0, 4) === ano) &&
      (!mes || r.data.slice(5, 7) === mes),
    ),
    [registros, selUsinas, ano, mes],
  );

  const kpi = useMemo(() => {
    let realizado = 0, previsto = 0;
    const us = new Set<string>(), dias = new Set<string>();
    for (const r of filtrados) {
      realizado += r.kwh_realizado || 0;
      previsto += r.kwh_previsto || 0;
      us.add(r.unidade_id); dias.add(r.data);
    }
    return { realizado, previsto, efic: previsto > 0 ? Math.round((realizado / previsto) * 100) : null, desvio: realizado - previsto, usinas: us.size, dias: dias.size };
  }, [filtrados]);

  const diaria = useMemo<PontoDiario[]>(() => {
    const m = new Map<string, { realizado: number; previsto: number }>();
    for (const r of filtrados) {
      const a = m.get(r.data) ?? { realizado: 0, previsto: 0 };
      a.realizado += r.kwh_realizado || 0; a.previsto += r.kwh_previsto || 0;
      m.set(r.data, a);
    }
    return Array.from(m, ([data, v]) => ({ data, label: ddmm(data), date: dataLocal(data), ...v })).sort((a, b) => a.data.localeCompare(b.data));
  }, [filtrados]);

  const mensal = useMemo<PontoMensal[]>(() => {
    const m = new Map<string, { realizado: number; previsto: number }>();
    for (const r of filtrados) {
      const ym = r.data.slice(0, 7);
      const a = m.get(ym) ?? { realizado: 0, previsto: 0 };
      a.realizado += r.kwh_realizado || 0; a.previsto += r.kwh_previsto || 0;
      m.set(ym, a);
    }
    return Array.from(m, ([ym, v]) => ({ ym, label: mesLabel(ym), ...v })).sort((a, b) => a.ym.localeCompare(b.ym));
  }, [filtrados]);

  const ranking = useMemo(() => {
    const m = new Map<string, { nome: string; realizado: number; previsto: number }>();
    for (const r of filtrados) {
      const a = m.get(r.unidade_id) ?? { nome: r.nome, realizado: 0, previsto: 0 };
      a.realizado += r.kwh_realizado || 0; a.previsto += r.kwh_previsto || 0;
      m.set(r.unidade_id, a);
    }
    return Array.from(m, ([id, v]) => ({ id, ...v, nomeCurto: v.nome.replace(/^UFV\s+/i, ''), pct: v.previsto > 0 ? Math.round((v.realizado / v.previsto) * 100) : null }))
      .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
  }, [filtrados]);

  // Disponibilidade: % de dias com geração > 0 por usina (igual ao BDO).
  const disponibilidade = useMemo(() => {
    const m = new Map<string, { nome: string; active: number; total: number }>();
    for (const r of filtrados) {
      const a = m.get(r.unidade_id) ?? { nome: r.nome, active: 0, total: 0 };
      a.total += 1;
      if ((r.kwh_realizado || 0) > 0) a.active += 1;
      m.set(r.unidade_id, a);
    }
    return Array.from(m, ([id, v]) => ({ id, nome: v.nome, active: v.active, total: v.total, pct: v.total > 0 ? (v.active / v.total) * 100 : 0 }))
      .sort((a, b) => b.pct - a.pct);
  }, [filtrados]);

  // Fator de capacidade do DIA ANTERIOR (dia mais recente com dado) = realizado ÷ previsto por
  // usina. Recalcula sozinho a cada nova geração. Respeita o filtro de usina (ignora ano/mês,
  // pois é sempre o último dia).
  const fcDia = useMemo(() => {
    const base = registros.filter((r) => !selUsinas.size || selUsinas.has(r.unidade_id));
    if (base.length === 0) return { data: null as string | null, itens: [] as Array<{ id: string; nome: string; nomeCurto: string; realizado: number; pct: number | null }> };
    const maxData = base.reduce((mx, r) => (r.data > mx ? r.data : mx), base[0].data);
    const itens = base
      .filter((r) => r.data === maxData)
      .map((r) => ({ id: r.unidade_id, nome: r.nome, nomeCurto: r.nome.replace(/^UFV\s+/i, ''), realizado: r.kwh_realizado || 0, pct: (r.kwh_previsto || 0) > 0 ? Math.round((r.kwh_realizado / r.kwh_previsto) * 100) : null }))
      .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
    return { data: maxData, itens };
  }, [registros, selUsinas]);

  // Indicadores do topo (NEXON-168), calculados dos registros já carregados. Respeitam o
  // filtro de usina; "mês" é o mês mais recente com dado, "último dia" é o de `fcDia`.
  const topo = useMemo(() => {
    const base = registros.filter((r) => !selUsinas.size || selUsinas.has(r.unidade_id));
    const ultimoMes = base.reduce((mx, r) => (r.data.slice(0, 7) > mx ? r.data.slice(0, 7) : mx), '');
    let mesReal = 0, mesPrev = 0;
    for (const r of base) {
      if (r.data.slice(0, 7) !== ultimoMes) continue;
      mesReal += r.kwh_realizado || 0;
      mesPrev += r.kwh_previsto || 0;
    }
    const todas = new Set(base.map((r) => r.unidade_id));
    const geraram = new Set(fcDia.itens.filter((i) => i.realizado > 0).map((i) => i.id));
    let ativos = 0, total = 0;
    for (const d of disponibilidade) { ativos += d.active; total += d.total; }
    return {
      ultimoMes,
      mesReal,
      mesPrev,
      mesPct: pctMeta(mesReal, mesPrev),
      disp: total > 0 ? Math.round((ativos / total) * 100) : null,
      semGeracao: [...todas].filter((id) => !geraram.has(id)).length,
      totalUsinas: todas.size,
    };
  }, [registros, selUsinas, fcDia, disponibilidade]);

  // Ranking por eficiência: 'periodo' usa o filtro; 'ontem' usa o último dia. Mesmo formato.
  const rankData = rankModo === 'ontem' ? fcDia.itens : ranking;

  // O bklit não colore barra a barra: cada linha leva o % numa chave (ok/atencao/critico) e
  // 0 nas outras, empilhadas. Barras horizontais com "% · nome" como categoria, porque o
  // BarChart horizontal não tem eixo numérico nem rótulo de valor.
  const rankLinhas = useMemo<LinhaRanking[]>(() => {
    const vistos = new Set<string>();
    return rankData.map((r) => {
      let categoria = `${r.pct != null ? `${r.pct}%` : 's/ meta'} · ${r.nomeCurto}`;
      while (vistos.has(categoria)) categoria += ' ';
      vistos.add(categoria);
      const pct = r.pct ?? 0;
      return {
        id: r.id,
        categoria,
        nome: r.nome,
        realizado: r.realizado,
        pct: r.pct,
        ok: r.pct != null && r.pct >= 95 ? pct : 0,
        atencao: r.pct != null && r.pct >= 85 && r.pct < 95 ? pct : 0,
        critico: r.pct != null && r.pct < 85 ? pct : 0,
      };
    });
  }, [rankData]);
  const alturaRanking = Math.min(440, Math.max(200, 32 + rankLinhas.length * 24));

  if (loading) {
    return (
      <div aria-busy="true" aria-label="Carregando geração">
        <div className="mb-6 flex flex-col gap-3 lg:flex-row">
          <Skeleton className="h-10 w-full lg:w-64" />
          <Skeleton className="h-10 w-full lg:w-40" />
          <Skeleton className="h-10 w-full lg:w-40" />
        </div>
        <KpiFaixa colunas={5}>
          {['Geração do mês', 'No período', 'Eficiência', 'Disponibilidade', 'Sem geração'].map((r) => <Kpi key={r} rotulo={r} valor={null} carregando />)}
        </KpiFaixa>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {[0, 1, 2, 3].map((i) => <Painel key={i} titulo={<Skeleton className="h-4 w-40" />}><Skeleton className="h-52 w-full" /></Painel>)}
        </div>
      </div>
    );
  }
  if (!registros.length) {
    return (
      <EstadoVazio
        variante="pagina"
        icone={Sun}
        titulo="Nenhuma geração registrada ainda"
        descricao="Cadastre as usinas no controle de sync para puxar a geração das nuvens, ou lance os dias à mão em Ajuste de dados."
        acao={onIrParaSync && <Button onClick={onIrParaSync}>Abrir controle de sync</Button>}
      />
    );
  }

  const toggleUsina = (id: string) =>
    setSelUsinas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const usinasVisiveis = usinas.filter((u) => u.nome.toLowerCase().includes(buscaUsina.toLowerCase()));
  const temFiltro = selUsinas.size > 0 || !!ano || !!mes;
  const limparFiltros = () => { setSelUsinas(new Set()); setAno(''); setMes(''); };
  const mesE = partesEnergia(topo.mesReal);
  const perE = partesEnergia(kpi.realizado);

  return (
    <div>
      {/* Filtros: usinas (multi), ano e mês. Valem para indicadores e gráficos. */}
      <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center">
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className="w-full justify-between font-normal lg:w-64">
              <span className="truncate">
                <span className="text-muted-foreground">Usinas: </span>
                {selUsinas.size === 0 ? 'Todas' : `${selUsinas.size} selecionada${selUsinas.size > 1 ? 's' : ''}`}
              </span>
              <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-60" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-64 p-2">
            <Input value={buscaUsina} onChange={(e) => setBuscaUsina(e.target.value)} placeholder="Buscar usina" aria-label="Buscar usina" className="mb-2 h-9" />
            <div className="max-h-64 space-y-0.5 overflow-y-auto">
              <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
                <Checkbox checked={selUsinas.size === 0} onCheckedChange={() => setSelUsinas(new Set())} />
                <span className="font-medium">Todas</span>
              </label>
              {usinasVisiveis.map((u) => (
                <label key={u.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
                  <Checkbox checked={selUsinas.has(u.id)} onCheckedChange={() => toggleUsina(u.id)} />
                  <span className="truncate">{u.nome}</span>
                </label>
              ))}
              {usinasVisiveis.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">Nenhuma usina com esse nome.</p>}
            </div>
          </PopoverContent>
        </Popover>
        <Select value={ano || TODOS} onValueChange={(v) => setAno(v === TODOS ? '' : v)}>
          <SelectTrigger className="w-full lg:w-40" aria-label="Ano"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos os anos</SelectItem>
            {anos.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={mes || TODOS} onValueChange={(v) => setMes(v === TODOS ? '' : v)}>
          <SelectTrigger className="w-full lg:w-40" aria-label="Mês"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos os meses</SelectItem>
            {MESES.map((m, i) => <SelectItem key={m} value={String(i + 1).padStart(2, '0')}>{m}</SelectItem>)}
          </SelectContent>
        </Select>
        {temFiltro && <Button variant="ghost" onClick={limparFiltros}>Limpar filtros</Button>}
      </div>

      <KpiFaixa colunas={5}>
        <Kpi
          rotulo={topo.ultimoMes ? `Geração em ${mesLabel(topo.ultimoMes)}` : 'Geração do mês'}
          icone={Sun}
          valor={mesE.valor}
          unidade={mesE.unidade}
          detalhe={topo.mesPct != null ? `${topo.mesPct}% da meta de ${fmtEnergia(topo.mesPrev)}` : 'Sem meta cadastrada'}
          tom={tomPct(topo.mesPct)}
        />
        <Kpi
          rotulo="Realizado no período"
          icone={CalendarDays}
          valor={perE.valor}
          unidade={perE.unidade}
          detalhe={`Meta ${fmtEnergia(kpi.previsto)} · ${kpi.dias} dia${kpi.dias === 1 ? '' : 's'}`}
        />
        <Kpi
          rotulo="Eficiência no período"
          icone={Gauge}
          valor={kpi.efic != null ? kpi.efic : null}
          unidade={kpi.efic != null ? '%' : undefined}
          detalhe={`Desvio ${kpi.desvio >= 0 ? '+' : ''}${fmtEnergia(kpi.desvio)}`}
          tom={tomPct(kpi.efic)}
        />
        <Kpi
          rotulo="Disponibilidade"
          icone={Activity}
          valor={topo.disp}
          unidade={topo.disp != null ? '%' : undefined}
          detalhe={`Dias com geração · ${kpi.usinas} usina${kpi.usinas === 1 ? '' : 's'}`}
          tom={topo.disp != null && topo.disp < 90 ? 'aviso' : undefined}
        />
        <Kpi
          rotulo="Sem geração no último dia"
          icone={SunDim}
          valor={topo.semGeracao}
          detalhe={`de ${topo.totalUsinas} usina${topo.totalUsinas === 1 ? '' : 's'}${fcDia.data ? ` · ${ddmm(fcDia.data)}` : ''}`}
          tom={topo.semGeracao > 0 ? 'perigo' : undefined}
          onClick={() => setRankModo('ontem')}
          ativo={rankModo === 'ontem'}
        />
      </KpiFaixa>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Painel titulo="Geração diária" descricao="Realizado × meta" acoes={<LegendaSeries itens={LEGENDA_REAL_META} />}>
          <div style={{ height: 220 }}>
            {diaria.length === 0 ? <SemDados /> : (
              <ComposedChart
                data={diaria}
                aspectRatio="auto"
                className="h-full"
                margin={{ top: 8, right: 12, bottom: 28, left: 48 }}
                animationDuration={600}
              >
                <Grid horizontal numTicksRows={4} />
                <Area
                  dataKey="realizado"
                  fill={COR_REALIZADO}
                  fillOpacity={0.2}
                  gradientToOpacity={0.02}
                  strokeWidth={2}
                  curve={curveMonotoneX}
                />
                <Line
                  dataKey="previsto"
                  stroke={COR_META}
                  strokeWidth={2}
                  dashFromIndex={0}
                  dashArray="5,4"
                  curve={curveMonotoneX}
                  fadeEdges={false}
                  showHighlight={false}
                />
                <XAxis numTicks={6} />
                <YAxis numTicks={4} formatValue={yTickK} />
                <ChartTooltip
                  showDots
                  content={({ point }) => {
                    const p = point as PontoDiario;
                    return <TooltipRealizadoMeta titulo={p.label} realizado={p.realizado} previsto={p.previsto} />;
                  }}
                />
              </ComposedChart>
            )}
          </div>
        </Painel>

        <Painel titulo="Disponibilidade por usina" descricao="Dias com geração no período">
          {disponibilidade.length === 0 ? (
            <div style={{ height: 220 }}><SemDados /></div>
          ) : (
            <ul className="max-h-[220px] space-y-2.5 overflow-y-auto pr-1">
              {disponibilidade.map((a) => (
                <li key={a.id}>
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium">{a.nome}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {Math.round(a.pct)}% <span className="opacity-70">({a.active}/{a.total})</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, a.pct)}%`, background: corPct(a.pct) }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Painel>

        <Painel titulo="Geração mensal" descricao="Realizado × meta" acoes={<LegendaSeries itens={LEGENDA_REAL_META} />}>
          <div style={{ height: 200 }}>
            {mensal.length === 0 ? <SemDados /> : (
              <BarChart
                data={mensal}
                xDataKey="label"
                aspectRatio="auto"
                className="h-full"
                margin={{ top: 8, right: 12, bottom: 28, left: 48 }}
                barGap={0.3}
                animationDuration={600}
              >
                <Grid horizontal numTicksRows={4} />
                <Bar dataKey="realizado" fill={COR_REALIZADO} lineCap={3} />
                <Bar dataKey="previsto" fill={COR_META} lineCap={3} />
                <BarXAxis maxLabels={12} />
                <YAxis numTicks={4} formatValue={yTickK} />
                <ChartTooltip
                  showDatePill={false}
                  showCrosshair={false}
                  showDots={false}
                  content={({ point }) => {
                    const p = point as PontoMensal;
                    return <TooltipRealizadoMeta titulo={p.label} realizado={p.realizado} previsto={p.previsto} />;
                  }}
                />
              </BarChart>
            )}
          </div>
        </Painel>

        <Painel
          titulo="Ranking por eficiência"
          descricao={rankModo === 'ontem' ? `Último dia com dado${fcDia.data ? ` · ${ddmm(fcDia.data)}` : ''}` : 'Período dos filtros'}
          acoes={
            <>
              <LegendaSeries itens={LEGENDA_FAIXAS} />
              <Alternar<'periodo' | 'ontem'>
                valor={rankModo}
                opcoes={[{ v: 'periodo', l: 'Período' }, { v: 'ontem', l: 'Ontem' }]}
                onChange={setRankModo}
              />
            </>
          }
        >
          <div style={{ height: alturaRanking }}>
            {rankLinhas.length === 0 ? <SemDados /> : (
              <BarChart
                data={rankLinhas}
                xDataKey="categoria"
                orientation="horizontal"
                stacked
                aspectRatio="auto"
                className="h-full"
                margin={{ top: 8, right: 16, bottom: 8, left: 132 }}
                barGap={0.3}
                animationDuration={600}
              >
                <Grid horizontal={false} vertical numTicksColumns={5} />
                <Bar dataKey="ok" fill={COR.geracao} lineCap={3} />
                <Bar dataKey="atencao" fill={COR.consumo} lineCap={3} />
                <Bar dataKey="critico" fill={COR_CRITICO} lineCap={3} />
                <BarYAxis />
                <ChartTooltip
                  showDatePill={false}
                  showCrosshair={false}
                  showDots={false}
                  content={({ point }) => {
                    const r = point as LinhaRanking;
                    return (
                      <TooltipDestaque
                        titulo={r.nome}
                        valor={r.pct != null ? String(r.pct) : '—'}
                        unidade={r.pct != null ? '%' : undefined}
                        rotulo={r.pct != null ? 'da meta' : 'sem meta'}
                        linhas={[{ label: 'Geração', value: fmtEnergia(r.realizado) }]}
                      />
                    );
                  }}
                />
              </BarChart>
            )}
          </div>
        </Painel>
      </div>
    </div>
  );
}
