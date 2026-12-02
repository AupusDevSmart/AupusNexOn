import { TableColumn } from '@/types/base';
import { RegraLog } from '../types';
import { Activity } from 'lucide-react';
import { StatusBadge } from '@/core/components/common/padrao';
import { SeloSeveridade } from '../components/SeloSeveridade';

export const regrasLogsTableColumns: TableColumn<RegraLog>[] = [
  {
    key: 'equipamento',
    label: 'Equipamento',
    render: (regra) => (
      <div className="flex items-center gap-2">
        <Activity className="h-4 w-4 text-muted-foreground" />
        <span className="text-sm font-medium truncate max-w-40">
          {regra.equipamento?.nome || 'N/A'}
        </span>
      </div>
    ),
  },
  {
    key: 'nome',
    label: 'Regra',
    sortable: true,
    render: (regra) => (
      <span className="text-sm font-medium">{regra.nome}</span>
    ),
  },
  {
    key: 'condicao',
    label: 'Condição',
    render: (regra) => (
      <code className="rounded-md bg-muted px-2 py-1 text-xs">
        {regra.campo_json} {regra.operador} {regra.valor}
      </code>
    ),
  },
  {
    key: 'mensagem',
    label: 'Mensagem',
    hideOnMobile: true,
    render: (regra) => (
      <span className="text-sm text-muted-foreground truncate max-w-48 block">
        {regra.mensagem}
      </span>
    ),
  },
  {
    key: 'severidade',
    label: 'Severidade',
    render: (regra) => (
      <SeloSeveridade severidade={regra.severidade} />
    ),
  },
  {
    key: 'cooldown',
    label: 'Intervalo',
    hideOnTablet: true,
    render: (regra) => (
      <span className="text-sm text-muted-foreground">
        {regra.cooldown_minutos} min
      </span>
    ),
  },
  {
    key: 'ativo',
    label: 'Status',
    render: (regra) =>
      regra.ativo ? (
        <StatusBadge tom="sucesso" ponto>
          Ativa
        </StatusBadge>
      ) : (
        <StatusBadge tom="neutro">Pausada</StatusBadge>
      ),
  },
];
