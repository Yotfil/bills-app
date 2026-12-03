import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  configureUsage,
  flushUsage,
  resetUsageTrackerForTests,
  setUsageScreen,
  track,
} from './usageTracker';
import { appendUsageEvents } from './usageRepository';

// El rastreador no debe tocar Firestore en tests: se mockea el repositorio.
vi.mock('./usageRepository', () => ({
  appendUsageEvents: vi.fn(() => Promise.resolve()),
}));

const append = vi.mocked(appendUsageEvents);
const session = { uid: 'u1', enabled: true, deviceId: 'dev1' };
const sentEvents = () => append.mock.calls.flatMap((call) => call[2]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 4, 10, 12, 0, 0));
  append.mockClear();
  resetUsageTrackerForTests();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('usageTracker', () => {
  it('no registra nada si está desactivado', () => {
    configureUsage({ ...session, enabled: false });
    track('tap');
    flushUsage();
    expect(append).not.toHaveBeenCalled();
  });

  it('adjunta la pantalla actual y sube al día y dispositivo correctos', () => {
    configureUsage(session);
    setUsageScreen('/registro');
    track('tap', { id: 'filtros' });
    flushUsage();

    expect(append).toHaveBeenCalledTimes(1);
    const [uid, day, events] = append.mock.calls[0]!;
    expect(uid).toBe('u1');
    expect(day).toMatchObject({ day: '2026-05-10', deviceId: 'dev1' });
    expect(events).toEqual([
      { at: expect.any(Number), name: 'tap', screen: '/registro', props: { id: 'filtros' } },
    ]);
  });

  it('da a cada evento un instante único aunque ocurran en el mismo milisegundo', () => {
    configureUsage(session);
    track('a');
    track('a');
    track('a');
    flushUsage();
    const times = sentEvents().map((e) => e.at);
    expect(new Set(times).size).toBe(3);
  });

  it('sube solo al acumular 20 eventos', () => {
    configureUsage(session);
    for (let i = 0; i < 19; i++) track('tap');
    expect(append).not.toHaveBeenCalled();
    track('tap');
    expect(sentEvents()).toHaveLength(20);
  });

  it('sube lo pendiente a los 30 segundos del primer evento', () => {
    configureUsage(session);
    track('tap');
    vi.advanceTimersByTime(29_000);
    expect(append).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(sentEvents()).toHaveLength(1);
  });

  it('sin sesión los eventos esperan y se suben al iniciarla', () => {
    configureUsage({ ...session, uid: null });
    track('session_start');
    flushUsage();
    expect(append).not.toHaveBeenCalled();

    configureUsage(session);
    expect(sentEvents().map((e) => e.name)).toEqual(['session_start']);
  });

  it('desactivar descarta la cola pendiente', () => {
    configureUsage(session);
    track('tap');
    configureUsage({ ...session, enabled: false });
    configureUsage(session);
    flushUsage();
    expect(append).not.toHaveBeenCalled();
  });

  it('separa en documentos distintos los eventos de días distintos', () => {
    configureUsage(session);
    track('antes');
    vi.setSystemTime(new Date(2026, 4, 11, 0, 5, 0));
    track('despues');
    flushUsage();
    expect(append.mock.calls.map((call) => call[1].day).sort()).toEqual([
      '2026-05-10',
      '2026-05-11',
    ]);
  });

  it('un fallo al guardar no lanza, conserva los eventos y reintenta tras la espera', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    append.mockRejectedValueOnce(new Error('permission-denied'));
    configureUsage(session);
    track('tap');
    expect(() => flushUsage()).not.toThrow();
    await vi.advanceTimersByTimeAsync(0);
    expect(warn).toHaveBeenCalledTimes(1);

    // Dentro de la espera no reintenta (no escribe en cada evento mientras falla).
    append.mockClear();
    flushUsage();
    expect(append).not.toHaveBeenCalled();

    vi.advanceTimersByTime(5 * 60_000);
    flushUsage();
    expect(sentEvents().map((e) => e.name)).toEqual(['tap']);
    warn.mockRestore();
  });

  it('si entra otro usuario, descarta la cola pendiente del anterior', () => {
    configureUsage(session);
    track('tap');
    configureUsage({ ...session, uid: null }); // cierre de sesión
    configureUsage({ ...session, uid: 'u2' });
    flushUsage();
    expect(append).not.toHaveBeenCalled();
  });
});
