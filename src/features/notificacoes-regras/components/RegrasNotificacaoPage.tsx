import { useState } from 'react';
import { BellRing, Plus, SearchX } from 'lucide-react';
import { BotaoAtualizar } from '@/core/components/common/padrao';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { BaseTable } from '@/components/common/base-table/BaseTable';
import { BaseFilters } from '@/components/common/base-filters/BaseFilters';
import { useGenericModal } from '@/hooks/useGenericModal';
import { toast } from '@/hooks/use-toast';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { RegraNotificacao, RegraNotificacaoLinha, RegrasNotificacaoService } from '@/services/regras-notificacao.services';
import { useRegrasNotificacao } from '../hooks/useRegrasNotificacao';
import { regrasNotificacaoColumns, regrasNotificacaoFilters } from '../config';
import { RegraNotificacaoModal } from './RegraNotificacaoModal';

/** NEXON-25 — Configurações › Notificações. */
export function RegrasNotificacaoPage() {
  const { regras, total, loading, erro, filters, setFilters, refresh } = useRegrasNotificacao();
  const { modalState, openModal, closeModal } = useGenericModal<RegraNotificacaoLinha>();
  const [paraExcluir, setParaExcluir] = useState<RegraNotificacao | null>(null);
  const [excluindo, setExcluindo] = useState(false);

  const excluir = async () => {
    if (!paraExcluir) return;
    setExcluindo(true);
    try {
      await RegrasNotificacaoService.remove(paraExcluir.id);
      toast({ title: 'Regra excluída' });
      refresh();
    } catch {
      toast({ title: 'Erro ao excluir', variant: 'destructive' });
    } finally {
      setExcluindo(false);
      setParaExcluir(null);
    }
  };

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
            description="Quem é avisado, de quê e por qual canal. Os avisos aparecem em Histórico de eventos."
          />

          <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
            <div className="flex-1">
              <BaseFilters filters={filters} onFilterChange={setFilters} config={regrasNotificacaoFilters} />
            </div>
            <BotaoAtualizar onClick={refresh} carregando={loading} />
            <button
              onClick={() => openModal('create')}
              className="btn-minimal-primary flex-1 lg:flex-none whitespace-nowrap"
            >
              <Plus className="mr-2 h-4 w-4" />
              <span>Nova regra</span>
            </button>
          </div>

          <div className="sm:flex-1 sm:min-h-64">
            <BaseTable
              data={regras}
              columns={regrasNotificacaoColumns}
              loading={loading}
              pagination={{
                page: filters.page,
                limit: filters.limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / filters.limit)),
              }}
              onPageChange={(page) => setFilters({ page })}
              onLimitChange={(limit) => setFilters({ limit, page: 1 })}
              onView={(r) => openModal('view', r)}
              onEdit={(r) => openModal('edit', r)}
              onDelete={(r) => setParaExcluir(r)}
              error={erro}
              onRetry={refresh}
              emptyIcon={filtrando ? <SearchX className="h-5 w-5" /> : undefined}
              emptyMessage={filtrando ? 'Nenhuma regra com esses filtros' : 'Nenhuma regra de notificação ainda'}
              emptyDescription={filtrando ? 'Tente outro evento, canal ou busca.' : 'Diga quem deve ser avisado, de quê e por qual canal.'}
              emptyAction={
                filtrando ? (
                  <button className="btn-minimal-outline" onClick={limparFiltros}>
                    Limpar filtros
                  </button>
                ) : (
                  <button className="btn-minimal-primary" onClick={() => openModal('create')}>
                    <Plus className="mr-2 h-4 w-4" />
                    Nova regra
                  </button>
                )
              }
            />
          </div>
        </div>

        <RegraNotificacaoModal
          isOpen={modalState.isOpen}
          mode={modalState.mode as 'create' | 'edit' | 'view'}
          regra={modalState.entity}
          onClose={closeModal}
          onSuccess={refresh}
        />

        <AlertDialog open={!!paraExcluir} onOpenChange={(o) => !o && !excluindo && setParaExcluir(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir regra?</AlertDialogTitle>
              <AlertDialogDescription>
                {paraExcluir ? `"${paraExcluir.nome}" deixa de avisar as pessoas dela.` : ''}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={excluir} disabled={excluindo}>
                {excluindo ? 'Excluindo…' : 'Excluir'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Layout.Main>
    </Layout>
  );
}
