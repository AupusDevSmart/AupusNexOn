// src/features/concessionarias/components/ConcessionariasPage.tsx
import { useEffect, useState } from 'react';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { Layout } from '@/core/components/common/Layout';
import { TitleCard } from '@/core/components/common/title-card';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import { BaseFilters } from '@/core/components/common/base-filters/BaseFilters';
import { BaseModal } from '@/core/components/common/base-modal/BaseModal';
import { Plus, Zap, RefreshCw, Filter } from 'lucide-react';
import { useGenericModal } from '@/core/hooks/useGenericModal';
import { toast } from '@/core/hooks/use-toast';
import { ConcessionariasFilters } from '../types';
import { concessionariasTableColumns } from '../config/table-config';
import { useConcessionariasFilters } from '../hooks/useConcessionariasFilters';
import { concessionariasFormFields } from '../config/form-config';
import { useUserStore, useConcessionariasFeature } from '@/core/context/hooks';

const initialFilters: ConcessionariasFilters = {
  search: '',
  estado: 'all',
  page: 1,
  limit: POR_PAGINA_PADRAO
};

// ✅ HELPER: Transformar dados do formulário para API
const transformFormDataToAPI = (data: any): any => {
  const transformedData: any = {
    nome: (data.nome || '').trim(),
    estado: (data.estado || '').toUpperCase(),
    numero_reh: (data.numero_reh || '').trim() || undefined,
    data_inicio: data.data_inicio,
    data_validade: data.data_validade,
  };

  // Adicionar tarifas se existirem
  if (data.tarifas) {
    if (data.tarifas.a4_verde) {
      transformedData.a4_verde = data.tarifas.a4_verde;
    }
    if (data.tarifas.a3a_verde) {
      transformedData.a3a_verde = data.tarifas.a3a_verde;
    }
    if (data.tarifas.b) {
      transformedData.b = data.tarifas.b;
    }
  }

  return transformedData;
};

// ✅ HELPER: Transformar dados da API para o formulário
const transformAPIToFormData = (concessionaria: any): any => {
  return {
    id: concessionaria.id,
    nome: concessionaria.nome,
    estado: concessionaria.estado || '',
    numero_reh: concessionaria.numero_reh || '',
    data_inicio: concessionaria.data_inicio.split('T')[0],
    data_validade: concessionaria.data_validade.split('T')[0],
    tarifas: {
      a4_verde: concessionaria.a4_verde,
      a3a_verde: concessionaria.a3a_verde,
      b: concessionaria.b
    },
    anexos: concessionaria.anexos || []
  };
};

