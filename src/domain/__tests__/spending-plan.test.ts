import { describe, expect, it } from 'vitest';
import { spendingLeft } from '../spendingPlan';
import { accountRef, makeBudget, makeTxn } from './fixtures';

// CLAUDE.md §16.1 — "Te queda para gastar este mes" (decisión 2026-12-05, interina hasta que exista
// "Todo lo demás"): Σ topes de los presupuestos activos del mes − el gasto que cuenta contra ese plan
// (todo gasto anotado a mano + lo pagado por fijos en categorías con presupuesto). El mes de cada
// movimiento llega como `monthOf`; en los tests lo guardamos en `note`.
const monthOf = (t: { note: string | null }) => t.note ?? '';
const MONTH = '2026-12';
const inMonth = (partial = {}) => makeTxn({ note: MONTH, ...partial });
const DAY_5_OF_31 = { dayOfMonth: 5, daysInMonth: 31 };

describe('spendingLeft', () => {
  const budgets = [
    makeBudget({ id: 'b1', categoryId: 'mercado', monthlyLimit: 1_000_000 }),
    makeBudget({ id: 'b2', categoryId: 'comidas', monthlyLimit: 400_000 }),
  ];

  it('plan = Σ topes del mes (respeta el tope propio del mes); queda = plan − gastado', () => {
    const withOverride = [
      budgets[0]!,
      makeBudget({
        id: 'b2',
        categoryId: 'comidas',
        monthlyLimit: 400_000,
        monthlyOverrides: { [MONTH]: 500_000 },
      }),
    ];
    const result = spendingLeft({
      budgets: withOverride,
      transactions: [inMonth({ categoryId: 'mercado', amount: 300_000 })],
      month: MONTH,
      monthOf,
      ...DAY_5_OF_31,
    });
    expect(result.planned).toBe(1_500_000);
    expect(result.spent).toBe(300_000);
    expect(result.left).toBe(1_200_000);
    expect(result.hasPlan).toBe(true);
  });

  it('el gasto anotado a mano cuenta aunque su categoría no tenga presupuesto', () => {
    const result = spendingLeft({
      budgets,
      transactions: [inMonth({ categoryId: 'ocio', amount: 64_000 })],
      month: MONTH,
      monthOf,
      ...DAY_5_OF_31,
    });
    expect(result.spent).toBe(64_000);
  });

  it('un fijo pagado cuenta solo si su categoría tiene presupuesto', () => {
    const result = spendingLeft({
      budgets,
      transactions: [
        inMonth({ categoryId: 'vivienda', amount: 1_650_000, fixedMonthlyId: 'fx-arriendo' }),
        inMonth({ categoryId: 'mercado', amount: 120_000, fixedMonthlyId: 'fx-cuota' }),
      ],
      month: MONTH,
      monthOf,
      ...DAY_5_OF_31,
    });
    expect(result.spent).toBe(120_000);
  });

  it('no cuenta ingresos, transferencias, abonos, ajustes ni gastos de otro mes', () => {
    const result = spendingLeft({
      budgets,
      transactions: [
        inMonth({
          type: 'income',
          amount: 9_000_000,
          categoryId: null,
          source: null,
          destination: accountRef('a'),
        }),
        inMonth({
          type: 'transfer',
          amount: 500_000,
          categoryId: null,
          destination: accountRef('b'),
        }),
        inMonth({
          type: 'debt_payment',
          amount: 350_000,
          categoryId: null,
          destination: { kind: 'card', id: 'tc' },
        }),
        inMonth({ type: 'adjustment', amount: 20_000, adjustmentDirection: 'decrease' }),
        makeTxn({ note: '2026-11', categoryId: 'comidas', amount: 70_000 }),
      ],
      month: MONTH,
      monthOf,
      ...DAY_5_OF_31,
    });
    expect(result.spent).toBe(0);
  });

  it('ignora presupuestos archivados o inactivos', () => {
    const result = spendingLeft({
      budgets: [
        ...budgets,
        makeBudget({ id: 'b3', categoryId: 'ocio', monthlyLimit: 300_000, archived: true }),
        makeBudget({ id: 'b4', categoryId: 'salud', monthlyLimit: 200_000, active: false }),
      ],
      transactions: [],
      month: MONTH,
      monthOf,
      ...DAY_5_OF_31,
    });
    expect(result.planned).toBe(1_400_000);
  });

  it('ritmo por día: lo que queda entre los días que faltan, contando hoy', () => {
    const result = spendingLeft({
      budgets,
      transactions: [inMonth({ categoryId: 'mercado', amount: 100_000 })],
      month: MONTH,
      monthOf,
      dayOfMonth: 18,
      daysInMonth: 31,
    });
    // Quedan 1.300.000 entre 14 días (18..31) → 92.857 por día (redondeado hacia abajo).
    expect(result.daysLeft).toBe(14);
    expect(result.perDay).toBe(92_857);
  });

  it('si ya se pasó del plan, queda negativo y el ritmo por día es cero', () => {
    const result = spendingLeft({
      budgets,
      transactions: [inMonth({ categoryId: 'mercado', amount: 1_600_000 })],
      month: MONTH,
      monthOf,
      ...DAY_5_OF_31,
    });
    expect(result.left).toBe(-200_000);
    expect(result.perDay).toBe(0);
  });

  it('sin presupuestos no hay plan', () => {
    const result = spendingLeft({
      budgets: [],
      transactions: [],
      month: MONTH,
      monthOf,
      ...DAY_5_OF_31,
    });
    expect(result.hasPlan).toBe(false);
    expect(result.planned).toBe(0);
  });
});
