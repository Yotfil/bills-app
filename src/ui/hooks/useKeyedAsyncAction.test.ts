import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useKeyedAsyncAction } from './useKeyedAsyncAction';

// Guarda contra el doble toque POR ÍTEM (p.ej. la cuota de cada tarjeta o crédito): un segundo toque
// sobre el mismo ítem no hace nada, pero otro ítem sí puede actuar mientras tanto. Sin conexión, un
// pago queda en curso hasta que vuelve la red; no debe bloquear las demás cuotas de la pantalla.
const pending = () => new Promise<void>(() => {});

describe('useKeyedAsyncAction', () => {
  it('un segundo run del mismo ítem mientras corre no ejecuta nada y devuelve null', async () => {
    const { result } = renderHook(() => useKeyedAsyncAction());
    const action = vi.fn(pending);
    let second: boolean | null = true;
    await act(async () => {
      void result.current.run('tc-1', action);
      second = await result.current.run('tc-1', action);
    });
    expect(action).toHaveBeenCalledTimes(1);
    expect(second).toBeNull();
    expect(result.current.isBusy('tc-1')).toBe(true);
  });

  it('otro ítem sí puede actuar mientras el primero sigue en curso', async () => {
    const { result } = renderHook(() => useKeyedAsyncAction());
    const action = vi.fn(pending);
    await act(async () => {
      void result.current.run('tc-1', action);
      void result.current.run('tc-2', action);
    });
    expect(action).toHaveBeenCalledTimes(2);
    expect(result.current.isBusy('tc-1')).toBe(true);
    expect(result.current.isBusy('tc-2')).toBe(true);
    expect(result.current.isBusy('tc-3')).toBe(false);
  });

  it('el error queda en el ítem que falló y se limpia al reintentarlo', async () => {
    const { result } = renderHook(() => useKeyedAsyncAction());
    let ok: boolean | null = true;
    await act(async () => {
      ok = await result.current.run('tc-1', async () => {
        throw new Error('sin red');
      });
    });
    expect(ok).toBe(false);
    expect(result.current.errorFor('tc-1')).toBe('sin red');
    expect(result.current.errorFor('tc-2')).toBeNull();
    expect(result.current.isBusy('tc-1')).toBe(false);

    await act(async () => {
      ok = await result.current.run('tc-1', async () => undefined);
    });
    expect(ok).toBe(true);
    expect(result.current.errorFor('tc-1')).toBeNull();
  });
});
