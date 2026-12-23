import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Camera } from '../types';
import { useGradeCameras } from './useGradeCameras';

const cams = Array.from({ length: 12 }, (_, i) => ({ id: `c${i + 1}` })) as Camera[];

describe('useGradeCameras', () => {
  beforeEach(() => {
    const dados = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => dados.get(k) ?? null, setItem: (k: string, v: string) => dados.set(k, v) });
  });

  it('começa com 4, vai até 9 e lembra por usina', () => {
    const { result, unmount } = renderHook(() => useGradeCameras('u1', cams));
    expect(result.current.naGrade.map((c) => c.id)).toEqual(['c1', 'c2', 'c3', 'c4']);
    act(() => result.current.porTodas());
    expect(result.current.naGrade).toHaveLength(9);
    expect(result.current.alternar('c12')).toBe('cheia');
    act(() => void result.current.alternar('c1'));
    unmount();
    expect(renderHook(() => useGradeCameras('u1', cams)).result.current.naGrade[0].id).toBe('c2');
    expect(renderHook(() => useGradeCameras('u2', cams)).result.current.naGrade).toHaveLength(4);
  });

  it('câmera apagada sai; dado estragado volta ao começo', () => {
    localStorage.setItem('nexon:cameras:grade:u1', '["sumiu","c5"]');
    expect(renderHook(() => useGradeCameras('u1', cams)).result.current.naGrade.map((c) => c.id)).toEqual(['c5']);
    localStorage.setItem('nexon:cameras:grade:u2', '{oi');
    expect(renderHook(() => useGradeCameras('u2', cams)).result.current.naGrade).toHaveLength(4);
  });
});
