// src/features/plantas/components/PlantasPage.tsx - VERSÃO ATUALIZADA
import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { Layout } from '@/core/components/common/Layout';
import { TitleCard } from '@/core/components/common/title-card';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import { Share2, Unlink } from 'lucide-react';
import { useSincronizacao, OUTRO_PRODUTO } from '@/core/features/sincronizacao';
import { BaseFilters } from '@/core/components/common/base-filters/BaseFilters';
import { PlantaModal } from './planta-modal';
import { InstalacoesExpandedRow } from './InstalacoesExpandedRow';
import { UnidadeModal } from '@/core/features/unidades/components/unidade-modal';
import { useUnidades } from '@/core/context/hooks';
import type { Unidade } from '@/core/features/unidades/types';
import { Button } from '@/core/components/ui/button';
import { Plus, Factory, RefreshCw, Filter } from 'lucide-react';
import { useGenericModal } from '@/core/hooks/useGenericModal';
import { toast } from '@/core/hooks/use-toast';
import { PlantasFilters } from '../types';
import { plantasTableColumnsPara } from '../config/table-config';
import { useProprietarios } from '../config/filter-config';
import { useUserStore, usePlantasFeature, useHttpClient } from '@/core/context/hooks';
import { unwrapApiResponse } from '@/core/lib/utils';
import { useEstadoLembrado, useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';

const initialFilters: PlantasFilters = {
  search: '',
  proprietarioId: 'all',
  page: 1,
  limit: POR_PAGINA_PADRAO
};

interface PlantasPageProps {
  /**
   * Mostra subgrupo tarifario, demandas e os checkboxes de perfil no sheet da
   * instalacao. Sao detalhe de faturamento: o supervisorio precisa deles, o
   * Service nao.
   */
  mostrarTarifacao?: boolean;
}

export function PlantasPage({ mostrarTarifacao = false }: PlantasPageProps = {}) {
  const location = useLocation();
  const { capacidades, isAdmin } = useUserStore();
  // NEXON-20: criar/editar planta e instalação é cadastro técnico (Admin,
  // Analista de automação); o proprietário não vê o próprio nome na lista.
  // Sem capacidades (host antigo do pacote) vale o isAdmin de antes.
  const podeCadastrar = capacidades ? capacidades.cadastroTecnico : isAdmin();
  const verNomeProprietario = capacidades?.verNomeProprietario ?? true;
  const httpClient = useHttpClient();
  const plantasFeature = usePlantasFeature();

  // Estados locais
  const [plantas, setPlantas] = useState<any[]>([]);

  // Estado de compartilhamento das plantas DESTA pagina, numa consulta so.
  const sincronizacao = useSincronizacao('plantas', plantas.map(p => p?.id).filter(Boolean));
  const [totalPlantas, setTotalPlantas] = useState(0);
  const [loading, setLoading] = useState(true);
  // Busca, página e proprietário na URL e lembrados para a próxima visita.
  const [filters, setFilters] = useFiltrosNaUrl('cadastros:plantas', initialFilters);

  // Só para resolver o nome do proprietário quando a página é aberta com
  // ?proprietarioId= vindo da tela de usuários — não existe mais combobox.
  const { proprietarios } = useProprietarios();

  // Um campo de texto, e só. O backend procura o termo no nome da planta, no
  // CNPJ, na localização e também no nome do proprietário, então o combobox
  // separado virou um clique a mais para chegar no mesmo lugar.
  const filterConfig = useMemo(
    () => [
      {
        key: 'search',
        type: 'search' as const,
        placeholder: 'Buscar por nome, proprietário, CNPJ ou localização...',
        className: 'lg:col-span-2'
      }
    ],
    []
  );

  // Modal state
  const {
    modalState,
    openModal,
    closeModal
  } = useGenericModal<any>();

  // Linha expandida: as instalacoes da planta. Substitui a pagina
  // /cadastros/unidades, que deixou de existir.
  // Lembrada: ao voltar dos equipamentos, a planta continua aberta.
  const [plantaExpandidaId, setPlantaExpandidaId] = useEstadoLembrado<string | null>('cadastros:plantas:aberta', null);
  /**
   * Instalacoes da planta expandida, e o sheet delas.
   *
   * Mora AQUI, e nao dentro da linha expandida, porque la o BaseModal acabava
   * dentro de um <TableCell> e o formulario abria vazio. E tambem como a
   * pagina de unidades fazia antes de ser removida.
   */
  // useGenericModal, e nao useState cru: e o mesmo caminho que a pagina de
  // unidades usava quando o sheet carregava. O closeModal dele zera a entity,
  // e o BaseModal depende desse ciclo para re-semear o formData.
  const {
    modalState: instalacaoModal,
    openModal: abrirInstalacao,
    closeModal: fecharInstalacao,
  } = useGenericModal<Unidade>();

  const {
    unidades: instalacoes,
    isLoading: carregandoInstalacoes,
    refetch: recarregarInstalacoes,
    createUnidade,
    updateUnidade,
    deleteUnidade,
  } = useUnidades(
    plantaExpandidaId ? { plantaId: plantaExpandidaId, page: 1, limit: 100 } : { limit: 1 },
  );

  const handleRowToggle = useCallback((planta: any) => {
    const id = planta?.id?.trim() || '';
    setPlantaExpandidaId((atual) => (atual === id ? null : id));
  }, []);

  const handleNovaInstalacao = useCallback((planta: any) => {
    const id = planta?.id?.trim() || null;
    setPlantaExpandidaId(id);
    // A planta ja vem da linha em que se clicou — nao faz sentido pedir de novo
    // algo que o clique ja disse.
    //
    // Estado e cidade vao junto porque o formulario NAO tem campo para eles:
    // quem os preenchia era o efeito colateral de escolher a planta no
    // combobox, e aqui a planta ja vem escolhida, entao esse efeito nunca
    // acontecia. O cadastro entao ia sem estado e o backend recusava com
    // "Estado deve conter 2 letras maiusculas" — sobre um campo que nao existe
    // na tela para se corrigir.
    //
    // Os dois caminhos de leitura sao de proposito: a planta desta LINHA vem
    // com o endereco aninhado (Planta.endereco.uf), enquanto a lista que
    // alimenta o combobox achata para planta.uf. Ler so uma das formas funciona
    // num caminho e devolve undefined no outro.
    const endereco = (planta as any)?.endereco || {};
    const uf = String(endereco.uf ?? planta?.uf ?? '').trim();
    const cidade = String(endereco.cidade ?? planta?.cidade ?? '').trim();

    abrirInstalacao('create', {
      plantaId: id,
      estado: uf,
      cidade,
    } as unknown as Unidade);
  }, []);

  // Descarta resposta de requisição atrasada. Clicar rápido entre páginas
  // podia fazer a resposta da página 1 chegar DEPOIS da página 2 e
  // sobrescrever a lista, com a paginação já marcando outra página.
  const requisicaoRef = useRef(0);

  // ✅ FUNÇÃO: Buscar plantas da API
  const fetchPlantas = async (currentFilters: PlantasFilters) => {
    const minhaVez = ++requisicaoRef.current;
    try {
      setLoading(true);

      const params: any = {
        page: paginaValida(currentFilters.page),
        limit: limiteValido(currentFilters.limit, POR_PAGINA_PADRAO),
        search: currentFilters.search || undefined,
        proprietarioId: currentFilters.proprietarioId !== 'all' ? currentFilters.proprietarioId : undefined,
        orderBy: 'nome',
        orderDirection: 'asc'
      };


      const response = await httpClient.get('/plantas', { params });
      if (minhaVez !== requisicaoRef.current) return;

      const { data: plantasData, pagination: paginationData } = unwrapApiResponse(response.data);
      setPlantas(plantasData);
      setTotalPlantas(paginationData.total || plantasData.length);

    } catch (error: any) {
      if (minhaVez !== requisicaoRef.current) return;

      console.error('[PLANTAS PAGE] Erro ao carregar plantas:', error);
      toast({
        title: "Erro ao carregar plantas",
        description: error.message || "Não foi possível carregar a lista de plantas.",
        variant: "destructive",
      });
      setPlantas([]);
      setTotalPlantas(0);
    } finally {
      if (minhaVez === requisicaoRef.current) setLoading(false);
    }
  };

  // Os filtros já nascem da URL (?proprietarioId= vindo de usuários) ou da
  // última visita; aqui só a primeira busca.
  useEffect(() => {
    fetchPlantas(filters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ✅ HANDLER: Mudança de filtros
  const handleFilterChange = (newFilters: Partial<PlantasFilters>) => {
    
    const updatedFilters = {
      ...filters,
      ...newFilters,
      page: newFilters.page || 1 // Reset página quando outros filtros mudarem
    };
    
    setFilters(updatedFilters);
    fetchPlantas(updatedFilters);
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
    fetchPlantas(filters);
  };

  // ✅ FUNÇÃO: Informações do proprietário selecionado
  const getProprietarioInfo = () => {
    if (filters.proprietarioId === 'all' || !filters.proprietarioId) return null;
    
    // Tentar pegar o nome da URL primeiro
    const urlParams = new URLSearchParams(location.search);
    const proprietarioNome = urlParams.get('proprietarioNome');
    
    if (proprietarioNome) {
      return {
        id: filters.proprietarioId,
        nome: decodeURIComponent(proprietarioNome)
      };
    }
    
    // Se não tiver na URL, buscar nos proprietários carregados
    const proprietario = proprietarios.find(p => p.id === filters.proprietarioId);
    return proprietario ? { id: proprietario.id, nome: proprietario.nome } : null;
  };

  const proprietarioInfo = getProprietarioInfo();
  const filteredByProprietario = !!proprietarioInfo;

  // ✅ HANDLER: Buscar dados detalhados da planta para modal
  const fetchPlantaDetails = async (id: string): Promise<any | null> => {
    try {
      return await plantasFeature.obterPlanta(id);
    } catch (error: any) {
      console.error('❌ [PLANTAS PAGE] Erro ao buscar detalhes da planta:', error);
      toast({
        title: "Erro ao carregar planta",
        description: error.message || "Não foi possível carregar os detalhes da planta.",
        variant: "destructive",
      });
      return null;
    }
  };

  // ✅ HANDLER: Visualizar planta (otimista)
  const handleView = async (planta: any) => {
    // Abrir modal IMEDIATAMENTE com dados básicos
    openModal('view', planta);
    // Carregar detalhes em background
    try {
      const detailedPlanta = await fetchPlantaDetails(planta.id);
      if (detailedPlanta) {
        openModal('view', detailedPlanta);
      }
    } catch (error) {
      // Se falhar ao buscar detalhes, fechar modal
      closeModal();
    }
  };

  // ✅ HANDLER: Editar planta (otimista)
  const handleEdit = async (planta: any) => {
    // Abrir modal IMEDIATAMENTE com dados básicos
    openModal('edit', planta);
    // Carregar detalhes em background
    try {
      const detailedPlanta = await fetchPlantaDetails(planta.id);
      if (detailedPlanta) {
        openModal('edit', detailedPlanta);
      }
    } catch (error) {
      // Se falhar ao buscar detalhes, fechar modal
      closeModal();
    }
  };

  // ✅ HANDLER: Sucesso ao salvar planta
  const handleModalSuccess = () => {
    fetchPlantas(filters);
    closeModal();
  };

  // Volta o proprietário para "todos"; useFiltrosNaUrl tira o parâmetro da URL.
  const handleClearProprietarioFilter = () => {
    handleFilterChange({ proprietarioId: 'all' });
  };


  // ✅ CALCULAR PAGINAÇÃO
  const limite = limiteValido(filters.limit, POR_PAGINA_PADRAO);
  const pagination = {
    page: paginaValida(filters.page),
    limit: limite,
    total: totalPlantas,
    totalPages: Math.max(1, Math.ceil(totalPlantas / limite))
  };

  return (
    <Layout>
      <Layout.Main>
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Plantas"
            description="Gerencie as plantas cadastradas no sistema"
          />
          
          {/* ✅ Filtros e Ações */}
          <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
            {/* Filtros */}
            <div className="flex-1">
              <BaseFilters
                filters={filters}
                config={filterConfig}
                onFilterChange={handleFilterChange}
              />
            </div>

            {/* Botões */}
            <div className="flex flex-row gap-2 w-full lg:w-auto">
              <button
                onClick={handleRefresh}
                disabled={loading}
                className="btn-minimal-outline flex-1 lg:flex-none whitespace-nowrap"
              >
                <RefreshCw className={`h-4 w-4 md:mr-2 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden md:inline">Atualizar</span>
              </button>

              {podeCadastrar && (
                <button
                  onClick={() => openModal('create')}
                  className="btn-minimal-primary flex-1 lg:flex-none whitespace-nowrap"
                >
                  <Plus className="h-4 w-4 md:mr-2" />
                  <span className="hidden md:inline">Nova Planta</span>
                </button>
              )}
            </div>
          </div>

          {/* Filtro de proprietário vindo da URL (tela de usuários). Sem
              combobox, este aviso é a única pista de que a lista está
              recortada — por isso vem com o botão de limpar junto. */}
          {filters.proprietarioId !== 'all' && proprietarioInfo && (
            <div className="flex items-center gap-2 mb-4 text-sm text-muted-foreground">
              <Filter className="h-4 w-4" />
              <span>
                {verNomeProprietario
                  ? `Mostrando apenas plantas de "${proprietarioInfo.nome}"`
                  : 'Mostrando apenas as suas plantas'}
              </span>
              <button
                onClick={handleClearProprietarioFilter}
                className="text-foreground underline underline-offset-2 hover:no-underline"
              >
                Limpar
              </button>
            </div>
          )}

          {/* ✅ Tabela */}
          <div className="sm:flex-1 sm:min-h-64">
            <BaseTable
              data={plantas}
              columns={plantasTableColumnsPara(verNomeProprietario)}
              pagination={pagination}
              loading={loading}
              onPageChange={handlePageChange}
              onLimitChange={handleLimitChange}
              onView={handleView}
              onEdit={podeCadastrar ? handleEdit : undefined}
              customActions={
                podeCadastrar
                  ? [
                      {
                        key: 'nova_instalacao',
                        label: 'Nova instalação',
                        icon: <Plus className="h-4 w-4" />,
                        handler: handleNovaInstalacao,
                      },
                      {
                        // Duas acoes com `condition` em vez de um botao com
                        // rotulo dinamico: `TableAction.label` e string, e
                        // `icon` como funcao seria confundido com componente
                        // React pelo renderizador.
                        key: 'compartilhar',
                        label: `Compartilhar com o ${OUTRO_PRODUTO}`,
                        icon: <Share2 className="h-4 w-4" />,
                        condition: (planta: any) =>
                          !sincronizacao.estados[planta?.id?.trim()]?.compartilhado,
                        handler: (planta: any) => {
                          void sincronizacao.compartilhar(planta?.id);
                        },
                      },
                      {
                        key: 'parar_compartilhar',
                        label: 'Parar de compartilhar',
                        icon: <Unlink className="h-4 w-4" />,
                        condition: (planta: any) =>
                          !!sincronizacao.estados[planta?.id?.trim()]?.compartilhado,
                        handler: (planta: any) => {
                          void sincronizacao.pararDeCompartilhar(planta?.id);
                        },
                      },
                    ]
                  : []
              }
              expandedRowId={plantaExpandidaId}
              onRowToggle={handleRowToggle}
              renderExpandedRow={(planta: any) => (
                <InstalacoesExpandedRow
                  unidades={(instalacoes ?? []) as Unidade[]}
                  carregando={carregandoInstalacoes}
                  somenteLeitura={!podeCadastrar}
                  onVisualizar={(unidade) => abrirInstalacao('view', unidade)}
                  onEditar={(unidade) => abrirInstalacao('edit', unidade)}
                  plantaId={planta?.id?.trim()}
                  proprietarioId={planta?.proprietarioId?.trim()}
                />
              )}
              emptyMessage={
                filteredByProprietario && proprietarioInfo
                  ? `Nenhuma planta encontrada para ${proprietarioInfo.nome}.`
                  : filters.search
                  ? `Nenhuma planta encontrada para "${filters.search}".`
                  : "Nenhuma planta encontrada."
              }
              emptyIcon={<Factory className="h-8 w-8 text-muted-foreground/50" />}
            />
          </div>
        </div>

        {/* ✅ Modal integrado com delete */}
        <UnidadeModal
          isOpen={instalacaoModal.isOpen}
          mode={instalacaoModal.mode}
          unidade={instalacaoModal.entity ?? null}
          onClose={fecharInstalacao}
          onSuccess={async () => {
            fecharInstalacao();
            await recarregarInstalacoes?.();
          }}
          createUnidade={createUnidade}
          updateUnidade={updateUnidade}
          deleteUnidade={deleteUnidade}
          mostrarTarifacao={mostrarTarifacao}
        />

        <PlantaModal
          isOpen={modalState.isOpen}
          mode={modalState.mode}
          planta={modalState.entity}
          onClose={closeModal}
          onSuccess={handleModalSuccess}
          proprietarioIdDefault={filters.proprietarioId !== 'all' ? filters.proprietarioId : undefined}
        />
      </Layout.Main>
    </Layout>
  );
}