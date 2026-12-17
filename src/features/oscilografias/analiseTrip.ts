/**
 * Contas de apresentação da análise do trip (NEXON-230): zero escolhível, tracejados e faixas do
 * gráfico. A API calcula a análise (`dados.analise`); aqui só convertemos para o desenho.
 */
import type { FaixaFundo, MarcaEvento } from './GraficoOscilografia';
import type { AnaliseTrip, CorCanal, EventoTrip, TipoEvento } from './tipos';

/** Cor do canal digital no mapa do relé → token do gráfico. */
export const COR_CANAL: Record<CorCanal, string> = {
  vermelho: 'var(--osc-trip)',
  ambar: 'var(--osc-partida)',
  verde: 'var(--osc-abertura)',
  azul: 'var(--osc-a)',
  cinza: 'var(--osc-b)',
  roxo: 'var(--chart-4)',
};

export const COR_EVENTO: Record<TipoEvento, string> = {
  disturbio: 'var(--chart-4)',
  partida: 'var(--osc-partida)',
  trip: 'var(--osc-trip)',
  comando_abrir: 'var(--osc-a)',
  abertura_real: 'var(--osc-abertura)',
  dj_aberto: 'var(--osc-b)',
  fim_trip: 'var(--osc-trip)',
  disparo: 'var(--osc-rotulo)',
};

/** Rótulo curto no topo do gráfico. */
function rotuloCurto(e: EventoTrip): string {
  switch (e.tipo) {
    case 'disturbio': return 'Distúrbio';
    case 'abertura_real': return 'Abertura';
    case 'dj_aberto': return '52 aberto';
    case 'fim_trip': return 'Fim TRIP';
    case 'comando_abrir': return 'Abrir';
    case 'disparo': return 'Disparo';
    default: return e.rotulo;
  }
}

/** Eventos que podem ser o zero do eixo (seletor). */
const TIPOS_ZERO: TipoEvento[] = ['trip', 'partida', 'disturbio', 'abertura_real', 'disparo'];

export interface OpcaoZero {
  chave: string;
  rotulo: string;
  ms: number;
}

export function opcoesZero(a: AnaliseTrip): OpcaoZero[] {
  return a.eventos
    .filter((e) => TIPOS_ZERO.includes(e.tipo))
    .map((e) => ({ chave: e.chave, rotulo: e.tipo === 'disparo' ? 'disparo' : e.tipo === 'abertura_real' ? 'Abertura real' : e.rotulo, ms: e.ms }));
}

/** Chave do evento que a API escolheu como zero (TRIP → partida → disparo). */
export function chaveZeroPadrao(a: AnaliseTrip): string {
  if (a.zero.tipo === 'disparo' || !a.zero.canal) return 'disparo';
  return `${a.zero.tipo}:${a.zero.canal}`;
}

export function marcasDe(a: AnaliseTrip): MarcaEvento[] {
  const out: MarcaEvento[] = [];
  for (const e of a.eventos) {
    // Disparo no mesmo instante de outro evento não ganha tracejado próprio.
    if (e.tipo === 'disparo' && a.eventos.some((o) => o !== e && Math.abs(o.amostra - e.amostra) <= 1)) continue;
    out.push({ chave: e.chave, t: e.ms, rotulo: rotuloCurto(e), cor: COR_EVENTO[e.tipo] });
  }
  return out;
}

/**
 * Faixas: antes do evento (até o distúrbio), evento (distúrbio → abertura real), disjuntor aberto
 * (depois da abertura real). «Pré-falta / Falta» só quando o trip é de função de falta.
 */
export function faixasDe(a: AnaliseTrip, duracao: number, aberturaMs52: number | null): FaixaFundo[] {
  const ev = (tipo: TipoEvento) => a.eventos.find((e) => e.tipo === tipo)?.ms ?? null;
  const ini = ev('disturbio') ?? (a.zero.tipo !== 'disparo' ? a.zero.ms : null);
  const fim = ev('abertura_real') ?? aberturaMs52;
  const [antes, durante] = a.trip_por_falta ? ['Pré-falta', 'Falta'] : ['Antes do evento', 'Evento'];
  const out: FaixaFundo[] = [];
  if (ini != null) {
    out.push({ chave: 'antes', de: 0, ate: ini, rotulo: antes, cor: 'var(--osc-pre)' });
    out.push({ chave: 'evento', de: ini, ate: fim ?? duracao, rotulo: durante, cor: 'var(--osc-falta)' });
  }
  if (fim != null) out.push({ chave: 'aberto', de: fim, ate: duracao, rotulo: 'Disjuntor aberto', cor: 'var(--osc-aberto)' });
  return out;
}

export function mostrarSalto(a: AnaliseTrip): boolean {
  if (!a.salto) return false;
  return (a.zero.funcao ?? '').startsWith('78') || Math.abs(a.salto.graus) >= 2;
}

