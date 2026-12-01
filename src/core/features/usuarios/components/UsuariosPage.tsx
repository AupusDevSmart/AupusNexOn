
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Layout } from '@/core/components/common/Layout';
import { TitleCard } from '@/core/components/common/TitleCard';
import { Plus } from 'lucide-react';
import { UsuariosTable } from './usuarios-table';
import { UsuariosFilters } from './usuarios-filters';
import { UsuarioModal } from './usuario-modal';
import { useUsuarios } from '@/core/context/hooks';
import { Usuario, ModalState } from '../types';
import { AcessoOperadorSheet } from './acesso-operador/AcessoOperadorSheet';

interface UsuariosPageProps {
  /** Abas da tela (equipe Aupus: Contas | Todos os usuários), no cabeçalho como no padrão. */
  abas?: ReactNode;
}

export function UsuariosPage({ abas }: UsuariosPageProps = {}) {
  const navigate = useNavigate();
  
  // Busca, filtros, página e itens por página na URL e lembrados ao voltar (NEXON-156).
  const {
    usuarios,
    loading,
    pagination,
    filters,
    handleFilterChange,
    handlePageChange,
    handleLimitChange,
    refetch
  } = useUsuarios({ naUrl: true });


  // Estado do modal de usuário
  const [modalState, setModalState] = useState<ModalState>({
    isOpen: false,
    mode: 'create',
    usuario: null
  });

  const handleOpenModal = (mode: ModalState['mode'], usuario: Usuario | null = null): void => {
    setModalState({
      isOpen: true,
      mode,
      usuario
    });
  };

  const handleCloseModal = (): void => {
    setModalState({
      isOpen: false,
      mode: 'create',
      usuario: null
    });
  };

  const handleSuccess = (): void => {
    refetch();
    handleCloseModal();
  };

  // Aba "Acesso" do operador (NEXON-20): tela irmã do cadastro. Guarda o
  // usuário para a aba "Dados" voltar para ele.
  const [acesso, setAcesso] = useState<{ usuario: Usuario; novo: boolean } | null>(null);

  const handleAbrirAcesso = (usuario: Usuario, novo = false): void => {
    if (novo) refetch();
    setModalState({ isOpen: false, mode: 'create', usuario: null });
    setAcesso({ usuario, novo });
  };

  const handleVerDados = (): void => {
    if (!acesso) return;
    const { usuario } = acesso;
    setAcesso(null);
    setModalState({ isOpen: true, mode: 'edit', usuario });
  };

  // Handler para gerenciar plantas (só para proprietários)
  const handleGerenciarPlantas = (usuario: Usuario) => {
    // Fechar modal se estiver aberto
    if (modalState.isOpen) {
      handleCloseModal();
    }

    // A rota é /cadastros/plantas; /plantas não existe e cairia em tela branca.
    navigate(`/cadastros/plantas?proprietarioId=${usuario.id}&proprietarioNome=${encodeURIComponent(usuario.nome)}`);
  };

  return (
    <Layout>
      <Layout.Main>
        {/* Desktop: a tela ocupa a altura e só a tabela rola (NEXON-156). Celular: a página rola, com cartões. */}
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Usuários"
            description={
              loading && !pagination?.total
                ? 'Gerencie os usuários cadastrados no sistema'
                : `${pagination?.total ?? 0} ${pagination?.total === 1 ? 'usuário' : 'usuários'}${
                    (filters.role && filters.role !== 'all') || (filters.status && filters.status !== 'all') || filters.search
                      ? ' com estes filtros'
                      : ' cadastrados'
                  } · a chave na linha do operador abre as permissões de plantas`
            }
            actions={abas}
          />

          {/* Filtros e Botão de Cadastrar */}
          <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
            <div className="flex-1">
              <UsuariosFilters
                filters={filters}
                onFilterChange={handleFilterChange}
              />
            </div>
            <button
              onClick={() => handleOpenModal('create')}
              className="btn-minimal-primary w-full lg:w-auto lg:mt-0 whitespace-nowrap"
            >
              <Plus className="mr-2 h-4 w-4" />
              <span>Novo Usuário</span>
            </button>
          </div>

          {/* Tabela */}
          <div className="sm:flex-1 sm:min-h-64">
            <UsuariosTable
              usuarios={usuarios}
              loading={loading}
              pagination={pagination}
              onPageChange={handlePageChange}
              onLimitChange={handleLimitChange}
              onView={(usuario) => handleOpenModal('view', usuario)}
              onEdit={(usuario) => handleOpenModal('edit', usuario)}
              onPlantasClick={handleGerenciarPlantas}
              onAbrirAcesso={(u) => handleAbrirAcesso(u)}
            />
          </div>
        </div>

        {/* Modal do Usuário */}
        <UsuarioModal
          isOpen={modalState.isOpen}
          mode={modalState.mode}
          usuario={modalState.usuario}
          onClose={handleCloseModal}
          onSuccess={handleSuccess}
          onGerenciarPlantas={handleGerenciarPlantas}
          onAbrirAcesso={handleAbrirAcesso}
        />

        <AcessoOperadorSheet
          isOpen={!!acesso}
          operador={acesso ? { id: acesso.usuario.id, nome: acesso.usuario.nome, email: acesso.usuario.email } : null}
          novo={acesso?.novo}
          onClose={() => setAcesso(null)}
          onVerDados={handleVerDados}
        />
      </Layout.Main>
    </Layout>
  );
}