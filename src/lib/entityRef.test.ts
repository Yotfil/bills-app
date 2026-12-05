import { describe, expect, it } from 'vitest';
import { buildEntityNameLookup, refToValue, valueToRef } from './entityRef';

describe('refToValue / valueToRef', () => {
  it('ida y vuelta de un EntityRef', () => {
    expect(valueToRef(refToValue({ kind: 'card', id: 'c1' }))).toEqual({ kind: 'card', id: 'c1' });
    expect(refToValue(null)).toBe('');
    expect(valueToRef('')).toBeNull();
  });
});

describe('buildEntityNameLookup', () => {
  const nameOf = buildEntityNameLookup({
    accounts: [{ id: 'x', name: 'Ahorros' }],
    cards: [{ id: 'x', name: 'TC Davivienda' }],
    loans: [{ id: 'l1', name: 'Carro' }],
  });

  it('resuelve cuentas, tarjetas y créditos aunque compartan id', () => {
    expect(nameOf({ kind: 'account', id: 'x' })).toBe('Ahorros');
    expect(nameOf({ kind: 'card', id: 'x' })).toBe('TC Davivienda');
    expect(nameOf({ kind: 'loan', id: 'l1' })).toBe('Carro');
  });

  it('sin medio o con uno que ya no existe muestra un guion', () => {
    expect(nameOf(null)).toBe('—');
    expect(nameOf({ kind: 'account', id: 'borrada' })).toBe('—');
  });
});
