import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { TooltipProvider } from '@/components/ui/tooltip';
import { api } from '@/config/api';
import { useUserStore } from '@/store/useUserStore';
import { DisjuntorSheet } from '../DisjuntorSheet';

vi.mock('@/config/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('./GraficoMedicaoDJ', () => ({ GraficoMedicaoDJ: () => <div>grafico-medicao</div> }));
vi.mock('./GraficoFluxoDJ', () => ({ GraficoFluxoDJ: () => <div>grafico-completo</div> }));
vi.mock('@/features/historico-eventos/HistoricoEventosCard', () => ({ HistoricoEventosCard: () => <div>historico</div> }));

const bundle = (completo: boolean) => ({
  equipamento: { id: 'dj', nome: 'D4', tipo: 'DISJUNTOR' },
  scs: { habilitado: true, comando: completo, status: completo, medicao: 'pm' },
  pm: { equipamento_id: 'pm', nome: 'Power_Meter' },
  status_fonte: null, comandos: [], pm_hoje: { fp_min: null, pt_max_kw: null, corrente_max_a: 400, leituras: 1 },
});
const custos = { energia_kwh: 1240, custo_total: 890.5, linhas: [{ posto: 'ponta', kwh: 40, tarifa: 2.1, custo: 84 }, { posto: 'fora_ponta', kwh: 1200, tarifa: 0.67, custo: 806.5 }] };

function abrir({ completo = false, idadeMin = 0, erroCusto }: { completo?: boolean; idadeMin?: number; erroCusto?: number } = {}) {
  const em = new Date(Date.now() - idadeMin * 60_000).toISOString();
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url.includes('scs-bundle')) return Promise.resolve({ data: bundle(completo) }) as never;
    if (url.includes('custos-horario')) return (erroCusto ? Promise.reject({ response: { status: erroCusto } }) : Promise.resolve({ data: custos })) as never;
    if (url.includes('/fluxo')) return Promise.resolve({ data: { periodo: 'dia', pontos: [], totais: { consumida_kwh: 1240, injetada_kwh: 0 } } }) as never;
    if (url.includes('dados/atual')) {
      return Promise.resolve({ data: { dado: { timestamp_dados: em, created_at: em, dados: { Pt: -182000, Qt: 91300, St: 203680, Va: 202, Vb: 203, Vc: 200, Ia: 319, Ib: 0, Ic: 334, FPa: 0.88, FPb: 0.999, FPc: 0.91, Freq: 59.98 } } } }) as never;
    }
    return Promise.resolve({ data: null }) as never;
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><TooltipProvider><DisjuntorSheet equipamentoId="dj" onClose={() => {}} /></TooltipProvider></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('modal do DJ só com medição (NEXON-256)', () => {
  beforeEach(() => {
    const st = useUserStore.getState();
    useUserStore.setState({ capacidades: { ...st.capacidades, verValores: true } });
  });

  it('abre com Custo, Grandezas com sinal e selo; o «i» mostra o FP por fase', async () => {
    abrir();
    expect(await screen.findByText('Grandezas')).toBeTruthy();
    expect(await screen.findByText('R$ 890,50')).toBeTruthy();
    expect(await screen.findByText('−182,0 kW')).toBeTruthy();
    expect(screen.getByText('−0,89')).toBeTruthy();
    expect(screen.queryByText(/injetando|capacitivo/)).toBeNull();
    expect(screen.getAllByText(/^Online · há/).length).toBeGreaterThan(0);
    expect(screen.getByText('400 A')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fator de potência por fase' }));
    expect(screen.getByText('0,88')).toBeTruthy();
    expect(screen.queryByText('1,00')).toBeNull();
  });

  it('sem dados: selo no lugar do bloco âmbar', async () => {
    abrir({ idadeMin: 31 });
    expect((await screen.findAllByText(/^Sem dados há 31 min · /)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Sem dados novos há/)).toBeNull();
  });

  it('«Custos por horário» abre a tabela por posto', async () => {
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: /Custos por horário/ }));
    expect(await screen.findByText('Fora de ponta')).toBeTruthy();
    expect(screen.queryByText('Reservado')).toBeNull();
    expect(screen.getByText('a apurar')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ano' }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/equipamentos-dados/pm/custos-horario', expect.objectContaining({ params: { periodo: 'ano' } })));
  });

  it('sem permissão de R$: só a energia', async () => {
    abrir({ erroCusto: 403 });
    expect(await screen.findByText('1.240 kWh')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Custo')).toBeNull());
    expect(screen.queryByText('Custos por horário')).toBeNull();
  });

  it('DJ com comando/status continua no layout dele', async () => {
    abrir({ completo: true });
    expect(await screen.findByText('Potência')).toBeTruthy();
    expect(screen.getByText('Posição')).toBeTruthy();
    expect(screen.getByText('grafico-completo')).toBeTruthy();
    expect(await screen.findByText(/−?-182,0 kW · injetando/)).toBeTruthy();
    expect(screen.queryByText('Grandezas')).toBeNull();
  });
});
