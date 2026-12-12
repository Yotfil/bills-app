import type { FixedObligationMonthly } from './types';

// Los fijos de un mes como los agrupa la vista Fijos de Mes (Etapa 3, D21).
export interface MesFixedGroups {
  manual: FixedObligationMonthly[]; // sin pagar, los paga el dueño
  auto: FixedObligationMonthly[]; // sin pagar, se cobran solos el día de cobro
  notApplicable: FixedObligationMonthly[]; // "este mes no aplica": fuera de la cuenta
  paid: FixedObligationMonthly[];
}
