import { describe, expect, it } from 'vitest';
import { comSinal, fpDasFases, fpTotal, periodoDoGrafico, semPicos, situacaoMedicao, tempoCurto } from './medicao';

const t = (iso: string) => new Date(iso);
const num = (d: Record<string, number>) => (k: string) => d[k] ?? null;

describe('DJ só com medição (NEXON-256)', () => {
  it('selo: relógio do aparelho atrasado não vira «sem dados»; fila antiga e silêncio viram', () => {
    const agora = t('2026-12-24T14:48:20Z').getTime();
    expect(situacaoMedicao(t('2026-12-24T14:17:39Z'), t('2026-12-24T14:48:10Z'), agora)).toMatchObject({ online: true, idadeMs: 10_000 });
    expect(situacaoMedicao(t('2026-12-24T16:41:00Z'), t('2026-12-24T14:48:10Z'), agora).online).toBe(true);
    expect(situacaoMedicao(t('2026-12-24T09:00:00Z'), t('2026-12-24T14:48:10Z'), agora).online).toBe(false);
    expect(situacaoMedicao(t('2026-12-24T14:17:20Z'), t('2026-12-24T14:17:20Z'), agora)).toMatchObject({ online: false, idadeMs: 31 * 60_000 });
    expect(situacaoMedicao(null, null, agora)).toEqual({ online: false, idadeMs: null, em: null });
    expect([8_000, 31 * 60_000, 5 * 3_600_000, 3 * 86_400_000].map(tempoCurto)).toEqual(['8 s', '31 min', '5 h', '3 dias']);
  });

  it('sinal da potência e do FP', () => {
    expect([comSinal(12.34, 1), comSinal(-182, 1), comSinal(-0.01, 1)]).toEqual(['+12,3', '−182,0', '0,0']);
    expect(fpTotal(num({ Pt: -182000, Qt: -91300, St: 203680, Ia: 319 }))).toBeCloseTo(0.894, 3);
    expect(fpTotal(num({ Pt: -30978, Qt: 84676, St: 90128, Ia: 225 }))).toBeCloseTo(-0.344, 3);
    expect(fpTotal(num({ Pt: 0, Qt: 0, St: 0, FPt: 0.999, Ia: 0, Ib: 0, Ic: 0 }))).toBeNull();
    expect(fpDasFases(num({ Ia: 10, Ib: 0, Ic: 5, FPa: 0.9, FPb: 0.999, FPc: -0.8 }))).toEqual([0.9, null, -0.8]);
  });

  it('tira só o pico isolado', () => {
    const serie = [10, 11, 900, 10, 12, 11, 10, 9, 10, 11, 10, 12, 11, 10, 9, 10, 11, 10, 12, 11, 10].map((kw) => ({ kw }));
    expect(semPicos(serie)).toHaveLength(serie.length - 1);
    const partida = [0, 0, 0, 150, 170, 172, 171, 170].map((kw) => ({ kw }));
    expect(semPicos(partida)).toHaveLength(partida.length);
  });

  it('períodos do gráfico', () => {
    const hoje = new Date(2026, 11, 24);
    const r = (aba: 'dia' | 'semana' | 'mes', v: number) => periodoDoGrafico(aba, v, hoje).rotulo;
    expect([r('dia', 0), r('dia', 1), r('dia', 2)]).toEqual(['Hoje · 24/12', 'Ontem · 23/12', 'ter · 22/12']);
    expect([r('semana', 0), r('semana', 1)]).toEqual(['18/12 – 24/12', '11/12 – 17/12']);
    expect([r('mes', 0), r('mes', 1)]).toEqual(['dezembro 2026', 'novembro 2026']);
    expect(periodoDoGrafico('mes', 1, new Date(2026, 2, 31)).fim).toEqual(new Date(2026, 1, 28));
  });
});
