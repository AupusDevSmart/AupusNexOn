import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, sonnerMockFactory } from '@/test-utils';
import type { IotDeviceModelo, IotDeviceTipo } from '@/services/iot-catalog.services';

// Mock dos hooks pra evitar QueryClientProvider e network real.
// Cada hook retorna shape minimo que o componente consome.
const mkTipo = (id: string, codigo: string, nome: string): IotDeviceTipo => ({
  id,
  codigo,
  nome,
  pontos: { ai: [], bi: [], bo: [] },
  created_at: '2026-05-22T10:00:00Z',
  updated_at: '2026-05-22T10:00:00Z',
});

const mkModelo = (
  id: string,
  tipo_id: string,
  fabricante: string,
  modelo: string,
): IotDeviceModelo => ({
  id,
  tipo_id,
  fabricante,
  modelo,
  protocolo: 'rtu',
  connection_note: null,
  mapeamento: { catalog_id: `${fabricante}-${modelo}`.toLowerCase() },
  created_at: '2026-05-22T10:00:00Z',
  updated_at: '2026-05-22T10:00:00Z',
});

const TIPOS: IotDeviceTipo[] = [
  mkTipo('t1', 'inversor_solar', 'Inversor Solar'),
  mkTipo('t2', 'medidor_energia', 'Medidor de Energia'),
];

// 20 modelos: 15 inversores (Sungrow + GoodWe + Huawei) + 5 medidores (CHINT).
// Garante mais de 1 pagina (PAGE_SIZE=15) e mistura de tipos pra filtrar.
const MODELOS: IotDeviceModelo[] = [
  ...Array.from({ length: 12 }, (_, i) =>
    mkModelo(`m-sg-${i}`, 't1', 'Sungrow', `SG${i + 1}CX`),
  ),
  mkModelo('m-gw', 't1', 'GoodWe', 'GW-MT'),
  mkModelo('m-hw', 't1', 'Huawei', 'SUN2000'),
  mkModelo('m-weg', 't1', 'WEG', 'SIW400'),
  ...Array.from({ length: 5 }, (_, i) =>
    mkModelo(`m-md-${i}`, 't2', 'CHINT', `PD${600 + i}`),
  ),
];

// Mock dos hooks ANTES de importar o componente.
vi.mock('@/hooks/useIotCatalog', () => ({
  useIotDeviceTipos: () => ({ data: TIPOS, isLoading: false }),
  useIotDeviceModelos: () => ({ data: MODELOS, isLoading: false }),
  useRemoveIotDeviceTipo: () => ({ mutateAsync: vi.fn() }),
  useRemoveIotDeviceModelo: () => ({ mutateAsync: vi.fn() }),
  useDuplicateIotDeviceModelo: () => ({ mutateAsync: vi.fn() }),
}));

// Modais como stubs — nao testamos eles aqui, so a pagina.
vi.mock('./TipoFormModal', () => ({
  TipoFormModal: () => <div data-testid="tipo-modal" />,
}));
vi.mock('./ModeloFormModal', () => ({
  ModeloFormModal: () => <div data-testid="modelo-modal" />,
}));

// sonner toast: factory do test-utils.
vi.mock('sonner', () => sonnerMockFactory());

// Importa o componente DEPOIS dos mocks (vi.mock eh hoisted, entao OK qualquer ordem).
import { IotCatalogPage } from './IotCatalogPage';

// A BaseTable desenha a tabela (desktop) e os cartoes (celular) ao mesmo tempo;
// no jsdom as duas existem, entao as contagens olham so a tabela.
const tabela = () => within(screen.getByRole('table'));

describe('IotCatalogPage', () => {
  // A tela lembra busca, filtro, página e aba no localStorage (useEstadoLembrado, 19/10/2026):
  // sem limpar, a busca "goodwe" do primeiro teste ficava para os seguintes
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('1. filtro de texto reduz a tabela a modelos que casam com a busca', async () => {
    const user = userEvent.setup();
    renderWithProviders(<IotCatalogPage />);

    // Por default abre na aba "Modelos". Sungrow tem 12, todos cabem na pagina 1.
    expect(tabela().getAllByText('Sungrow').length).toBeGreaterThan(0);

    const search = screen.getByPlaceholderText(/Buscar por fabricante ou modelo/i);
    await user.type(search, 'goodwe');

    // Apos filtro: so 1 modelo (GoodWe GW-MT).
    expect(tabela().getByText('GoodWe')).toBeInTheDocument();
    expect(tabela().getAllByRole('row')).toHaveLength(2); // cabecalho + 1 linha
    // Outros fabricantes nao aparecem mais (nem na tabela nem nos cartoes).
    expect(screen.queryByText('Sungrow')).not.toBeInTheDocument();
    expect(screen.queryByText('CHINT')).not.toBeInTheDocument();
  });

  it('2. filtro por tipo (dropdown) limita aos modelos do tipo escolhido', async () => {
    const user = userEvent.setup();
    renderWithProviders(<IotCatalogPage />);

    // Ha dois combobox: o filtro de tipo e o "Itens por pagina" do rodape.
    const tipoSelect = screen
      .getAllByRole('combobox')
      .find((c) => c.getAttribute('aria-label') !== 'Itens por página');
    expect(tipoSelect).toBeDefined();
    await user.click(tipoSelect!);

    const option = await screen.findByRole('option', { name: /Medidor de Energia/i });
    await user.click(option);

    // Apos filtro: so os 5 CHINT; Sungrow/GoodWe nao.
    expect(tabela().getAllByText('CHINT')).toHaveLength(5);
    expect(screen.queryByText('Sungrow')).not.toBeInTheDocument();
    expect(screen.queryByText('GoodWe')).not.toBeInTheDocument();
  });

  it('3. paginacao: pagina 1 mostra 15 itens, navegar pra pagina 2 mostra os restantes', async () => {
    const user = userEvent.setup();
    // O padrão é 50 por página (NEXON-158); a URL pede 15 para ter 2 páginas.
    renderWithProviders(<IotCatalogPage />, { initialRoute: '/?limit=15' });

    // 15 por pagina: "Mostrando 1 a 15 de 20 resultados".
    const rodape = () => screen.getByText(/Mostrando/);
    expect(rodape()).toHaveTextContent(/Mostrando\s*1\s*a\s*15\s*de\s*20\s*resultados/);
    expect(tabela().getAllByRole('row')).toHaveLength(16); // cabecalho + 15

    // Sungrow tem 12 modelos — todos na pagina 1.
    expect(tabela().getAllByText('Sungrow')).toHaveLength(12);

    // Botao "proxima pagina" (chevron-right do rodape).
    const nextBtn = screen.getAllByRole('button').find(
      (b) => b.querySelector('svg.lucide-chevron-right'),
    );
    expect(nextBtn).toBeDefined();
    await user.click(nextBtn!);

    // Pagina 2: os 5 restantes (16-20), todos CHINT.
    expect(rodape()).toHaveTextContent(/Mostrando\s*16\s*a\s*20\s*de\s*20\s*resultados/);
    expect(tabela().getAllByRole('row')).toHaveLength(6);
    expect(screen.queryByText('Sungrow')).not.toBeInTheDocument();
    expect(tabela().getAllByText('CHINT')).toHaveLength(5);
  });
});
