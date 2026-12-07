import { describe, it, expect } from 'vitest';
import {
  foreignCardDelta,
  isForeignCardPayment,
  recomputeForeignCardDebts,
} from '../foreignCardLedger';
import { transactionDelta } from '../ledger';
import { makeTxn } from './fixtures';

// Tarjeta multimoneda (2026-07-07): un gasto/ajuste en divisa con tarjeta mueve el pool de SU moneda
// (foreignDebts[moneda]), no la deuda COP. El signo lo deriva el tipo; el delta lleva la moneda.

const card = (id: string) => ({ kind: 'card' as const, id });
const account = (id: string) => ({ kind: 'account' as const, id });

describe('foreignCardDelta', () => {
  it('gasto con tarjeta en divisa: sube la deuda de esa moneda', () => {
    expect(
      foreignCardDelta({
        type: 'expense',
        source: card('tc'),
        destination: null,
        foreignCurrency: 'USD',
        foreignAmount: 52.1,
        adjustmentDirection: null,
      }),
    ).toEqual([{ cardId: 'tc', currency: 'USD', amount: 52.1 }]);
  });

  it('ajuste en divisa: aplica ± según la dirección (reconciliar esa moneda)', () => {
    const base = {
      type: 'adjustment' as const,
      source: card('tc'),
      destination: null,
      foreignCurrency: 'EUR',
      foreignAmount: 30,
    };
    expect(foreignCardDelta({ ...base, adjustmentDirection: 'increase' })).toEqual([
      { cardId: 'tc', currency: 'EUR', amount: 30 },
    ]);
    expect(foreignCardDelta({ ...base, adjustmentDirection: 'decrease' })).toEqual([
      { cardId: 'tc', currency: 'EUR', amount: -30 },
    ]);
  });

  it('gasto en divisa con cuenta (no tarjeta): []', () => {
    expect(
      foreignCardDelta({
        type: 'expense',
        source: account('a'),
        destination: null,
        foreignCurrency: 'USD',
        foreignAmount: 10,
        adjustmentDirection: null,
      }),
    ).toEqual([]);
  });

  it('sin foreignAmount o sin moneda: [] (gasto COP normal)', () => {
    expect(
      foreignCardDelta({
        type: 'expense',
        source: card('tc'),
        destination: null,
        foreignCurrency: null,
        foreignAmount: null,
        adjustmentDirection: null,
      }),
    ).toEqual([]);
    expect(
      foreignCardDelta({
        type: 'expense',
        source: card('tc'),
        destination: null,
        foreignCurrency: null,
        foreignAmount: 10,
        adjustmentDirection: null,
      }),
    ).toEqual([]);
  });

  it('otros tipos (income/transfer/debt_payment): []', () => {
    for (const type of ['income', 'transfer', 'debt_payment'] as const) {
      expect(
        foreignCardDelta({
          type,
          source: card('tc'),
          destination: null,
          foreignCurrency: 'USD',
          foreignAmount: 10,
          adjustmentDirection: null,
        }),
      ).toEqual([]);
    }
  });
});

// Etapa 2, PR 7 (D3) — Abono a la deuda en divisa de una tarjeta: va por el DESTINO (la tarjeta) con
// lo que entra en su moneda (destinationForeign*) y baja el pool de esa moneda.
describe('foreignCardDelta — abono a la deuda en divisa', () => {
  const usdPayment = {
    type: 'debt_payment' as const,
    source: account('cop'),
    destination: card('tc'),
    foreignCurrency: null,
    foreignAmount: null,
    adjustmentDirection: null,
    destinationForeignCurrency: 'USD',
    destinationForeignAmount: 120.5,
  };

  it('baja el pool de su moneda en la tarjeta destino', () => {
    expect(foreignCardDelta(usdPayment)).toEqual([
      { cardId: 'tc', currency: 'USD', amount: -120.5 },
    ]);
  });

  it('abono en pesos (sin monto en divisa del destino): []', () => {
    expect(
      foreignCardDelta({
        ...usdPayment,
        destinationForeignCurrency: null,
        destinationForeignAmount: null,
      }),
    ).toEqual([]);
  });

  it('sin su moneda: [] (inválido; la validación lo rechaza)', () => {
    expect(foreignCardDelta({ ...usdPayment, destinationForeignCurrency: null })).toEqual([]);
  });

  it('a un crédito: [] (los créditos son en pesos)', () => {
    expect(foreignCardDelta({ ...usdPayment, destination: { kind: 'loan', id: 'l' } })).toEqual([]);
  });

  it('el recálculo resta el abono del pool de su moneda', () => {
    const result = recomputeForeignCardDebts({ tc: { USD: 200, EUR: 30 } }, [
      {
        type: 'expense',
        source: card('tc'),
        destination: null,
        foreignCurrency: 'USD',
        foreignAmount: 20.25,
        adjustmentDirection: null,
      },
      usdPayment,
    ]);
    expect(result).toEqual({ tc: { USD: 99.75, EUR: 30 } });
  });
});

