import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { renderWithProviders, sonnerMockFactory } from '@/test-utils';
import { CamerasService } from '../services/cameras.service';
import type { Camera, CameraEvento, ResumoCameras } from '../types';
import { chaveHoje, deslocarDia, rotuloDia } from '../utils/agrupar-por-dia';
import { CamerasTab } from './CamerasTab';

vi.mock('sonner', () => sonnerMockFactory());

// Capacidades mutáveis por teste; o store real tem `persist` e pede localStorage.
const capacidades = { comandar: true, cadastroTecnico: true, configOperacional: true };
vi.mock('@/store/useUserStore', () => ({
  useUserStore: (seletor: (s: { capacidades: typeof capacidades; user: { id: string } }) => unknown) =>
    seletor({ capacidades, user: { id: 'u1' } }),
}));

vi.mock('../services/cameras.service', () => ({
  CamerasService: {
    marcarLido: vi.fn(() => Promise.resolve()),
    marcarTodosLidos: vi.fn(() => Promise.resolve()),
    armar: vi.fn(),
    acionar: vi.fn(),
    foto: vi.fn(),
    pedirTrecho: vi.fn(() => new Promise(() => undefined)),
    trecho: vi.fn(),
  },
}));

const camerasMock = vi.fn();
const resumoMock = vi.fn();
const eventosMock = vi.fn();
vi.mock('../hooks/useCamerasUnidade', () => ({ useCamerasUnidade: () => camerasMock() }));
vi.mock('../hooks/useResumoCameras', () => ({ useResumoCameras: () => resumoMock() }));
vi.mock('../hooks/useEventosCameras', () => ({ useEventosCameras: () => eventosMock() }));
vi.mock('../hooks/useTokenMidia', () => ({
  useTokenMidia: () => ({ token: 'tok', carregando: false, erro: false, url: (c: string | null) => c, renovar: vi.fn() }),
}));
// Player e sheet têm cadeias próprias de hooks; aqui só interessa a aba.
vi.mock('./PlayerHls', () => ({ PlayerHls: () => <div data-testid="player">player</div> }));
vi.mock('./ConfigCamerasSheet', () => ({ ConfigCamerasSheet: () => null }));
vi.mock('../hooks/useConfigCameras', () => ({
  useAgentesCameras: () => ({ data: [] }),
  useConfigCameras: () => ({ data: undefined }),
  useDescobertasAgentes: () => descobertasMock(),
}));
const descobertasMock = vi.fn(() => ({ itens: [] as unknown[], carregando: false }));

const hoje = chaveHoje();
const ontem = deslocarDia(hoje, -1);
const isoHoje = (h: string) => new Date(`${hoje}T${h}:00-03:00`).toISOString();
const isoOntem = (h: string) => new Date(`${ontem}T${h}:00-03:00`).toISOString();

function camera(parcial: Partial<Camera> & Pick<Camera, 'id' | 'nome'>): Camera {
  return {
    unidade_id: 'u',
    planta_id: 'p',
    agente_id: 'a1',
    equipamento_id: null,
    fabricante: 'intelbras',
    modelo: null,
    ip: '192.168.0.10',
    porta_rtsp: 554,
    porta_http: 80,
    usuario: 'admin',
    canal: 1,
    ativa: true,
    ordem: 1,
    status: 'online',
    status_em: null,
    ultimo_contato_em: null,
    miniatura_url: null,
    miniatura_em: null,
    nao_lidos: 0,
    ultimo_alerta_em: null,
    stream: { continuo: false, transcodificar: false, publicando: false, caminho: `cam-${parcial.id}` },
    analise: { ativa: true, sensibilidade: 50, area_minima_pct: 0.5, fps_analise: 4, classificar: true, classes_alerta: ['pessoa', 'veiculo'], clipe_s: 12, zonas: [] },
    created_at: isoHoje('00:00'),
    updated_at: isoHoje('00:00'),
    ...parcial,
  };
}

