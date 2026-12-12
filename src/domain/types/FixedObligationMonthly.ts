import type { Timestamp } from 'firebase/firestore';
import type { BaseDoc } from './BaseDoc';
import type { EntityRef } from './EntityRef';
import type { FixedPayKind } from './FixedObligationTemplate';

// Sin "Destinado" (Etapa 3): un fijo está pendiente o pagado. Un documento viejo en 'allocated' se lee
// como pendiente en el converter de `fixedMonthly` (T1); el dominio nunca lo ve.
export type FixedStatus = 'pending' | 'paid'; // pendiente / pagado

export interface FixedObligationMonthly extends BaseDoc {
  month: string; // 'YYYY-MM'
  templateId: string;
  // SNAPSHOTS (no se reescriben si la plantilla cambia luego):
  name: string;
  budgetedAmount: number;
  categoryId: string;
  payKind: FixedPayKind;
  debtTargetId: string | null;
  // snapshot: fijo que CONSUME de un presupuesto (su pago descuenta la bolsa de su categoría; §5.9
  // ext.). En Mes se lista y cuenta como cualquier fijo (Etapa 3, PR 3). Opcional: instancias previas a
  // la feature no lo traen (= false).
  consumesBudget?: boolean;
  paymentMethod: EntityRef; // medio asignado este mes (editable)
  status: FixedStatus;
  // Monto REALMENTE pagado (§5.3): puede diferir del presupuestado (ej. Apple cobró 16.900
  // sobre 14.000). Se llena al pagar con movimiento; null si aún no se paga o si se marcó
  // "ya estaba pagado" sin monto. Para mostrar/sumar el pagado, usar `paidAmount ?? budgetedAmount`.
  paidAmount: number | null;
  transactionId: string | null; // se llena al marcar 'paid'
  // Dato viejo, de cuando existía "Destinado": cuándo se destinó. Ya no se usa; solo se limpia (null) al
  // marcar "Este mes no aplica", y queda en los demás documentos hasta la migración (Etapa 3, PR 7).
  allocatedAt?: Timestamp | null;
  paidAt: Timestamp | null;
  // Día de cobro automático (snapshot de la plantilla, §5.3). null/ausente = sin auto.
  autoPayDay?: number | null;
  // Marca de que YA se auto-registró este mes. Persiste aunque se "Deshaga el pago", para que el
  // auto-registro NO vuelva a dispararse (el usuario re-registra a mano si el valor cambió). El próximo
  // mes nace sin esta marca.
  autoPaidAt?: Timestamp | null;
  // Pagado con "Ya lo anoté" (D2, Etapa 2, PR 5): enlazado a un movimiento que el DUEÑO anotó a mano,
  // no a uno que creó la app al pagar. Por eso "Deshacer pago" lo DESENLAZA en vez de borrarlo (borrarlo
  // devolvería plata que sí salió). Se apaga al volver a pendiente o al pagarlo desde la app.
  paidByLink?: boolean;
  // "Este mes no aplica" (D12, Etapa 2, PR 5): el fijo no se cobra este mes (o lo pagó otra persona).
  // Sale de pendientes sin tocar saldos ni contar como pagado, y el auto-pago no lo toca. Es un campo
  // aparte y no un estado nuevo: el estado queda en 'pending'; pagarlo después apaga la marca (al final
  // sí aplicó).
  notApplicable?: boolean;
}
