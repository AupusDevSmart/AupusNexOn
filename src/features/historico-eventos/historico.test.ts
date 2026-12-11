import { describe, expect, it } from 'vitest';
import { agruparPorDia, dataHoraCurta, reaproveitar, rotuloDia, seloDe } from './historico';

const AGORA = Date.parse('2026-12-11T18:00:00Z'); // 15:00 em Brasília

describe('histórico de eventos: desenho', () => {
  it('rotula o dia em Brasília', () => {
    expect(rotuloDia('2026-12-11T12:00:00Z', AGORA)).toBe('Hoje');
    expect(rotuloDia('2026-12-11T02:00:00Z', AGORA)).toBe('Ontem'); // 23:00 do dia 10 em Brasília
    expect(rotuloDia('2026-12-09T15:00:00Z', AGORA)).toMatch(/^Qua.* 09\/12$/);
    expect(dataHoraCurta('2026-12-11T17:44:00Z', AGORA)).toBe('Hoje 14:44');
    expect(dataHoraCurta('2026-12-08T17:44:00Z', AGORA)).toBe('08/12 14:44');
  });

  it('agrupa por dia na ordem recebida', () => {
    const g = agruparPorDia([{ em: '2026-12-11T15:00:00Z' }, { em: '2026-12-11T12:00:00Z' }, { em: '2026-12-10T12:00:00Z' }]);
    expect(g.map((x) => x.eventos.length)).toEqual([2, 1]);
  });

  it('reaproveita o que não mudou e devolve a mesma lista quando nada mudou', () => {
    const a = [{ id: '1', t: 'x' }, { id: '2', t: 'y' }];
    expect(reaproveitar(a, [{ id: '1', t: 'x' }, { id: '2', t: 'y' }])).toBe(a);
    const b = reaproveitar(a, [{ id: '1', t: 'x' }, { id: '2', t: 'z' }]);
    expect(b).not.toBe(a);
    expect(b[0]).toBe(a[0]);
    expect(b[1]).not.toBe(a[1]);
  });

  it('confirmado no tempo vira só ícone; exceções mostram texto', () => {
    expect(seloDe('confirmado')?.soIcone).toBe(true);
    expect(seloDe('confirmado_atrasado')).toEqual(seloDe('confirmado'));
    expect(seloDe('sem_confirmacao')?.texto).toBe('Sem confirmação');
  });
});