function evento(parcial: Partial<CameraEvento> & Pick<CameraEvento, 'id' | 'camera_id' | 'camera_nome' | 'tipo' | 'inicio_em'>): CameraEvento {
  return {
    unidade_id: 'u',
    titulo: '',
    fim_em: null,
    confianca: 0.9,
    armado: true,
    alerta: true,
    descartado: false,
    motivo_descarte: null,
    snapshot_url: '/api/v1/cameras/eventos/x/snapshot',
    clipe_url: null,
    lido_em: null,
    lido_por_nome: null,
    chamado_id: null,
    chamado_numero: null,
    dados: null,
    created_at: parcial.inicio_em,
    ...parcial,
  };
}

const CAMERAS: Camera[] = [
  camera({ id: 'cab', nome: 'Cabine / SSU', nao_lidos: 2, ordem: 1 }),
  camera({ id: 'por', nome: 'Portão', ordem: 2 }),
  camera({ id: 'iv3', nome: 'Arranjo IV3', status: 'offline', status_em: isoHoje('05:30'), ordem: 3 }),
];

const EVENTOS: CameraEvento[] = [
  evento({ id: 'e1', camera_id: 'cab', camera_nome: 'Cabine / SSU', tipo: 'pessoa', inicio_em: isoHoje('05:12'), chamado_numero: 412 }),
  evento({ id: 'e2', camera_id: 'cab', camera_nome: 'Cabine / SSU', tipo: 'pessoa', inicio_em: isoHoje('05:11') }),
  evento({ id: 'e5', camera_id: 'por', camera_nome: 'Portão', tipo: 'veiculo', inicio_em: isoOntem('19:46'), lido_em: isoOntem('20:00') }),
];

const RESUMO: ResumoCameras = {
  total: 6,
  online: 5,
  offline: 1,
  armado: true,
  armado_ate: isoHoje('06:30'),
  armamento_modo: 'agenda',
  nao_lidos: 3,
  ultimo_alerta: EVENTOS[0],
  noite: { inicio: null, alertas: 1, descartados: 14 },
  sem_sinal: [{ camera_id: 'iv3', camera_nome: 'Arranjo IV3', desde: isoHoje('05:30') }],
  comandos: { refletor: true, sirene: false },
};

const RESUMO_VAZIO: ResumoCameras = { ...RESUMO, total: 0, online: 0, offline: 0, armado: false, armado_ate: null, nao_lidos: 0, ultimo_alerta: null, noite: null, sem_sinal: [], comandos: { refletor: false, sirene: false } };

function pronto<T>(data: T) {
  return { data, isPending: false, isError: false, error: null, refetch: vi.fn() };
}

/** Mostra a busca atual da URL para conferir o que a aba escreveu nela. */
function Busca() {
  return <output data-testid="busca">{useLocation().search}</output>;
}

function render(initialRoute = '/') {
  return renderWithProviders(
    <TooltipProvider>
      <CamerasTab unidadeId="u" unidadeNome="UFV Aupus II" />
      <Busca />
    </TooltipProvider>,
    { initialRoute },
  );
}

