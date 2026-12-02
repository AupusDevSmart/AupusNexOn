import { useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Boxes, Factory, MapPin } from 'lucide-react';
import { BotaoAtualizar, FiltroAtivo } from '@/core/components/common/padrao';
import { Layout } from '@/core/components/common/Layout';
import { TitleCard } from '@/core/components/common/title-card';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import { BaseFilters } from '@/core/components/common/base-filters/BaseFilters';
import { UnidadeModal } from '@/core/features/unidades/components/unidade-modal';
import type { Unidade } from '@/core/features/unidades/types';
import type { TableColumn } from '@/core/types/base';
import { useGenericModal } from '@/core/hooks/useGenericModal';
import { useUnidades, useUserStore } from '@/core/context/hooks';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';

/**
 * Ativos › Instalações (NEXON-21): todas as instalações (unidades) de todas as
 * plantas numa lista só. Antes elas só apareciam abrindo a linha da planta.
 * O cadastro de uma instalação nova continua na planta, que é quem a dona.
 */

const inicial = { search: '', proprietarioId: 'all', page: 1, limit: POR_PAGINA_PADRAO };

const colunas: TableColumn<Unidade>[] = [
  {
    key: 'nome',
    label: 'Instalação',
    render: (u) => (
      <div className="flex items-center gap-2 font-medium text-foreground">
        <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="truncate max-w-56" title={u.nome}>{u.nome}</span>
      </div>
    ),
  },
  {
    key: 'planta',
    label: 'Planta',
    render: (u) => (
      <div className="flex items-center gap-2">
        <Factory className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="truncate max-w-48 text-sm" title={u.planta?.nome}>{u.planta?.nome || '-'}</span>
      </div>
    ),
  },
  {
    key: 'proprietario',
    label: 'Proprietário',
    hideOnTablet: true,
    render: (u) => (
      <span className="truncate block max-w-48 text-sm" title={u.planta?.proprietario?.nome}>
        {u.planta?.proprietario?.nome || '-'}
      </span>
    ),
  },
  {
    key: 'cidade',
    label: 'Cidade',
    hideOnTablet: true,
    render: (u) => <span className="text-sm">{u.cidade ? `${u.cidade}/${u.estado}` : u.estado || '-'}</span>,
  },
  {
    key: 'tipo',
    label: 'Tipo',
    render: (u) => <span className="text-sm">{u.tipo || '-'}</span>,
  },
  {
    key: 'potencia',
    label: 'Potência',
    align: 'right',
    render: (u) => (
      <span className="text-sm tabular-nums">
        {u.potencia != null ? `${Number(u.potencia).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kW` : '-'}
      </span>
    ),
  },
  {
    key: 'equipamentos',
    label: 'Equipamentos',
    align: 'right',
    hideOnMobile: true,
    render: (u) => <span className="text-sm tabular-nums">{u.totalEquipamentos ?? '-'}</span>,
  },
];

