import type { FixedPaymentAudit } from '../domain/ledgerAudit';
import type { RecalculationPlan } from '../domain/recalculation';

// Lo que ve el dueño antes de que Recalcular escriba nada (Etapa 2, PR 6): los saldos que cambiarían y
// el diagnóstico de los pagos de fijos.
export interface RecalculationPreview {
  plan: RecalculationPlan;
  audit: FixedPaymentAudit;
}