describe('CamerasTab', () => {
  beforeEach(() => {
    capacidades.comandar = true;
    capacidades.cadastroTecnico = true;
    capacidades.configOperacional = true;
    camerasMock.mockReturnValue(pronto(CAMERAS));
    resumoMock.mockReturnValue(pronto(RESUMO));
    eventosMock.mockReturnValue(pronto({ data: EVENTOS, pagination: { page: 1, limit: 50, total: 3, totalPages: 1 } }));
    vi.mocked(CamerasService.marcarLido).mockClear();
  });

  it('mostra o esqueleto enquanto carrega', () => {
    camerasMock.mockReturnValue({ data: undefined, isPending: true, isError: false, error: null, refetch: vi.fn() });
    render();
    expect(screen.getByRole('status', { name: 'Carregando câmeras' })).toBeInTheDocument();
  });

  it('estado vazio com botão de cadastro só para cadastro técnico', () => {
    camerasMock.mockReturnValue(pronto([]));
    resumoMock.mockReturnValue(pronto(RESUMO_VAZIO));
    // Sem câmera, a aba vira o tutorial de ligação (NEXON-88); o atalho de cadastro é só do cadastro técnico.
    const { unmount } = render();
    expect(screen.getByRole('heading', { name: /Ligue as câmeras de UFV Aupus II/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Instalar Raspberry' })).toBeInTheDocument();
    unmount();

    capacidades.cadastroTecnico = false;
    const segundo = render();
    expect(screen.getByRole('heading', { name: /Ligue as câmeras/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Instalar Raspberry' })).not.toBeInTheDocument();
    segundo.unmount();

    // Quem não cadastra nem configura (proprietário) vê só a explicação.
    capacidades.configOperacional = false;
    render();
    expect(screen.getByText('Nenhuma câmera nesta usina')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Ligue as câmeras/ })).not.toBeInTheDocument();
    capacidades.cadastroTecnico = true;
    capacidades.configOperacional = true;
  });

  it('faixa de status, comandos e grade seguem o contrato', async () => {
    const usuario = userEvent.setup();
    render();
    expect(screen.getByText('Armado pela agenda até 06:30')).toBeInTheDocument();
    expect(screen.getByText(/5 de 6 online/)).toBeInTheDocument();
    expect(screen.getByText('· 1 sem sinal')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /3\s*não vistos/ })).toBeInTheDocument();
    expect(screen.getByText('Noite: 1 intrusão, 14 movimentos descartados. Arranjo IV3 sem sinal desde 05:30.')).toBeInTheDocument();

    // Refletor tem ponto configurado; sirene não. Armado → "Desarmar", com confirmação.
    expect(screen.getByRole('button', { name: 'Refletores' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sirene' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Configurar câmeras' })).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Desarmar' }));
    const dialogo = screen.getByRole('alertdialog', { name: 'Desarmar as câmeras?' });
    expect(CamerasService.armar).not.toHaveBeenCalled();
    vi.mocked(CamerasService.armar).mockResolvedValue({ ...RESUMO, armado: false, armado_ate: null });
    await usuario.click(within(dialogo).getByRole('button', { name: 'Desarmar' }));
    expect(CamerasService.armar).toHaveBeenCalledWith('u', { armado: false });

    const grade = screen.getByRole('region', { name: 'Câmeras da usina' });
    expect(within(grade).getByRole('button', { name: 'Cabine / SSU — online, 2 eventos não vistos' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(grade).getByRole('button', { name: 'Portão — online' })).toBeInTheDocument();
    expect(within(grade).getByRole('button', { name: 'Arranjo IV3 — sem sinal' })).toBeInTheDocument();
  });

  it('sem capacidade de comandar, os comandos somem e a tela segue visível', () => {
    capacidades.comandar = false;
    capacidades.cadastroTecnico = false;
    capacidades.configOperacional = false;
    render();
    expect(screen.getByText('Armado pela agenda até 06:30')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refletores' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Desarmar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Configurar câmeras' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tirar foto agora' })).not.toBeInTheDocument();
  });

  it('abre na primeira câmera, ao vivo, e trocar de câmera troca o player', async () => {
    const usuario = userEvent.setup();
    render();
    const player = screen.getByRole('region', { name: 'Câmera' });
    expect(within(player).getByRole('heading', { level: 2, name: 'Cabine / SSU' })).toBeInTheDocument();
    expect(within(player).getByText('Ao vivo')).toBeInTheDocument();
    expect(screen.getByTestId('player')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tirar foto agora' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tela cheia' })).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Arranjo IV3 — sem sinal' }));
    expect(within(player).getByRole('heading', { level: 2, name: 'Arranjo IV3' })).toBeInTheDocument();
    expect(within(player).getByText(/Sem sinal desde 05:30/)).toBeInTheDocument();
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
  });

  it('eventos ao lado: agrupa por dia, abre no player, marca visto e volta ao vivo', async () => {
    const usuario = userEvent.setup();
    render();
    const painel = screen.getByRole('region', { name: 'Eventos' });
    expect(within(painel).getByRole('region', { name: rotuloDia(hoje) })).toBeInTheDocument();
    const grupoOntem = within(painel).getByRole('region', { name: rotuloDia(ontem) });
    expect(within(grupoOntem).getByRole('button', { name: /^Veículo detectado · Portão · / })).toBeInTheDocument();

    const grupoHoje = within(painel).getByRole('region', { name: rotuloDia(hoje) });
    await usuario.click(within(grupoHoje).getByRole('button', { name: /^Pessoa detectada · Cabine \/ SSU · 05:12/ }));

    const player = screen.getByRole('region', { name: 'Câmera' });
    expect(within(player).getByText('Pessoa')).toBeInTheDocument();
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
    expect(CamerasService.marcarLido).toHaveBeenCalledWith('e1');

    // Anterior/próximo andam na lista; o primeiro não tem "mais novo".
    expect(screen.getByRole('button', { name: 'Evento mais novo' })).toBeDisabled();
    await usuario.click(screen.getByRole('button', { name: 'Evento mais antigo' }));
    expect(CamerasService.marcarLido).toHaveBeenCalledWith('e2');

    await usuario.keyboard('{Escape}');
    expect(screen.getByTestId('player')).toBeInTheDocument();
    expect(within(player).getByText('Ao vivo')).toBeInTheDocument();
  });

  it('F5: câmera, evento aberto e filtros voltam da URL', () => {
    render('/?camera=por&evento=e5&filtro=veiculos&naoVistos=1&escopo=camera');
    const player = screen.getByRole('region', { name: 'Câmera' });
    expect(within(player).getByText('Veículo')).toBeInTheDocument();
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tipo: Veículos' })).toBeInTheDocument();
    // `escopo=camera` (link antigo) = câmera do player.
    expect(screen.getByRole('button', { name: 'Câmera: Portão' })).toBeInTheDocument();
    // Restaurar não marca de novo como visto.
    expect(CamerasService.marcarLido).not.toHaveBeenCalled();
  });

  it('F5 com câmera e sem evento abre aquela câmera ao vivo', () => {
    render('/?camera=por');
    const player = screen.getByRole('region', { name: 'Câmera' });
    expect(within(player).getByRole('heading', { level: 2, name: 'Portão' })).toBeInTheDocument();
    expect(within(player).getByText('Ao vivo')).toBeInTheDocument();
  });

  it('evento que não está na lista cai no ao vivo e sai da URL', () => {
    render('/?camera=por&evento=sumiu&filtro=xpto');
    const player = screen.getByRole('region', { name: 'Câmera' });
    expect(within(player).getByText('Ao vivo')).toBeInTheDocument();
    expect(screen.getByTestId('busca')).toHaveTextContent(/^\?camera=por&filtro=xpto$/);
    // Filtro desconhecido = Todos.
    expect(screen.getByRole('button', { name: 'Tipo: Todos os tipos' })).toBeInTheDocument();
  });

  it('abrir evento, trocar câmera e filtrar escrevem na URL', async () => {
    const usuario = userEvent.setup();
    render();
    expect(screen.getByTestId('busca')).toBeEmptyDOMElement();
    await usuario.click(screen.getByRole('button', { name: /^Pessoa detectada · Cabine \/ SSU · 05:12/ }));
    expect(screen.getByTestId('busca')).toHaveTextContent('?camera=cab&evento=e1');
    await usuario.click(screen.getByRole('button', { name: 'Portão — online' }));
    expect(screen.getByTestId('busca')).toHaveTextContent(/^\?camera=por&escopo=por$/);
    await usuario.click(screen.getByRole('button', { name: 'Tipo: Todos os tipos' }));
    await usuario.click(screen.getByRole('button', { name: 'Pessoas' }));
    expect(screen.getByTestId('busca')).toHaveTextContent('?camera=por&escopo=por&filtro=pessoas');
  });

  it('seletor de câmera filtra a lista e leva o player junto', async () => {
    const usuario = userEvent.setup();
    render('/?camera=por');
    await usuario.click(screen.getByRole('button', { name: 'Câmera: Todas as câmeras' }));
    const opcoes = screen.getByRole('group', { name: 'Câmera' });
    // Situação, não vistos e a câmera do player aparecem na opção.
    expect(within(opcoes).getByRole('button', { name: 'Arranjo IV3, sem sinal' })).toBeInTheDocument();
    expect(within(opcoes).getByRole('button', { name: 'Portão, no player' })).toBeInTheDocument();
    await usuario.click(within(opcoes).getByRole('button', { name: 'Cabine / SSU, 2 não vistos' }));
    expect(screen.getByTestId('busca')).toHaveTextContent(/^\?camera=cab&escopo=cab$/);
    expect(screen.getByRole('button', { name: 'Câmera: Cabine / SSU' })).toBeInTheDocument();
    const player = screen.getByRole('region', { name: 'Câmera' });
    expect(within(player).getByRole('heading', { level: 2, name: 'Cabine / SSU' })).toBeInTheDocument();
  });

  it('escolher na faixa filtra os eventos da câmera; "Marcar vistos" vale só para ela e "Ver todas" volta', async () => {
    const usuario = userEvent.setup();
    render();
    await usuario.click(screen.getByRole('button', { name: /^Cabine \/ SSU — online/ }));
    expect(screen.getByRole('button', { name: 'Câmera: Cabine / SSU' })).toBeInTheDocument();
    // Contador da câmera (2), não o da usina (3).
    expect(screen.getByRole('button', { name: 'Não vistos 2' })).toBeInTheDocument();

    await usuario.click(screen.getByTitle('Marcar vistos em Cabine / SSU'));
    expect(CamerasService.marcarTodosLidos).toHaveBeenCalledWith({ unidade_id: expect.any(String), camera_id: 'cab' });

    await usuario.click(screen.getByRole('button', { name: 'Ver todas' }));
    expect(screen.getByTestId('busca')).toHaveTextContent(/^\?camera=cab$/);
    expect(screen.getByRole('button', { name: 'Câmera: Todas as câmeras' })).toBeInTheDocument();
  });

  it('não vistos do topo mostra a usina toda, mesmo com câmera filtrada', async () => {
    render('/?camera=por&escopo=por');
    await userEvent.click(screen.getByRole('button', { name: /^3\s*não vistos$/ }));
    expect(screen.getByTestId('busca')).toHaveTextContent(/^\?camera=por&naoVistos=1$/);
  });

  describe('atalhos do teclado', () => {
    it('setas trocam de câmera dando a volta e filtram os eventos dela', async () => {
      const usuario = userEvent.setup();
      render();
      await usuario.keyboard('{ArrowRight}');
      expect(screen.getByTestId('busca')).toHaveTextContent(/^\?camera=por&escopo=por$/);
      await usuario.keyboard('{ArrowLeft}{ArrowLeft}');
      expect(screen.getByTestId('busca')).toHaveTextContent(/^\?camera=iv3&escopo=iv3$/);
      await usuario.keyboard('2');
      expect(screen.getByTestId('busca')).toHaveTextContent(/^\?camera=por&escopo=por$/);
    });

    it('com evento aberto, ↑ ↓ andam pelos eventos; sem evento, não fazem nada', async () => {
      const usuario = userEvent.setup();
      render();
      await usuario.keyboard('{ArrowDown}');
      expect(screen.getByTestId('busca')).toBeEmptyDOMElement();
      await usuario.click(screen.getByRole('button', { name: /05:12/ }));
      await usuario.keyboard('{ArrowDown}');
      expect(screen.getByTestId('busca')).toHaveTextContent('evento=e2');
    });

    it('não rouba a tecla de janela aberta', async () => {
      const usuario = userEvent.setup();
      render();
      await usuario.click(screen.getByRole('button', { name: 'Desarmar' }));
      await usuario.keyboard('{ArrowRight}');
      expect(screen.getByTestId('busca')).toBeEmptyDOMElement();
    });

    it('setas do vídeo (toque e tela cheia) trocam de câmera', async () => {
      render();
      await userEvent.click(screen.getByRole('button', { name: 'Próxima câmera' }));
      expect(screen.getByTestId('busca')).toHaveTextContent(/^\?camera=por&escopo=por$/);
    });
  });

  describe('grade ao vivo', () => {
    beforeEach(() => window.localStorage?.clear?.());

    it('abre com várias ao vivo; marcar filtra, ampliar abre grande e Esc volta', async () => {
      const usuario = userEvent.setup();
      render();
      await usuario.click(screen.getByRole('button', { name: 'Grade' }));
      const grade = screen.getByRole('region', { name: 'Grade de câmeras' });
      // Duas online tocando; a sem sinal não pede vídeo.
      expect(within(grade).getAllByTestId('player')).toHaveLength(2);
      expect(within(grade).getByText(/Sem sinal desde 05:30/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Câmera: Todas as câmeras' })).toBeInTheDocument();

      await usuario.keyboard('{ArrowRight}{ArrowRight}');
      expect(screen.getByTestId('busca')).toHaveTextContent(/^\?camera=por&escopo=por&modo=grade$/);
      await usuario.click(within(grade).getByRole('button', { name: 'Ampliar Portão' }));
      expect(screen.getByTestId('busca')).toHaveTextContent(/^\?camera=por&escopo=por$/);
      await usuario.keyboard('{Escape}');
      expect(screen.getByTestId('busca')).toHaveTextContent(/^\?camera=por&modo=grade$/);
    });

    it('a faixa põe e tira câmeras; a última não sai', async () => {
      const usuario = userEvent.setup();
      render('/?modo=grade');
      const faixa = screen.getByRole('region', { name: 'Escolher câmeras da grade' });
      await usuario.click(within(faixa).getByRole('button', { name: 'Portão — online, na grade' }));
      expect(screen.getByText('2 de 3 câmeras')).toBeInTheDocument();
      expect(within(faixa).getByRole('button', { name: 'Portão — online, fora da grade' })).toBeInTheDocument();
      await usuario.click(within(faixa).getByRole('button', { name: /^Cabine/ }));
      await usuario.click(within(faixa).getByRole('button', { name: /^Arranjo IV3/ }));
      expect(screen.getByText('1 de 3 câmeras')).toBeInTheDocument();
      await usuario.click(screen.getByRole('button', { name: 'Pôr todas' }));
      expect(screen.getByText('3 de 3 câmeras')).toBeInTheDocument();
    });

    it('evento aberto na grade volta para a grade', async () => {
      const usuario = userEvent.setup();
      render('/?modo=grade');
      await usuario.click(screen.getByRole('button', { name: /05:12/ }));
      await usuario.click(screen.getByRole('button', { name: 'Voltar à grade' }));
      expect(screen.getByRole('region', { name: 'Grade de câmeras' })).toBeInTheDocument();
    });

    it('com uma câmera só, sem grade', () => {
      camerasMock.mockReturnValue(pronto([CAMERAS[0]]));
      render('/?modo=grade');
      expect(screen.queryByRole('button', { name: 'Grade' })).not.toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Câmera' })).toBeInTheDocument();
    });
  });

  it('escopo com câmera que não existe vale como todas', () => {
    render('/?escopo=sumiu');
    expect(screen.getByRole('button', { name: 'Câmera: Todas as câmeras' })).toBeInTheDocument();
  });

  it('com uma câmera só, sem faixa de miniaturas nem seletor de câmera', () => {
    camerasMock.mockReturnValue(pronto([CAMERAS[0]]));
    render();
    expect(screen.queryByRole('region', { name: 'Câmeras da usina' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Câmera:/ })).not.toBeInTheDocument();
  });

  it('lista vazia com filtro oferece limpar filtros', async () => {
    const usuario = userEvent.setup();
    eventosMock.mockReturnValue(pronto({ data: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 0 } }));
    render();
    expect(screen.getByText('Nenhum evento ainda')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Tipo: Todos os tipos' }));
    await usuario.click(screen.getByRole('button', { name: 'Animais' }));
    expect(screen.getByText('Nada com esse filtro')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(screen.getByRole('button', { name: 'Tipo: Todos os tipos' })).toBeInTheDocument();
  });

  describe('histórico gravado no aparelho', () => {
    const gravacao = {
      ativa: true,
      de: new Date(Date.now() - 6 * 86_400_000).toISOString(),
      ate: new Date().toISOString(),
      uso_gb: 98,
      livre_gb: 120,
      em: new Date().toISOString(),
      config: { ativa: true, dias: 7, stream: 'secundario' as const },
    };
    const comGravacao = CAMERAS.map((c) => ({ ...c, gravacao }));

    beforeEach(() => {
      camerasMock.mockReturnValue(pronto(comGravacao));
      vi.mocked(CamerasService.pedirTrecho).mockClear();
    });

    it('sem gravacao na câmera (API antiga) não mostra o seletor', () => {
      camerasMock.mockReturnValue(pronto(CAMERAS));
      render('/?modo=historico');
      expect(screen.queryByRole('button', { name: 'Histórico' })).not.toBeInTheDocument();
      expect(screen.getByTestId('player')).toBeInTheDocument();
    });

    it('Ao vivo | Histórico escreve modo=historico e mostra a linha do tempo e o disco', async () => {
      const usuario = userEvent.setup();
      render();
      await usuario.click(screen.getByRole('button', { name: 'Histórico' }));
      expect(screen.getByTestId('busca')).toHaveTextContent('?modo=historico');
      expect(screen.getByRole('button', { name: 'Histórico' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByTestId('player')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Linha do tempo de Hoje/ })).toBeInTheDocument();
      expect(screen.getByText('Gravando · 6 dias guardados · 120 GB livres')).toBeInTheDocument();
      expect(screen.getByText('Toque na linha do tempo para ver um horário')).toBeInTheDocument();
      expect(CamerasService.pedirTrecho).not.toHaveBeenCalled();

      await usuario.click(screen.getByRole('button', { name: 'Câmera' }));
      expect(screen.getByTestId('busca')).toBeEmptyDOMElement();
      expect(screen.getByTestId('player')).toBeInTheDocument();
    });

    it('F5 com dia e hora pede o trecho de 60 s e mostra "Buscando no aparelho…"', async () => {
      render(`/?camera=cab&modo=historico&dia=${ontem}&hora=10:00:00`);
      expect(await screen.findByText('Buscando no aparelho…')).toBeInTheDocument();
      expect(CamerasService.pedirTrecho).toHaveBeenCalledWith('cab', { inicio: new Date(`${ontem}T10:00:00-03:00`).toISOString(), duracao_s: 60 });
      expect(screen.getByText('10:00:00 – 10:01:00')).toBeInTheDocument();
    });

    it('no histórico, clicar num evento leva a linha do tempo até 10 s antes dele', async () => {
      const usuario = userEvent.setup();
      render('/?modo=historico');
      await usuario.click(screen.getByRole('button', { name: /^Pessoa detectada · Cabine \/ SSU · 05:12/ }));
      expect(screen.getByTestId('busca')).toHaveTextContent(`?camera=cab&dia=${hoje}&hora=05%3A11%3A50&modo=historico`);
      expect(CamerasService.marcarLido).toHaveBeenCalledWith('e1');
    });

    it('‹ › andam 60 s na URL', async () => {
      const usuario = userEvent.setup();
      render(`/?camera=cab&modo=historico&dia=${ontem}&hora=00:00:30`);
      await usuario.click(screen.getByRole('button', { name: '60 s depois' }));
      expect(screen.getByTestId('busca')).toHaveTextContent(`hora=00%3A01%3A30`);
      await usuario.click(screen.getByRole('button', { name: '60 s antes' }));
      await usuario.click(screen.getByRole('button', { name: '60 s antes' }));
      // Atravessa a meia-noite para o dia anterior.
      expect(screen.getByTestId('busca')).toHaveTextContent(`dia=${deslocarDia(ontem, -1)}&hora=23%3A59%3A30`);
    });

    it('hora inválida na URL é ignorada', () => {
      render('/?modo=historico&hora=25:00:00');
      expect(screen.getByText('Toque na linha do tempo para ver um horário')).toBeInTheDocument();
    });
  });
});
