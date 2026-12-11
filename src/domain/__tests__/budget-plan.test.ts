import { describe, expect, it } from 'vitest';
import {
  REST_BUDGET_ID,
  budgetIdForCategory,
  isRestBudget,
  monthBudgetPlan,
  planBudgetAlerts,
  planSpendingLeft,
  type PlanBudget,
} from '../budgetPlan';
import { makeBudget, makeTxn } from './fixtures';

// Etapa 3, D18, D19 y D33: un presupuesto lo consume solo el gasto variable de su mes contable. "Todo lo
// demás" recoge el gasto variable de las categorías sin presupuesto propio; sin tope, no entra en el plan.
const MONTH = '2026-12';
const NO_EXCLUSIONS: ReadonlySet<string> = new Set();
// El plan recibe el mes contable de cada movimiento como `monthOf`. La app pasa `transactionPeriodMonth`
// (`periodMonth`, o el mes de la fecha si no lo trae); aquí la fecha es un stub, así que el mes va en
// `periodMonth`.
const monthOf = (t: { periodMonth: string | null }) => t.periodMonth ?? '';
const inMonth = (partial = {}) => makeTxn({ periodMonth: MONTH, ...partial });

const mercado = makeBudget({ id: 'b-mercado', categoryId: 'mercado', monthlyLimit: 1_000_000 });
const comidas = makeBudget({ id: 'b-comidas', categoryId: 'comidas', monthlyLimit: 400_000 });
const rest = (partial: Partial<PlanBudget> = {}): PlanBudget => ({
  id: REST_BUDGET_ID,
  categoryId: null,
  monthlyLimit: 300_000,
  active: true,
  archived: false,
  ...partial,
});

describe('isRestBudget', () => {
  it('reconoce "Todo lo demás" por su id fijo o por no tener categoría', () => {
    expect(isRestBudget(rest())).toBe(true);
    expect(isRestBudget({ id: 'otro', categoryId: null })).toBe(true);
    expect(isRestBudget(mercado)).toBe(false);
  });
});

describe('budgetIdForCategory', () => {
  it('el presupuesto activo de la categoría; si no hay, "Todo lo demás"; si tampoco, ninguno', () => {
    const archivado = makeBudget({ id: 'b-ocio', categoryId: 'ocio', archived: true });
    expect(budgetIdForCategory('mercado', [mercado, rest()])).toBe('b-mercado');
    expect(budgetIdForCategory('salud', [mercado, rest()])).toBe(REST_BUDGET_ID);
    expect(budgetIdForCategory('ocio', [archivado, rest()])).toBe(REST_BUDGET_ID);
    expect(budgetIdForCategory(null, [mercado, rest()])).toBe(REST_BUDGET_ID);
    expect(budgetIdForCategory('salud', [mercado])).toBeNull();
    expect(budgetIdForCategory('salud', [mercado, rest({ archived: true })])).toBeNull();
  });
});

