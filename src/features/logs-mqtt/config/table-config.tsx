import { TableColumn } from '@/types/base';
import { LogMqtt } from '../types';
import { classeTom, type Tom } from '@/core/components/common/padrao/tom';
import { cn } from '@/core/lib/utils';
import { SEVERIDADE_ROTULO, SEVERIDADE_TOM } from '@/features/regras-logs/types';
import { dataEvento, descricaoEvento, ehAlarme, horaEvento, statusEvento } from './evento';

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

/** Cor da bolinha: alarme pela severidade, comando/reconhecimento pelo status (igual ao histórico do DJ). */
function tomDaBolinha(log: LogMqtt): Tom {
  const t = ehAlarme(log) ? SEVERIDADE_TOM[log.severidade] ?? 'neutro' : statusEvento(log).tom;
  return t === 'info' ? 'neutro' : t;
}

/**
 * Tela Eventos no padrão visual do Histórico de eventos do modal do DJ (variante compacta):
 * data/hora em mono · bolinha + título em negrito · equipamento, status e severidade embaixo.
 */
export const logsMqttTableColumns: TableColumn<LogMqtt>[] = [
  {
    key: 'created_at',
    label: 'Data',
    sortable: true,
    className: 'w-[140px]',
    render: (log) => (
      <div className="whitespace-nowrap" style={{ fontFamily: MONO }}>
        <time dateTime={log.created_at} className="block text-[13px]">{dataEvento(log.created_at)}</time>
        <span className="block text-xs text-muted-foreground">{horaEvento(log.created_at)}</span>
      </div>
    ),
  },
  {
    key: 'mensagem',
    label: 'Evento',
    render: (log) => {
      const texto = descricaoEvento(log);
      const st = statusEvento(log);
      const sev = ehAlarme(log) ? SEVERIDADE_ROTULO[log.severidade] ?? log.severidade : null;
      return (
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[15px] font-extrabold leading-snug">
            <span aria-hidden className={cn('nx-tom-ponto h-2 w-2 shrink-0 rounded-full', classeTom(tomDaBolinha(log)))} />
            <span className="min-w-0 truncate" title={texto}>{texto}</span>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 pl-4 text-[13px] text-muted-foreground">
            <span className="truncate">{log.equipamento?.nome || '—'}</span>
            <span aria-hidden>·</span>
            <span className={cn('nx-tom-texto font-semibold', classeTom(st.tom === 'info' ? 'neutro' : st.tom))}>{st.rotulo}</span>
            {sev && (
              <>
                <span aria-hidden>·</span>
                <span>{sev}</span>
              </>
            )}
          </div>
        </div>
      );
    },
  },
];
