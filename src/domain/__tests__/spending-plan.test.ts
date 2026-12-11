import { describe, expect, it } from 'vitest';
import { spendingLeft } from '../spendingPlan';
import { accountRef, makeBudget, makeTxn } from './fixtures';

// Sin categorías excluidas de los reportes de gasto (D6).
const NO_EXCLUSIONS: ReadonlySet<string> = new Set();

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
      excludedCategoryIds: NO_EXCLUSIONS,
      ...DAY_5_OF_31,
    });
    expect(result.planned).toBe(1_500_000);
    expect(result.spent).toBe(300_000);
    expect(result.left).toBe(1_200_000);
    expect(result.hasPlan).toBe(true);
  });

  it('los costos del banco no descuentan del plan (D6)', () => {
    const result = spendingLeft({
      budgets,
      transactions: [
        inMonth({ categoryId: 'mercado', amount: 100_000 }),
        inMonth({ categoryId: 'banco', amount: 40_000, cuadre: 'bank_cost' }),
      ],
      month: MONTH,
      monthOf,
      excludedCategoryIds: new Set(['banco']),
      ...DAY_5_OF_31,
    });
    expect(result.spent).toBe(100_000);
  });

  it('el gasto anotado a mano cuenta aunque su categoría no tenga presupuesto', () => {
    const result = spendingLeft({
      budgets,
      transactions: [inMonth({ categoryId: 'ocio', amount: 64_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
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
      excludedCategoryIds: NO_EXCLUSIONS,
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
      excludedCategoryIds: NO_EXCLUSIONS,
      ...DAY_5_OF_31,
    });
    expect(result.spent).toBe(0);
  });

  it('ignora presupuestos archivados o inactivos (ni su tope ni los fijos de su categoría)', () => {
    const result = spendingLeft({
      budgets: [
        ...budgets,
        makeBudget({ id: 'b3', categoryId: 'ocio', monthlyLimit: 300_000, archived: true }),
        makeBudget({ id: 'b4', categoryId: 'salud', monthlyLimit: 200_000, active: false }),
      ],
      transactions: [
        inMonth({ categoryId: 'ocio', amount: 50_000, fixedMonthlyId: 'fx-teatro' }),
        inMonth({ categoryId: 'salud', amount: 1_500_000, fixedMonthlyId: 'fx-prepagada' }),
      ],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
      ...DAY_5_OF_31,
    });
    expect(result.planned).toBe(1_400_000);
    expect(result.spent).toBe(0);
  });

  it('un presupuesto marcado "ya estaba pagado" en el mes cuenta su tope como gastado', () => {
    const paidMarket = makeBudget({
      id: 'b1',
      categoryId: 'mercado',
      monthlyLimit: 1_000_000,
      inChecklist: true,
      manualPaidMonths: { [MONTH]: true },
    });
    const result = spendingLeft({
      budgets: [paidMarket, budgets[1]!],
      transactions: [inMonth({ categoryId: 'mercado', amount: 200_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
      ...DAY_5_OF_31,
    });
    // Gastó 200.000 con movimientos; los 800.000 restantes del tope también se dan por gastados.
    expect(result.spent).toBe(1_000_000);
    expect(result.left).toBe(400_000);
  });

  it('si el marcado como pagado ya se pasó del tope, cuenta lo gastado de verdad', () => {
    const paidMarket = makeBudget({
      id: 'b1',
      categoryId: 'mercado',
      monthlyLimit: 1_000_000,
      inChecklist: true,
      manualPaidMonths: { [MONTH]: true },
    });
    const result = spendingLeft({
      budgets: [paidMarket],
      transactions: [inMonth({ categoryId: 'mercado', amount: 1_200_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
      ...DAY_5_OF_31,
    });
    expect(result.spent).toBe(1_200_000);
  });

  it('ignora la marca "ya estaba pagado" si el presupuesto ya no se muestra en Fijos', () => {
    // Al quitar "Mostrar en Fijos" la marca queda guardada, pero Fijos ya no la muestra ni la suma
    // (y no hay dónde desmarcarla): tampoco debe descontar aquí.
    const hiddenMarket = makeBudget({
      id: 'b1',
      categoryId: 'mercado',
      monthlyLimit: 1_000_000,
      inChecklist: false,
      manualPaidMonths: { [MONTH]: true },
    });
    const result = spendingLeft({
      budgets: [hiddenMarket],
      transactions: [inMonth({ categoryId: 'mercado', amount: 200_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
      ...DAY_5_OF_31,
    });
    expect(result.spent).toBe(200_000);
    expect(result.left).toBe(800_000);
  });

  it('ritmo por día: lo que queda entre los días que faltan, contando hoy', () => {
    const result = spendingLeft({
      budgets,
      transactions: [inMonth({ categoryId: 'mercado', amount: 100_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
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
      excludedCategoryIds: NO_EXCLUSIONS,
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
      excludedCategoryIds: NO_EXCLUSIONS,
      ...DAY_5_OF_31,
    });
    expect(result.hasPlan).toBe(false);
    expect(result.planned).toBe(0);
  });
});
