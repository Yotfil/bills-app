import type { AuditFixed } from './AuditFixed';
import type { AuditPayment } from './AuditPayment';

// Por qué un pago quedó suelto: su fijo ya no existe, o existe pero no apunta a él (está pendiente o
// reconoce otro movimiento).
export type OrphanReason = 'fixed_missing' | 'fixed_points_elsewhere';

// Un movimiento que dice pagar un fijo que no lo reconoce.
export interface OrphanPayment {
  payment: AuditPayment;
  fixedMonthlyId: string;
  fixed: AuditFixed | null;
  reason: OrphanReason;
}
