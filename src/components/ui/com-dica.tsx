import * as React from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type Lado = "top" | "right" | "bottom" | "left";

interface ComDicaProps {
  /** Texto da dica. Vazio: devolve o filho sem tooltip. */
  dica?: React.ReactNode;
  lado?: Lado;
  /**
   * Botão desabilitado não dispara eventos de ponteiro e a dica nunca abriria.
   * Com `desabilitado`, o filho vai dentro de um <span> que recebe o hover.
   */
  desabilitado?: boolean;
  children: React.ReactElement;
}

/**
 * Tooltip padrão dos botões de ação (tabelas, linhas, cabeçalhos).
 * Usa o TooltipProvider global do App; o filho precisa repassar ref
 * (Button do shadcn já repassa).
 */
export function ComDica({
  dica,
  lado = "top",
  desabilitado,
  children,
}: ComDicaProps) {
  if (dica === undefined || dica === null || dica === "") return children;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {desabilitado ? (
          <span className="inline-flex" tabIndex={0}>
            {children}
          </span>
        ) : (
          children
        )}
      </TooltipTrigger>
      <TooltipContent side={lado}>{dica}</TooltipContent>
    </Tooltip>
  );
}
