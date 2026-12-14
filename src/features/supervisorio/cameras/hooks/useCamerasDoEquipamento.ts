import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { CamerasService } from '../services/cameras.service';
import type { CameraDoEquipamento } from '../types';
import { chavesCameras } from './chaves';

/** O vínculo câmera ↔ equipamento muda pouco: 5 min de cache. */
export const CACHE_CAMERAS_DO_EQUIPAMENTO_MS = 5 * 60_000;
/** Sem resposta nisso, o comando segue com o diálogo pequeno (câmera nunca segura o comando). */
const ESPERA_MAX_MS = 1_500;

/**
 * NEXON-219: busca, na hora do clique em Abrir/Fechar, a câmera que mostra o equipamento
 * (`GET /cameras/do-equipamento/:id`, cache de 5 min no react-query). Prefere a que está online.
 * Erro, demora ou nenhuma câmera → `null` (o comando usa o diálogo pequeno de sempre).
 */
export function useBuscarCameraDoEquipamento() {
  const qc = useQueryClient();
  return useCallback(async (equipamentoId: string): Promise<CameraDoEquipamento | null> => {
    if (!equipamentoId?.trim()) return null;
    const busca = qc
      .fetchQuery({
        queryKey: chavesCameras.doEquipamento(equipamentoId),
        queryFn: () => CamerasService.getDoEquipamento(equipamentoId),
        staleTime: CACHE_CAMERAS_DO_EQUIPAMENTO_MS,
        gcTime: CACHE_CAMERAS_DO_EQUIPAMENTO_MS,
        retry: false,
      })
      .catch(() => [] as CameraDoEquipamento[]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limite = new Promise<CameraDoEquipamento[]>((ok) => { timer = setTimeout(() => ok([]), ESPERA_MAX_MS); });
    const cams = await Promise.race([busca, limite]);
    clearTimeout(timer);
    if (!cams.length) return null;
    return cams.find((c) => c.online) ?? cams[0];
  }, [qc]);
}
