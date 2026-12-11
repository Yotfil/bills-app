// Plan de gasto variable del mes (Etapa 3, D18, D19, D33; T2). Lógica PURA.
//
// - Un presupuesto lo consume solo el GASTO VARIABLE de su categoría, en su mes contable (D19, T6). El
//   pago de un fijo nunca consume un presupuesto, aunque sea de su categoría: así "fijo" y "presupuesto"
//   no se vuelven a mezclar (§16.1).
// - "Todo lo demás" recoge el gasto variable de las categorías SIN presupuesto propio, "Otros" incluido
//   (D18). Es un `Budget` con id fijo y sin categoría (T2). Si aún no existe, o su tope es 0, su gasto se
//   ve pero no entra en el plan ni en "te queda para gastar" (D33).
// - "Te queda para gastar" = Σ topes del mes de los presupuestos con tope − el gasto variable que cae en
//   ellos (D19, D33). Reemplaza la regla interina de `spendingPlan.ts` en el PR 4.
// - Las alertas de tope vigilan TODOS los presupuestos con tope, no solo los de checklist.
//
// Es aditivo (T12): `spendingLeft` y `computePendingBudgetAlerts` siguen en uso hasta el PR 4.
import { budgetAlertLevel, budgetAlertRank, type PendingBudgetAlert } from './budgetAlert';
import { budgetCapForMonth } from './checklistBudgets';
import { isVariableSpend } from './variableSpend';
import type { PendingBudgetAlertLevel } from './PendingBudgetAlert';
import type { SpendingLeft } from './SpendingLeft';
import type { MonthBudgetItem, PlanBudget } from './MonthBudgetItem';
import type { MonthRestItem } from './MonthRestItem';
import type { MonthBudgetPlan } from './MonthBudgetPlan';
import type { MonthBudgetPlanInput } from './MonthBudgetPlanInput';
import type { PlanSpendingLeftInput } from './PlanSpendingLeftInput';

export type { MonthBudgetItem, PlanBudget } from './MonthBudgetItem';
export type { MonthRestItem } from './MonthRestItem';
export type { MonthBudgetPlan } from './MonthBudgetPlan';
export type { MonthBudgetPlanInput } from './MonthBudgetPlanInput';
export type { PlanSpendingLeftInput } from './PlanSpendingLeftInput';

/** Id fijo del presupuesto "Todo lo demás" (T2): `budgets/todo-lo-demas`. */
export const REST_BUDGET_ID = 'todo-lo-demas';

/** ¿Es "Todo lo demás"? Por su id fijo o por no tener categoría. */
export function isRestBudget(budget: Pick<PlanBudget, 'id' | 'categoryId'>): boolean {
  return budget.id === REST_BUDGET_ID || budget.categoryId === null;
}

/** Un presupuesto archivado o inactivo no cuenta: su gasto pasa a "Todo lo demás". */
function isUsable(budget: PlanBudget): boolean {
  return !budget.archived && budget.active;
}

/**
 * El presupuesto al que va un gasto de esta categoría: el activo de la categoría; si no tiene, "Todo lo
 * demás"; si tampoco existe, ninguno (null).
 */
export function budgetIdForCategory(
  categoryId: string | null,
  budgets: PlanBudget[],
): string | null {
  const usable = budgets.filter(isUsable);
  if (categoryId !== null) {
    const own = usable.find((b) => !isRestBudget(b) && b.categoryId === categoryId);
    if (own) return own.id;
  }
  return usable.find(isRestBudget)?.id ?? null;
}

/** Tope, consumo y lo que queda de un presupuesto en el mes. */
function itemFor<T extends PlanBudget | null>(
  budget: T,
  month: string,
  spent: number,
): Omit<MonthBudgetItem, 'budget'> & { budget: T } {
  const cap = budget ? budgetCapForMonth(budget, month) : 0;
  return { budget, cap, spent, left: cap - spent, hasCap: cap > 0 };
}

