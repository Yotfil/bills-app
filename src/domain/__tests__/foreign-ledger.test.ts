import { describe, it, expect } from 'vitest';
import {
  buildForeignReconcileNote,
  foreignDelta,
  recomputeForeignAccounts,
  roundForeign,
} from '../foreignLedger';

// Decisión 2026-07-09 — ledger en divisa: cada movimiento en divisa mueve Account.foreignAmount
// (la fuente de verdad); el lado se deriva del tipo. Cuentas COP / movimientos sin divisa → [].

const acc = (id: string) => ({ kind: 'account' as const, id });

describe('foreignDelta', () => {
  it('income: suma el monto original a la cuenta destino (compat con foreignIncomeDelta)', () => {
    expect(
      foreignDelta({
        type: 'income',
        source: null,
        destination: acc('acc-1'),
        foreignAmount: 100.5,
        adjustmentDirection: null,
      }),
    ).toEqual([{ accountId: 'acc-1', amount: 100.5 }]);
  });

  it('expense: resta el monto de la cuenta origen', () => {
    expect(
      foreignDelta({
        type: 'expense',
        source: acc('acc-usd'),
        destination: null,
        foreignAmount: 52.1,
        adjustmentDirection: null,
      }),
    ).toEqual([{ accountId: 'acc-usd', amount: -52.1 }]);
  });

  it('expense con tarjeta como origen: sin delta (las tarjetas son COP)', () => {
    expect(
      foreignDelta({
        type: 'expense',
        source: { kind: 'card', id: 'card-1' },
        destination: null,
        foreignAmount: 10,
        adjustmentDirection: null,
      }),
    ).toEqual([]);
  });

  it('transfer misma moneda: resta al origen y suma al destino (neto cero)', () => {
    expect(
      foreignDelta({
        type: 'transfer',
        source: acc('usd-a'),
        destination: acc('usd-b'),
        foreignAmount: 200,
        adjustmentDirection: null,
      }),
    ).toEqual([
      { accountId: 'usd-a', amount: -200 },
      { accountId: 'usd-b', amount: 200 },
    ]);
  });

  it('transfer cross-moneda USD→COP: solo baja la divisa del origen (el destino es COP)', () => {
    expect(
      foreignDelta({
        type: 'transfer',
        source: acc('usd-a'),
        destination: acc('cop-b'),
        foreignAmount: 2000, // 2.000 USD salen del origen
        destinationAmount: 6_832_900, // marca cross-moneda; el destino recibe COP (sin divisa)
        destinationForeignAmount: null,
        adjustmentDirection: null,
      }),
    ).toEqual([{ accountId: 'usd-a', amount: -2000 }]);
  });

  it('transfer cross-moneda COP→USD: solo sube la divisa del destino (el origen es COP)', () => {
    expect(
      foreignDelta({
        type: 'transfer',
        source: acc('cop-a'),
        destination: acc('usd-b'),
        foreignAmount: null, // el origen es COP: no mueve divisa
        destinationAmount: 7_000_000,
        destinationForeignAmount: 1750, // 1.750 USD entran al destino
        adjustmentDirection: null,
      }),
    ).toEqual([{ accountId: 'usd-b', amount: 1750 }]);
  });

  it('adjustment: aplica ± a la cuenta origen según la dirección (reconciliación en divisa)', () => {
    const base = {
      type: 'adjustment' as const,
      source: acc('acc-usd'),
      destination: null,
      foreignAmount: 3267,
    };
    expect(foreignDelta({ ...base, adjustmentDirection: 'decrease' })).toEqual([
      { accountId: 'acc-usd', amount: -3267 },
    ]);
    expect(foreignDelta({ ...base, adjustmentDirection: 'increase' })).toEqual([
      { accountId: 'acc-usd', amount: 3267 },
    ]);
  });

  it('debt_payment: nunca aplica delta (las deudas son COP)', () => {
    expect(
      foreignDelta({
        type: 'debt_payment',
        source: acc('acc-usd'),
        destination: { kind: 'card', id: 'card-1' },
        foreignAmount: 100,
        adjustmentDirection: null,
      }),
    ).toEqual([]);
  });

  it('abono a la deuda en dólares de una tarjeta (D3): no mueve ninguna cuenta en divisa', () => {
    // La divisa va en la pata de destino, que es la tarjeta: la cuenta origen es en pesos.
    expect(
      foreignDelta({
        type: 'debt_payment',
        source: acc('acc-cop'),
        destination: { kind: 'card', id: 'card-1' },
        foreignAmount: null,
        adjustmentDirection: null,
        destinationForeignAmount: 120.5,
      }),
    ).toEqual([]);
  });

  it('sin foreignAmount: [] (movimientos COP intactos)', () => {
    expect(
      foreignDelta({
        type: 'income',
        source: null,
        destination: acc('acc-1'),
        foreignAmount: null,
        adjustmentDirection: null,
      }),
    ).toEqual([]);
    expect(
      foreignDelta({
        type: 'income',
        source: null,
        destination: acc('acc-1'),
        foreignAmount: undefined,
        adjustmentDirection: null,
      }),
    ).toEqual([]);
  });

  it('income sin cuenta destino: []', () => {
    expect(
      foreignDelta({
        type: 'income',
        source: null,
        destination: null,
        foreignAmount: 100,
        adjustmentDirection: null,
      }),
    ).toEqual([]);
  });
});

