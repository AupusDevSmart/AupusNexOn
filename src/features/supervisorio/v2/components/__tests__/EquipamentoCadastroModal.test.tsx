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
  comando: ['Abrir', 'Fechar', 'Reset da proteção'], status: ['Aberto', 'Fechado'], opcionais: [], medicao: [], prazo_retorno_s: 30, premarcar: true,
  alarme: [
    { codigo: 'trip', nome: 'Trip', evento: 'falha', oleo: false, sem_origem: true },
    { codigo: 'disjuntor_aberto', nome: 'Disjuntor com porta aberta', evento: 'alerta', oleo: false, sem_origem: false },
  ],
};
const nativosTR = {
  comando: [], status: ['Ventilação forçada ligada (se houver)'], opcionais: [], medicao: [], prazo_retorno_s: 30, premarcar: true,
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

const escolherDJ = async () => {
  abrir({ initialTipoId: 'dj' });
  await waitFor(() => expect(caixa(/^Possui SCS/)).toBeEnabled());
  fireEvent.click(caixa(/^Possui SCS/));
};

describe('EquipamentoCadastroModal — grupos de pontos (NEXON-250)', () => {
  it('Possui SCS mostra os grupos; marcar o grupo mostra os pontos já marcados e a seta recolhe', async () => {
    await escolherDJ();
    expect(screen.queryByRole('checkbox', { name: /^Falta de energia/ })).toBeNull();
    expect(caixa(/^Sem comunicação/)).toBeDisabled();
    expect(screen.queryByRole('checkbox', { name: 'Trip' })).toBeNull();
    fireEvent.click(caixa(/^Falha/));
    expect(caixa(/^Trip/)).toBeChecked();
    expect(screen.getByText('sem origem')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Recolher pontos de Falha' }));
    expect(screen.queryByRole('checkbox', { name: /^Trip/ })).toBeNull();
    expect(caixa(/^Falha/)).toBeChecked();
  });

  it('envia só o que ficou marcado, com o prazo do retorno', async () => {
    await escolherDJ();
    fireEvent.click(caixa(/^Operação · Comandos/));
    fireEvent.click(caixa(/^Fechar/));
    fireEvent.click(caixa(/^Falha/));
    fireEvent.click(screen.getByRole('button', { name: 'Criar e adicionar' }));
    await waitFor(() => expect(api.criarEquipamentoRapido).toHaveBeenCalled());
    expect(api.criarEquipamentoRapido.mock.calls[0][4]).toMatchObject({
      possui_scs: true, possui_medicao: false, scs_comando: true, scs_status: false, prazo_retorno_s: 30,
      pontos_comando: ['Abrir', 'Reset da proteção'], pontos_status: [], pontos_alarme: [{ nome: 'Trip', evento: 'falha' }],
    });
  });

  it('adicionar ponto no grupo; nome repetido em outro grupo não entra', async () => {
    await escolherDJ();
    fireEvent.click(caixa(/^Alerta/));
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ponto em Alerta' }));
    const nome = screen.getByLabelText('Nome do ponto de Alerta');
    fireEvent.change(nome, { target: { value: 'abrir' } });
    expect(screen.getByRole('button', { name: 'Adicionar' })).toBeDisabled();
    fireEvent.change(nome, { target: { value: 'Porta do painel' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    expect(caixa(/^Porta do painel/)).toBeChecked();
  });

  it('equipamento existente mantém o que tinha e abre com os grupos novos desmarcados', async () => {
    api.getCadastroUnifilar.mockResolvedValue({
      tipo_id: 'dj', tag: 'DJ-01', possui_scs: true, scs_comando: true, scs_status: false, pontos_nativos: nativosDJ,
      pontos_medicao: [], pontos_comando: ['Abrir'], pontos_status: [], pontos_alarme: [], prazo_retorno_s: 30,
    });
    abrir({ mode: 'edit', equipmentId: 'e1' });
    await waitFor(() => expect(caixa(/^Operação · Comandos/)).toBeChecked());
    for (const g of [/^Medição/, /^Operação · Estados/, /^Falha/, /^Alerta/]) expect(caixa(g)).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(api.editarCadastroUnifilar).toHaveBeenCalled());
    expect(api.editarCadastroUnifilar.mock.calls[0][1]).toMatchObject({ pontos_comando: ['Abrir'], pontos_alarme: [] });
  });

  it('trafo a seco não mostra nem envia ponto de óleo', async () => {
    api.getCadastroUnifilar.mockResolvedValue({
      tipo_id: 'tr', tag: 'TR-01', possui_scs: true, pontos_nativos: nativosTR, isolamento: 'seco',
      pontos_comando: [], pontos_status: [], pontos_alarme: [{ nome: 'Trip de temperatura', evento: 'falha', codigo: 'trip_temperatura' }],
    });
    abrir({ mode: 'edit', equipmentId: 'e2' });
    await waitFor(() => expect(caixa(/^Falha/)).toBeChecked());
    fireEvent.click(screen.getByRole('button', { name: 'Abrir pontos de Falha' }));
    expect(caixa(/^Trip de temperatura/)).toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /óleo/ })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /Comandos/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(api.editarCadastroUnifilar).toHaveBeenCalled());
    expect(api.editarCadastroUnifilar.mock.calls[0][1]).toMatchObject({ isolamento: 'seco', pontos_alarme: [{ nome: 'Trip de temperatura', evento: 'falha' }] });
  });
});
