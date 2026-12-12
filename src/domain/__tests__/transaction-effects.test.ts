import { describe, it, expect } from 'vitest';
import { transactionDelta } from '../ledger';
import { cardAvailableCredit, loanProgress } from '../derived';
import { computeDisponible } from '../disponible';
import { accountRef, cardRef, loanRef, makeAccount, makeCard, makeLoan, makeTxn } from './fixtures';

// CLAUDE.md §12.1 — Efectos de cada tipo de transacción sobre saldos. Reglas: §4, §5.3-§5.6.

describe('Efectos de transacciones sobre saldos', () => {
  describe('expense (gasto)', () => {
    it('con cuenta → baja cachedBalance de la cuenta en exactamente amount', () => {
      const delta = transactionDelta(
        makeTxn({ type: 'expense', amount: 50_000, source: accountRef('acc-1') }),
      );
      expect(delta.accounts['acc-1']).toBe(-50_000);
    });

    it('con tarjeta → sube cachedDebt de la tarjeta; NO toca ninguna cuenta', () => {
      const delta = transactionDelta(
        makeTxn({ type: 'expense', amount: 50_000, source: cardRef('card-1') }),
      );
      expect(delta.cards['card-1']).toBe(50_000);
      expect(Object.keys(delta.accounts)).toHaveLength(0);
    });

    it('con tarjeta → baja el cupo disponible (creditLimit - cachedDebt)', () => {
      const card = makeCard({ creditLimit: 1_000_000, cachedDebt: 0 });
      const after = makeCard({ creditLimit: 1_000_000, cachedDebt: card.cachedDebt + 50_000 });
      expect(cardAvailableCredit(after)).toBe(cardAvailableCredit(card) - 50_000);
    });

    it('con tarjeta EN DIVISA → NO mueve la deuda COP (cachedDebt); va al pool en divisa', () => {
      const delta = transactionDelta(
        makeTxn({
          type: 'expense',
          amount: 208_400, // conversión COP del día (para el Registro), NO afecta cachedDebt
          source: cardRef('card-1'),
          foreignCurrency: 'USD',
          foreignAmount: 52.1,
        }),
      );
      expect(delta.cards['card-1'] ?? 0).toBe(0);
      expect(Object.keys(delta.accounts)).toHaveLength(0);
    });

    it('con origen en un crédito (costo del banco de un cuadre, D5) → sube el saldo del crédito', () => {
      const delta = transactionDelta(
        makeTxn({
          type: 'expense',
          amount: 150_000,
          source: loanRef('loan-1'),
          cuadre: 'bank_cost',
        }),
      );
      expect(delta.loans['loan-1']).toBe(150_000);
      expect(Object.keys(delta.accounts)).toHaveLength(0);
      expect(Object.keys(delta.cards)).toHaveLength(0);
    });
  });

  describe('income (ingreso)', () => {
    it('→ sube cachedBalance de la cuenta destino en amount', () => {
      const delta = transactionDelta(
        makeTxn({
          type: 'income',
          amount: 200_000,
          source: null,
          destination: accountRef('acc-2'),
          categoryId: null,
        }),
      );
      expect(delta.accounts['acc-2']).toBe(200_000);
    });

    // Etapa 2, PR 8 (D4): una devolución o un cashback llega a la TARJETA: baja su deuda en pesos
    // (libera cupo) y no toca ninguna cuenta, porque no entró plata a ninguna.
    it('a una tarjeta (devolución o cashback) → baja cachedDebt y no toca cuentas', () => {
      const delta = transactionDelta(
        makeTxn({
          type: 'income',
          amount: 35_000,
          source: null,
          destination: cardRef('card-1'),
          categoryId: null,
        }),
      );
      expect(delta.cards['card-1']).toBe(-35_000);
      expect(Object.keys(delta.accounts)).toHaveLength(0);
      expect(Object.keys(delta.loans)).toHaveLength(0);
    });

    it('a un crédito no mueve nada (inválido; la validación lo rechaza)', () => {
      const delta = transactionDelta(
        makeTxn({
          type: 'income',
          amount: 35_000,
          source: null,
          destination: loanRef('loan-1'),
          categoryId: null,
        }),
      );
      expect(delta).toEqual({ accounts: {}, cards: {}, loans: {} });
    });
  });

  describe('transfer (transferencia entre cuentas propias)', () => {
    it('→ baja la cuenta origen y sube la destino por el mismo monto (neto cero)', () => {
      const delta = transactionDelta(
        makeTxn({
          type: 'transfer',
          amount: 100_000,
          source: accountRef('acc-1'),
          destination: accountRef('acc-2'),
          categoryId: null,
        }),
      );
      expect(delta.accounts['acc-1']).toBe(-100_000);
      expect(delta.accounts['acc-2']).toBe(100_000);
      const net = Object.values(delta.accounts).reduce((a, b) => a + b, 0);
      expect(net).toBe(0);
    });

    it('cross-moneda → el destino usa su propio COP (destinationAmount)', () => {
      // USD→COP: sale de la cuenta USD el COP-equivalente y entra a la COP el COP real; cuando un
      // lado es COP ambos coinciden (neto cero). Aquí probamos que el destino usa destinationAmount.
      const delta = transactionDelta(
        makeTxn({
          type: 'transfer',
          amount: 6_832_900, // pata de origen (COP)
          source: accountRef('acc-usd'),
          destination: accountRef('acc-cop'),
          destinationAmount: 6_832_900, // pata de destino (COP real que entra)
          categoryId: null,
        }),
      );
      expect(delta.accounts['acc-usd']).toBe(-6_832_900);
      expect(delta.accounts['acc-cop']).toBe(6_832_900);
    });
  });

  describe('debt_payment (abono a deuda)', () => {
    it('a tarjeta → baja la cuenta origen y baja la deuda de la tarjeta', () => {
      const delta = transactionDelta(
        makeTxn({
          type: 'debt_payment',
          amount: 300_000,
          source: accountRef('acc-1'),
          destination: cardRef('card-1'),
          categoryId: null,
        }),
      );
      expect(delta.accounts['acc-1']).toBe(-300_000);
      expect(delta.cards['card-1']).toBe(-300_000);
    });

    // Etapa 2, PR 7 (D3): el abono a la deuda en dólares de una tarjeta baja la cuenta en pesos (los
    // pesos que salieron) y baja el pool en dólares (foreignCardDelta), NO la deuda en pesos.
    it('a la deuda en dólares de una tarjeta → baja la cuenta y no toca la deuda en pesos', () => {
      const delta = transactionDelta(
        makeTxn({
          type: 'debt_payment',
          amount: 480_000,
          source: accountRef('acc-1'),
          destination: cardRef('card-1'),
          categoryId: null,
          destinationForeignCurrency: 'USD',
          destinationForeignAmount: 120.5,
        }),
      );
      expect(delta.accounts['acc-1']).toBe(-480_000);
      expect(delta.cards['card-1']).toBeUndefined();
    });

    it('a crédito → baja la cuenta origen y baja el cachedBalance del crédito; recalcula progreso', () => {
      const loan = makeLoan({ originalAmount: 10_000_000, cachedBalance: 10_000_000 });
      const delta = transactionDelta(
        makeTxn({
          type: 'debt_payment',
          amount: 1_000_000,
          source: accountRef('acc-1'),
          destination: loanRef('loan-1'),
          categoryId: null,
        }),
      );
      expect(delta.accounts['acc-1']).toBe(-1_000_000);
      expect(delta.loans['loan-1']).toBe(-1_000_000);
      const after = makeLoan({
        ...loan,
        cachedBalance: loan.cachedBalance + delta.loans['loan-1']!,
      });
      expect(loanProgress(after)).toBeCloseTo(0.1, 5);
    });

    // Etapa 2, PR 9 (D1): la cuota se parte al pagar. Un solo abono: la cuenta baja la cuota completa y
    // el crédito solo el capital (cuota − intereses − seguro).
    it('a crédito con intereses y seguro → la cuenta baja la cuota completa y el crédito solo el capital', () => {
      const delta = transactionDelta(
        makeTxn({
          type: 'debt_payment',
          amount: 1_400_000,
          source: accountRef('acc-1'),
          destination: loanRef('loan-1'),
          categoryId: null,
          financeCost: 230_000,
        }),
      );
      expect(delta.accounts['acc-1']).toBe(-1_400_000);
      expect(delta.loans['loan-1']).toBe(-1_170_000);
    });

    it('a crédito con todo en intereses y seguro → el crédito no baja (capital 0)', () => {
      const delta = transactionDelta(
        makeTxn({
          type: 'debt_payment',
          amount: 200_000,
          source: accountRef('acc-1'),
          destination: loanRef('loan-1'),
          categoryId: null,
          financeCost: 200_000,
        }),
      );
      expect(delta.accounts['acc-1']).toBe(-200_000);
      expect(delta.loans['loan-1'] ?? 0).toBe(0);
    });

    // Los intereses solo parten la cuota de un CRÉDITO. Si un abono a tarjeta trajera el campo (dato
    // que la validación rechaza), la tarjeta baja el abono completo.
    it('a tarjeta, el costo financiero no aplica → la deuda baja el abono completo', () => {
      const delta = transactionDelta(
        makeTxn({
          type: 'debt_payment',
          amount: 350_000,
          source: accountRef('acc-1'),
          destination: cardRef('card-1'),
          categoryId: null,
          financeCost: 50_000,
        }),
      );
      expect(delta.accounts['acc-1']).toBe(-350_000);
      expect(delta.cards['card-1']).toBe(-350_000);
    });
  });

  // El disponible real con todos sus casos vive en disponible.test.ts (Etapa 3, D16 y D17).
  describe('Número-héroe: Disponible real', () => {
    it('sin fijos sin pagar = Σ saldos de las cuentas de uso', () => {
      const accounts = [
        makeAccount({ id: 'acc-1', cachedBalance: 1_000_000 }),
        makeAccount({ id: 'acc-2', cachedBalance: 500_000 }),
      ];
      expect(computeDisponible({ accounts, monthFixeds: [], month: '2026-06' }).total).toBe(
        1_500_000,
      );
    });

    it('excluye las bolsas de ahorro (savingsBucket): solo cuentas de uso', () => {
      const accounts = [
        makeAccount({ id: 'acc-1', cachedBalance: 1_000_000, savingsBucket: false }),
        makeAccount({ id: 'acc-2', cachedBalance: 150_000, savingsBucket: false }),
        makeAccount({ id: 'acc-3', cachedBalance: 5_000_000, savingsBucket: true }),
      ];
      // La bolsa de ahorro (5.000.000) NO cuenta en el disponible real.
      expect(computeDisponible({ accounts, monthFixeds: [], month: '2026-06' }).total).toBe(
        1_150_000,
      );
    });
  });
});
