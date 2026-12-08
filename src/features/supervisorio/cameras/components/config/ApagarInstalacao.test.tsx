import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, sonnerMockFactory } from '@/test-utils';
import { CamerasService } from '../../services/cameras.service';
import type { Agente } from '../../types';
import { ApagarInstalacao } from './ApagarInstalacao';

vi.mock('sonner', () => sonnerMockFactory());
vi.mock('../../services/cameras.service', () => ({ CamerasService: { apagarInstalacao: vi.fn() } }));

const AGENTE: Agente = {
  id: 'ag1',
  unidade_id: 'u1',
  nome: 'Pi Usina X',
  versao: '0.4.5',
  host: 'nexon-cam',
  ultimo_contato_em: null,
  cameras: 3,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

describe('ApagarInstalacao (NEXON-179)', () => {
  beforeEach(() => vi.mocked(CamerasService.apagarInstalacao).mockReset());

  it('só libera depois de digitar o nome do aparelho e manda o nome para a API', async () => {
    vi.mocked(CamerasService.apagarInstalacao).mockResolvedValue({ apagado: true, cameras: 3, eventos: 10, comandos: 0, descobertas: 1, arquivos: 13 });
    renderWithProviders(<ApagarInstalacao agente={AGENTE} />);
    await userEvent.click(screen.getByRole('button', { name: 'Apagar instalação' }));
    expect(screen.getByText(/as 3 câmeras ligadas a ele/)).toBeInTheDocument();
    const confirmar = screen.getAllByRole('button', { name: 'Apagar instalação' }).at(-1)!;
    expect(confirmar).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Para confirmar/), 'Pi Usina');
    expect(confirmar).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Para confirmar/), ' x');
    expect(confirmar).toBeEnabled();
    await userEvent.click(confirmar);
    await waitFor(() => expect(CamerasService.apagarInstalacao).toHaveBeenCalledWith('ag1', 'Pi Usina x'));
  });

  it('cancelar não apaga', async () => {
    renderWithProviders(<ApagarInstalacao agente={AGENTE} />);
    await userEvent.click(screen.getByRole('button', { name: 'Apagar instalação' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(CamerasService.apagarInstalacao).not.toHaveBeenCalled();
  });
});