describe('monthBudgetPlan', () => {
  it('cada presupuesto suma solo el gasto variable de su categoría y de su mes', () => {
    const plan = monthBudgetPlan({
      budgets: [mercado, comidas, rest()],
      transactions: [
        inMonth({ categoryId: 'mercado', amount: 300_000 }),
        inMonth({ categoryId: 'mercado', amount: 1_600_000, fixedMonthlyId: 'fx-mercado' }),
        inMonth({ categoryId: 'comidas', amount: 50_000 }),
        makeTxn({ periodMonth: '2026-11', categoryId: 'comidas', amount: 999_000 }),
        inMonth({ categoryId: 'salud', amount: 80_000 }),
        inMonth({ categoryId: 'otros', amount: 20_000 }),
      ],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
    });
    expect(plan.items.map((i) => [i.budget.id, i.spent, i.left])).toEqual([
      ['b-mercado', 300_000, 700_000],
      ['b-comidas', 50_000, 350_000],
    ]);
    expect(plan.rest).toMatchObject({ cap: 300_000, spent: 100_000, left: 200_000, hasCap: true });
    expect(plan.planned).toBe(1_700_000);
    expect(plan.spentInPlan).toBe(450_000);
  });

  it('el pago de un fijo no consume ningún presupuesto, aunque sea de su categoría (D19)', () => {
    const plan = monthBudgetPlan({
      budgets: [mercado],
      transactions: [inMonth({ categoryId: 'mercado', amount: 500_000, fixedMonthlyId: 'fx-1' })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
    });
    expect(plan.items[0]!.spent).toBe(0);
  });

  it('respeta el tope propio del mes y deja fuera las categorías excluidas (costos del banco)', () => {
    const conOverride = makeBudget({
      id: 'b-comidas',
      categoryId: 'comidas',
      monthlyLimit: 400_000,
      monthlyOverrides: { [MONTH]: 500_000 },
    });
    const plan = monthBudgetPlan({
      budgets: [conOverride, rest()],
      transactions: [inMonth({ categoryId: 'bank', amount: 9_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: new Set(['bank']),
    });
    expect(plan.items[0]!.cap).toBe(500_000);
    expect(plan.rest.spent).toBe(0);
  });

  it('los presupuestos archivados o inactivos no están: su gasto pasa a "Todo lo demás"', () => {
    const plan = monthBudgetPlan({
      budgets: [makeBudget({ id: 'b-ocio', categoryId: 'ocio', active: false }), rest()],
      transactions: [inMonth({ categoryId: 'ocio', amount: 40_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
    });
    expect(plan.items).toEqual([]);
    expect(plan.rest.spent).toBe(40_000);
  });

  it('sin "Todo lo demás" (o sin tope) su gasto se ve pero no entra en el plan (D33)', () => {
    const sinDoc = monthBudgetPlan({
      budgets: [mercado],
      transactions: [inMonth({ categoryId: 'salud', amount: 80_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
    });
    expect(sinDoc.rest).toEqual({
      budget: null,
      cap: 0,
      spent: 80_000,
      left: -80_000,
      hasCap: false,
    });
    expect(sinDoc.planned).toBe(1_000_000);
    expect(sinDoc.spentInPlan).toBe(0);

    const enCero = monthBudgetPlan({
      budgets: [mercado, rest({ monthlyLimit: 0 })],
      transactions: [inMonth({ categoryId: 'salud', amount: 80_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
    });
    expect(enCero.rest.hasCap).toBe(false);
    expect(enCero.spentInPlan).toBe(0);
  });

  it('dos presupuestos activos de la misma categoría: cuenta solo el primero, sin sumar dos topes', () => {
    // La app no deja crear dos, pero dos dispositivos sin señal podrían.
    const repetido = makeBudget({
      id: 'b-mercado-2',
      categoryId: 'mercado',
      monthlyLimit: 500_000,
    });
    const plan = monthBudgetPlan({
      budgets: [mercado, repetido],
      transactions: [inMonth({ categoryId: 'mercado', amount: 300_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
    });
    expect(plan.items.map((i) => [i.budget.id, i.spent])).toEqual([['b-mercado', 300_000]]);
    expect(plan.planned).toBe(1_000_000);
    expect(plan.spentInPlan).toBe(300_000);
  });

  it('un presupuesto excedido queda con lo que le falta en negativo', () => {
    const plan = monthBudgetPlan({
      budgets: [comidas],
      transactions: [inMonth({ categoryId: 'comidas', amount: 450_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
    });
    expect(plan.items[0]).toMatchObject({ spent: 450_000, left: -50_000, hasCap: true });
  });
});

describe('planSpendingLeft', () => {
  const DAY_5_OF_31 = { dayOfMonth: 5, daysInMonth: 31 };

  it('te queda = Σ topes (con "Todo lo demás") − el gasto variable que cae en ellos', () => {
    const left = planSpendingLeft({
      budgets: [mercado, rest()],
      transactions: [
        inMonth({ categoryId: 'mercado', amount: 300_000 }),
        inMonth({ categoryId: 'salud', amount: 100_000 }),
        inMonth({ categoryId: 'luz', amount: 200_000, fixedMonthlyId: 'fx-luz' }),
      ],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
      ...DAY_5_OF_31,
    });
    expect(left).toEqual({
      planned: 1_300_000,
      spent: 400_000,
      left: 900_000,
      daysLeft: 27,
      perDay: 33_333,
      hasPlan: true,
    });
  });

  it('sin tope en "Todo lo demás", el gasto sin presupuesto no resta (D33)', () => {
    const left = planSpendingLeft({
      budgets: [mercado],
      transactions: [
        inMonth({ categoryId: 'mercado', amount: 300_000 }),
        inMonth({ categoryId: 'salud', amount: 100_000 }),
      ],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
      ...DAY_5_OF_31,
    });
    expect(left.planned).toBe(1_000_000);
    expect(left.spent).toBe(300_000);
    expect(left.left).toBe(700_000);
  });

  it('pasado del plan: queda negativo y el ritmo por día es 0; sin presupuestos no hay plan', () => {
    const pasado = planSpendingLeft({
      budgets: [comidas],
      transactions: [inMonth({ categoryId: 'comidas', amount: 500_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
      dayOfMonth: 31,
      daysInMonth: 31,
    });
    expect(pasado).toMatchObject({ left: -100_000, daysLeft: 1, perDay: 0, hasPlan: true });

    const sinPlan = planSpendingLeft({
      budgets: [],
      transactions: [inMonth({ categoryId: 'comidas', amount: 500_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
      ...DAY_5_OF_31,
    });
    expect(sinPlan).toMatchObject({ planned: 0, spent: 0, left: 0, hasPlan: false });
  });
});

describe('planBudgetAlerts', () => {
  const plan = monthBudgetPlan({
    budgets: [mercado, comidas, rest({ monthlyLimit: 100_000 })],
    transactions: [
      inMonth({ categoryId: 'mercado', amount: 850_000 }),
      inMonth({ categoryId: 'comidas', amount: 100_000 }),
      inMonth({ categoryId: 'salud', amount: 120_000 }),
    ],
    month: MONTH,
    monthOf,
    excludedCategoryIds: NO_EXCLUSIONS,
  });
  const budgetName = (b: PlanBudget) => (isRestBudget(b) ? 'Todo lo demás' : (b.categoryId ?? ''));

  it('vigila todos los presupuestos con tope, también "Todo lo demás" (no solo los de checklist)', () => {
    const alerts = planBudgetAlerts({
      plan,
      month: MONTH,
      nearRatio: 0.8,
      acknowledged: {},
      budgetName,
    });
    expect(alerts).toEqual([
      {
        key: `${MONTH}:b-mercado`,
        level: 'near',
        categoryName: 'mercado',
        consumed: 850_000,
        cap: 1_000_000,
      },
      {
        key: `${MONTH}:${REST_BUDGET_ID}`,
        level: 'exceeded',
        categoryName: 'Todo lo demás',
        consumed: 120_000,
        cap: 100_000,
      },
    ]);
  });

  it('un aviso ya confirmado en ese nivel no se repite; subir de nivel sí avisa', () => {
    const alerts = planBudgetAlerts({
      plan,
      month: MONTH,
      nearRatio: 0.8,
      acknowledged: { [`${MONTH}:b-mercado`]: 'near', [`${MONTH}:${REST_BUDGET_ID}`]: 'near' },
      budgetName,
    });
    expect(alerts.map((a) => a.key)).toEqual([`${MONTH}:${REST_BUDGET_ID}`]);
  });

  it('"Todo lo demás" sin tope nunca avisa', () => {
    const sinTope = monthBudgetPlan({
      budgets: [],
      transactions: [inMonth({ categoryId: 'salud', amount: 999_000 })],
      month: MONTH,
      monthOf,
      excludedCategoryIds: NO_EXCLUSIONS,
    });
    expect(
      planBudgetAlerts({
        plan: sinTope,
        month: MONTH,
        nearRatio: 0.8,
        acknowledged: {},
        budgetName,
      }),
    ).toEqual([]);
  });
});
