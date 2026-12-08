import type { Timestamp } from 'firebase/firestore';
import type { EntityRef } from './types';

// Opciones al pagar una obligación fija (CLAUDE.md §5.3).
export interface PayFixedOptions {
  /** Monto real al pagar; se prellena con budgetedAmount pero es editable (§5.3). */
  amount: number;
  date: Timestamp;
  /** De qué cuenta/tarjeta sale (origen). Por defecto, el medio asignado al fijo. */
  paymentMethod: EntityRef;
  /** Destino del abono cuando payKind = 'debt_payment' (tarjeta o crédito). */
  debtTarget?: EntityRef | null;
  /**
   * Intereses y seguro de la cuota de un CRÉDITO (D1, Etapa 2, PR 9): la parte del monto que no baja el
   * saldo. Solo aplica si `debtTarget` es un crédito; en otro caso se ignora. Ausente, null o 0 = todo
   * el abono es capital.
   */
  financeCost?: number | null;
}
