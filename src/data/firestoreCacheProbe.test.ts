import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkFirestoreCache } from './firestoreCacheProbe';

// Sonda de la caché de Firestore: mide lo mismo que le falla a la app en el iPhone (leer lo guardado).
vi.mock('./firebase', () => ({ db: null }));

afterEach(() => {
  vi.useRealTimers();
});

describe('checkFirestoreCache', () => {
  it("responde 'ok' cuando la lectura de la caché contesta", async () => {
    expect(await checkFirestoreCache('u1', { read: async () => ({}) })).toBe('ok');
  });

  it("responde 'hung' si ningún intento contesta a tiempo", async () => {
    vi.useFakeTimers();
    const read = vi.fn(() => new Promise(() => {}));
    const result = checkFirestoreCache('u1', { read, timeoutMs: 1000, attempts: 2 });
    await vi.advanceTimersByTimeAsync(2000);
    expect(await result).toBe('hung');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("responde 'ok' si el segundo intento sí contesta", async () => {
    vi.useFakeTimers();
    const read = vi
      .fn<() => Promise<unknown>>()
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValue({});
    const result = checkFirestoreCache('u1', { read, timeoutMs: 1000, attempts: 2 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBe('ok');
  });

  it("un error de la lectura es 'unavailable' (p.ej. el documento aún no está en caché)", async () => {
    const read = () => Promise.reject(new Error('Failed to get document from cache.'));
    expect(await checkFirestoreCache('u1', { read })).toBe('unavailable');
  });

  it("una lectura que lanza al llamarla también es 'unavailable'", async () => {
    const read = () => {
      throw new Error('boom');
    };
    expect(await checkFirestoreCache('u1', { read })).toBe('unavailable');
  });

  it("sin Firestore configurado es 'unavailable'", async () => {
    expect(await checkFirestoreCache('u1')).toBe('unavailable');
  });
});
