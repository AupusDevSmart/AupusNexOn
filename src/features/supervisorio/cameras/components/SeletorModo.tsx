import { cn } from '@/lib/utils';
import { FOCO, ITEM_ATIVO } from './estilo-filtro';

export type ModoPlayer = 'aovivo' | 'grade' | 'historico';

const ROTULO: Record<ModoPlayer, string> = { aovivo: 'Câmera', grade: 'Grade', historico: 'Histórico' };

/** "Câmera | Grade | Histórico" (segmentado, botões com aria-pressed). Com uma opção só, não aparece. */
export function SeletorModo({ modo, modos, onModo }: { modo: ModoPlayer; modos: ModoPlayer[]; onModo: (m: ModoPlayer) => void }) {
  if (modos.length < 2) return null;
  return (
    <div role="group" aria-label="Ver" className="mr-1 flex gap-0.5 rounded-lg border border-border p-0.5">
      {modos.map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={modo === m}
          onClick={() => modo !== m && onModo(m)}
          className={cn(
            'h-8 rounded-md border px-3 text-sm font-medium transition-colors touch:h-10',
            modo === m ? ITEM_ATIVO : 'border-transparent text-muted-foreground mouse:hover:text-foreground',
            FOCO,
          )}
        >
          {ROTULO[m]}
        </button>
      ))}
    </div>
  );
}
