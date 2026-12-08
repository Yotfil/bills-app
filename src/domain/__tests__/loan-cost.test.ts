import { describe, it, expect } from 'vitest';
import {
  loanMonthlyInterest,
  loanPrincipal,
  suggestedFinanceCost,
  totalFinanceCost,
} from '../loanCost';
import { accountRef, cardRef, loanRef, makeLoan, makeTxn } from './fixtures';

// Etapa 2, PR 9 (D1 y D13): la cuota de un crédito se parte al pagar. La cuenta baja la cuota
// completa; el crédito baja solo el capital (cuota − intereses − seguro).

describe('loanMonthlyInterest (saldo × tasa anual / 12, D1)', () => {
  it('usa la tasa mensual annualRate / 12 sobre el saldo actual, redondeada a pesos', () => {
    // 10.000.000 × 0,24 / 12 = 200.000
    expect(loanMonthlyInterest(makeLoan({ cachedBalance: 10_000_000, annualRate: 0.24 }))).toBe(
      200_000,
    );
    // 1.234.567 × 0,18 / 12 = 18.518,505 → 18.519
    expect(loanMonthlyInterest(makeLoan({ cachedBalance: 1_234_567, annualRate: 0.18 }))).toBe(
      18_519,
    );
  });

  it('un crédito sin tasa (o con tasa 0) no genera intereses: funciona como hoy', () => {
    expect(loanMonthlyInterest(makeLoan({ cachedBalance: 5_000_000, annualRate: null }))).toBe(0);
    expect(loanMonthlyInterest(makeLoan({ cachedBalance: 5_000_000, annualRate: 0 }))).toBe(0);
  });

  it('sin saldo pendiente (o con saldo negativo) no hay intereses', () => {
    expect(loanMonthlyInterest(makeLoan({ cachedBalance: 0, annualRate: 0.24 }))).toBe(0);
    expect(loanMonthlyInterest(makeLoan({ cachedBalance: -50_000, annualRate: 0.24 }))).toBe(0);
  });
});

describe('suggestedFinanceCost (intereses + seguro, prellenado de la cuota)', () => {
  it('suma los intereses del mes y el seguro mensual', () => {
    const loan = makeLoan({
      cachedBalance: 10_000_000,
      annualRate: 0.24,
      monthlyInsurance: 30_000,
    });
    expect(suggestedFinanceCost(loan, 1_400_000)).toBe(230_000);
  });

  it('sin tasa, solo el seguro; sin tasa ni seguro, 0', () => {
    expect(
      suggestedFinanceCost(
        makeLoan({ cachedBalance: 10_000_000, annualRate: null, monthlyInsurance: 30_000 }),
        1_400_000,
      ),
    ).toBe(30_000);
    expect(
      suggestedFinanceCost(makeLoan({ cachedBalance: 10_000_000, annualRate: null }), 1_400_000),
    ).toBe(0);
  });

  it('tope (D1): si intereses + seguro ≥ el abono, el costo es el abono y el capital queda en 0', () => {
    const loan = makeLoan({
      cachedBalance: 10_000_000,
      annualRate: 0.24,
      monthlyInsurance: 30_000,
    });
    expect(suggestedFinanceCost(loan, 100_000)).toBe(100_000);
    expect(suggestedFinanceCost(loan, 230_000)).toBe(230_000);
  });

  it('un abono en 0 o inválido no tiene costo', () => {
    const loan = makeLoan({ cachedBalance: 10_000_000, annualRate: 0.24 });
    expect(suggestedFinanceCost(loan, 0)).toBe(0);
    expect(suggestedFinanceCost(loan, Number.NaN)).toBe(0);
  });

  it('ignora un seguro negativo o no numérico', () => {
    const loan = makeLoan({ cachedBalance: 0, annualRate: null, monthlyInsurance: -10 });
    expect(suggestedFinanceCost(loan, 500_000)).toBe(0);
  });
});

describe('loanPrincipal (lo que baja el saldo del crédito)', () => {
  it('es el abono menos intereses y seguro', () => {
    expect(loanPrincipal({ amount: 1_400_000, financeCost: 230_000 })).toBe(1_170_000);
  });

  it('sin costo financiero (ausente o null), es el abono completo, como hoy', () => {
    expect(loanPrincipal({ amount: 1_400_000 })).toBe(1_400_000);
    expect(loanPrincipal({ amount: 1_400_000, financeCost: null })).toBe(1_400_000);
  });

  it('nunca es negativo', () => {
    expect(loanPrincipal({ amount: 100_000, financeCost: 100_000 })).toBe(0);
    expect(loanPrincipal({ amount: 100_000, financeCost: 150_000 })).toBe(0);
  });
});

describe('totalFinanceCost (D13: intereses y seguros de los créditos para "Costos del banco")', () => {
  it('suma el costo financiero de los abonos a crédito', () => {
    const txns = [
      makeTxn({
        type: 'debt_payment',
        amount: 1_400_000,
        categoryId: null,
        source: accountRef('acc-1'),
        destination: loanRef('loan-1'),
        financeCost: 230_000,
      }),
      makeTxn({
        type: 'debt_payment',
        amount: 2_700_000,
        categoryId: null,
        source: accountRef('acc-1'),
        destination: loanRef('loan-2'),
        financeCost: 400_000,
      }),
      // Abono a crédito sin costo: no suma.
      makeTxn({
        type: 'debt_payment',
        amount: 500_000,
        categoryId: null,
        source: accountRef('acc-1'),
        destination: loanRef('loan-1'),
      }),
    ];
    expect(totalFinanceCost(txns)).toBe(630_000);
  });

  it('ignora todo lo que no es un abono a crédito', () => {
    const txns = [
      makeTxn({ type: 'expense', amount: 50_000 }),
      makeTxn({
        type: 'debt_payment',
        amount: 350_000,
        categoryId: null,
        source: accountRef('acc-1'),
        destination: cardRef('card-1'),
        financeCost: 99_000, // inválido en una tarjeta: no se cuenta
      }),
    ];
    expect(totalFinanceCost(txns)).toBe(0);
  });
});
