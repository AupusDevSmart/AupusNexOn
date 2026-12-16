import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useQuery } from '@tanstack/react-query';
import { curveMonotoneX } from '@visx/curve';
import { api } from '@/config/api';
import { LineChart } from '@/components/charts/line-chart';
import { Line } from '@/components/charts/line';
import { Grid } from '@/components/charts/grid';
import { XAxis } from '@/components/charts/x-axis';
import { YAxis } from '@/components/charts/y-axis';
import { ChartTooltip } from '@/components/charts/tooltip';
import { niceYDomain } from '@/components/charts/y-domain-utils';
import { weekdayDateFmt } from '@/components/charts/chart-formatters';
import { corSerie } from '@/components/graficos/cores';
import { TooltipDestaque } from '@/components/graficos/tooltip-destaque';
import { GraficoSkeleton } from '@/components/graficos/grafico-skeleton';
import { LegendaSeries } from './Legenda';
import type { ElementoScs } from '@/features/supervisorio/sinoptico/hooks/useElementosScs';
import { leituraPlanaInversor } from '@/features/supervisorio/sinoptico/hooks/useFontesGrandezasExtras';

/**
 * Gráficos do dia de cada equipamento SCS marcado na engrenagem: tudo o que a leitura dele tiver
 * (tensão e corrente por fase, potência ativa/reativa, FP, frequência). Fonte: a curva bruta do
 * dia do equipamento que publica a leitura (GET /equipamentos-dados/:fonte/grafico-dia).
 */
interface Serie { chave: string; rotulo: string; campos: string[]; fator?: number }
interface Grupo { titulo: string; unidade: string; casas: number; series: Serie[] }

const GRUPOS: Grupo[] = [
  { titulo: 'Tensão', unidade: 'V', casas: 0, series: [
    { chave: 'Va', rotulo: 'Fase A', campos: ['Va', 'va'] }, { chave: 'Vb', rotulo: 'Fase B', campos: ['Vb', 'vb'] }, { chave: 'Vc', rotulo: 'Fase C', campos: ['Vc', 'vc'] },
    // Inversor: tensão entre fases (só entra quando não há fase-neutro).
    { chave: 'Vab', rotulo: 'A-B', campos: ['Vab'] }, { chave: 'Vbc', rotulo: 'B-C', campos: ['Vbc'] }, { chave: 'Vca', rotulo: 'C-A', campos: ['Vca'] },
  ] },
  { titulo: 'Corrente', unidade: 'A', casas: 1, series: [
    { chave: 'Ia', rotulo: 'Fase A', campos: ['Ia', 'ia'] }, { chave: 'Ib', rotulo: 'Fase B', campos: ['Ib', 'ib'] }, { chave: 'Ic', rotulo: 'Fase C', campos: ['Ic', 'ic'] },
  ] },
  { titulo: 'Potência', unidade: 'kW · kvar', casas: 1, series: [
    { chave: 'P', rotulo: 'Ativa (kW)', campos: ['Pt', 'pa_total'], fator: 1 / 1000 },
    { chave: 'Q', rotulo: 'Reativa (kvar)', campos: ['Qt', 'pr_total'], fator: 1 / 1000 },
  ] },
  { titulo: 'Fator de potência', unidade: '', casas: 2, series: [{ chave: 'FP', rotulo: 'FP', campos: ['FPt'] }] },
  { titulo: 'Frequência', unidade: 'Hz', casas: 2, series: [{ chave: 'F', rotulo: 'Frequência', campos: ['Freq', 'freq'] }] },
];

