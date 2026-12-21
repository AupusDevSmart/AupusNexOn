import { describe, expect, it } from 'vitest';
import { classeEvento, comSinal, fpTxt, haQuanto, kwhTxt, marcas, mesReferencia, mwhTxt, restam, trechos } from './medidorSsuContas';

describe('medidor SSU: textos', () => {
  it('potência sempre com sinal e "−" tipográfico', () => {
    expect(comSinal(-301)).toBe('−301,0');
    expect(comSinal(1206.24)).toBe('+1.206,2');
    expect(comSinal(-0.02)).toBe('0,0');
    expect(comSinal(null)).toBe('—');
  });
  it('contador em minutos e, abaixo de 1 min, em segundos', () => {
    expect(restam(8 * 60_000)).toBe('Restam 8 min');
    expect(restam(61_000)).toBe('Restam 2 min');
    expect(restam(60_000)).toBe('Restam 1 min');
    expect(restam(59_000)).toBe('Restam 59 s');
    expect(restam(-5)).toBe('Restam 0 s');
  });
  it('FP não arredonda para 1,00 quando não é 1', () => {
    expect(fpTxt(0.918)).toBe('0,92');
    expect(fpTxt(0.998)).toBe('0,998');
    expect(fpTxt(1)).toBe('1,00');
  });
  it('energia, idade e mês', () => {
    expect([kwhTxt(26593.39), kwhTxt(7.49), kwhTxt(null), mwhTxt(44053.78)]).toEqual(['26.593', '7,5', '—', '44,05']);
    expect([haQuanto(30_000), haQuanto(35 * 60_000), haQuanto(5 * 3_600_000), haQuanto(25 * 3_600_000)]).toEqual(['há menos de 1 min', 'há 35 min', 'há 5 h', 'há 1 dia']);
    expect(mesReferencia('2026-12')).toBe('dezembro de 2026');
  });
});

describe('medidor SSU: histórico e gráfico', () => {
  it('classifica em Normal, Alerta e Alarme', () => {
    expect(classeEvento({ marcador: 'erro', criticidade: 'alta' })).toBe('Alarme');
    expect(classeEvento({ marcador: 'neutro', criticidade: 'media' })).toBe('Alerta');
    expect(classeEvento({ marcador: 'neutro', criticidade: null })).toBe('Normal');
  });
  it('buraco de leitura quebra a linha', () => {
    const em = (m: number) => new Date(Date.UTC(2026, 11, 21, 12, m)).toISOString();
    expect(trechos([{ em: em(0), kw: 1 }, { em: em(5), kw: 2 }, { em: em(10), kw: null }, { em: em(30), kw: -3 }], 5).map((s) => s.length)).toEqual([2, 1]);
  });
  it('marcas do eixo são redondas e passam pelo zero', () => {
    expect(marcas(-310, 240)).toEqual([-200, 0, 200]);
    expect(marcas(0, 1950)).toEqual([0, 500, 1000, 1500]);
  });
});
