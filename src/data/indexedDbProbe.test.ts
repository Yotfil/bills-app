import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory as FakeIDBFactory } from 'fake-indexeddb';
import { checkIndexedDb } from './indexedDbProbe';

// Sonda de IndexedDB: el cuelgue del iPhone no da error, solo deja de responder.

/** Un IndexedDB que nunca responde: `open` devuelve una petición a la que no le llega ningún evento. */
function hungFactory(): IDBFactory {
  return {
    open: vi.fn(() => ({})),
    databases: vi.fn(() => new Promise(() => {})),
  } as unknown as IDBFactory;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('checkIndexedDb', () => {
  it("responde 'ok' cuando IndexedDB funciona", async () => {
    expect(await checkIndexedDb({ factory: new FakeIDBFactory() })).toBe('ok');
  });

  it("responde 'hung' si ningún intento contesta a tiempo", async () => {
    vi.useFakeTimers();
    const factory = hungFactory();
    const result = checkIndexedDb({ factory, timeoutMs: 1000, attempts: 2 });
    await vi.advanceTimersByTimeAsync(2000);
    expect(await result).toBe('hung');
    expect(factory.open).toHaveBeenCalledTimes(2);
  });

  it('no lo da por colgado antes de agotar todos los intentos', async () => {
    vi.useFakeTimers();
    let settled = false;
    const result = checkIndexedDb({ factory: hungFactory(), timeoutMs: 1000, attempts: 2 }).then(
      (health) => {
        settled = true;
        return health;
      },
    );
    await vi.advanceTimersByTimeAsync(1500);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(await result).toBe('hung');
  });

  it("responde 'ok' si el segundo intento sí contesta (dispositivo lento, no colgado)", async () => {
    vi.useFakeTimers();
    const real = new FakeIDBFactory();
    const hung = hungFactory();
    let calls = 0;
    const factory = {
      open: (name: string, version?: number) => {
        calls += 1;
        return calls === 1 ? hung.open(name, version) : real.open(name, version);
      },
      databases: () => real.databases(),
    } as unknown as IDBFactory;
    const result = checkIndexedDb({ factory, timeoutMs: 1000, attempts: 2 });
    await vi.advanceTimersByTimeAsync(1500);
    expect(await result).toBe('ok');
  });

  it("solo la lista de bases colgada también cuenta como 'hung' (lo visto en el iPhone)", async () => {
    vi.useFakeTimers();
    const real = new FakeIDBFactory();
    const factory = {
      open: (name: string, version?: number) => real.open(name, version),
      databases: () => new Promise(() => {}),
    } as unknown as IDBFactory;
    const result = checkIndexedDb({ factory, timeoutMs: 1000, attempts: 1 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBe('hung');
  });

  it("un error al abrir es 'unavailable', no un cuelgue", async () => {
    const factory = {
      open: () => {
        throw new Error('SecurityError');
      },
    } as unknown as IDBFactory;
    expect(await checkIndexedDb({ factory })).toBe('unavailable');
  });

  it("sin IndexedDB en el navegador es 'unavailable'", async () => {
    vi.stubGlobal('indexedDB', undefined);
    try {
      expect(await checkIndexedDb()).toBe('unavailable');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
