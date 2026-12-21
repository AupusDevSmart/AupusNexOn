import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Info } from 'lucide-react';
import { api } from '@/config/api';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Expandir } from '@/components/ui/expandir';
import { COR } from '@/components/graficos/cores';
import { dataHoraCurta } from '@/features/historico-eventos/historico';
import { useHistoricoEventos } from '@/features/historico-eventos/useHistoricoEventos';
import { unwrap } from './equipUi';
import { NX, IcoChevron, NxTabsLinha } from './nxMock';
import {
  classeEvento, comSinal, dataHoraBr, fpTxt, haQuanto, horaBr, kwhTxt, marcas, mesReferencia, mwhTxt, restam, trechos,
  type ItemSsu, type LinhaPosto, type Maximo, type PeriodoSsu, type Situacao, type SsuAnalise, type SsuAoVivo, type SsuMes,
} from './medidorSsuContas';

/**
 * Medidor da Concessionária lido pela SSU (NEXON-246). Sinal: + rede → instalação (consumo),
 * − instalação → rede (injeção). A API entrega as contas prontas (docs/MEDIDOR-SSU.md da API);
 * aqui só se desenha.
 */

// Tons cheios da barra: escuros o bastante para o "%" branco por dentro.
const CHEIO = { azul: NX.azul, verde: NX.acao, ambar: '#96610F', vermelho: NX.bad } as const;
const AZUL = COR.potencia;
const VERDE = COR.geracao;
const TOM_CLASSE = { Normal: NX.mudo, Alerta: 'var(--med-ambar)', Alarme: 'var(--med-vermelho)' } as const;

const CSS = `
.nx-eq .med{--med-ambar:#96610F;--med-vermelho:#C53030;--med-ambar-bg:rgba(183,121,31,.14);--med-vermelho-bg:rgba(197,48,48,.12)}
.dark .nx-eq .med,.nx-eq.dark .med{--med-ambar:#E9B454;--med-vermelho:#FF8A8A}
.nx-eq .med-g2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:stretch}
@media (max-width:759px){.nx-eq .med-g2{grid-template-columns:minmax(0,1fr)}}
.nx-eq .med svg:focus-visible{outline:2px solid ${NX.acao};outline-offset:2px;border-radius:6px}
`;
const card: CSSProperties = { background: NX.card, border: `1px solid ${NX.borda}`, borderRadius: 14, display: 'flex', flexDirection: 'column', minWidth: 0 };
const titulo: CSSProperties = { fontSize: 15, fontWeight: 800, margin: 0 };
const mudo: CSSProperties = { fontSize: 12, color: NX.mudo };
const tab: CSSProperties = { fontVariantNumeric: 'tabular-nums' };
const linhaTopo = `1px solid ${NX.linha}`;

/** Consulta com recarga; aba escondida não busca. Erro mantém o que já está na tela. */
function useConsulta<T>(url: string, intervaloMs: number) {
  const [estado, setEstado] = useState<{ url: string; dados: T | null; erro: boolean }>({ url, dados: null, erro: false });
  const pedido = useRef(0);
  const carregar = useCallback(() => {
    const meu = ++pedido.current;
    return api.get(url)
      .then((r) => { if (meu === pedido.current) setEstado({ url, dados: unwrap<T>(r), erro: false }); })
      .catch(() => { if (meu === pedido.current) setEstado((a) => ({ url, dados: a.url === url ? a.dados : null, erro: true })); });
  }, [url]);
  useEffect(() => {
    void carregar();
    const t = window.setInterval(() => { if (document.visibilityState !== 'hidden') void carregar(); }, intervaloMs);
    const ref = pedido;
    return () => { ref.current++; window.clearInterval(t); };
  }, [carregar, intervaloMs]);
  // Trocou de aba/equipamento: o dado da consulta anterior não aparece com o rótulo da nova.
  const atual = estado.url === url;
  return { dados: atual ? estado.dados : null, erro: atual && estado.erro, carregar };
}

