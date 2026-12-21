import { useCallback, useEffect, useState, useMemo } from 'react';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import { formatApiError } from '@/utils/api-error';
import { NotificacaoLinha, NotificacoesService } from '@/services/regras-notificacao.services';

const initialFilters = {
  search: '',
  evento: 'all',
  canal: 'all',
  ativo: 'all',
  page: 1,
  limit: POR_PAGINA_PADRAO,
};

export type FiltrosDaLista = typeof initialFilters;

export function useNotificacoes() {
  const [notificacoes, setNotificacoes] = useState<NotificacaoLinha[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [filtrosBrutos, setFilters] = useFiltrosNaUrl('configuracoes:notificacoes', initialFilters);
  // Página e itens por página da URL saneados (NEXON-158).
  const filters = useMemo(
    () => ({ ...filtrosBrutos, page: paginaValida(filtrosBrutos.page), limit: limiteValido(filtrosBrutos.limit, initialFilters.limit) }),
    [filtrosBrutos],
  );

  const buscar = useCallback(async () => {
    try {
      setLoading(true);
      setErro(null);
      const response = await NotificacoesService.getAll({
        ...filters,
        search: filters.search || undefined,
      });
      setNotificacoes((response.data || []).map((r) => ({ ...r, createdAt: r.created_at, updatedAt: r.updated_at })));
      setTotal(response.pagination?.total || 0);
    } catch (error) {
      setErro(formatApiError(error));
      setNotificacoes([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    buscar();
  }, [buscar]);

  const updateFilters = (novos: Partial<FiltrosDaLista>) => {
    setFilters((prev) => ({ ...prev, ...novos, page: novos.page || 1 }));
  };

  return { notificacoes, total, loading, erro, filters, setFilters: updateFilters, refresh: buscar };
}
