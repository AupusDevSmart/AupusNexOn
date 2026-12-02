import { StatusBadge, type Tom } from '@/core/components/common/padrao';
import { STATUS_ROTULO, type StatusChamado } from '../types';

const TOM: Record<StatusChamado, Tom> = {
  ABERTO: 'aviso',
  EM_ANDAMENTO: 'info',
  ENCAMINHADO: 'sucesso',
  RESOLVIDO: 'sucesso',
  FECHADO: 'neutro',
  CANCELADO: 'neutro',
};

export function SeloStatus({ status }: { status: StatusChamado }) {
  return <StatusBadge tom={TOM[status] ?? 'neutro'}>{STATUS_ROTULO[status]}</StatusBadge>;
}
