import { useState } from 'react';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { BaseTable } from '@/components/common/base-table/BaseTable';
import { BaseFilters } from '@/components/common/base-filters/BaseFilters';
import { ListFilter, Plus, SearchX, Trash2 } from 'lucide-react';
import { BotaoAtualizar } from '@/core/components/common/padrao';
import { useGenericModal } from '@/hooks/useGenericModal';
import { toast } from '@/hooks/use-toast';
import { RegraLogModal } from './regra-log-modal';
import { useRegrasLogs } from '../hooks/useRegrasLogs';
import { regrasLogsTableColumns } from '../config/table-config';
import { regrasLogsFilterConfig } from '../config/filter-config';
import { RegraLog } from '../types';
import { RegrasLogsService } from '@/services/regras-logs.services';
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

export function RegrasLogsPage() {
  const { regras, total, loading, erro, filters, setFilters, refresh } = useRegrasLogs();
  const { modalState, openModal, closeModal } = useGenericModal<RegraLog>();
  // Exclusão de uma (ícone da linha) ou várias (seleção) — a mesma confirmação serve às duas.
  const [paraExcluir, setParaExcluir] = useState<string[]>([]);
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [excluindo, setExcluindo] = useState(false);

  const handleDelete = async () => {
    if (paraExcluir.length === 0) return;
    setExcluindo(true);
    try {
      if (paraExcluir.length === 1) {
        await RegrasLogsService.remove(paraExcluir[0]);
        toast({ title: 'Regra excluída' });
      } else {
        const r = await RegrasLogsService.removeMany(paraExcluir);
        toast({
          title: `${r.removidas} regra(s) excluída(s)`,
          description: r.falhas.length ? `${r.falhas.length} não puderam ser excluídas (sem permissão ou já removidas).` : undefined,
          variant: r.falhas.length ? 'destructive' : undefined,
        });
      }
      setSelecionadas((sel) => sel.filter((id) => !paraExcluir.includes(id)));
      refresh();
    } catch {
      toast({ title: 'Erro ao excluir', variant: 'destructive' });
    } finally {
      setExcluindo(false);
      setParaExcluir([]);
    }
  };

  const filtrando = !!filters.search || filters.equipamentoId !== 'all' || filters.severidade !== 'all' || filters.ativo !== 'all';
  const limparFiltros = () => setFilters({ search: '', equipamentoId: 'all', severidade: 'all', ativo: 'all', page: 1 });

  return (
    <Layout>
      <Layout.Main>
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Regras de logs"
            icon={ListFilter}
            count={!erro ? total : undefined}
            description="Quando um valor lido do equipamento sai do limite, a regra gera um log e um alarme."
          />

          <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
            <div className="flex-1">
              <BaseFilters
                filters={filters}
                onFilterChange={setFilters}
                config={regrasLogsFilterConfig}
              />
            </div>
            {selecionadas.length > 0 && (
              <button
                onClick={() => setParaExcluir(selecionadas)}
                className="btn-minimal-destructive w-full lg:w-auto whitespace-nowrap"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                <span>Excluir selecionadas ({selecionadas.length})</span>
              </button>
            )}
            <BotaoAtualizar onClick={refresh} carregando={loading} />
            <button
              onClick={() => openModal('create')}
              className="btn-minimal-primary w-full lg:w-auto lg:mt-0 whitespace-nowrap"
            >
              <Plus className="mr-2 h-4 w-4" />
              <span>Nova regra</span>
            </button>
          </div>

          <div className="sm:flex-1 sm:min-h-64">
            <BaseTable
              data={regras as any}
              columns={regrasLogsTableColumns as any}
              loading={loading}
              pagination={{
                page: filters.page,
                limit: filters.limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / filters.limit)),
              }}
              onPageChange={(page) => setFilters({ page })}
              onLimitChange={(limit) => setFilters({ limit, page: 1 })}
              onView={(regra: any) => openModal('view', regra)}
              onEdit={(regra: any) => openModal('edit', regra)}
              onDelete={(regra: any) => setParaExcluir([String(regra.id)])}
              selectedIds={selecionadas}
              onSelectionChange={setSelecionadas}
              error={erro}
              onRetry={refresh}
              emptyIcon={filtrando ? <SearchX className="h-5 w-5" /> : undefined}
              emptyMessage={filtrando ? 'Nenhuma regra com esses filtros' : 'Nenhuma regra cadastrada'}
              emptyDescription={filtrando ? 'Tente outro equipamento, severidade ou busca.' : 'Crie uma regra para gerar alarme quando um valor sair do limite.'}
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

        <RegraLogModal
          isOpen={modalState.isOpen}
          mode={modalState.mode}
          regra={modalState.entity}
          onClose={closeModal}
          onSuccess={refresh}
        />

        <AlertDialog open={paraExcluir.length > 0} onOpenChange={(o) => { if (!o && !excluindo) setParaExcluir([]); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{paraExcluir.length > 1 ? 'Excluir regras?' : 'Excluir regra?'}</AlertDialogTitle>
              <AlertDialogDescription>
                {paraExcluir.length > 1
                  ? `Excluir as ${paraExcluir.length} regras selecionadas? Os alarmes delas deixam de ser gerados.`
                  : 'Excluir esta regra? Os alarmes dela deixam de ser gerados.'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete} disabled={excluindo}>
                {excluindo ? 'Excluindo…' : paraExcluir.length > 1 ? `Excluir ${paraExcluir.length}` : 'Excluir'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Layout.Main>
    </Layout>
  );
}
