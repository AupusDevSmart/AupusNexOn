import { useCallback, useEffect, useState, useMemo } from 'react';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import { formatApiError } from '@/utils/api-error';
import { RegraNotificacaoLinha, RegrasNotificacaoService } from '@/services/regras-notificacao.services';

const initialFilters = {
  search: '',
  evento: 'all',
  canal: 'all',
  ativo: 'all',
  page: 1,
  limit: POR_PAGINA_PADRAO,
};

export type FiltrosRegras = typeof initialFilters;

export function useRegrasNotificacao() {
  const [regras, setRegras] = useState<RegraNotificacaoLinha[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [filtrosBrutos, setFilters] = useFiltrosNaUrl('configuracoes:notificacoes', initialFilters);
  // Página e itens por página da URL saneados (NEXON-158).
  const filters = useMemo(
    () => ({ ...filtrosBrutos, page: paginaValida(filtrosBrutos.page), limit: limiteValido(filtrosBrutos.limit, initialFilters.limit) }),
    [filtrosBrutos],
  );

  const fetchRegras = useCallback(async () => {
    try {
      setLoading(true);
      setErro(null);
      const response = await RegrasNotificacaoService.getAll({
        ...filters,
        search: filters.search || undefined,
      });
      setRegras((response.data || []).map((r) => ({ ...r, createdAt: r.created_at, updatedAt: r.updated_at })));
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

  const updateFilters = (novos: Partial<FiltrosRegras>) => {
    setFilters((prev) => ({ ...prev, ...novos, page: novos.page || 1 }));
  };

  return { regras, total, loading, erro, filters, setFilters: updateFilters, refresh: fetchRegras };
}
