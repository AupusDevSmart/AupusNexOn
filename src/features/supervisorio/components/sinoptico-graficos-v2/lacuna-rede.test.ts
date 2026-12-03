import { describe, it, expect } from 'vitest';
import { mesclarFluxo } from '@/features/supervisorio/components/sinoptico-graficos-v2/dados';
const p = (hhmm: string, kw: number) => ({ date: new Date(`2026-12-02T${hhmm}:00`), potencia: kw });
describe('rede com buraco', () => {
  it('quebra entre 10:29 e 17:42 e interpola blocos normais', () => {
    const rede = [p('10:14', 119.6), p('10:29', 27.6), p('17:42', 24.4), p('17:59', 10.4)];
    const ger = [p('10:20', 100), p('12:00', 0), p('17:50', 5)];
    const out = mesclarFluxo(ger, [], undefined, { rede, paraCima: true });
    const at = (h: string) => out.find((x) => x.date.getTime() === new Date(`2026-12-02T${h}:00`).getTime())!;
    expect(at('10:20').rede).toBeGreaterThan(27); // interpolado entre 10:14 e 10:29
    expect(at('12:00').rede).toBeUndefined();     // buraco
    expect(at('17:42').rede).toBeCloseTo(24.4);
    expect(at('17:50').rede).toBeGreaterThan(10.4);
  });
});

describe('rede com buraco curto', () => {
  it('até 1 h liga os pontos pela reta (média entre eles)', () => {
    const rede = [p('09:00', 100), p('09:45', 200)];
    const out = mesclarFluxo([p('09:20', 50)], [], undefined, { rede, paraCima: true });
    const m = out.find((x) => x.date.getTime() === new Date('2026-12-02T09:20:00').getTime())!;
    expect(m.rede).toBeGreaterThan(100);
    expect(m.rede).toBeLessThan(200);
  });
});
