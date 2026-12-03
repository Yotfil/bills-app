import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { SyntheticEvent } from 'react';
import { useCaptureMetrics, type CaptureSavedInfo } from './useCaptureMetrics';
import { track } from '../../data/usageTracker';

vi.mock('../../data/usageTracker', () => ({ track: vi.fn() }));
const tracked = vi.mocked(track);

// Simula un evento del formulario sobre un campo marcado con data-field.
function fieldEvent(type: 'click' | 'input', field: string | null): SyntheticEvent {
  const target = document.createElement('input');
  if (field) target.setAttribute('data-field', field);
  return { type, target } as unknown as SyntheticEvent;
}

const info: CaptureSavedInfo = {
  type: 'expense',
  amountBucket: '5k-15k',
  daysAgo: 0,
  hormiga: false,
  hasConcept: true,
  hasNote: false,
  foreignCurrency: false,
  keptDefaultSource: true,
};
const eventsNamed = (name: string) => tracked.mock.calls.filter((call) => call[0] === name);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 4, 10, 12, 0, 0));
  tracked.mockClear();
});
afterEach(() => vi.useRealTimers());

describe('useCaptureMetrics', () => {
  it('registra la apertura del formulario con su modo', () => {
    renderHook(() => useCaptureMetrics('new'));
    expect(tracked).toHaveBeenCalledWith('capture_open', { mode: 'new' });
  });

  it('al guardar informa tiempos, campos tocados y cambios de categoría', () => {
    const { result } = renderHook(() => useCaptureMetrics('new'));
    act(() => {
      vi.advanceTimersByTime(1000); // 1 s mirando el formulario antes de tocar nada
      result.current.onFormEvent(fieldEvent('input', 'amount'));
      result.current.onFormEvent(fieldEvent('click', 'category'));
      result.current.onFormEvent(fieldEvent('click', 'category'));
      result.current.onFormEvent(fieldEvent('input', null)); // campo sin marcar: se ignora
      vi.advanceTimersByTime(3000);
      result.current.saved(info);
    });

    expect(eventsNamed('capture_save')[0]![1]).toEqual({
      mode: 'new',
      ...info,
      msOpen: 4000,
      msActive: 3000,
      fields: 'amount,category',
      typeTaps: 0,
      categoryTaps: 2,
    });
  });

  it('cerrar un formulario tocado sin guardar cuenta como abandono', () => {
    const { result, unmount } = renderHook(() => useCaptureMetrics('new'));
    act(() => result.current.onFormEvent(fieldEvent('input', 'amount')));
    unmount();
    expect(eventsNamed('capture_abandon')[0]![1]).toMatchObject({ mode: 'new', fields: 'amount' });
  });

  it('cerrar tras guardar NO cuenta como abandono', () => {
    const { result, unmount } = renderHook(() => useCaptureMetrics('new'));
    act(() => result.current.saved(info));
    unmount();
    expect(eventsNamed('capture_abandon')).toHaveLength(0);
  });

  it('abrir y cerrar al instante sin tocar nada no es un abandono', () => {
    const { unmount } = renderHook(() => useCaptureMetrics('edit'));
    unmount();
    expect(eventsNamed('capture_abandon')).toHaveLength(0);
  });
});
