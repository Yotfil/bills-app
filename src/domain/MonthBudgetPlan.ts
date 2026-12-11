import type { MonthBudgetItem } from './MonthBudgetItem';
import type { MonthRestItem } from './MonthRestItem';

// El plan de gasto variable de un mes (Etapa 3, D18, D19 y D33): cada presupuesto con su consumo, "Todo
// lo demás" y los totales que alimentan "te queda para gastar".
export interface MonthBudgetPlan {
  items: MonthBudgetItem[]; // presupuestos con categoría, activos, en el orden recibido
  rest: MonthRestItem; // "Todo lo demás"
  planned: number; // Σ topes de los presupuestos con tope, "Todo lo demás" incluido si lo tiene
  spentInPlan: number; // Σ gasto variable que cae en esos mismos presupuestos
}