/** "i" com a explicação ou a data: abre com clique, toque ou teclado. */
function Dica({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={rotulo} title={typeof children === 'string' ? children : undefined}
          style={{ width: 28, height: 28, margin: '-7px -6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: NX.mudo, flex: 'none' }}>
          <Info size={14} strokeWidth={2.2} aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-auto max-w-[260px] px-3 py-2 text-sm">{children}</PopoverContent>
    </Popover>
  );
}

function Erro({ onTentar }: { onTentar: () => void }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 14, color: NX.mudo }}>
      <span>Não foi possível carregar.</span>
      <button type="button" onClick={onTentar} style={{ fontWeight: 800, color: NX.texto, textDecoration: 'underline' }}>Tentar de novo</button>
    </div>
  );
}

// ------------------------------------------------------- intervalo de 15 min

const corDe = (situacao: Situacao, sentido: 'carga' | 'geracao') =>
  situacao === 'alarme' ? CHEIO.vermelho : situacao !== 'normal' ? CHEIO.ambar : sentido === 'carga' ? CHEIO.azul : CHEIO.verde;

/** Barra 0–120% da contratada: potência, linha da contratada, tracejada da tolerância e triângulo da projeção. */
function BarraDemanda({ d, online }: { d: SsuAoVivo['demanda']; online: boolean }) {
  const pos = (pct: number) => `${(Math.min(120, Math.max(0, pct)) / 120) * 100}%`;
  const cor = corDe(d.situacao, d.sentido);
  const pct = online ? d.pct : null;
  const larga = pct != null && pct >= 18;
  const temContr = d.contratada_kw != null;
  return (
    <div style={{ position: 'relative', paddingTop: 12 }} role="img"
      aria-label={!temContr ? 'Demanda contratada não cadastrada' : pct == null ? 'Sem leitura da demanda' : `${Math.round(pct)}% da demanda contratada${d.pct_projecao != null ? `; projeção em ${Math.round(d.pct_projecao)}%` : ''}`}>
      {online && d.pct_projecao != null && (
        <svg width="12" height="8" viewBox="0 0 12 8" aria-hidden style={{ position: 'absolute', top: 1, left: pos(d.pct_projecao), transform: 'translateX(-50%)' }}><path d="M0 0h12L6 8z" fill={NX.texto} /></svg>
      )}
      <div style={{ position: 'relative', height: 26, borderRadius: 6, overflow: 'hidden', background: NX.trilho }}>
        {pct != null && <div style={{ height: '100%', width: pos(pct), background: cor, transition: 'width .4s cubic-bezier(.16,1,.3,1)' }} className="motion-reduce:transition-none" />}
        {pct != null && (
          <span style={{ position: 'absolute', top: 0, lineHeight: '26px', fontSize: 13, fontWeight: 800, ...tab, ...(larga ? { left: 10, color: '#FFFFFF' } : { left: `calc(${pos(pct)} + 8px)`, color: NX.texto }) }}>{Math.round(pct)}%</span>
        )}
      </div>
      {temContr && (
        <>
          <span style={{ position: 'absolute', top: 9, bottom: -3, left: pos(100), width: 2, marginLeft: -1, background: NX.texto }} />
          <span style={{ position: 'absolute', top: 9, bottom: -3, left: pos(100 + d.tolerancia_pct), borderLeft: `2px dashed ${NX.bad}` }} />
        </>
      )}
    </div>
  );
}

function Contador({ fechaEm, desvio, onFechou }: { fechaEm: string; desvio: number; onFechou: () => void }) {
  const [, tique] = useState(0);
  const falta = Date.parse(fechaEm) - (Date.now() + desvio);
  useEffect(() => { const t = window.setInterval(() => tique((x) => x + 1), 1000); return () => window.clearInterval(t); }, []);
  // Fechou: busca o intervalo novo uma vez (o medidor leva alguns segundos para mandar o bloco).
  const fechou = falta <= 0;
  useEffect(() => {
    if (!fechou) return;
    const t = window.setTimeout(onFechou, 3000);
    return () => window.clearTimeout(t);
  }, [fechou, onFechou]);
  return <span style={{ fontSize: 14, fontWeight: 800, whiteSpace: 'nowrap', ...tab }}>{restam(falta)}</span>;
}

