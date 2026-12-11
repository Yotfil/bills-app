// Plan de gasto del mes: "te queda para gastar este mes" (CLAUDE.md §16.1). Lógica PURA.
//
// Regla INTERINA (decisión del dueño 2026-12-05), válida hasta que exista el presupuesto "Todo lo
// demás" (Etapa 3):
//   plan    = Σ topes del mes de los presupuestos activos
//   gastado = todo gasto anotado a mano en el mes (tenga o no presupuesto su categoría)
//           + lo pagado por fijos en categorías CON presupuesto (consumen su tope, como en §5.9)
// Los fijos de categorías sin presupuesto (arriendo, servicios…) no están en el plan, así que
// tampoco cuentan aquí. Ingresos, transferencias, abonos y ajustes nunca son gasto (§5.4), ni los
// costos del banco (D6): no son gasto que el dueño decida.
// Un presupuesto marcado "ya estaba pagado (sin movimiento)" en el mes cuenta como gastado por
// completo (igual que en los totales de Fijos), aunque no tenga movimientos. Como en Fijos, la marca
// solo vale mientras el presupuesto se muestre ahí (`inChecklist`): al ocultarlo queda guardada pero
// sin efecto, y no hay dónde desmarcarla.
import { budgetCapForMonth, budgetManuallyPaid } from './checklistBudgets';
import { isReportedSpend } from './reports';
import type { TransactionDraft } from './types';
import type { SpendingLeft } from './SpendingLeft';
import type { SpendingLeftInput } from './SpendingLeftInput';

export type { SpendingLeft } from './SpendingLeft';
export type { SpendingLeftInput } from './SpendingLeftInput';

/** ¿Este gasto descuenta del plan del mes? */
function countsAgainstPlan(
  txn: TransactionDraft,
  budgetedCategories: Set<string>,
  excluded: ReadonlySet<string>,
): boolean {
  if (!isReportedSpend(txn, excluded)) return false;
  if (txn.fixedMonthlyId === null) return true; // anotado a mano
  return txn.categoryId !== null && budgetedCategories.has(txn.categoryId);
}

export function spendingLeft({
  budgets,
  transactions,
  month,
  monthOf,
  excludedCategoryIds,
  dayOfMonth,
  daysInMonth,
}: SpendingLeftInput): SpendingLeft {
  const activeBudgets = budgets.filter((b) => !b.archived && b.active);
  const budgetedCategories = new Set(activeBudgets.map((b) => b.categoryId));

  const planned = activeBudgets.reduce((sum, b) => sum + budgetCapForMonth(b, month), 0);
  const counted = transactions.filter(
    (txn) =>
      monthOf(txn) === month && countsAgainstPlan(txn, budgetedCategories, excludedCategoryIds),
  );
  const spentByMovements = counted.reduce((sum, txn) => sum + txn.amount, 0);

  // "Ya estaba pagado (sin movimiento)": lo que falte para llenar su tope también se da por gastado.
  const spentInCategory = (categoryId: string) =>
    counted.filter((txn) => txn.categoryId === categoryId).reduce((sum, t) => sum + t.amount, 0);
  const manuallyPaidGap = activeBudgets
    .filter((b) => b.inChecklist && budgetManuallyPaid(b, month))
    .reduce(
      (sum, b) => sum + Math.max(0, budgetCapForMonth(b, month) - spentInCategory(b.categoryId)),
      0,
    );

  const spent = spentByMovements + manuallyPaidGap;

  const left = planned - spent;
  const daysLeft = Math.max(1, daysInMonth - dayOfMonth + 1);
  return {
    planned,
    spent,
    left,
    daysLeft,
    perDay: left > 0 ? Math.floor(left / daysLeft) : 0,
    hasPlan: planned > 0,
  };
}
