import { describe, it, expect } from 'vitest';
import {
  buildTransactionFromFixed,
  canTransition,
  splitForCleanup,
  stillPaysFixed,
} from '../fixed';
import { computeDisponible } from '../disponible';
import { transactionDelta } from '../ledger';
import { accountRef, cardRef, loanRef, makeAccount, makeFixed, STUB_TS } from './fixtures';

// CLAUDE.md §12.1 — Obligaciones fijas: pendiente y pagado (§5.2) y conexión fijo→registro (§5.3).

describe('Obligaciones fijas: transiciones de estado', () => {
  // Sin "Destinado" (Etapa 3, PR 2): un fijo está pendiente o pagado, y lo no pagado del mes ya está
  // descontado del disponible real (D16).
  describe('pending → paid', () => {
    it('un fijo sin pagar ya está descontado; pagarlo baja el saldo y el disponible real no cambia', () => {
      const month = '2026-06';
      const fixed = makeFixed({
        month,
        budgetedAmount: 230_000,
        paymentMethod: accountRef('acc-1'),
      });
      const accounts = [makeAccount({ id: 'acc-1', cachedBalance: 1_000_000 })];

      // Sin pagar: saldo 1.000.000, comprometido 230.000 → disponible real 770.000.
      const before = computeDisponible({ accounts, monthFixeds: [fixed], month });
      expect(before.total).toBe(770_000);

      // Al pagar se crea la transacción; el saldo baja y el fijo deja de estar comprometido.
      const txn = buildTransactionFromFixed(fixed, {
        amount: 230_000,
        date: STUB_TS,
        paymentMethod: accountRef('acc-1'),
      });
      const delta = transactionDelta(txn);
      const paidAccounts = [
        makeAccount({ id: 'acc-1', cachedBalance: 1_000_000 + delta.accounts['acc-1']! }),
      ];
      const paidFixed = { ...fixed, status: 'paid' as const, paidAmount: 230_000 };
      const after = computeDisponible({
        accounts: paidAccounts,
        monthFixeds: [paidFixed],
        month,
      });

      expect(paidAccounts[0]!.cachedBalance).toBe(770_000);
      expect(after.committed).toBe(0);
      expect(after.total).toBe(770_000);
    });
  });

  describe('máquina de estados (§5.2)', () => {
    it('permite pending→paid', () => {
      expect(canTransition('pending', 'paid')).toBe(true);
    });

    it('no permite partir de paid', () => {
      expect(canTransition('paid', 'pending')).toBe(false);
    });
  });

  describe('conexión fijo→registro (§5.3)', () => {
    it('prellena el monto con budgetedAmount pero respeta el real editado', () => {
      const fixed = makeFixed({ budgetedAmount: 230_000 });
      const real = buildTransactionFromFixed(fixed, {
        amount: 215_000,
        date: STUB_TS,
        paymentMethod: accountRef('acc-1'),
      });
      expect(real.amount).toBe(215_000); // se guarda el real, no el presupuestado
    });

    it('un fijo expense genera una transacción de tipo expense con su categoría', () => {
      const fixed = makeFixed({ payKind: 'expense', categoryId: 'cat-servicios' });
      const txn = buildTransactionFromFixed(fixed, {
        amount: 230_000,
        date: STUB_TS,
        paymentMethod: accountRef('acc-1'),
      });
      expect(txn.type).toBe('expense');
      expect(txn.categoryId).toBe('cat-servicios');
      expect(txn.fixedMonthlyId).toBe(fixed.id);
    });

    it('un fijo de abono (debt_payment) genera debt_payment hacia la deuda destino, sin categoría', () => {
      const fixed = makeFixed({
        payKind: 'debt_payment',
        categoryId: 'cat-x',
        debtTargetId: 'card-1',
      });
      const txn = buildTransactionFromFixed(fixed, {
        amount: 350_000,
        date: STUB_TS,
        paymentMethod: accountRef('acc-1'),
        debtTarget: cardRef('card-1'),
      });
      expect(txn.type).toBe('debt_payment');
      expect(txn.categoryId).toBeNull();
      expect(txn.destination).toEqual(cardRef('card-1'));
    });

    // Etapa 2, PR 9 (D1): la cuota de un crédito lleva sus intereses y seguro.
    it('la cuota de un crédito lleva los intereses y el seguro', () => {
      const fixed = makeFixed({ payKind: 'debt_payment', debtTargetId: 'loan-1' });
      const txn = buildTransactionFromFixed(fixed, {
        amount: 1_400_000,
        date: STUB_TS,
        paymentMethod: accountRef('acc-1'),
        debtTarget: loanRef('loan-1'),
        financeCost: 230_000,
      });
      expect(txn).toMatchObject({ amount: 1_400_000, financeCost: 230_000 });
    });

    it('sin intereses, o si la deuda es una tarjeta o el fijo es un gasto, no lleva el campo', () => {
      const base = { amount: 350_000, date: STUB_TS, paymentMethod: accountRef('acc-1') };
      const loanFixed = makeFixed({ payKind: 'debt_payment', debtTargetId: 'loan-1' });
      expect(
        buildTransactionFromFixed(loanFixed, {
          ...base,
          debtTarget: loanRef('loan-1'),
          financeCost: 0,
        }),
      ).not.toHaveProperty('financeCost');
      const cardFixed = makeFixed({ payKind: 'debt_payment', debtTargetId: 'card-1' });
      expect(
        buildTransactionFromFixed(cardFixed, {
          ...base,
          debtTarget: cardRef('card-1'),
          financeCost: 50_000,
        }),
      ).not.toHaveProperty('financeCost');
      expect(
        buildTransactionFromFixed(makeFixed({ payKind: 'expense' }), {
          ...base,
          financeCost: 50_000,
        }),
      ).not.toHaveProperty('financeCost');
    });
  });
});

