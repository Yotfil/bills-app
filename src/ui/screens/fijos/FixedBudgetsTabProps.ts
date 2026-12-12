import type { Budget } from '../../../domain/types';

export interface FixedBudgetsTabProps {
  budgets: Budget[]; // presupuestos de checklist a mostrar (ya ordenados)
  month: string;
  consumedForCategory: (categoryId: string) => number;
  categoryName: (categoryId: string) => string | undefined;
  onEditCap: (budget: Budget) => void;
  onBudgetMarkPaid: (budget: Budget) => void;
  onBudgetUndoPaid: (budget: Budget) => void;
}
