import type { AuditFixed } from './AuditFixed';

// Un fijo pagado cuyo movimiento ya no existe: el fijo cuenta como pagado pero no salió plata.
export interface MissingPayment {
  fixed: AuditFixed;
  transactionId: string;
}
