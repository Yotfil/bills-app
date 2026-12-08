// Resumen del mes (CLAUDE.md §8.1). Función pura sobre un conjunto de movimientos (ya
// filtrados por periodo). Reutiliza la regla de oro de reportes: gastos = solo expense; ingresos =
// lo que entró a una cuenta (una devolución a la tarjeta no cuenta, D14).
import { totalIncome, totalSpend } from './reports';
import type { TransactionDraft } from './types';
import type { MonthlySummary } from './MonthlySummary';

export type { MonthlySummary } from './MonthlySummary';

export function monthlySummary(transactions: TransactionDraft[]): MonthlySummary {
  const income = totalIncome(transactions);
  const expense = totalSpend(transactions);
  return { income, expense, flow: income - expense };
}
