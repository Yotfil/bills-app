import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useTodayKey } from './useTodayKey';

afterEach(() => vi.useRealTimers());

describe('useTodayKey', () => {
  it('da el día de hoy y lo actualiza al volver a la app otro día', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 5, 9, 0));
    const { result } = renderHook(() => useTodayKey());
    expect(result.current).toBe('2026-12-05');

    vi.setSystemTime(new Date(2026, 11, 6, 7, 30));
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current).toBe('2026-12-06');
  });

  it('cambia solo a la medianoche si la app sigue a la vista, y de nuevo a la siguiente', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 5, 23, 59));
    const { result } = renderHook(() => useTodayKey());
    expect(result.current).toBe('2026-12-05');

    act(() => vi.advanceTimersByTime(2 * 60_000));
    expect(result.current).toBe('2026-12-06');

    act(() => vi.advanceTimersByTime(24 * 60 * 60_000));
    expect(result.current).toBe('2026-12-07');
  });
});