/** El plan de gasto variable de `month`: cada presupuesto con su consumo, "Todo lo demás" y los totales. */
export function monthBudgetPlan({
  budgets,
  transactions,
  month,
  monthOf,
  excludedCategoryIds,
}: MonthBudgetPlanInput): MonthBudgetPlan {
  const usable = budgets.filter(isUsable);
  const restBudget = usable.find(isRestBudget) ?? null;

  // Categoría → su presupuesto. La app permite uno por categoría. Si hubiera dos activos (p. ej. creados
  // en dos dispositivos sin señal), cuenta solo el primero: el otro no recibe gasto ni suma su tope.
  const categoryBudgets: PlanBudget[] = [];
  const budgetOfCategory = new Map<string, string>();
  for (const b of usable) {
    if (isRestBudget(b) || b.categoryId === null || budgetOfCategory.has(b.categoryId)) continue;
    budgetOfCategory.set(b.categoryId, b.id);
    categoryBudgets.push(b);
  }

  const spentByBudget = new Map<string, number>();
  let restSpent = 0;
  for (const txn of transactions) {
    if (monthOf(txn) !== month || !isVariableSpend(txn, excludedCategoryIds)) continue;
    const budgetId = txn.categoryId === null ? undefined : budgetOfCategory.get(txn.categoryId);
    if (budgetId === undefined) restSpent += txn.amount;
    else spentByBudget.set(budgetId, (spentByBudget.get(budgetId) ?? 0) + txn.amount);
  }

  const items: MonthBudgetItem[] = categoryBudgets.map((b) =>
    itemFor(b, month, spentByBudget.get(b.id) ?? 0),
  );
  const rest: MonthRestItem = itemFor(restBudget, month, restSpent);
  const inPlan = [...items, rest].filter((item) => item.hasCap);
  return {
    items,
    rest,
    planned: inPlan.reduce((sum, item) => sum + item.cap, 0),
    spentInPlan: inPlan.reduce((sum, item) => sum + item.spent, 0),
  };
}

/** "Te queda para gastar este mes" con la regla de la Etapa 3 (D19, D33), con su ritmo por día. */
export function planSpendingLeft({
  dayOfMonth,
  daysInMonth,
  ...planInput
}: PlanSpendingLeftInput): SpendingLeft {
  const plan = monthBudgetPlan(planInput);
  const left = plan.planned - plan.spentInPlan;
  const daysLeft = Math.max(1, daysInMonth - dayOfMonth + 1);
  return {
    planned: plan.planned,
    spent: plan.spentInPlan,
    left,
    daysLeft,
    perDay: left > 0 ? Math.floor(left / daysLeft) : 0,
    hasPlan: plan.planned > 0,
  };
}

/**
 * Avisos de tope pendientes de confirmar, sobre TODOS los presupuestos con tope del plan ("Todo lo demás"
 * incluido). Cada aviso sale una vez por nivel: solo si el nivel es más alto que el ya confirmado. La
 * clave `${mes}:${budgetId}` es la misma del aviso de hoy, así lo ya confirmado se conserva.
 */
export function planBudgetAlerts(options: {
  plan: MonthBudgetPlan;
  month: string;
  nearRatio: number; // p.ej. 0.8 (80 %)
  acknowledged: Record<string, PendingBudgetAlertLevel>;
  budgetName: (budget: PlanBudget) => string;
}): PendingBudgetAlert[] {
  const { plan, month, nearRatio, acknowledged, budgetName } = options;
  const watched: MonthBudgetItem[] = [...plan.items];
  if (plan.rest.budget) watched.push({ ...plan.rest, budget: plan.rest.budget });

  const pending: PendingBudgetAlert[] = [];
  for (const item of watched) {
    if (!item.hasCap) continue;
    const level = budgetAlertLevel(item.spent, item.cap, nearRatio);
    if (level === 'none') continue;
    const key = `${month}:${item.budget.id}`;
    if (budgetAlertRank(level) > budgetAlertRank(acknowledged[key] ?? 'none')) {
      pending.push({
        key,
        level,
        categoryName: budgetName(item.budget),
        consumed: item.spent,
        cap: item.cap,
      });
    }
  }
  return pending;
}
