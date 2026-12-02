import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { cn } from '@/core/lib/utils';
import { classeTom, type Tom } from './tom';

const ICONE = { sucesso: CheckCircle2, aviso: AlertTriangle, perigo: XCircle, info: Info, neutro: Info };

/**
 * Faixa de aviso dentro da tela (contexto que fica: "falta configurar X").
 * Retorno de ação (salvou, falhou) vai por toast, não por faixa.
 */
export function Aviso({
  tom = 'info',
  titulo,
  children,
  acao,
  className,
}: {
  tom?: Tom;
  titulo?: ReactNode;
  children?: ReactNode;
  acao?: ReactNode;
  className?: string;
}) {
  const Icone = ICONE[tom];
  return (
    <div role={tom === 'perigo' ? 'alert' : 'status'} className={cn('flex gap-3 rounded-md border p-3 text-sm', classeTom(tom), 'nx-tom-fundo', className)}>
      <Icone className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1 text-foreground">
        {titulo && <p className="font-medium">{titulo}</p>}
        {children && <div className={cn(titulo && 'mt-0.5', 'text-muted-foreground')}>{children}</div>}
      </div>
      {acao && <div className="shrink-0 self-center">{acao}</div>}
    </div>
  );
}
