// src/features/equipamentos/components/EquipamentosPage.tsx - CORRIGIDO
import { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Layout } from '@/core/components/common/Layout';
import { TitleCard } from '@/core/components/common/TitleCard';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import { BaseFilters } from '@/core/components/common/base-filters/BaseFilters';
import { Aviso, BotaoAtualizar } from '@/core/components/common/padrao';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/core/components/ui/alert-dialog';
import { Box, Plus, Wrench, Copy } from 'lucide-react';
import { Equipamento, EquipamentosFilters } from '../types';
import { getEquipamentosTableColumns } from '../config/table-config';
import { createEquipamentosFilterConfig } from '../config/filter-config';
import { useEquipamentos, useEquipamentoFilters, useUserStore } from '@/core/context/hooks';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';

// Modais separados
import { EquipamentoUCModal, type ContextoSlot } from './modals/EquipamentoUCModal';
import { ComponenteUARModal } from './modals/ComponenteUARModal';

const initialFilters: EquipamentosFilters = {
  search: '',
  proprietarioId: 'all',
  plantaId: 'all',
  unidadeId: 'all',
  classificacao: 'all',
  criticidade: 'all',
  page: 1,
  limit: POR_PAGINA_PADRAO
};

interface EquipamentosPageProps {
  /**
   * Secao extra no sheet do equipamento UC, injetada pelo consumidor.
   * O AupusService usa para a secao de plano de manutencao, que so existe
   * naquele produto. Ver EquipamentoUCModal.
   */
  renderSecaoExtraUC?: (
    equipamento: Equipamento | null,
    mode: 'create' | 'edit' | 'view',
    contexto: ContextoSlot,
  ) => React.ReactNode;
  /**
   * Campo extra dentro da grade de Dados Basicos do sheet UC. O AupusService
   * usa para a escolha do plano de manutencao, que e dado basico do
   * equipamento; as tarefas do plano vao em renderSecaoExtraUC.
   */
  renderCampoDadosBasicosUC?: (
    equipamento: Equipamento | null,
    mode: 'create' | 'edit' | 'view',
    contexto: ContextoSlot,
  ) => React.ReactNode;
  /** MQTT e Automacao no sheet: so o supervisorio (NexOn) precisa deles. */
  mostrarSupervisorio?: boolean;
  /** Conteudo da aba Historico do sheet UC. Sem este slot a aba nao aparece. */
  renderHistoricoUC?: (equipamento: Equipamento, mode: 'create' | 'edit' | 'view') => React.ReactNode;
}

