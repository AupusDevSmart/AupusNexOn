import type { ReactNode } from 'react';
import { cn } from '@/core/lib/utils';
import { classeTom, type Tom } from './tom';

interface StatusBadgeProps {
  tom?: Tom;
  /** Bolinha colorida antes do texto (online/offline, ligado/desligado). */
  ponto?: boolean;
  /** Ponto pulsando: estado ao vivo (em alarme, gravando). */
  pulsar?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Selo de status do padrão NexON: sucesso, aviso, perigo, info, neutro. Cor por token de tom
 * (funciona nos dois temas); nunca `bg-red-500/15` solto na tela.
 */
export function StatusBadge({ tom = 'neutro', ponto, pulsar, className, children }: StatusBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium',
        classeTom(tom),
        'nx-tom-fundo',
        className,
      )}
    >
      {ponto && (
        <span className="relative inline-flex h-1.5 w-1.5 shrink-0">
          {pulsar && <span className="nx-tom-ponto absolute inset-0 animate-ping rounded-full opacity-60" />}
          <span className="nx-tom-ponto relative h-1.5 w-1.5 rounded-full" />
        </span>
      )}
      <span className="truncate">{children}</span>
    </span>
  );
}
