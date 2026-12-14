import type { FaseCanal, StatusOscilografia } from './tipos';

const fmtDataHora = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

/** "14/12/2026 13:02:11.427" (horário local, com milissegundos) — cabeçalho da análise. */
export function dataHoraMs(iso: string | null | undefined): string {
  const base = dataHora(iso);
  if (base === '—') return base;
  const msd = new Date(iso!).getMilliseconds();
  return `${base}.${String(msd).padStart(3, '0')}`;
}

/** "14/12/2026 13:02:11" (horário local). */
export function dataHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : fmtDataHora.format(d).replace(',', '');
}

const nf = (casas: number) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
const NF = [nf(0), nf(1), nf(2), nf(3)];

/** Número com casas conforme a grandeza (3 casas abaixo de 1, 2 abaixo de 10…). */
export function numero(v: number | null | undefined, casas?: number): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  const c = casas ?? (a >= 1000 ? 0 : a >= 100 ? 1 : a >= 10 ? 2 : a >= 1 ? 2 : 3);
  return NF[Math.min(3, Math.max(0, c))].format(v);
}

export const ms = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : `${NF[1].format(v)} ms`);

export function rotuloStatus(status: StatusOscilografia, progresso = 0): string {
  switch (status) {
    case 'nova': return 'Nova';
    case 'pendente': return 'Pendente';
    case 'analisada': return 'Analisada';
    case 'baixando': return `Baixando do relé… ${Math.max(0, Math.min(100, Math.round(progresso || 0)))}%`;
    case 'erro': return 'Falhou';
    default: return status;
  }
}

/**
 * Cores das fases no gráfico e nos fasores: A azul, B cinza, C vermelho, N tom neutro.
 * Variáveis por tema (claro/escuro) no escopo `.osc`, como os tokens `--chart-*` do tema.
 */
export const COR_FASE: Record<FaseCanal, string> = {
  A: 'var(--osc-a)',
  B: 'var(--osc-b)',
  C: 'var(--osc-c)',
  N: 'var(--osc-n)',
};

export const OSC_CSS = `
.osc{--osc-a:var(--chart-2);--osc-b:var(--chart-fase-b);--osc-c:var(--chart-fase-c);--osc-n:var(--chart-fase-n);--osc-pre:var(--chart-faixa-pre);--osc-falta:var(--chart-faixa-falta);--osc-aberto:var(--chart-faixa-aberto);--osc-c1:var(--chart-fase-n);--osc-c2:var(--chart-3);--osc-partida:var(--chart-3);--osc-trip:var(--chart-fase-c);--osc-abertura:var(--chart-1);--osc-grade:var(--chart-grid);--osc-rotulo:var(--chart-label);--osc-sel:var(--chart-selecao)}
`;
