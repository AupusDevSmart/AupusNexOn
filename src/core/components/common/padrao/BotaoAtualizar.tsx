import { RefreshCw } from 'lucide-react';
import { cn } from '@/core/lib/utils';
import { Button } from '@/core/components/ui/button';
import { ComDica } from '@/components/ui/com-dica';

/** Botão "Atualizar" do padrão: só ícone, com dica, gira enquanto recarrega. */
export function BotaoAtualizar({
  onClick,
  carregando,
  dica = 'Atualizar',
  className,
}: {
  onClick: () => void;
  carregando?: boolean;
  dica?: string;
  className?: string;
}) {
  return (
    <ComDica dica={dica} desabilitado={carregando}>
      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={onClick}
        disabled={carregando}
        aria-label={dica}
        className={cn('shrink-0', className)}
      >
        <RefreshCw className={cn('h-4 w-4', carregando && 'animate-spin')} />
      </Button>
    </ComDica>
  );
}
