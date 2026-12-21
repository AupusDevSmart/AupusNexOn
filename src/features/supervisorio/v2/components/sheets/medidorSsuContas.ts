/**
 * Modal do Medidor da Concessionária (SSU), NEXON-246 — tipos da API e textos da tela.
 * As contas vêm prontas da API: contrato em aupus-nexon-api/docs/MEDIDOR-SSU.md.
 */
import type { EventoHistorico } from '@/services/historico-eventos.services';

export type Natureza = 'ind' | 'cap';
export type Situacao = 'normal' | 'atencao' | 'alerta' | 'alarme';
export type PeriodoSsu = 'hoje' | 'semana' | 'mes' | 'ano';

export interface SsuAoVivo {
  agora: string;
  fonte: 'minuto' | 'bloco';
  comunicacao: { online: boolean; ultima_leitura: string | null };
  contratadas: { carga_kw: number | null; geracao_kw: number | null };
  intervalo: null | { inicio: string; fim: string; fecha_em: string; ultimo_kw: number | null; media_kw: number | null; projecao_kw: number | null };
  demanda: {
    sentido: 'carga' | 'geracao'; contratada_kw: number | null; tolerancia_pct: number; tolerancia_kw: number | null;
    pct: number | null; pct_projecao: number | null; situacao: Situacao;
  };
  grandezas: {
    potencia_kw: number | null; reativo_kvar: number | null;
    fp_atual: null | { valor: number; natureza: Natureza };
    fp_apurado: null | { valor: number; natureza: Natureza; inicio: string; fim: string };
  };
  avisos: Array<{ tipo: 'alerta' | 'alarme'; texto: string }>;
}

export interface LinhaPosto { posto: string; nome: string; consumida_kwh: number | null; injetada_kwh: number | null }
export type Maximo = null | { valor: number; em: string };
export interface SsuMes {
  ciclo: { referencia: string; inicio: string; total: LinhaPosto; postos: LinhaPosto[] };
  maximos: { demanda_pos: Maximo; demanda_neg: Maximo; reativo_pos: Maximo; reativo_neg: Maximo; fp_ind: Maximo; fp_cap: Maximo };
}

export interface PontoSsu { em: string; kw: number | null }
export interface ItemSsu { chave: string; rotulo: string; consumida_kwh: number | null; injetada_kwh: number | null }
export interface SsuAnalise {
  periodo: PeriodoSsu; inicio: string; fim: string;
  passo_min?: number; contratadas?: SsuAoVivo['contratadas']; pontos?: PontoSsu[]; itens?: ItemSsu[];
}

const TZ = 'America/Sao_Paulo';
const num = (v: number, casas: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

/** "+206,2" / "−301,0"; o que arredonda para zero fica sem sinal; sem dado = "—". */
export function comSinal(v: number | null | undefined, casas = 1): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const t = num(Math.abs(v), casas);
  return /[1-9]/.test(t) ? `${v < 0 ? '−' : '+'}${t}` : t;
}

export const kwhTxt = (v: number | null | undefined) => (v == null ? '—' : num(v, v >= 100 ? 0 : 1));
export const mwhTxt = (kwh: number | null | undefined) => (kwh == null ? '—' : num(kwh / 1000, 2));

/** FP com 2 casas; 3 quando 2 dariam "1,00" sem ser 1. */
export function fpTxt(v: number): string {
  const duas = num(v, 2);
  return duas === '1,00' && v < 0.9995 ? num(v, 3) : duas;
}

/** "Restam 8 min"; abaixo de 1 min, "Restam 42 s". */
export function restam(ms: number): string {
  const seg = Math.max(0, Math.ceil(ms / 1000));
  return seg >= 60 ? `Restam ${Math.ceil(seg / 60)} min` : `Restam ${seg} s`;
}

export function haQuanto(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'há menos de 1 min';
  if (min < 60) return `há ${min} min`;
  if (min < 1440) return `há ${Math.floor(min / 60)} h`;
  const d = Math.floor(min / 1440);
  return `há ${d} ${d === 1 ? 'dia' : 'dias'}`;
}

export const horaBr = (iso: string | number) => new Date(iso).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
export const dataHoraBr = (iso: string) => `${new Date(iso).toLocaleDateString('pt-BR', { timeZone: TZ })} às ${horaBr(iso)}`;

/** "2026-12" → "dezembro de 2026". */
export function mesReferencia(ref: string): string {
  const [a, m] = ref.split('-').map(Number);
  return new Date(a, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

/** Classificação da linha do Histórico no modal. */
export function classeEvento(e: Pick<EventoHistorico, 'marcador' | 'criticidade'>): 'Normal' | 'Alerta' | 'Alarme' {
  if (e.marcador === 'erro' || e.criticidade === 'alta') return 'Alarme';
  if (e.marcador === 'alerta' || e.criticidade === 'media') return 'Alerta';
  return 'Normal';
}

/** Trechos contínuos da curva: distância maior que 2 passos quebra a linha (sem leitura não é zero). */
export function trechos(pontos: PontoSsu[], passoMin: number): Array<Array<{ t: number; kw: number }>> {
  const out: Array<Array<{ t: number; kw: number }>> = [];
  for (const p of pontos) {
    if (p.kw == null) continue;
    const t = Date.parse(p.em);
    const ult = out[out.length - 1];
    const ant = ult?.[ult.length - 1];
    if (ant && t - ant.t <= 2 * passoMin * 60_000) ult.push({ t, kw: p.kw });
    else out.push([{ t, kw: p.kw }]);
  }
  return out;
}

/** Marcas "redondas" do eixo (1, 2 ou 5 × 10ⁿ), sempre passando pelo zero. */
export function marcas(min: number, max: number, alvo = 4): number[] {
  const bruto = (max - min) / alvo;
  if (!(bruto > 0)) return [0];
  const base = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 5, 10].map((k) => k * base).find((p) => p >= bruto) ?? 10 * base;
  const out: number[] = [];
  for (let k = Math.ceil(min / passo); k * passo <= max + 1e-9; k++) out.push(k * passo + 0);
  return out;
}
