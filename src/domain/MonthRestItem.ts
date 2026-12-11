import type { MonthBudgetItem, PlanBudget } from './MonthBudgetItem';

// "Todo lo demás" en un mes (Etapa 3, D18 y D33): el gasto variable de las categorías sin presupuesto
// propio. Existe aunque no haya documento: sin él (o con tope 0), su gasto se ve pero no entra en el plan.
export interface MonthRestItem extends Omit<MonthBudgetItem, 'budget'> {
  budget: PlanBudget | null; // null = aún no se creó (antes de migrar, o un usuario nuevo)
}
