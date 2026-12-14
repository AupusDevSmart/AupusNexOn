import { describe, expect, it } from 'vitest';
import {
  amostraNoTempo,
  amostrasPorCiclo,
  decimarMinMax,
  degrausDigital,
  fasorDft,
  janelasFasor,
  limiteRedondo,
  normalizarAngulo,
  picoAbsoluto,
  rmsDeslizante,
} from './sinal';

const TAXA = 960;
const F = 60;
const N = 16;

/** Senoide de pico `pico` e fase `fase` (graus) no instante zero. */
function senoide(pico: number, fase: number, total = 256, taxa = TAXA, f = F) {
  return Array.from({ length: total }, (_, i) => pico * Math.cos((2 * Math.PI * f * i) / taxa + (fase * Math.PI) / 180));
}

describe('amostrasPorCiclo', () => {
  it('960 Hz a 60 Hz dá 16', () => expect(amostrasPorCiclo(960, 60)).toBe(16));
  it('valor inválido não quebra', () => expect(amostrasPorCiclo(0, 60)).toBe(16));
});

describe('amostraNoTempo', () => {
  it('arredonda e limita ao registro', () => {
    expect(amostraNoTempo(100, TAXA, 768)).toBe(96);
    expect(amostraNoTempo(-5, TAXA, 768)).toBe(0);
    expect(amostraNoTempo(10_000, TAXA, 768)).toBe(767);
  });
});

describe('rmsDeslizante', () => {
  it('senoide de pico 10 dá 10/√2 depois do primeiro ciclo', () => {
    const r = rmsDeslizante(senoide(10, 30), N);
    for (let i = N; i < r.length; i += 7) expect(r[i]).toBeCloseTo(10 / Math.SQRT2, 6);
  });
  it('constante dá a própria constante desde a primeira amostra', () => {
    const r = rmsDeslizante([3, 3, 3, 3, 3], 4);
    expect(Array.from(r)).toEqual([3, 3, 3, 3, 3]);
  });
});

describe('fasorDft', () => {
  it('módulo eficaz e ângulo no instante zero', () => {
    const x = senoide(10, -40);
    const f = fasorDft(x, 0, N, TAXA, F)!;
    expect(f.modulo).toBeCloseTo(10 / Math.SQRT2, 6);
    expect(f.angulo).toBeCloseTo(-40, 6);
  });
  it('janela deslocada devolve o mesmo ângulo (referência no zero do registro)', () => {
    const x = senoide(5, 120);
    expect(fasorDft(x, 37, N, TAXA, F)!.angulo).toBeCloseTo(120, 6);
    expect(fasorDft(x, 200, N, TAXA, F)!.angulo).toBeCloseTo(120, 6);
  });
  it('fases A, B, C defasadas de 120°', () => {
    const a = fasorDft(senoide(1, 0), 50, N, TAXA, F)!;
    const b = fasorDft(senoide(1, -120), 50, N, TAXA, F)!;
    const c = fasorDft(senoide(1, 120), 50, N, TAXA, F)!;
    expect(normalizarAngulo(b.angulo - a.angulo)).toBeCloseTo(-120, 6);
    expect(normalizarAngulo(c.angulo - a.angulo)).toBeCloseTo(120, 6);
  });
  it('janela fora do registro dá null', () => {
    expect(fasorDft([1, 2, 3], 0, N, TAXA, F)).toBeNull();
    expect(fasorDft(senoide(1, 0), -1, N, TAXA, F)).toBeNull();
  });
});

describe('janelasFasor', () => {
  it('pré-falta termina no início da falta; falta começa um ciclo depois', () => {
    expect(janelasFasor(100, TAXA, N, 768)).toEqual({ preFalta: 80, falta: 112 });
  });
  it('sem início de falta usa o primeiro ciclo e não tem falta', () => {
    expect(janelasFasor(null, TAXA, N, 768)).toEqual({ preFalta: 0, falta: null });
  });
  it('falta que não cabe no registro fica null', () => {
    expect(janelasFasor(790, TAXA, N, 768).falta).toBeNull();
  });
});

describe('normalizarAngulo', () => {
  it('leva para (-180, 180]', () => {
    expect(normalizarAngulo(190)).toBe(-170);
    expect(normalizarAngulo(-180)).toBe(180);
    expect(normalizarAngulo(540)).toBe(180);
    expect(normalizarAngulo(-0)).toBe(0);
  });
});

describe('decimarMinMax', () => {
  it('no máximo 2 × baldes pontos e guarda os picos', () => {
    const x = senoide(100, 0, 20_000);
    x[12_345] = 999;
    x[777] = -999;
    const p = decimarMinMax(x, 0, x.length - 1, 1000);
    expect(p.length).toBeLessThanOrEqual(2002);
    expect(p.some((q) => q.v === 999)).toBe(true);
    expect(p.some((q) => q.v === -999)).toBe(true);
    expect(p[0].i).toBe(0);
    expect(p[p.length - 1].i).toBe(x.length - 1);
    for (let k = 1; k < p.length; k++) expect(p[k].i).toBeGreaterThan(p[k - 1].i);
  });
  it('faixa pequena volta inteira', () => {
    expect(decimarMinMax([1, 2, 3, 4], 1, 2, 100)).toEqual([{ i: 1, v: 2 }, { i: 2, v: 3 }]);
  });
});

describe('picoAbsoluto e degrausDigital', () => {
  it('pico absoluto na faixa', () => expect(picoAbsoluto([1, -7, 3, 9], 0, 2)).toBe(7));
  it('só as trocas do digital', () => {
    expect(degrausDigital([1, 1, 1, 0, 0, 1], 0, 5)).toEqual([{ i: 0, v: 1 }, { i: 3, v: 0 }, { i: 5, v: 1 }]);
  });
});

describe('limiteRedondo', () => {
  it('arredonda para cima em 1-2-2,5-5', () => {
    expect(limiteRedondo(13.2)).toBe(20);
    expect(limiteRedondo(0.31)).toBe(0.5);
    expect(limiteRedondo(240)).toBe(250);
    expect(limiteRedondo(0)).toBe(1);
  });
});
