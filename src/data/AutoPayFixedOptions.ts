import type { AutoPayContext } from '../domain/AutoPayContext';

// Lo que `autoPayFixed` necesita para decidir, con la copia del SERVIDOR del fijo, si aún toca pagarlo
// (día de hoy y días del mes) y si se puede (medios y deudas). Etapa 2, PR 3.
export interface AutoPayFixedOptions {
  todayDay: number;
  daysInMonth: number;
  context: AutoPayContext;
}
