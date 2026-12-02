import { BaseModal } from '@/core/components/common/base-modal/BaseModal';
import { Campo, Secao } from '@/core/components/common/padrao';
import { FileText } from 'lucide-react';
import { LogMqtt } from '../types';
import { SeloSeveridade } from '@/features/regras-logs/components/SeloSeveridade';
import { FormField } from '@/types/base';

interface LogMqttDetailModalProps {
  isOpen: boolean;
  log?: LogMqtt | null;
  onClose: () => void;
}

function formatDate(dateStr: string): string {
  try {
    return new Date(dateStr).toLocaleString('pt-BR');
  } catch {
    return dateStr;
  }
}

const logDetailFormFields: FormField[] = [];

export function LogMqttDetailModal({ isOpen, log, onClose }: LogMqttDetailModalProps) {
  if (!log) return null;

  return (
    <BaseModal
      isOpen={isOpen}
      mode="view"
      entity={log as any}
      title="Detalhe do log"
      icon={<FileText className="h-5 w-5" />}
      formFields={logDetailFormFields}
      onClose={onClose}
      onSubmit={async () => {}}
    >
      <div className="space-y-6">
        <Secao titulo="O que aconteceu">
          <dl className="grid gap-3 sm:grid-cols-2">
            <Campo rotulo="Data e hora">
              <span className="tabular-nums">{formatDate(log.created_at)}</span>
            </Campo>
            <Campo rotulo="Severidade">
              <SeloSeveridade severidade={log.severidade} />
            </Campo>
            <Campo rotulo="Equipamento">{log.equipamento?.nome || '—'}</Campo>
            <Campo rotulo="Valor lido">
              <span className="font-mono">{Number(log.valor_lido)}</span>
            </Campo>
            <Campo rotulo="Mensagem" className="sm:col-span-2">
              {log.mensagem}
            </Campo>
          </dl>
        </Secao>

        {log.regra && (
          <Secao titulo="Regra">
            <dl className="grid gap-3 sm:grid-cols-2">
              <Campo rotulo="Nome">{log.regra.nome}</Campo>
              <Campo rotulo="Condição">
                <code className="rounded-md bg-muted px-2 py-1 text-xs">
                  {log.regra.campo_json} {log.regra.operador} {log.regra.valor}
                </code>
              </Campo>
            </dl>
          </Secao>
        )}

        {log.dados_snapshot && (
          <Secao titulo="Dados recebidos">
            <pre className="max-h-64 overflow-auto rounded-md bg-muted p-3 font-mono text-xs">
              {JSON.stringify(log.dados_snapshot, null, 2)}
            </pre>
          </Secao>
        )}
      </div>
    </BaseModal>
  );
}
