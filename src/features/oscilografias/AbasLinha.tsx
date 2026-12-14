import { cn } from '@/lib/utils';

/**
 * Abas sublinhadas da «Análise do trip» (Sobreposto | Separado, Instantâneo | RMS, C1 | C2, V | I,
 * Pré-falta | Falta): texto com traço embaixo na ativa, sem trilho — mesmo desenho das abas do
 * modal do DJ (NEXON-219).
 */
export function AbasLinha<T extends string>({ rotulo, valor, opcoes, onChange }: {
  rotulo: string;
  valor: T;
  opcoes: Array<{ v: NoInfer<T>; rotulo: string; aria?: string }>;
  onChange: (v: NoInfer<T>) => void;
}) {
  return (
    <div role="group" aria-label={rotulo} className="flex gap-0.5">
      {opcoes.map((o) => {
        const ativo = valor === o.v;
        return (
          <button
            key={o.v}
            type="button"
            aria-pressed={ativo}
            aria-label={o.aria}
            onClick={() => onChange(o.v)}
            className={cn(
              'min-h-8 whitespace-nowrap px-2 text-[13px] transition-colors touch:min-h-10',
              ativo
                ? 'font-bold text-foreground shadow-[inset_0_-2px_0_currentColor]'
                : 'font-medium text-muted-foreground mouse:hover:text-foreground',
            )}
          >
            {o.rotulo}
          </button>
        );
      })}
    </div>
  );
}
