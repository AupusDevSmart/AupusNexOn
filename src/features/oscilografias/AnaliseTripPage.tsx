import { Download, Loader2, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useUserStore } from '@/store/useUserStore';
import { AbasLinha } from './AbasLinha';
import { OscEstilo } from './apresentacao';
import { ConfigCanaisRele } from './ConfigCanaisRele';
import { COR_FASE, dataHora, dataHoraMs, numero } from './formato';
import { GraficoOscilografia, type Cursores, type FaixaFundo, type MarcaEvento, type ModoGrafico, type SerieDesenho } from './GraficoOscilografia';
import { useAtualizarOscilografia, useDadosOscilografia, useExportarComtrade, useOscilografia } from './hooks';
import { mensagemErroSync } from './oscilografias.service';
import { chaveZeroPadrao, COR_CANAL, faixasDe, marcasDe, mostrarSalto, opcoesZero, type OpcaoZero } from './analiseTrip';
import { AvisosAnalise, CartaoSalto, LinhaDoTempo } from './PainelAnaliseTrip';
import { PainelFasores } from './PainelFasores';
import { amostraNoTempo, amostrasPorCiclo, rmsDeslizante } from './sinal';
import type { DadosOscilografia, OscilografiaDetalhe } from './tipos';

/** «Análise do trip»: oscilografia do relé com cursores, zoom, RMS, fasores e comentário (NEXON-219, mockup web-analise). */
export default function AnaliseTripPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const det = useOscilografia(id);
  const d = det.data;
  const pronta = !!d && d.status !== 'baixando' && d.status !== 'erro';
  const dados = useDadosOscilografia(id, pronta);
  const exportar = useExportarComtrade(id);
  const [canaisAbertos, setCanaisAbertos] = useState(false);
  const equipCanais = d?.rele_id || d?.equipamento?.id || d?.equipamento_id || '';

  const voltar = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/supervisorio/sinoptico');
  };

  return (
    <Layout>
      <Layout.Main>
        <div className="osc flex w-full min-w-0 flex-col gap-4 pb-8">
          <OscEstilo />
          <TitleCard
            title={d?.equipamento?.nome ?? 'Análise do trip'}
            description={d ? (
              <span className="tabular-nums">
                Oscilografia{d.rotulo ? ` · ${d.rotulo}` : ''} · {dataHoraMs(d.disparo_em)}
              </span>
            ) : 'Oscilografia'}
            onBack={voltar}
            backLabel="Voltar ao disjuntor"
            className="mb-0"
            actions={
              <div className="flex items-center gap-0.5">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setCanaisAbertos(true)}
                  disabled={!equipCanais}
                  aria-label="Canais do relé"
                  title="Canais do relé"
                  className="text-muted-foreground"
                >
                  <SlidersHorizontal aria-hidden />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={!pronta || exportar.isPending}
                      aria-label="Exportar COMTRADE"
                      title="Exportar COMTRADE"
                      className="text-muted-foreground"
                    >
                      {exportar.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    <DropdownMenuItem onSelect={() => exportar.mutate(false)} className="flex-col items-start gap-0.5">
                      <span className="font-semibold">COMTRADE original</span>
                      <span className="text-xs text-muted-foreground">Como o relé gravou</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => exportar.mutate(true)} className="flex-col items-start gap-0.5">
                      <span className="font-semibold">COMTRADE ajustado</span>
                      <span className="text-xs text-muted-foreground">Disparo no zero da análise e reescala aceita</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            }
          />

          {det.isLoading ? (
            <EsqueletoPagina />
          ) : det.isError || !d ? (
            <Aviso titulo="Não foi possível abrir esta oscilografia.">
              {mensagemErroSync(det.error, 'Ela pode ter sido apagada ou você não tem acesso a este disjuntor.')}
            </Aviso>
          ) : d.status === 'baixando' ? (
            <Baixando progresso={d.progresso} />
          ) : d.status === 'erro' ? (
            <Aviso titulo="A oscilografia não foi baixada do relé.">{d.erro || 'O relé não respondeu. Peça de novo pelo modal do disjuntor.'}</Aviso>
          ) : (
            <>
              {dados.data && !dados.data.validado_em_bancada && (
                <div role="note" className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  <span>Leitura do relé ainda não validada em bancada — confira com o software do fabricante.</span>
                </div>
              )}

              {dados.isLoading ? (
                <Skeleton className="h-[420px] w-full rounded-2xl" />
              ) : dados.isError || !dados.data ? (
                <Aviso titulo="Não foi possível carregar as amostras.">
                  {mensagemErroSync(dados.error, 'Tente de novo em instantes.')}{' '}
                  <button type="button" className="font-semibold underline" onClick={() => void dados.refetch()}>Tentar de novo</button>
                </Aviso>
              ) : (
                <AnaliseConteudo oscId={id} det={d} dados={dados.data} onMapear={() => setCanaisAbertos(true)} />
              )}
            </>
          )}
        </div>
        {equipCanais && (
          <ConfigCanaisRele equipamentoId={equipCanais} oscId={id} aberto={canaisAbertos} onFechar={() => setCanaisAbertos(false)} />
        )}
      </Layout.Main>
    </Layout>
  );
}

