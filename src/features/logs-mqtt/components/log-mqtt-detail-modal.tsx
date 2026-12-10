import { useState } from 'react';
import { CheckCheck, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Campo, StatusBadge } from '@/core/components/common/padrao';
import { SeloSeveridade } from '@/features/regras-logs/components/SeloSeveridade';
import { LogsMqttService } from '@/services/logs-mqtt.services';
import { toast } from '@/hooks/use-toast';
import { LogMqtt } from '../types';
import {
  dataEvento,
  dataHoraEvento,
  ehComando,
  horaEvento,
  motivoEvento,
  naturezaEvento,
  podeReconhecer,
  statusEvento,
} from '../config/evento';

interface LogMqttDetailModalProps {
  isOpen: boolean;
  log?: LogMqtt | null;
  onClose: () => void;
  /** Chamado depois de reconhecer, para recarregar a lista. */
  onChanged?: () => void;
}

/**
 * Detalhe do evento (NEXON-197): diálogo pequeno e centralizado, com a natureza
 * (o que aconteceu) e o motivo; comando mostra quem executou; alarme ativo pode
 * ser reconhecido aqui (gera um evento novo com quem reconheceu).
 */
export function LogMqttDetailModal({ isOpen, log, onClose, onChanged }: LogMqttDetailModalProps) {
  const [reconhecendo, setReconhecendo] = useState(false);
  const [reconhecidoPor, setReconhecidoPor] = useState<string | null>(null);
  if (!log) return null;

  const st = statusEvento(log);
  const motivo = motivoEvento(log);
  const comando = ehComando(log);
  const jaReconhecido = reconhecidoPor ?? log.reconhecido_por?.nome ?? null;

  const reconhecer = async () => {
    setReconhecendo(true);
    try {
      const r = await LogsMqttService.reconhecer(log.id);
      setReconhecidoPor(r?.reconhecido_por ?? 'você');
      toast({ title: 'Evento reconhecido' });
      onChanged?.();
    } catch {
      toast({ title: 'Não foi possível reconhecer o evento', variant: 'destructive' });
    } finally {
      setReconhecendo(false);
    }
  };

  const fechar = () => {
    setReconhecidoPor(null);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(o) => !o && fechar()}>
      <DialogContent posicao="centro" className="max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-6 text-base">{naturezaEvento(log)}</DialogTitle>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <StatusBadge tom={reconhecidoPor ? 'info' : st.tom} ponto={!reconhecidoPor && st.ponto}>
              {reconhecidoPor ? 'Reconhecido' : st.rotulo}
            </StatusBadge>
            <SeloSeveridade severidade={log.severidade} />
          </div>
        </DialogHeader>

        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Campo rotulo="Data">
            <span className="tabular-nums">{dataEvento(log.created_at)}</span>
          </Campo>
          <Campo rotulo="Hora">
            <span className="tabular-nums">{horaEvento(log.created_at)}</span>
          </Campo>
          <Campo rotulo="Equipamento" className="col-span-2">
            {log.equipamento?.nome || '—'}
          </Campo>
          <Campo rotulo="Natureza" className="col-span-2">
            {naturezaEvento(log)}
          </Campo>
          {motivo && (
            <Campo rotulo="Motivo" className="col-span-2">
              {motivo}
            </Campo>
          )}
          {comando && (
            <>
              <Campo rotulo="Executado por">{log.usuario?.nome || '—'}</Campo>
              <Campo rotulo="Resultado">{st.rotulo}</Campo>
              {log.dispositivo && (
                <Campo rotulo="Dispositivo" className="col-span-2">
                  {log.dispositivo}
                </Campo>
              )}
            </>
          )}
          {jaReconhecido && (
            <>
              <Campo rotulo="Reconhecido por">{jaReconhecido}</Campo>
              <Campo rotulo="Reconhecido em">
                <span className="tabular-nums">{reconhecidoPor ? 'agora' : dataHoraEvento(log.reconhecido_em)}</span>
              </Campo>
            </>
          )}
          {log.resolvido_em && (
            <Campo rotulo="Normalizado em" className="col-span-2">
              <span className="tabular-nums">{dataHoraEvento(log.resolvido_em)}</span>
              {log.dados_snapshot?.normalizado_por ? ` · ${log.dados_snapshot.normalizado_por}` : ''}
            </Campo>
          )}
        </dl>

        {log.dados_snapshot && (
          <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground">Dados técnicos</summary>
            <pre className="mt-2 max-h-48 overflow-auto rounded-md bg-muted p-3 font-mono">
              {JSON.stringify(log.dados_snapshot, null, 2)}
            </pre>
          </details>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={fechar}>
            Fechar
          </Button>
          {podeReconhecer(log) && !reconhecidoPor && (
            <Button onClick={reconhecer} disabled={reconhecendo}>
              {reconhecendo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCheck className="mr-2 h-4 w-4" />}
              Reconhecer
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