// D11 (plan Etapa 2): "Eliminar" por selección y "Vaciar mes" no tocan los fijos PAGADOS. Un pago
// se deshace desde el pago; una limpieza que lo borrara también borraría su movimiento.
describe('Limpiezas de fijos: los pagados se conservan', () => {
  it('separa los que se pueden quitar de los pagados', () => {
    const fijos = [
      makeFixed({ id: 'pendiente', status: 'pending' }),
      makeFixed({ id: 'no-aplica', status: 'pending', notApplicable: true }),
      makeFixed({ id: 'pagado', status: 'paid', transactionId: 'txn-1' }),
      makeFixed({ id: 'pagado-sin-mov', status: 'paid', transactionId: null }),
    ];
    const { removable, keptPaid } = splitForCleanup(fijos);
    expect(removable.map((f) => f.id)).toEqual(['pendiente', 'no-aplica']);
    expect(keptPaid.map((f) => f.id)).toEqual(['pagado', 'pagado-sin-mov']);
  });

  it('sin fijos no hay nada que quitar ni conservar', () => {
    expect(splitForCleanup([])).toEqual({ removable: [], keptPaid: [] });
  });
});

describe('Editar el movimiento que paga un fijo', () => {
  const luz = makeFixed({ id: 'luz', payKind: 'expense' });
  const cuotaCarro = makeFixed({ id: 'carro', payKind: 'debt_payment', debtTargetId: 'loan-carro' });

  it('un fijo de gasto sigue pagado mientras el movimiento sea un gasto', () => {
    expect(stillPaysFixed(luz, { type: 'expense', destination: null })).toBe(true);
    expect(stillPaysFixed(luz, { type: 'transfer', destination: accountRef('acc-2') })).toBe(false);
    expect(stillPaysFixed(luz, { type: 'income', destination: accountRef('acc-1') })).toBe(false);
  });

  it('una cuota sigue pagada mientras el movimiento sea un abono a SU deuda', () => {
    const abono = (destination: ReturnType<typeof loanRef>) => ({
      type: 'debt_payment' as const,
      destination,
    });
    expect(stillPaysFixed(cuotaCarro, abono(loanRef('loan-carro')))).toBe(true);
    expect(stillPaysFixed(cuotaCarro, abono(cardRef('tc-davivienda')))).toBe(false);
    expect(stillPaysFixed(cuotaCarro, { type: 'expense', destination: null })).toBe(false);
  });
});