// ------------------------------------------------------------------- análise (zero escolhido)

/** Primeiro instante (ms) em que um digital de TRIP vai a 1 — só para API sem `analise` (antes do NEXON-230). */
function tempoDoTrip(dados: DadosOscilografia, taxa: number): number | null {
  const canal = dados.digitais.find((c) => /trip/i.test(`${c.id} ${c.nome}`));
  if (!canal) return null;
  const i = canal.amostras.findIndex((v) => !!v);
  return i < 0 ? null : (i * 1000) / taxa;
}

function AnaliseConteudo({ oscId, det, dados, onMapear }: { oscId: string; det: OscilografiaDetalhe; dados: DadosOscilografia; onMapear: () => void }) {
  const a = dados.analise;
  const taxa = dados.taxa_hz > 0 ? dados.taxa_hz : 960;
  const total = Math.max(1, ...dados.analogicos.map((c) => c.amostras.length), ...dados.digitais.map((c) => c.amostras.length));
  const duracao = Math.max(dados.duracao_ms || 0, ((total - 1) * 1000) / taxa);
  const opcoes = useMemo<OpcaoZero[]>(() => (a ? opcoesZero(a) : []), [a]);
  const [chaveZero, setChaveZero] = useState<string>(() => (a ? chaveZeroPadrao(a) : 'disparo'));
  // Análise nova (cadastro do relé mudou): volta ao zero da API se o escolhido sumiu.
  useEffect(() => {
    if (a && !opcoes.some((o) => o.chave === chaveZero)) setChaveZero(chaveZeroPadrao(a));
  }, [a, opcoes, chaveZero]);
  const zero = opcoes.find((o) => o.chave === chaveZero) ?? null;
  const ref0 = zero?.ms ?? dados.inicio_falta_ms ?? 0;
  const rotuloZero = zero ? zero.rotulo : dados.inicio_falta_ms != null ? 'início da falta' : null;

  const marcas = useMemo<MarcaEvento[]>(() => {
    if (a) return marcasDe(a);
    const trip = tempoDoTrip(dados, taxa);
    return [
      { chave: 'falta', t: dados.inicio_falta_ms, rotulo: 'Início da falta', cor: 'var(--osc-partida)' },
      { chave: 'trip', t: trip, rotulo: 'TRIP', cor: 'var(--osc-trip)' },
      { chave: 'abertura', t: dados.abertura_ms, rotulo: 'Disjuntor abriu', cor: 'var(--osc-abertura)' },
    ].filter((m): m is MarcaEvento => m.t != null);
  }, [a, dados, taxa]);
  const faixas = useMemo<FaixaFundo[]>(() => {
    if (a) return faixasDe(a, duracao, dados.abertura_ms);
    const out: FaixaFundo[] = [];
    if (dados.inicio_falta_ms != null) {
      out.push({ chave: 'antes', de: 0, ate: dados.inicio_falta_ms, rotulo: 'Pré-falta', cor: 'var(--osc-pre)' });
      out.push({ chave: 'evento', de: dados.inicio_falta_ms, ate: dados.abertura_ms ?? duracao, rotulo: 'Falta', cor: 'var(--osc-falta)' });
    }
    if (dados.abertura_ms != null) out.push({ chave: 'aberto', de: dados.abertura_ms, ate: duracao, rotulo: 'Disjuntor aberto', cor: 'var(--osc-aberto)' });
    return out;
  }, [a, dados, duracao]);
  const rotulosDigitais = useMemo(
    () => (a ? new Map(a.canais.map((c) => [c.canal, { nome: c.nome_curto, cor: COR_CANAL[c.cor] ?? 'var(--osc-a)' }])) : undefined),
    [a],
  );
  const cursoresIniciais = useMemo<Cursores>(() => ({
    c1: a ? a.zero.ms : (tempoDoTrip(dados, taxa) ?? dados.inicio_falta_ms ?? duracao * 0.25),
    c2: a?.eventos.find((e) => e.tipo === 'abertura_real')?.ms ?? dados.abertura_ms ?? duracao * 0.75,
  }), [a, dados, taxa, duracao]);

  const reescalar = useAtualizarOscilografia(oscId);
  const podeReescalar = useUserStore((s) => s.capacidades.configOperacional);
  const podeMapear = useUserStore((s) => s.hasPermission('equipamentos.manage'));

  return (
    <>
      {a && (
        <AvisosAnalise
          avisos={a.avisos}
          reescala={dados.reescala}
          podeReescalar={podeReescalar}
          podeMapear={podeMapear}
          ocupado={reescalar.isPending}
          onReescalar={(aplicar) => reescalar.mutate({ reescalar: aplicar })}
          onMapear={onMapear}
        />
      )}
      {a && (
        <div className={cn('grid min-w-0 items-stretch gap-4', mostrarSalto(a) && 'lg:grid-cols-2')}>
          <LinhaDoTempo dados={dados} analise={a} ref0={ref0} />
          {mostrarSalto(a) && a.salto && <CartaoSalto salto={a.salto} />}
        </div>
      )}
      <AnaliseGrafico
        dados={dados}
        taxa={taxa}
        total={total}
        duracao={duracao}
        ref0={ref0}
        rotuloZero={rotuloZero}
        opcoesZero={opcoes}
        chaveZero={chaveZero}
        onZero={setChaveZero}
        marcas={marcas}
        faixas={faixas}
        rotulosDigitais={rotulosDigitais}
        cursoresIniciais={cursoresIniciais}
      />
      <div className="grid min-w-0 items-stretch gap-4 lg:grid-cols-2">
        <PainelFasores dados={dados} />
        <CartaoAnalise det={det} />
      </div>
    </>
  );
}

