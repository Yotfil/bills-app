import { describe, expect, it } from 'vitest';
import { cardPaymentCurrencies } from '../cardDebtPayment';
import { makeCard } from './fixtures';

// Etapa 2, PR 7 (D3): al abonar a una tarjeta, el dueño elige la deuda en pesos o la de una divisa.

describe('cardPaymentCurrencies', () => {
  it('sin deuda en divisa, el abono solo puede ser en pesos', () => {
    expect(cardPaymentCurrencies(makeCard())).toEqual([]);
    expect(cardPaymentCurrencies(makeCard({ foreignDebts: { USD: 0 } }))).toEqual([]);
    expect(cardPaymentCurrencies(null)).toEqual([]);
  });

  it('una deuda pagada completa (cero con ruido de flotantes) ya no se ofrece', () => {
    const card = makeCard({ foreignDebts: { USD: 19.99 + 5.99 + 3.03 - 29.01 } });
    expect(cardPaymentCurrencies(card)).toEqual([]);
  });

  it('ofrece las divisas con deuda, en orden', () => {
    expect(cardPaymentCurrencies(makeCard({ foreignDebts: { USD: 120.5, EUR: 30 } }))).toEqual([
      'EUR',
      'USD',
    ]);
  });

  it('al editar un abono en divisa, ofrece su moneda aunque esa deuda ya esté en cero', () => {
    expect(cardPaymentCurrencies(makeCard({ foreignDebts: { USD: 0 } }), 'USD')).toEqual(['USD']);
    expect(cardPaymentCurrencies(makeCard({ foreignDebts: { USD: 10 } }), 'USD')).toEqual(['USD']);
  });
});
