import type { CustosHorario, Posto } from '../disjuntor/useCustosHorario';

/** Planilha dos custos do pivô (NEXON-257): aba Resumo igual à tabela da tela e aba Detalhe a cada 15 min. */

export const NOME_POSTO: Record<Posto, string> = { ponta: 'Ponta', fora_ponta: 'Fora de ponta', reservado: 'Reservado', unico: 'Tarifa única' };
/** Ordem da tabela do pivô. */
export const ORDEM_POSTOS: readonly Posto[] = ['reservado', 'fora_ponta', 'ponta', 'unico'];

/** «Pivo 11» → «Pivo11»; sem acento nem símbolo. */
const semSimbolo = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '') || 'Pivo';
const brasilia = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

/** `Pivo11_custos_irrigacao_24-12-2026.xlsx` (dia em que a irrigação começou) ou `Pivo11_custos_2026-12.xlsx`. */
export function nomeArquivoCustos(pivo: string, aba: 'irrigacao' | 'mes', dia: Date): string {
  const [a, m, d] = brasilia(dia).split('-');
  return `${semSimbolo(pivo)}_custos_${aba === 'mes' ? `${a}-${m}` : `irrigacao_${d}-${m}-${a}`}.xlsx`;
}

const r2 = (v: number | null) => (v == null ? '' : Math.round(v * 100) / 100);
const r4 = (v: number | null) => (v == null ? '' : Math.round(v * 10_000) / 10_000);

export function linhasResumo(c: CustosHorario, titulo: string, periodo: string): Array<Array<string | number>> {
  const linhas = ORDEM_POSTOS.flatMap((p) => c.linhas.filter((l) => l.posto === p));
  return [
    [titulo], [periodo], [],
    ['Posto', 'kWh', 'R$/kWh', 'R$'],
    ...linhas.map((l) => [NOME_POSTO[l.posto], r2(l.kwh), r4(l.tarifa), r2(l.custo)]),
    ['Demanda', '', '', 'a apurar'],
    ['Total', r2(c.energia_kwh), '', r2(c.custo_total)],
    ...(c.aviso ? [[], [c.aviso]] : []),
  ];
}

export function linhasDetalhe(c: CustosHorario): Array<Array<string | number>> {
  return [
    ['Data/hora', 'Posto', 'kWh', 'R$/kWh', 'R$'],
    ...(c.detalhe ?? []).map((l) => {
      const [dia, hora] = l.em.split('T');
      return [`${dia.split('-').reverse().join('/')} ${hora.slice(0, 5)}`, NOME_POSTO[l.posto], Math.round(l.kwh * 1000) / 1000, r4(l.tarifa), r2(l.custo)];
    }),
  ];
}

/** A biblioteca só carrega quando alguém baixa. */
export async function baixarCustos(c: CustosHorario, arquivo: string, titulo: string, periodo: string): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const resumo = XLSX.utils.aoa_to_sheet(linhasResumo(c, titulo, periodo));
  resumo['!cols'] = [{ wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 12 }];
  const detalhe = XLSX.utils.aoa_to_sheet(linhasDetalhe(c));
  detalhe['!cols'] = [{ wch: 18 }, { wch: 16 }, { wch: 12 }, { wch: 12 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, resumo, 'Resumo');
  XLSX.utils.book_append_sheet(wb, detalhe, 'Detalhe');
  XLSX.writeFile(wb, arquivo);
}
