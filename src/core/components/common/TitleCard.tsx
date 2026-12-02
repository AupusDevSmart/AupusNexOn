import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { ComDica } from '@/components/ui/com-dica';

interface TitleCardProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Ações à direita do título no desktop (botões, abas). No celular descem para baixo do título. */
  actions?: React.ReactNode;
  /** Ícone da área (o mesmo do menu), num quadradinho à esquerda do título. */
  icon?: React.ComponentType<{ className?: string }>;
  /** Total de registros ao lado do título (listagens). `undefined` esconde. */
  count?: number;
  /** Botão de voltar antes do título (tela de detalhe/filtrada). */
  onBack?: () => void;
  backLabel?: string;
  children?: React.ReactNode;
  className?: string;
}

/**
 * Cabeçalho padrão de toda tela do NexON: título `text-2xl font-bold`, descrição opcional e
 * `mb-6` (24px) até o conteúdo. Use dentro de um wrapper sem gap (`flex flex-col w-full`) para o
 * espaçamento ficar igual em todas as telas.
 *
 * NEXON-168: `icon`, `count` e `onBack` substituem cabeçalhos montados à mão (caixa colorida
 * de "filtrado por planta", "Voltar" solto acima do título).
 */
export function TitleCard({
  title,
  description,
  actions,
  icon: Icone,
  count,
  onBack,
  backLabel = 'Voltar',
  children,
  className = '',
}: TitleCardProps) {
  return (
    <div className={`w-full mb-6 ${className}`}>
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          {onBack && (
            <ComDica dica={backLabel}>
              <Button variant="ghost" size="icon" onClick={onBack} aria-label={backLabel} className="-ml-2 shrink-0">
                <ArrowLeft className="h-5 w-5" />
              </Button>
            </ComDica>
          )}
          {Icone && !onBack && (
            <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-md border bg-card text-muted-foreground sm:flex">
              <Icone className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="flex min-w-0 items-baseline gap-2 text-2xl font-bold text-foreground">
              <span className="truncate">{title}</span>
              {count !== undefined && (
                <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-sm font-medium tabular-nums text-muted-foreground">
                  {count.toLocaleString('pt-BR')}
                </span>
              )}
            </h1>
            {description && (
              <p className="text-sm text-muted-foreground mt-1">{description}</p>
            )}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 md:justify-end">{actions}</div>}
      </div>
      {children}
    </div>
  );
}
