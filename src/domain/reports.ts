// Reportes de gasto, etiqueta hormiga y presupuestos (CLAUDE.md §5.4, §5.8, §5.9).
//
// REGLA DE ORO (§5.4): "¿en qué se me va el dinero?" cuenta SOLO los gastos reales
// (expense). transfer, debt_payment y adjustment NUNCA aparecen como gasto.
//
// Tampoco los gastos en una categoría que no entra en los reportes (`includeInSpendReports: false`,
// D6): "Costos del banco" (4x1000, comisiones, intereses, seguros). Quedan fuera del total de gastos, de
// la dona, de antojos y de "te queda para gastar", y se ven aparte con `totalBankCosts`. La Etapa 3 los
// suma con el interruptor de la pantalla Gastos. Por eso las funciones de gasto reciben las categorías
// excluidas (`spendExcludedCategoryIds`): es obligatorio pasarlas, para que ningún reporte las olvide.
import { isCardRefund } from './cardRefund';
import { totalFinanceCost } from './loanCost';
import { HORMIGA_TAG, type Category, type TransactionDraft } from './types';
import type { BudgetStatus } from './BudgetStatus';

export type { BudgetStatus } from './BudgetStatus';

/**
 * Nombre de la categoría de sistema de los costos del banco (D6): 4x1000, comisiones, cuota de manejo,
 * intereses y seguros que atrapa Cuadrar. La crea la capa de datos (`categoryRepository`).
 */
export const BANK_COSTS_CATEGORY_NAME = 'Costos del banco';

/** Ids de las categorías cuyos gastos no entran en los reportes de gasto (D6). */
export type SpendExclusions = ReadonlySet<string>;

/**
 * Las categorías que no entran en los reportes de gasto: las de `includeInSpendReports: false`. Solo un
 * `false` explícito excluye: una categoría sin el campo cuenta, como siempre.
 */
export function spendExcludedCategoryIds(
  categories: Pick<Category, 'id' | 'includeInSpendReports'>[],
): SpendExclusions {
  return new Set(categories.filter((c) => c.includeInSpendReports === false).map((c) => c.id));
}

/** ¿Esta transacción es un gasto? Solo los expense (§5.4), sin mirar su categoría. */
export function isSpendTransaction(txn: TransactionDraft): boolean {
  return txn.type === 'expense';
}

/** ¿Este gasto entra en los reportes de gasto? Un expense que no esté en una categoría excluida (D6). */
export function isReportedSpend(txn: TransactionDraft, excluded: SpendExclusions): boolean {
  return isSpendTransaction(txn) && !(txn.categoryId !== null && excluded.has(txn.categoryId));
}

/** Total de gasto real de un conjunto de movimientos. */
export function totalSpend(transactions: TransactionDraft[], excluded: SpendExclusions): number {
  return transactions
    .filter((t) => isReportedSpend(t, excluded))
    .reduce((sum, t) => sum + t.amount, 0);
}

/**
 * Ids de las categorías de sistema de costos del banco. Normalmente una; si llegara a haber dos (una
 * siembra repetida), cuentan las dos, para que ningún gasto quede fuera de "Gastos" sin verse aquí.
 */
export function bankCostsCategoryIds(
  categories: Pick<Category, 'id' | 'name' | 'isSystem'>[],
): ReadonlySet<string> {
  return new Set(
    categories.filter((c) => c.isSystem && c.name === BANK_COSTS_CATEGORY_NAME).map((c) => c.id),
  );
}

/**
 * Lo que se fue en costos del banco (D6, D13): los gastos en "Costos del banco" (lo que atrapa Cuadrar)
 * más los intereses y seguros pagados dentro de las cuotas de los créditos (`financeCost`, D1). Sin la
 * categoría (conjunto vacío: aún no existe), solo los de las cuotas.
 */
export function totalBankCosts(
  transactions: TransactionDraft[],
  bankCostsCategories: ReadonlySet<string>,
): number {
  const fromCuadres = transactions
    .filter(
      (t) =>
        isSpendTransaction(t) && t.categoryId !== null && bankCostsCategories.has(t.categoryId),
    )
    .reduce((sum, t) => sum + t.amount, 0);
  return fromCuadres + totalFinanceCost(transactions);
}

/**
 * Total de "Ingresos": la plata que ENTRÓ a una cuenta. Una devolución o un cashback que llega a una
 * tarjeta (D14) queda fuera: baja la deuda, pero no es plata nueva para gastar.
 */
export function totalIncome(transactions: TransactionDraft[]): number {
  return transactions
    .filter((t) => t.type === 'income' && !isCardRefund(t))
    .reduce((sum, t) => sum + t.amount, 0);
}

/** Gasto agrupado por categoría (solo expense). Las sin categoría y las excluidas se ignoran. */
export function spendByCategory(
  transactions: TransactionDraft[],
  excluded: SpendExclusions,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const txn of transactions) {
    if (!isReportedSpend(txn, excluded) || !txn.categoryId) continue;
    result[txn.categoryId] = (result[txn.categoryId] ?? 0) + txn.amount;
  }
  return result;
}

/** Total de "gasto hormiga": gastos con la etiqueta, cruzando todas las categorías (§5.8). */
export function totalHormiga(transactions: TransactionDraft[], excluded: SpendExclusions): number {
  return transactions
    .filter((t) => isReportedSpend(t, excluded) && t.tags.includes(HORMIGA_TAG))
    .reduce((sum, t) => sum + t.amount, 0);
}

/**
 * Estado de un presupuesto de categoría (§5.9): consumido = Σ gastos de esa categoría;
 * restante = tope − consumido (puede ser negativo si se superó).
 */
export function budgetStatus(
  transactions: TransactionDraft[],
  categoryId: string,
  monthlyLimit: number,
): BudgetStatus {
  const consumed = transactions
    .filter((t) => isSpendTransaction(t) && t.categoryId === categoryId)
    .reduce((sum, t) => sum + t.amount, 0);
  return {
    limit: monthlyLimit,
    consumed,
    remaining: monthlyLimit - consumed,
    exceeded: consumed > monthlyLimit,
  };
}
