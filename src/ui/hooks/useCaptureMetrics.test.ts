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

  describe("en Anotar (formulario siempre a la vista, surface 'anotar')", () => {
    const useAnotarMetrics = () => useCaptureMetrics('new', { surface: 'anotar' });

    it('abrir la pantalla no cuenta como abrir el formulario', () => {
      const { unmount } = renderHook(useAnotarMetrics);
      vi.advanceTimersByTime(10_000);
      unmount();
      expect(tracked).not.toHaveBeenCalled();
    });

    it('la captura empieza en el primer toque y se mide desde ahí', () => {
      const { result } = renderHook(useAnotarMetrics);
      act(() => {
        vi.advanceTimersByTime(30_000); // mirando la pantalla: no es tiempo de anotar
        result.current.onFormEvent(fieldEvent('input', 'amount'));
        vi.advanceTimersByTime(2000);
        result.current.saved(info);
      });
      expect(eventsNamed('capture_open')).toEqual([
        ['capture_open', { mode: 'new', surface: 'anotar' }],
      ]);
      expect(eventsNamed('capture_save')[0]![1]).toMatchObject({
        surface: 'anotar',
        msOpen: 2000,
        msActive: 2000,
        fields: 'amount',
      });
    });

    it('tras guardar, el siguiente toque abre una captura nueva', () => {
      const { result } = renderHook(useAnotarMetrics);
      act(() => {
        result.current.onFormEvent(fieldEvent('input', 'amount'));
        result.current.saved(info);
        result.current.onFormEvent(fieldEvent('input', 'concept'));
      });
      expect(eventsNamed('capture_open')).toHaveLength(2);
    });

    it('salir con algo escrito después de guardar sí es un abandono', () => {
      const { result, unmount } = renderHook(useAnotarMetrics);
      act(() => {
        result.current.onFormEvent(fieldEvent('input', 'amount'));
        result.current.saved(info);
        result.current.onFormEvent(fieldEvent('input', 'concept'));
      });
      unmount();
      expect(eventsNamed('capture_abandon')[0]![1]).toMatchObject({
        mode: 'new',
        surface: 'anotar',
        fields: 'concept',
      });
    });

    it('salir justo después de guardar no es un abandono', () => {
      const { result, unmount } = renderHook(useAnotarMetrics);
      act(() => {
        result.current.onFormEvent(fieldEvent('input', 'amount'));
        result.current.saved(info);
      });
      unmount();
      expect(eventsNamed('capture_abandon')).toHaveLength(0);
    });

    it('pasar a "Más opciones" no es un abandono: se registra como traspaso', () => {
      const { result, unmount } = renderHook(useAnotarMetrics);
      act(() => {
        result.current.onFormEvent(fieldEvent('input', 'amount'));
        vi.advanceTimersByTime(1500);
        result.current.handedOff();
      });
      unmount();
      expect(eventsNamed('capture_abandon')).toHaveLength(0);
      expect(eventsNamed('capture_handoff')[0]![1]).toEqual({
        mode: 'new',
        surface: 'anotar',
        msOpen: 1500,
        fields: 'amount',
      });
    });

    it('un traspaso sin haber tocado nada no se registra', () => {
      const { result } = renderHook(useAnotarMetrics);
      act(() => result.current.handedOff());
      expect(tracked).not.toHaveBeenCalled();
    });

    it('los errores llevan la superficie', () => {
      const { result } = renderHook(useAnotarMetrics);
      act(() => result.current.failed('save_failed'));
      expect(tracked).toHaveBeenCalledWith('capture_error', {
        mode: 'new',
        surface: 'anotar',
        code: 'save_failed',
      });
    });
  });

  it("el formulario completo abierto desde Anotar se mide aparte (surface 'mas_opciones')", () => {
    const { result } = renderHook(() => useCaptureMetrics('new', { surface: 'mas_opciones' }));
    // Abre al montar, como siempre: el dueño llega con lo escrito y sigue de una vez.
    expect(tracked).toHaveBeenCalledWith('capture_open', { mode: 'new', surface: 'mas_opciones' });
    act(() => result.current.saved(info));
    expect(eventsNamed('capture_save')[0]![1]).toMatchObject({ surface: 'mas_opciones' });
  });
});