// El ledger en pesos (`cachedDebt`) y el de divisa (`foreignDebts`) deciden con la MISMA condición si
// un abono es a la deuda en divisa: si cada uno usara la suya, un abono podría bajar las dos deudas o
// ninguna.
describe('isForeignCardPayment — una sola condición para los dos ledgers', () => {
  const pesoPayment = makeTxn({
    type: 'debt_payment',
    amount: 480_000,
    source: account('cop'),
    destination: card('tc'),
    categoryId: null,
  });
  const usdPayment = makeTxn({
    ...pesoPayment,
    destinationForeignCurrency: 'USD',
    destinationForeignAmount: 120.5,
  });
  // Cuántas de las dos deudas de la tarjeta mueve el abono.
  const movedDebts = (txn: typeof pesoPayment) =>
    Number(transactionDelta(txn).cards.tc !== undefined) + foreignCardDelta(txn).length;

  it('lo es con monto, moneda y una tarjeta de destino', () => {
    expect(isForeignCardPayment(usdPayment)).toBe(true);
    expect(isForeignCardPayment(pesoPayment)).toBe(false);
    expect(isForeignCardPayment({ ...usdPayment, destination: { kind: 'loan', id: 'l' } })).toBe(
      false,
    );
    expect(isForeignCardPayment({ ...usdPayment, type: 'transfer' })).toBe(false);
  });

  it('un abono a tarjeta mueve exactamente una deuda: la de pesos o la de la divisa', () => {
    expect(movedDebts(pesoPayment)).toBe(1);
    expect(transactionDelta(pesoPayment).cards.tc).toBe(-480_000);
    expect(movedDebts(usdPayment)).toBe(1);
    expect(foreignCardDelta(usdPayment)).toEqual([
      { cardId: 'tc', currency: 'USD', amount: -120.5 },
    ]);
  });

  it('con datos a medias (monto sin moneda) sigue moviendo una sola: la de pesos', () => {
    const halfFilled = { ...usdPayment, destinationForeignCurrency: null };
    expect(movedDebts(halfFilled)).toBe(1);
    expect(transactionDelta(halfFilled).cards.tc).toBe(-480_000);
  });
});

// Etapa 2, PR 6 — Recalcular reconstruye también los pools en divisa de la tarjeta: semilla por moneda
// + Σ deltas de los gastos y ajustes en esa moneda.
describe('recomputeForeignCardDebts', () => {
  it('suma a la semilla de cada moneda los gastos y ajustes en esa moneda', () => {
    const result = recomputeForeignCardDebts({ tc: { USD: 10 } }, [
      {
        type: 'expense',
        source: card('tc'),
        destination: null,
        foreignCurrency: 'USD',
        foreignAmount: 52.1,
        adjustmentDirection: null,
      },
      {
        type: 'expense',
        source: card('tc'),
        destination: null,
        foreignCurrency: 'EUR',
        foreignAmount: 30,
        adjustmentDirection: null,
      },
      {
        type: 'adjustment',
        source: card('tc'),
        destination: null,
        foreignCurrency: 'USD',
        foreignAmount: 2.1,
        adjustmentDirection: 'decrease',
      },
    ]);
    expect(result).toEqual({ tc: { USD: 60, EUR: 30 } });
  });

  it('ignora lo que no sale de una tarjeta en divisa', () => {
    const result = recomputeForeignCardDebts({ tc: { USD: 5 } }, [
      {
        type: 'expense',
        source: card('tc'),
        destination: null,
        foreignCurrency: null,
        foreignAmount: null,
        adjustmentDirection: null,
      },
      {
        type: 'expense',
        source: account('acc-usd'),
        destination: null,
        foreignCurrency: 'USD',
        foreignAmount: 9,
        adjustmentDirection: null,
      },
    ]);
    expect(result).toEqual({ tc: { USD: 5 } });
  });

  it('redondea a centavos y no cambia las semillas que recibe', () => {
    const seeds = { tc: { USD: 0.1 } };
    const result = recomputeForeignCardDebts(seeds, [
      {
        type: 'expense',
        source: card('tc'),
        destination: null,
        foreignCurrency: 'USD',
        foreignAmount: 0.2,
        adjustmentDirection: null,
      },
    ]);
    expect(result).toEqual({ tc: { USD: 0.3 } });
    expect(seeds).toEqual({ tc: { USD: 0.1 } });
  });
});
