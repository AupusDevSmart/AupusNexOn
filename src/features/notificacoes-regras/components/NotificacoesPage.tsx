import { useState } from 'react';
import { BellRing, Plus, SearchX, Zap } from 'lucide-react';
import { BotaoAtualizar } from '@/core/components/common/padrao';
import { ComDica } from '@/components/ui/com-dica';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { BaseTable } from '@/components/common/base-table/BaseTable';
import { BaseFilters } from '@/components/common/base-filters/BaseFilters';
import { useGenericModal } from '@/hooks/useGenericModal';
import type { NotificacaoLinha } from '@/services/regras-notificacao.services';
import { useNotificacoes } from '../hooks/useNotificacoes';
import { notificacoesColumns, notificacoesFilters } from '../config';
import { DeteccaoDialog } from './DeteccaoDialog';
import { NotificacaoModal } from './NotificacaoModal';

/** NEXON-247 — Configurações › Notificações. */
export function NotificacoesPage() {
  const { notificacoes, total, loading, erro, filters, setFilters, refresh } = useNotificacoes();
  const { modalState, openModal, closeModal } = useGenericModal<NotificacaoLinha>();
  const [verDeteccao, setVerDeteccao] = useState(false);

  const filtrando = !!filters.search || filters.evento !== 'all' || filters.canal !== 'all' || filters.ativo !== 'all';
  const limparFiltros = () => setFilters({ search: '', evento: 'all', canal: 'all', ativo: 'all', page: 1 });

  return (
    <Layout>
      <Layout.Main>
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Notificações"
            icon={BellRing}
            count={!erro ? total : undefined}
            description="Quem é avisado, de quais equipamentos e por qual canal. Os avisos aparecem no Histórico de eventos."
          />

          <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
            <div className="flex-1">
              <BaseFilters filters={filters} onFilterChange={setFilters} config={notificacoesFilters} />
            </div>
            <ComDica dica="Como a falta de energia é detectada">
              <button
                type="button"
                className="btn-minimal-outline h-10 w-10 shrink-0 p-0"
                aria-label="Como a falta de energia é detectada"
                onClick={() => setVerDeteccao(true)}
              >
                <Zap className="h-4 w-4" />
              </button>
            </ComDica>
            <BotaoAtualizar onClick={refresh} carregando={loading} />
            <button
              onClick={() => openModal('create')}
              className="btn-minimal-primary flex-1 lg:flex-none whitespace-nowrap"
            >
              <Plus className="mr-2 h-4 w-4" />
              <span>Nova notificação</span>
            </button>
          </div>

          <div className="sm:flex-1 sm:min-h-64">
            <BaseTable
              data={notificacoes}
              columns={notificacoesColumns}
              loading={loading}
              pagination={{
                page: filters.page,
                limit: filters.limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / filters.limit)),
              }}
              onPageChange={(page) => setFilters({ page })}
              onLimitChange={(limit) => setFilters({ limit, page: 1 })}
              onRowClick={(n) => openModal('edit', n)}
              error={erro}
              onRetry={refresh}
              emptyIcon={filtrando ? <SearchX className="h-5 w-5" /> : undefined}
              emptyMessage={filtrando ? 'Nenhuma notificação com esses filtros' : 'Nenhuma notificação ainda'}
              emptyDescription={filtrando ? 'Tente outro evento, canal ou busca.' : 'Escolha os equipamentos, os eventos e quem deve ser avisado.'}
              emptyAction={
                filtrando ? (
                  <button className="btn-minimal-outline" onClick={limparFiltros}>
                    Limpar filtros
                  </button>
                ) : (
                  <button className="btn-minimal-primary" onClick={() => openModal('create')}>
                    <Plus className="mr-2 h-4 w-4" />
                    Nova notificação
                  </button>
                )
              }
            />
          </div>
        </div>

        <NotificacaoModal
          isOpen={modalState.isOpen}
          notificacao={modalState.mode === 'edit' ? modalState.entity : undefined}
          onClose={closeModal}
          onSuccess={refresh}
        />
        <DeteccaoDialog aberto={verDeteccao} onFechar={() => setVerDeteccao(false)} />
      </Layout.Main>
    </Layout>
  );
}
