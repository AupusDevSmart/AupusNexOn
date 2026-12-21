import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import type { AbaSinoptico } from "../hooks/useAbaSinoptico";

interface AbasSinopticoProps {
  atual: AbaSinoptico;
  onChange: (aba: AbaSinoptico) => void;
  abas: Array<{ id: AbaSinoptico; rotulo: string }>;
}

/**
 * Abas do sinóptico (vão para a linha dos breadcrumbs via portal). O fundo da aba ativa
 * desliza entre as abas (layoutId), em vez de piscar de uma para outra.
 */
export function AbasSinoptico({ atual, onChange, abas }: AbasSinopticoProps) {
  return (
    <div role="tablist" aria-label="Visões da unidade" className="relative z-10 flex shrink-0 gap-0.5 whitespace-nowrap">
      {abas.map((a) => {
        const ativa = a.id === atual;
        return (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={ativa}
            onClick={() => onChange(a.id)}
            className={cn(
              "relative rounded-md px-2.5 py-1 text-[13px] font-medium transition-colors touch:py-2",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              ativa ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {ativa && (
              <motion.span
                layoutId="aba-sinoptico-ativa"
                className="absolute inset-0 rounded-md bg-muted"
                transition={{ type: "spring", stiffness: 520, damping: 40 }}
                aria-hidden
              />
            )}
            <span className="relative">{a.rotulo}</span>
          </button>
        );
      })}
    </div>
  );
}
