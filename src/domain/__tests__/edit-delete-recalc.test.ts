import { describe, it, expect } from 'vitest';
import {
  editTransactionDelta,
  recomputeBalances,
  revertTransaction,
  transactionDelta,
} from '../ledger';
import { foreignCardDelta } from '../foreignCardLedger';
import { accountRef, cardRef, loanRef, makeTxn } from './fixtures';

// CLAUDE.md §12.1 — Editar/eliminar movimientos y recálculo total. Principio §2/§9.3: la
// fuente de verdad son los movimientos; las cachés se derivan.

describe('Editar una transacción', () => {
  it('cambiar el monto ajusta el saldo por la diferencia', () => {
    const oldTxn = makeTxn({ type: 'expense', amount: 50_000, source: accountRef('acc-1') });
    const newTxn = makeTxn({ type: 'expense', amount: 80_000, source: accountRef('acc-1') });
    const delta = editTransactionDelta(oldTxn, newTxn);
    // Antes restaba 50k; ahora resta 80k → efecto neto adicional: −30k.
    expect(delta.accounts['acc-1']).toBe(-30_000);
  });

  it('cambiar la cuenta origen mueve el efecto de una cuenta a otra', () => {
    const oldTxn = makeTxn({ type: 'expense', amount: 40_000, source: accountRef('acc-1') });
    const newTxn = makeTxn({ type: 'expense', amount: 40_000, source: accountRef('acc-2') });
    const delta = editTransactionDelta(oldTxn, newTxn);
    expect(delta.accounts['acc-1']).toBe(40_000); // se devuelve a acc-1
    expect(delta.accounts['acc-2']).toBe(-40_000); // se cobra a acc-2
  });
});

describe('Editar o eliminar un abono a crédito con intereses y seguro (D1)', () => {
  const payment = makeTxn({
    type: 'debt_payment',
    amount: 1_400_000,
    source: accountRef('acc-1'),
    destination: loanRef('loan-1'),
    categoryId: null,
    financeCost: 230_000,
  });

  it('eliminarlo devuelve la cuota a la cuenta y el capital al crédito', () => {
    const delta = revertTransaction(payment);
    expect(delta.accounts['acc-1']).toBe(1_400_000);
    expect(delta.loans['loan-1']).toBe(1_170_000);
  });

  it('cambiar solo los intereses mueve el crédito por la diferencia, no la cuenta', () => {
    const delta = editTransactionDelta(payment, { ...payment, financeCost: 200_000 });
    expect(delta.accounts['acc-1'] ?? 0).toBe(0);
    // Antes bajaba 1.170.000; ahora 1.200.000 → 30.000 más.
    expect(delta.loans['loan-1']).toBe(-30_000);
  });

  it('quitarle los intereses (null) lo vuelve todo capital', () => {
    const delta = editTransactionDelta(payment, { ...payment, financeCost: null });
    expect(delta.loans['loan-1']).toBe(-230_000);
  });
});

describe('Eliminar una transacción', () => {
  it('revierte por completo su efecto', () => {
    const txn = makeTxn({ type: 'expense', amount: 50_000, source: accountRef('acc-1') });
    expect(revertTransaction(txn).accounts['acc-1']).toBe(50_000); // contrario al −50k original
  });

  it('eliminar un expense con tarjeta baja de nuevo la deuda', () => {
    const txn = makeTxn({ type: 'expense', amount: 50_000, source: cardRef('card-1') });
    expect(transactionDelta(txn).cards['card-1']).toBe(50_000);
    expect(revertTransaction(txn).cards['card-1']).toBe(-50_000);
  });
});

// Etapa 2, PR 7 (D3): un abono a tarjeta va a la deuda en pesos o a la de una divisa. La cuenta baja
// igual en los dos casos (los pesos que salieron); lo que cambia es cuál deuda se mueve. La deuda en
// divisa la lleva foreignCardDelta.
describe('Editar o eliminar un abono a la deuda en dólares de una tarjeta', () => {
  const pesoPayment = makeTxn({
    type: 'debt_payment',
    amount: 480_000,
    source: accountRef('acc-1'),
    destination: cardRef('card-1'),
    categoryId: null,
  });
  const usdPayment = makeTxn({
    ...pesoPayment,
    destinationForeignCurrency: 'USD',
    destinationForeignAmount: 120.5,
  });
  // Lo que se aplica a los pools en divisa al editar: se quita lo viejo y se pone lo nuevo.
  const editForeignDeltas = (oldTxn: typeof pesoPayment, newTxn: typeof pesoPayment) => [
    ...foreignCardDelta(oldTxn).map((d) => ({ ...d, amount: -d.amount })),
    ...foreignCardDelta(newTxn),
  ];

  it('pasarlo de dólares a pesos baja la deuda en pesos y devuelve los dólares', () => {
    const delta = editTransactionDelta(usdPayment, pesoPayment);
    expect(delta.accounts['acc-1'] ?? 0).toBe(0); // salieron los mismos pesos
    expect(delta.cards['card-1']).toBe(-480_000);
    expect(editForeignDeltas(usdPayment, pesoPayment)).toEqual([
      { cardId: 'card-1', currency: 'USD', amount: 120.5 },
    ]);
  });

  it('pasarlo de pesos a dólares devuelve la deuda en pesos y baja la de dólares', () => {
    const delta = editTransactionDelta(pesoPayment, usdPayment);
    expect(delta.accounts['acc-1'] ?? 0).toBe(0);
    expect(delta.cards['card-1']).toBe(480_000);
    expect(editForeignDeltas(pesoPayment, usdPayment)).toEqual([
      { cardId: 'card-1', currency: 'USD', amount: -120.5 },
    ]);
  });

  it('eliminarlo devuelve los pesos a la cuenta y no toca la deuda en pesos', () => {
    const delta = revertTransaction(usdPayment);
    expect(delta.accounts['acc-1']).toBe(480_000);
    expect(delta.cards['card-1']).toBeUndefined();
  });
});

