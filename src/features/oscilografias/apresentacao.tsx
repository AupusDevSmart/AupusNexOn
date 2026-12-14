import { Loader2 } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { OSC_CSS, rotuloStatus } from './formato';
import type { StatusOscilografia } from './tipos';

type Tom = 'nova' | 'pendente' | 'analisada' | 'baixando' | 'erro';

const CLASSE_TOM: Record<Tom, string> = {
  nova: 'bg-red-500/15 text-red-700 dark:text-red-300',
  pendente: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  analisada: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  baixando: 'bg-sky-500/15 text-sky-800 dark:text-sky-300',
  erro: 'bg-muted text-muted-foreground',
};
const PONTO_TOM: Record<Tom, string> = {
  nova: 'bg-red-500',
  pendente: 'bg-amber-500',
  analisada: 'bg-emerald-500',
  baixando: 'bg-sky-500',
  erro: 'bg-muted-foreground',
};

/** Selo de status: Nova (vermelho), Pendente (amarelo), Analisada (verde), Baixando, Falhou (cinza). */
export function SeloStatus({ status, progresso, erro, className }: {
  status: StatusOscilografia; progresso?: number; erro?: string | null; className?: string;
}) {
  const tom = (status in CLASSE_TOM ? status : 'erro') as Tom;
  const selo = (
    <span
      className={cn('inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-bold tabular-nums', CLASSE_TOM[tom], className)}
      aria-label={status === 'erro' && erro ? `Falhou: ${erro}` : undefined}
    >
      {status === 'baixando'
        ? <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden />
        : <span className={cn('h-1.5 w-1.5 rounded-full', PONTO_TOM[tom])} aria-hidden />}
      {rotuloStatus(status, progresso)}
    </span>
  );
  if (status !== 'erro' || !erro) return selo;
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>{selo}</TooltipTrigger>
        <TooltipContent className="z-[10001] max-w-[280px]">{erro}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function OscEstilo() {
  return <style>{OSC_CSS}</style>;
}
