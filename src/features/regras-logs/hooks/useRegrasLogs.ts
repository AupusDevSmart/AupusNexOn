import { useState, useEffect, useCallback, useMemo } from 'react';
import { RegrasLogsService } from '@/services/regras-logs.services';
import { RegraLog, RegrasLogsFilters } from '../types';
import { formatApiError } from '@/utils/api-error';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';

const initialFilters: RegrasLogsFilters = {
  search: '',
  equipamentoId: 'all',
  severidade: 'all',
  ativo: 'all',
  page: 1,
  limit: POR_PAGINA_PADRAO,
};

export function useRegrasLogs() {
  const [regras, setRegras] = useState<RegraLog[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [filtrosBrutos, setFilters] = useFiltrosNaUrl('logs:regras', initialFilters);
  // Página e itens por página da URL saneados (NEXON-158).
  const filters = useMemo(
    () => ({ ...filtrosBrutos, page: paginaValida(filtrosBrutos.page), limit: limiteValido(filtrosBrutos.limit, initialFilters.limit) }),
    [filtrosBrutos],
  );

  const fetchRegras = useCallback(async (currentFilters = filters) => {
    try {
      setLoading(true);
      setErro(null);
      const response = await RegrasLogsService.getAll({
        page: currentFilters.page,
        limit: currentFilters.limit,
        search: currentFilters.search || undefined,
        equipamentoId: currentFilters.equipamentoId,
        severidade: currentFilters.severidade !== 'all' ? currentFilters.severidade : undefined,
        ativo: currentFilters.ativo,
      });
      const normalized = (response.data || []).map((r: any) => ({
        ...r,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
      setRegras(normalized);
      setTotal(response.pagination?.total || 0);
    } catch (error) {
      setErro(formatApiError(error));
      setRegras([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchRegras();
  }, [fetchRegras]);

  const updateFilters = (newFilters: Partial<RegrasLogsFilters>) => {
    setFilters((prev) => ({ ...prev, ...newFilters, page: newFilters.page || 1 }));
  };

  return { regras, total, loading, erro, filters, setFilters: updateFilters, refresh: () => fetchRegras(filters) };
}
