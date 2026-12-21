import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test-utils/render';
import { EquipamentoCadastroModal } from '../EquipamentoCadastroModal';

const api = vi.hoisted(() => ({
  tiposUnifilar: vi.fn(), proximaTag: vi.fn(), criarEquipamentoRapido: vi.fn(),
  getCadastroUnifilar: vi.fn(), editarCadastroUnifilar: vi.fn(),
}));
vi.mock('@/services/equipamentos.services', () => ({ equipamentosApi: api }));

const nativosDJ = {
  comando: ['Abrir', 'Fechar', 'Reset da proteção'], status: ['Aberto', 'Fechado'], opcionais: [], automaticos: [], premarcar: true,
  alarme: [
    { codigo: 'trip', nome: 'Trip', evento: 'falha', oleo: false, sem_origem: true },
    { codigo: 'mola_descarregada', nome: 'Mola descarregada', evento: 'alerta', oleo: false, sem_origem: false },
  ],
};
const nativosTR = {
  comando: [], status: ['Ventilação forçada ligada (se houver)'], opcionais: [], automaticos: [], premarcar: true,
  alarme: [
    { codigo: 'trip_temperatura', nome: 'Trip de temperatura', evento: 'falha', oleo: false },
    { codigo: 'trip_oleo', nome: 'Trip de óleo', evento: 'falha', oleo: true },
  ],
};
const TIPOS = [
  { id: 'dj', codigo: 'DISJUNTOR', nome: 'Disjuntor', sigla: 'DJ', pontos_nativos: nativosDJ },
  { id: 'tr', codigo: 'TRANSFORMADOR', nome: 'Transformador', sigla: 'TR', pontos_nativos: nativosTR },
];
const caixa = (nome: RegExp) => screen.getByRole('checkbox', { name: nome });
const abrir = (p: Record<string, unknown>) =>
  renderWithProviders(<EquipamentoCadastroModal open onClose={vi.fn()} unidadeId="u1" mode="create" {...p} />);

beforeEach(() => {
  vi.clearAllMocks();
  api.tiposUnifilar.mockResolvedValue(TIPOS);
  api.proximaTag.mockResolvedValue({ sigla: 'X', tag: 'X-01' });
  api.criarEquipamentoRapido.mockResolvedValue({ data: {} });
  api.editarCadastroUnifilar.mockResolvedValue({});
});

describe('EquipamentoCadastroModal — grupo Alarmes', () => {
  it('cadastro novo já vem com os pontos do tipo marcados e envia o evento de cada um', async () => {
    abrir({ initialTipoId: 'dj' });
    await waitFor(() => expect(caixa(/^Trip/)).toBeChecked());
    expect(caixa(/^Reset da proteção/)).toBeChecked();
    expect(screen.getByText('Evento: Falha')).toBeInTheDocument();
    expect(screen.getByText('Evento: Sem comunicação')).toBeInTheDocument();
    fireEvent.click(caixa(/^Mola descarregada/));
    fireEvent.click(screen.getByRole('button', { name: 'Criar e adicionar' }));
    await waitFor(() => expect(api.criarEquipamentoRapido).toHaveBeenCalled());
    expect(api.criarEquipamentoRapido.mock.calls[0][4]).toMatchObject({
      possui_scs: true, scs_comando: true, scs_status: true, pontos_alarme: [{ nome: 'Trip', evento: 'falha' }],
    });
  });

  it('equipamento existente abre com os alarmes desmarcados e avisa o que está sem origem', async () => {
    api.getCadastroUnifilar.mockResolvedValue({
      tipo_id: 'dj', tag: 'DJ-01', possui_scs: true, scs_comando: false, scs_status: false, pontos_nativos: nativosDJ,
      pontos_comando: [], pontos_status: [], pontos_alarme: [],
    });
    abrir({ mode: 'edit', equipmentId: 'e1' });
    await waitFor(() => expect(caixa(/^Alarmes/)).not.toBeChecked());
    fireEvent.click(caixa(/^Alarmes/));
    expect(caixa(/^Trip/)).not.toBeChecked();
    fireEvent.click(caixa(/^Mola descarregada/));
    expect(screen.queryByText('sem origem')).toBeNull();
    fireEvent.click(caixa(/^Trip/));
    expect(screen.getByText('sem origem')).toBeInTheDocument();
  });

  it('ponto digitado só entra com o evento escolhido', async () => {
    abrir({ initialTipoId: 'dj' });
    await waitFor(() => expect(caixa(/^Trip/)).toBeChecked());
    fireEvent.change(screen.getByLabelText('Nome do ponto de alarme'), { target: { value: 'Porta aberta' } });
    const botoes = screen.getAllByRole('button', { name: 'Adicionar' });
    expect(botoes[botoes.length - 1]).toBeDisabled();
  });

  it('trafo a seco não mostra nem envia ponto de óleo', async () => {
    api.getCadastroUnifilar.mockResolvedValue({
      tipo_id: 'tr', tag: 'TR-01', possui_scs: true, pontos_nativos: nativosTR, isolamento: 'seco',
      pontos_comando: [], pontos_status: [], pontos_alarme: [{ nome: 'Trip de temperatura', evento: 'falha', codigo: 'trip_temperatura' }],
    });
    abrir({ mode: 'edit', equipmentId: 'e2' });
    await waitFor(() => expect(caixa(/^Trip de temperatura/)).toBeChecked());
    expect(screen.queryByRole('checkbox', { name: /óleo/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(api.editarCadastroUnifilar).toHaveBeenCalled());
    expect(api.editarCadastroUnifilar.mock.calls[0][1]).toMatchObject({
      isolamento: 'seco', pontos_alarme: [{ nome: 'Trip de temperatura', evento: 'falha' }],
    });
  });
});
