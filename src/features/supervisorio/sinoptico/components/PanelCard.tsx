import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

interface PanelCardProps {
  /** Sem título: só a ação no canto (ex.: card de medidores da Visão Geral). */
  titulo?: string;
  /** Acao opcional no canto direito do cabecalho (ex.: botao configurar). */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Card base dos paineis laterais do sinoptico (Grandezas, Demanda, Alarmes).
 * Cabecalho discreto + corpo. Segue os tokens muted/border do tema.
 */
export function PanelCard({ titulo, action, children, className }: PanelCardProps) {
  return (
    <Card className={cn("flex h-full min-w-0 flex-col gap-2 rounded-sm p-3", className)}>
      {(titulo || action) && (
        <div className={cn("flex items-center gap-2", titulo ? "justify-between" : "justify-end -mb-6")}>
          {titulo && (
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {titulo}
            </h3>
          )}
          {action}
        </div>
      )}
      {/* Corpo: ocupa o espaco do card e rola internamente so se faltar altura */}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">{children}</div>
    </Card>
  );
}