export function EquipamentosPage({ renderSecaoExtraUC, renderCampoDadosBasicosUC, renderHistoricoUC, mostrarSupervisorio }: EquipamentosPageProps = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAdmin, capacidades } = useUserStore();
  // NEXON-20: cadastrar/editar equipamento é cadastro técnico (Admin, Analista de
  // automação); filtro de proprietário é para quem vê todas as plantas.
  // Sem capacidades (host antigo do pacote) vale o isAdmin de antes.
  const podeCadastrar = capacidades ? capacidades.cadastroTecnico : isAdmin();
  const vePorProprietario = capacidades ? capacidades.global && capacidades.verNomeProprietario : isAdmin();

  // Hook da API
  const {
    loading,
    error,
    equipamentos,
    totalPages,
    currentPage,
    total,
    createEquipamento,
    updateEquipamento,
    deleteEquipamento,
    fetchEquipamentos,
    fetchEquipamentosByPlanta,
    salvarComponentesUARLote,
    getEquipamento
  } = useEquipamentos();

  // Hook dos filtros dinâmicos
  const {
    loadingProprietarios,
    loadingPlantas,
    loadingUnidades,
    proprietarios,
    plantas,
    unidades,
    loadPlantasByProprietario,
    loadUnidadesByPlanta,
    loadUnidadesByProprietario,
    error: filtersError,
    clearError: clearFiltersError
  } = useEquipamentoFilters();

  // Estados locais
  // Filtros na URL e lembrados (useFiltrosNaUrl): link com ?plantaId= abre
  // filtrado já no primeiro render, sem busca dupla; sem nada na URL, volta
  // como a pessoa deixou.
  const [filters, setFilters] = useFiltrosNaUrl('cadastros:equipamentos', initialFilters);
  const [plantaInfo, setPlantaInfo] = useState<{
    id: string;
    nome: string;
    localizacao: string;
  } | null>(null);
  const [unidadeInfo, setUnidadeInfo] = useState<{
    id: string;
    nome: string;
  } | null>(null);

  // ============================================================================
  // ESTADOS DOS MODAIS SEPARADOS
  // ============================================================================
  const [modalUC, setModalUC] = useState({
    isOpen: false,
    mode: 'create' as 'create' | 'edit' | 'view',
    entity: null as Equipamento | null
  });

  const [modalUAR, setModalUAR] = useState({
    isOpen: false,
    mode: 'create' as 'create' | 'edit' | 'view',
    entity: null as Equipamento | null,
    equipamentoPai: null as Equipamento | null
  });


  const [deleteDialog, setDeleteDialog] = useState({
    isOpen: false,
    equipamento: null as Equipamento | null
  });

  // ============================================================================
  // CARREGAR DADOS INICIAIS
  // ============================================================================
  const loadEquipamentos = useCallback(async (currentFilters: EquipamentosFilters) => {
    const urlParams = new URLSearchParams(location.search);
    const plantaId = urlParams.get('plantaId');
    const plantaNome = urlParams.get('plantaNome');

    if (plantaId && plantaNome) {
      // Carregar equipamentos de uma planta específica
      const result = await fetchEquipamentosByPlanta(plantaId, currentFilters); // PLANTAID JÁ É STRING
      setPlantaInfo(result.planta);
    } else {
      // Carregar todos os equipamentos
      await fetchEquipamentos(currentFilters);
      setPlantaInfo(null);
    }
  }, [location.search, fetchEquipamentos, fetchEquipamentosByPlanta]);

  // Carregar dados quando filtros mudam
  // Página e itens por página vindos da URL saneados (NEXON-158).
  useEffect(() => {
    loadEquipamentos({ ...filters, page: paginaValida(filters.page), limit: limiteValido(filters.limit, POR_PAGINA_PADRAO) });
  }, [filters, loadEquipamentos]);

  // Aplicar filtros da URL quando a página carrega
  useEffect(() => {
    const urlParams = new URLSearchParams(location.search);
    const proprietarioId = urlParams.get('proprietarioId');
    const plantaId = urlParams.get('plantaId');
    const unidadeId = urlParams.get('unidadeId');
    const unidadeNome = urlParams.get('unidadeNome');

    const urlFilters: Partial<EquipamentosFilters> = {};

    // O proprietario vem junto no link de dentro da instalacao. Sem aplicar
    // aqui, o filtro ficava com planta e instalacao preenchidas e o
    // proprietario em "Todos" — inconsistente com o que a lista mostra, e era
    // de la que o cadastro de equipamento tirava a pre-selecao.
    if (proprietarioId) {
      urlFilters.proprietarioId = proprietarioId;
    }

    if (plantaId) {
      urlFilters.plantaId = plantaId;
    }

    if (unidadeId) {
      urlFilters.unidadeId = unidadeId;
      // Atualizar unidadeInfo se tiver o nome na URL
      if (unidadeNome) {
        setUnidadeInfo({
          id: unidadeId,
          nome: decodeURIComponent(unidadeNome)
        });
      }
    }

    if (Object.keys(urlFilters).length > 0) {
      setFilters(prev => {
        // Sem isto, o setState no mount recriava o objeto e disparava a busca
        // de novo — a segunda ja com o filtro certo, mas concorrendo com a
        // primeira.
        const igual = Object.entries(urlFilters).every(
          ([chave, valor]) => (prev as unknown as Record<string, unknown>)[chave] === valor,
        );
        if (igual) return prev;

        return { ...prev, ...urlFilters, page: 1 };
      });
    }
  }, [location.search]);

  // ============================================================================
  // HANDLERS DOS FILTROS E PAGINAÇÃO
  // ============================================================================
  const handleFilterChange = useCallback(async (newFilters: Partial<EquipamentosFilters>) => {
    // Se o proprietário mudou, carregar plantas e unidades correspondentes
    if (newFilters.proprietarioId !== undefined && newFilters.proprietarioId !== filters.proprietarioId) {

      // Limpar erro anterior
      if (filtersError) clearFiltersError();

      // Carregar plantas e unidades do proprietário selecionado em paralelo
      try {
        await Promise.all([
          loadPlantasByProprietario(newFilters.proprietarioId),
          loadUnidadesByProprietario(newFilters.proprietarioId)
        ]);

        // Se mudou proprietário, resetar planta (mas não unidade, já que foram carregadas)
        setFilters(prev => ({
          ...prev,
          ...newFilters,
          plantaId: 'all', // Reset planta quando proprietário muda
          unidadeId: 'all', // Reset unidade quando proprietário muda
          page: 1 // Reset página quando filtros mudam
        }));
      } catch (error) {
        console.error('❌ [EQUIPAMENTOS] Erro ao carregar plantas/unidades:', error);

        // Mesmo com erro, atualizar filtros
        setFilters(prev => ({
          ...prev,
          ...newFilters,
          plantaId: 'all',
          unidadeId: 'all',
          page: 1
        }));
      }
    }
    // Se a planta mudou, carregar unidades correspondentes
    else if (newFilters.plantaId !== undefined && newFilters.plantaId !== filters.plantaId) {

      // Limpar erro anterior
      if (filtersError) clearFiltersError();

      // Carregar unidades da planta selecionada
      try {
        await loadUnidadesByPlanta(newFilters.plantaId);

        // Se mudou planta, resetar unidade selecionada
        setFilters(prev => ({
          ...prev,
          ...newFilters,
          unidadeId: 'all', // Reset unidade quando planta muda
          page: 1 // Reset página quando filtros mudam
        }));
      } catch (error) {
        console.error('❌ [EQUIPAMENTOS] Erro ao carregar unidades:', error);

        // Mesmo com erro, atualizar filtros
        setFilters(prev => ({
          ...prev,
          ...newFilters,
          unidadeId: 'all',
          page: 1
        }));
      }
    } else {
      // Para outros filtros, apenas atualizar normalmente
      setFilters(prev => ({
        ...prev,
        ...newFilters,
        page: 1 // Reset página quando filtros mudam
      }));
    }
  }, [filters.proprietarioId, filters.plantaId, filtersError, clearFiltersError, loadPlantasByProprietario, loadUnidadesByPlanta, loadUnidadesByProprietario]);

  // Filtros restaurados (URL ou última visita): carrega as opções dos selects
  // dependentes uma vez, como se a pessoa tivesse escolhido de novo.
  useEffect(() => {
    if (filters.proprietarioId && filters.proprietarioId !== 'all') {
      loadPlantasByProprietario(filters.proprietarioId);
      loadUnidadesByProprietario(filters.proprietarioId);
    } else if (filters.plantaId && filters.plantaId !== 'all') {
      loadUnidadesByPlanta(filters.plantaId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePageChange = (page: number) => {
    setFilters(prev => ({ ...prev, page }));
  };

  // Itens por página (NEXON-158): volta para a primeira página.
  const handleLimitChange = (limit: number) => {
    setFilters(prev => ({ ...prev, limit, page: 1 }));
  };

  // ============================================================================
  // HANDLERS DOS MODAIS UC
  // ============================================================================
  /**
   * Equipamento de origem quando o cadastro é uma duplicação. Fica fora do
   * estado do modal porque em create a página já usa `entity` para carregar a
   * planta que veio na URL — os dois papéis não cabem no mesmo campo.
   */
  const [duplicarDe, setDuplicarDe] = useState<Equipamento | null>(null);

  const handleDuplicar = (equipamento: Equipamento) => {
    setDuplicarDe(equipamento);

    // Cada classificacao tem o seu sheet. O componente duplicado nasce sob o
    // mesmo pai do original — e ele que da a unidade e a planta.
    if (equipamento.classificacao === 'UAR') {
      setModalUAR({
        isOpen: true,
        mode: 'create',
        entity: null,
        equipamentoPai: (equipamento.equipamentoPai as Equipamento) ?? null,
      });
      return;
    }

    openUCModal('create');
  };

  const openUCModal = (mode: 'create' | 'edit' | 'view', entity: Equipamento | null = null) => {
    if (mode !== 'create') setDuplicarDe(null);
    if (mode === 'create') {
      // A localização sai dos filtros da própria tela, não da URL: o que está
      // selecionado no topo é o que o usuário está vendo na hora do clique —
      // venha do link "ver equipamentos" de dentro de uma instalação (que
      // escreve os filtros no mount) ou de ele ter escolhido na mão.
      //
      // A URL entra só como reforço, porque o proprietário não tem filtro
      // espelhado em todos os caminhos de entrada. O que faltar aqui o modal
      // resolve sozinho a partir da unidade — ver EquipamentoUCModal.
      const urlParams = new URLSearchParams(location.search);
      const doFiltro = (valor?: string) => (valor && valor !== 'all' ? valor.trim() : undefined);

      const proprietarioId =
        doFiltro(filters.proprietarioId) || urlParams.get('proprietarioId')?.trim();
      const plantaId = doFiltro(filters.plantaId) || urlParams.get('plantaId')?.trim();
      const unidadeId = doFiltro(filters.unidadeId) || urlParams.get('unidadeId')?.trim();

      const initialData: Record<string, string> = {};
      if (plantaId) initialData.plantaId = plantaId;
      if (proprietarioId) initialData.proprietarioId = proprietarioId;
      if (unidadeId) initialData.unidadeId = unidadeId;

      setModalUC({ isOpen: true, mode, entity: initialData as unknown as Equipamento });
    } else {
      setModalUC({ isOpen: true, mode, entity });
    }
  };

  const closeUCModal = () => {
    setModalUC({ isOpen: false, mode: 'create', entity: null });
    // Sem isso, o "Novo Equipamento" seguinte abriria preenchido com o que foi
    // duplicado antes.
    setDuplicarDe(null);
  };

  const handleSubmitUC = async (data: any) => {
    try {

      let criado: Equipamento | null = null;

      if (modalUC.mode === 'create') {
        criado = await createEquipamento(data);
      } else if (modalUC.mode === 'edit' && modalUC.entity) {
        await updateEquipamento(modalUC.entity.id, data);
      }

      // Recarregar dados após salvar
      await loadEquipamentos(filters);

      // Quem fecha o sheet é o próprio sheet: depois de criar, ele ainda tem
      // trabalho a fazer com o id novo (subir a foto, os anexos e vincular o
      // plano). Fechar aqui o desmontaria no meio disso.
      return criado;

    } catch (error) {
      console.error('❌ [EQUIPAMENTOS PAGE] Erro ao salvar equipamento UC:', error);
      toast.error('Não foi possível salvar o equipamento', {
        description: error instanceof Error ? error.message : 'Tente de novo em instantes.',
      });
    }
  };

  // ============================================================================
  // HANDLERS DOS MODAIS UAR
  // ============================================================================
  const openUARModal = (mode: 'create' | 'edit' | 'view', entity: Equipamento | null = null, equipamentoPai: Equipamento | null = null) => {
    setModalUAR({ isOpen: true, mode, entity, equipamentoPai });
  };

  const closeUARModal = () => {
    setModalUAR({ isOpen: false, mode: 'create', entity: null, equipamentoPai: null });
    // Sem isto, o proximo "novo componente" abriria preenchido com o que foi
    // duplicado antes.
    setDuplicarDe(null);
  };

  const handleSubmitUAR = async (data: any) => {
    try {
      let criado: Equipamento | null = null;

      if (modalUAR.mode === 'create') {
        criado = await createEquipamento(data);
      } else if (modalUAR.mode === 'edit' && modalUAR.entity) {
        await updateEquipamento(modalUAR.entity.id, data);
      }

      closeUARModal();
      await loadEquipamentos(filters);

      // Devolvido para o sheet subir a foto que ficou pendente ate existir id.
      return criado;
    } catch (error) {
      console.error('Erro ao salvar componente UAR:', error);
    }
  };

  /** O lote nao passa pelo onSubmit: cria os N por endpoint proprio. */
  const handleUARsCriadosEmLote = async () => {
    closeUARModal();
    await loadEquipamentos(filters);
  };

  // ============================================================================
  // HANDLER PARA SALVAR UARs (usado pelo EquipamentoUCModal)
  // ============================================================================
  const handleSalvarUARs = async (ucId: string, uars: Equipamento[]) => {
    const result = await salvarComponentesUARLote(ucId, uars);
    await loadEquipamentos(filters);
  };

  // ============================================================================
  // HANDLERS GERAIS DA TABELA
  // ============================================================================
  const handleView = (equipamento: Equipamento) => {
    if (equipamento.classificacao === 'UC') {
      openUCModal('view', equipamento);
    } else {
      // CORRIGIDO: converter equipamentoPai para Equipamento completo
      const equipamentoPaiCompleto = equipamento.equipamentoPai ? {
        ...equipamento.equipamentoPai,
        // Preencher campos obrigatórios que podem estar faltando
        nome: equipamento.equipamentoPai.nome,
        classificacao: 'UC' as const,
        criticidade: equipamento.equipamentoPai.criticidade,
        criadoEm: equipamento.equipamentoPai.criadoEm,
        totalComponentes: 0
      } as Equipamento : null;
      
      openUARModal('view', equipamento, equipamentoPaiCompleto);
    }
  };

  const handleEdit = (equipamento: Equipamento) => {
    if (equipamento.classificacao === 'UC') {
      openUCModal('edit', equipamento);
    } else {
      // CORRIGIDO: converter equipamentoPai para Equipamento completo
      const equipamentoPaiCompleto = equipamento.equipamentoPai ? {
        ...equipamento.equipamentoPai,
        nome: equipamento.equipamentoPai.nome,
        classificacao: 'UC' as const,
        criticidade: equipamento.equipamentoPai.criticidade,
        criadoEm: equipamento.equipamentoPai.criadoEm,
        totalComponentes: 0
      } as Equipamento : null;
      
      openUARModal('edit', equipamento, equipamentoPaiCompleto);
    }
  };

  const handleDelete = (equipamento: Equipamento) => {
    setDeleteDialog({
      isOpen: true,
      equipamento
    });
  };

  const handleDeleteConfirm = async () => {
    if (!deleteDialog.equipamento) return;

    try {
      await deleteEquipamento(deleteDialog.equipamento.id);

      toast.success('Equipamento removido!', {
        description: `${deleteDialog.equipamento.nome} foi removido com sucesso.`,
        duration: 4000,
      });

      // Recarregar dados
      await loadEquipamentos(filters);

    } catch (error: any) {
      const errorMessage = error?.response?.data?.error?.message ||
                          error?.response?.data?.message ||
                          error?.message ||
                          'Erro desconhecido ao remover equipamento';

      toast.error('Erro ao remover equipamento', {
        description: errorMessage,
        duration: 6000,
      });
    } finally {
      setDeleteDialog({ isOpen: false, equipamento: null });
    }
  };

  // ============================================================================
  // NAVEGAÇÃO
  // ============================================================================
  // Volta para quem abriu (Plantas ou Instalações); link direto cai em Plantas.
  const handleBackToPlantas = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/cadastros/plantas');
  };

  const handleClearPlantaFilter = () => {
    setFilters(initialFilters);
  };

  // ============================================================================
  // PREPARAR COLUNAS DA TABELA
  // ============================================================================
  const tableColumns = getEquipamentosTableColumns();

  // Preparar dados de paginação
  const pagination = {
    page: currentPage,
    limit: limiteValido(filters.limit, POR_PAGINA_PADRAO),
    total,
    totalPages,
    hasNextPage: currentPage < totalPages,
    hasPreviousPage: currentPage > 1
  };

  const filtrado = (plantaInfo || unidadeInfo) != null;
  const nomeContexto = unidadeInfo?.nome ?? plantaInfo?.nome;
  const temFiltro =
    !!filters.search ||
    ['proprietarioId', 'plantaId', 'unidadeId', 'classificacao', 'criticidade'].some(
      (k) => (filters as unknown as Record<string, unknown>)[k] !== 'all',
    );
  const recarregar = () => {
    void loadEquipamentos({ ...filters, page: paginaValida(filters.page), limit: limiteValido(filters.limit, POR_PAGINA_PADRAO) });
  };

  // ============================================================================
  // RENDER
  // ============================================================================
  return (
    <Layout>
      <Layout.Main>
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title={filtrado ? `Equipamentos · ${nomeContexto}` : 'Equipamentos'}
            icon={Box}
            count={loading && equipamentos.length === 0 ? undefined : total}
            onBack={filtrado ? handleBackToPlantas : undefined}
            backLabel="Voltar"
            description={
              filtrado
                ? [unidadeInfo ? 'Equipamentos desta instalação' : 'Equipamentos desta planta', !unidadeInfo && plantaInfo?.localizacao]
                    .filter(Boolean)
                    .join(' · ')
                : 'Equipamentos de cada instalação e os componentes de cada um'
            }
            actions={
              filtrado ? (
                <button type="button" className="btn-minimal-outline" onClick={handleClearPlantaFilter}>
                  Ver todos
                </button>
              ) : undefined
            }
          />

          <div className="flex flex-col gap-4 mb-6">
            {/* Falha ao carregar as opções dos filtros */}
            {filtersError && (
              <Aviso
                tom="aviso"
                titulo="Não foi possível carregar as opções dos filtros"
                acao={
                  <button type="button" className="btn-minimal-outline" onClick={clearFiltersError}>
                    Tentar de novo
                  </button>
                }
              >
                {filtersError}. A lista pode estar desatualizada.
              </Aviso>
            )}

            {/* Filtros e Botões */}
            <div className="flex flex-col lg:flex-row gap-3 lg:items-start">
              {/* Filtros */}
              <div className="flex-1">
                <BaseFilters
                  filters={filters}
                  config={createEquipamentosFilterConfig(
                    proprietarios,
                    plantas,
                    loadingProprietarios,
                    loadingPlantas,
                    unidades,
                    loadingUnidades,
                    vePorProprietario // filtro de proprietário só para papéis globais
                  )}
                  onFilterChange={handleFilterChange}
                />
              </div>

              {/* Botões de Ação */}
              <div className="flex flex-row gap-2 w-full lg:w-auto">
                <BotaoAtualizar onClick={recarregar} carregando={loading} />
                {podeCadastrar && (
                  <button
                    onClick={() => openUCModal('create')}
                    className="btn-minimal-primary flex-1 lg:flex-none whitespace-nowrap"
                    disabled={loading}
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    Novo equipamento
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="sm:flex-1 sm:min-h-64">
            <BaseTable
              data={equipamentos}
              columns={tableColumns}
              pagination={pagination}
              loading={loading}
              onPageChange={handlePageChange}
              onLimitChange={handleLimitChange}
              onView={handleView}
              onEdit={podeCadastrar ? handleEdit : undefined}
              onDelete={podeCadastrar ? handleDelete : undefined}
              customActions={
                podeCadastrar
                  ? [
                      {
                        key: 'duplicar',
                        label: 'Duplicar',
                        icon: Copy,
                        handler: handleDuplicar,
                        // O UAR so pode ser duplicado quando se sabe o pai: sem
                        // ele o componente nao teria onde encaixar.
                        condition: (equipamento: Equipamento) =>
                          equipamento.classificacao === 'UC' ||
                          Boolean(equipamento.equipamentoPaiId || equipamento.equipamentoPai),
                      },
                    ]
                  : []
              }
              error={error && equipamentos.length === 0 ? error : undefined}
              onRetry={recarregar}
              emptyMessage={
                nomeContexto
                  ? `Nenhum equipamento em ${nomeContexto}.`
                  : temFiltro
                    ? 'Nenhum equipamento com estes filtros.'
                    : 'Nenhum equipamento cadastrado.'
              }
              emptyIcon={<Wrench className="h-8 w-8 text-muted-foreground/50" />}
              emptyAction={
                temFiltro && !filtrado ? (
                  <button type="button" className="btn-minimal-outline" onClick={handleClearPlantaFilter}>
                    Limpar filtros
                  </button>
                ) : podeCadastrar ? (
                  <button type="button" className="btn-minimal-primary" onClick={() => openUCModal('create')}>
                    <Plus className="mr-2 h-4 w-4" />
                    Novo equipamento
                  </button>
                ) : undefined
              }
            />
          </div>
        </div>

        {/* ============================================================================ */}
        {/* MODAIS SEPARADOS PARA UC E UAR */}
        {/* ============================================================================ */}
        
        {/* Modal para Equipamentos UC */}
        <EquipamentoUCModal
          isOpen={modalUC.isOpen}
          mode={modalUC.mode}
          entity={modalUC.entity}
          duplicarDe={duplicarDe}
          aoCriarEmLote={async (total) => {
            await loadEquipamentos(filters);
            toast.success(`${total} equipamentos cadastrados!`, {
              description: 'Vincule o plano de manutenção de cada um pela tela do equipamento.',
              duration: 5000,
            });
          }}
          onClose={closeUCModal}
          onSubmit={handleSubmitUC}
          onDelete={handleDelete}
          onSaveUARs={handleSalvarUARs}
          renderSecaoExtra={renderSecaoExtraUC}
          renderCampoDadosBasicos={renderCampoDadosBasicosUC}
          renderHistorico={renderHistoricoUC}
          mostrarSupervisorio={mostrarSupervisorio}
        />

        {/* Modal para Componentes UAR */}
        <ComponenteUARModal
          isOpen={modalUAR.isOpen}
          mode={modalUAR.mode}
          entity={modalUAR.entity}
          equipamentoPai={modalUAR.equipamentoPai}
          onClose={closeUARModal}
          onSubmit={handleSubmitUAR}
          aoCriarEmLote={handleUARsCriadosEmLote}
          duplicarDe={modalUAR.mode === 'create' ? duplicarDe : null}
        />

        {/* AlertDialog para confirmação de exclusão */}
        <AlertDialog open={deleteDialog.isOpen} onOpenChange={(open) => !open && setDeleteDialog({ isOpen: false, equipamento: null })}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remover equipamento?</AlertDialogTitle>
              <AlertDialogDescription>
                Tem certeza que deseja remover o equipamento <strong>{deleteDialog.equipamento?.nome}</strong>?
                {deleteDialog.equipamento?.classificacao === 'UC' && deleteDialog.equipamento?.totalComponentes > 0 && (
                  <>
                    <br /><br />
                    <span className="font-medium nx-tom-aviso nx-tom-texto">
                      Este equipamento tem {deleteDialog.equipamento.totalComponentes} componente(s) vinculado(s).
                      Eles também serão removidos.
                    </span>
                  </>
                )}
                <br /><br />
                Esta ação não pode ser desfeita.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDeleteConfirm}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Remover
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Layout.Main>
    </Layout>
  );
}