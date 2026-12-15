import { describe, expect, it } from 'vitest';
import { diaComPonta } from './feriados-ponta';

describe('diaComPonta', () => {
  it('dia útil comum tem ponta', () => {
    expect(diaComPonta(new Date(2026, 11, 15))).toBe(true);
  });
  it.each([
    ['sábado', new Date(2026, 11, 19)],
    ['domingo', new Date(2026, 11, 20)],
    ['Natal', new Date(2026, 11, 25)],
    ['Carnaval', new Date(2026, 1, 17)],
    ['Sexta-feira Santa', new Date(2026, 3, 3)],
    ['Corpus Christi', new Date(2026, 5, 4)],
    ['Finados', new Date(2026, 10, 2)],
  ])('%s não tem ponta', (_n, d) => {
    expect(diaComPonta(d)).toBe(false);
  });
});
