import { useQuery } from '@tanstack/react-query';
import { api } from '@/config/api';

/** Leitura e formatação do `GET /equipamentos-dados/:id/fluxo`, comum aos gráficos do DJ. */

export type PeriodoFluxo = 'dia' | 'semana' | 'mes';
export interface PontoFluxo { em: string; consumida_kw: number | null; injetada_kw: number | null }
export interface DiaFluxo { dia: string; consumida_kwh: number | null; injetada_kwh: number | null }
export interface Totais { consumida_kwh: number | null; injetada_kwh: number | null }
export interface RespostaFluxo { periodo: PeriodoFluxo; inicio: string; fim: string; pontos?: PontoFluxo[]; dias?: DiaFluxo[]; totais?: Totais | null }

export const pad2 = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** "YYYY-MM-DD" → meia-noite local (o `new Date('YYYY-MM-DD')` cairia em UTC). */
export const diaLocal = (s: string) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
export const numOuNull = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Number(v)));
export const semPonto = (s: string) => s.replace('.', '');
export const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Número pt-BR sem "-0": tudo abaixo de meia casa decimal vira 0 positivo. */
export function numBr(v: number | null | undefined, casas = 1): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const x = Math.abs(v) < 0.5 / 10 ** casas ? 0 : v;
  return x.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}
/** Rótulo do eixo Y: inteiro sem casa, demais com uma (kW) ou nenhuma acima de 100. */
export const rotuloEixo = (u: string) => (v: number) => {
  const x = Math.abs(v) < 1e-6 ? 0 : v;
  return `${numBr(x, Number.isInteger(x) || Math.abs(x) >= 100 ? 0 : 1)} ${u}`;
};
export const kwh = (v: number | null | undefined) => (v == null ? '—' : `${numBr(v, Math.abs(v) >= 100 ? 0 : 1)} kWh`);

export function useFluxo(id: string | null | undefined, periodo: PeriodoFluxo, data: string, ativo: boolean) {
  return useQuery<RespostaFluxo | null>({
    queryKey: ['dj-fluxo', id?.trim(), periodo, data],
    queryFn: async () => {
      const r = await api.get(`/equipamentos-dados/${id!.trim()}/fluxo`, { params: { periodo, data } });
      const b = r?.data as { data?: unknown } | RespostaFluxo | null;
      return ((b && 'data' in b && b.data && typeof b.data === 'object' ? b.data : b) ?? null) as RespostaFluxo | null;
    },
    enabled: ativo && !!id?.trim(),
    // Hoje acompanha o dia (ponto novo a cada 5 min); semana e mês mudam pouco.
    refetchInterval: periodo === 'dia' ? 60_000 : false,
    staleTime: 30_000,
  });
}