// ------------------------------------------------------------------- formas de onda + leitura

const ehTensao = (unidade: string) => unidade.toLowerCase() === 'kv';

function AnaliseGrafico({ dados, taxa, total, duracao, ref0, rotuloZero, opcoesZero: opcoes, chaveZero, onZero, marcas, faixas, rotulosDigitais, cursoresIniciais }: {
  dados: DadosOscilografia;
  taxa: number;
  total: number;
  duracao: number;
  ref0: number;
  rotuloZero: string | null;
  opcoesZero: OpcaoZero[];
  chaveZero: string;
  onZero: (chave: string) => void;
  marcas: MarcaEvento[];
  faixas: FaixaFundo[];
  rotulosDigitais?: Map<string, { nome: string; cor: string }>;
  cursoresIniciais: Cursores;
}) {
  const n = amostrasPorCiclo(taxa, dados.freq_nominal);
  const msPorAmostra = 1000 / taxa;

  const [modo, setModo] = useState<ModoGrafico>('sobreposto');
  const [grandeza, setGrandeza] = useState<'inst' | 'rms'>('inst');
  // Como o mockup: abre com as tensões; correntes (e o neutro) entram pelos botões dos canais.
  const [ocultos, setOcultos] = useState<Set<string>>(() => {
    const temV = dados.analogicos.some((c) => ehTensao(c.unidade));
    return new Set(temV ? dados.analogicos.filter((c) => !ehTensao(c.unidade)).map((c) => c.id) : []);
  });
  const [janela, setJanela] = useState<[number, number]>([0, duracao]);
  const [cursores, setCursores] = useState<Cursores>(cursoresIniciais);
  const [ativo, setAtivo] = useState<'c1' | 'c2'>('c1');
  useEffect(() => {
    setJanela([0, duracao]);
    setCursores(cursoresIniciais);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duracao]);

  const rms = useMemo(() => new Map(dados.analogicos.map((c) => [c.id, rmsDeslizante(c.amostras, n)])), [dados.analogicos, n]);
  const todas: SerieDesenho[] = useMemo(
    () => dados.analogicos.map((c) => ({
      id: c.id,
      fase: c.fase,
      unidade: c.unidade,
      tensao: ehTensao(c.unidade),
      valores: grandeza === 'rms' ? (rms.get(c.id) ?? c.amostras) : c.amostras,
    })),
    [dados.analogicos, grandeza, rms],
  );
  const visiveis = useMemo(() => todas.filter((s) => !ocultos.has(s.id)), [todas, ocultos]);

  // Nunca esconde o último canal visível.
  const alternar = (id: string) => setOcultos((o) => {
    const novo = new Set(o);
    if (novo.has(id)) novo.delete(id);
    else novo.add(id);
    return todas.some((s) => !novo.has(s.id)) ? novo : o;
  });

  const minimo = Math.max(4 * msPorAmostra, 2);
  const zoomPara = (a: number, b: number) => {
    let x0 = Math.max(0, a);
    let x1 = Math.min(duracao, b);
    if (x1 - x0 < minimo) {
      const m = (x0 + x1) / 2;
      x0 = Math.max(0, m - minimo / 2);
      x1 = Math.min(duracao, x0 + minimo);
    }
    setJanela([x0, x1]);
  };
  const [t0, t1] = janela;
  const meio = (t0 + t1) / 2;
  const span = t1 - t0;
  const tudo = t0 <= 0.0001 && t1 >= duracao - 0.0001;

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-border bg-card px-3 py-4 sm:px-[22px] sm:py-[18px]" aria-label="Formas de onda">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="m-0 flex-1 text-[17px] font-extrabold">Formas de onda</h2>
        <AbasLinha rotulo="Exibição" valor={modo} onChange={setModo} opcoes={[{ v: 'sobreposto', rotulo: 'Sobreposto' }, { v: 'separado', rotulo: 'Separado' }]} />
        <AbasLinha rotulo="Grandeza" valor={grandeza} onChange={setGrandeza} opcoes={[{ v: 'inst', rotulo: 'Instantâneo' }, { v: 'rms', rotulo: 'RMS' }]} />
        {opcoes.length > 1 && (
          <div className="flex items-center gap-1.5">
            <label htmlFor="osc-zero" className="text-[13px] font-semibold text-muted-foreground">Zero</label>
            <Select value={chaveZero} onValueChange={onZero}>
              <SelectTrigger id="osc-zero" className="h-8 w-auto min-w-[140px] gap-2 text-[13px] font-semibold touch:h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {opcoes.map((o) => <SelectItem key={o.chave} value={o.chave}>{o.rotulo}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1">
        <div role="group" aria-label="Canais" className="flex flex-wrap items-center gap-1">
          {todas.map((s) => {
            const on = !ocultos.has(s.id);
            const calc = dados.analogicos.find((c) => c.id === s.id)?.calculado;
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={on}
                onClick={() => alternar(s.id)}
                title={on ? `Esconder ${s.id}` : `Mostrar ${s.id}`}
                className={cn(
                  'inline-flex min-h-8 items-center gap-[7px] rounded-lg px-2.5 text-[13px] font-semibold transition-colors touch:min-h-10',
                  on ? 'text-foreground' : 'text-muted-foreground/60',
                )}
              >
                <span aria-hidden className="w-4" style={{ borderTop: `2px ${!s.tensao ? 'dashed' : 'solid'} ${COR_FASE[s.fase]}`, opacity: on ? 1 : 0.3 }} />
                {s.id}{calc ? ' (calc.)' : ''}
              </button>
            );
          })}
        </div>
        <div className="flex-1" />
        <div className="flex items-center">
          <AbasLinha rotulo="Cursor ativo" valor={ativo} onChange={setAtivo} opcoes={[{ v: 'c1', rotulo: 'C1' }, { v: 'c2', rotulo: 'C2' }]} />
          <span aria-hidden className="mx-1.5 h-5 w-px bg-border" />
          <BotaoIcone rotulo="Zoom entre C1 e C2" onClick={() => zoomPara(Math.min(cursores.c1, cursores.c2) - 2, Math.max(cursores.c1, cursores.c2) + 2)}>
            <path d="M6 4v16M18 4v16M9 12h6M9 12l2-2M9 12l2 2M15 12l-2-2M15 12l-2 2" />
          </BotaoIcone>
          <BotaoIcone rotulo="Aproximar" onClick={() => zoomPara(meio - span / 4, meio + span / 4)} disabled={span <= minimo + 1e-6}>
            <circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5 5M8 10.5h5M10.5 8v5" />
          </BotaoIcone>
          <BotaoIcone rotulo="Afastar" onClick={() => zoomPara(meio - span, meio + span)} disabled={tudo}>
            <circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5 5M8 10.5h5" />
          </BotaoIcone>
          <BotaoIcone rotulo="Ver tudo" onClick={() => setJanela([0, duracao])} disabled={tudo}>
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
          </BotaoIcone>
        </div>
      </div>

      <div className="mt-3">
        <GraficoOscilografia
          taxaHz={taxa}
          amostrasPorCiclo={n}
          duracaoMs={duracao}
          series={visiveis}
          digitais={dados.digitais}
          modo={modo}
          rms={grandeza === 'rms'}
          ref0={ref0}
          marcas={marcas}
          faixas={faixas}
          rotulosDigitais={rotulosDigitais}
          janela={janela}
          onZoom={(c, k) => zoomPara(c - (c - t0) * k, c + (t1 - c) * k)}
          cursores={cursores}
          ativo={ativo}
          onCursores={setCursores}
        />
      </div>
      <p className="m-0 mt-0.5 text-center text-xs font-bold text-muted-foreground">
        Tempo (ms){rotuloZero ? ` · 0 = ${rotuloZero}` : ''}
      </p>

      <LeituraCursores series={visiveis} cursores={cursores} taxa={taxa} total={total} rms={grandeza === 'rms'} ref0={ref0} />
    </section>
  );
}