function CardIntervalo({ v, desvio, carregar }: { v: SsuAoVivo; desvio: number; carregar: () => void }) {
  const { intervalo: i, demanda: d, comunicacao: c } = v;
  const valores = [
    { k: 'Último intervalo', v: i?.ultimo_kw },
    { k: 'Média do intervalo', v: i?.media_kw },
    { k: 'Projeção do intervalo', v: i?.projecao_kw },
  ];
  return (
    <section aria-label="Intervalo de 15 min" style={{ ...card, padding: '16px 18px', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: '2px 12px' }}>
        <h3 style={titulo}>{i ? <>Intervalo <span style={tab}>{horaBr(i.inicio)} – {horaBr(i.fim)}</span></> : 'Intervalo de 15 min'}</h3>
        {i && c.online
          ? <Contador fechaEm={i.fecha_em} desvio={desvio} onFechou={carregar} />
          : (
            <span style={{ fontSize: 13, fontWeight: 700, color: NX.mudo }}>
              Sem comunicação · {c.ultima_leitura ? `última leitura ${haQuanto(Date.now() + desvio - Date.parse(c.ultima_leitura))}` : 'nenhuma leitura'}
            </span>
          )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
        {valores.map((x) => (
          <div key={x.k} style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <span style={mudo}>{x.k}</span>
            <span style={{ marginTop: 'auto', fontSize: 20, fontWeight: 800, whiteSpace: 'nowrap', ...tab }}>
              {comSinal(x.v)}{x.v != null && <span style={{ fontSize: 13, fontWeight: 600, color: NX.mudo }}> kW</span>}
            </span>
          </div>
        ))}
      </div>
      <BarraDemanda d={d} online={c.online} />
      <span style={{ fontSize: 13, color: NX.mudo }}>
        {d.contratada_kw == null
          ? 'Demanda contratada não cadastrada'
          : <><b style={{ color: NX.texto }}>Demanda contratada de {d.sentido === 'carga' ? 'carga' : 'geração'}</b> · {d.contratada_kw.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} kW</>}
      </span>
      {v.avisos.map((a) => (
        <div key={a.tipo} role={a.tipo === 'alarme' ? 'alert' : 'status'}
          style={{ padding: '9px 12px', borderRadius: 10, fontSize: 13, fontWeight: 700, color: `var(--med-${a.tipo === 'alarme' ? 'vermelho' : 'ambar'})`, background: `var(--med-${a.tipo === 'alarme' ? 'vermelho' : 'ambar'}-bg)` }}>
          {a.texto}
        </div>
      ))}
    </section>
  );
}

// ------------------------------------------------- quadros de valor + "i"

interface Celula { k: string; v: string; un?: string; dica?: { rotulo: string; texto: ReactNode }; sub?: string }

/** Quadro de 2 colunas ocupando a altura toda, linha fina entre as linhas. */
function Quadro({ nome, celulas, comTitulo }: { nome: string; celulas: Celula[]; comTitulo?: boolean }) {
  return (
    <section aria-label={nome} style={card}>
      {comTitulo && <h3 style={{ ...titulo, padding: '14px 18px 10px' }}>{nome}</h3>}
      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gridAutoRows: '1fr' }}>
        {celulas.map((c, i) => (
          <div key={c.k} style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 3, padding: '12px 18px', minWidth: 0, ...(i > 1 || comTitulo ? { borderTop: linhaTopo } : {}) }}>
            <span style={{ ...mudo, display: 'flex', alignItems: 'center', gap: 8 }}>{c.k}{c.dica && <Dica rotulo={c.dica.rotulo}>{c.dica.texto}</Dica>}</span>
            <span style={{ fontSize: 20, fontWeight: 800, whiteSpace: 'nowrap', ...tab }}>
              {c.v}{c.un && c.v !== '—' && <span style={{ fontSize: 13, fontWeight: 600, color: NX.mudo }}> {c.un}</span>}
            </span>
            {c.sub && <span style={mudo}>{c.sub}</span>}
          </div>
        ))}
      </div>
    </section>
  );
}

