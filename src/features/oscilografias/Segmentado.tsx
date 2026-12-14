import { cn } from '@/lib/utils';

/** Controle segmentado no padrão do app (mesmo visual de Sensibilidade no cadastro da câmera). */
export function Segmentado<T extends string>({ rotulo, valor, opcoes, onChange }: {
  rotulo: string;
  valor: T;
  opcoes: Array<{ v: NoInfer<T>; rotulo: string }>;
  onChange: (v: NoInfer<T>) => void;
}) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="inline-flex gap-1 rounded-lg bg-muted p-1">
      {opcoes.map((o) => {
        const ativo = valor === o.v;
        return (
          <button
            key={o.v}
            type="button"
            role="radio"
            aria-checked={ativo}
            onClick={() => onChange(o.v)}
            className={cn(
              'h-8 whitespace-nowrap rounded-md px-3 text-xs font-semibold transition-colors touch:h-10',
              ativo ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground mouse:hover:text-foreground',
            )}
          >
            {o.rotulo}
          </button>
        );
      })}
    </div>
  );
}
