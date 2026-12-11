import type { Budget, TransactionDraft } from './types';

// Datos para calcular "te queda para gastar este mes" (CLAUDE.md §16.1).
export interface SpendingLeftInput {
  budgets: Budget[];
  transactions: TransactionDraft[];
  month: string; // 'YYYY-MM'
  // Mes contable de cada movimiento (la UI pasa `transactionPeriodMonth`, igual que los
  // presupuestos). Llega como función para no acoplar el dominio a `Timestamp`.
  monthOf: (txn: TransactionDraft) => string;
  // Categorías cuyos gastos no descuentan del plan: los costos del banco (D6, `spendExcludedCategoryIds`).
  excludedCategoryIds: ReadonlySet<string>;
  dayOfMonth: number; // hoy (1..31)
  daysInMonth: number; // días del mes (28..31)
}