function CardGrandezas({ v }: { v: SsuAoVivo }) {
  const g = v.grandezas;
  // Gateway sem parcial de minuto: o valor mais novo é a média do último intervalo fechado.
  const base = v.fonte === 'bloco' && g.potencia_kw != null ? 'último intervalo' : undefined;
  return (
    <Quadro nome="Grandezas" celulas={[
      { k: 'Potência', v: comSinal(g.potencia_kw), un: 'kW', sub: base, dica: { rotulo: 'Sinal da potência', texto: '− injetando na rede · + consumindo da rede' } },
      { k: 'Reativo', v: comSinal(g.reativo_kvar), un: 'kvar', sub: base, dica: { rotulo: 'Sinal do reativo', texto: '− saindo para a rede · + vindo da rede' } },
      { k: 'FP atual', v: g.fp_atual ? fpTxt(g.fp_atual.valor) : '—', un: g.fp_atual ? `${g.fp_atual.natureza}.` : undefined, sub: base },
      { k: 'FP apurado', v: g.fp_apurado ? fpTxt(g.fp_apurado.valor) : '—', un: g.fp_apurado ? `${g.fp_apurado.natureza}.` : undefined, sub: g.fp_apurado ? `hora ${horaBr(g.fp_apurado.inicio)} – ${horaBr(g.fp_apurado.fim)}` : undefined },
    ]} />
  );
}

function CardMaximos({ m }: { m: SsuMes['maximos'] | null }) {
  const cel = (k: string, x: Maximo | undefined, texto: (v: number) => string, un: string): Celula => ({
    k, v: x ? texto(x.valor) : '—', un, ...(x ? { dica: { rotulo: `Data de ${k}`, texto: dataHoraBr(x.em) } } : {}),
  });
  return (
    <Quadro nome="Máximos do mês" comTitulo celulas={[
      cel('Máx. demanda (+)', m?.demanda_pos, comSinal, 'kW'), cel('Máx. demanda (−)', m?.demanda_neg, comSinal, 'kW'),
      cel('Máx. reativo (+)', m?.reativo_pos, comSinal, 'kvar'), cel('Máx. reativo (−)', m?.reativo_neg, comSinal, 'kvar'),
      cel('Menor FP ind.', m?.fp_ind, fpTxt, 'ind.'), cel('Menor FP cap.', m?.fp_cap, fpTxt, 'cap.'),
    ]} />
  );
}

// ---------------------------------------------------------- energia do ciclo

function CardCiclo({ c }: { c: SsuMes['ciclo'] | null }) {
  const cel: CSSProperties = { padding: '10px 0', textAlign: 'right', ...tab };
  const linha = (l: LinhaPosto, total = false) => (
    <tr key={l.posto} style={{ borderTop: `1px solid ${total ? NX.borda : NX.linha}`, fontWeight: total ? 800 : 400 }}>
      <th scope="row" style={{ padding: '10px 0', textAlign: 'left', fontWeight: 'inherit' }}>{l.nome}</th>
      <td style={cel}>{kwhTxt(l.consumida_kwh)}</td>
      <td style={cel}>{kwhTxt(l.injetada_kwh)}</td>
    </tr>
  );
  return (
    <section aria-label="Energia do ciclo" style={{ ...card, padding: '14px 18px 6px', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
        <h3 style={titulo}>Energia do ciclo</h3>
        <span style={mudo}>{c ? mesReferencia(c.referencia) : ''}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
        {[{ k: 'Consumida', v: c?.total.consumida_kwh, cor: AZUL }, { k: 'Injetada', v: c?.total.injetada_kwh, cor: VERDE }].map((x) => (
          <div key={x.k} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ ...mudo, display: 'flex', alignItems: 'center', gap: 6 }}><Amostra cor={x.cor} />{x.k}</span>
            <span style={{ fontSize: 20, fontWeight: 800, ...tab }}>{kwhTxt(x.v)}{x.v != null && <span style={{ fontSize: 13, fontWeight: 600, color: NX.mudo }}> kWh</span>}</span>
          </div>
        ))}
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, marginTop: 'auto' }}>
        <thead>
          <tr style={{ fontSize: 12, color: NX.mudo }}>
            <th scope="col" style={{ padding: '0 0 8px', textAlign: 'left', fontWeight: 600 }}>Posto</th>
            <th scope="col" style={{ padding: '0 0 8px', textAlign: 'right', fontWeight: 600 }}>Consumida (kWh)</th>
            <th scope="col" style={{ padding: '0 0 8px', textAlign: 'right', fontWeight: 600 }}>Injetada (kWh)</th>
          </tr>
        </thead>
        <tbody>{c?.postos.map((l) => linha(l))}</tbody>
        {c && <tfoot>{linha(c.total, true)}</tfoot>}
      </table>
    </section>
  );
}

