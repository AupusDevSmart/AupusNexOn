import { useState } from 'react';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { BaseTable } from '@/components/common/base-table/BaseTable';
import { BaseFilters } from '@/components/common/base-filters/BaseFilters';
import { RefreshCw, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useGenericModal } from '@/hooks/useGenericModal';
import { toast } from '@/hooks/use-toast';
import { LogMqttDetailModal } from './log-mqtt-detail-modal';
import { useCapacidades } from '@/store/useUserStore';
import { useLogsMqtt } from '../hooks/useLogsMqtt';
import { logsMqttTableColumns } from '../config/table-config';
import { logsMqttFilterConfig } from '../config/filter-config';
import { LogMqtt } from '../types';
import { LogsMqttService } from '@/services/logs-mqtt.services';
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

export function LogsMqttPage() {
  const { logs, total, loading, filters, setFilters, refresh } = useLogsMqtt();
  const { modalState, openModal, closeModal } = useGenericModal<LogMqtt>();
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const capacidades = useCapacidades();

  const location = useLocation();
  const unidadeNome = (location.state as { unidadeNome?: string } | null)?.unidadeNome;
  const unidadeFiltrada = !!filters.unidadeId && filters.unidadeId !== 'all';

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await LogsMqttService.remove(deleteId);
      toast({ title: 'Log removido com sucesso' });
      refresh();
    } catch (error: any) {
      toast({ title: 'Erro ao remover log', variant: 'destructive' });
    } finally {
      setDeleteId(null);
    }
  };

  return (
    <Layout>
      <Layout.Main>
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Logs MQTT"
            description="Logs gerados pelas regras de monitoramento MQTT"
          />

          <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
            <div className="flex-1">
              <BaseFilters
                filters={filters}
                onFilterChange={setFilters}
                config={logsMqttFilterConfig}
              />
            </div>
            <button
              onClick={refresh}
              disabled={loading}
              className="btn-minimal-outline w-full lg:w-auto whitespace-nowrap"
            >
              <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>

          {unidadeFiltrada && (
            <div className="mb-4 flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-muted px-2 py-1 text-xs text-muted-foreground">
                Unidade: {unidadeNome ?? 'filtrada'}
                <button
                  type="button"
                  onClick={() => setFilters({ unidadeId: 'all' })}
                  aria-label="Remover filtro de unidade"
                  className="hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            </div>
          )}

          <div className="sm:flex-1 sm:min-h-64">
            <BaseTable
              data={logs as any}
              columns={logsMqttTableColumns as any}
              loading={loading}
              pagination={{
                page: filters.page,
                limit: filters.limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / filters.limit)),
              }}
              onPageChange={(page) => setFilters({ page })}
              onLimitChange={(limit) => setFilters({ limit, page: 1 })}
              onView={(log: any) => openModal('view', log)}
              // Log não se apaga (spec NEXON-20, PER-44): comando nunca; alarme só equipe Aupus.
              onDelete={capacidades.global ? (log: any) => {
                if (log.tipo === 'comando') {
                  toast({ title: 'Registro de comando não pode ser excluído', variant: 'destructive' });
                  return;
                }
                setDeleteId(log.id);
              } : undefined}
              emptyMessage="Nenhum log registrado"
            />
          </div>
        </div>

        <LogMqttDetailModal
          isOpen={modalState.isOpen}
          log={modalState.entity}
          onClose={closeModal}
        />

        <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Confirmar exclusao</AlertDialogTitle>
              <AlertDialogDescription>
                Deseja realmente excluir este log?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete}>Excluir</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Layout.Main>
    </Layout>
  );
}
