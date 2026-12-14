import { scaleLinear } from '@visx/scale';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { COR_FASE, numero } from './formato';
import { decimarMinMax, degrausDigital, limiteRedondo, picoAbsoluto, type Serie } from './sinal';
import type { CanalDigital, FaseCanal } from './tipos';

/**
 * Gráfico da oscilografia (NEXON-219, mockup web-analise). O bklit não tem dois eixos Y, faixas de
 * digitais, cursores nem zoom no mesmo eixo de tempo, então este gráfico é composto aqui com a
 * mesma base do bklit (`@visx/scale` + SVG), cores por variável do tema e números pt-BR (ADR 0001).
 *
 * - Eixo esquerdo «Tensão (kV)», direito «Corrente (A)» (sobreposto) ou uma faixa por canal (separado).
 * - Faixas Pré-falta / Falta / Disjuntor aberto com o nome no topo; tracejados no início da falta,
 *   no TRIP e na abertura.
 * - Digitais embaixo, cada um numa linha com barras onde está ativo.
 * - Clique/arraste põe o cursor ativo (C1 ou C2); a roda do mouse aproxima/afasta em torno do ponteiro.
 * - Tempo em ms relativo ao início da falta (0 = início da falta) quando o relé o marcou.
 * Pontos por série ≤ largura útil (máx. 1000), com mínimo/máximo por pixel para não sumir pico.
 */

export type ModoGrafico = 'sobreposto' | 'separado';

export interface SerieDesenho {
  id: string;
  fase: FaseCanal;
  unidade: string;
  tensao: boolean;
  valores: Serie;
}

export interface Cursores {
  c1: number;
  c2: number;
}

interface Props {
  taxaHz: number;
  amostrasPorCiclo: number;
  /** Duração total do registro (ms). */
  duracaoMs: number;
  series: SerieDesenho[];
  digitais: CanalDigital[];
  modo: ModoGrafico;
  rms: boolean;
  inicioFaltaMs: number | null;
  aberturaMs: number | null;
  tripMs: number | null;
  janela: [number, number];
  /** Zoom pela roda do mouse (o pai limita a janela). */
  onZoom: (centro: number, fator: number) => void;
  cursores: Cursores;
  ativo: 'c1' | 'c2';
  onCursores: (c: Cursores) => void;
}

const ALTURA_DIG_TITULO = 26;
const ALTURA_DIG = 34;
const ALTURA_EIXO = 22;

function useLargura<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [largura, setLargura] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setLargura(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setLargura(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, largura] as const;
}

/** Caminho SVG da série dentro da janela, já reduzido para a largura útil. */
function caminho(valores: Serie, i0: number, i1: number, baldes: number, x: (i: number) => number, y: (v: number) => number): string {
  const pts = decimarMinMax(valores, i0, i1, baldes);
  if (pts.length === 0) return '';
  let d = `M${x(pts[0].i).toFixed(1)},${y(pts[0].v).toFixed(1)}`;
  for (let k = 1; k < pts.length; k++) d += `L${x(pts[k].i).toFixed(1)},${y(pts[k].v).toFixed(1)}`;
  return d;
}

/** Frações do eixo: instantâneo simétrico (±), RMS só positivo. */
const fracoes = (rms: boolean) => (rms ? [1, 0.75, 0.5, 0.25, 0] : [1, 0.5, 0, -0.5, -1]);
const rotuloEixo = (v: number, max: number) => numero(v, max < 10 ? 1 : 0);

/** Cor da linha digital pelo nome: partida âmbar, TRIP vermelho, abrir DJ navy, DJ fechado verde. */
function corDigital(c: CanalDigital): string {
  const t = `${c.id} ${c.nome}`;
  if (/partida|pickup|start/i.test(t)) return 'var(--osc-partida)';
  if (/trip/i.test(t)) return 'var(--osc-trip)';
  if (/abr|open|bobina/i.test(t)) return 'var(--osc-n)';
  if (/fech|clos|52a/i.test(t)) return 'var(--osc-abertura)';
  return 'var(--osc-a)';
}

/** Passo «redondo» do eixo de tempo para caber ~9 rótulos (5 no celular). */
function passoTempo(span: number, max: number) {
  return [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000].find((v) => span / v <= max) ?? 5000;
}

