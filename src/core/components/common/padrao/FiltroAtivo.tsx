import type { ReactNode } from 'react';
import { Filter, X } from 'lucide-react';
import { ComDica } from '@/components/ui/com-dica';

/**
 * Chip de filtro que veio de fora (link de outra tela, URL): mostra o que está filtrando
 * e um X para limpar. Fica logo abaixo da linha de filtros.
 */
export function FiltroAtivo({ rotulo, onLimpar }: { rotulo: ReactNode; onLimpar: () => void }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border bg-muted/50 py-1 pl-2.5 pr-1 text-xs text-foreground">
        <Filter className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{rotulo}</span>
        <ComDica dica="Limpar filtro">
          <button
            type="button"
            onClick={onLimpar}
            aria-label="Limpar filtro"
            className="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </ComDica>
      </span>
    </div>
  );
}