describe('buildForeignReconcileNote', () => {
  it('incluye moneda y tasa formateada', () => {
    expect(buildForeignReconcileNote('USD', 4000)).toBe('Reconciliación en USD (tasa 4.000)');
  });
});

// Etapa 2, PR 6 — Recalcular también reconstruye el monto en divisa: semilla + Σ deltas en divisa,
// igual que `recomputeBalances` hace con los pesos (§9.3).
describe('recomputeForeignAccounts', () => {
  it('suma a la semilla los movimientos en divisa de cada cuenta', () => {
    const result = recomputeForeignAccounts({ 'acc-usd': 100 }, [
      {
        type: 'income',
        source: null,
        destination: acc('acc-usd'),
        foreignAmount: 50.25,
        adjustmentDirection: null,
      },
      {
        type: 'expense',
        source: acc('acc-usd'),
        destination: null,
        foreignAmount: 20,
        adjustmentDirection: null,
      },
      {
        type: 'adjustment',
        source: acc('acc-usd'),
        destination: null,
        foreignAmount: 0.25,
        adjustmentDirection: 'decrease',
      },
    ]);
    expect(result['acc-usd']).toBe(130);
  });

  it('ignora los movimientos en pesos', () => {
    const result = recomputeForeignAccounts({ 'acc-usd': 10 }, [
      {
        type: 'expense',
        source: acc('acc-usd'),
        destination: null,
        foreignAmount: null,
        adjustmentDirection: null,
      },
    ]);
    expect(result['acc-usd']).toBe(10);
  });

  it('en una transferencia entre monedas cada lado usa su propio monto', () => {
    const result = recomputeForeignAccounts({}, [
      {
        type: 'transfer',
        source: acc('acc-usd'),
        destination: acc('acc-eur'),
        foreignAmount: 100,
        adjustmentDirection: null,
        destinationAmount: 400_000,
        destinationForeignAmount: 92.5,
      },
    ]);
    expect(result).toEqual({ 'acc-usd': -100, 'acc-eur': 92.5 });
  });

  it('redondea a centavos para no arrastrar ruido de punto flotante', () => {
    const result = recomputeForeignAccounts({ 'acc-usd': 0.1 }, [
      {
        type: 'income',
        source: null,
        destination: acc('acc-usd'),
        foreignAmount: 0.2,
        adjustmentDirection: null,
      },
    ]);
    expect(result['acc-usd']).toBe(0.3); // 0.1 + 0.2 = 0.30000000000000004 sin redondear
  });

  it('no cambia las semillas que recibe', () => {
    const seeds = { 'acc-usd': 5 };
    recomputeForeignAccounts(seeds, [
      {
        type: 'income',
        source: null,
        destination: acc('acc-usd'),
        foreignAmount: 1,
        adjustmentDirection: null,
      },
    ]);
    expect(seeds).toEqual({ 'acc-usd': 5 });
  });
});

describe('roundForeign', () => {
  it('deja dos decimales', () => {
    expect(roundForeign(10.006)).toBe(10.01);
    expect(roundForeign(0.1 + 0.2)).toBe(0.3);
    expect(roundForeign(-3.333)).toBe(-3.33);
  });
});
