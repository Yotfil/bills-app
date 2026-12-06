import type { FixedObligationMonthly } from './types';

// Reparto de una limpieza de fijos del mes ("Eliminar" por selección, "Vaciar mes"): qué se quita y
// qué pagados se conservan (D11, plan de la Etapa 2).
export interface FixedCleanup {
  removable: FixedObligationMonthly[]; // no pagados: se pueden quitar del mes
  keptPaid: FixedObligationMonthly[]; // pagados: se conservan con su movimiento
}