function BotaoIcone({ rotulo, onClick, disabled, children }: { rotulo: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={rotulo}
      title={rotulo}
      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors disabled:opacity-40 mouse:hover:bg-muted touch:h-10 touch:w-10"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  );
}

/** Tabela dos cursores: Canal · C1 · C2 · Δ (unidade junto do número, como o mockup). */
function LeituraCursores({ series, cursores, taxa, total, rms, ref0 }: {
  series: SerieDesenho[]; cursores: Cursores; taxa: number; total: number; rms: boolean; ref0: number;
}) {
  const { c1, c2 } = cursores;
  const valor = (s: SerieDesenho, t: number) => s.valores[amostraNoTempo(t, taxa, Math.min(total, s.valores.length))];
  const casas = (s: SerieDesenho) => (s.tensao ? 2 : 0);
  const comUnidade = (s: SerieDesenho, v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : `${numero(v, casas(s))} ${s.unidade}`);
  const rel = (t: number) => `${numero(t - ref0, Math.abs(cursores.c2 - cursores.c1) < 100 ? 1 : 0)} ms`;
  return (
    <div className="mt-3.5 max-w-full overflow-x-auto">
      <table className="w-full min-w-[340px] border-collapse text-[13px]">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="border-b border-border py-1.5 font-semibold">Canal</th>
            <th className="border-b border-border py-1.5 font-semibold" style={{ color: 'var(--osc-c1)' }}>C1 · {rel(c1)}</th>
            <th className="border-b border-border py-1.5 font-semibold" style={{ color: 'var(--osc-c2)' }}>C2 · {rel(c2)}</th>
            <th className="border-b border-border py-1.5 font-semibold">Δ · Δt {numero(c2 - c1, 1)} ms</th>
          </tr>
        </thead>
        <tbody>
          {series.map((s) => {
            const a = valor(s, c1);
            const b = valor(s, c2);
            return (
              <tr key={s.id}>
                <td className="border-b border-border/60 py-1.5 font-extrabold" style={{ color: COR_FASE[s.fase] }}>
                  <span className="inline-flex items-center gap-2">
                    <span aria-hidden className="w-4" style={{ borderTop: `2px ${s.tensao ? 'solid' : 'dashed'} ${COR_FASE[s.fase]}` }} />
                    {s.id}{rms ? ' RMS' : ''}
                    <span className="sr-only">{s.tensao ? ' (tensão, linha cheia)' : ' (corrente, tracejada)'}</span>
                  </span>
                </td>
                <td className="border-b border-border/60 py-1.5 font-mono">{comUnidade(s, a)}</td>
                <td className="border-b border-border/60 py-1.5 font-mono">{comUnidade(s, b)}</td>
                <td className="border-b border-border/60 py-1.5 font-mono">{a != null && b != null ? comUnidade(s, b - a) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------- comentário / analisada

function CartaoAnalise({ det }: { det: OscilografiaDetalhe }) {
  const salvar = useAtualizarOscilografia(det.id);
  const [texto, setTexto] = useState(det.comentario ?? '');
  const [base, setBase] = useState(det.comentario ?? '');
  // Comentário mudou no servidor (outra pessoa ou o próprio salvar): acompanha se não há edição local.
  useEffect(() => {
    const novo = det.comentario ?? '';
    if (novo !== base) {
      if (texto === base) setTexto(novo);
      setBase(novo);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [det.comentario]);
  const analisada = det.status === 'analisada';
  const mudou = texto.trim() !== base.trim();
  const ocupado = salvar.isPending;
  // Um botão só (mockup): marcar como analisada salva o comentário junto; já analisada, salva a
  // edição do comentário ou reabre a análise.
  const acao = !analisada
    ? { rotulo: 'Marcar como analisada', patch: mudou ? { analisada: true, comentario: texto.trim() } : { analisada: true }, cheio: true }
    : mudou
      ? { rotulo: 'Salvar comentário', patch: { comentario: texto.trim() }, cheio: true }
      : { rotulo: 'Reabrir análise', patch: { analisada: false }, cheio: false };

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-border bg-card px-4 py-4 sm:px-[22px] sm:py-[18px]" aria-label="Análise">
      <label htmlFor="osc-comentario" className="text-[17px] font-extrabold">Análise</label>
      <Textarea
        id="osc-comentario"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        maxLength={4000}
        placeholder="Causa provável e ações…"
        className="mt-2.5 min-h-[120px] flex-1 resize-none rounded-[10px] text-sm"
      />
      <Button
        variant={acao.cheio ? 'default' : 'outline'}
        disabled={ocupado}
        onClick={() => salvar.mutate(acao.patch)}
        className="mt-3 min-h-12 w-full rounded-xl text-[15px] font-bold"
      >
        {ocupado && <Loader2 className="animate-spin" aria-hidden />}
        {acao.rotulo}
      </Button>
      <p className="m-0 mt-2 text-xs text-muted-foreground">
        {analisada
          ? `Analisada${det.analisada_por_nome ? ` por ${det.analisada_por_nome}` : ''} em ${dataHora(det.analisada_em)}.`
          : det.aberta_em
            ? `Aberta pela primeira vez em ${dataHora(det.aberta_em)}.`
            : 'Ainda não marcada como analisada.'}
      </p>
    </section>
  );
}

// ------------------------------------------------------------------- apoio

function Aviso({ titulo, children }: { titulo: string; children?: React.ReactNode }) {
  return (
    <div role="alert" className="rounded-xl border border-border bg-card p-6 text-center">
      <p className="font-semibold">{titulo}</p>
      {children && <p className="mt-1 text-sm text-muted-foreground">{children}</p>}
    </div>
  );
}

function Baixando({ progresso }: { progresso: number }) {
  const p = Math.max(0, Math.min(100, Math.round(progresso || 0)));
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-8 text-center" aria-live="polite">
      <p className="font-semibold">Baixando do relé… {p}%</p>
      <div className="h-2 w-full max-w-sm overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} aria-label="Progresso do download">
        <div className="h-full rounded-full bg-[var(--chart-1)] transition-[width] duration-500" style={{ width: `${p}%` }} />
      </div>
      <p className="text-sm text-muted-foreground">A leitura vai em pedaços, sem parar a leitura normal do relé. Esta tela se atualiza sozinha.</p>
    </div>
  );
}

function EsqueletoPagina() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Carregando">
      <Skeleton className="h-[420px] w-full rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-[260px] rounded-2xl" />
        <Skeleton className="h-[260px] rounded-2xl" />
      </div>
    </div>
  );
}
