import { describe, expect, it } from 'vitest';
import { HANG_RELOAD_COOLDOWN_MS, hangAction } from './storageHang';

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