// -------------------------------------------------------- análise de energia

const Amostra = ({ cor, tracejada }: { cor: string; tracejada?: boolean }) => (
  <span aria-hidden style={tracejada ? { width: 14, borderTop: `2px dashed ${cor}` } : { width: 10, height: 10, borderRadius: 3, background: cor }} />
);

/** Largura do contêiner: o SVG é desenhado em px reais, sem esticar texto. */
function useLargura() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => setW(e.contentRect.width));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return { ref, w };
}

const ALT = 230;
const M = { t: 10, r: 10, b: 24, l: 48 };
const setas = (e: KeyboardEvent, atual: number | null, n: number, set: (i: number | null) => void) => {
  if (e.key === 'Escape' && atual != null) { e.stopPropagation(); set(null); return; }
  const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (!d || !n) return;
  e.preventDefault();
  set(Math.min(n - 1, Math.max(0, atual == null ? (d > 0 ? 0 : n - 1) : atual + d)));
};
const eixoTxt = (v: number) => (v < 0 ? '−' : '') + Math.abs(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 });

function CurvaHoje({ a }: { a: SsuAnalise }) {
  const { ref, w } = useLargura();
  const clip = useId().replace(/:/g, '');
  const [sel, setSel] = useState<number | null>(null);
  const segs = trechos(a.pontos ?? [], a.passo_min ?? 5);
  const pts = segs.flat();
  const carga = a.contratadas?.carga_kw ?? null;
  const geracao = a.contratadas?.geracao_kw ?? null;
  const max = Math.max(1, (carga ?? 0) * 1.05, ...pts.map((p) => p.kw * 1.05));
  const min = Math.min(0, -(geracao ?? 0) * 1.05, ...pts.map((p) => p.kw * 1.05));
  const ini = Date.parse(a.inicio), fim = Date.parse(a.fim);
  const x = (t: number) => M.l + ((t - ini) / (fim - ini)) * Math.max(0, w - M.l - M.r);
  const y = (kw: number) => M.t + ((max - kw) / (max - min)) * (ALT - M.t - M.b);
  const y0 = y(0);
  const traco = segs.map((s) => `M${s.map((p) => `${x(p.t).toFixed(1)},${y(p.kw).toFixed(1)}`).join('L')}`).join('');
  const area = segs.map((s) => `M${x(s[0].t).toFixed(1)},${y0}L${s.map((p) => `${x(p.t).toFixed(1)},${y(p.kw).toFixed(1)}`).join('L')}L${x(s[s.length - 1].t).toFixed(1)},${y0}Z`).join('');
  const mover = (e: PointerEvent<SVGSVGElement>) => {
    if (!pts.length) return;
    const t = ini + ((e.clientX - e.currentTarget.getBoundingClientRect().left - M.l) / Math.max(1, w - M.l - M.r)) * (fim - ini);
    let k = 0;
    for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i].t - t) < Math.abs(pts[k].t - t)) k = i;
    setSel(k);
  };
  const p = sel != null ? pts[sel] : null;
  const lados = [{ id: 'c', cor: AZUL, topo: 0, h: y0 }, { id: 'i', cor: VERDE, topo: y0, h: ALT - y0 }];
  return (
    <div ref={ref} style={{ position: 'relative', height: ALT }}>
      {w > 0 && (
        <svg width={w} height={ALT} tabIndex={0} role="img" style={{ display: 'block', touchAction: 'pan-y' }}
          aria-label={pts.length ? 'Potência de hoje ao longo do dia; use as setas para ler cada ponto' : 'Sem leituras hoje'}
          onPointerMove={mover} onPointerDown={mover} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setSel(null); }}
          onKeyDown={(e) => setas(e, sel, pts.length, setSel)} onBlur={() => setSel(null)}>
          <defs>{lados.map((l) => <clipPath key={l.id} id={`${clip}${l.id}`}><rect x={0} y={l.topo} width={w} height={Math.max(0, l.h)} /></clipPath>)}</defs>
          {marcas(min, max).map((v) => (
            <g key={v}>
              <line x1={M.l} x2={w - M.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? NX.off : NX.linha} />
              <text x={M.l - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill={NX.mudo} style={tab}>{eixoTxt(v)}</text>
            </g>
          ))}
          {[0, 6, 12, 18, 24].map((h) => (
            <text key={h} x={x(ini + h * 3_600_000)} y={ALT - 6} textAnchor={h === 24 ? 'end' : 'middle'} fontSize={11} fill={NX.mudo}>{h}h</text>
          ))}
          {lados.map((l) => (
            <g key={l.id} clipPath={`url(#${clip}${l.id})`}>
              <path d={area} fill={l.cor} fillOpacity={0.18} />
              <path d={traco} fill="none" stroke={l.cor} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            </g>
          ))}
          {carga != null && <line x1={M.l} x2={w - M.r} y1={y(carga)} y2={y(carga)} stroke={AZUL} strokeWidth={1.5} strokeDasharray="6 4" />}
          {geracao != null && <line x1={M.l} x2={w - M.r} y1={y(-geracao)} y2={y(-geracao)} stroke={VERDE} strokeWidth={1.5} strokeDasharray="6 4" />}
          {p && (
            <g>
              <line x1={x(p.t)} x2={x(p.t)} y1={M.t} y2={ALT - M.b} stroke={NX.mudo} />
              <circle cx={x(p.t)} cy={y(p.kw)} r={4.5} fill={p.kw < 0 ? VERDE : AZUL} stroke={NX.card} strokeWidth={2} />
            </g>
          )}
        </svg>
      )}
      {!pts.length && <SemDado />}
      {p && (
        <div role="status" style={{ position: 'absolute', top: 4, ...(x(p.t) > w / 2 ? { right: w - x(p.t) + 10 } : { left: x(p.t) + 10 }), pointerEvents: 'none', padding: '7px 10px', borderRadius: 10, background: NX.card, border: `1px solid ${NX.borda}`, boxShadow: '0 4px 14px rgba(10,12,30,.14)', fontSize: 12, whiteSpace: 'nowrap', ...tab }}>
          <div style={{ color: NX.mudo }}>{horaBr(p.t)}</div>
          <div style={{ fontSize: 14, fontWeight: 800 }}>{comSinal(p.kw)} kW</div>
          <div style={{ color: NX.mudo }}>{Math.abs(p.kw) < 0.05 ? 'sem fluxo' : p.kw < 0 ? 'injetando na rede' : 'consumindo da rede'}</div>
        </div>
      )}
    </div>
  );
}

