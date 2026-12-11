import { describe, it, expect } from 'vitest';
import { financeCostAmountError, validateTransaction, validationErrorMessage } from '../validation';
import type { TransactionDraft } from '../types';
import { accountRef, cardRef, loanRef, makeTxn } from './fixtures';

// CLAUDE.md §12.1 + §11 — Validación por tipo de transacción.

describe('Validación de transacciones (§11)', () => {
  describe('regla común: amount', () => {
    it('rechaza amount <= 0', () => {
      expect(validateTransaction(makeTxn({ amount: 0 }))).toContain(
        'amount_must_be_positive_integer',
      );
      expect(validateTransaction(makeTxn({ amount: -10 }))).toContain(
        'amount_must_be_positive_integer',
      );
    });

    it('rechaza amount no entero', () => {
      expect(validateTransaction(makeTxn({ amount: 1500.5 }))).toContain(
        'amount_must_be_positive_integer',
      );
    });

    it('acepta amount entero positivo', () => {
      expect(validateTransaction(makeTxn({ amount: 1500 }))).not.toContain(
        'amount_must_be_positive_integer',
      );
    });
  });

  describe('expense', () => {
    it('acepta source = cuenta o tarjeta con categoría', () => {
      expect(validateTransaction(makeTxn({ type: 'expense', source: accountRef('a') }))).toEqual(
        [],
      );
      expect(validateTransaction(makeTxn({ type: 'expense', source: cardRef('c') }))).toEqual([]);
    });

    it('rechaza expense sin categoría', () => {
      expect(validateTransaction(makeTxn({ type: 'expense', categoryId: null }))).toContain(
        'expense_requires_category',
      );
    });

    it('rechaza expense con destination', () => {
      expect(
        validateTransaction(makeTxn({ type: 'expense', destination: accountRef('b') })),
      ).toContain('expense_forbids_destination');
    });

    describe('con origen en un crédito (D5, PR 10)', () => {
      it('acepta un costo del banco que atrapó un cuadre', () => {
        expect(
          validateTransaction(makeTxn({ type: 'expense', source: loanRef('l'), cuadre: 'bank_cost' })),
        ).toEqual([]);
      });

      it('rechaza un gasto suelto o de otro motivo', () => {
        expect(validateTransaction(makeTxn({ type: 'expense', source: loanRef('l') }))).toEqual([
          'expense_from_loan_requires_bank_cost',
        ]);
        expect(
          validateTransaction(
            makeTxn({ type: 'expense', source: loanRef('l'), cuadre: 'unrecorded_expense' }),
          ),
        ).toContain('expense_from_loan_requires_bank_cost');
      });

      it('rechaza un gasto en divisa desde un crédito (los créditos son en pesos)', () => {
        expect(
          validateTransaction(
            makeTxn({
              type: 'expense',
              source: loanRef('l'),
              cuadre: 'bank_cost',
              foreignCurrency: 'USD',
              foreignAmount: 10,
            }),
          ),
        ).toContain('foreign_requires_account_side');
      });
    });
  });

  describe('motivo del cuadre (cuadre, D5)', () => {
    it('acepta cada motivo con su tipo de movimiento', () => {
      const ok: TransactionDraft[] = [
        makeTxn({ type: 'expense', cuadre: 'unrecorded_expense' }),
        makeTxn({ type: 'expense', cuadre: 'bank_cost' }),
        makeTxn({
          type: 'income',
          source: null,
          destination: accountRef('a'),
          categoryId: null,
          cuadre: 'income',
        }),
        makeTxn({
          type: 'income',
          source: null,
          destination: cardRef('c'),
          categoryId: null,
          cuadre: 'card_refund',
        }),
        makeTxn({
          type: 'adjustment',
          categoryId: 'ajuste',
          adjustmentDirection: 'decrease',
          cuadre: 'unknown',
        }),
      ];
      for (const txn of ok) expect(validateTransaction(txn)).toEqual([]);
    });

    it('rechaza un motivo que no corresponde al movimiento', () => {
      expect(validateTransaction(makeTxn({ type: 'expense', cuadre: 'unknown' }))).toContain(
        'cuadre_reason_mismatch',
      );
      expect(
        validateTransaction(
          makeTxn({
            type: 'income',
            source: null,
            destination: accountRef('a'),
            categoryId: null,
            cuadre: 'card_refund',
          }),
        ),
      ).toContain('cuadre_reason_mismatch');
      expect(
        validateTransaction(
          makeTxn({
            type: 'income',
            source: null,
            destination: cardRef('c'),
            categoryId: null,
            cuadre: 'income',
          }),
        ),
      ).toContain('cuadre_reason_mismatch');
    });

    it('sin motivo (null o ausente) no estorba', () => {
      expect(validateTransaction(makeTxn({ cuadre: null }))).toEqual([]);
    });
  });

  describe('income', () => {
    it('exige destination = cuenta y source = null', () => {
      expect(
        validateTransaction(
          makeTxn({ type: 'income', source: null, destination: accountRef('a'), categoryId: null }),
        ),
      ).toEqual([]);
    });

    // Etapa 2, PR 8 (D4): devolución o cashback que llega a una tarjeta.
    it('acepta destination = tarjeta (devolución o cashback)', () => {
      expect(
        validateTransaction(
          makeTxn({ type: 'income', source: null, destination: cardRef('tc'), categoryId: null }),
        ),
      ).toEqual([]);
    });

    it('rechaza income sin destino o hacia un crédito', () => {
      for (const destination of [null, loanRef('l')]) {
        expect(
          validateTransaction(
            makeTxn({ type: 'income', source: null, destination, categoryId: null }),
          ),
        ).toContain('income_requires_account_destination');
      }
    });

    it('rechaza una devolución a tarjeta en divisa (por ahora solo en pesos)', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'income',
            source: null,
            destination: cardRef('tc'),
            categoryId: null,
            foreignCurrency: 'USD',
            foreignAmount: 10,
          }),
        ),
      ).toContain('foreign_requires_account_side');
    });

    it('rechaza income con source', () => {
      expect(
        validateTransaction(
          makeTxn({ type: 'income', source: accountRef('a'), destination: accountRef('b') }),
        ),
      ).toContain('income_forbids_source');
    });
  });

  describe('transfer', () => {
    it('acepta source y destino cuentas distintas', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'transfer',
            source: accountRef('a'),
            destination: accountRef('b'),
            categoryId: null,
          }),
        ),
      ).toEqual([]);
    });

    it('rechaza transfer con origen = destino', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'transfer',
            source: accountRef('a'),
            destination: accountRef('a'),
            categoryId: null,
          }),
        ),
      ).toContain('transfer_requires_distinct_account_destination');
    });

    it('acepta transfer cross-moneda (USD→COP): pata de destino con su COP y divisa de origen', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'transfer',
            amount: 6_832_900,
            source: accountRef('usd'),
            destination: accountRef('cop'),
            categoryId: null,
            foreignCurrency: 'USD',
            foreignAmount: 2000,
            destinationAmount: 6_832_900,
          }),
        ),
      ).toEqual([]);
    });

    it('acepta transfer cross-moneda (COP→USD): la divisa va en la pata de destino', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'transfer',
            amount: 7_000_000,
            source: accountRef('cop'),
            destination: accountRef('usd'),
            categoryId: null,
            destinationAmount: 7_000_000,
            destinationForeignCurrency: 'USD',
            destinationForeignAmount: 1750,
          }),
        ),
      ).toEqual([]);
    });

    it('rechaza destinationAmount <= 0', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'transfer',
            source: accountRef('usd'),
            destination: accountRef('cop'),
            categoryId: null,
            foreignCurrency: 'USD',
            foreignAmount: 2000,
            destinationAmount: 0,
          }),
        ),
      ).toContain('destination_amount_must_be_positive');
    });

    it('rechaza monto de destino en divisa sin su moneda', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'transfer',
            amount: 7_000_000,
            source: accountRef('cop'),
            destination: accountRef('usd'),
            categoryId: null,
            destinationAmount: 7_000_000,
            destinationForeignAmount: 1750,
          }),
        ),
      ).toContain('destination_foreign_requires_currency');
    });

    it('rechaza destinationAmount fuera de una transferencia', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'income',
            destination: accountRef('cop'),
            source: null,
            categoryId: null,
            destinationAmount: 100_000,
          }),
        ),
      ).toContain('destination_amount_only_on_transfer');
    });
  });

  describe('debt_payment', () => {
    it('acepta source cuenta y destino tarjeta o crédito', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'debt_payment',
            source: accountRef('a'),
            destination: cardRef('c'),
            categoryId: null,
          }),
        ),
      ).toEqual([]);
      expect(
        validateTransaction(
          makeTxn({
            type: 'debt_payment',
            source: accountRef('a'),
            destination: loanRef('l'),
            categoryId: null,
          }),
        ),
      ).toEqual([]);
    });

    it('rechaza destino cuenta', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'debt_payment',
            source: accountRef('a'),
            destination: accountRef('b'),
            categoryId: null,
          }),
        ),
      ).toContain('debt_payment_requires_card_or_loan_destination');
    });

    // Etapa 2, PR 7 (D3): abonar a la deuda en dólares de una tarjeta. Los pesos que salen van en
    // `amount`; lo abonado en la divisa (del extracto) va en la pata de DESTINO.
    describe('a la deuda en divisa de una tarjeta (D3)', () => {
      const usdCardPayment = (partial: Partial<TransactionDraft> = {}) =>
        makeTxn({
          type: 'debt_payment',
          amount: 480_000,
          source: accountRef('cop'),
          destination: cardRef('tc'),
          categoryId: null,
          destinationForeignCurrency: 'USD',
          destinationForeignAmount: 120.5,
          ...partial,
        });

      it('acepta el abono en dólares a una tarjeta', () => {
        expect(validateTransaction(usdCardPayment())).toEqual([]);
      });

      it('rechaza el abono en dólares a un crédito (los créditos son en pesos)', () => {
        expect(validateTransaction(usdCardPayment({ destination: loanRef('l') }))).toContain(
          'foreign_debt_payment_requires_card',
        );
      });

      it('rechaza el monto en divisa <= 0 y el monto sin su moneda', () => {
        expect(validateTransaction(usdCardPayment({ destinationForeignAmount: 0 }))).toContain(
          'destination_foreign_amount_must_be_positive',
        );
        expect(
          validateTransaction(usdCardPayment({ destinationForeignCurrency: null })),
        ).toContain('destination_foreign_requires_currency');
      });

      it('sigue prohibiendo la divisa en la pata de origen (sale de una cuenta en pesos)', () => {
        expect(
          validateTransaction(usdCardPayment({ foreignCurrency: 'USD', foreignAmount: 120.5 })),
        ).toContain('foreign_forbidden_on_debt_payment');
      });

      it('rechaza el COP de destino (es solo de transferencias)', () => {
        expect(validateTransaction(usdCardPayment({ destinationAmount: 480_000 }))).toContain(
          'destination_amount_only_on_transfer',
        );
      });
    });

    // Etapa 2, PR 9 (D1): intereses y seguro dentro de un abono a crédito.
    describe('intereses y seguro de un crédito (financeCost, D1)', () => {
      const loanPayment = (partial: Partial<TransactionDraft> = {}) =>
        makeTxn({
          type: 'debt_payment',
          amount: 1_400_000,
          source: accountRef('a'),
          destination: loanRef('l'),
          categoryId: null,
          financeCost: 230_000,
          ...partial,
        });

      it('acepta un costo entre 0 y el abono (incluido el abono entero: capital 0)', () => {
        expect(validateTransaction(loanPayment())).toEqual([]);
        expect(validateTransaction(loanPayment({ financeCost: 0 }))).toEqual([]);
        expect(validateTransaction(loanPayment({ financeCost: 1_400_000 }))).toEqual([]);
        expect(validateTransaction(loanPayment({ financeCost: null }))).toEqual([]);
      });

      it('rechaza un costo negativo, con decimales o no numérico', () => {
        for (const financeCost of [-1, 100.5, Number.NaN]) {
          expect(validateTransaction(loanPayment({ financeCost }))).toContain(
            'finance_cost_must_be_non_negative_integer',
          );
        }
      });

      it('rechaza un costo mayor que el abono', () => {
        expect(validateTransaction(loanPayment({ financeCost: 1_400_001 }))).toContain(
          'finance_cost_exceeds_amount',
        );
      });

      it('solo vale en abonos a un crédito (no a una tarjeta ni en otros tipos)', () => {
        expect(validateTransaction(loanPayment({ destination: cardRef('c') }))).toContain(
          'finance_cost_only_on_loan_payment',
        );
        expect(
          validateTransaction(
            makeTxn({ type: 'expense', source: accountRef('a'), financeCost: 10 }),
          ),
        ).toContain('finance_cost_only_on_loan_payment');
      });

      it('un costo en 0 o null no estorba en otros tipos', () => {
        expect(
          validateTransaction(makeTxn({ type: 'expense', source: accountRef('a'), financeCost: 0 })),
        ).toEqual([]);
        expect(
          validateTransaction(
            makeTxn({ type: 'expense', source: accountRef('a'), financeCost: null }),
          ),
        ).toEqual([]);
      });
    });

    it('rechaza un gasto con monto en divisa de destino', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'expense',
            source: accountRef('a'),
            destinationForeignCurrency: 'USD',
            destinationForeignAmount: 10,
          }),
        ),
      ).toContain('foreign_requires_account_side');
    });
  });

  describe('adjustment', () => {
    it('acepta source cuenta, categoría y dirección', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'adjustment',
            source: accountRef('a'),
            categoryId: 'cat-ajuste',
            adjustmentDirection: 'increase',
          }),
        ),
      ).toEqual([]);
    });

    it('rechaza adjustment sin dirección', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'adjustment',
            source: accountRef('a'),
            categoryId: 'cat-ajuste',
            adjustmentDirection: null,
          }),
        ),
      ).toContain('adjustment_requires_direction');
    });

    it('acepta source tarjeta o crédito (reconciliar deuda/saldo, §5.7)', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'adjustment',
            source: cardRef('card-1'),
            categoryId: 'cat-ajuste',
            adjustmentDirection: 'increase',
          }),
        ),
      ).toEqual([]);
      expect(
        validateTransaction(
          makeTxn({
            type: 'adjustment',
            source: loanRef('loan-1'),
            categoryId: 'cat-ajuste',
            adjustmentDirection: 'decrease',
          }),
        ),
      ).toEqual([]);
    });
  });

  describe('budgetBoosts (aumentos ligados, §5.9)', () => {
    const income = (extra: Record<string, unknown>) =>
      makeTxn({ type: 'income', source: null, destination: accountRef('a'), ...extra });

    it('acepta un ingreso con boosts válidos', () => {
      expect(
        validateTransaction(
          income({ budgetBoosts: [{ budgetId: 'b1', month: '2026-07', amount: 200_000 }] }),
        ),
      ).toEqual([]);
    });

    // D14: una devolución a la tarjeta no es plata nueva: no sube presupuestos.
    it('rechaza boosts en un ingreso que llega a una tarjeta', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'income',
            source: null,
            destination: cardRef('tc'),
            categoryId: null,
            budgetBoosts: [{ budgetId: 'b1', month: '2026-07', amount: 100 }],
          }),
        ),
      ).toContain('budget_boosts_forbidden_on_card_refund');
    });

    it('rechaza boosts en un tipo que no es ingreso', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'expense',
            source: accountRef('a'),
            categoryId: 'c1',
            budgetBoosts: [{ budgetId: 'b1', month: '2026-07', amount: 100 }],
          }),
        ),
      ).toContain('budget_boosts_only_on_income');
    });

    it('rechaza un boost con monto inválido o sin presupuesto/mes', () => {
      expect(
        validateTransaction(income({ budgetBoosts: [{ budgetId: 'b1', month: '2026-07', amount: 0 }] })),
      ).toContain('budget_boost_invalid');
      expect(
        validateTransaction(income({ budgetBoosts: [{ budgetId: '', month: '', amount: 100 }] })),
      ).toContain('budget_boost_invalid');
    });
  });

  describe('movimientos en divisa (decisión 2026-07-09)', () => {
    const foreignIncome = (extra: Record<string, unknown> = {}) =>
      makeTxn({
        type: 'income',
        source: null,
        destination: accountRef('usd'),
        categoryId: null,
        foreignCurrency: 'USD',
        foreignAmount: 100.5,
        ...extra,
      });

    it('acepta ingreso y gasto en divisa con cuenta en el lado correcto', () => {
      expect(validateTransaction(foreignIncome())).toEqual([]);
      expect(
        validateTransaction(
          makeTxn({
            type: 'expense',
            source: accountRef('usd'),
            categoryId: 'c1',
            foreignCurrency: 'USD',
            foreignAmount: 52.1,
          }),
        ),
      ).toEqual([]);
    });

    it('acepta transferencia en divisa entre dos cuentas', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'transfer',
            source: accountRef('usd-a'),
            destination: accountRef('usd-b'),
            categoryId: null,
            foreignCurrency: 'USD',
            foreignAmount: 200,
          }),
        ),
      ).toEqual([]);
    });

    it('rechaza foreignAmount <= 0 o no finito (decimales sí valen)', () => {
      expect(validateTransaction(foreignIncome({ foreignAmount: 0 }))).toContain(
        'foreign_amount_must_be_positive',
      );
      expect(validateTransaction(foreignIncome({ foreignAmount: -5 }))).toContain(
        'foreign_amount_must_be_positive',
      );
      expect(validateTransaction(foreignIncome({ foreignAmount: 100.5 }))).toEqual([]);
    });

    it('exige moneda y monto juntos', () => {
      expect(validateTransaction(foreignIncome({ foreignCurrency: null }))).toContain(
        'foreign_requires_currency',
      );
      expect(validateTransaction(foreignIncome({ foreignAmount: null }))).toContain(
        'foreign_requires_currency',
      );
    });

    it('prohíbe divisa en abonos a deuda (las deudas son COP)', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'debt_payment',
            source: accountRef('usd'),
            destination: cardRef('tc'),
            categoryId: null,
            foreignCurrency: 'USD',
            foreignAmount: 100,
          }),
        ),
      ).toContain('foreign_forbidden_on_debt_payment');
    });

    it('acepta gasto en divisa con tarjeta como origen (tarjeta mixta, 2026-07-07)', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'expense',
            source: cardRef('tc'),
            categoryId: 'c1',
            foreignCurrency: 'USD',
            foreignAmount: 10,
          }),
        ),
      ).toEqual([]);
    });

    it('acepta ajuste en divisa con tarjeta como origen (reconciliar deuda en USD)', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'adjustment',
            source: cardRef('tc'),
            categoryId: 'adj',
            adjustmentDirection: 'increase',
            foreignCurrency: 'USD',
            foreignAmount: 10,
          }),
        ),
      ).toEqual([]);
    });

    it('rechaza gasto en divisa cuyo origen no es cuenta ni tarjeta', () => {
      expect(
        validateTransaction(
          makeTxn({
            type: 'expense',
            source: null,
            categoryId: 'c1',
            foreignCurrency: 'USD',
            foreignAmount: 10,
          }),
        ),
      ).toContain('foreign_requires_account_side');
    });

    it('los movimientos sin divisa no se ven afectados', () => {
      expect(validateTransaction(makeTxn({ type: 'expense', source: accountRef('a') }))).toEqual(
        [],
      );
    });
  });
});

