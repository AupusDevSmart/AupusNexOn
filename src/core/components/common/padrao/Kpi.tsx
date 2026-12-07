import type { ComponentType, ReactNode } from 'react';
import { cn } from '@/core/lib/utils';
import { Skeleton } from '@/core/components/ui/skeleton';
import { Info } from 'lucide-react';
import { ComDica } from '@/components/ui/com-dica';
import { classeTom, type Tom } from './tom';

export interface KpiProps {
  rotulo: string;
  valor: ReactNode;
  /** Unidade depois do número, menor (kWh, %, un). */
  unidade?: string;
  detalhe?: ReactNode;
  icone?: ComponentType<{ className?: string }>;
  /** Pinta o número e o ícone (perigo = algo pede atenção). */
  tom?: Tom;
  carregando?: boolean;
  /** Clicável: filtra a tela pelo indicador. */
  onClick?: () => void;
  ativo?: boolean;
  /** Explica o indicador ao passar o mouse (ou tocar) no card. */
  dica?: ReactNode;
  className?: string;
}

/** Indicador numérico do padrão NexON. Use dentro de `KpiFaixa`. */
export function Kpi({ rotulo, valor, unidade, detalhe, icone: Icone, tom, carregando, onClick, ativo, dica, className }: KpiProps) {
  const pintado = tom && tom !== 'neutro';
  const conteudo = (
    <>
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {Icone && <Icone className={cn('h-3.5 w-3.5 shrink-0', pintado && 'nx-tom-texto')} />}
        <span className="truncate">{rotulo}</span>
        {dica && <Info className="ml-auto h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden />}
      </div>
      {carregando ? (
        <Skeleton className="mt-2 h-7 w-16" />
      ) : (
        <div className={cn('mt-1 truncate text-2xl font-semibold tabular-nums', pintado && 'nx-tom-texto')}>
          {valor ?? '—'}
          {unidade && <span className="ml-1 text-sm font-normal text-muted-foreground">{unidade}</span>}
        </div>
      )}
      {detalhe && !carregando && <div className="mt-0.5 truncate text-xs text-muted-foreground">{detalhe}</div>}
    </>
  );
  const base = cn(
    'min-w-0 rounded-md border bg-card p-4 text-left',
    tom && classeTom(tom),
    ativo && 'border-primary ring-1 ring-primary/40',
    className,
  );
  if (onClick) {
    return (
      <ComDica dica={dica} lado="bottom">
      <button type="button" onClick={onClick} aria-pressed={ativo} className={cn(base, 'transition-colors hover:bg-muted/40')}>
        {conteudo}
      </button>
      </ComDica>
    );
  }
  return (
    <ComDica dica={dica} lado="bottom">
      <div className={cn(base, dica && 'cursor-help')} tabIndex={dica ? 0 : undefined}>{conteudo}</div>
    </ComDica>
  );
}

/** Faixa de indicadores no topo da tela: 2 colunas no celular, até `colunas` no desktop. */
export function KpiFaixa({ children, colunas = 4, className }: { children: ReactNode; colunas?: 2 | 3 | 4 | 5 | 6; className?: string }) {
  const lg = { 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4', 5: 'lg:grid-cols-5', 6: 'lg:grid-cols-6' }[colunas];
  return <div className={cn('mb-6 grid grid-cols-2 gap-3', lg, className)}>{children}</div>;
}
