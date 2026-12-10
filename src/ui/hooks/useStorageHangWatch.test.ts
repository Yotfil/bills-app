import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { STORAGE_HANG_NOTICE, useStorageHangWatch } from './useStorageHangWatch';
import { checkIndexedDb } from '../../data/indexedDbProbe';
import { track } from '../../data/usageTracker';
import { HANG_RELOAD_COOLDOWN_MS } from '../../domain/storageHang';
import { useToastStore } from '../../store/toastStore';

// Bug del iPhone (2026-12-10): IndexedDB se cuelga sin error y la app queda sin datos. Recargar lo
// destraba, así que la app se recarga sola al detectarlo, sin entrar en bucle.
vi.mock('../../data/indexedDbProbe', () => ({ checkIndexedDb: vi.fn() }));
vi.mock('../../data/usageTracker', () => ({ track: vi.fn() }));

const probe = vi.mocked(checkIndexedDb);

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  sessionStorage.clear();
  useToastStore.setState({ toast: null, error: null });
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useStorageHangWatch', () => {
  it('no hace nada mientras el almacenamiento responde', async () => {
    probe.mockResolvedValue('ok');
    const reload = vi.fn();
    renderHook(() => useStorageHangWatch(reload));
    await vi.advanceTimersByTimeAsync(0);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    expect(useToastStore.getState().error).toBeNull();
  });

  it('recarga la app si al abrir el almacenamiento está colgado', async () => {
    probe.mockResolvedValue('hung');
    const reload = vi.fn();
    renderHook(() => useStorageHangWatch(reload));
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('storage_hang', { trigger: 'start', action: 'reload' });
  });

  it('revisa al volver a la app y recarga si se colgó estando fuera', async () => {
    probe.mockResolvedValueOnce('ok').mockResolvedValue('hung');
    const reload = vi.fn();
    renderHook(() => useStorageHangWatch(reload));
    await vi.advanceTimersByTimeAsync(0);
    setVisibility('hidden');
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('storage_hang', { trigger: 'visible', action: 'reload' });
  });

  it('revisa cada 30 s mientras la app está a la vista (cuelgue tras Recalcular o la descarga)', async () => {
    probe.mockResolvedValueOnce('ok').mockResolvedValue('hung');
    const reload = vi.fn();
    renderHook(() => useStorageHangWatch(reload));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('storage_hang', { trigger: 'interval', action: 'reload' });
  });

  it('no revisa con la app en segundo plano', async () => {
    probe.mockResolvedValue('hung');
    setVisibility('hidden');
    const reload = vi.fn();
    renderHook(() => useStorageHangWatch(reload));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(probe).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('descarta el resultado si la app se fue a segundo plano durante la revisión', async () => {
    let finish: (health: 'hung') => void = () => {};
    probe.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const reload = vi.fn();
    renderHook(() => useStorageHangWatch(reload));
    setVisibility('hidden');
    finish('hung');
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
  });

  it('si ya recargó hace poco y sigue colgado, avisa una sola vez en vez de recargar en bucle', async () => {
    sessionStorage.setItem('storage-hang-reload-at', String(Date.now() - 5_000));
    probe.mockResolvedValue('hung');
    const reload = vi.fn();
    renderHook(() => useStorageHangWatch(reload));
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
    expect(useToastStore.getState().error?.text).toBe(STORAGE_HANG_NOTICE);
    expect(track).toHaveBeenCalledWith('storage_hang', { trigger: 'start', action: 'notice' });

    useToastStore.getState().dismissError();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(useToastStore.getState().error).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('vuelve a recargar cuando ya pasó el tiempo de espera desde la recarga anterior', async () => {
    sessionStorage.setItem(
      'storage-hang-reload-at',
      String(Date.now() - HANG_RELOAD_COOLDOWN_MS - 1),
    );
    probe.mockResolvedValue('hung');
    const reload = vi.fn();
    renderHook(() => useStorageHangWatch(reload));
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("un almacenamiento no disponible ('unavailable') no es un cuelgue: no recarga", async () => {
    probe.mockResolvedValue('unavailable');
    const reload = vi.fn();
    renderHook(() => useStorageHangWatch(reload));
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
    expect(useToastStore.getState().error).toBeNull();
  });

  it('al desmontarse deja de revisar', async () => {
    probe.mockResolvedValue('ok');
    const { unmount } = renderHook(() => useStorageHangWatch(vi.fn()));
    await vi.advanceTimersByTimeAsync(0);
    unmount();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(probe).toHaveBeenCalledTimes(1);
  });
});