// Traducción de códigos de validación a mensajes para el usuario (vive junto a los códigos).
describe('validationErrorMessage', () => {
  it('traduce los códigos comunes y cae en un genérico para el resto', () => {
    expect(validationErrorMessage('amount_must_be_positive_integer')).toMatch(/monto/i);
    expect(validationErrorMessage('expense_requires_category')).toMatch(/categoría/i);
    expect(validationErrorMessage('expense_requires_account_or_card_source')).toMatch(/medio de pago/i);
    expect(validationErrorMessage('transfer_requires_distinct_account_destination')).toMatch(/destino/i);
    expect(validationErrorMessage('budget_boost_invalid')).toMatch(/revisa/i);
  });
  it('explica que solo las tarjetas tienen deuda en divisa (D3)', () => {
    expect(validationErrorMessage('foreign_debt_payment_requires_card')).toMatch(/tarjeta/i);
  });
  it('explica los errores de intereses y seguro de un crédito (D1)', () => {
    expect(validationErrorMessage('finance_cost_must_be_non_negative_integer')).toMatch(
      /intereses/i,
    );
    expect(validationErrorMessage('finance_cost_exceeds_amount')).toMatch(/abono/i);
    expect(validationErrorMessage('finance_cost_only_on_loan_payment')).toMatch(/crédito/i);
  });
});

describe('financeCostAmountError (la misma regla para el formulario y la validación, D1)', () => {
  it('acepta de 0 al abono y rechaza lo demás', () => {
    expect(financeCostAmountError(0, 1_000)).toBeNull();
    expect(financeCostAmountError(1_000, 1_000)).toBeNull();
    expect(financeCostAmountError(1_001, 1_000)).toBe('finance_cost_exceeds_amount');
    expect(financeCostAmountError(-1, 1_000)).toBe('finance_cost_must_be_non_negative_integer');
    expect(financeCostAmountError(10.5, 1_000)).toBe('finance_cost_must_be_non_negative_integer');
  });
});
