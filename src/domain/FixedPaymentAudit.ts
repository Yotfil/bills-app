import type { DuplicatePayment } from './DuplicatePayment';
import type { MissingPayment } from './MissingPayment';
import type { OrphanPayment } from './OrphanPayment';
import type { RepeatedFixed } from './RepeatedFixed';

// Diagnóstico de los pagos de fijos que acompaña a Recalcular (Etapa 2, PR 6). Solo lista: el dueño
// decide qué borrar.
export interface FixedPaymentAudit {
  duplicatePayments: DuplicatePayment[];
  orphanPayments: OrphanPayment[];
  missingPayments: MissingPayment[];
  repeatedFixeds: RepeatedFixed[];
}
