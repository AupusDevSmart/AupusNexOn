import { useListaOscilografias } from './hooks';

/**
 * Quantas oscilografias do DJ ainda não foram analisadas (`nova` ou `pendente`), para o ponto
 * vermelho no cabeçalho do modal do disjuntor. Relê a cada 30 s; divide a consulta com a lista.
 */
export function useOscilografiasResumo(equipamentoId: string | null | undefined): { naoAnalisadas: number; isLoading: boolean } {
  const q = useListaOscilografias(equipamentoId);
  return { naoAnalisadas: q.data?.nao_analisadas ?? 0, isLoading: q.isLoading };
}

export default useOscilografiasResumo;
