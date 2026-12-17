import { describe, expect, it } from 'vitest';
import { chaveZeroPadrao, faixasDe, marcasDe, mostrarSalto, opcoesZero } from './analiseTrip';
import type { AnaliseTrip } from './tipos';

/** Análise do caso real do NEXON-230 (DJ-MED 14/12/2026, TRIP 78), como a API devolve. */
const A: AnaliseTrip = {
  versao: 1,
  zero: { tipo: 'trip', rotulo: 'TRIP 78', amostra: 432, ms: 450, funcao: '78', canal: '78' },
  eventos: [
    { chave: 'disturbio', tipo: 'disturbio', rotulo: 'Distúrbio', amostra: 347, ms: 361.46, canal: null },
    { chave: 'disparo', tipo: 'disparo', rotulo: 'Disparo da oscilografia', amostra: 367, ms: 382.29, canal: null },
    { chave: 'partida:P59B', tipo: 'partida', rotulo: 'Partida 59B', amostra: 367, ms: 382.29, canal: 'P59B' },
    { chave: 'trip:78', tipo: 'trip', rotulo: 'TRIP 78', amostra: 432, ms: 450, canal: '78' },
    { chave: 'abertura_real', tipo: 'abertura_real', rotulo: 'Abertura real (corrente zerou)', amostra: 489, ms: 509.38, canal: null },
    { chave: 'dj_aberto:52', tipo: 'dj_aberto', rotulo: '52 indica aberto', amostra: 548, ms: 570.83, canal: '52' },
    { chave: 'fim_trip:78', tipo: 'fim_trip', rotulo: 'Fim do TRIP 78', amostra: 639, ms: 665.63, canal: '78' },
  ],
  tempos: { disturbio_trip_ms: 88.5, trip_abertura_ms: 59.4, abertura_52_ms: 61.5, disjuntor_lento: false },
  salto: { fases: [], graus: -67.5, ciclo_ms: 19.78, ciclo_nominal_ms: 16.67, delta_ms: 3.11, freq_pos: [], ajuste_graus: null },
  trip_por_falta: false,
  canais: [],
  avisos: [],
};

describe('análise do trip na tela', () => {
  it('zero padrão = o da API; opções incluem distúrbio, partida, abertura e disparo', () => {
    expect(chaveZeroPadrao(A)).toBe('trip:78');
    expect(opcoesZero(A).map((o) => o.rotulo)).toEqual(['Distúrbio', 'disparo', 'Partida 59B', 'TRIP 78', 'Abertura real']);
  });

  it('disparo no mesmo instante da partida não ganha tracejado próprio', () => {
    const m = marcasDe(A).map((x) => x.rotulo);
    expect(m).not.toContain('Disparo');
    expect(m).toEqual(['Distúrbio', 'Partida 59B', 'TRIP 78', 'Abertura', '52 aberto', 'Fim TRIP']);
  });

  it('78 não é falta: faixas «Antes do evento / Evento / Disjuntor aberto» pela abertura real', () => {
    expect(faixasDe(A, 800, 570.83)).toEqual([
      { chave: 'antes', de: 0, ate: 361.46, rotulo: 'Antes do evento', cor: 'var(--osc-pre)' },
      { chave: 'evento', de: 361.46, ate: 509.38, rotulo: 'Evento', cor: 'var(--osc-falta)' },
      { chave: 'aberto', de: 509.38, ate: 800, rotulo: 'Disjuntor aberto', cor: 'var(--osc-aberto)' },
    ]);
    expect(faixasDe({ ...A, trip_por_falta: true }, 800, null).map((f) => f.rotulo)).toEqual(['Pré-falta', 'Falta', 'Disjuntor aberto']);
  });

  it('card do salto aparece no TRIP 78', () => {
    expect(mostrarSalto(A)).toBe(true);
    expect(mostrarSalto({ ...A, zero: { ...A.zero, funcao: '51' }, salto: { ...A.salto!, graus: 0.4 } })).toBe(false);
  });
});
