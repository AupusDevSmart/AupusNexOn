import { Keyboard } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { FOCO } from './estilo-filtro';

const ATALHOS: { teclas: string[]; faz: string }[] = [
  { teclas: ['←', '→'], faz: 'Trocar de câmera' },
  { teclas: ['1', 'a', '9'], faz: 'Ir direto para a câmera' },
  { teclas: ['↑', '↓'], faz: 'Evento mais novo ou mais antigo' },
  { teclas: ['G'], faz: 'Abrir ou fechar a grade' },
  { teclas: ['Enter'], faz: 'Ampliar a câmera marcada na grade' },
  { teclas: ['F'], faz: 'Tela cheia' },
  { teclas: ['Esc'], faz: 'Voltar' },
];

/** Ajuda dos atalhos; só onde há mouse (no toque não existe teclado para usar). */
export function AtalhosTeclado() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Atalhos do teclado"
          title="Atalhos do teclado"
          className={cn(
            'flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors mouse:hover:bg-muted touch:hidden',
            FOCO,
          )}
        >
          <Keyboard className="h-[18px] w-[18px]" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={16} data-atalhos aria-label="Atalhos do teclado" className="w-[330px] rounded-xl border-border bg-card p-4">
        <h2 className="mb-3 text-base font-semibold">Atalhos do teclado</h2>
        <dl className="flex flex-col gap-2.5">
          {ATALHOS.map((a) => (
            <div key={a.faz} className="flex items-center justify-between gap-4 text-sm">
              <dt className="order-2 flex shrink-0 items-center gap-1">
                {a.teclas.map((t) =>
                  t === 'a' ? (
                    <span key={t} className="text-muted-foreground">
                      a
                    </span>
                  ) : (
                    <kbd key={t} className="flex h-6 min-w-6 items-center justify-center rounded border border-border bg-muted px-1.5 font-sans text-xs font-semibold">
                      {t}
                    </kbd>
                  ),
                )}
              </dt>
              <dd className="text-muted-foreground">{a.faz}</dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}
