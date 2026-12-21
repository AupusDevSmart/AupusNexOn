import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";
import { usePlano } from "./plano";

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
  const plano = usePlano();
  const Caixa = plano ? "section" : Card;
  return (
    <Caixa className={cn("flex h-full min-w-0 flex-col gap-2", plano ? "px-3 py-2.5" : "rounded-md p-2.5 shadow-none", className)}>
      {(titulo || action) && (
        <div className={cn("flex min-h-7 flex-wrap items-center gap-x-2", titulo ? "justify-between" : "justify-end -mb-7")}>
          {titulo && (
            <h3 className="shrink-0 whitespace-nowrap text-[13px] font-semibold tracking-tight text-foreground">
              {titulo}
            </h3>
          )}
          {action}
        </div>
      )}
      {/* Corpo: ocupa o espaco do card e rola internamente so se faltar altura */}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">{children}</div>
    </Caixa>
  );
}