export function GraficoOscilografia(p: Props) {
  const [ref, largura] = useLargura<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const clipId = `osc-clip-${useId().replace(/:/g, '')}`;
  const estreito = largura > 0 && largura < 560;
  const temTensao = p.series.some((s) => s.tensao);
  const temCorrente = p.series.some((s) => !s.tensao);
  const sobreposto = p.modo === 'sobreposto';
  const ml = estreito ? 56 : 88;
  const mr = sobreposto && temCorrente ? (estreito ? 44 : 64) : (estreito ? 8 : 16);
  const plotW = Math.max(40, largura - ml - mr);

  const alturaAnalog = sobreposto ? (estreito ? 240 : 340) : Math.max(estreito ? 240 : 340, p.series.length * 64);
  const temDig = p.digitais.length > 0;
  const topoDig = alturaAnalog + (temDig ? ALTURA_DIG_TITULO : 0);
  const fimPlot = topoDig + p.digitais.length * ALTURA_DIG;
  const altura = fimPlot + ALTURA_EIXO;

  const [t0, t1] = p.janela;
  const x = useMemo(() => scaleLinear<number>({ domain: [t0, t1], range: [ml, ml + plotW] }), [t0, t1, ml, plotW]);
  const msPorAmostra = 1000 / p.taxaHz;
  const xi = (i: number) => x(i * msPorAmostra);
  const i0 = Math.max(0, Math.floor(t0 / msPorAmostra) - 1);
  const i1 = Math.ceil(t1 / msPorAmostra) + 1;
  const baldes = Math.min(1000, Math.max(20, Math.floor(plotW)));
  const ref0 = p.inicioFaltaMs ?? 0;

  // ---------------------------------------------------------------- séries analógicas
  const desenho = useMemo(() => {
    if (largura === 0) return null;
    const fr = fracoes(p.rms);
    if (sobreposto) {
      const maxV = limiteRedondo(Math.max(0, ...p.series.filter((s) => s.tensao).map((s) => picoAbsoluto(s.valores, i0, i1))) * 1.05);
      const maxI = limiteRedondo(Math.max(0, ...p.series.filter((s) => !s.tensao).map((s) => picoAbsoluto(s.valores, i0, i1))) * 1.05);
      // Instantâneo: zero no meio; RMS: zero embaixo (mesma margem do mockup).
      const faixa = [alturaAnalog - 15, 15];
      const yV = scaleLinear<number>({ domain: p.rms ? [0, maxV] : [-maxV, maxV], range: faixa });
      const yI = scaleLinear<number>({ domain: p.rms ? [0, maxI] : [-maxI, maxI], range: faixa });
      const ref = temTensao ? { y: yV, max: maxV } : { y: yI, max: maxI };
      return {
        grade: fr.map((f) => ({ y: ref.y(f * ref.max), zero: f === 0 })),
        esq: temTensao ? fr.map((f) => ({ y: yV(f * maxV), texto: rotuloEixo(f * maxV, maxV), cor: 'var(--osc-rotulo)' })) : [],
        dir: temCorrente ? fr.map((f) => ({ y: yI(f * maxI), texto: rotuloEixo(f * maxI, maxI) })) : [],
        series: p.series.map((s) => ({ s, d: caminho(s.valores, i0, i1, baldes, xi, s.tensao ? yV : yI), tracejado: !s.tensao })),
      };
    }
    const n = Math.max(1, p.series.length);
    const h = alturaAnalog / n;
    return {
      grade: p.series.slice(0, -1).map((_, k) => ({ y: (k + 1) * h, zero: false })),
      esq: p.series.map((s, k) => {
        const m = limiteRedondo(picoAbsoluto(s.valores, i0, i1) * 1.05);
        return { y: k * h + h / 2, texto: `${s.id} ±${numero(m, m < 10 ? 1 : 0)}`, cor: COR_FASE[s.fase] };
      }),
      dir: [],
      series: p.series.map((s, k) => {
        const m = limiteRedondo(picoAbsoluto(s.valores, i0, i1) * 1.05);
        const meio = p.rms ? (k + 1) * h - 6 : k * h + h / 2;
        const amp = p.rms ? h - 16 : h * 0.42;
        const y = (v: number) => meio - (v / m) * amp;
        return { s, d: caminho(s.valores, i0, i1, baldes, xi, y), tracejado: false };
      }),
    };
    // xi depende de x (janela/largura); as demais entradas estão listadas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [largura, p.series, sobreposto, p.rms, i0, i1, baldes, x, alturaAnalog, temTensao, temCorrente]);

  // ---------------------------------------------------------------- digitais (barras onde está em 1)
  const digitais = useMemo(() => {
    if (largura === 0) return [];
    return p.digitais.map((c, k) => {
      const topo = topoDig + k * ALTURA_DIG;
      const degraus = degrausDigital(c.amostras, i0, i1);
      const xFim = Math.min(xi(Math.min(i1, c.amostras.length - 1)), ml + plotW);
      const blocos: { x0: number; x1: number }[] = [];
      degraus.forEach((g, n) => {
        if (!g.v) return;
        const xa = Math.max(ml, xi(g.i));
        const xb = n + 1 < degraus.length ? Math.min(ml + plotW, xi(degraus[n + 1].i)) : xFim;
        if (xb > xa) blocos.push({ x0: xa, x1: xb });
      });
      return { c, topo, blocos, cor: corDigital(c) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [largura, p.digitais, i0, i1, x, topoDig, ml, plotW]);

  // ---------------------------------------------------------------- faixas de fundo
  const fundo = useMemo(() => {
    const lim = (t: number) => Math.min(ml + plotW, Math.max(ml, x(t)));
    const out: { chave: string; x0: number; x1: number; rotulo: string; cor: string }[] = [];
    const fim = p.duracaoMs;
    const ini = p.inicioFaltaMs;
    const ab = p.aberturaMs;
    if (ini != null) {
      out.push({ chave: 'pre', x0: lim(0), x1: lim(ini), rotulo: 'Pré-falta', cor: 'var(--osc-pre)' });
      out.push({ chave: 'falta', x0: lim(ini), x1: lim(ab ?? fim), rotulo: 'Falta', cor: 'var(--osc-falta)' });
    }
    if (ab != null) out.push({ chave: 'aberto', x0: lim(ab), x1: lim(fim), rotulo: 'Disjuntor aberto', cor: 'var(--osc-aberto)' });
    return out.filter((f) => f.x1 - f.x0 > 0.5);
  }, [x, ml, plotW, p.duracaoMs, p.inicioFaltaMs, p.aberturaMs]);

  const marcas = [
    { t: p.inicioFaltaMs, cor: 'var(--osc-partida)', nome: 'Início da falta' },
    { t: p.tripMs, cor: 'var(--osc-trip)', nome: 'TRIP' },
    { t: p.aberturaMs, cor: 'var(--osc-abertura)', nome: 'Disjuntor abriu' },
  ].filter((m): m is { t: number; cor: string; nome: string } => m.t != null && m.t >= t0 && m.t <= t1);

  // Eixo de tempo em ms relativo ao início da falta.
  const ticksX = useMemo(() => {
    const passo = passoTempo(t1 - t0, estreito ? 5 : 9);
    const out: { t: number; r: number }[] = [];
    for (let r = Math.ceil((t0 - ref0) / passo) * passo; r + ref0 <= t1 + 1e-6; r += passo) out.push({ t: r + ref0, r });
    return out;
  }, [t0, t1, ref0, estreito]);

  // ---------------------------------------------------------------- interação
  const arrastando = useRef<'c1' | 'c2' | null>(null);
  const xLocal = (clientX: number) => {
    const r = svgRef.current?.getBoundingClientRect();
    return Math.min(ml + plotW, Math.max(ml, clientX - (r?.left ?? 0)));
  };
  const tempoNoX = (px: number) => {
    const t = x.invert(px);
    // Encaixa na amostra mais próxima.
    return Math.min(p.duracaoMs, Math.max(0, Math.round(t / msPorAmostra) * msPorAmostra));
  };
  const mover = (qual: 'c1' | 'c2', clientX: number) => p.onCursores({ ...p.cursores, [qual]: tempoNoX(xLocal(clientX)) });

  const aoDescer = (e: PointerEvent<SVGElement>) => {
    if (e.button !== 0) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    arrastando.current = p.ativo;
    mover(p.ativo, e.clientX);
  };
  const pegarCursor = (qual: 'c1' | 'c2') => (e: PointerEvent<SVGElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    arrastando.current = qual;
  };
  const aoMover = (e: PointerEvent<SVGElement>) => {
    if (arrastando.current) mover(arrastando.current, e.clientX);
  };
  const soltar = () => { arrastando.current = null; };

  // Roda do mouse: listener nativo (não passivo) para não rolar a página enquanto aproxima.
  const zoomRef = useRef({ x, ml, plotW, onZoom: p.onZoom });
  useEffect(() => { zoomRef.current = { x, ml, plotW, onZoom: p.onZoom }; });
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;
    const roda = (e: WheelEvent) => {
      const z = zoomRef.current;
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left;
      if (px < z.ml || px > z.ml + z.plotW) return;
      e.preventDefault();
      z.onZoom(z.x.invert(px), e.deltaY > 0 ? 1.25 : 0.8);
    };
    el.addEventListener('wheel', roda, { passive: false });
    return () => el.removeEventListener('wheel', roda);
  }, [largura]);

  const tecladoCursor = (qual: 'c1' | 'c2') => (e: KeyboardEvent<SVGGElement>) => {
    const atual = p.cursores[qual];
    const passo = (e.shiftKey ? p.amostrasPorCiclo : 1) * msPorAmostra;
    let novo = atual;
    if (e.key === 'ArrowLeft') novo = Math.max(0, atual - passo);
    else if (e.key === 'ArrowRight') novo = Math.min(p.duracaoMs, atual + passo);
    else return;
    e.preventDefault();
    p.onCursores({ ...p.cursores, [qual]: novo });
  };

  const corCursor = { c1: 'var(--osc-c1)', c2: 'var(--osc-c2)' } as const;
  const mono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

  return (
    <div ref={ref} className="w-full select-none">
      {largura > 0 && desenho && (
        <svg
          ref={svgRef}
          width={largura}
          height={altura}
          role="img"
          aria-label={`Formas de onda de ${numero(t0 - ref0, 0)} a ${numero(t1 - ref0, 0)} ms. Clique ou arraste para mover o cursor ativo; use a roda do mouse para aproximar.`}
          style={{ display: 'block', fontFamily: 'inherit' }}
          onPointerMove={aoMover}
          onPointerUp={soltar}
          onPointerCancel={soltar}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={ml} y={0} width={plotW} height={altura} />
            </clipPath>
          </defs>

          {/* Fundo do traçado, faixas pré-falta / falta / disjuntor aberto e bordas laterais */}
          <rect x={ml} y={0} width={plotW} height={alturaAnalog} fill="var(--muted)" opacity={0.45} />
          {fundo.map((f) => (
            <rect key={f.chave} x={f.x0} y={0} width={f.x1 - f.x0} height={alturaAnalog} fill={f.cor} />
          ))}
          {ticksX.map(({ t }) => (
            <line key={`gx${t}`} x1={x(t)} x2={x(t)} y1={0} y2={alturaAnalog} stroke="var(--osc-grade)" strokeWidth={1} />
          ))}
          {desenho.grade.map((g, k) => (
            <line key={`gy${k}`} x1={ml} x2={ml + plotW} y1={g.y} y2={g.y} stroke="var(--osc-grade)" strokeWidth={g.zero ? 1.4 : 1} />
          ))}
          <line x1={ml} x2={ml} y1={0} y2={alturaAnalog} stroke="var(--chart-foreground-muted)" />
          <line x1={ml + plotW} x2={ml + plotW} y1={0} y2={alturaAnalog} stroke="var(--chart-foreground-muted)" />

          {/* Nome das faixas no topo, centralizado */}
          {fundo.map((f) => (f.x1 - f.x0 > 70 ? (
            <text key={`r${f.chave}`} x={(f.x0 + f.x1) / 2} y={16} textAnchor="middle" fontSize={11} fontWeight={800} fill="var(--osc-rotulo)">{f.rotulo}</text>
          ) : null))}

          {/* Eixos: esquerdo (tensão ou canal), direito (corrente) */}
          {desenho.esq.map((t, k) => (
            <text key={`ye${k}`} x={ml - 6} y={t.y} dy="0.32em" textAnchor="end" fontSize={11} fill={t.cor} style={{ fontFamily: mono }}>{t.texto}</text>
          ))}
          {desenho.dir.map((t, k) => (
            <text key={`yd${k}`} x={ml + plotW + 6} y={t.y} dy="0.32em" fontSize={11} fill="var(--osc-rotulo)" style={{ fontFamily: mono }}>{t.texto}</text>
          ))}
          {sobreposto && temTensao && !estreito && (
            <text transform={`translate(14 ${alturaAnalog / 2}) rotate(-90)`} textAnchor="middle" fontSize={12} fontWeight={700} fill="var(--osc-rotulo)">Tensão (kV)</text>
          )}
          {sobreposto && temCorrente && !estreito && (
            <text transform={`translate(${largura - 12} ${alturaAnalog / 2}) rotate(90)`} textAnchor="middle" fontSize={12} fontWeight={700} fill="var(--osc-rotulo)">Corrente (A)</text>
          )}

          {/* Séries */}
          <g clipPath={`url(#${clipId})`}>
            {desenho.series.map(({ s, d, tracejado }) => (
              <path
                key={s.id}
                d={d}
                fill="none"
                stroke={COR_FASE[s.fase]}
                strokeWidth={1.5}
                strokeDasharray={tracejado ? '6 4' : undefined}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>

          {/* Digitais: título, nome à esquerda e barras onde o sinal está em 1 */}
          {temDig && (
            <text x={estreito ? 4 : 0} y={alturaAnalog + ALTURA_DIG_TITULO - 6} fontSize={14} fontWeight={800} fill="var(--foreground)">Digitais</text>
          )}
          {digitais.map(({ c, topo, blocos, cor }) => (
            <g key={`dg${c.id}`}>
              <line x1={ml} x2={ml + plotW} y1={topo + ALTURA_DIG - 0.5} y2={topo + ALTURA_DIG - 0.5} stroke="var(--osc-grade)" />
              <text x={estreito ? 4 : 0} y={topo + ALTURA_DIG / 2} dy="0.32em" fontSize={12} fill="var(--osc-rotulo)">
                {estreito && c.nome.length > 7 ? `${c.nome.slice(0, 6)}…` : c.nome.length > 13 ? `${c.nome.slice(0, 12)}…` : c.nome}
                <title>{c.nome}</title>
              </text>
              <g clipPath={`url(#${clipId})`}>
                {blocos.map((b, n) => (
                  <rect key={n} x={b.x0} y={topo + 12} width={Math.max(1, b.x1 - b.x0)} height={9} rx={2} fill={cor} />
                ))}
              </g>
            </g>
          ))}

          {/* Marcas: início da falta, TRIP e abertura (tracejadas) */}
          {marcas.map((m) => (
            <line key={m.nome} x1={x(m.t)} x2={x(m.t)} y1={0} y2={fimPlot} stroke={m.cor} strokeDasharray="4 3" pointerEvents="none">
              <title>{m.nome}</title>
            </line>
          ))}

          {/* Eixo de tempo (ms, 0 = início da falta) */}
          <line x1={ml} x2={ml + plotW} y1={fimPlot + 0.5} y2={fimPlot + 0.5} stroke="var(--chart-foreground-muted)" />
          {ticksX.map(({ t, r }) => (
            <g key={`tx${t}`}>
              <line x1={x(t)} x2={x(t)} y1={fimPlot} y2={fimPlot + 5} stroke="var(--chart-foreground-muted)" />
              <text x={x(t)} y={fimPlot + 17} textAnchor="middle" fontSize={11} fill="var(--osc-rotulo)" style={{ fontFamily: mono }}>{numero(r, 0)}</text>
            </g>
          ))}

          {/* Área de interação: clique/arraste move o cursor ativo */}
          <rect
            x={ml}
            y={0}
            width={plotW}
            height={fimPlot}
            fill="transparent"
            style={{ cursor: 'crosshair', touchAction: 'pan-y' }}
            onPointerDown={aoDescer}
          />

          {/* Cursores C1 / C2 */}
          {(['c1', 'c2'] as const).map((qual) => {
            const t = p.cursores[qual];
            if (t < t0 || t > t1) return null;
            const cx = x(t);
            const rotulo = qual === 'c1' ? 'C1' : 'C2';
            return (
              <g
                key={qual}
                tabIndex={0}
                role="slider"
                aria-label={`Cursor ${rotulo}`}
                aria-valuemin={0}
                aria-valuemax={p.duracaoMs}
                aria-valuenow={Math.round(t * 10) / 10}
                aria-valuetext={`${numero(t - ref0, 1)} ms`}
                onKeyDown={tecladoCursor(qual)}
                style={{ cursor: 'ew-resize', outline: 'none' }}
                className="[&:focus-visible>rect.alca]:[stroke-width:2]"
              >
                <line x1={cx} x2={cx} y1={0} y2={fimPlot} stroke={corCursor[qual]} strokeWidth={2} />
                <line x1={cx} x2={cx} y1={0} y2={fimPlot} stroke="transparent" strokeWidth={16} onPointerDown={pegarCursor(qual)} style={{ touchAction: 'none' }} />
                <rect className="alca" x={cx + 1} y={24} width={24} height={16} rx={4} fill={corCursor[qual]} stroke="var(--card)" strokeWidth={0} onPointerDown={pegarCursor(qual)} style={{ touchAction: 'none' }} />
                <text x={cx + 13} y={32} dy="0.32em" textAnchor="middle" fontSize={11} fontWeight={800} fill="var(--card)" pointerEvents="none">{rotulo}</text>
              </g>
            );
          })}
        </svg>
      )}
      {largura === 0 && <div style={{ height: 340 }} />}
    </div>
  );
}
