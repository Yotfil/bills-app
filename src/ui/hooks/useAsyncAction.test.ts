import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useAsyncAction } from './useAsyncAction';

describe('useAsyncAction', () => {
  it('éxito: devuelve true, sin error y busy vuelve a false', async () => {
    const { result } = renderHook(() => useAsyncAction());
    let ok: boolean | null = false;
    await act(async () => {
      ok = await result.current.run(async () => undefined);
    });
    expect(ok).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.busy).toBe(false);
  });

  it('fallo: devuelve false y expone el mensaje del error', async () => {
    const { result } = renderHook(() => useAsyncAction());
    let ok: boolean | null = true;
    await act(async () => {
      ok = await result.current.run(async () => {
        throw new Error('sin red');
      });
    });
    expect(ok).toBe(false);
    expect(result.current.error).toBe('sin red');
    expect(result.current.busy).toBe(false);
  });

  // Causa 11 del plan de la Etapa 2: `busy` es estado y no cambia hasta el próximo render. Dos
  // toques seguidos (antes de ese render) ejecutaban la acción dos veces: dos pagos del mismo fijo.
  it('un segundo run mientras el primero corre no ejecuta nada y devuelve null', async () => {
    const { result } = renderHook(() => useAsyncAction());
    let finish: () => void = () => {};
    const action = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    let first: Promise<boolean | null> = Promise.resolve(false);
    let second: boolean | null = true;
    await act(async () => {
      // Los dos toques en el mismo turno, sin re-render entre ellos.
      first = result.current.run(action);
      second = await result.current.run(action);
    });
    expect(action).toHaveBeenCalledTimes(1);
    expect(second).toBeNull(); // ignorado: ni éxito ni fallo
    expect(result.current.error).toBeNull();

    await act(async () => {
      finish();
      expect(await first).toBe(true);
    });
    expect(result.current.busy).toBe(false);
  });

  it('terminado el primero, un run nuevo sí se ejecuta', async () => {
    const { result } = renderHook(() => useAsyncAction());
    const action = vi.fn(async () => undefined);
    await act(async () => {
      await result.current.run(action);
    });
    await act(async () => {
      await result.current.run(action);
    });
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('tras un fallo, la guarda se libera y se puede reintentar', async () => {
    const { result } = renderHook(() => useAsyncAction());
    const action = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('falló'))
      .mockResolvedValueOnce(undefined);
    await act(async () => {
      await result.current.run(action);
    });
    let ok: boolean | null = false;
    await act(async () => {
      ok = await result.current.run(action);
    });
    expect(ok).toBe(true);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('un run nuevo limpia el error del intento anterior', async () => {
    const { result } = renderHook(() => useAsyncAction());
    await act(async () => {
      await result.current.run(async () => {
        throw new Error('falló');
      });
    });
    expect(result.current.error).toBe('falló');
    await act(async () => {
      await result.current.run(async () => undefined);
    });
    expect(result.current.error).toBeNull();
  });
});
