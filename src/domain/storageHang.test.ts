import { describe, expect, it } from 'vitest';
import { HANG_RELOAD_COOLDOWN_MS, hangAction, isStorageBroken } from './storageHang';

describe('hangAction', () => {
  const now = 1_000_000;

  it('recarga si nunca se ha recargado por un cuelgue', () => {
    expect(hangAction(null, now)).toBe('reload');
  });

  it('avisa en vez de recargar si ya se recargó hace poco (evita el bucle)', () => {
    expect(hangAction(now - 1, now)).toBe('notice');
    expect(hangAction(now - HANG_RELOAD_COOLDOWN_MS + 1, now)).toBe('notice');
  });

  it('vuelve a recargar cuando ya pasó el tiempo de espera', () => {
    expect(hangAction(now - HANG_RELOAD_COOLDOWN_MS, now)).toBe('reload');
  });

  it('una marca en el futuro (reloj cambiado) no bloquea la recarga', () => {
    expect(hangAction(now + 5_000, now)).toBe('reload');
  });
});

describe('isStorageBroken', () => {
  it('no responder a tiempo siempre es estar roto', () => {
    expect(isStorageBroken('hung', false)).toBe(true);
    expect(isStorageBroken('hung', true)).toBe(true);
  });

  it('un error después de haber funcionado es estar roto (WebKit contesta con error)', () => {
    expect(isStorageBroken('unavailable', true)).toBe(true);
  });

  it('un error sin haber funcionado nunca no lo es (modo privado: recargar no lo arregla)', () => {
    expect(isStorageBroken('unavailable', false)).toBe(false);
  });

  it('si responde, está sano', () => {
    expect(isStorageBroken('ok', true)).toBe(false);
    expect(isStorageBroken('ok', false)).toBe(false);
  });
});
