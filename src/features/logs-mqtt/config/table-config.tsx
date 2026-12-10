import { TableColumn } from '@/types/base';
import { LogMqtt } from '../types';
import { SeloSeveridade } from '@/features/regras-logs/components/SeloSeveridade';
import { StatusBadge } from '@/core/components/common/padrao';
import { dataEvento, descricaoEvento, horaEvento, statusEvento } from './evento';

/** Tela Eventos (NEXON-197): Data | Hora | Equipamento | Status | Descrição | Severidade | Ações. */
export const logsMqttTableColumns: TableColumn<LogMqtt>[] = [
  {
    key: 'created_at',
    label: 'Data',
    sortable: true,
    render: (log) => <span className="text-sm tabular-nums whitespace-nowrap">{dataEvento(log.created_at)}</span>,
  },
  {
    key: 'hora',
    label: 'Hora',
    render: (log) => <span className="text-sm tabular-nums whitespace-nowrap">{horaEvento(log.created_at)}</span>,
  },
  {
    key: 'equipamento',
    label: 'Equipamento',
    render: (log) => (
      <span className="text-sm font-medium truncate max-w-40 block">{log.equipamento?.nome || '—'}</span>
    ),
  },
  {
    key: 'status',
    label: 'Status',
    render: (log) => {
      const st = statusEvento(log);
      return (
        <StatusBadge tom={st.tom} ponto={st.ponto}>
          {st.rotulo}
        </StatusBadge>
      );
    },
  },
  {
    key: 'mensagem',
    label: 'Descrição',
    render: (log) => {
      const texto = descricaoEvento(log);
      return (
        <span className="text-sm truncate max-w-[28rem] block" title={texto}>
          {texto}
        </span>
      );
    },
  },
  {
    key: 'severidade',
    label: 'Severidade',
    render: (log) => <SeloSeveridade severidade={log.severidade} />,
  },
];
