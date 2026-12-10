import { useState } from 'react';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { BaseTable } from '@/components/common/base-table/BaseTable';
import { BaseFilters } from '@/components/common/base-filters/BaseFilters';
import { Activity, SearchX } from 'lucide-react';
import { BotaoAtualizar, FiltroAtivo } from '@/core/components/common/padrao';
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
  const { logs, total, loading, erro, filters, setFilters, refresh } = useLogsMqtt();
  const { modalState, openModal, closeModal } = useGenericModal<LogMqtt>();
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const capacidades = useCapacidades();

  const location = useLocation();
  const unidadeNome = (location.state as { unidadeNome?: string } | null)?.unidadeNome;
  const unidadeFiltrada = !!filters.unidadeId && filters.unidadeId !== 'all';

  const filtrando =
    !!filters.search || filters.equipamentoId !== 'all' || unidadeFiltrada || filters.severidade !== 'all' || !!filters.dataInicial || !!filters.dataFinal;
  const limparFiltros = () =>
    setFilters({ search: '', equipamentoId: 'all', unidadeId: 'all', severidade: 'all', dataInicial: '', dataFinal: '', page: 1 });

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await LogsMqttService.remove(deleteId);
      toast({ title: 'Evento excluído' });
      refresh();
    } catch {
      toast({ title: 'Não foi possível excluir o evento', variant: 'destructive' });
    } finally {
      setDeleteId(null);
    }
  };

  return (
    <Layout>
      <Layout.Main>
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Eventos"
            icon={Activity}
            count={!erro ? total : undefined}
            description="Alarmes, comandos e reconhecimentos: quando, em qual equipamento, o que aconteceu e quem agiu."
          />

          <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
            <div className="flex-1">
              <BaseFilters
                filters={filters}
                onFilterChange={setFilters}
                config={logsMqttFilterConfig}
              />
            </div>
            <BotaoAtualizar onClick={refresh} carregando={loading} />
          </div>

          {unidadeFiltrada && (
            <FiltroAtivo rotulo={`Unidade: ${unidadeNome ?? 'filtrada'}`} onLimpar={() => setFilters({ unidadeId: 'all' })} />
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
              error={erro}
              onRetry={refresh}
              emptyIcon={filtrando ? <SearchX className="h-5 w-5" /> : undefined}
              emptyMessage={filtrando ? 'Nenhum evento com esses filtros' : 'Nenhum evento registrado'}
              emptyDescription={filtrando ? 'Tente outro período, equipamento ou severidade.' : 'Os eventos aparecem aqui quando um alarme dispara, um comando é enviado ou alguém reconhece um alarme.'}
              emptyAction={
                filtrando ? (
                  <button className="btn-minimal-outline" onClick={limparFiltros}>
                    Limpar filtros
                  </button>
                ) : undefined
              }
            />
          </div>
        </div>

        <LogMqttDetailModal
          isOpen={modalState.isOpen}
          log={modalState.entity}
          onClose={closeModal}
          onChanged={refresh}
        />

        <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir evento?</AlertDialogTitle>
              <AlertDialogDescription>
                O registro some da lista e não volta.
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
