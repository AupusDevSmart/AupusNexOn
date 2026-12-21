import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { Marca } from '../selecao';

interface SeletorProps {
  id?: string;
  resumo: string;
  /** Sem nada escolhido: o resumo vira texto de apoio. */
  vazio?: boolean;
  /** Conteúdo do modal, para a rolagem funcionar dentro dele. */
  container: HTMLElement | null;
  rotulo?: string;
  compacto?: boolean;
  desabilitado?: boolean;
  className?: string;
  children: ReactNode;
}

/** Botão fechado com o resumo; aberto, a lista com caixas de seleção. */
export function Seletor({ id, resumo, vazio, container, rotulo, compacto, desabilitado, className, children }: SeletorProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={desabilitado}
          aria-label={rotulo ? `${rotulo}: ${resumo}` : undefined}
          className={cn(
            'flex items-center justify-between gap-2 rounded-md border border-input bg-background text-left ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
            compacto ? 'h-8 px-2 text-xs touch:h-10' : 'h-10 w-full px-3 text-sm',
            className,
          )}
        >
          <span className={cn('truncate', vazio && 'text-muted-foreground')}>{resumo}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        container={container}
        align={compacto ? 'end' : 'start'}
        collisionPadding={12}
        className={cn(
          'max-h-[min(22rem,var(--radix-popover-content-available-height))] overflow-y-auto overscroll-contain p-1',
          compacto ? 'w-72' : 'w-[max(16rem,var(--radix-popover-trigger-width))]',
        )}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

interface OpcaoProps {
  marcado: Marca;
  onMarcar: (v: boolean) => void;
  desabilitado?: boolean;
  /** Texto à direita: papel, "2 de 5". */
  lado?: ReactNode;
  nota?: string;
  className?: string;
  children: ReactNode;
}

/** Linha com caixa de seleção; a linha inteira clica. */
export function Opcao({ marcado, onMarcar, desabilitado, lado, nota, className, children }: OpcaoProps) {
  return (
    <label
      className={cn(
        'flex min-h-9 items-center gap-2.5 rounded px-2 py-1.5 text-sm touch:min-h-11',
        desabilitado ? 'cursor-not-allowed text-muted-foreground' : 'cursor-pointer hover:bg-muted/60',
        className,
      )}
    >
      <CaixaParcial marcado={marcado} onMarcar={onMarcar} desabilitado={desabilitado} />
      <span className="min-w-0 flex-1">
        <span className="block">{children}</span>
        {nota && <span className="block text-xs text-muted-foreground">{nota}</span>}
      </span>
      {lado && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{lado}</span>}
    </label>
  );
}

/** Parcial = caixa vazia com um traço (o Checkbox do sistema só desenha o check). */
export function CaixaParcial({ marcado, onMarcar, desabilitado }: { marcado: Marca; onMarcar: (v: boolean) => void; desabilitado?: boolean }) {
  return (
    <span className="relative inline-flex shrink-0">
      <Checkbox
        checked={marcado}
        onCheckedChange={(v) => onMarcar(v === true)}
        disabled={desabilitado}
        className="data-[state=indeterminate]:[&_svg]:invisible"
      />
      {marcado === 'indeterminate' && (
        <span aria-hidden className="pointer-events-none absolute inset-0 m-auto h-0.5 w-2.5 rounded-full bg-foreground" />
      )}
    </span>
  );
}
