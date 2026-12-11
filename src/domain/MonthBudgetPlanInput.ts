import type { PlanBudget } from './MonthBudgetItem';
import type { ClassifiableTxn } from './variableSpend';

// Datos para armar el plan de gasto variable de un mes (Etapa 3, D19).
export interface MonthBudgetPlanInput {
  budgets: PlanBudget[]; // todos: el plan deja solo los activos y sin archivar
  transactions: ClassifiableTxn[];
  month: string; // 'YYYY-MM'
  // Mes contable de cada movimiento (la UI pasa `transactionPeriodMonth`, T6). Llega como función para no
  // acoplar el dominio a `Timestamp`.
  monthOf: (txn: ClassifiableTxn) => string;
  // Categorías fuera de los reportes de gasto: los costos del banco y el ajuste (D6).
  excludedCategoryIds: ReadonlySet<string>;
}