const SemDado = () => <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 13, color: NX.mudo, pointerEvents: 'none' }}>Sem leituras no período</div>;

function BarrasEnergia({ itens, ano }: { itens: ItemSsu[]; ano: boolean }) {
  const { ref, w } = useLargura();
  const [sel, setSel] = useState<number | null>(null);
  const k = ano ? 1000 : 1;
  const un = ano ? 'MWh' : 'kWh';
  const txt = ano ? mwhTxt : kwhTxt;
  const max = Math.max(0, ...itens.flatMap((i) => [i.consumida_kwh ?? 0, i.injetada_kwh ?? 0])) / k;
  const tem = itens.some((i) => i.consumida_kwh != null || i.injetada_kwh != null);
  const teto = max > 0 ? max * 1.05 : 1;
  const passo = Math.max(0, w - M.l - M.r) / Math.max(1, itens.length);
  const larg = Math.max(2, Math.min(22, passo * 0.36));
  const y = (v: number) => M.t + (1 - v / teto) * (ALT - M.t - M.b);
  // Rótulos do mês: um a cada N dias, para não encostar.
  const cada = Math.max(1, Math.ceil(38 / Math.max(1, passo)));
  const it = sel != null ? itens[sel] : null;
  const tocar = (e: PointerEvent<SVGSVGElement>) => {
    const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - M.l) / Math.max(1, passo));
    if (i >= 0 && i < itens.length) setSel(i);
  };
  return (
    <div>
      <div ref={ref} style={{ position: 'relative', height: ALT }}>
        {w > 0 && (
          <svg width={w} height={ALT} tabIndex={0} role="img" style={{ display: 'block', touchAction: 'pan-y' }}
            aria-label={`Energia injetada e consumida por ${ano ? 'mês' : 'dia'}; use as setas para ler cada período`}
            onPointerDown={tocar} onPointerMove={(e) => { if (e.pointerType === 'mouse') tocar(e); }}
            onKeyDown={(e) => setas(e, sel, itens.length, setSel)}>
            {marcas(0, teto).map((v) => (
              <g key={v}>
                <line x1={M.l} x2={w - M.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? NX.off : NX.linha} />
                <text x={M.l - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill={NX.mudo} style={tab}>{tem ? eixoTxt(v) : ''}</text>
              </g>
            ))}
            {itens.map((i, n) => {
              const cx = M.l + passo * (n + 0.5);
              const barra = (kwh: number | null, x0: number, cor: string) => (kwh != null && kwh > 0
                ? <rect x={x0} width={larg} y={y(kwh / k)} height={Math.max(1, y(0) - y(kwh / k))} rx={Math.min(3, larg / 3)} fill={cor} opacity={sel == null || sel === n ? 1 : 0.45} /> : null);
              return (
                <g key={i.chave}>
                  {sel === n && <rect x={M.l + passo * n} y={M.t} width={passo} height={ALT - M.t - M.b} fill={NX.linha} />}
                  {barra(i.injetada_kwh, cx - larg - 0.5, VERDE)}
                  {barra(i.consumida_kwh, cx + 0.5, AZUL)}
                  {n % cada === 0 && <text x={cx} y={ALT - 6} textAnchor="middle" fontSize={11} fill={NX.mudo}>{i.rotulo}</text>}
                </g>
              );
            })}
          </svg>
        )}
        {!tem && <SemDado />}
      </div>
      <p role="status" style={{ margin: '6px 0 0', minHeight: 20, textAlign: 'center', fontSize: 13, fontWeight: 700, ...tab }}>
        {it && (it.consumida_kwh == null && it.injetada_kwh == null
          ? `${it.rotulo} · sem leituras`
          : `${it.rotulo} · Injetada ${txt(it.injetada_kwh)} ${un} · Consumida ${txt(it.consumida_kwh)} ${un}`)}
      </p>
    </div>
  );
}

