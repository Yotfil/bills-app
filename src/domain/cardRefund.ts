// Devolución o cashback en una tarjeta de crédito (Etapa 2, PR 8, D4 y D14). Lógica PURA.
//
// Cuando el banco devuelve una compra o abona un cashback, no entra plata a ninguna cuenta: baja la
// deuda de la tarjeta. Se anota como un INGRESO cuyo destino es la tarjeta (solo en pesos). No es
// plata nueva para gastar, así que no cuenta en el total de "Ingresos" del mes ni sube presupuestos.
// Tampoco resta del gasto de la categoría de la compra: eso se evalúa en la Etapa 3.
import type { TransactionDraft } from './types';

/** Concepto con que se guarda una devolución si el dueño no escribe uno. */
export const CARD_REFUND_CONCEPT = 'Devolución';

/** ¿Es un ingreso que llega a una tarjeta (devolución o cashback)? */
export function isCardRefund(txn: Pick<TransactionDraft, 'type' | 'destination'>): boolean {
  return txn.type === 'income' && txn.destination?.kind === 'card';
}
