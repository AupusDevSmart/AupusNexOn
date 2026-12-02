import type { ComponentType, ReactNode } from 'react';
import { AlertTriangle, Inbox, RotateCw } from 'lucide-react';
import { cn } from '@/core/lib/utils';
import { Button } from '@/core/components/ui/button';
import { classeTom, type Tom } from './tom';

interface EstadoVazioProps {
  icone?: ComponentType<{ className?: string }>;
  titulo: ReactNode;
  descricao?: ReactNode;
  /** Ação principal (ex.: "Nova planta", "Limpar filtros"). */
  acao?: ReactNode;
  /** `pagina` ocupa a área toda; `bloco` cabe dentro de painel/tabela. */
  variante?: 'pagina' | 'bloco';
  /** Pinta o ícone (perigo no erro). */
  tom?: Tom;
  className?: string;
}

/** Estado vazio do padrão NexON: ícone, frase curta, o que fazer agora. */
export function EstadoVazio({ icone: Icone = Inbox, titulo, descricao, acao, variante = 'bloco', tom, className }: EstadoVazioProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-2 text-center',
        variante === 'pagina' ? 'min-h-[50vh] px-6 py-16' : 'px-4 py-10',
        className,
      )}
    >
      <div
        className={cn(
          'mb-1 flex h-10 w-10 items-center justify-center rounded-full',
          tom ? cn(classeTom(tom), 'nx-tom-fundo') : 'bg-muted text-muted-foreground',
        )}
      >
        <Icone className="h-5 w-5" />
      </div>
      <p className="text-sm font-medium text-foreground">{titulo}</p>
      {descricao && <p className="max-w-sm text-sm text-muted-foreground">{descricao}</p>}
      {acao && <div className="mt-2 flex flex-wrap justify-center gap-2">{acao}</div>}
    </div>
  );
}

/** Falha ao carregar: mensagem e "Tentar de novo". */
export function EstadoErro({
  mensagem = 'Não foi possível carregar.',
  detalhe,
  onTentarDeNovo,
  variante = 'bloco',
  className,
}: {
  mensagem?: ReactNode;
  detalhe?: ReactNode;
  onTentarDeNovo?: () => void;
  variante?: 'pagina' | 'bloco';
  className?: string;
}) {
  return (
    <EstadoVazio
      icone={AlertTriangle}
      titulo={mensagem}
      descricao={detalhe}
      variante={variante}
      tom="perigo"
      className={className}
      acao={
        onTentarDeNovo && (
          <Button variant="outline" size="sm" onClick={onTentarDeNovo}>
            <RotateCw className="mr-2 h-4 w-4" />
            Tentar de novo
          </Button>
        )
      }
    />
  );
}
