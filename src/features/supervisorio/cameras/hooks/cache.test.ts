import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { Camera, ResumoCameras } from '../types';
import { textoDuracao } from '../utils/eventos';
import { marcarTodosLidosNoCache } from './cache';
import { chavesCameras } from './chaves';

function montar() {
  const qc = new QueryClient();
  qc.setQueryData(chavesCameras.lista('u'), [{ id: 'a', nao_lidos: 2 }, { id: 'b', nao_lidos: 5 }] as Camera[]);
  qc.setQueryData(chavesCameras.resumo('u'), { nao_lidos: 7, ultimo_alerta: { id: 'e', camera_id: 'b', lido_em: null } } as ResumoCameras);
  qc.setQueryData(['cameras', 'eventos', 'x'], { data: [{ id: '1', camera_id: 'a', lido_em: null }, { id: '2', camera_id: 'b', lido_em: null }] });
  const ler = () => ({
    cameras: qc.getQueryData<Camera[]>(chavesCameras.lista('u'))!.map((c) => c.nao_lidos),
    resumo: qc.getQueryData<ResumoCameras>(chavesCameras.resumo('u'))!,
    lidos: qc.getQueryData<{ data: { lido_em: string | null }[] }>(['cameras', 'eventos', 'x'])!.data.map((e) => !!e.lido_em),
  });
  return { qc, ler };
}

describe('marcarTodosLidosNoCache', () => {
  it('com câmera, só mexe nos dela', () => {
    const { qc, ler } = montar();
    marcarTodosLidosNoCache(qc, 'u', 'a');
    expect(ler().cameras).toEqual([0, 5]);
    expect(ler().resumo.nao_lidos).toBe(5);
    expect(ler().resumo.ultimo_alerta?.lido_em).toBeNull();
    expect(ler().lidos).toEqual([true, false]);
  });

  it('sem câmera, zera a usina', () => {
    const { qc, ler } = montar();
    marcarTodosLidosNoCache(qc, 'u');
    expect(ler().cameras).toEqual([0, 0]);
    expect(ler().resumo.nao_lidos).toBe(0);
    expect(ler().lidos).toEqual([true, true]);
  });
});

it('textoDuracao: segundos, minutos, horas e sem fim', () => {
  const d = (s: number) => textoDuracao({ inicio_em: '2026-12-22T10:00:00Z', fim_em: new Date(Date.parse('2026-12-22T10:00:00Z') + s * 1000).toISOString() });
  expect(d(12)).toBe('Durou 12 s');
  expect(d(180)).toBe('Durou 3 min');
  expect(d(3900)).toBe('Durou 1 h 5 min');
  expect(d(0)).toBeNull();
  expect(textoDuracao({ inicio_em: '2026-12-22T10:00:00Z', fim_em: null })).toBeNull();
});
