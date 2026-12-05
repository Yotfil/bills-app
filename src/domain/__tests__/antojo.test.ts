import { describe, expect, it } from 'vitest';
import { DEFAULT_ANTOJO_MAX, isValidAntojoCap, resolveAntojoCap, suggestAntojo } from '../antojo';

// CLAUDE.md §16.1 — "Antojo" (etiqueta `hormiga`): se sugiere sola por debajo de un tope POR COMPRA
// y se aprende por concepto.
describe('suggestAntojo', () => {
  it('el tope por defecto es $15.000', () => {
    expect(DEFAULT_ANTOJO_MAX).toBe(15_000);
  });

  it('sin memoria del concepto: sugiere antojo si el monto no pasa del tope', () => {
    expect(suggestAntojo({ amount: 4_500, cap: 15_000, remembered: null })).toBe(true);
    expect(suggestAntojo({ amount: 15_000, cap: 15_000, remembered: null })).toBe(true);
    expect(suggestAntojo({ amount: 15_001, cap: 15_000, remembered: null })).toBe(false);
  });

  it('sin monto todavía no sugiere nada', () => {
    expect(suggestAntojo({ amount: 0, cap: 15_000, remembered: null })).toBe(false);
  });

  it('lo aprendido del concepto manda sobre el monto', () => {
    expect(suggestAntojo({ amount: 80_000, cap: 15_000, remembered: true })).toBe(true);
    expect(suggestAntojo({ amount: 3_000, cap: 15_000, remembered: false })).toBe(false);
  });

  it('con tope en cero no sugiere por monto', () => {
    expect(suggestAntojo({ amount: 1_000, cap: 0, remembered: null })).toBe(false);
  });
});

// El tope por compra lo ajusta el dueño en Ajustes y se guarda en sus ajustes (UserSettings). Si no lo
// ha cambiado, o lo guardado no sirve como tope, vale el de por defecto.
describe('isValidAntojoCap', () => {
  it('acepta pesos enteros mayores que cero', () => {
    expect(isValidAntojoCap(1)).toBe(true);
    expect(isValidAntojoCap(20_000)).toBe(true);
  });

  it('rechaza cero, negativos, decimales y lo que no es número', () => {
    expect(isValidAntojoCap(0)).toBe(false);
    expect(isValidAntojoCap(-5_000)).toBe(false);
    expect(isValidAntojoCap(12_500.5)).toBe(false);
    expect(isValidAntojoCap(Number.NaN)).toBe(false);
    expect(isValidAntojoCap(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidAntojoCap(undefined)).toBe(false);
    expect(isValidAntojoCap(null)).toBe(false);
  });
});

describe('resolveAntojoCap', () => {
  it('sin tope guardado usa el de por defecto', () => {
    expect(resolveAntojoCap(undefined)).toBe(DEFAULT_ANTOJO_MAX);
    expect(resolveAntojoCap(null)).toBe(DEFAULT_ANTOJO_MAX);
  });

  it('usa el tope guardado por el dueño', () => {
    expect(resolveAntojoCap(20_000)).toBe(20_000);
    expect(resolveAntojoCap(8_000)).toBe(8_000);
  });

  it('un tope guardado inválido cae al de por defecto', () => {
    expect(resolveAntojoCap(0)).toBe(DEFAULT_ANTOJO_MAX);
    expect(resolveAntojoCap(-1)).toBe(DEFAULT_ANTOJO_MAX);
    expect(resolveAntojoCap(9_999.9)).toBe(DEFAULT_ANTOJO_MAX);
    expect(resolveAntojoCap(Number.NaN)).toBe(DEFAULT_ANTOJO_MAX);
  });
});
