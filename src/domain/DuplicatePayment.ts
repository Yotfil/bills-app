import type { AuditFixed } from './AuditFixed';
import type { AuditPayment } from './AuditPayment';

// Un fijo pagado más de una vez: dos o más movimientos con el mismo `fixedMonthlyId`.
export interface DuplicatePayment {
  fixedMonthlyId: string;
  fixed: AuditFixed | null; // null si el fijo ya no existe
  payments: AuditPayment[];
}
