import { useMutation, useQuery, useQueryClient, type Query } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { mensagemErroApi, mensagemErroSync, OscilografiasService, salvarArquivo } from './oscilografias.service';
import type { ListaOscilografias, OscilografiaDetalhe, PatchOscilografia } from './tipos';

export const chavesOscilografias = {
  tudo: ['oscilografias'] as const,
  lista: (equipamentoId: string) => ['oscilografias', 'lista', equipamentoId.trim()] as const,
  detalhe: (id: string) => ['oscilografias', 'detalhe', id.trim()] as const,
  dados: (id: string) => ['oscilografias', 'dados', id.trim()] as const,
};

/** Recarga normal da lista (ponto vermelho do modal). */
export const INTERVALO_LISTA_MS = 30_000;
/** Enquanto alguma está baixando do relé, acompanha o progresso de perto. */
export const INTERVALO_BAIXANDO_MS = 3_000;

const intervaloLista = (q: Query<ListaOscilografias>) =>
  q.state.data?.itens.some((i) => i.status === 'baixando') ? INTERVALO_BAIXANDO_MS : INTERVALO_LISTA_MS;

/** Lista do DJ, mais nova primeiro. Mesma consulta do resumo (uma requisição só). */
export function useListaOscilografias(equipamentoId: string | null | undefined, habilitado = true) {
  const eq = equipamentoId?.trim() ?? '';
  return useQuery<ListaOscilografias>({
    queryKey: chavesOscilografias.lista(eq),
    queryFn: () => OscilografiasService.listar(eq),
    enabled: !!eq && habilitado,
    refetchInterval: intervaloLista,
    staleTime: 10_000,
    retry: 1,
  });
}

export function useOscilografia(id: string | undefined) {
  const oid = id?.trim() ?? '';
  return useQuery<OscilografiaDetalhe>({
    queryKey: chavesOscilografias.detalhe(oid),
    queryFn: () => OscilografiasService.detalhe(oid),
    enabled: !!oid,
    refetchInterval: (q) => (q.state.data?.status === 'baixando' ? INTERVALO_BAIXANDO_MS : false),
    retry: 1,
  });
}

/** Amostras normalizadas. A primeira leitura passa `nova` → `pendente`: relê detalhe e lista. */
export function useDadosOscilografia(id: string | undefined, habilitado: boolean) {
  const oid = id?.trim() ?? '';
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: chavesOscilografias.dados(oid),
    queryFn: () => OscilografiasService.dados(oid),
    enabled: !!oid && habilitado,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: 1,
  });
  const carregou = q.isSuccess;
  useEffect(() => {
    if (!carregou) return;
    void qc.invalidateQueries({ queryKey: chavesOscilografias.detalhe(oid) });
    void qc.invalidateQueries({ queryKey: ['oscilografias', 'lista'] });
  }, [carregou, oid, qc]);
  return q;
}

export function useAtualizarOscilografia(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (corpo: PatchOscilografia) => OscilografiasService.atualizar(id, corpo),
    onSuccess: (det, corpo) => {
      if (det && typeof det === 'object' && 'id' in det) {
        qc.setQueryData<OscilografiaDetalhe>(chavesOscilografias.detalhe(id), (antes) => ({ ...antes, ...det }) as OscilografiaDetalhe);
      }
      void qc.invalidateQueries({ queryKey: chavesOscilografias.detalhe(id) });
      void qc.invalidateQueries({ queryKey: ['oscilografias', 'lista'] });
      if (corpo.analisada === true) toast.success('Oscilografia marcada como analisada');
      else if (corpo.analisada === false) toast.success('Análise reaberta');
      else toast.success('Comentário salvo');
    },
    onError: (e) => toast.error(mensagemErroSync(e, 'Não foi possível salvar. Tente de novo.')),
  });
}

/** «Baixar nova do relé». O erro fica no retorno para a tela mostrar o texto da API. */
export function useBaixarOscilografia(equipamentoId: string) {
  const qc = useQueryClient();
  const [erro, setErro] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => OscilografiasService.baixar(equipamentoId),
    onMutate: () => setErro(null),
    onSuccess: () => {
      toast.success('Pedido enviado ao relé. A oscilografia aparece aqui quando terminar de baixar.');
      void qc.invalidateQueries({ queryKey: chavesOscilografias.lista(equipamentoId) });
    },
    onError: (e) => setErro(mensagemErroSync(e, 'Não foi possível pedir a oscilografia ao relé.')),
  });
  return { ...m, erro, limparErro: () => setErro(null) };
}

/** «Acertar relógio do relé» — o carimbo das oscilografias vem do relógio dele. */
export function useAcertarRelogioRele(equipamentoId: string) {
  return useMutation({
    mutationFn: () => OscilografiasService.acertarRelogio(equipamentoId),
    onSuccess: (r) =>
      toast.success(r?.agendado
        ? 'Download em curso: o relógio do relé será acertado assim que terminar.'
        : 'Relógio do relé acertado com a hora de Brasília.'),
    onError: (e) => toast.error(mensagemErroSync(e, 'Não foi possível acertar o relógio do relé.')),
  });
}

/** Exportar COMTRADE (.zip) e salvar no computador. */
export function useExportarComtrade(id: string) {
  return useMutation({
    mutationFn: () => OscilografiasService.comtrade(id),
    onSuccess: ({ blob, nome }) => salvarArquivo(blob, nome),
    onError: async (e) => toast.error(await mensagemErroApi(e, 'Não foi possível exportar o COMTRADE.')),
  });
}
