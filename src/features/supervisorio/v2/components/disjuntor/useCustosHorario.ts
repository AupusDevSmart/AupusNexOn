import { useQuery } from '@tanstack/react-query';
import { api } from '@/config/api';

export type PeriodoCusto = 'dia' | 'mes' | 'ano';
export type Posto = 'ponta' | 'fora_ponta' | 'reservado' | 'unico';
export interface CustosHorario {
  energia_kwh: number;
  custo_total: number | null;
  linhas: Array<{ posto: Posto; kwh: number; tarifa: number | null; custo: number | null }>;
  aviso?: string;
}

/** `GET /equipamentos-dados/:id/custos-horario`: kWh, tarifa com impostos e R$ por posto. */
export function useCustosHorario(medidorId: string, periodo: PeriodoCusto, ativo: boolean) {
  return useQuery<CustosHorario | null>({
    queryKey: ['dj-custos-horario', medidorId, periodo],
    queryFn: async () => {
      const r = await api.get(`/equipamentos-dados/${medidorId}/custos-horario`, {
        params: { periodo },
        // Primeiro pedido do ano fecha os dias que faltam no resumo; depois sai guardado.
        ...(periodo === 'ano' ? { timeout: 120_000 } : {}),
      });
      const b = r?.data as { data?: CustosHorario } | CustosHorario | null;
      return ((b && 'data' in b && b.data ? b.data : b) ?? null) as CustosHorario | null;
    },
    enabled: ativo,
    staleTime: 60_000,
    refetchInterval: periodo === 'dia' ? 60_000 : false,
    retry: false,
  });
}