export function ConcessionariasPage() {
  const { isAdmin, capacidades } = useUserStore();
  // NEXON-20: concessionária e tarifas são da equipe Aupus (backend exige
  // concessionarias.manage). Sem capacidades (host antigo) vale o isAdmin.
  const podeEditar = capacidades ? capacidades.tarifas : isAdmin();
  const concessionariasFeature = useConcessionariasFeature();

  // Estados locais
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [concessionarias, setConcessionarias] = useState<any[]>([]);
  const [totalConcessionarias, setTotalConcessionarias] = useState(0);
  const [loading, setLoading] = useState(true);
  // Filtros na URL e lembrados para a próxima visita.
  const [filters, setFilters] = useFiltrosNaUrl('cadastros:concessionarias', initialFilters);

  // Configuração de filtros dinâmicos com estados do IBGE
  const { filterConfig } = useConcessionariasFilters();

  // Modal state
  const {
    modalState,
    openModal,
    closeModal
  } = useGenericModal<any>();

  // ✅ FUNÇÃO: Buscar concessionárias da API
  const fetchConcessionarias = async (currentFilters: ConcessionariasFilters) => {
    try {
      setLoading(true);

      const params = {
        page: paginaValida(currentFilters.page),
        limit: limiteValido(currentFilters.limit, POR_PAGINA_PADRAO),
        search: currentFilters.search || undefined,
        estado: currentFilters.estado !== 'all' ? currentFilters.estado : undefined,
        orderBy: 'nome',
        orderDirection: 'asc'
      };


      await concessionariasFeature.fetchConcessionarias(params);

      // Nao copiar o estado do hook aqui: `concessionariasFeature` e o valor
      // capturado NESTE render, e depois do await ele ainda tem a lista
      // anterior. Copiar dali pintava a tela com a pagina velha enquanto a
      // paginacao ja marcava a nova — exatamente a sensacao de "mudei de
      // pagina e vieram os mesmos registros". O efeito de sincronia abaixo faz
      // a copia no render seguinte, quando o hook ja tem os dados novos.

    } catch (error: any) {
      console.error('❌ [CONCESSIONARIAS PAGE] Erro ao carregar concessionárias:', error);
      toast({
        title: "Erro ao carregar concessionárias",
        description: error.message || "Não foi possível carregar a lista de concessionárias.",
        variant: "destructive",
      });
      setConcessionarias([]);
      setTotalConcessionarias(0);
    } finally {
      setLoading(false);
    }
  };

  // Sync hook state to local state
  useEffect(() => {
    setConcessionarias(concessionariasFeature.concessionarias);
    setTotalConcessionarias(concessionariasFeature.pagination?.total || 0);
    setLoading(concessionariasFeature.loading);
  }, [concessionariasFeature.concessionarias, concessionariasFeature.pagination?.total || 0, concessionariasFeature.loading]);

  // ✅ EFEITO: Carregar concessionárias quando a página carrega
  useEffect(() => {
    fetchConcessionarias(filters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ✅ HANDLER: Mudança de filtros
  const handleFilterChange = (newFilters: Partial<ConcessionariasFilters>) => {

    const updatedFilters = {
      ...filters,
      ...newFilters,
      page: newFilters.page || 1
    };

    setFilters(updatedFilters);
    fetchConcessionarias(updatedFilters);
  };

  // ✅ HANDLER: Mudança de página
  const handlePageChange = (newPage: number) => {
    handleFilterChange({ page: newPage });
  };

  // Itens por página (NEXON-158): volta para a primeira página.
  const handleLimitChange = (limit: number) => {
    handleFilterChange({ limit, page: 1 });
  };

  // ✅ HANDLER: Refresh manual
  const handleRefresh = () => {
    fetchConcessionarias(filters);
  };

  // ✅ HANDLER: Buscar dados detalhados da concessionária para modal
  const fetchConcessionariaDetails = async (id: string): Promise<any | null> => {
    try {
      return await concessionariasFeature.getConcessionaria(id);
    } catch (error: any) {
      console.error('❌ [CONCESSIONARIAS PAGE] Erro ao buscar detalhes da concessionária:', error);
      toast({
        title: "Erro ao carregar concessionária",
        description: error.message || "Não foi possível carregar os detalhes da concessionária.",
        variant: "destructive",
      });
      return null;
    }
  };

  // ✅ HANDLER: Visualizar concessionária (abertura otimista)
  const handleView = async (concessionaria: any) => {

    // Abrir modal IMEDIATAMENTE com dados básicos
    openModal('view', concessionaria);

    // Carregar detalhes em background
    try {
      const detailedConcessionaria = await fetchConcessionariaDetails(concessionaria.id);
      if (detailedConcessionaria) {
        openModal('view', detailedConcessionaria);
      }
    } catch (error) {
      closeModal();
    }
  };

  // ✅ HANDLER: Editar concessionária (abertura otimista)
  const handleEdit = async (concessionaria: any) => {

    // Abrir modal IMEDIATAMENTE com dados básicos
    openModal('edit', concessionaria);

    // Carregar detalhes em background
    try {
      const detailedConcessionaria = await fetchConcessionariaDetails(concessionaria.id);
      if (detailedConcessionaria) {
        openModal('edit', detailedConcessionaria);
      }
    } catch (error) {
      closeModal();
    }
  };

  // ✅ HANDLER: Submissão do formulário (Create e Update)
  const handleSubmit = async (data: any) => {
    setIsSubmitting(true);

    try {
      const transformedData = transformFormDataToAPI(data);

      if (modalState.mode === 'create') {
        // 1. Criar a concessionária
        const novaConcessionaria = await concessionariasFeature.createConcessionaria(transformedData);

        // Note: Anexo uploads are handled by AnexosConcessionariaField via useHttpClient
        // For temporary anexos during create, we rely on the field component logic

        toast({
          title: "Concessionária cadastrada!",
          description: `A concessionária "${novaConcessionaria.nome}" foi cadastrada com sucesso.`,
          variant: "default",
        });

      } else if (modalState.mode === 'edit') {
        // Usar o ID da entidade original ou do data se disponível
        const idToUpdate = modalState.entity?.id || data.id;


        if (!idToUpdate) {
          throw new Error('ID da concessionária não encontrado para atualização');
        }

        const concessionariaAtualizada = await concessionariasFeature.updateConcessionaria(
          idToUpdate,
          transformedData
        );


        toast({
          title: "Concessionária atualizada!",
          description: `A concessionária "${concessionariaAtualizada.nome}" foi atualizada com sucesso.`,
          variant: "default",
        });
      }

      await fetchConcessionarias(filters);
      closeModal();

    } catch (error: any) {
      console.error('❌ [CONCESSIONARIAS PAGE] Erro ao salvar concessionária:', error);
      console.error('❌ [CONCESSIONARIAS PAGE] Error details:', error.response?.data || error);

      toast({
        title: modalState.mode === 'create' ? "Erro ao cadastrar concessionária" : "Erro ao atualizar concessionária",
        description: error.message || "Ocorreu um erro interno. Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // ✅ HANDLERS: Modal
  const getModalTitle = () => {
    const titles = {
      create: 'Nova Concessionária',
      edit: 'Editar Concessionária',
      view: 'Visualizar Concessionária'
    };
    return titles[modalState.mode as keyof typeof titles] || 'Concessionária';
  };

  const getModalIcon = () => {
    return <Zap className="h-5 w-5 text-yellow-600" />;
  };

  const getModalEntity = () => {
    if (modalState.mode === 'create') {
      return null;
    }

    // Transformar dados da API para formato do formulário
    return modalState.entity ? transformAPIToFormData(modalState.entity) : null;
  };

  // ✅ CALCULAR PAGINAÇÃO
  const limite = limiteValido(filters.limit, POR_PAGINA_PADRAO);
  const pagination = {
    page: paginaValida(filters.page),
    limit: limite,
    total: totalConcessionarias,
    totalPages: Math.max(1, Math.ceil(totalConcessionarias / limite))
  };

  return (
    <Layout>
      <Layout.Main>
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Concessionárias"
            description="Gerencie as concessionárias de energia e suas tarifas"
          />

          {/* Filtros e Ações */}
          <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
            <div className="flex-1">
              <BaseFilters
                filters={filters}
                config={filterConfig}
                onFilterChange={handleFilterChange}
              />
            </div>

            <div className="flex flex-row gap-2 w-full lg:w-auto">
              <button
                onClick={handleRefresh}
                disabled={loading}
                className="btn-minimal-outline flex-1 lg:flex-none whitespace-nowrap"
              >
                <RefreshCw className={`h-4 w-4 md:mr-2 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden md:inline">Atualizar</span>
              </button>

              {podeEditar && (
                <button
                  onClick={() => openModal('create')}
                  disabled={isSubmitting}
                  className="btn-minimal-primary flex-1 lg:flex-none whitespace-nowrap"
                >
                  <Plus className="h-4 w-4 md:mr-2" />
                  <span className="hidden md:inline">Nova Concessionária</span>
                </button>
              )}
            </div>
          </div>

          {/* ✅ Indicador de filtros ativos */}
          {(filters.search || filters.estado !== 'all') && (
            <div className="flex items-center gap-2 mb-4 text-sm text-muted-foreground">
              <Filter className="h-4 w-4" />
              <span>
                Filtros ativos:
                {filters.search && ` busca por "${filters.search}"`}
                {filters.search && filters.estado !== 'all' && ', '}
                {filters.estado !== 'all' && ` estado "${filters.estado}"`}
              </span>
            </div>
          )}

          {/* ✅ Tabela */}
          <div className="sm:flex-1 sm:min-h-64">
            <BaseTable
              data={concessionarias}
              columns={concessionariasTableColumns}
              pagination={pagination}
              loading={loading}
              onPageChange={handlePageChange}
              onLimitChange={handleLimitChange}
              onView={handleView}
              onEdit={podeEditar ? handleEdit : undefined}
              emptyMessage={
                filters.search
                  ? `Nenhuma concessionária encontrada para "${filters.search}".`
                  : "Nenhuma concessionária encontrada."
              }
              emptyIcon={<Zap className="h-8 w-8 text-muted-foreground/50" />}
            />
          </div>
        </div>

        {/* Modal integrado */}
        <BaseModal
          isOpen={modalState.isOpen}
          mode={modalState.mode}
          entity={getModalEntity()}
          title={getModalTitle()}
          icon={getModalIcon()}
          formFields={concessionariasFormFields}
          onClose={closeModal}
          onSubmit={handleSubmit}

          loading={isSubmitting}
          loadingText={modalState.mode === 'create' ? "Cadastrando concessionária..." : "Salvando alterações..."}

          closeOnBackdropClick={!isSubmitting}
          closeOnEscape={true}
          submitButtonText={modalState.mode === 'create' ? "Cadastrar Concessionária" : "Salvar Alterações"}
        />
      </Layout.Main>
    </Layout>
  );
}
