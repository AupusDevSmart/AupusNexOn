import type { ReactNode } from 'react';
import { cn } from '@/core/lib/utils';
import { Skeleton } from '@/core/components/ui/skeleton';

interface PainelProps {
  titulo?: ReactNode;
  descricao?: ReactNode;
  /** Botões/abas/filtros à direita do título. */
  acoes?: ReactNode;
  /** Mostra esqueleto no lugar do conteúdo. */
  carregando?: boolean;
  /** Sem padding interno (tabela, lista ou gráfico que vai de borda a borda). */
  semPadding?: boolean;
  className?: string;
  corpoClassName?: string;
  children?: ReactNode;
}

/**
 * Bloco de conteúdo do padrão NexON: borda fina, `rounded-md`, fundo `bg-card`, sem sombra.
 * Substitui o `Card` com `CardHeader` montado à mão em cada tela.
 */
export function Painel({
  titulo,
  descricao,
  acoes,
  carregando,
  semPadding,
  className,
  corpoClassName,
  children,
}: PainelProps) {
  const temCabecalho = titulo || descricao || acoes;
  return (
    <section className={cn('min-w-0 rounded-md border bg-card text-card-foreground', className)}>
      {temCabecalho && (
        <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b px-4 py-3">
          <div className="min-w-0">
            {titulo && <h2 className="text-sm font-semibold leading-tight">{titulo}</h2>}
            {descricao && <p className="mt-0.5 text-xs text-muted-foreground">{descricao}</p>}
          </div>
          {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
        </header>
      )}
      <div className={cn(!semPadding && 'p-4', corpoClassName)}>
        {carregando ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

/** Subtítulo discreto dentro de folhas, formulários e painéis. */
export function Secao({
  titulo,
  acoes,
  className,
  children,
}: {
  titulo: ReactNode;
  acoes?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn('space-y-3', className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h3>
        {acoes}
      </div>
      {children}
    </section>
  );
}

/** Par rótulo/valor das folhas de detalhe. Em grade: `<dl className="grid gap-3 sm:grid-cols-2">`. */
export function Campo({ rotulo, children, className }: { rotulo: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="mt-0.5 break-words text-sm text-foreground">{children ?? '—'}</dd>
    </div>
  );
}
