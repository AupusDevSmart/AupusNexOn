import { StatusBadge } from '@/core/components/common/padrao';
import { SEVERIDADE_ROTULO, SEVERIDADE_TOM } from '../types';

/** Severidade de regra/log MQTT: Baixa (info), Média e Alta (aviso), Crítica (perigo). */
export function SeloSeveridade({ severidade }: { severidade: string }) {
  return (
    <StatusBadge tom={SEVERIDADE_TOM[severidade] ?? 'neutro'} ponto={severidade === 'CRITICA'}>
      {SEVERIDADE_ROTULO[severidade] ?? severidade}
    </StatusBadge>
  );
}