const MARGEM = { top: 10, right: 16, bottom: 24, left: 64 };
const fmt = (v: number, casas: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

function valor(d: Record<string, unknown>, campos: string[]): number | null {
  for (const c of campos) {
    const v = d[c];
    if (v == null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

type Linha = Record<string, unknown> & { date: Date };

function useCurvaDia(fonteId: string | undefined, data?: string) {
  return useQuery({
    queryKey: ['scs-curva-dia', fonteId, data ?? 'hoje'],
    enabled: !!fonteId,
    refetchInterval: data ? false : 60_000,
    queryFn: async (): Promise<Array<{ dados: Record<string, unknown>; hora: string }>> => {
      const r = await api.get(`/equipamentos-dados/${fonteId!.trim()}/grafico-dia`, { params: data ? { data } : {} });
      const corpo = r?.data?.data?.dados ? r.data.data : r?.data;
      return Array.isArray(corpo?.dados) ? corpo.dados : [];
    },
  });
}

function GraficoGrupo({ grupo: g0, linhas: l0, chaves }: { grupo: Grupo; linhas: Linha[]; chaves: Serie[] }) {
  const cores = chaves.map((_, i) => corSerie(i));
  // Média tensão (relé): em kV.
  const { grupo, linhas } = useMemo(() => {
    const kv = g0.unidade === 'V' && l0.some((l) => chaves.some((s) => typeof l[s.chave] === 'number' && (l[s.chave] as number) >= 1000));
    if (!kv) return { grupo: g0, linhas: l0 };
    return {
      grupo: { ...g0, unidade: 'kV', casas: 2 },
      linhas: l0.map((l) => {
        const n: Linha = { ...l };
        for (const s of chaves) if (typeof n[s.chave] === 'number') n[s.chave] = (n[s.chave] as number) / 1000;
        return n;
      }),
    };
  }, [g0, l0, chaves]);
  // Eixo sempre a partir do 0 (pedido do usuário); só o rótulo do piso some.
  const incluiZero = true;
  // Piso do eixo Y (mesma conta do gráfico): o rótulo dele some para não cair em cima da 1ª hora.
  const piso = useMemo(() => {
    const vs = linhas.flatMap((l) => chaves.map((s) => l[s.chave])).filter((v): v is number => typeof v === 'number');
    if (!vs.length) return null;
    const mn = Math.min(...vs), mx = Math.max(...vs);
    if (mn >= 0 && incluiZero) return 0;
    const pad = (mx - mn) * 0.05 || 1;
    return niceYDomain([mn - pad, mx + pad])[0];
  }, [linhas, chaves, incluiZero]);
  const rotuloY = (v: number) =>
    piso != null && Math.abs(v - piso) < 1e-9 ? '' : `${fmt(v, grupo.casas)}${grupo.unidade && !grupo.unidade.includes('·') ? ` ${grupo.unidade}` : ''}`;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1">
      <div className="h-[220px] min-h-[220px] flex-1">
        <LineChart data={linhas} aspectRatio="auto" className="h-full" margin={MARGEM} animationDuration={0} yIncluiZero={incluiZero}>
          <Grid horizontal numTicksRows={4} />
          {chaves.map((s, i) => (
            <Line key={s.chave} dataKey={s.chave} stroke={cores[i]} strokeWidth={1.75} curve={curveMonotoneX} fadeEdges={false} animate={false} />
          ))}
          <XAxis numTicks={6} tickMode="domain" />
          <YAxis numTicks={4} formatValue={rotuloY} />
          <ChartTooltip
            showDots
            content={({ point }) => {
              const p = point as Linha;
              return (
                <TooltipDestaque
                  titulo={weekdayDateFmt.format(p.date)}
                  linhas={chaves.map((s, i) => ({ label: s.rotulo, value: typeof p[s.chave] === 'number' ? `${fmt(p[s.chave] as number, grupo.casas)}${grupo.unidade && !grupo.unidade.includes('·') ? ` ${grupo.unidade}` : ''}` : '—', cor: cores[i] }))}
                />
              );
            }}
          />
        </LineChart>
      </div>
      {chaves.length > 1 && <LegendaSeries itens={chaves.map((s, i) => ({ rotulo: s.rotulo, cor: cores[i] }))} />}
    </div>
  );
}

type GrupoPronto = { grupo: Grupo; chaves: Serie[]; linhas: Linha[] };

function useGruposDoElemento(elemento: ElementoScs, data?: string) {
  const curva = useCurvaDia(elemento.fonte_id ?? elemento.equipamento_id, data);
  const grupos = useMemo(() => {
    const leituras = (curva.data ?? [])
      // Inversor manda aninhado (voltage/current/power): achata; leitura já plana passa igual.
      .map((r) => ({ date: new Date(r.hora), d: (leituraPlanaInversor(r.dados) ?? {}) as Record<string, unknown> }))
      .filter((x) => !Number.isNaN(x.date.getTime()))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    return GRUPOS.map((g) => {
      let chaves = g.series.filter((s) => leituras.some((x) => valor(x.d, s.campos) != null));
      if (chaves.some((s) => ['Va', 'Vb', 'Vc'].includes(s.chave))) chaves = chaves.filter((s) => !['Vab', 'Vbc', 'Vca'].includes(s.chave));
      if (!chaves.length) return null;
      const linhas: Linha[] = leituras
        .map((x) => {
          const l: Linha = { date: x.date };
          let algum = false;
          for (const s of chaves) {
            const v = valor(x.d, s.campos);
            if (v != null) { l[s.chave] = v * (s.fator ?? 1); algum = true; }
          }
          return algum ? l : null;
        })
        .filter((l): l is Linha => !!l)
        // A série precisa de número em toda linha: completa com o último valor conhecido.
        .map((l, i, arr) => {
          for (const s of chaves) if (typeof l[s.chave] !== 'number') l[s.chave] = (i > 0 ? arr[i - 1][s.chave] : 0) ?? 0;
          return l;
        });
      return linhas.length > 1 ? { grupo: g, chaves, linhas } : null;
    }).filter((x): x is GrupoPronto => !!x);
  }, [curva.data]);
  return { grupos, carregando: curva.isLoading };
}

/**
 * Um gráfico por vez: setas trocam o equipamento marcado, abas trocam a grandeza (só as que a
 * leitura dele tem). A aba escolhida fica ao trocar de equipamento, se ele também tiver.
 */
export function GraficosScs({ elementos, data }: { elementos: ElementoScs[]; data?: string }) {
  const [elIdx, setElIdx] = useState(0);
  const [grupoSel, setGrupoSel] = useState<string>('Tensão');
  const el = elementos.length ? elementos[Math.min(elIdx, elementos.length - 1)] : null;
  if (!el) return null;
  const passo = (d: number) => setElIdx((i) => (Math.min(i, elementos.length - 1) + d + elementos.length) % elementos.length);
  return <GraficoDoElemento key={el.equipamento_id} elemento={el} data={data} total={elementos.length} passo={passo} grupoSel={grupoSel} setGrupoSel={setGrupoSel} />;
}

function GraficoDoElemento({ elemento, data, total, passo, grupoSel, setGrupoSel }: {
  elemento: ElementoScs; data?: string; total: number; passo: (d: number) => void; grupoSel: string; setGrupoSel: (g: string) => void;
}) {
  const { grupos, carregando } = useGruposDoElemento(elemento, data);
  const atual = grupos.find((g) => g.grupo.titulo === grupoSel) ?? grupos[0];
  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2" aria-label={`Gráfico de ${elemento.rotulo}`}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-0.5">
          {total > 1 && (
            <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Equipamento anterior" onClick={() => passo(-1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
          )}
          <span className="text-sm font-semibold">{elemento.rotulo}</span>
          {total > 1 && (
            <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Próximo equipamento" onClick={() => passo(1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          )}
        </div>
        {grupos.length > 1 && (
          <div className="ml-auto flex flex-wrap gap-1" role="tablist" aria-label="Grandeza">
            {grupos.map((g) => {
              const ativo = g === atual;
              return (
                <button
                  key={g.grupo.titulo}
                  type="button"
                  role="tab"
                  aria-selected={ativo}
                  onClick={() => setGrupoSel(g.grupo.titulo)}
                  className={`rounded-sm px-2 py-0.5 text-xs font-medium transition-colors ${ativo ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted'}`}
                >
                  {g.grupo.titulo}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {carregando ? (
        <GraficoSkeleton className="h-[220px]" />
      ) : !atual ? (
        <p className="py-8 text-center text-xs text-muted-foreground">Sem leituras neste dia.</p>
      ) : (
        <GraficoGrupo grupo={atual.grupo} linhas={atual.linhas} chaves={atual.chaves} />
      )}
    </section>
  );
}
