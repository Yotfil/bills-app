import { describe, expect, it } from 'vitest';
import { cuadradaLabel, cuadreDifference, isCuadreLoss } from './cuadreTexts';

describe('textos de Cuadrar', () => {
  it('"Cuadrada hoy / ayer / hace N días"; un crédito en masculino', () => {
    expect(cuadradaLabel(null, 'account')).toBe('Sin cuadrar todavía');
    expect(cuadradaLabel(0, 'card')).toBe('Cuadrada hoy');
    expect(cuadradaLabel(1, 'account')).toBe('Cuadrada ayer');
    expect(cuadradaLabel(6, 'account')).toBe('Cuadrada hace 6 días');
    expect(cuadradaLabel(9, 'loan')).toBe('Cuadrado hace 9 días');
  });

  it('una cuenta habla de faltar o sobrar; una deuda, de deber más o menos', () => {
    expect(cuadreDifference('account', 'decrease', '$1')).toBe('Faltan $1');
    expect(cuadreDifference('account', 'increase', '$1')).toBe('Sobran $1');
    expect(cuadreDifference('card', 'increase', '$1')).toBe('Debes $1 más');
    expect(cuadreDifference('loan', 'decrease', '$1')).toBe('Debes $1 menos');
  });

  it('es pérdida la plata que falta en una cuenta o la deuda que sube', () => {
    expect(isCuadreLoss('account', 'decrease')).toBe(true);
    expect(isCuadreLoss('account', 'increase')).toBe(false);
    expect(isCuadreLoss('card', 'increase')).toBe(true);
    expect(isCuadreLoss('loan', 'decrease')).toBe(false);
  });
});
