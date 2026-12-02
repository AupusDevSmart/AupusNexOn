import type { Tom } from '@/core/components/common/padrao';

export interface RegraLog {
  id: string;
  equipamento_id: string;
  nome: string;
  campo_json: string;
  operador: string;
  valor: number;
  mensagem: string;
  severidade: string;
  cooldown_minutos: number;
  ativo: boolean;
  created_at: string;
  updated_at: string;
  createdAt: string;
  updatedAt: string;
  equipamento?: { id: string; nome: string };
}

export interface RegrasLogsFilters {
  search: string;
  equipamentoId: string;
  severidade: string;
  ativo: string;
  page: number;
  limit: number;
}

export const SEVERIDADES = ['BAIXA', 'MEDIA', 'ALTA', 'CRITICA'] as const;
export type Severidade = (typeof SEVERIDADES)[number];

export const OPERADORES = [
  { value: '<', label: 'Menor que (<)' },
  { value: '>', label: 'Maior que (>)' },
  { value: '<=', label: 'Menor ou igual (<=)' },
  { value: '>=', label: 'Maior ou igual (>=)' },
  { value: '==', label: 'Igual (==)' },
  { value: '!=', label: 'Diferente (!=)' },
] as const;

/** Tom do selo de severidade (padrão NexON): a cor vem do token, não da paleta solta. */
export const SEVERIDADE_TOM: Record<string, Tom> = {
  BAIXA: 'info',
  MEDIA: 'aviso',
  ALTA: 'aviso',
  CRITICA: 'perigo',
};

export const SEVERIDADE_ROTULO: Record<string, string> = {
  BAIXA: 'Baixa',
  MEDIA: 'Média',
  ALTA: 'Alta',
  CRITICA: 'Crítica',
};
