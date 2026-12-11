// Resumen del mes (CLAUDE.md §8.1). Función pura sobre un conjunto de movimientos (ya
// filtrados por periodo). Reutiliza la regla de oro de reportes: gastos = solo expense; ingresos =
// lo que entró a una cuenta (una devolución a la tarjeta no cuenta, D14). Los costos del banco no son
// "Gastos" (D6): se ven aparte.
import { totalIncome, totalSpend, type SpendExclusions } from './reports';
import type { TransactionDraft } from './types';
import type { MonthlySummary } from './MonthlySummary';

export type { MonthlySummary } from './MonthlySummary';

export function monthlySummary(
  transactions: TransactionDraft[],
  excluded: SpendExclusions,
): MonthlySummary {
  const income = totalIncome(transactions);
  const expense = totalSpend(transactions, excluded);
  return { income, expense, flow: income - expense };
}
