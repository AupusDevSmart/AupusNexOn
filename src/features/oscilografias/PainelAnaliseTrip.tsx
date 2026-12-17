import { Loader2, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { numero } from './formato';
import { COR_EVENTO } from './analiseTrip';
import type { AnaliseTrip, AvisoAnalise, DadosOscilografia, SaltoVetorial } from './tipos';

/**
 * Painéis da análise do trip (NEXON-230): linha do tempo, salto vetorial (78) e qualidade do dado.
 * A API calcula (`dados.analise`); aqui só desenha e converte para o zero escolhido.
 */

const relativo = (v: number) => (Math.abs(v) < 0.05 ? '0 ms' : `${v > 0 ? '+' : '−'}${numero(Math.abs(v), 1)} ms`);
const graus = (v: number) => `${v < 0 ? '−' : v > 0 ? '+' : ''}${numero(Math.abs(v), 1)}°`;

/** "15:20:13.972" (hora local do 1º ponto + ms). */
function horaMs(inicio: string, ms: number): string {
  const d = new Date(new Date(inicio).getTime() + ms);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n: number, k = 2) => String(n).padStart(k, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

// ------------------------------------------------------------------- linha do tempo

export function LinhaDoTempo({ dados, analise, ref0 }: { dados: DadosOscilografia; analise: AnaliseTrip; ref0: number }) {
  const { tempos } = analise;
  const medidas: Array<{ rotulo: string; valor: number | null; alerta?: boolean; dica?: string }> = [
    { rotulo: 'Distúrbio → TRIP', valor: tempos.disturbio_trip_ms, dica: 'Tempo de atuação da proteção' },
    { rotulo: 'TRIP → abertura real', valor: tempos.trip_abertura_ms, alerta: tempos.disjuntor_lento, dica: 'Tempo do disjuntor (corrente zerou). Esperado até 100 ms' },
    { rotulo: 'Abertura real → 52', valor: tempos.abertura_52_ms, dica: 'Atraso do contato auxiliar' },
  ];
  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-border bg-card px-4 py-4 sm:px-[22px] sm:py-[18px]" aria-label="Linha do tempo">
      <h2 className="m-0 text-[17px] font-extrabold">Linha do tempo</h2>
      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-3">
        {medidas.map((m) => (
          <div key={m.rotulo} className="min-w-0" title={m.dica}>
            <dt className="text-xs font-semibold text-muted-foreground">{m.rotulo}</dt>
            <dd className={cn('m-0 font-mono text-[15px] font-bold tabular-nums', m.alerta && 'text-[var(--osc-trip)]')}>
              {m.valor == null ? '—' : `${numero(m.valor, 1)} ms`}
              {m.alerta && <span className="ml-1.5 font-sans text-xs font-bold">lento</span>}
            </dd>
          </div>
        ))}
      </dl>
      <ol className="m-0 mt-3 list-none p-0">
        {analise.eventos.map((e) => (
          <li key={e.chave} className="flex min-h-9 items-center gap-2.5 border-t border-border/60 py-1.5 text-[13px]">
            <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COR_EVENTO[e.tipo] }} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={cn('truncate', (e.tipo === 'trip' || e.tipo === 'abertura_real') && 'font-bold')}>{e.rotulo}</span>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground sm:hidden">{horaMs(dados.inicio, e.ms)}</span>
            </span>
            <span className="w-[88px] shrink-0 text-right font-mono tabular-nums">{relativo(e.ms - ref0)}</span>
            <span className="hidden w-[96px] shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground sm:inline">{horaMs(dados.inicio, e.ms)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ------------------------------------------------------------------- salto vetorial (78)

export function CartaoSalto({ salto }: { salto: SaltoVetorial }) {
  const f = salto.freq_pos;
  const maxF = f.length ? f.slice(0, 6).reduce((m, x) => (x.hz > m.hz ? x : m), f[0]) : null;
  const ultima = f.length ? f[f.length - 1] : null;
  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-border bg-card px-4 py-4 sm:px-[22px] sm:py-[18px]" aria-label="Salto vetorial">
      <h2 className="m-0 text-[17px] font-extrabold">Salto vetorial</h2>
      <p className="m-0 mt-1 text-xs text-muted-foreground">
        {salto.graus < 0 ? 'Atraso' : 'Avanço'} de fase entre o ciclo antes e o 1º ciclo depois do distúrbio.
      </p>
      <dl className="mt-3 grid grid-cols-3 gap-2">
        {salto.fases.map((p) => (
          <div key={p.canal} className="min-w-0">
            <dt className="text-xs font-semibold text-muted-foreground">Fase {p.fase}</dt>
            <dd className="m-0 font-mono text-[17px] font-bold tabular-nums">{graus(p.graus)}</dd>
          </div>
        ))}
      </dl>
      <dl className="m-0 mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
        <dt className="text-muted-foreground">Ciclo alterado</dt>
        <dd className="m-0 font-mono tabular-nums">
          {salto.ciclo_ms == null ? '—' : `${numero(salto.ciclo_ms, 2)} ms`}
          <span className="text-muted-foreground"> · nominal {numero(salto.ciclo_nominal_ms, 2)} ms{salto.delta_ms != null ? ` · Δt ${salto.delta_ms > 0 ? '+' : '−'}${numero(Math.abs(salto.delta_ms), 2)} ms` : ''}</span>
        </dd>
        <dt className="text-muted-foreground">Ajuste 78</dt>
        <dd className="m-0 font-mono tabular-nums">{salto.ajuste_graus == null ? <span className="font-sans text-muted-foreground">não cadastrado</span> : `${numero(salto.ajuste_graus, 1)}°`}</dd>
        <dt className="text-muted-foreground">Frequência depois</dt>
        <dd className="m-0 font-mono tabular-nums">{maxF && ultima ? `${numero(maxF.hz, 1)} Hz → ${numero(ultima.hz, 1)} Hz` : '—'}</dd>
      </dl>
      {f.length > 2 && <FrequenciaCiclos freq={f} />}
    </section>
  );
}

/** Mini-gráfico da frequência ciclo a ciclo depois do salto (parte do visualizador, ADR 0013). */
function FrequenciaCiclos({ freq }: { freq: SaltoVetorial['freq_pos'] }) {
  const L = 300;
  const A = 72;
  const ml = 34;
  const mb = 14;
  const hz = freq.map((f) => f.hz);
  const lo = Math.min(59.9, Math.floor(Math.min(...hz) * 10) / 10);
  const hi = Math.max(60.1, Math.ceil(Math.max(...hz) * 10) / 10);
  const x = (k: number) => ml + (k / Math.max(1, freq.length - 1)) * (L - ml - 4);
  const y = (v: number) => 4 + (1 - (v - lo) / (hi - lo)) * (A - mb - 8);
  const d = freq.map((f, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)},${y(f.hz).toFixed(1)}`).join('');
  return (
    <svg viewBox={`0 0 ${L} ${A}`} className="mt-3 h-auto w-full" role="img" aria-label={`Frequência ciclo a ciclo: ${freq.map((f) => numero(f.hz, 2)).join('; ')} Hz`}>
      <line x1={ml} x2={L - 4} y1={y(60)} y2={y(60)} stroke="var(--osc-grade)" strokeDasharray="3 3" />
      <text x={ml - 4} y={y(hi)} dy="0.32em" textAnchor="end" fontSize={9} fill="var(--osc-rotulo)">{numero(hi, 1)}</text>
      <text x={ml - 4} y={y(60)} dy="0.32em" textAnchor="end" fontSize={9} fill="var(--osc-rotulo)">60</text>
      <text x={ml - 4} y={y(lo)} dy="0.32em" textAnchor="end" fontSize={9} fill="var(--osc-rotulo)">{numero(lo, 1)}</text>
      <path d={d} fill="none" stroke="var(--osc-a)" strokeWidth={1.5} strokeLinejoin="round" />
      {freq.map((f, k) => <circle key={k} cx={x(k)} cy={y(f.hz)} r={1.8} fill="var(--osc-a)" />)}
      <text x={ml} y={A - 2} fontSize={9} fill="var(--osc-rotulo)">1º ciclo</text>
      <text x={L - 4} y={A - 2} textAnchor="end" fontSize={9} fill="var(--osc-rotulo)">{freq.length}º ciclo (Hz)</text>
    </svg>
  );
}

// ------------------------------------------------------------------- qualidade do dado

export function AvisosAnalise({ avisos, reescala, podeReescalar, podeMapear, ocupado, onReescalar, onMapear }: {
  avisos: AvisoAnalise[];
  reescala: DadosOscilografia['reescala'];
  podeReescalar: boolean;
  podeMapear: boolean;
  ocupado: boolean;
  onReescalar: (aplicar: boolean) => void;
  onMapear: () => void;
}) {
  const aplicada = reescala?.aplicada ?? null;
  if (!avisos.length && !aplicada) return null;
  return (
    <section role="note" aria-label="Qualidade do dado" className="flex flex-col gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
      {avisos.map((a, k) => (
        <div key={`${a.codigo}${k}`} className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">{a.texto}</span>
          {a.codigo === 'relacao_diferente' && podeReescalar && (
            <Button size="sm" variant="outline" disabled={ocupado} onClick={() => onReescalar(true)} className="h-8 border-amber-600/40 bg-transparent">
              {ocupado && <Loader2 className="animate-spin" aria-hidden />}Reescalar
            </Button>
          )}
          {a.codigo === 'canal_sem_mapa' && podeMapear && k === avisos.findIndex((x) => x.codigo === 'canal_sem_mapa') && (
            <Button size="sm" variant="outline" onClick={onMapear} className="h-8 border-amber-600/40 bg-transparent">
              <SlidersHorizontal aria-hidden />Mapear canais
            </Button>
          )}
        </div>
      ))}
      {aplicada && (
        <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            Reescalada pelo cadastro
            {aplicada.fator_tensao !== 1 ? ` (RTP ${aplicada.rtp_usado} → ${aplicada.rtp_real})` : ''}
            {aplicada.fator_corrente !== 1 ? ` (RTC ${aplicada.rtc_usado} → ${aplicada.rtc_real})` : ''}
            {aplicada.por_nome ? ` por ${aplicada.por_nome}` : ''}. O arquivo do relé continua como foi gravado.
          </span>
          {podeReescalar && (
            <Button size="sm" variant="outline" disabled={ocupado} onClick={() => onReescalar(false)} className="h-8 border-amber-600/40 bg-transparent">
              Desfazer
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
