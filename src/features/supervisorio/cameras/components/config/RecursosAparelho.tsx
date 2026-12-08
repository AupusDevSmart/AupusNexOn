import { cn } from '@/lib/utils';
import type { SistemaAgente } from '../../types';

/** GB com uma casa no padrão brasileiro ("31,3 GB"); acima de 100 sem casa. */
export function formatarGb(gb: number): string {
  return `${gb.toLocaleString('pt-BR', { maximumFractionDigits: gb >= 100 ? 0 : 1 })} GB`;
}

/** MB da RAM em GB quando passa de 1 GB ("7,9 GB"), senão em MB. */
export function formatarMb(mb: number): string {
  return mb >= 1024 ? formatarGb(mb / 1024) : `${Math.round(mb).toLocaleString('pt-BR')} MB`;
}

interface Barra {
  rotulo: string;
  usado: string;
  livre: string;
  total: string;
  pct: number;
}

/** Linhas que a tela mostra, na ordem: memória, armazenamento do sistema e HD da gravação. */
export function barrasDoSistema(s: SistemaAgente | null | undefined): Barra[] {
  if (!s) return [];
  const barras: Barra[] = [];
  const pct = (usado: number, total: number) => (total > 0 ? Math.min(100, Math.max(0, (100 * usado) / total)) : 0);
  if (s.memoria) {
    const m = s.memoria;
    barras.push({ rotulo: 'Memória', usado: formatarMb(m.usada_mb), livre: formatarMb(m.disponivel_mb), total: formatarMb(m.total_mb), pct: pct(m.usada_mb, m.total_mb) });
  }
  if (s.armazenamento) {
    const d = s.armazenamento;
    barras.push({ rotulo: 'Armazenamento', usado: formatarGb(d.usado_gb), livre: formatarGb(d.livre_gb), total: formatarGb(d.total_gb), pct: pct(d.usado_gb, d.total_gb) });
  }
  if (s.hd) {
    const d = s.hd;
    barras.push({ rotulo: 'HD da gravação', usado: formatarGb(d.usado_gb), livre: formatarGb(d.livre_gb), total: formatarGb(d.total_gb), pct: pct(d.usado_gb, d.total_gb) });
  }
  return barras;
}

/**
 * Memória (RAM) e armazenamento do Raspberry, do último contato (NEXON-179): usado, disponível e total,
 * com barra que fica amarela a partir de 80% e vermelha a partir de 90%. Sem dado (versão antiga do
 * aparelho, ou nunca se conectou) não mostra nada.
 */
export function RecursosAparelho({ sistema, className }: { sistema: SistemaAgente | null | undefined; className?: string }) {
  const barras = barrasDoSistema(sistema);
  if (!barras.length) return null;
  return (
    <dl className={cn('grid gap-2 sm:grid-cols-2 lg:grid-cols-3', className)} aria-label="Memória e armazenamento do aparelho">
      {barras.map((b) => (
        <div key={b.rotulo} className="flex min-w-0 flex-col gap-1">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <dt className="font-medium">{b.rotulo}</dt>
            <dd className="truncate tabular-nums text-muted-foreground">
              {b.usado} de {b.total}
            </dd>
          </div>
          <div
            role="meter"
            aria-label={`${b.rotulo}: ${Math.round(b.pct)}% usado`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(b.pct)}
            className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
          >
            <div
              className={cn('h-full rounded-full', b.pct >= 90 ? 'bg-destructive' : b.pct >= 80 ? 'bg-amber-500' : 'bg-nexon-verde')}
              style={{ width: `${b.pct}%` }}
            />
          </div>
          <p className="text-[11px] tabular-nums text-muted-foreground">{b.livre} disponíveis</p>
        </div>
      ))}
    </dl>
  );
}
