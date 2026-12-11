import type { MonthBudgetPlanInput } from './MonthBudgetPlanInput';

// Datos para "te queda para gastar este mes" con la regla de la Etapa 3 (D19 y D33): el plan del mes más
// el día, para el ritmo diario.
export interface PlanSpendingLeftInput extends MonthBudgetPlanInput {
  dayOfMonth: number; // hoy (1..31)
  daysInMonth: number; // días del mes (28..31)
}
