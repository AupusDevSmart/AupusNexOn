import { useQuery } from '@tanstack/react-query';
import { api } from '@/config/api';

export type PeriodoCusto = 'dia' | 'mes' | 'ano';
export type Posto = 'ponta' | 'fora_ponta' | 'reservado' | 'unico';
export interface CustosHorario {
  energia_kwh: number;
  custo_total: number | null;
  linhas: Array<{ posto: Posto; kwh: number; tarifa: number | null; custo: number | null }>;
  aviso?: string;
  /** Só com `detalhe=1`: um item por 15 min com consumo; `em` em hora de Brasília («2026-12-24T17:15»). */
  detalhe?: Array<{ em: string; posto: Posto; kwh: number; tarifa: number | null; custo: number | null }>;
}
/** O que pedir à rota: um período do calendário ou uma janela em ISO (irrigação do pivô, NEXON-257; sem `fim` = até agora). */
export type ConsultaCusto = { periodo: PeriodoCusto; data?: string } | { periodo: 'intervalo'; inicio: string; fim?: string };

export async function lerCustosHorario(medidorId: string, consulta: ConsultaCusto, comDetalhe = false): Promise<CustosHorario | null> {
  const r = await api.get(`/equipamentos-dados/${medidorId}/custos-horario`, {
    params: { ...consulta, ...(comDetalhe ? { detalhe: 1 } : {}) },
    // Primeiro pedido do ano fecha os dias que faltam no resumo; depois sai guardado.
    ...(consulta.periodo === 'ano' || comDetalhe ? { timeout: 120_000 } : {}),
  });
  const b = r?.data as { data?: CustosHorario } | CustosHorario | null;
  return ((b && 'data' in b && b.data ? b.data : b) ?? null) as CustosHorario | null;
}

/** `GET /equipamentos-dados/:id/custos-horario`: kWh, tarifa com impostos e R$ por posto. */
export function useCustosHorario(medidorId: string, periodo: PeriodoCusto | ConsultaCusto, ativo: boolean) {
  const consulta: ConsultaCusto = typeof periodo === 'string' ? { periodo } : periodo;
  const andando = consulta.periodo === 'dia' || (consulta.periodo === 'intervalo' && !consulta.fim);
  return useQuery<CustosHorario | null>({
    queryKey: ['dj-custos-horario', medidorId, consulta],
    queryFn: () => lerCustosHorario(medidorId, consulta),
    enabled: ativo,
    staleTime: 60_000,
    refetchInterval: andando ? 60_000 : false,
    retry: false,
  });
}