describe('Recálculo total (§9.3)', () => {
  it('reconstruye las cachés desde las semillas + movimientos', () => {
    const seeds = { accounts: { 'acc-1': 1_000_000 }, cards: { 'card-1': 0 }, loans: {} };
    const txns = [
      makeTxn({ type: 'expense', amount: 50_000, source: accountRef('acc-1') }),
      makeTxn({
        type: 'income',
        amount: 200_000,
        source: null,
        destination: accountRef('acc-1'),
        categoryId: null,
      }),
      makeTxn({ type: 'expense', amount: 30_000, source: cardRef('card-1') }),
    ];
    const result = recomputeBalances(seeds, txns);
    expect(result.accounts['acc-1']).toBe(1_150_000); // 1.000.000 − 50.000 + 200.000
    expect(result.cards['card-1']).toBe(30_000);
  });

  it('reconstruye el saldo de un crédito desde su semilla + abonos', () => {
    const seeds = { accounts: { 'acc-1': 5_000_000 }, cards: {}, loans: { 'loan-1': 10_000_000 } };
    const txns = [
      // Dos abonos al crédito: bajan saldo del crédito y de la cuenta origen.
      makeTxn({
        type: 'debt_payment',
        amount: 2_700_000,
        source: accountRef('acc-1'),
        destination: loanRef('loan-1'),
        categoryId: null,
      }),
      makeTxn({
        type: 'debt_payment',
        amount: 2_700_000,
        source: accountRef('acc-1'),
        destination: loanRef('loan-1'),
        categoryId: null,
      }),
    ];
    const result = recomputeBalances(seeds, txns);
    expect(result.loans['loan-1']).toBe(4_600_000); // 10.000.000 − 2× 2.700.000
    expect(result.accounts['acc-1']).toBe(-400_000); // 5.000.000 − 2× 2.700.000
  });

  it('recupera la semilla de un doc viejo: semilla = caché actual − Σ(deltas)', () => {
    // El recálculo respalda tarjetas/créditos sin semilla persistida derivándola de la caché
    // actual (asumida correcta). Esta es esa fórmula, aislada para fijar el invariante.
    const txns = [
      makeTxn({ type: 'expense', amount: 30_000, source: cardRef('card-1') }),
      makeTxn({ type: 'expense', amount: 20_000, source: cardRef('card-1') }),
    ];
    const deltaOnly = recomputeBalances({ accounts: {}, cards: {}, loans: {} }, txns);
    const cachedDebt = 80_000; // estado actual de la caché (semilla 30.000 + 50.000 de gastos)
    const recoveredSeed = cachedDebt - (deltaOnly.cards['card-1'] ?? 0);
    expect(recoveredSeed).toBe(30_000);
    // Y reconstruir con esa semilla reproduce exactamente la caché actual (no inventa correcciones).
    expect(recomputeBalances({ accounts: {}, cards: { 'card-1': recoveredSeed }, loans: {} }, txns).cards['card-1']).toBe(cachedDebt);
  });

  it('coincide con aplicar los deltas uno a uno (consistencia)', () => {
    const seeds = { accounts: { 'acc-1': 500_000 }, cards: {}, loans: {} };
    const txns = [
      makeTxn({ type: 'expense', amount: 10_000, source: accountRef('acc-1') }),
      makeTxn({ type: 'expense', amount: 25_000, source: accountRef('acc-1') }),
    ];
    const manual = txns.reduce(
      (bal, t) => bal + (transactionDelta(t).accounts['acc-1'] ?? 0),
      500_000,
    );
    expect(recomputeBalances(seeds, txns).accounts['acc-1']).toBe(manual);
  });
});
