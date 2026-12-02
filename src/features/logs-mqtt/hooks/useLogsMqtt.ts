import { useState, useEffect, useCallback, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { formatApiError } from '@/utils/api-error';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import { LogsMqttService } from '@/services/logs-mqtt.services';
import { LogMqtt, LogsMqttFilters } from '../types';

const initialFilters: LogsMqttFilters = {
  search: '',
  equipamentoId: 'all',
  unidadeId: 'all',
  severidade: 'all',
  dataInicial: '',
  dataFinal: '',
  page: 1,
  limit: POR_PAGINA_PADRAO,
};

export function useLogsMqtt() {
  const location = useLocation();
  // Permite pre-filtrar via navegacao (ex.: "ver todas" do sinoptico passa unidadeId)
  const filtrosIniciais = (location.state as { filters?: Partial<LogsMqttFilters> } | null)?.filters;

  const [logs, setLogs] = useState<LogMqtt[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  // Filtros na URL e lembrados; o pré-filtro da navegação vence os dois.
  const [filtrosBrutos, setFilters] = useFiltrosNaUrl('logs:mqtt', initialFilters, { sobrepor: filtrosIniciais });
  // Página e itens por página da URL saneados (NEXON-158).
  const filters = useMemo(
    () => ({ ...filtrosBrutos, page: paginaValida(filtrosBrutos.page), limit: limiteValido(filtrosBrutos.limit, initialFilters.limit) }),
    [filtrosBrutos],
  );

  const fetchLogs = useCallback(async (currentFilters = filters) => {
    try {
      setLoading(true);
      setErro(null);
      const response = await LogsMqttService.getAll({
        page: currentFilters.page,
        limit: currentFilters.limit,
        search: currentFilters.search || undefined,
        equipamentoId: currentFilters.equipamentoId,
        unidadeId: currentFilters.unidadeId,
        severidade: currentFilters.severidade !== 'all' ? currentFilters.severidade : undefined,
        dataInicial: currentFilters.dataInicial || undefined,
        dataFinal: currentFilters.dataFinal || undefined,
      });
      const normalized = (response.data || []).map((l: any) => ({
        ...l,
        createdAt: l.created_at,
        updatedAt: l.created_at,
      }));
      setLogs(normalized);
      setTotal(response.pagination?.total || 0);
    } catch (error) {
      setErro(formatApiError(error));
      setLogs([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const updateFilters = (newFilters: Partial<LogsMqttFilters>) => {
    setFilters((prev) => ({ ...prev, ...newFilters, page: newFilters.page || 1 }));
  };

  return { logs, total, loading, erro, filters, setFilters: updateFilters, refresh: () => fetchLogs(filters) };
}