export default function InstalacoesPage() {
  const navigate = useNavigate();
  const { isAdmin } = useUserStore();
  const [filtros, setFiltros] = useFiltrosNaUrl('ativos:instalacoes', inicial);
  // Página e itens por página da URL saneados (NEXON-158).
  const limite = limiteValido(filtros.limit, inicial.limit);
  const paginaAtual = paginaValida(filtros.page);

  const {
    unidades,
    pagination: paginacaoApi,
    isLoading,
    error,
    refetch,
    createUnidade,
    updateUnidade,
    deleteUnidade,
  } = useUnidades({
    search: filtros.search || undefined,
    proprietarioId: filtros.proprietarioId !== 'all' ? filtros.proprietarioId : undefined,
    page: paginaAtual,
    limit: limite,
    orderBy: 'nome',
    orderDirection: 'asc',
  });

  const { modalState, openModal, closeModal } = useGenericModal<Unidade>();

  const filterConfig = useMemo(
    () => [
      {
        key: 'search',
        type: 'search' as const,
        placeholder: 'Buscar por instalação, cidade ou planta...',
        className: 'lg:col-span-2',
      },
    ],
    [],
  );

  const total = paginacaoApi?.total ?? (unidades as Unidade[]).length;
  const pagination = {
    page: paginaAtual,
    limit: limite,
    total,
    totalPages: Math.max(1, Math.ceil(total / limite)),
  };

  const lista = unidades as Unidade[];
  const filtrandoDono = filtros.proprietarioId !== 'all';
  // Nome do dono vem das próprias linhas (todas são dele quando o filtro está ligado).
  const nomeDono = filtrandoDono ? lista.find((u) => u.planta?.proprietario?.nome)?.planta?.proprietario?.nome : undefined;
  const temBusca = !!filtros.search || filtrandoDono;
  const limparFiltros = () => setFiltros((f) => ({ ...f, search: '', proprietarioId: 'all', page: 1 }));

  const verEquipamentos = useCallback(
    (u: Unidade) => {
      const params = new URLSearchParams({ unidadeId: u.id.trim(), unidadeNome: u.nome });
      if (u.plantaId) params.set('plantaId', u.plantaId.trim());
      if (u.planta?.proprietario?.id) params.set('proprietarioId', u.planta.proprietario.id.trim());
      navigate(`/cadastros/equipamentos?${params.toString()}`);
    },
    [navigate],
  );

  return (
    <Layout>
      <Layout.Main>
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Instalações"
            icon={MapPin}
            count={isLoading && lista.length === 0 ? undefined : total}
            description="Instalações de todas as plantas. Uma instalação nova é cadastrada dentro da planta."
          />

          <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
            <div className="flex-1">
              <BaseFilters
                filters={filtros}
                config={filterConfig}
                onFilterChange={(novos: Partial<typeof inicial>) => setFiltros((f) => ({ ...f, ...novos, page: 1 }))}
              />
            </div>
            <BotaoAtualizar onClick={() => void refetch()} carregando={isLoading} />
          </div>

          {filtrandoDono && (
            <FiltroAtivo
              rotulo={nomeDono ? `Proprietário: ${nomeDono}` : 'Instalações de um proprietário'}
              onLimpar={() => setFiltros((f) => ({ ...f, proprietarioId: 'all', page: 1 }))}
            />
          )}

          <div className="sm:flex-1 sm:min-h-64">
            <BaseTable
              data={lista}
              columns={colunas}
              pagination={pagination}
              loading={isLoading}
              onPageChange={(page) => setFiltros((f) => ({ ...f, page }))}
              onLimitChange={(limit) => setFiltros((f) => ({ ...f, limit, page: 1 }))}
              onView={(u) => openModal('view', u)}
              onEdit={isAdmin() ? (u) => openModal('edit', u) : undefined}
              customActions={[
                {
                  key: 'ver_equipamentos',
                  label: 'Ver equipamentos',
                  icon: <Boxes className="h-4 w-4" />,
                  handler: verEquipamentos,
                },
              ]}
              error={error ? 'Não foi possível carregar as instalações.' : undefined}
              onRetry={() => void refetch()}
              emptyMessage={
                filtros.search
                  ? `Nenhuma instalação encontrada para "${filtros.search}".`
                  : temBusca
                    ? 'Este proprietário ainda não tem instalações.'
                    : 'Nenhuma instalação cadastrada.'
              }
              emptyDescription={temBusca ? undefined : 'Cadastre a instalação dentro da planta, em Plantas.'}
              emptyIcon={<MapPin className="h-8 w-8 text-muted-foreground/50" />}
              emptyAction={
                temBusca ? (
                  <button type="button" className="btn-minimal-outline" onClick={limparFiltros}>
                    Limpar filtros
                  </button>
                ) : (
                  <button type="button" className="btn-minimal-outline" onClick={() => navigate('/cadastros/plantas')}>
                    <Factory className="h-4 w-4 mr-2" />
                    Ir para plantas
                  </button>
                )
              }
            />
          </div>
        </div>

        <UnidadeModal
          isOpen={modalState.isOpen}
          mode={modalState.mode}
          unidade={modalState.entity ?? null}
          onClose={closeModal}
          onSuccess={async () => {
            closeModal();
            await refetch?.();
          }}
          createUnidade={createUnidade}
          updateUnidade={updateUnidade}
          deleteUnidade={deleteUnidade}
          mostrarTarifacao
        />
      </Layout.Main>
    </Layout>
  );
}
