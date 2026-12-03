import { describe, it, expect } from 'vitest';
import { useUsagePrefsStore } from './usagePrefsStore';

describe('usagePrefsStore', () => {
  it('guarda el deviceId en localStorage desde la primera carga (no cambia en cada recarga)', () => {
    const { deviceId } = useUsagePrefsStore.getState();
    const stored = JSON.parse(localStorage.getItem('usage-prefs') ?? '{}') as {
      state?: { deviceId?: string };
    };
    expect(deviceId).toMatch(/^[a-z0-9]+$/);
    expect(stored.state?.deviceId).toBe(deviceId);
  });

  it('arranca activo y se puede apagar', () => {
    expect(useUsagePrefsStore.getState().enabled).toBe(true);
    useUsagePrefsStore.getState().setEnabled(false);
    expect(useUsagePrefsStore.getState().enabled).toBe(false);
    useUsagePrefsStore.getState().setEnabled(true);
  });
});