function CardAnalise({ base }: { base: string }) {
  const [aberta, setAberta] = useState(true);
  return (
    <section aria-label="Análise de Energia" style={{ ...card, padding: '12px 18px 14px' }}>
      <button type="button" aria-expanded={aberta} onClick={() => setAberta((x) => !x)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', minHeight: 32 }}>
        <span role="heading" aria-level={3} style={titulo}>Análise de Energia</span>
        <span aria-hidden className="transition-transform duration-200 motion-reduce:transition-none" style={{ display: 'flex', transform: aberta ? 'rotate(180deg)' : undefined }}><IcoChevron size={18} /></span>
      </button>
      <Expandir aberto={aberta}><AnaliseCorpo base={base} /></Expandir>
    </section>
  );
}

function AnaliseCorpo({ base }: { base: string }) {
  const [per, setPer] = useState<PeriodoSsu>('hoje');
  const { dados, erro, carregar } = useConsulta<SsuAnalise>(`${base}/analise?periodo=${per}`, per === 'hoje' ? 60_000 : 5 * 60_000);
  const hoje = per === 'hoje';
  return (
    <div style={{ paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <NxTabsLinha<PeriodoSsu> label="Período" value={per} onChange={setPer}
          options={[{ v: 'hoje', label: 'Hoje' }, { v: 'semana', label: 'Semana' }, { v: 'mes', label: 'Mês' }, { v: 'ano', label: 'Ano' }]} />
        <span style={mudo}>{hoje ? 'kW' : per === 'ano' ? 'MWh' : 'kWh'}</span>
      </div>
      {!dados
        ? <div style={{ minHeight: ALT, display: 'grid', placeItems: 'center', fontSize: 13, color: NX.mudo }}>{erro ? <Erro onTentar={() => void carregar()} /> : 'Carregando…'}</div>
        : hoje ? <CurvaHoje a={dados} /> : <BarrasEnergia key={per} itens={dados.itens ?? []} ano={per === 'ano'} />}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '4px 16px', fontSize: 12, color: NX.mudo }}>
        {(hoje
          ? [
              { k: 'Consumo (+)', cor: AZUL }, { k: 'Injeção (−)', cor: VERDE },
              ...(dados?.contratadas?.carga_kw != null ? [{ k: 'Contratada de carga', cor: AZUL, t: true }] : []),
              ...(dados?.contratadas?.geracao_kw != null ? [{ k: 'Contratada de geração', cor: VERDE, t: true }] : []),
            ]
          : [{ k: 'Injetada', cor: VERDE }, { k: 'Consumida', cor: AZUL }] as Array<{ k: string; cor: string; t?: boolean }>
        ).map((l: { k: string; cor: string; t?: boolean }) => <span key={l.k} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Amostra cor={l.cor} tracejada={l.t} />{l.k}</span>)}
      </div>
    </div>
  );
}

// ------------------------------------------------------ histórico de eventos

/** Últimos 3 eventos do medidor, com a classificação, e o atalho para o histórico filtrado. */
export function HistoricoMedidor({ equipamentoId }: { equipamentoId: string }) {
  const id = equipamentoId.trim();
  const { eventos, erro, carregar } = useHistoricoEventos({ equipamentoId: id, porPagina: 3 });
  return (
    <section aria-label="Histórico de eventos" className="med" style={{ ...card, overflow: 'hidden' }}>
      <style>{CSS}</style>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 18px' }}>
        <h3 style={titulo}>Histórico de eventos</h3>
        <Link to={`/eventos?equipamentoId=${encodeURIComponent(id)}`} style={{ fontSize: 13, fontWeight: 800, textDecoration: 'none', whiteSpace: 'nowrap', color: NX.texto }}>Ver todos ›</Link>
      </div>
      {!eventos?.length ? (
        <div style={{ padding: '12px 18px', borderTop: linhaTopo, fontSize: 14, color: NX.mudo }}>
          {eventos ? 'Nenhum evento nos últimos 30 dias.' : erro ? <Erro onTentar={() => void carregar()} /> : 'Carregando…'}
        </div>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {eventos.slice(0, 3).map((e) => {
            const classe = classeEvento(e);
            return (
              <li key={e.id} style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', gap: 14, alignItems: 'baseline', padding: '11px 18px', borderTop: linhaTopo }}>
                <time dateTime={e.em} style={{ ...mudo, ...tab, whiteSpace: 'nowrap' }}>{dataHoraCurta(e.em)}</time>
                <span style={{ fontSize: 14 }}>{e.titulo}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: TOM_CLASSE[classe] }}>
                  <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, background: 'currentColor' }} />{classe}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------- corpo

/** `leituraId` = quem lê a SSU (vínculo "Medições"); `equipamentoId` = o medidor do unifilar. */
export function MedidorSsu({ leituraId, equipamentoId }: { leituraId: string; equipamentoId: string }) {
  const base = `/equipamentos-dados/${encodeURIComponent(leituraId.trim())}/ssu`;
  const { dados: v, erro, carregar } = useConsulta<SsuAoVivo>(base, 20_000);
  const { dados: mes, erro: erroMes, carregar: carregarMes } = useConsulta<SsuMes>(`${base}/mes`, 5 * 60_000);
  // Desvio entre o relógio da máquina e o do servidor, medido a cada resposta.
  const [desvio, setDesvio] = useState(0);
  useEffect(() => { if (v) setDesvio(Date.parse(v.agora) - Date.now()); }, [v]);
  const recarregar = useCallback(() => void carregar(), [carregar]);

  return (
    <div className="med" style={{ padding: '20px 24px 28px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <style>{CSS}</style>
      {v ? (
        <div className="med-g2">
          <CardIntervalo v={v} desvio={desvio} carregar={recarregar} />
          <CardGrandezas v={v} />
        </div>
      ) : (
        <div style={{ ...card, padding: '18px', minHeight: 200, justifyContent: 'center', fontSize: 14, color: NX.mudo }}>
          {erro ? <Erro onTentar={recarregar} /> : 'Carregando leituras do medidor…'}
        </div>
      )}
      <CardAnalise base={base} />
      {!mes && erroMes
        ? <div style={{ ...card, padding: 18 }}><Erro onTentar={() => void carregarMes()} /></div>
        : (
          <div className="med-g2">
            <CardCiclo c={mes?.ciclo ?? null} />
            <CardMaximos m={mes?.maximos ?? null} />
          </div>
        )}
      <HistoricoMedidor equipamentoId={equipamentoId} />
    </div>
  );
}
