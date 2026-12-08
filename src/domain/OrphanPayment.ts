import type { AuditFixed } from './AuditFixed';
import type { AuditPayment } from './AuditPayment';

// Por qué un pago quedó suelto: su fijo ya no existe; existe pero apunta a otro movimiento (o a ninguno);
// o apunta a él pero ya no figura pagado (volvió a pendiente o destinado: pagarlo de nuevo lo duplicaría).
export type OrphanReason = 'fixed_missing' | 'fixed_points_elsewhere' | 'fixed_not_paid';

// Un movimiento que dice pagar un fijo que no lo reconoce.
export interface OrphanPayment {
  payment: AuditPayment;
  fixedMonthlyId: string;
  fixed: AuditFixed | null;
  reason: OrphanReason;
}
