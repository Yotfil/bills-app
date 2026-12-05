import { describe, expect, it } from 'vitest';
import { DEFAULT_ANTOJO_MAX, suggestAntojo } from '../antojo';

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
