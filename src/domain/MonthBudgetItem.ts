import type { Budget } from './types';

// Un presupuesto tal como lo lee el plan del mes (Etapa 3, T2): el `Budget` de hoy, o "Todo lo demás",
// que no tiene categoría. Un `Budget` cabe aquí sin cambios; el tipo `Budget` pasa a aceptar
// `categoryId: null` en el PR 4.
export type PlanBudget = Pick<
  Budget,
  'id' | 'monthlyLimit' | 'monthlyOverrides' | 'active' | 'archived'
> & { categoryId: string | null };

// Cómo va un presupuesto en un mes: su tope, el gasto variable que lo consume y lo que queda.
export interface MonthBudgetItem {
  budget: PlanBudget;
  cap: number; // tope del mes (el propio del mes o la base)
  spent: number; // gasto variable del mes que cae en este presupuesto
  left: number; // cap − spent; negativo si se pasó
  hasCap: boolean; // cap > 0: solo así entra en el plan y en "te queda para gastar" (D33)
}
